import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioSystem } from './systems/AudioSystem';
import {
  apiFetchProfile,
  apiResetCloudProgress,
  CloudSaveManager,
  mergeProgressionWithCloud,
} from './systems/CloudSyncSystem';
import {
  DAILY_LEVEL_ID,
  generateDailyChallenge,
  recordDailyVictory,
} from './systems/DailyChallengeSystem';
import { getLevelById } from './systems/LevelLoader';
import { recordLevelVictory } from './systems/ProgressionSystem';
import {
  computePlayerRank,
  computePlayerScoreSummary,
  getContinueTargetLevel,
} from './systems/ScoreAndRankSystem';
import type {
  CloudSaveStatus,
  GameSettings,
  LevelData,
  LocalPlayerCredentials,
  PlayerProfileSummary,
  ProgressionData,
  Rank,
  ReplayPayload,
} from './types/game';
import { getUtcDateKey } from './utils/random';
import {
  clearPlayerCredentials,
  loadPlayerCredentials,
  loadProgression,
  loadSettings,
  resetProgressionStorage,
  savePendingSyncQueue,
  savePlayerCredentials,
  saveProgression,
  saveSettings,
} from './utils/storage';
import { CreditsModal } from './ui/CreditsModal';
import { GameView } from './ui/GameView';
import { HowToPlayModal } from './ui/HowToPlayModal';
import { LeaderboardView } from './ui/LeaderboardView';
import { LevelSelection } from './ui/LevelSelection';
import { MainMenu } from './ui/MainMenu';
import { PlayerProfileView } from './ui/PlayerProfileView';
import { ReplayViewerModal } from './ui/ReplayViewerModal';
import { SettingsModal } from './ui/SettingsModal';
import { WelcomeScreen } from './ui/WelcomeScreen';

type Screen = 'MENU' | 'LEVEL_SELECT' | 'PROFILE' | 'LEADERBOARD' | 'PLAYING';

function buildOptimisticProfile(
  creds: LocalPlayerCredentials,
  progression: ProgressionData,
  settings: GameSettings
): PlayerProfileSummary {
  const summary = computePlayerScoreSummary(
    progression.completedLevels,
    progression.dailyCompletions
  );
  const rankInfo = computePlayerRank({
    completedLevelsCount: summary.completedLevelsCount,
    sRanksCount: summary.sRanksCount,
    totalScore: summary.totalScore,
  });
  const target = getContinueTargetLevel(progression);
  const now = new Date().toISOString();

  return {
    playerId: creds.playerId,
    username: creds.username,
    avatarSeed: creds.avatarSeed,
    playerRank: rankInfo.rank,
    createdAt: now,
    lastPlayedAt: now,
    currentWorld: target.world,
    currentLevel: target.levelId,
    leaderboardPosition: null,
    totalPlayers: 1,
    statistics: {
      totalLevelsCompleted: summary.completedLevelsCount,
      totalHeistsAttempted: 0,
      totalSuccessfulHeists: summary.completedLevelsCount,
      totalFailedRuns: 0,
      totalGhostsUsed: 0,
      bestCompletionTimeTicks: summary.bestCompletionTimeTicks,
      totalBestTimeTicks: summary.totalBestTimeTicks,
      totalSRanks: summary.sRanksCount,
      totalARanks: summary.aRanksCount,
      totalBRanks: summary.bRanksCount,
      totalNoFailClears: summary.totalNoFailClears,
      dailyChallengesCompleted: summary.dailyChallengesCompleted,
      totalScore: summary.totalScore,
    },
    progression,
    settings,
  };
}

export default function App() {
  const [credentials, setCredentials] = useState<LocalPlayerCredentials | null>(() =>
    loadPlayerCredentials()
  );
  const [progression, setProgression] = useState<ProgressionData>(() => loadProgression());
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [profile, setProfile] = useState<PlayerProfileSummary | null>(() => {
    const creds = loadPlayerCredentials();
    if (!creds) return null;
    return buildOptimisticProfile(creds, loadProgression(), loadSettings());
  });

  const [screen, setScreen] = useState<Screen>('MENU');
  const [saveStatus, setSaveStatus] = useState<CloudSaveStatus>('SAVED');
  const [showRecoveryHint, setShowRecoveryHint] = useState(false);

  const [activeLevel, setActiveLevel] = useState<LevelData | null>(null);
  const [isDailyMode, setIsDailyMode] = useState(false);
  const [dailyDateKey, setDailyDateKey] = useState<string>(() => getUtcDateKey());
  const [replayPayload, setReplayPayload] = useState<ReplayPayload | null>(null);

  const [showHowToPlay, setShowHowToPlay] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showCredits, setShowCredits] = useState(false);
  const [showReplayModal, setShowReplayModal] = useState(false);

  const cloudSyncRef = useRef<CloudSaveManager | null>(null);
  const currentLevelIdRef = useRef<number>(progression.currentLevel || progression.lastPlayedLevel || 1);
  const settingsRef = useRef<GameSettings>(settings);
  settingsRef.current = settings;

  // Initialize CloudSaveManager once
  if (!cloudSyncRef.current) {
    cloudSyncRef.current = new CloudSaveManager(
      (nextStatus) => {
        setSaveStatus(nextStatus);
      },
      (syncedProfile) => {
        setProfile(syncedProfile);
        setProgression(syncedProfile.progression);
        setSettings(syncedProfile.settings);
      }
    );
  }

  useEffect(() => {
    AudioSystem.updateSettings(settings);
  }, [settings]);

  // Hydrate cloud profile on mount / credential change
  useEffect(() => {
    const syncMgr = cloudSyncRef.current!;
    if (!credentials) {
      syncMgr.setCredentials(null);
      return;
    }

    syncMgr.setCredentials(
      credentials,
      progression.saveVersion ?? 1,
      progression.currentLevel || progression.lastPlayedLevel || 1
    );

    let cancelled = false;
    void apiFetchProfile(credentials).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        const mergedProg = mergeProgressionWithCloud(loadProgression(), res.profile.progression);
        saveProgression(mergedProg);
        saveSettings(res.profile.settings);
        setProgression(mergedProg);
        setSettings(res.profile.settings);
        setProfile({ ...res.profile, progression: mergedProg });
        syncMgr.setCredentials(
          credentials,
          res.profile.progression.saveVersion ?? 1,
          res.profile.currentLevel
        );
      } else if (res.unauthorized) {
        clearPlayerCredentials();
        setCredentials(null);
        setProfile(null);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [credentials]);

  // Visibility & online auto-save hooks
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && cloudSyncRef.current && credentials) {
        cloudSyncRef.current.queueSettingsOrCheckpoint(
          currentLevelIdRef.current,
          settingsRef.current,
          'VISIBILITY_SAVE',
          true
        );
      }
    };

    const handleOnline = () => {
      if (cloudSyncRef.current && credentials) {
        void cloudSyncRef.current.flushNow('MENU_RETURN');
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
    };
  }, [credentials]);

  const handleAuthenticated = useCallback(
    (
      newCreds: LocalPlayerCredentials,
      loadedProfile: PlayerProfileSummary,
      isNewProfile: boolean
    ) => {
      savePlayerCredentials(newCreds);
      saveProgression(loadedProfile.progression);
      saveSettings(loadedProfile.settings);
      savePendingSyncQueue(null);

      setCredentials(newCreds);
      setProfile(loadedProfile);
      setProgression(loadedProfile.progression);
      setSettings(loadedProfile.settings);
      setShowRecoveryHint(isNewProfile);
      setScreen('MENU');
    },
    []
  );

  const handleSwitchProfile = useCallback(() => {
    clearPlayerCredentials();
    savePendingSyncQueue(null);
    const fresh = resetProgressionStorage();
    setCredentials(null);
    setProfile(null);
    setProgression(fresh);
    setActiveLevel(null);
    setScreen('MENU');
  }, []);

  const handleUpdateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
    AudioSystem.updateSettings(next);
    cloudSyncRef.current?.queueSettingsOrCheckpoint(
      currentLevelIdRef.current,
      next,
      'MENU_RETURN',
      false
    );
  }, []);

  const handleResetProgression = useCallback(() => {
    const fresh = resetProgressionStorage();
    setProgression(fresh);
    if (credentials) {
      void apiResetCloudProgress(credentials).then((res) => {
        if (res.ok) {
          setProfile(res.profile);
          setProgression(res.profile.progression);
          saveProgression(res.profile.progression);
          cloudSyncRef.current?.setCredentials(credentials, 1, 1);
          setSaveStatus('SAVED');
        }
      });
    }
  }, [credentials]);

  const startCampaignLevel = useCallback(
    (levelId: number) => {
      const level = getLevelById(levelId);
      if (!level) return;
      currentLevelIdRef.current = levelId;
      setActiveLevel(level);
      setIsDailyMode(false);
      setReplayPayload(null);
      setScreen('PLAYING');
      setProgression((prev) => {
        const next: ProgressionData = {
          ...prev,
          lastPlayedLevel: levelId,
          currentLevel: levelId,
          currentWorld: Math.ceil(levelId / 10),
        };
        saveProgression(next);
        return next;
      });
    },
    []
  );

  const handlePlayContinue = useCallback(() => {
    const target = getContinueTargetLevel(progression);
    if (target.allCompleted) {
      setScreen('LEVEL_SELECT');
      return;
    }
    startCampaignLevel(target.levelId);
  }, [progression, startCampaignLevel]);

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

  const handleAttemptStart = useCallback((levelId: number) => {
    const targetId = levelId > 0 ? levelId : currentLevelIdRef.current;
    cloudSyncRef.current?.queueLevelAttempt(targetId, settingsRef.current);
  }, []);

  const handleRunFailed = useCallback((ghostsActive: number) => {
    cloudSyncRef.current?.queueFailedRun(ghostsActive, settingsRef.current);
  }, []);

  const handleVictory = useCallback(
    (
      level: LevelData,
      ghostsUsed: number,
      timeTicks: number,
      runsTaken: number,
      failedRunsInAttempt = 0
    ): Rank => {
      if (isDailyMode || level.id === DAILY_LEVEL_ID) {
        const res = recordDailyVictory(
          progression,
          level,
          dailyDateKey,
          ghostsUsed,
          timeTicks
        );
        const updatedWithVer: ProgressionData = {
          ...res.updated,
          saveVersion: (res.updated.saveVersion ?? 1) + 1,
        };
        saveProgression(updatedWithVer);
        setProgression(updatedWithVer);
        cloudSyncRef.current?.queueDailyVictory(
          {
            dateKey: dailyDateKey,
            ghostsUsed,
            timeTicks,
          },
          settingsRef.current,
          updatedWithVer.saveVersion ?? 1
        );
        return res.rank;
      }

      const res = recordLevelVictory(
        progression,
        level,
        ghostsUsed,
        timeTicks,
        runsTaken,
        failedRunsInAttempt
      );
      setProgression(res.updated);
      currentLevelIdRef.current = res.updated.currentLevel || level.id;
      cloudSyncRef.current?.queueLevelVictory(
        {
          levelId: level.id,
          ghostsUsed,
          timeTicks,
          runsTaken,
          failedRunsInAttempt,
          completedAt: new Date().toISOString(),
        },
        settingsRef.current,
        res.updated.saveVersion ?? 1
      );
      return res.rank;
    },
    [dailyDateKey, isDailyMode, progression]
  );

  const handleBackToMenu = useCallback(() => {
    setScreen('MENU');
    cloudSyncRef.current?.queueSettingsOrCheckpoint(
      currentLevelIdRef.current,
      settingsRef.current,
      'MENU_RETURN',
      true
    );
  }, []);

  const handleNextLevel = useCallback(() => {
    if (!activeLevel || isDailyMode) {
      handleBackToMenu();
      return;
    }
    const nextId = activeLevel.id + 1;
    if (nextId <= 100) {
      startCampaignLevel(nextId);
    } else {
      handleBackToMenu();
    }
  }, [activeLevel, handleBackToMenu, isDailyMode, startCampaignLevel]);

  if (!credentials || !profile) {
    return <WelcomeScreen onAuthenticated={handleAuthenticated} />;
  }

  return (
    <>
      {screen === 'MENU' && (
        <MainMenu
          profile={profile}
          progression={progression}
          saveStatus={saveStatus}
          sandboxUnlockAll={settings.sandboxUnlockAll}
          showRecoveryHint={showRecoveryHint}
          onDismissRecoveryHint={() => setShowRecoveryHint(false)}
          onPlayContinue={handlePlayContinue}
          onStartLevelOne={() => startCampaignLevel(1)}
          onOpenLevelSelect={() => setScreen('LEVEL_SELECT')}
          onOpenProfile={() => setScreen('PROFILE')}
          onOpenLeaderboard={() => setScreen('LEADERBOARD')}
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
          onBack={handleBackToMenu}
        />
      )}

      {screen === 'PROFILE' && (
        <PlayerProfileView
          profile={profile}
          credentials={credentials}
          onCredentialsUpdated={(nextCreds) => {
            savePlayerCredentials(nextCreds);
            setCredentials(nextCreds);
          }}
          onOpenLeaderboard={() => setScreen('LEADERBOARD')}
          onSwitchProfile={handleSwitchProfile}
          onBack={handleBackToMenu}
        />
      )}

      {screen === 'LEADERBOARD' && (
        <LeaderboardView
          currentPlayerId={credentials.playerId}
          onBack={handleBackToMenu}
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
          saveStatus={saveStatus}
          onUpdateSettings={handleUpdateSettings}
          onAttemptStart={handleAttemptStart}
          onRunFailed={handleRunFailed}
          onVictory={handleVictory}
          onNextLevel={handleNextLevel}
          onBackToMenu={handleBackToMenu}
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
