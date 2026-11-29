import { useCallback, useEffect, useState } from 'react';
import { AudioSystem } from './systems/AudioSystem';
import {
  DAILY_LEVEL_ID,
  generateDailyChallenge,
  recordDailyVictory,
} from './systems/DailyChallengeSystem';
import { getLevelById } from './systems/LevelLoader';
import { recordLevelVictory } from './systems/ProgressionSystem';
import type {
  GameSettings,
  LevelData,
  ProgressionData,
  Rank,
  ReplayPayload,
} from './types/game';
import { getUtcDateKey } from './utils/random';
import {
  loadProgression,
  loadSettings,
  resetProgressionStorage,
  saveProgression,
  saveSettings,
} from './utils/storage';
import { CreditsModal } from './ui/CreditsModal';
import { GameView } from './ui/GameView';
import { HowToPlayModal } from './ui/HowToPlayModal';
import { LevelSelection } from './ui/LevelSelection';
import { MainMenu } from './ui/MainMenu';
import { ReplayViewerModal } from './ui/ReplayViewerModal';
import { SettingsModal } from './ui/SettingsModal';

type Screen = 'MENU' | 'LEVEL_SELECT' | 'PLAYING';

export default function App() {
  const [screen, setScreen] = useState<Screen>('MENU');
  const [progression, setProgression] = useState<ProgressionData>(() => loadProgression());
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());

  const [activeLevel, setActiveLevel] = useState<LevelData | null>(null);
  const [isDailyMode, setIsDailyMode] = useState(false);
  const [dailyDateKey, setDailyDateKey] = useState<string>(() => getUtcDateKey());
  const [replayPayload, setReplayPayload] = useState<ReplayPayload | null>(null);

  const [showHowToPlay, setShowHowToPlay] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showCredits, setShowCredits] = useState(false);
  const [showReplayModal, setShowReplayModal] = useState(false);

  useEffect(() => {
    AudioSystem.updateSettings(settings);
  }, [settings]);

  const handleUpdateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
    AudioSystem.updateSettings(next);
  }, []);

  const handleResetProgression = useCallback(() => {
    const fresh = resetProgressionStorage();
    setProgression(fresh);
  }, []);

  const startCampaignLevel = useCallback(
    (levelId: number) => {
      const level = getLevelById(levelId);
      if (!level) return;
      setActiveLevel(level);
      setIsDailyMode(false);
      setReplayPayload(null);
      setScreen('PLAYING');
      setProgression((prev) => {
        const next = { ...prev, lastPlayedLevel: levelId };
        saveProgression(next);
        return next;
      });
    },
    []
  );

  const handlePlayContinue = useCallback(() => {
    const target = Math.min(100, Math.max(1, progression.lastPlayedLevel || 1));
    startCampaignLevel(target);
  }, [progression.lastPlayedLevel, startCampaignLevel]);

  const handleOpenDaily = useCallback(() => {
    const key = getUtcDateKey();
    const daily = generateDailyChallenge(key);
    setDailyDateKey(key);
    setActiveLevel(daily);
    setIsDailyMode(true);
    setReplayPayload(null);
    setScreen('PLAYING');
  }, []);

  const handleLaunchReplay = useCallback((level: LevelData, payload: ReplayPayload) => {
    setShowReplayModal(false);
    setActiveLevel(level);
    setIsDailyMode(Boolean(payload.isDaily));
    if (payload.dailyDateKey) {
      setDailyDateKey(payload.dailyDateKey);
    }
    setReplayPayload(payload);
    setScreen('PLAYING');
  }, []);

  const handleVictory = useCallback(
    (
      level: LevelData,
      ghostsUsed: number,
      timeTicks: number,
      runsTaken: number
    ): Rank => {
      if (isDailyMode || level.id === DAILY_LEVEL_ID) {
        const res = recordDailyVictory(
          progression,
          level,
          dailyDateKey,
          ghostsUsed,
          timeTicks
        );
        setProgression(res.updated);
        return res.rank;
      }
      const res = recordLevelVictory(
        progression,
        level,
        ghostsUsed,
        timeTicks,
        runsTaken
      );
      setProgression(res.updated);
      return res.rank;
    },
    [dailyDateKey, isDailyMode, progression]
  );

  const handleNextLevel = useCallback(() => {
    if (!activeLevel || isDailyMode) {
      setScreen('MENU');
      return;
    }
    const nextId = activeLevel.id + 1;
    if (nextId <= 100) {
      startCampaignLevel(nextId);
    } else {
      setScreen('MENU');
    }
  }, [activeLevel, isDailyMode, startCampaignLevel]);

  return (
    <>
      {screen === 'MENU' && (
        <MainMenu
          progression={progression}
          sandboxUnlockAll={settings.sandboxUnlockAll}
          onPlayContinue={handlePlayContinue}
          onStartLevelOne={() => startCampaignLevel(1)}
          onOpenLevelSelect={() => setScreen('LEVEL_SELECT')}
          onOpenDaily={handleOpenDaily}
          onOpenReplayViewer={() => setShowReplayModal(true)}
          onOpenHowToPlay={() => setShowHowToPlay(true)}
          onOpenSettings={() => setShowSettings(true)}
          onOpenCredits={() => setShowCredits(true)}
        />
      )}

      {screen === 'LEVEL_SELECT' && (
        <LevelSelection
          progression={progression}
          sandboxUnlockAll={settings.sandboxUnlockAll}
          onSelectLevel={startCampaignLevel}
          onBack={() => setScreen('MENU')}
        />
      )}

      {screen === 'PLAYING' && activeLevel && (
        <GameView
          level={activeLevel}
          isDaily={isDailyMode}
          dailyDateKey={dailyDateKey}
          initialReplayPayload={replayPayload}
          progression={progression}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onVictory={handleVictory}
          onNextLevel={handleNextLevel}
          onBackToMenu={() => setScreen('MENU')}
          onOpenLevelSelect={() => setScreen('LEVEL_SELECT')}
        />
      )}

      {showHowToPlay && <HowToPlayModal onClose={() => setShowHowToPlay(false)} />}

      {showSettings && (
        <SettingsModal
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onResetProgression={handleResetProgression}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showCredits && <CreditsModal onClose={() => setShowCredits(false)} />}

      {showReplayModal && (
        <ReplayViewerModal
          onLaunchReplay={handleLaunchReplay}
          onClose={() => setShowReplayModal(false)}
        />
      )}
    </>
  );
}
