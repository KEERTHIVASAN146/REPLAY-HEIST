import './App.css';

import React, { useState, useRef, useEffect } from 'react';
import { Upload, Send, FileText, Trash2, Book, Loader2, Type, X, File } from 'lucide-react';

const RAGAssistant = () => {
  const [documents, setDocuments] = useState([]);
  const [messages, setMessages] = useState([]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [sessionMemory, setSessionMemory] = useState([]);
  const [logs, setLogs] = useState([]);
  const [apiKey, setApiKey] = useState(() => {
    try {
      return window.localStorage.getItem('ANTHROPIC_API_KEY') || process.env.REACT_APP_ANTHROPIC_API_KEY || '';
    } catch(e) {
      return process.env.REACT_APP_ANTHROPIC_API_KEY || '';
    }
  });
  const [showTextInput, setShowTextInput] = useState(false);
  const [manualText, setManualText] = useState('');
  const [manualTitle, setManualTitle] = useState('');
  const messagesEndRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const addLog = (message, type = 'info') => {
    const timestamp = new Date().toLocaleTimeString();
    setLogs(prev => [...prev, { timestamp, message, type }]);
  };

  const chunkText = (text, chunkSize = 500, overlap = 50) => {
    const chunks = [];
    let start = 0;
    
    while (start < text.length) {
      const end = Math.min(start + chunkSize, text.length);
      chunks.push(text.slice(start, end));
      start = end - overlap;
    }
    
    return chunks;
  };

  const createEmbedding = (text) => {
    const words = text.toLowerCase().split(/\s+/);
    const embedding = new Array(128).fill(0);
    
    words.forEach(word => {
      for (let i = 0; i < word.length; i++) {
        const idx = word.charCodeAt(i) % 128;
        embedding[idx] += 1;
      }
    });
    
    const magnitude = Math.sqrt(embedding.reduce((sum, val) => sum + val * val, 0));
    return embedding.map(val => val / (magnitude || 1));
  };

  const cosineSimilarity = (vec1, vec2) => {
    let dotProduct = 0;
    let mag1 = 0;
    let mag2 = 0;
    
    for (let i = 0; i < vec1.length; i++) {
      dotProduct += vec1[i] * vec2[i];
      mag1 += vec1[i] * vec1[i];
      mag2 += vec2[i] * vec2[i];
    }
    
    if (mag1 === 0 || mag2 === 0) return 0;
    return dotProduct / (Math.sqrt(mag1) * Math.sqrt(mag2));
  };

  const processText = (text, sourceName) => {
    const chunks = chunkText(text);
    
    addLog(`Document split into ${chunks.length} chunks`, 'info');

    const newDocs = chunks.map((chunk, idx) => ({
      id: `${sourceName}-${idx}-${Date.now()}`,
      content: chunk,
      embedding: createEmbedding(chunk),
      source: sourceName,
      chunkIndex: idx
    }));

    setDocuments(prev => [...prev, ...newDocs]);
    addLog(`Successfully indexed ${chunks.length} chunks from ${sourceName}`, 'success');
    
    setMessages(prev => [...prev, {
      role: 'system',
      content: `✓ Added and indexed "${sourceName}" (${chunks.length} chunks)`
    }]);
  };

  const extractTextFromPDF = async (file) => {
    addLog('Extracting text from PDF...', 'info');
    
    try {
      const arrayBuffer = await file.arrayBuffer();
      const uint8Array = new Uint8Array(arrayBuffer);
      
      // Simple PDF text extraction
      const text = new TextDecoder('utf-8').decode(uint8Array);
      
      // Basic PDF text extraction - look for text between stream objects
      const textMatches = text.match(/\(([^)]+)\)/g);
      if (textMatches) {
        const extractedText = textMatches
          .map(match => match.slice(1, -1))
          .join(' ')
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, '')
          .replace(/\\t/g, ' ');
        
        addLog('PDF text extraction completed', 'success');
        return extractedText;
      }
      
      // Fallback: Try to read as plain text
      const fallbackText = text.replace(/[^\x20-\x7E\n]/g, ' ').trim();
      if (fallbackText.length > 100) {
        addLog('Used fallback text extraction', 'info');
        return fallbackText;
      }
      
      throw new Error('Could not extract readable text from PDF');
    } catch (error) {
      addLog(`PDF extraction error: ${error.message}`, 'error');
      throw new Error('PDF text extraction failed. Please try converting to TXT first or use a simpler PDF.');
    }
  };

  const extractTextFromWord = async (file) => {
    addLog('Extracting text from Word document...', 'info');
    
    try {
      const arrayBuffer = await file.arrayBuffer();
      const uint8Array = new Uint8Array(arrayBuffer);
      const text = new TextDecoder('utf-8').decode(uint8Array);
      
      // Extract text from XML-based DOCX files
      const xmlMatch = text.match(/<w:t[^>]*>([^<]+)<\/w:t>/g);
      if (xmlMatch) {
        const extractedText = xmlMatch
          .map(match => match.replace(/<[^>]+>/g, ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        
        if (extractedText.length > 50) {
          addLog('Word document text extraction completed', 'success');
          return extractedText;
        }
      }
      
      // Fallback for older DOC format or plain text
      const cleanText = text.replace(/[^\x20-\x7E\n]/g, ' ').trim();
      if (cleanText.length > 100) {
        addLog('Used fallback text extraction for Word', 'info');
        return cleanText;
      }
      
      throw new Error('Could not extract readable text from Word document');
    } catch (error) {
      addLog(`Word extraction error: ${error.message}`, 'error');
      throw new Error('Word document extraction failed. Please try converting to TXT first.');
    }
  };

  const handleFileUpload = async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    addLog(`Uploading file: ${file.name}`, 'info');
    setIsLoading(true);

    try {
      let text = '';
      const fileExtension = file.name.split('.').pop().toLowerCase();
      
      if (fileExtension === 'pdf') {
        text = await extractTextFromPDF(file);
      } else if (fileExtension === 'doc' || fileExtension === 'docx') {
        text = await extractTextFromWord(file);
      } else {
        // Plain text files
        text = await file.text();
      }
      
      if (!text || text.trim().length < 10) {
        throw new Error('File appears to be empty or unreadable');
      }
      
      processText(text, file.name);
    } catch (error) {
      addLog(`Error uploading file: ${error.message}`, 'error');
      setMessages(prev => [...prev, {
        role: 'system',
        content: `✗ Error uploading file: ${error.message}`
      }]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleManualTextSubmit = () => {
    if (!manualText.trim()) {
      addLog('Cannot add empty text', 'error');
      return;
    }

    const title = manualTitle.trim() || `Manual Entry ${new Date().toLocaleTimeString()}`;
    addLog(`Adding manual text: ${title}`, 'info');
    setIsLoading(true);

    try {
      processText(manualText, title);
      setManualText('');
      setManualTitle('');
      setShowTextInput(false);
    } catch (error) {
      addLog(`Error processing text: ${error.message}`, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const retrieveRelevantDocs = (query, topK = 3) => {
    if (documents.length === 0) return [];

    addLog(`Retrieving top ${topK} relevant documents for query`, 'info');
    
    const queryEmbedding = createEmbedding(query);
    
    const scoredDocs = documents.map(doc => ({
      ...doc,
      score: cosineSimilarity(queryEmbedding, doc.embedding)
    }));

    scoredDocs.sort((a, b) => b.score - a.score);
    
    const topDocs = scoredDocs.slice(0, topK);
    addLog(`Retrieved ${topDocs.length} documents (scores: ${topDocs.map(d => d.score.toFixed(3)).join(', ')})`, 'info');
    
    return topDocs;
  };

  const generateResponse = async (query, context, conversationHistory) => {
    addLog('Generating response with Claude API', 'info');
    
    const systemPrompt = `You are a helpful assistant that answers questions based on the provided context. 
If the context doesn't contain relevant information, say so clearly. 
Always cite which document/chunk you're using when answering.

Context from documents:
${context.map((doc, idx) => `[Document ${idx + 1} - ${doc.source} chunk ${doc.chunkIndex}]:\n${doc.content}`).join('\n\n')}`;

    const conversationContext = conversationHistory.length > 0
      ? `\n\nPrevious conversation:\n${conversationHistory.map(msg => `${msg.role}: ${msg.content}`).join('\n')}`
      : '';

    if (!apiKey) {
      const message = 'No API key set for Claude/Anthropic. Please add it in the "API Key" box.';
      addLog(message, 'error');
      throw new Error(message);
    }

    try {
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          // Anthropic requires an API key header; many users store it as x-api-key or Authorization Bearer.
          "x-api-key": apiKey
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 1000,
          system: systemPrompt + conversationContext,
          messages: [
            { role: "user", content: query }
          ],
        })
      });

      if (!response.ok) {
        const text = await response.text();
        addLog(`API call failed with status ${response.status}: ${text}`, 'error');
        throw new Error(`API call failed with status ${response.status}: ${text}`);
      }

      const data = await response.json();
      // Support a few response formats; Claude sometimes returns `content`, other APIs return `choices`.
      let assistantMessage = '';
      if (Array.isArray(data.content)) {
        assistantMessage = data.content
          .filter(item => item.type === 'text')
          .map(item => item.text)
          .join('\n');
      } else if (data.completion) {
        assistantMessage = data.completion;
      } else if (data.choices && data.choices.length > 0) {
        const choice = data.choices[0];
        assistantMessage = choice.message?.content || choice.text || JSON.stringify(choice);
      } else {
        assistantMessage = JSON.stringify(data);
      }

      addLog('Response generated successfully', 'success');
      return assistantMessage;
    } catch (error) {
      addLog(`Error calling API: ${error.message}`, 'error');
      throw error;
    }
  };

  const handleSendMessage = async () => {
    if (!inputValue.trim() || isLoading) return;
    
    if (documents.length === 0) {
      setMessages(prev => [...prev, {
        role: 'system',
        content: '⚠ Please upload documents or add text first before asking questions.'
      }]);
      return;
    }

    const userMessage = inputValue.trim();
    setInputValue('');
    setIsLoading(true);

    setMessages(prev => [...prev, { role: 'user', content: userMessage }]);
    addLog(`Processing query: "${userMessage}"`, 'info');

    try {
      const relevantDocs = retrieveRelevantDocs(userMessage);
      
      const response = await generateResponse(
        userMessage, 
        relevantDocs,
        sessionMemory.slice(-4)
      );

      setMessages(prev => [...prev, { 
        role: 'assistant', 
        content: response,
        sources: relevantDocs.map(d => ({ source: d.source, chunk: d.chunkIndex }))
      }]);

      setSessionMemory(prev => [
        ...prev,
        { role: 'user', content: userMessage },
        { role: 'assistant', content: response }
      ]);

      addLog('Query processed successfully', 'success');
    } catch (error) {
      setMessages(prev => [...prev, {
        role: 'system',
        content: `✗ Error: ${error.message}`
      }]);
      addLog(`Error processing query: ${error.message}`, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const clearDocuments = () => {
    setDocuments([]);
    setMessages([]);
    setSessionMemory([]);
    setLogs([]);
    addLog('All documents and conversation cleared', 'info');
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-4">
      <div className="max-w-7xl mx-auto">
        <div className="bg-white rounded-2xl shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="bg-gradient-to-r from-blue-600 to-indigo-700 p-6 text-white">
            <h1 className="text-3xl font-bold flex items-center gap-3">
              <Book className="w-8 h-8" />
              RAG-Powered Assistant
            </h1>
            <p className="mt-2 text-blue-100">Upload documents (PDF, Word, TXT) or enter text directly</p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 p-6">
            {/* Left Panel */}
            <div className="space-y-4">
              {/* File Upload */}
              <div className="bg-gray-50 rounded-lg p-4 border-2 border-dashed border-gray-300">
                <label className="cursor-pointer flex flex-col items-center gap-3 hover:bg-gray-100 transition p-4 rounded">
                  <Upload className="w-12 h-12 text-blue-600" />
                  <span className="text-sm font-medium text-gray-700">Upload Documents</span>
                  <div className="flex flex-wrap gap-2 justify-center">
                    <span className="text-xs bg-blue-100 text-blue-700 px-2 py-1 rounded">PDF</span>
                    <span className="text-xs bg-green-100 text-green-700 px-2 py-1 rounded">Word</span>
                    <span className="text-xs bg-purple-100 text-purple-700 px-2 py-1 rounded">TXT</span>
                  </div>
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx,.txt,.md,.text"
                    onChange={handleFileUpload}
                    className="hidden"
                    disabled={isLoading}
                  />
                </label>
              </div>

              {/* API Key Input */}
              <div className="bg-white rounded-lg p-3 border border-gray-200">
                <label className="text-xs text-gray-600 font-medium">Anthropic / Claude API Key</label>
                <div className="flex gap-2 mt-2">
                  <input
                    type="password"
                    placeholder="Enter API key"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    className="flex-1 px-2 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    disabled={isLoading}
                  />
                  <button
                    onClick={() => {
                      try { window.localStorage.setItem('ANTHROPIC_API_KEY', apiKey); addLog('API key saved locally', 'success'); }
                      catch(e) { addLog('Failed to save API key to localStorage', 'error'); }
                    }}
                    className="px-3 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:bg-gray-300 transition"
                  >
                    Save
                  </button>
                </div>
                {!apiKey && (
                  <p className="text-xs text-yellow-700 mt-2">No API key set — responses will fail. You can save it locally for quick testing.</p>
                )}
              </div>

              {/* Manual Text Entry Button */}
              <button
                onClick={() => setShowTextInput(!showTextInput)}
                className="w-full bg-indigo-50 hover:bg-indigo-100 border-2 border-indigo-300 rounded-lg p-4 transition flex items-center justify-center gap-3 text-indigo-700 font-medium"
                disabled={isLoading}
              >
                <Type className="w-6 h-6" />
                {showTextInput ? 'Hide Text Entry' : 'Enter Text Directly'}
              </button>

              {/* Manual Text Input Modal */}
              {showTextInput && (
                <div className="bg-white rounded-lg p-4 border-2 border-indigo-300 shadow-lg">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-semibold text-gray-800">Add Text Document</h3>
                    <button
                      onClick={() => setShowTextInput(false)}
                      className="text-gray-500 hover:text-gray-700"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  
                  <input
                    type="text"
                    placeholder="Document title (optional)"
                    value={manualTitle}
                    onChange={(e) => setManualTitle(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg mb-3 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  
                  <textarea
                    placeholder="Paste or type your text here..."
                    value={manualText}
                    onChange={(e) => setManualText(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg h-40 resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  
                  <button
                    onClick={handleManualTextSubmit}
                    disabled={!manualText.trim() || isLoading}
                    className="w-full mt-3 bg-indigo-600 text-white py-2 rounded-lg hover:bg-indigo-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition font-medium"
                  >
                    Add to Knowledge Base
                  </button>
                </div>
              )}

              {/* Document Stats */}
              <div className="bg-blue-50 rounded-lg p-4 border border-blue-200">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-semibold text-gray-800 flex items-center gap-2">
                    <FileText className="w-4 h-4" />
                    Vector Store
                  </h3>
                  {documents.length > 0 && (
                    <button
                      onClick={clearDocuments}
                      className="text-red-600 hover:text-red-800 transition"
                      title="Clear all documents"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <p className="text-2xl font-bold text-blue-600">{documents.length}</p>
                <p className="text-xs text-gray-600">chunks indexed</p>
                {documents.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-blue-200">
                    <p className="text-xs text-gray-600">
                      Sources: {[...new Set(documents.map(d => d.source))].length}
                    </p>
                  </div>
                )}
              </div>

              {/* Logs */}
              <div className="bg-gray-50 rounded-lg p-4 border border-gray-200">
                <h3 className="font-semibold text-gray-800 mb-3 text-sm">Activity Log</h3>
                <div className="space-y-1 max-h-60 overflow-y-auto text-xs">
                  {logs.slice(-10).reverse().map((log, idx) => (
                    <div
                      key={idx}
                      className={`p-2 rounded ${
                        log.type === 'error' ? 'bg-red-100 text-red-800' :
                        log.type === 'success' ? 'bg-green-100 text-green-800' :
                        'bg-gray-100 text-gray-700'
                      }`}
                    >
                      <span className="font-mono text-xs opacity-70">{log.timestamp}</span>
                      <p className="mt-1">{log.message}</p>
                    </div>
                  ))}
                  {logs.length === 0 && (
                    <p className="text-gray-400 text-center py-4">No activity yet</p>
                  )}
                </div>
              </div>
            </div>

            {/* Right Panel - Chat Interface */}
            <div className="lg:col-span-2 flex flex-col h-[600px] bg-gray-50 rounded-lg border border-gray-200">
              {/* Messages */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {messages.length === 0 && (
                  <div className="text-center py-12 text-gray-400">
                    <Book className="w-16 h-16 mx-auto mb-4 opacity-50" />
                    <p className="text-lg font-medium">No messages yet</p>
                    <p className="text-sm mt-2">Upload a document or enter text to get started</p>
                  </div>
                )}
                
                {messages.map((message, idx) => (
                  <div
                    key={idx}
                    className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[80%] rounded-lg p-4 ${
                        message.role === 'user'
                          ? 'bg-blue-600 text-white'
                          : message.role === 'system'
                          ? 'bg-yellow-100 text-yellow-800 text-sm'
                          : 'bg-white border border-gray-200 text-gray-800'
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{message.content}</p>
                      {message.sources && (
                        <div className="mt-3 pt-3 border-t border-gray-200 text-xs text-gray-600">
                          <p className="font-semibold mb-1">Sources:</p>
                          {message.sources.map((source, sidx) => (
                            <div key={sidx} className="flex items-center gap-1">
                              <File className="w-3 h-3" />
                              <span>{source.source} (chunk {source.chunk})</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                
                {isLoading && (
                  <div className="flex justify-start">
                    <div className="bg-white border border-gray-200 rounded-lg p-4 flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                      <span className="text-gray-600">Processing...</span>
                    </div>
                  </div>
                )}
                
                <div ref={messagesEndRef} />
              </div>

              {/* Input */}
              <div className="p-4 bg-white border-t border-gray-200">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                    placeholder="Ask a question about your documents..."
                    className="flex-1 px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    disabled={isLoading || documents.length === 0}
                  />
                  <button
                    onClick={handleSendMessage}
                    disabled={isLoading || !inputValue.trim() || documents.length === 0}
                    className="px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition flex items-center gap-2"
                  >
                    <Send className="w-4 h-4" />
                    Send
                  </button>
                </div>
                <p className="text-xs text-gray-500 mt-2">
                  Session memory: {sessionMemory.length / 2} exchanges stored
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default RAGAssistant;