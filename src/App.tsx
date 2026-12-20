import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AchievementDefinition,
  CareerProfile,
  MatchSettlementOutcome,
  UserSettingsProfile,
  loadCareerProfile,
  loadUserSettings,
  resetCareerProfile,
  saveCareerProfile,
  saveUserSettings,
  settleMatchCareer,
} from './career/careerSystem';
import { ARENA_THEME_IDS } from './config/arenaConfig';
import { DifficultyLevel } from './config/difficultyConfig';
import { DEFAULT_PHYSICS_CONFIG, PhysicsConfig } from './config/physicsConfig';
import {
  DEFAULT_PLAYER_CHAR_ID,
  getCharacterProfile,
  getSignaturePaddleProfile,
  isPlayableCharacter,
} from './config/rosterConfig';
import { ChargeConfig, DEFAULT_CHARGE_CONFIG } from './config/shotConfig';
import { GameEngine } from './core/gameEngine';
import { VirtualHoldButton, VirtualPulseAction } from './input/inputManager';
import {
  resolveTouchControlsActive,
  useMobileViewport,
} from './utils/mobileDetect';
import {
  GRAND_PRIX_TEMPLATE,
  TRIAL_MISSIONS,
  buildWorldTourRounds,
} from './modes/campaignModes';
import {
  PvpClient,
  resolveDefaultWsUrl,
  saveCustomWsUrl,
} from './net/pvpTransport';
import {
  PvpChatMessage,
  PvpConnectionStatus,
  PvpPublicRoomItem,
  PvpRole,
  PvpRoomState,
  PvpTransportMode,
} from './net/pvpTypes';
import {
  CustomModelSlot,
  prefetchModelFiles,
  setLowPriorityGlbGate,
} from './render/gltfModelAdapter';
import {
  ArenaThemeId,
  CampaignKind,
  CharacterId,
  FeedMode,
  HudSnapshot,
  LabOverlayOptions,
  ScoringMode,
} from './types/gameTypes';
import {
  CharacterSelectScreen,
  PendingLaunchFlow,
} from './ui/CharacterSelectScreen';
import { cancelShowcasePrewarm } from './ui/CharacterTurntable3D';
import { CodexAcademyScreen, CodexTabId } from './ui/CodexAcademyScreen';
import { HudOverlay } from './ui/HudOverlay';
import { MainHub } from './ui/MainHub';
import { OnlineLobbyScreen } from './ui/OnlineLobbyScreen';
import { PhysicsLabDrawer } from './ui/PhysicsLabDrawer';
import { SettingsModal } from './ui/SettingsModal';
import { TitleScreen } from './ui/TitleScreen';
import { TournamentHub } from './ui/TournamentHub';
import {
  TrainingSelectionPayload,
  TrainingSubTab,
  TrialsTowerHub,
} from './ui/TrialsTowerHub';
import { preloadUiTextures } from './ui/uiTextureAssets';
import { VsLoadingSplash, VsSplashContext } from './ui/VsLoadingSplash';

export type AppScreenId =
  | 'title'
  | 'hub'
  | 'tournament_hub'
  | 'online_lobby'
  | 'trials_hub'
  | 'char_select'
  | 'vs_splash'
  | 'playing'
  | 'codex';

export interface SetupDraftState {
  playerCharId: CharacterId;
  aiCharId: CharacterId;
  arenaTheme: ArenaThemeId;
  dynamicCourtEnabled: boolean;
  difficulty: DifficultyLevel;
  scoringMode: ScoringMode;
  feedMode: FeedMode;
}

/**
 * 将赛前备战草稿叠加到界面预览快照上，确保玩家在挂起比赛期间浏览大厅、赛程或选人时，
 * 绝不提前污染或重置底层引擎中正在挂起的对局状态。
 */
export function applySetupDraftToSnapshot(
  snapshot: HudSnapshot,
  draft: SetupDraftState,
  flow: PendingLaunchFlow,
): HudSnapshot {
  const safePlayer = isPlayableCharacter(draft.playerCharId)
    ? draft.playerCharId
    : DEFAULT_PLAYER_CHAR_ID;
  return {
    ...snapshot,
    playerCharId: safePlayer,
    playerPaddleId: getSignaturePaddleProfile(safePlayer).id,
    aiCharId: draft.aiCharId,
    aiPaddleId: getSignaturePaddleProfile(draft.aiCharId).id,
    arenaTheme: draft.arenaTheme,
    ruleVariant: flow.ruleVariant,
    dynamicCourtEnabled: draft.dynamicCourtEnabled,
    difficulty: draft.difficulty,
    feedMode: draft.feedMode,
    match: {
      ...snapshot.match,
      scoringMode: draft.scoringMode,
    },
  };
}

const INITIAL_SNAPSHOT: HudSnapshot = {
  gameMode: 'tournament',
  ruleVariant: 'surge',
  difficulty: 'normal',
  arenaTheme: 'sunshine_coast',
  dynamicCourtEnabled: true,
  playerCharId: 'momo',
  playerPaddleId: 'cream_bubble',
  aiCharId: 'baobao',
  aiPaddleId: 'shell_wave',
  paused: true,
  pauseReason: 'manual',
  muted: false,
  feedMode: 'drive',
  cameraLabel: '竞技高位视角',
  phase: 'serve_ready',
  chargeButton: null,
  chargeRatio: 0,
  footworkStability: 1,
  stamina: 100,
  isSprinting: false,
  smashReady: false,
  beaconActive: false,
  playerSurge: 0,
  playerFlowActive: false,
  playerOverdriveArmed: false,
  playerGuard: 3,
  aiSurge: 0,
  aiOverdriveArmed: false,
  aiGuard: 3,
  windSpeedX: 0,
  rallyCount: 0,
  bestRally: 0,
  shotsAttempted: 0,
  shotsInCourt: 0,
  ballSpeedMps: 0,
  ballHeightM: 0,
  ballSpinRad: 0,
  fps: 60,
  physicsStepMs: 0,
  lastFeedback: null,
  statusBanner: '正在初始化体育馆...',
  match: {
    scoringMode: 'rally',
    playerScore: 0,
    aiScore: 0,
    server: 'player',
    serviceSideLabel: '右侧偶数区',
    phase: 'serve_ready',
    twoBounceStage: 'await_serve_bounce',
    lastPointReason: null,
    lastPointWinner: null,
    matchWinner: null,
    ralliesPlayed: 0,
  },
  stats: {
    maxBallSpeedKmh: 0,
    winnersByShot: {
      drive: 0,
      dink: 0,
      lob: 0,
      smash: 0,
      serve: 0,
      curve: 0,
      overdrive: 0,
    },
    playerUnforcedErrors: 0,
    aiErrors: 0,
    currentStreak: 0,
    landingMarks: [],
  },
  tournament: {
    active: false,
    campaignKind: 'masters',
    currentRound: 0,
    championWon: false,
    eliminated: false,
    rounds: [],
  },
  trial: null,
};

const DEFAULT_MODEL_NAMES: Record<CustomModelSlot, string> = {
  player: '内置 3D 潮玩角色',
  playerPaddle: '内置专属本命球拍',
  ai: '内置 3D 对手角色',
  aiPaddle: '内置对手专属球拍',
  umpire: '内置场边主裁',
  chair: '内置高脚裁判椅',
  machine: '内置 3D 智能发球机',
  bench: '内置休息长椅',
  parasol: '内置条纹遮阳伞',
  tree: '内置景观树',
};

export const App: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const pvpClientRef = useRef<PvpClient | null>(null);
  const pendingVsActionRef = useRef<(() => void) | null>(null);
  const vsLaunchGenRef = useRef(0);
  const matchSettledGuardRef = useRef(false);
  const wasPausedBeforeStatsRef = useRef(false);

  const [webglError, setWebglError] = useState<string | null>(null);
  const [engineRetryTick, setEngineRetryTick] = useState(0);
  const [vsAssetsReady, setVsAssetsReady] = useState(true);

  // 清晰 4 层页面流转：title -> hub -> (tournament_hub | trials_hub | codex) -> char_select -> vs_splash -> playing
  const [screen, setScreen] = useState<AppScreenId>('title');
  const [previousMenuScreen, setPreviousMenuScreen] =
    useState<AppScreenId>('hub');
  const [campaignKind, setCampaignKind] = useState<CampaignKind>('masters');
  const [trainingSubTab, setTrainingSubTab] =
    useState<TrainingSubTab>('trials');
  const [codexTab, setCodexTab] = useState<CodexTabId>('heroes');

  const [pendingFlow, setPendingFlow] = useState<PendingLaunchFlow>({
    mode: 'tournament',
    ruleVariant: 'surge',
    campaignKind: 'masters',
    trialMissionId: 1,
    feedMode: 'drive',
  });
  const [setupDraft, setSetupDraft] = useState<SetupDraftState>({
    playerCharId: DEFAULT_PLAYER_CHAR_ID,
    aiCharId: 'baobao',
    arenaTheme: 'sunshine_coast',
    dynamicCourtEnabled: true,
    difficulty: 'normal',
    scoringMode: 'rally',
    feedMode: 'drive',
  });
  const [vsContext, setVsContext] = useState<VsSplashContext>({
    stageHeading: '破界大师杯 · 第一站',
    playerCharId: DEFAULT_PLAYER_CHAR_ID,
    aiCharId: 'baobao',
    arenaId: 'sunshine_coast',
    difficulty: 'normal',
    ruleVariant: 'surge',
    dynamicCourtEnabled: true,
  });

  const [career, setCareer] = useState<CareerProfile>(() =>
    loadCareerProfile(),
  );
  const careerRef = useRef<CareerProfile>(career);
  careerRef.current = career;

  const [userSettings, setUserSettings] = useState<UserSettingsProfile>(() =>
    loadUserSettings(),
  );
  const mobileViewport = useMobileViewport();
  const touchControlsActive = resolveTouchControlsActive(
    userSettings.touchControlsMode,
    mobileViewport,
  );

  const [snapshot, setSnapshot] = useState<HudSnapshot>(INITIAL_SNAPSHOT);
  const snapshotRef = useRef<HudSnapshot>(snapshot);
  snapshotRef.current = snapshot;
  const [hasActiveMatch, setHasActiveMatch] = useState(false);
  const [settlementOutcome, setSettlementOutcome] =
    useState<MatchSettlementOutcome | null>(null);
  const [toastAchievements, setToastAchievements] = useState<
    AchievementDefinition[]
  >([]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [labOpen, setLabOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [customModelScale, setCustomModelScale] = useState(1);
  const [hoverFlags, setHoverFlags] = useState({ player: false, ai: false });
  const [modelNames, setModelNames] =
    useState<Record<CustomModelSlot, string>>(DEFAULT_MODEL_NAMES);
  const [physicsCfg, setPhysicsCfg] = useState<PhysicsConfig>(() => ({
    ...DEFAULT_PHYSICS_CONFIG,
  }));
  const [chargeCfg, setChargeCfg] = useState<ChargeConfig>(() => ({
    ...DEFAULT_CHARGE_CONFIG,
  }));
  const [labOptions, setLabOptions] = useState<LabOverlayOptions>({
    showTrajectories: false,
    showLandingGuide: true,
    showReachRing: false,
  });

  // 双人实时联机状态
  const [onlinePlayerName, setOnlinePlayerName] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem('paddle_shift_pvp_name');
      if (saved && saved.trim()) return saved.trim().slice(0, 14);
    } catch {
      // 忽略存储不可用
    }
    return `球手${String(100 + Math.floor(Math.random() * 900))}`;
  });
  const [pvpStatus, setPvpStatus] =
    useState<PvpConnectionStatus>('disconnected');
  const [pvpMode, setPvpMode] = useState<PvpTransportMode>('ws');
  const [pvpDetail, setPvpDetail] = useState<string>('');
  const [pvpPingMs, setPvpPingMs] = useState<number>(0);
  const [pvpWsUrl, setPvpWsUrl] = useState<string>(() => resolveDefaultWsUrl());
  const [pvpRoom, setPvpRoom] = useState<PvpRoomState | null>(null);
  const [pvpRole, setPvpRole] = useState<PvpRole | null>(null);
  const [pvpPublicRooms, setPvpPublicRooms] = useState<PvpPublicRoomItem[]>([]);
  const [pvpChat, setPvpChat] = useState<PvpChatMessage[]>([]);
  const [pvpError, setPvpError] = useState<string | null>(null);

  // 初始化 3D 物理与体育馆渲染主引擎（严格先启动首屏与二级模式大厅核心 UI 贴图高优加载，并阻塞后台低优 3D 道具抢占带宽）
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const uiWave0Ready = preloadUiTextures();
    setLowPriorityGlbGate(uiWave0Ready);

    let engine: GameEngine | null = null;
    try {
      setWebglError(null);
      engine = new GameEngine(el, () => {
        setLabOpen((prev) => !prev);
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : '当前浏览器或显卡环境未能创建 WebGL 3D 渲染上下文';
      setWebglError(msg);
      return;
    }
    engine.setPaused(true, 'manual');
    engine.setUiBlockingInput(true);
    engine.setShowcaseMode('orbit');
    engine.applyUserSettings(userSettings);
    engineRef.current = engine;

    const isDevEnv = Boolean(
      (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV,
    );
    if (isDevEnv) {
      (
        window as unknown as { __PADDLE_ENGINE__?: GameEngine }
      ).__PADDLE_ENGINE__ = engine;
    }

    const unsub = engine.subscribe((snap) => {
      setSnapshot(snap);
    });

    const activeEngine = engine;
    return () => {
      unsub();
      activeEngine.dispose();
      engineRef.current = null;
      if (isDevEnv) {
        delete (
          window as unknown as { __PADDLE_ENGINE__?: GameEngine }
        ).__PADDLE_ENGINE__;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineRetryTick]);

  // 同步手机触控模式开关至底层输入管理器，并监听移动端首次轻触解锁音频
  useEffect(() => {
    engineRef.current?.setTouchControlsEnabled(touchControlsActive);
  }, [touchControlsActive, engineRetryTick]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const unlockOnce = (): void => {
      engineRef.current?.unlockAudio();
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('touchstart', unlockOnce, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('touchstart', unlockOnce);
    };
  }, []);

  const handleVirtualMove = useCallback(
    (moveX: number, moveZ: number, sprint: boolean): void => {
      engineRef.current?.setVirtualMove(moveX, moveZ, sprint);
    },
    [],
  );

  const handleVirtualButton = useCallback(
    (btn: VirtualHoldButton, down: boolean): void => {
      engineRef.current?.setVirtualButton(btn, down);
    },
    [],
  );

  const handleVirtualAction = useCallback((action: VirtualPulseAction): void => {
    engineRef.current?.triggerVirtualAction(action);
  }, []);

  const handleVirtualAim = useCallback(
    (aimX: number, aimForward?: number): void => {
      engineRef.current?.setVirtualAim(aimX, aimForward);
    },
    [],
  );

  const handleClearVirtualAim = useCallback((): void => {
    engineRef.current?.clearVirtualAim();
  }, []);

  const handleClearVirtualInputs = useCallback((): void => {
    engineRef.current?.clearVirtualInputs();
  }, []);

  // 卸载时清理联机客户端
  useEffect(() => {
    return () => {
      pvpClientRef.current?.dispose();
      pvpClientRef.current = null;
    };
  }, []);

  const ensurePvpClient = useCallback((): PvpClient => {
    if (pvpClientRef.current) return pvpClientRef.current;
    const client = new PvpClient();
    client.setCallbacks({
      onStatusChange: (status, mode, detail) => {
        setPvpStatus(status);
        setPvpMode(mode);
        setPvpDetail(detail ?? '');
      },
      onPing: (ms) => {
        setPvpPingMs(ms);
        engineRef.current?.setOnlineMetaUpdate({ pingMs: ms });
      },
      onRoomList: (rooms) => {
        setPvpPublicRooms(rooms);
      },
      onRoomState: (room, role) => {
        setPvpRoom(room);
        setPvpRole(role);
        setPvpError(null);
        if (room) {
          const preloadFiles = ['scene_pickleball.glb'];
          if (room.host?.charId) {
            preloadFiles.push(
              getCharacterProfile(room.host.charId).glbFileName,
              getSignaturePaddleProfile(room.host.charId).glbFileName,
            );
          }
          if (room.guest?.charId) {
            preloadFiles.push(
              getCharacterProfile(room.guest.charId).glbFileName,
              getSignaturePaddleProfile(room.guest.charId).glbFileName,
            );
          }
          void prefetchModelFiles(preloadFiles, 'high');
        }
        if (room?.inMatch && role) {
          const isHostRole = role === 'host';
          engineRef.current?.setOnlineMetaUpdate({
            rematchLocalReady: isHostRole ? room.rematchHost : room.rematchGuest,
            rematchPeerReady: isHostRole ? room.rematchGuest : room.rematchHost,
          });
        }
      },
      onMatchStart: (room, role) => {
        cancelShowcasePrewarm();
        const launchGen = ++vsLaunchGenRef.current;
        setPvpRoom(room);
        setPvpRole(role);
        setPvpError(null);
        matchSettledGuardRef.current = false;
        setSettlementOutcome(null);
        setStatsOpen(false);
        setLabOpen(false);
        const eng = engineRef.current;
        if (!eng) return;
        eng.unlockAudio();
        eng.setOnlinePvpBridge({
          onSendGuestInput: (inp) => client.sendGuestInput(inp),
          onSendHostState: (st) => client.sendHostState(st),
          onSendHostEvent: (ev) => client.sendHostEvent(ev),
        });
        eng.startOnlinePvpMatch({
          role,
          roomCode: room.roomCode,
          hostCharId: room.host?.charId ?? DEFAULT_PLAYER_CHAR_ID,
          guestCharId: room.guest?.charId ?? 'baobao',
          hostName: room.host?.name ?? '房主球手',
          guestName: room.guest?.name ?? '客队球手',
          arenaTheme: room.arenaTheme,
          ruleVariant: room.ruleVariant,
          scoringMode: room.scoringMode,
          dynamicCourtEnabled: room.dynamicCourtEnabled,
          pingMs: client.getPingMs() || 1,
        });
        const enterOnlineCourt = (): void => {
          if (vsLaunchGenRef.current !== launchGen) return;
          setHasActiveMatch(true);
          setScreen('playing');
          eng.setShowcaseMode('off');
          eng.setUiBlockingInput(false);
          eng.setPaused(false);
          eng.playUiSound('vs_clash');
          eng.playMatchIntro();
        };
        if (eng.areActiveActorsReady()) {
          enterOnlineCourt();
        } else {
          eng.setPaused(true, 'manual');
          eng.setUiBlockingInput(true);
          void eng.waitForActiveActorsReady(10000).then(() => {
            enterOnlineCourt();
          });
        }
      },
      onReturnedToLobby: (room, role) => {
        vsLaunchGenRef.current += 1;
        setPvpRoom(room);
        setPvpRole(role);
        setPvpError(null);
        const eng = engineRef.current;
        if (eng) {
          eng.exitOnlinePvpMatch();
          eng.setPaused(true, 'manual');
        }
        setHasActiveMatch(false);
        setStatsOpen(false);
        setLabOpen(false);
        setScreen('online_lobby');
      },
      onPeerLeft: (reason) => {
        setPvpError(reason);
        engineRef.current?.setOnlineMetaUpdate({ peerDisconnected: true });
      },
      onError: (message) => {
        setPvpError(message);
      },
      onChat: (msg) => {
        setPvpChat((prev) => [...prev.slice(-19), msg]);
      },
      onGuestInput: (inp) => {
        engineRef.current?.receiveRemoteGuestInput(inp);
      },
      onHostState: (st) => {
        engineRef.current?.receiveRemoteHostState(st);
      },
      onHostEvent: (ev) => {
        engineRef.current?.receiveRemoteHostEvent(ev);
      },
    });
    pvpClientRef.current = client;
    return client;
  }, []);

  const handleOpenOnlinePvp = useCallback((): void => {
    engineRef.current?.playUiSound('click');
    setPvpError(null);
    const client = ensurePvpClient();
    if (client.getStatus() === 'disconnected' || client.getStatus() === 'error') {
      client.connectRoomServer();
    } else {
      client.requestRoomList();
    }
    setScreen('online_lobby');
  }, [ensurePvpClient]);

  const handleReturnToOnlineLobbyFromGame = useCallback((): void => {
    engineRef.current?.playUiSound('back');
    setStatsOpen(false);
    setLabOpen(false);
    const client = pvpClientRef.current;
    const onlineMeta = snapshotRef.current.online;
    if (client && client.getRoom() && !onlineMeta?.peerDisconnected) {
      client.returnToLobby();
      return;
    }
    client?.leaveRoom();
    engineRef.current?.exitOnlinePvpMatch();
    engineRef.current?.setPaused(true, 'manual');
    setHasActiveMatch(false);
    setScreen('online_lobby');
  }, []);

  const handleOnlineRematchVote = useCallback((): void => {
    engineRef.current?.playUiSound('click');
    pvpClientRef.current?.voteRematch();
  }, []);

  const handleCloseStats = useCallback((): void => {
    setStatsOpen((prev) => {
      if (!prev) return false;
      if (!wasPausedBeforeStatsRef.current) {
        engineRef.current?.setPaused(false);
      }
      return false;
    });
  }, []);

  const handleToggleStats = useCallback((): void => {
    setStatsOpen((prev) => {
      if (!prev) {
        wasPausedBeforeStatsRef.current = Boolean(snapshotRef.current.paused);
        setLabOpen(false);
        engineRef.current?.setPaused(true, 'manual');
        return true;
      }
      if (!wasPausedBeforeStatsRef.current) {
        engineRef.current?.setPaused(false);
      }
      return false;
    });
  }, []);

  // 同步当前界面状态与 3D 体育馆运镜模式、输入阻塞与菜单 BGM
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    const isMatchOverCeremony =
      snapshot.gameMode !== 'training' && snapshot.match.phase === 'match_over';
    const inLiveGameplay =
      screen === 'playing' &&
      !settingsOpen &&
      !statsOpen &&
      !labOpen &&
      !isMatchOverCeremony;
    eng.setUiBlockingInput(!inLiveGameplay);

    const usesLiveStadiumBackdrop =
      screen === 'title' || screen === 'hub' || screen === 'playing';
    eng.setBackgroundSuspended(!usesLiveStadiumBackdrop);

    if (screen === 'playing') {
      const inChampionPodium =
        (snapshot.gameMode === 'tournament' ||
          snapshot.gameMode === 'world_tour') &&
        snapshot.tournament.championWon &&
        snapshot.match.phase === 'match_over';
      eng.setShowcaseMode(inChampionPodium ? 'podium' : 'off');
    } else if (usesLiveStadiumBackdrop) {
      eng.setShowcaseMode('orbit');
    } else {
      eng.setShowcaseMode('off');
    }

    const shouldPlayMenuBgm =
      screen !== 'title' && screen !== 'playing' && screen !== 'vs_splash';
    eng.setMenuBgmActive(shouldPlayMenuBgm);
  }, [
    screen,
    settingsOpen,
    statsOpen,
    labOpen,
    snapshot.gameMode,
    snapshot.match.phase,
    snapshot.tournament.championWon,
  ]);

  // 全局 Esc 模态栈有序关闭
  useEffect(() => {
    if (!settingsOpen && !labOpen && !statsOpen) return;
    const handleModalEsc = (e: KeyboardEvent): void => {
      if (e.code !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (settingsOpen) {
        engineRef.current?.playUiSound('back');
        setSettingsOpen(false);
      } else if (labOpen) {
        engineRef.current?.playUiSound('back');
        setLabOpen(false);
      } else if (statsOpen) {
        engineRef.current?.playUiSound('back');
        handleCloseStats();
      }
    };
    window.addEventListener('keydown', handleModalEsc, true);
    return () => window.removeEventListener('keydown', handleModalEsc, true);
  }, [handleCloseStats, settingsOpen, labOpen, statsOpen]);

  // 局内 Tab 键切换实时技术战报
  useEffect(() => {
    const handleTabKey = (e: KeyboardEvent): void => {
      if (screen !== 'playing' || settingsOpen) return;
      if (
        snapshotRef.current.gameMode !== 'training' &&
        snapshotRef.current.match.phase === 'match_over'
      ) {
        return;
      }
      if (e.code === 'Tab') {
        e.preventDefault();
        handleToggleStats();
      }
    };
    window.addEventListener('keydown', handleTabKey);
    return () => window.removeEventListener('keydown', handleTabKey);
  }, [handleToggleStats, screen, settingsOpen]);

  // 监听整局完赛瞬间，结算生涯经验、段位、试炼星级与 18 枚成就勋章
  useEffect(() => {
    if (snapshot.match.phase !== 'match_over') {
      matchSettledGuardRef.current = false;
      return;
    }
    if (
      screen !== 'playing' ||
      snapshot.gameMode === 'training' ||
      matchSettledGuardRef.current
    ) {
      return;
    }

    matchSettledGuardRef.current = true;
    const outcome = settleMatchCareer(careerRef.current, snapshot);
    setCareer(outcome.updatedProfile);
    saveCareerProfile(outcome.updatedProfile);
    setSettlementOutcome(outcome);

    if (outcome.newlyUnlockedAchievements.length > 0) {
      engineRef.current?.playUiSound('achievement');
      setToastAchievements(outcome.newlyUnlockedAchievements);
    }
  }, [screen, snapshot]);

  // 成就吐司定时清理
  useEffect(() => {
    if (toastAchievements.length === 0) return;
    const timer = window.setTimeout(() => {
      setToastAchievements([]);
    }, 4800);
    return () => window.clearTimeout(timer);
  }, [toastAchievements]);

  const playHover = useCallback((): void => {
    engineRef.current?.playUiSound('hover');
  }, []);

  const playClick = useCallback((): void => {
    engineRef.current?.playUiSound('click');
  }, []);

  const playBack = useCallback((): void => {
    engineRef.current?.playUiSound('back');
  }, []);

  // 第 1 层 -> 第 2 层
  const handleTitleStart = useCallback((): void => {
    engineRef.current?.playUiSound('title_start');
    setScreen('hub');
  }, []);

  // 带赛前 3D 球员通道进场演出的正式开局入口（进通道瞬间立即配置对局并高优预挂载双方真实 3D 模型，确保进场零原型、零旧角色！）
  const triggerMatchWithVsSplash = useCallback(
    (context: VsSplashContext, executeEngineLaunch: () => void): void => {
      cancelShowcasePrewarm();
      const launchGen = ++vsLaunchGenRef.current;
      matchSettledGuardRef.current = false;
      setSettlementOutcome(null);
      setStatsOpen(false);
      setLabOpen(false);
      setVsContext(context);

      const eng = engineRef.current;
      if (eng) {
        eng.setPaused(true, 'manual');
        eng.setUiBlockingInput(true);
        executeEngineLaunch();
        pendingVsActionRef.current = null;

        const alreadyReady = eng.areActiveActorsReady();
        setVsAssetsReady(alreadyReady);
        if (!alreadyReady) {
          void eng.waitForActiveActorsReady(12000).then(() => {
            if (vsLaunchGenRef.current === launchGen) {
              setVsAssetsReady(true);
            }
          });
        }
      } else {
        pendingVsActionRef.current = executeEngineLaunch;
        setVsAssetsReady(true);
      }

      eng?.playUiSound('vs_clash');
      setScreen('vs_splash');
    },
    [],
  );

  const handleVsSplashFinished = useCallback((): void => {
    const eng = engineRef.current;
    pendingVsActionRef.current?.();
    pendingVsActionRef.current = null;
    setHasActiveMatch(true);
    setScreen('playing');
    if (eng) {
      eng.setShowcaseMode('off');
      eng.setUiBlockingInput(false);
      eng.setPaused(false);
      eng.playMatchIntro();
    }
  }, []);

  // 根据 pendingFlow 与备战草稿一次性提交开赛（严格遵守玩家非机器人与无自由选对手约束）
  const launchFlowNow = useCallback(
    (flow: PendingLaunchFlow, overridePlayerCharId?: CharacterId): void => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.unlockAudio();

      const rawPlayerId = overridePlayerCharId ?? setupDraft.playerCharId;
      const chosenPlayerId: CharacterId = isPlayableCharacter(rawPlayerId)
        ? rawPlayerId
        : DEFAULT_PLAYER_CHAR_ID;

      // 发球机自由练：等待主角与发球机真实 3D 模型挂载就绪后再展示训练馆，杜绝闪现老原型建模
      if (flow.mode === 'training') {
        cancelShowcasePrewarm();
        const launchGen = ++vsLaunchGenRef.current;
        playClick();
        matchSettledGuardRef.current = false;
        setSettlementOutcome(null);
        setStatsOpen(false);
        setLabOpen(false);
        const feedMode = flow.feedMode ?? setupDraft.feedMode;
        eng.setPaused(true, 'manual');
        eng.setUiBlockingInput(true);
        eng.setPlayerCharacter(chosenPlayerId);
        eng.setArenaTheme(setupDraft.arenaTheme);
        eng.setDynamicCourtEnabled(true);
        eng.setDifficulty(setupDraft.difficulty);
        eng.setFeedMode(feedMode);
        eng.setRuleVariant('surge');
        eng.setGameMode('training');
        setLabOptions(eng.getLabOptions());

        const enterTrainingCourt = (): void => {
          if (vsLaunchGenRef.current !== launchGen) return;
          setHasActiveMatch(true);
          setScreen('playing');
          eng.setShowcaseMode('off');
          eng.setUiBlockingInput(false);
          eng.setPaused(false);
        };
        if (eng.areActiveActorsReady()) {
          enterTrainingCourt();
        } else {
          void eng.waitForActiveActorsReady(10000).then(() => {
            enterTrainingCourt();
          });
        }
        return;
      }

      // 破界大师杯：4 站专属机器 BOSS 超频赛
      if (flow.mode === 'tournament') {
        const r0 = GRAND_PRIX_TEMPLATE[0];
        triggerMatchWithVsSplash(
          {
            stageHeading: `破界大师杯 · ${r0.roundTitle}`,
            playerCharId: chosenPlayerId,
            aiCharId: r0.opponentCharId,
            arenaId: r0.arenaId,
            difficulty: r0.difficulty,
            ruleVariant: 'surge',
            dynamicCourtEnabled: true,
          },
          () => {
            eng.setScoringMode(setupDraft.scoringMode);
            eng.startTournament(chosenPlayerId);
            setLabOptions(eng.getLabOptions());
          },
        );
        return;
      }

      // 世界巡回赛：4 站纯粹标准匹克球（无技能、无机关、绝无机器人）
      if (flow.mode === 'world_tour') {
        const tourRounds = buildWorldTourRounds(chosenPlayerId);
        const r0 = tourRounds[0];
        triggerMatchWithVsSplash(
          {
            stageHeading: `世界巡回赛 · ${r0.roundTitle}`,
            playerCharId: chosenPlayerId,
            aiCharId: r0.opponentCharId,
            arenaId: r0.arenaId,
            difficulty: r0.difficulty,
            ruleVariant: 'classic',
            dynamicCourtEnabled: false,
          },
          () => {
            eng.setScoringMode(setupDraft.scoringMode);
            eng.startWorldTour(chosenPlayerId);
            setLabOptions(eng.getLabOptions());
          },
        );
        return;
      }

      // 专项战术试炼：5 关固定非机器人陪练
      const mid = flow.trialMissionId ?? 1;
      const tDef =
        TRIAL_MISSIONS.find((m) => m.id === mid) ?? TRIAL_MISSIONS[0];
      triggerMatchWithVsSplash(
        {
          stageHeading: `专项战术试炼 · ${tDef.title}`,
          playerCharId: chosenPlayerId,
          aiCharId: tDef.opponentCharId,
          arenaId: tDef.arenaId,
          difficulty: tDef.difficulty,
          ruleVariant: 'surge',
          dynamicCourtEnabled: true,
        },
        () => {
          eng.setPlayerCharacter(chosenPlayerId);
          eng.setScoringMode('rally');
          eng.setRuleVariant('surge');
          eng.startTrialMission(tDef.id);
          setLabOptions(eng.getLabOptions());
        },
      );
    },
    [playClick, setupDraft, triggerMatchWithVsSplash],
  );

  // 巡回赛晋级下一站（统一支持破界大师杯 & 世界巡回赛）
  const handleAdvanceTournament = useCallback((): void => {
    const eng = engineRef.current;
    if (!eng) return;
    const rounds = snapshot.tournament.rounds;
    const isWorldTour =
      snapshot.gameMode === 'world_tour' ||
      snapshot.tournament.campaignKind === 'world_tour';
    const nextIdx = Math.min(
      Math.max(0, rounds.length - 1),
      snapshot.tournament.currentRound + 1,
    );
    const nextRd = rounds[nextIdx] ?? GRAND_PRIX_TEMPLATE[0];

    triggerMatchWithVsSplash(
      {
        stageHeading: `${isWorldTour ? '世界巡回赛' : '破界大师杯'} · ${nextRd.roundTitle}`,
        playerCharId: snapshot.playerCharId,
        aiCharId: nextRd.opponentCharId,
        arenaId: nextRd.arenaId,
        difficulty: nextRd.difficulty,
        ruleVariant: isWorldTour ? 'classic' : 'surge',
        dynamicCourtEnabled: !isWorldTour,
      },
      () => {
        eng.advanceTournamentRound();
      },
    );
  }, [
    snapshot.gameMode,
    snapshot.playerCharId,
    snapshot.tournament.campaignKind,
    snapshot.tournament.currentRound,
    snapshot.tournament.rounds,
    triggerMatchWithVsSplash,
  ]);

  // 完赛后直接挑战下一关试炼
  const handleStartTrialWithSplash = useCallback(
    (missionId: number): void => {
      const eng = engineRef.current;
      if (!eng) return;
      const tDef =
        TRIAL_MISSIONS.find((m) => m.id === missionId) ?? TRIAL_MISSIONS[0];
      const chosenPlayerId: CharacterId = isPlayableCharacter(
        snapshotRef.current.playerCharId,
      )
        ? snapshotRef.current.playerCharId
        : DEFAULT_PLAYER_CHAR_ID;
      setPendingFlow({
        mode: 'trials',
        ruleVariant: 'surge',
        trialMissionId: tDef.id,
      });

      triggerMatchWithVsSplash(
        {
          stageHeading: `专项战术试炼 · ${tDef.title}`,
          playerCharId: chosenPlayerId,
          aiCharId: tDef.opponentCharId,
          arenaId: tDef.arenaId,
          difficulty: tDef.difficulty,
          ruleVariant: 'surge',
          dynamicCourtEnabled: true,
        },
        () => {
          eng.setPlayerCharacter(chosenPlayerId);
          eng.setScoringMode('rally');
          eng.setRuleVariant('surge');
          eng.startTrialMission(tDef.id);
          setLabOptions(eng.getLabOptions());
        },
      );
    },
    [triggerMatchWithVsSplash],
  );

  const handleResumeActiveMatch = useCallback((): void => {
    const eng = engineRef.current;
    if (!eng) return;
    cancelShowcasePrewarm();
    const resumeGen = ++vsLaunchGenRef.current;
    playClick();
    eng.previewArenaBackdrop(snapshotRef.current.arenaTheme);
    eng.enforceCampaignOpponentIfNeeded();
    setStatsOpen(false);
    const enterResumedCourt = (): void => {
      if (vsLaunchGenRef.current !== resumeGen) return;
      setScreen('playing');
      eng.setShowcaseMode('off');
      eng.setUiBlockingInput(false);
      eng.setPaused(false);
    };
    if (eng.areActiveActorsReady()) {
      enterResumedCourt();
    } else {
      eng.setPaused(true, 'manual');
      eng.setUiBlockingInput(true);
      void eng.waitForActiveActorsReady(10000).then(() => {
        enterResumedCourt();
      });
    }
  }, [playClick]);

  const handleContinueActiveCampaign = useCallback((): void => {
    const curTour = snapshotRef.current.tournament;
    const currentRoundCompleted =
      curTour.active &&
      !curTour.championWon &&
      !curTour.eliminated &&
      Boolean(curTour.rounds[curTour.currentRound]?.completed);
    if (currentRoundCompleted) {
      handleAdvanceTournament();
      return;
    }
    handleResumeActiveMatch();
  }, [handleAdvanceTournament, handleResumeActiveMatch]);

  const handleReturnToMainHubFromGame = useCallback((): void => {
    playBack();
    if (snapshotRef.current.gameMode === 'online_pvp') {
      pvpClientRef.current?.leaveRoom();
      engineRef.current?.exitOnlinePvpMatch();
      setHasActiveMatch(false);
    }
    engineRef.current?.setPaused(true, 'manual');
    setStatsOpen(false);
    setLabOpen(false);
    setScreen('hub');
  }, [playBack]);

  const handleReturnToCampaignOrHub = useCallback((): void => {
    playBack();
    if (snapshot.gameMode === 'online_pvp') {
      handleReturnToOnlineLobbyFromGame();
      return;
    }
    engineRef.current?.setPaused(true, 'manual');
    setStatsOpen(false);
    if (snapshot.gameMode === 'tournament') {
      setCampaignKind('masters');
      setScreen('tournament_hub');
    } else if (snapshot.gameMode === 'world_tour') {
      setCampaignKind('world_tour');
      setScreen('tournament_hub');
    } else if (snapshot.gameMode === 'trials') {
      setTrainingSubTab('trials');
      setScreen('trials_hub');
    } else {
      setScreen('hub');
    }
  }, [handleReturnToOnlineLobbyFromGame, playBack, snapshot.gameMode]);

  const handleUpdateUserSettings = (
    partial: Partial<UserSettingsProfile>,
  ): void => {
    setUserSettings((prev) => {
      const next = { ...prev, ...partial };
      saveUserSettings(next);
      engineRef.current?.applyUserSettings(next);
      return next;
    });
  };

  const handleUploadModel = async (
    slot: CustomModelSlot,
    file: File,
  ): Promise<void> => {
    const eng = engineRef.current;
    if (!eng) return;
    const isHover = await eng.loadCustomModelFile(slot, file);
    setModelNames((prev) => ({ ...prev, [slot]: file.name }));
    if (slot === 'player' || slot === 'ai') {
      setHoverFlags((prev) => ({ ...prev, [slot]: isHover }));
    }
  };

  const handleResetModels = (): void => {
    engineRef.current?.resetCustomModels();
    engineRef.current?.setCustomModelScale(1);
    setCustomModelScale(1);
    setHoverFlags({ player: false, ai: false });
    setModelNames(DEFAULT_MODEL_NAMES);
  };

  const handleDropFile = (e: React.DragEvent<HTMLDivElement>): void => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.glb') && !lower.endsWith('.gltf')) return;

    const isAiSide =
      e.shiftKey || lower.includes('ai') || lower.includes('rival');
    const isPaddle = lower.includes('paddle') || lower.includes('racket');
    let inferredSlot: CustomModelSlot;
    if (lower.includes('machine') || lower.includes('launcher')) {
      inferredSlot = 'machine';
    } else if (lower.includes('bench')) {
      inferredSlot = 'bench';
    } else if (lower.includes('parasol') || lower.includes('umbrella')) {
      inferredSlot = 'parasol';
    } else if (lower.includes('tree')) {
      inferredSlot = 'tree';
    } else if (lower.includes('chair')) {
      inferredSlot = 'chair';
    } else if (lower.includes('umpire') || lower.includes('referee')) {
      inferredSlot = 'umpire';
    } else if (isPaddle) {
      inferredSlot = isAiSide ? 'aiPaddle' : 'playerPaddle';
    } else {
      inferredSlot = isAiSide ? 'ai' : 'player';
    }
    void handleUploadModel(inferredSlot, file);
  };

  const handleSelectDifficulty = (level: DifficultyLevel): void => {
    const eng = engineRef.current;
    if (!eng) return;
    playClick();
    eng.setDifficulty(level);
    setLabOptions(eng.getLabOptions());
  };

  const handleCycleArena = (): void => {
    const eng = engineRef.current;
    if (!eng) return;
    playClick();
    const curIdx = ARENA_THEME_IDS.indexOf(snapshot.arenaTheme);
    const nextArena = ARENA_THEME_IDS[(curIdx + 1) % ARENA_THEME_IDS.length];
    eng.setArenaTheme(nextArena);
  };

  const handleUpdatePhysics = (partial: Partial<PhysicsConfig>): void => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.updatePhysicsConfig(partial);
    setPhysicsCfg(eng.getPhysicsConfig());
  };

  const handleUpdateCharge = (partial: Partial<ChargeConfig>): void => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.updateChargeConfig(partial);
    setChargeCfg(eng.getChargeConfig());
  };

  const handleUpdateLabOptions = (
    partial: Partial<LabOverlayOptions>,
  ): void => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.setLabOptions(partial);
    setLabOptions(eng.getLabOptions());
  };

  const handleResetPhysics = (): void => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.resetPhysicsConfig();
    setPhysicsCfg(eng.getPhysicsConfig());
    setChargeCfg(eng.getChargeConfig());
  };

  const canResumeMatch =
    hasActiveMatch &&
    snapshot.match.phase !== 'match_over' &&
    snapshot.gameMode !== 'online_pvp';
  const hasOngoingCampaign =
    hasActiveMatch &&
    (snapshot.gameMode === 'tournament' ||
      snapshot.gameMode === 'world_tour') &&
    snapshot.tournament.active &&
    !snapshot.tournament.championWon &&
    !snapshot.tournament.eliminated;
  const preserveEngineMatchState = canResumeMatch || hasOngoingCampaign;
  const setupPreviewSnapshot = applySetupDraftToSnapshot(
    snapshot,
    setupDraft,
    pendingFlow,
  );
  const tournamentViewSnapshot: HudSnapshot = hasOngoingCampaign
    ? {
        ...snapshot,
        muted: snapshot.muted,
      }
    : setupPreviewSnapshot;
  const activeUiArena =
    screen === 'char_select' && pendingFlow.mode === 'training'
      ? setupDraft.arenaTheme
      : snapshot.arenaTheme;

  return (
    <div
      className="app-shell"
      data-arena={activeUiArena}
      data-screen={screen}
      data-mobile={mobileViewport.isMobileLayout ? 'true' : 'false'}
      data-orientation={mobileViewport.isPortrait ? 'portrait' : 'landscape'}
      data-touch={touchControlsActive ? 'true' : 'false'}
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragActive) setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={handleDropFile}
    >
      {/* 底层常驻实时 3D WebGL2 体育馆画布 */}
      <div ref={containerRef} className="canvas-stage" />

      {webglError && (
        <div
          className="pop-modal-backdrop"
          role="alertdialog"
          aria-label="3D 渲染初始化失败"
        >
          <div className="pop-sheet-modal">
            <header className="psm-header">
              <div>
                <h2>3D 体育馆引擎初始化受阻</h2>
                <small>未能创建 WebGL 硬件加速渲染上下文</small>
              </div>
            </header>
            <div className="psm-body">
              <p style={{ margin: '0 0 12px', lineHeight: 1.6 }}>
                系统检测到浏览器 WebGL 接口暂不可用（{webglError}）。请确认已开启浏览器硬件加速，或点击下方按钮重试。
              </p>
            </div>
            <footer className="psm-footer">
              <button
                type="button"
                className="toy-btn cream"
                onClick={() => setSettingsOpen(true)}
              >
                <span>打开系统设置</span>
              </button>
              <button
                type="button"
                className="toy-btn primary-giant"
                onClick={() => setEngineRetryTick((n) => n + 1)}
              >
                <strong>重试初始化 3D 赛场</strong>
              </button>
            </footer>
          </div>
        </div>
      )}

      {dragActive && (
        <div className="glb-drop-banner">
          松开鼠标装入 `.glb` 模型（默认替换玩家 · 文件名含 ai 或按住 Shift 替换对手 · 含 paddle 替换球拍）
        </div>
      )}

      {/* 第 1 层：极简开场标题屏 */}
      {screen === 'title' && (
        <TitleScreen
          career={career}
          muted={snapshot.muted}
          modalOpen={settingsOpen || labOpen}
          onStartGame={handleTitleStart}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onHoverSound={playHover}
        />
      )}

      {/* 第 2 层：精简 4 模式主大厅 */}
      {screen === 'hub' && (
        <MainHub
          muted={snapshot.muted}
          hasActiveMatch={canResumeMatch}
          onResumeActiveMatch={handleResumeActiveMatch}
          onOpenMasters={() => {
            playClick();
            setCampaignKind('masters');
            setScreen('tournament_hub');
          }}
          onOpenWorldTour={() => {
            playClick();
            setCampaignKind('world_tour');
            setScreen('tournament_hub');
          }}
          onOpenOnlinePvp={handleOpenOnlinePvp}
          onOpenTrainingHub={() => {
            playClick();
            setScreen('trials_hub');
          }}
          onOpenCodex={() => {
            playClick();
            setCodexTab('heroes');
            setScreen('codex');
          }}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onHoverSound={playHover}
        />
      )}

      {/* 第 3 层 A：破界大师杯 & 世界巡回赛固定赛程大厅 */}
      {screen === 'tournament_hub' && (
        <TournamentHub
          campaignKind={campaignKind}
          snapshot={tournamentViewSnapshot}
          career={career}
          hasActiveMatch={canResumeMatch}
          onResumeActiveMatch={handleResumeActiveMatch}
          onBack={() => {
            playBack();
            setScreen('hub');
          }}
          onProceedToCharSelect={(kind) => {
            playClick();
            const safePlayer = isPlayableCharacter(setupDraft.playerCharId)
              ? setupDraft.playerCharId
              : DEFAULT_PLAYER_CHAR_ID;
            const firstOpp =
              kind === 'masters'
                ? GRAND_PRIX_TEMPLATE[0].opponentCharId
                : buildWorldTourRounds(safePlayer)[0].opponentCharId;
            setSetupDraft((prev) => ({ ...prev, aiCharId: firstOpp }));
            if (!preserveEngineMatchState) {
              engineRef.current?.setLoadout('ai', firstOpp);
            }
            setPendingFlow({
              mode: kind === 'masters' ? 'tournament' : 'world_tour',
              ruleVariant: kind === 'masters' ? 'surge' : 'classic',
              campaignKind: kind,
            });
            setPreviousMenuScreen('tournament_hub');
            setScreen('char_select');
          }}
          onContinueActiveCampaign={handleContinueActiveCampaign}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onHoverSound={playHover}
        />
      )}

      {/* 第 3 层 A2：实时双人联机对战大厅（房间号/公开大厅/跨网免服直连） */}
      {screen === 'online_lobby' && (
        <OnlineLobbyScreen
          muted={snapshot.muted}
          hasActiveMatch={canResumeMatch}
          onResumeActiveMatch={handleResumeActiveMatch}
          onBack={() => {
            playBack();
            setPvpChat([]);
            setPvpError(null);
            setScreen('hub');
          }}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onHoverSound={playHover}
          onClickSound={playClick}
          connectionStatus={pvpStatus}
          connectionMode={pvpMode}
          connectionDetail={pvpDetail}
          pingMs={pvpPingMs}
          wsUrl={pvpWsUrl}
          onReconnectServer={(customUrl) => {
            saveCustomWsUrl(customUrl);
            const nextUrl = resolveDefaultWsUrl();
            setPvpWsUrl(nextUrl);
            setPvpError(null);
            ensurePvpClient().connectRoomServer(nextUrl);
          }}
          playerName={onlinePlayerName}
          onChangePlayerName={(nextName) => {
            const cleaned = nextName.slice(0, 14);
            setOnlinePlayerName(cleaned);
            try {
              window.localStorage.setItem('paddle_shift_pvp_name', cleaned);
            } catch {
              // 忽略存储错误
            }
            if (pvpRoom) {
              pvpClientRef.current?.updateLobby({ name: cleaned });
            }
          }}
          selectedCharId={
            isPlayableCharacter(setupDraft.playerCharId)
              ? setupDraft.playerCharId
              : DEFAULT_PLAYER_CHAR_ID
          }
          onSelectChar={(cid) => {
            const safeCid = isPlayableCharacter(cid)
              ? cid
              : DEFAULT_PLAYER_CHAR_ID;
            setSetupDraft((prev) => ({ ...prev, playerCharId: safeCid }));
            if (pvpRoom) {
              pvpClientRef.current?.updateLobby({ charId: safeCid });
            }
          }}
          room={pvpRoom}
          role={pvpRole}
          publicRooms={pvpPublicRooms}
          chatMessages={pvpChat}
          errorMessage={pvpError}
          onRefreshRooms={() => ensurePvpClient().requestRoomList()}
          onCreateRoom={(opts) => {
            setPvpError(null);
            setPvpChat([]);
            const safeCid = isPlayableCharacter(setupDraft.playerCharId)
              ? setupDraft.playerCharId
              : DEFAULT_PLAYER_CHAR_ID;
            ensurePvpClient().createRoom({
              name: onlinePlayerName.trim() || '房主球手',
              charId: safeCid,
              ...opts,
            });
          }}
          onJoinRoom={(code) => {
            setPvpError(null);
            setPvpChat([]);
            const safeCid = isPlayableCharacter(setupDraft.playerCharId)
              ? setupDraft.playerCharId
              : DEFAULT_PLAYER_CHAR_ID;
            ensurePvpClient().joinRoom(
              code,
              onlinePlayerName.trim() || '客队球手',
              safeCid,
            );
          }}
          onLeaveRoom={() => {
            pvpClientRef.current?.leaveRoom();
            setPvpChat([]);
            setPvpError(null);
            pvpClientRef.current?.requestRoomList();
          }}
          onUpdateRoomConfig={(patch) => {
            pvpClientRef.current?.updateLobby(patch);
          }}
          onStartMatch={() => {
            setPvpError(null);
            pvpClientRef.current?.startMatch();
          }}
          onSendChat={(text) => {
            pvpClientRef.current?.sendChat(text);
          }}
          onCreateP2pOffer={async (opts) => {
            setPvpError(null);
            setPvpChat([]);
            const safeCid = isPlayableCharacter(setupDraft.playerCharId)
              ? setupDraft.playerCharId
              : DEFAULT_PLAYER_CHAR_ID;
            return ensurePvpClient().createWebRtcHostOffer({
              name: onlinePlayerName.trim() || '房主球手',
              charId: safeCid,
              ...opts,
            });
          }}
          onAcceptP2pOffer={async (offerToken) => {
            setPvpError(null);
            setPvpChat([]);
            const safeCid = isPlayableCharacter(setupDraft.playerCharId)
              ? setupDraft.playerCharId
              : DEFAULT_PLAYER_CHAR_ID;
            return ensurePvpClient().acceptWebRtcHostOffer(
              offerToken,
              onlinePlayerName.trim() || '客队球手',
              safeCid,
            );
          }}
          onCompleteP2pAnswer={async (answerToken) => {
            setPvpError(null);
            await ensurePvpClient().completeWebRtcHostAnswer(answerToken);
          }}
        />
      )}

      {/* 第 3 层 B：试炼与训练内容选择页（专项试炼 5 关 + 发球机 5 球路） */}
      {screen === 'trials_hub' && (
        <TrialsTowerHub
          snapshot={setupPreviewSnapshot}
          career={career}
          initialTab={trainingSubTab}
          initialMissionId={pendingFlow.trialMissionId ?? 1}
          initialFeedMode={pendingFlow.feedMode ?? setupDraft.feedMode}
          hasActiveMatch={canResumeMatch}
          onResumeActiveMatch={handleResumeActiveMatch}
          onBack={() => {
            playBack();
            setScreen('hub');
          }}
          onProceedToCharSelect={(sel: TrainingSelectionPayload) => {
            playClick();
            if (sel.mode === 'trials') {
              const mid = sel.trialMissionId ?? 1;
              const tDef =
                TRIAL_MISSIONS.find((m) => m.id === mid) ?? TRIAL_MISSIONS[0];
              setTrainingSubTab('trials');
              setSetupDraft((prev) => ({
                ...prev,
                aiCharId: tDef.opponentCharId,
              }));
              if (!preserveEngineMatchState) {
                engineRef.current?.setLoadout('ai', tDef.opponentCharId);
              }
              setPendingFlow({
                mode: 'trials',
                ruleVariant: 'surge',
                trialMissionId: mid,
              });
            } else {
              const fm = sel.feedMode ?? 'drive';
              setTrainingSubTab('machine');
              setSetupDraft((prev) => ({ ...prev, feedMode: fm }));
              setPendingFlow({
                mode: 'training',
                ruleVariant: 'surge',
                feedMode: fm,
              });
            }
            setPreviousMenuScreen('trials_hub');
            setScreen('char_select');
          }}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onHoverSound={playHover}
        />
      )}

      {/* 第 3 层 C：统一「图鉴」页（选手与球拍 / 三大体育馆 / 战术手册 / 选手执照与 18 枚勋章） */}
      {screen === 'codex' && (
        <CodexAcademyScreen
          snapshot={setupPreviewSnapshot}
          career={career}
          initialTab={codexTab}
          hasActiveMatch={canResumeMatch}
          onResumeActiveMatch={handleResumeActiveMatch}
          onBack={() => {
            playBack();
            setScreen('hub');
          }}
          onLaunchPracticeWithHero={(cid) => {
            const safeCid = isPlayableCharacter(cid)
              ? cid
              : DEFAULT_PLAYER_CHAR_ID;
            setSetupDraft((prev) => ({ ...prev, playerCharId: safeCid }));
            launchFlowNow(
              { mode: 'training', ruleVariant: 'surge', feedMode: 'drive' },
              safeCid,
            );
          }}
          onUpdateAvatar={(cid) => {
            const safeCid = isPlayableCharacter(cid)
              ? cid
              : DEFAULT_PLAYER_CHAR_ID;
            playClick();
            setCareer((prev) => {
              const next = { ...prev, avatarCharId: safeCid };
              saveCareerProfile(next);
              return next;
            });
          }}
          onUpdateTitle={(title) => {
            playClick();
            setCareer((prev) => {
              const next = { ...prev, equippedTitle: title };
              saveCareerProfile(next);
              return next;
            });
          }}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onHoverSound={playHover}
        />
      )}

      {/* 第 4 层：独立出战英雄选择页（仅限 6 位非机器人全明星，无选对手控件） */}
      {screen === 'char_select' && (
        <CharacterSelectScreen
          snapshot={setupPreviewSnapshot}
          career={career}
          flow={pendingFlow}
          hasActiveMatch={canResumeMatch}
          onResumeActiveMatch={handleResumeActiveMatch}
          onBack={() => {
            playBack();
            if (preserveEngineMatchState) {
              engineRef.current?.previewArenaBackdrop(snapshot.arenaTheme);
            }
            setScreen(previousMenuScreen);
          }}
          onSelectPlayerCharacter={(cid: CharacterId) => {
            const safeCid = isPlayableCharacter(cid)
              ? cid
              : DEFAULT_PLAYER_CHAR_ID;
            playClick();
            const nextWorldTourOpp =
              pendingFlow.mode === 'world_tour'
                ? buildWorldTourRounds(safeCid)[0].opponentCharId
                : null;
            setSetupDraft((prev) => ({
              ...prev,
              playerCharId: safeCid,
              ...(nextWorldTourOpp ? { aiCharId: nextWorldTourOpp } : {}),
            }));
            if (!preserveEngineMatchState) {
              if (nextWorldTourOpp) {
                engineRef.current?.setLoadout('ai', nextWorldTourOpp);
              }
              engineRef.current?.setPlayerCharacter(safeCid);
            }
          }}
          onChangeArena={(aid: ArenaThemeId) => {
            playClick();
            setSetupDraft((prev) => ({ ...prev, arenaTheme: aid }));
            engineRef.current?.previewArenaBackdrop(aid);
            if (!preserveEngineMatchState) {
              engineRef.current?.setArenaTheme(aid);
            }
          }}
          onChangeScoringMode={(scoring: ScoringMode) => {
            playClick();
            setSetupDraft((prev) => ({ ...prev, scoringMode: scoring }));
            if (!preserveEngineMatchState) {
              engineRef.current?.setScoringMode(scoring);
            }
          }}
          onChangeDifficulty={(level: DifficultyLevel) => {
            playClick();
            setSetupDraft((prev) => ({ ...prev, difficulty: level }));
            if (!preserveEngineMatchState) {
              engineRef.current?.setDifficulty(level);
              if (engineRef.current) {
                setLabOptions(engineRef.current.getLabOptions());
              }
            }
          }}
          onLaunchMatch={() => launchFlowNow(pendingFlow)}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onHoverSound={playHover}
        />
      )}

      {/* 赛前精准斜切 VS 加载演出 */}
      {screen === 'vs_splash' && (
        <VsLoadingSplash
          context={vsContext}
          modalOpen={settingsOpen || labOpen}
          assetsReady={vsAssetsReady}
          onFinish={handleVsSplashFinished}
        />
      )}

      {/* 局内放大广播级 HUD + 底部左右双解说员滚动播报台 + 战术暂停 + 赛后结算 */}
      <HudOverlay
        visible={screen === 'playing'}
        snapshot={snapshot}
        settlementOutcome={settlementOutcome}
        toastAchievements={toastAchievements}
        showAnnouncementCallouts={userSettings.showAnnouncementCallouts}
        onSkipCinematic={() => engineRef.current?.skipCinematic()}
        labOpen={labOpen}
        statsOpen={statsOpen}
        onReturnToMainHub={handleReturnToMainHubFromGame}
        onReturnToCampaignOrHub={handleReturnToCampaignOrHub}
        onOpenSettings={() => setSettingsOpen(true)}
        onToggleStats={handleToggleStats}
        onCycleArena={handleCycleArena}
        onSelectDifficulty={handleSelectDifficulty}
        onSelectFeedMode={(mode) => engineRef.current?.setFeedMode(mode)}
        onManualFeed={() => engineRef.current?.triggerManualFeed()}
        onServeReady={() => engineRef.current?.enterServeReady()}
        onRestartMatch={() => {
          const curSnap = snapshotRef.current;
          if (
            (curSnap.gameMode === 'tournament' ||
              curSnap.gameMode === 'world_tour') &&
            curSnap.tournament.active &&
            curSnap.tournament.championWon
          ) {
            const isWorldTour =
              curSnap.gameMode === 'world_tour' ||
              curSnap.tournament.campaignKind === 'world_tour';
            launchFlowNow(
              {
                mode: isWorldTour ? 'world_tour' : 'tournament',
                ruleVariant: isWorldTour ? 'classic' : 'surge',
                campaignKind: isWorldTour ? 'world_tour' : 'masters',
              },
              curSnap.playerCharId,
            );
            return;
          }
          playClick();
          matchSettledGuardRef.current = false;
          setSettlementOutcome(null);
          setStatsOpen(false);
          engineRef.current?.setPaused(false);
          engineRef.current?.restartMatch();
        }}
        onAdvanceTournament={handleAdvanceTournament}
        onStartTrialMission={handleStartTrialWithSplash}
        onCycleCamera={() => engineRef.current?.cycleCamera()}
        onToggleLab={() => setLabOpen((v) => !v)}
        onToggleMute={() => engineRef.current?.toggleMute()}
        onResume={() => {
          playClick();
          engineRef.current?.setPaused(false);
        }}
        onTogglePause={() =>
          engineRef.current?.setPaused(!snapshot.paused, 'manual')
        }
        onOnlineRematch={handleOnlineRematchVote}
        onReturnToOnlineLobby={handleReturnToOnlineLobbyFromGame}
        onHoverSound={playHover}
        touchControlsActive={touchControlsActive}
        isMobileLandscape={mobileViewport.isMobileLandscape}
        onVirtualMove={handleVirtualMove}
        onVirtualButton={handleVirtualButton}
        onVirtualAction={handleVirtualAction}
        onVirtualAim={handleVirtualAim}
        onClearVirtualAim={handleClearVirtualAim}
        onClearVirtualInputs={handleClearVirtualInputs}
      />

      {/* 全局系统设置弹窗 */}
      <SettingsModal
        open={settingsOpen}
        muted={snapshot.muted}
        cameraLabel={snapshot.cameraLabel}
        settings={userSettings}
        labOptions={labOptions}
        onUpdateSettings={handleUpdateUserSettings}
        onUpdateLabOptions={handleUpdateLabOptions}
        onToggleMute={() => engineRef.current?.toggleMute()}
        onCycleCamera={() => engineRef.current?.cycleCamera()}
        onOpenLabDrawer={() => setLabOpen(true)}
        onResetCareerData={() => {
          const fresh = resetCareerProfile();
          setCareer(fresh);
          setSettlementOutcome(null);
        }}
        onClose={() => {
          playBack();
          setSettingsOpen(false);
        }}
        onHoverSound={playHover}
      />

      {/* 3D 模型热插拔工坊 & 物理实验室抽屉 */}
      <PhysicsLabDrawer
        open={labOpen}
        snapshot={snapshot}
        physicsConfig={physicsCfg}
        chargeConfig={chargeCfg}
        labOptions={labOptions}
        modelNames={modelNames}
        customModelScale={customModelScale}
        hoverFlags={hoverFlags}
        onToggleHover={(role, enabled) => {
          setHoverFlags((prev) => ({ ...prev, [role]: enabled }));
          engineRef.current?.setCharacterHoverMode(role, enabled);
        }}
        onChangeModelScale={(s) => {
          setCustomModelScale(s);
          engineRef.current?.setCustomModelScale(s);
        }}
        onUploadModel={handleUploadModel}
        onRotateModel={(slot) => engineRef.current?.rotateCustomModel(slot)}
        onResetModels={handleResetModels}
        onUpdatePhysics={handleUpdatePhysics}
        onUpdateCharge={handleUpdateCharge}
        onUpdateLabOptions={handleUpdateLabOptions}
        onReset={handleResetPhysics}
        onClose={() => setLabOpen(false)}
      />
    </div>
  );
};

export default App;
