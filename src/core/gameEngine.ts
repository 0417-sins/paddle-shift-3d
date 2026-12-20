import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { AiController } from '../ai/aiController';
import { SoundEngine } from '../audio/soundEngine';
import {
  OnlineHudInfo,
  PvpInputPacket,
  PvpRole,
  PvpStatePacket,
  PvpVfxEvent,
} from '../net/pvpTypes';
import { ARENA_THEMES } from '../config/arenaConfig';
import {
  AI_BOUNDS,
  COURT_HALF_LENGTH,
  PLAYER_BOUNDS,
  getServePositions,
} from '../config/courtConfig';
import {
  DifficultyLevel,
  DifficultyProfile,
  getDifficultyProfile,
} from '../config/difficultyConfig';
import {
  DEFAULT_PHYSICS_CONFIG,
  PhysicsConfig,
  clonePhysicsConfig,
} from '../config/physicsConfig';
import {
  CHARACTER_ROSTER,
  DEFAULT_PLAYER_CHAR_ID,
  getCharacterProfile,
  getCorePaddleProfile,
  isPlayableCharacter,
} from '../config/rosterConfig';
import { ChargeConfig, DEFAULT_CHARGE_CONFIG } from '../config/shotConfig';
import {
  InputManager,
  InputSnapshot,
  StepInputBuffer,
  VirtualHoldButton,
  VirtualPulseAction,
  computeAimDirection,
  computeMobileTouchAimDirection,
} from '../input/inputManager';
import { TournamentManager, TrialsManager } from '../modes/campaignModes';
import {
  StepEnvironment,
  TrajectoryPrediction,
  createIdleBallState,
  predictTrajectory,
  stepBall,
} from '../physics/ballPhysics';
import { cloneV3, lenV3 } from '../physics/vec3';
import {
  DEFAULT_CAMERA_BASIS,
  createInitialAiState,
  createInitialPlayerState,
  updatePlayer,
} from '../player/playerController';
import { BallRenderer, getActiveZoneAnchor } from '../render/ballRenderer';
import {
  CameraController,
  ShowcaseCameraMode,
} from '../render/cameraController';
import { CourtRenderer } from '../render/courtRenderer';
import { EffectsRenderer, getShotTrailStyle } from '../render/effectsRenderer';
import * as gltfModelAdapter from '../render/gltfModelAdapter';
import {
  CustomModelSlot,
  GlbLoadPriority,
  ScenePropSlot,
  buildNormalizedCharacterAsset,
  buildNormalizedPaddleAsset,
  buildNormalizedPropAsset,
  disposeObject3DResources,
  fetchAndParseGlbUrl,
  fetchCachedGlbBuffer,
  parseGlbBuffer,
  resolveModelUrl,
} from '../render/gltfModelAdapter';
import { PlayerRenderer } from '../render/playerRenderer';
import { MatchRules } from '../rules/matchRules';
import {
  DEFAULT_REACH_PROFILE,
  ReachProfile,
  computeShotLaunch,
  evaluateSwingContact,
  isSmashEligible,
} from '../shot/shotSystem';
import {
  FLOW_TIME_SCALE,
  GUARD_MAX,
  checkHoloCloneIntercept,
  evaluateStabilityGuardOnHit,
  gainSurge,
  maybeCreateBreakBeacon,
  tickHazardsAndAffectActors,
  triggerOverdriveOnBounce,
  triggerOverdriveOnLaunch,
  tryArmOverdrive,
  updateFlowShift,
} from '../surge/surgeSystem';
import { BallMachine, formatLandingLabel } from '../training/ballMachine';
import {
  ArenaThemeId,
  BallState,
  BreakBeacon,
  CampaignKind,
  CharacterId,
  ContactZone,
  CorePaddleId,
  CourtHazardZone,
  CrowdMood,
  FeedMode,
  GameMode,
  HudSnapshot,
  LabOverlayOptions,
  LandingRecord,
  MatchStatsSnapshot,
  PlayerState,
  RuleVariant,
  ScoringMode,
  ShotFeedback,
  ShotType,
  Side,
  TimingQuality,
  Vec3,
} from '../types/gameTypes';

export type HudListener = (snapshot: HudSnapshot) => void;

type ArenaExtraPropSlot =
  | 'billboard'
  | 'trophy'
  | 'podium'
  | 'scoreboard'
  | 'lantern'
  | 'palm'
  | 'torch'
  | 'neonRing';

type ManifestExtraSlot =
  | 'spectatorA'
  | 'spectatorB'
  | 'spectatorC'
  | 'stadiumSeat'
  | 'pickleball'
  | ArenaExtraPropSlot;

const ARENA_EXTRA_PROP_HEIGHTS: Record<ArenaExtraPropSlot, number> = {
  billboard: 0.85,
  trophy: 0.95,
  podium: 0.68,
  scoreboard: 3.6,
  lantern: 2.4,
  palm: 3.4,
  torch: 2.8,
  neonRing: 1.9,
};

type StadiumCrowdCapable = CourtRenderer & {
  setCrowdState?: (mood: CrowdMood) => void;
  getCrowdState?: () => CrowdMood;
  update?: (
    dt: number,
    windSpeedXOrBallPos?: number | Vec3,
    ballPos?: Vec3,
  ) => void;
  setCustomSpectatorVariant?: (
    variantIndex: 0 | 1 | 2,
    gltf: GLTF | null,
  ) => void;
  setCustomStadiumSeatModel?: (gltf: GLTF | null) => void;
  setCustomArenaExtraProp?: (
    slot: ArenaExtraPropSlot,
    protoGroup: THREE.Group | null,
  ) => void;
};

type CustomBallCapable = BallRenderer & {
  setCustomBallGroup?: (group: THREE.Group | null) => void;
};

function createEmptyMatchStats(): MatchStatsSnapshot {
  return {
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
  };
}

/**
 * PADDLE SHIFT V3.0 主游戏引擎：
 * 统管 Three.js 场景、1/120s 确定性物理步进、超频聚能与心流感知系统、10 位角色与 10 把本命核心球拍、
 * 三大动态主题体育馆与观众欢呼系统、破界大师杯、世界巡回赛、试炼与发球机训练馆。
 */
export class GameEngine {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly cameraController: CameraController;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private backgroundSuspended = false;
  private readonly courtRenderer: CourtRenderer;
  private readonly playerRenderer: PlayerRenderer;
  private readonly aiRenderer: PlayerRenderer;
  private readonly ballRenderer: BallRenderer;
  private readonly effectsRenderer: EffectsRenderer;
  private readonly soundEngine: SoundEngine;
  private readonly inputManager: InputManager;
  private readonly stepInputBuffer = new StepInputBuffer();
  private readonly ballMachine: BallMachine;
  private readonly matchRules: MatchRules;
  private readonly aiController: AiController;
  private readonly tournamentMgr = new TournamentManager();
  private readonly trialsMgr = new TrialsManager();

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndcPointer = new THREE.Vector2();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly groundHit = new THREE.Vector3();

  private gameMode: GameMode = 'world_tour';
  private ruleVariant: RuleVariant = 'classic';
  private difficulty: DifficultyLevel = 'normal';
  private arenaTheme: ArenaThemeId = 'sunshine_coast';
  private dynamicCourtEnabled = false;

  private playerCharId: CharacterId = DEFAULT_PLAYER_CHAR_ID;
  private playerPaddleId: CorePaddleId = 'cream_bubble';
  private aiCharId: CharacterId = 'baobao';
  private aiPaddleId: CorePaddleId = 'shell_wave';
  private crowdMood: CrowdMood = 'idle';

  private hazards: CourtHazardZone[] = [];
  private nextHazardId = 1;
  private beacon: BreakBeacon | null = null;
  private windSpeedX = 0;
  private windPhase = 0;
  private portalPhase = 0;
  private showPodium = false;

  private physicsConfig: PhysicsConfig = clonePhysicsConfig(DEFAULT_PHYSICS_CONFIG);
  private chargeConfig: ChargeConfig = { ...DEFAULT_CHARGE_CONFIG };
  private labOptions: LabOverlayOptions = {
    showTrajectories: false,
    showLandingGuide: true,
    showReachRing: false,
  };

  private player: PlayerState = createInitialPlayerState();
  private aiPlayer: PlayerState = createInitialAiState();
  private ball: BallState = createIdleBallState();
  private prevBallPos: Vec3 = cloneV3(this.ball.pos);
  private currentPrediction: TrajectoryPrediction | null = null;
  private actualTrail: Vec3[] = [];
  private currentShotIsServe = false;

  private paused = false;
  private pauseReason: 'manual' | 'blur' | null = null;
  private uiBlockingInput = false;
  private rafId = 0;
  private lastFrameMs = 0;
  private accumulator = 0;
  private hudEmitTimer = 0;
  private fpsAccumTime = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private lastPhysicsStepMs = 0;
  private idleRenderAccum = 0;

  private rallyCount = 0;
  private bestRally = 0;
  private shotsAttempted = 0;
  private shotsInCourt = 0;
  private playerShotSeq = 0;

  // ==================== 双人实时联机对战状态（房主权威 + 客队北侧镜像视角） ====================
  private onlineSession: {
    role: PvpRole;
    roomCode: string;
    hostName: string;
    guestName: string;
    pingMs: number;
    peerDisconnected: boolean;
    rematchLocalReady: boolean;
    rematchPeerReady: boolean;
  } | null = null;
  private onlineBridge: {
    onSendGuestInput?: (inp: PvpInputPacket) => void;
    onSendHostState?: (state: PvpStatePacket) => void;
    onSendHostEvent?: (ev: PvpVfxEvent) => void;
  } | null = null;
  private onlineHostKeepAliveTimer: number | null = null;
  private lastHostRafMs = 0;
  private remoteGuestInput: PvpInputPacket = {
    seq: 0,
    worldMoveX: 0,
    worldMoveZ: 0,
    sprint: false,
    leftDown: false,
    rightDown: false,
    curveDown: false,
    justPressedLeft: false,
    justPressedRight: false,
    justPressedCurve: false,
    justPressedJump: false,
    justPressedDive: false,
    justPressedCancelCharge: false,
    justPressedServeReady: false,
    flowDown: false,
    justPressedOverdrive: false,
    aimDir: { x: 0, y: 0, z: 1 },
  };
  private guestPendingEdges = {
    justPressedLeft: false,
    justPressedRight: false,
    justPressedCurve: false,
    justPressedJump: false,
    justPressedDive: false,
    justPressedCancelCharge: false,
    justPressedServeReady: false,
    justPressedOverdrive: false,
  };
  private pvpInputSeq = 0;
  private pvpStateSeq = 0;
  private pvpInputSendAccum = 0;
  private pvpStateSendAccum = 0;
  private pvpBallResetSeq = 0;
  private guestLastBallResetSeq = -1;
  private guestSyncTarget: PvpStatePacket | null = null;
  private hitStopTimer = 0;
  private ultimateSlowMoTimer = 0;
  private shoeSqueakCooldown = 0;
  private lastPlayerVelX = 0;
  private lastPlayerVelZ = 0;
  private cinematicMeta: {
    kind: 'none' | 'intro' | 'ultimate' | 'celebration';
    actorName?: string;
    skillName?: string;
    accentHex?: string;
    headline?: string;
  } = { kind: 'none' };
  private lastSettledRallyFlag = false;
  private lastMatchOverFlag = false;
  private lastFeedback: ShotFeedback | null = null;
  private matchStats: MatchStatsSnapshot = createEmptyMatchStats();
  private lastPlayerShotType: ShotType = 'drive';
  private statusBanner = '破界对决就绪：移动鼠标瞄准对角绿区，按住左键蓄力发球';

  private readonly listeners = new Set<HudListener>();
  private readonly missingGlbCache = new Set<string>();
  private readonly slotLoadGen: Record<string, number> = {};
  private manualCharOverride: Record<Side, boolean> = {
    player: false,
    ai: false,
  };
  private manualPaddleOverride: Record<Side, boolean> = {
    player: false,
    ai: false,
  };
  private loadedRosterCharId: Record<Side, CharacterId | null> = {
    player: null,
    ai: null,
  };
  private loadedRosterPaddleId: Record<Side, CorePaddleId | null> = {
    player: null,
    ai: null,
  };
  private inflightRosterCharId: Record<Side, CharacterId | null> = {
    player: null,
    ai: null,
  };
  private inflightRosterPaddleId: Record<Side, CorePaddleId | null> = {
    player: null,
    ai: null,
  };
  private activeCharTasks: Record<Side, Promise<void>> = {
    player: Promise.resolve(),
    ai: Promise.resolve(),
  };
  private activePaddleTasks: Record<Side, Promise<void>> = {
    player: Promise.resolve(),
    ai: Promise.resolve(),
  };
  private manifestData: Partial<
    Record<CustomModelSlot | 'paddle' | ManifestExtraSlot, string>
  > | null = null;
  private manifestConfigPromise: Promise<void> = Promise.resolve();
  private manifestConfigPending = false;
  private readonly loadedManifestSlots = new Set<string>();
  private readonly inflightManifestSlots = new Map<string, Promise<void>>();
  private readonly onToggleLab?: () => void;
  private resizeObserver: ResizeObserver | null = null;
  private disposed = false;

  constructor(container: HTMLElement, onToggleLab?: () => void) {
    this.container = container;
    this.onToggleLab = onToggleLab;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#E8F1FA');

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    const isTouchOrCompact =
      typeof window !== 'undefined' &&
      ((typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches) ||
        window.innerWidth <= 900);
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, isTouchOrCompact ? 1.25 : 1.5),
    );
    this.renderer.setSize(
      Math.max(1, container.clientWidth),
      Math.max(1, container.clientHeight),
    );
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    container.appendChild(this.renderer.domElement);

    const aspect =
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight);
    this.cameraController = new CameraController(aspect);

    // 单通道硬件抗锯齿直出 + 轻量 PMREM 摄影棚微反射（彻底告别多通道泛光掉帧，保持丝滑 60 帧与鲜亮高饱和质感）
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envRenderTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
      this.scene.environment = this.envRenderTarget.texture;
      this.scene.environmentIntensity = 0.26;
      pmrem.dispose();
    } catch {
      this.envRenderTarget = null;
    }
    this.courtRenderer = new CourtRenderer(this.scene);
    this.playerRenderer = new PlayerRenderer(this.scene, 'player');
    this.aiRenderer = new PlayerRenderer(this.scene, 'ai');
    this.ballRenderer = new BallRenderer(this.scene);
    this.effectsRenderer = new EffectsRenderer(this.scene);
    this.soundEngine = new SoundEngine();
    this.ballMachine = new BallMachine();
    this.matchRules = new MatchRules('player', 'rally');
    this.aiController = new AiController();

    this.inputManager = new InputManager(this.renderer.domElement, () => {
      if (!this.paused && this.gameMode !== 'online_pvp') {
        this.setPaused(true, 'blur');
      }
    });

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    window.visualViewport?.addEventListener('resize', this.handleResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }

    // 首屏初始化时将后台环绕展示角色置为低优先级，把 100% 带宽优先让给首屏与模式大厅 UI 贴图
    this.syncRosterAndArenaVisuals('low');
    this.applyModeSetup();
    void this.tryLoadManifestModels();
    this.lastFrameMs = performance.now();
    this.loop(this.lastFrameMs);
  }

  private readonly handleResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.cameraController.resize(w / h);
  };

  private renderScene(): void {
    this.renderer.render(this.scene, this.cameraController.camera);
  }

  /** 在全屏选人/赛事/过场界面时挂起隐藏的后台球场渲染，将 100% 显卡算力让给前台展示台与通道演出 */
  public setBackgroundSuspended(suspended: boolean): void {
    this.backgroundSuspended = suspended;
    if (!suspended) {
      this.lastFrameMs = performance.now();
    }
  }

  private isMatchPointNow(): boolean {
    if (!this.isCompetitiveMode() || this.matchRules.phase === 'match_over') {
      return false;
    }
    return this.matchRules.playerScore >= 10 || this.matchRules.aiScore >= 10;
  }

  /** 触发赛前体育馆 360° 扫场入场仪式（支持任意操作跳过） */
  public playMatchIntro(): void {
    if (!this.isCompetitiveMode()) return;
    const arena = ARENA_THEMES[this.arenaTheme];
    const pChar = getCharacterProfile(this.playerCharId);
    const aChar = getCharacterProfile(this.aiCharId);
    this.cameraController.triggerMatchIntro(this.player.pos, this.aiPlayer.pos, 2.0);
    this.cinematicMeta = {
      kind: 'intro',
      headline: `${pChar.name} VS ${aChar.name}`,
      actorName: arena.name,
      accentHex: pChar.palette.primaryHex,
    };
    this.soundEngine.playCrowdCheer(false);
    this.emitSnapshot();
  }

  /** 立即跳过当前入场或庆祝演出镜头，切回标准竞技视角 */
  public skipCinematic(): void {
    this.cameraController.cancelCinematic();
    this.ultimateSlowMoTimer = 0;
    this.cinematicMeta = { kind: 'none' };
    this.emitSnapshot();
  }

  private getActivePhysicsConfig(): PhysicsConfig {
    return this.isCompetitiveMode() ? DEFAULT_PHYSICS_CONFIG : this.physicsConfig;
  }

  private getActiveChargeConfig(): ChargeConfig {
    return this.isCompetitiveMode() ? DEFAULT_CHARGE_CONFIG : this.chargeConfig;
  }

  private cancelDanglingPlayerCharge(): void {
    if (this.player.phase === 'charging') {
      const wasServe =
        this.player.lockedIsServe ||
        (this.isCompetitiveMode() &&
          this.matchRules.server === 'player' &&
          this.matchRules.shotNumberInRally === 0);
      this.player.phase = wasServe ? 'serve_ready' : 'idle';
      this.player.chargeTime = 0;
      this.player.chargeRatio = 0;
      this.player.chargeButton = null;
      this.player.lockedIsServe = false;
    }
  }

  private isCompetitiveMode(): boolean {
    return this.gameMode !== 'training';
  }

  private enforceOfficialCompetitiveLoadout(): void {
    if (!this.isCompetitiveMode()) return;
    if (!isPlayableCharacter(this.playerCharId)) {
      this.playerCharId = DEFAULT_PLAYER_CHAR_ID;
    }
    this.playerPaddleId = getCharacterProfile(this.playerCharId).signaturePaddleId;
    this.aiPaddleId = getCharacterProfile(this.aiCharId).signaturePaddleId;
    if (
      this.manualCharOverride.player ||
      this.manualCharOverride.ai ||
      this.manualPaddleOverride.player ||
      this.manualPaddleOverride.ai
    ) {
      this.manualCharOverride = { player: false, ai: false };
      this.manualPaddleOverride = { player: false, ai: false };
      this.loadedRosterCharId = { player: null, ai: null };
      this.loadedRosterPaddleId = { player: null, ai: null };
      this.inflightRosterCharId = { player: null, ai: null };
      this.inflightRosterPaddleId = { player: null, ai: null };
      this.bumpSlotLoadGen('player');
      this.bumpSlotLoadGen('ai');
      this.bumpSlotLoadGen('playerPaddle');
      this.bumpSlotLoadGen('aiPaddle');
      this.playerRenderer.clearHoverOverride();
      this.aiRenderer.clearHoverOverride();
      this.playerRenderer.setCustomCharacterAsset(null);
      this.aiRenderer.setCustomCharacterAsset(null);
      this.playerRenderer.setCustomPaddleGroup(null);
      this.aiRenderer.setCustomPaddleGroup(null);
    }
  }

  private setCrowdMood(mood: CrowdMood): void {
    this.crowdMood = mood;
    (this.courtRenderer as StadiumCrowdCapable).setCrowdState?.(mood);
  }

  private syncRosterAndArenaVisuals(
    priority: GlbLoadPriority = 'high',
  ): void {
    if (this.isCompetitiveMode()) {
      this.enforceOfficialCompetitiveLoadout();
    }
    const pChar = getCharacterProfile(this.playerCharId);
    const pPad = getCorePaddleProfile(this.playerPaddleId);
    const aChar = getCharacterProfile(this.aiCharId);
    const aPad = getCorePaddleProfile(this.aiPaddleId);

    if (!this.manualCharOverride.player) {
      this.playerRenderer.clearHoverOverride();
    }
    if (!this.manualCharOverride.ai) {
      this.aiRenderer.clearHoverOverride();
    }
    this.playerRenderer.applyCharacterVisuals(pChar, pPad);
    this.aiRenderer.applyCharacterVisuals(aChar, aPad);
    this.courtRenderer.setArenaTheme(this.arenaTheme);
    if (this.manifestData) {
      void this.ensureArenaLandmarkLoaded(this.arenaTheme, 'low');
    }

    this.syncSideCharacterSlot('player', this.playerCharId, priority);
    this.syncSidePaddleSlot('player', this.playerPaddleId, priority);

    if (this.isCompetitiveMode()) {
      this.syncSideCharacterSlot('ai', this.aiCharId, priority);
      this.syncSidePaddleSlot('ai', this.aiPaddleId, priority);
    } else if (!this.manualCharOverride.ai) {
      // 训练模式下 AI 隐藏：若残留其他角色旧模型则立即卸载，避免无谓下载或切回竞技时闪现旧角色
      if (
        this.loadedRosterCharId.ai !== null &&
        this.loadedRosterCharId.ai !== this.aiCharId
      ) {
        this.bumpSlotLoadGen('ai');
        this.inflightRosterCharId.ai = null;
        this.loadedRosterCharId.ai = null;
        this.aiRenderer.setCustomCharacterAsset(null);
      }
      if (
        this.loadedRosterPaddleId.ai !== null &&
        this.loadedRosterPaddleId.ai !== this.aiPaddleId
      ) {
        this.bumpSlotLoadGen('aiPaddle');
        this.inflightRosterPaddleId.ai = null;
        this.loadedRosterPaddleId.ai = null;
        this.aiRenderer.setCustomPaddleGroup(null);
      }
    }
  }

  private syncSideCharacterSlot(
    side: Side,
    charId: CharacterId,
    priority: GlbLoadPriority,
  ): void {
    if (this.manualCharOverride[side]) return;
    const targetRenderer =
      side === 'player' ? this.playerRenderer : this.aiRenderer;
    const prof = getCharacterProfile(charId);

    // 1. 当前目标角色已完整挂载：零重复请求、零闪烁直接保留
    if (
      this.loadedRosterCharId[side] === charId &&
      targetRenderer.hasCustomCharacter()
    ) {
      return;
    }

    // 2. 当前目标角色正在加载中：绝不取消重来，必要时直接提权至高优先级
    if (this.inflightRosterCharId[side] === charId) {
      if (priority === 'high') {
        void fetchCachedGlbBuffer(resolveModelUrl(prof.glbFileName), 'high');
      }
      return;
    }

    // 3. 目标角色已变更（例如从默认 baobao 切换为大师杯机器 BOSS bot_bobo）：
    //    必须立即卸载旧角色的 3D 模型并重置悬浮属性，彻底杜绝新对局出现旧角色建模！
    if (
      this.loadedRosterCharId[side] !== null ||
      targetRenderer.hasCustomCharacter()
    ) {
      targetRenderer.setCustomCharacterAsset(null);
    }
    this.loadedRosterCharId[side] = null;
    targetRenderer.clearHoverOverride();
    const padId = side === 'player' ? this.playerPaddleId : this.aiPaddleId;
    targetRenderer.applyCharacterVisuals(prof, getCorePaddleProfile(padId));

    this.activeCharTasks[side] = this.tryAutoLoadRosterChar(
      side,
      charId,
      priority,
    );
  }

  private syncSidePaddleSlot(
    side: Side,
    paddleId: CorePaddleId,
    priority: GlbLoadPriority,
  ): void {
    if (this.manualPaddleOverride[side]) return;
    const targetRenderer =
      side === 'player' ? this.playerRenderer : this.aiRenderer;
    const prof = getCorePaddleProfile(paddleId);

    if (
      this.loadedRosterPaddleId[side] === paddleId &&
      targetRenderer.hasCustomPaddle()
    ) {
      return;
    }

    if (this.inflightRosterPaddleId[side] === paddleId) {
      if (priority === 'high') {
        void fetchCachedGlbBuffer(resolveModelUrl(prof.glbFileName), 'high');
      }
      return;
    }

    if (
      this.loadedRosterPaddleId[side] !== null ||
      targetRenderer.hasCustomPaddle()
    ) {
      targetRenderer.setCustomPaddleGroup(null);
    }
    this.loadedRosterPaddleId[side] = null;

    this.activePaddleTasks[side] = this.tryAutoLoadRosterPaddle(
      side,
      paddleId,
      priority,
    );
  }

  private bumpSlotLoadGen(slotKey: string): number {
    const next = (this.slotLoadGen[slotKey] ?? 0) + 1;
    this.slotLoadGen[slotKey] = next;
    return next;
  }

  private async tryAutoLoadRosterChar(
    side: Side,
    charId: CharacterId,
    priority: GlbLoadPriority = 'high',
  ): Promise<void> {
    const slotKey = side === 'player' ? 'player' : 'ai';
    const reqGen = this.bumpSlotLoadGen(slotKey);
    this.inflightRosterCharId[side] = charId;
    const prof = getCharacterProfile(charId);
    const targetRenderer =
      side === 'player' ? this.playerRenderer : this.aiRenderer;
    try {
      const gltf = await fetchAndParseGlbUrl(
        resolveModelUrl(prof.glbFileName),
        priority,
      );
      if (this.disposed || this.slotLoadGen[slotKey] !== reqGen) {
        if (gltf?.scene) disposeObject3DResources(gltf.scene);
        return;
      }
      const currentId = side === 'player' ? this.playerCharId : this.aiCharId;
      if (currentId !== charId || this.manualCharOverride[side]) {
        if (gltf?.scene) disposeObject3DResources(gltf.scene);
        return;
      }
      if (!gltf) {
        // 官方角色 GLB 偶发网络波动绝不写入 missingGlbCache 永久拉黑，允许后续对局自动重试恢复
        targetRenderer.setCustomCharacterAsset(null);
        this.loadedRosterCharId[side] = null;
        return;
      }
      try {
        const asset = buildNormalizedCharacterAsset(
          gltf,
          prof.isHover ? 1.06 : 1.28,
          prof.isHover ? 'hover_mecha' : 'humanoid',
        );
        const padId = side === 'player' ? this.playerPaddleId : this.aiPaddleId;
        targetRenderer.clearHoverOverride();
        targetRenderer.applyCharacterVisuals(prof, getCorePaddleProfile(padId));
        targetRenderer.setCustomCharacterAsset(asset);
        this.loadedRosterCharId[side] = charId;
      } catch {
        disposeObject3DResources(gltf.scene);
        targetRenderer.setCustomCharacterAsset(null);
        this.loadedRosterCharId[side] = null;
      }
    } finally {
      if (
        this.slotLoadGen[slotKey] === reqGen &&
        this.inflightRosterCharId[side] === charId
      ) {
        this.inflightRosterCharId[side] = null;
      }
    }
  }

  private async tryAutoLoadRosterPaddle(
    side: Side,
    paddleId: CorePaddleId,
    priority: GlbLoadPriority = 'high',
  ): Promise<void> {
    const slotKey = side === 'player' ? 'playerPaddle' : 'aiPaddle';
    const reqGen = this.bumpSlotLoadGen(slotKey);
    this.inflightRosterPaddleId[side] = paddleId;
    const prof = getCorePaddleProfile(paddleId);
    const targetRenderer =
      side === 'player' ? this.playerRenderer : this.aiRenderer;
    try {
      const gltf = await fetchAndParseGlbUrl(
        resolveModelUrl(prof.glbFileName),
        priority,
      );
      if (this.disposed || this.slotLoadGen[slotKey] !== reqGen) {
        if (gltf?.scene) disposeObject3DResources(gltf.scene);
        return;
      }
      const currentId =
        side === 'player' ? this.playerPaddleId : this.aiPaddleId;
      if (currentId !== paddleId || this.manualPaddleOverride[side]) {
        if (gltf?.scene) disposeObject3DResources(gltf.scene);
        return;
      }
      if (!gltf) {
        targetRenderer.setCustomPaddleGroup(null);
        this.loadedRosterPaddleId[side] = null;
        return;
      }
      try {
        targetRenderer.setCustomPaddleGroup(buildNormalizedPaddleAsset(gltf));
        this.loadedRosterPaddleId[side] = paddleId;
      } catch {
        disposeObject3DResources(gltf.scene);
        targetRenderer.setCustomPaddleGroup(null);
        this.loadedRosterPaddleId[side] = null;
      }
    } finally {
      if (
        this.slotLoadGen[slotKey] === reqGen &&
        this.inflightRosterPaddleId[side] === paddleId
      ) {
        this.inflightRosterPaddleId[side] = null;
      }
    }
  }

  /** 检查当前对局出战角色、本命球拍、匹克球（及训练馆发球机）的真实 3D GLB 是否均已挂载就绪 */
  public areActiveActorsReady(): boolean {
    if (this.manifestConfigPending) {
      return false;
    }
    const playerCharReady =
      this.manualCharOverride.player ||
      (this.loadedRosterCharId.player === this.playerCharId &&
        this.playerRenderer.hasCustomCharacter());
    const playerPaddleReady =
      this.manualPaddleOverride.player ||
      (this.loadedRosterPaddleId.player === this.playerPaddleId &&
        this.playerRenderer.hasCustomPaddle());
    if (!playerCharReady || !playerPaddleReady) {
      return false;
    }

    if (
      this.manifestData?.pickleball?.trim() &&
      !this.loadedManifestSlots.has('pickleball')
    ) {
      return false;
    }

    if (this.isCompetitiveMode()) {
      const aiCharReady =
        this.manualCharOverride.ai ||
        (this.loadedRosterCharId.ai === this.aiCharId &&
          this.aiRenderer.hasCustomCharacter());
      const aiPaddleReady =
        this.manualPaddleOverride.ai ||
        (this.loadedRosterPaddleId.ai === this.aiPaddleId &&
          this.aiRenderer.hasCustomPaddle());
      if (!aiCharReady || !aiPaddleReady) {
        return false;
      }
    } else if (
      this.manifestData?.machine?.trim() &&
      !this.loadedManifestSlots.has('machine')
    ) {
      return false;
    }

    return true;
  }

  /**
   * 以最高网络优先级拉取并等待当前对局所需的角色、本命球拍、匹克球（与训练发球机及核心场边道具）真实 3D 模型挂载完毕，
   * 彻底杜绝开赛瞬间闪现早期胶囊/圆球程序化原型建模；带超时熔断保护以兼容无静态服务的离线测试环境。
   */
  public async waitForActiveActorsReady(timeoutMs = 12000): Promise<boolean> {
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let timedOut = false;
    const timeoutGuard = new Promise<void>((resolve) => {
      timerId = setTimeout(() => {
        timedOut = true;
        resolve();
      }, Math.max(100, timeoutMs));
    });

    try {
      if (this.manifestConfigPending) {
        await Promise.race([this.manifestConfigPromise, timeoutGuard]);
      }
      this.syncRosterAndArenaVisuals('high');
      const actorTasks: Promise<unknown>[] = [
        this.activeCharTasks.player,
        this.activePaddleTasks.player,
        this.ensureManifestSlotLoaded('pickleball', 'high'),
      ];
      if (this.isCompetitiveMode()) {
        actorTasks.push(this.activeCharTasks.ai, this.activePaddleTasks.ai);
      } else {
        actorTasks.push(this.ensureManifestSlotLoaded('machine', 'high'));
      }

      await Promise.race([Promise.allSettled(actorTasks), timeoutGuard]);

      // 主角与球拍挂载完毕后，若尚有充裕时间预算，顺势高优拉取场边主裁/裁判椅/遮阳伞/长椅，确保进场第一帧球场内也零老原型！
      if (!timedOut && this.manifestData) {
        const coreProps: Array<ScenePropSlot | ManifestExtraSlot> = [
          'chair',
          'umpire',
          'parasol',
          'bench',
          'stadiumSeat',
        ];
        const missingCoreProps = coreProps.filter(
          (slot) =>
            Boolean(this.manifestData?.[slot]?.trim()) &&
            !this.loadedManifestSlots.has(slot),
        );
        if (missingCoreProps.length > 0) {
          await Promise.race([
            Promise.allSettled(
              missingCoreProps.map((slot) =>
                this.ensureManifestSlotLoaded(slot, 'high'),
              ),
            ),
            timeoutGuard,
          ]);
        }
      }
    } finally {
      if (timerId !== null) {
        clearTimeout(timerId);
      }
    }
    return this.areActiveActorsReady();
  }

  private getPlayerReachProfile(profile: DifficultyProfile): ReachProfile {
    const reachMult = getCharacterProfile(this.playerCharId).reachMult;
    return {
      standardReachRadius: profile.standardReachRadius * reachMult,
      scrambleReachRadius: profile.scrambleReachRadius * reachMult,
      redReachRadius: profile.redReachRadius * reachMult,
      maxContactY: profile.maxContactY,
      activeWindowScale: profile.activeWindowScale,
      playerGreenAssist: profile.playerGreenAssist,
    };
  }

  private getAiReachProfile(): ReachProfile {
    const reachMult = getCharacterProfile(this.aiCharId).reachMult;
    if (this.gameMode === 'online_pvp') {
      const profile = getDifficultyProfile('normal');
      return {
        standardReachRadius: profile.standardReachRadius * reachMult,
        scrambleReachRadius: profile.scrambleReachRadius * reachMult,
        redReachRadius: profile.redReachRadius * reachMult,
        maxContactY: profile.maxContactY,
        activeWindowScale: profile.activeWindowScale,
        playerGreenAssist: false,
      };
    }
    return {
      ...DEFAULT_REACH_PROFILE,
      standardReachRadius: DEFAULT_REACH_PROFILE.standardReachRadius * reachMult,
      scrambleReachRadius: DEFAULT_REACH_PROFILE.scrambleReachRadius * reachMult,
      redReachRadius: (DEFAULT_REACH_PROFILE.redReachRadius ?? DEFAULT_REACH_PROFILE.scrambleReachRadius) * reachMult,
    };
  }

  private isDynamicArenaActive(): boolean {
    return this.dynamicCourtEnabled && this.ruleVariant === 'surge';
  }

  private getActivePortalRing(): { x: number; y: number; radius: number } | null {
    if (!this.isDynamicArenaActive() || this.arenaTheme !== 'cyber_rooftop') {
      return null;
    }
    return {
      x: Math.sin(this.portalPhase) * 1.85,
      y: 1.55,
      radius: 0.68,
    };
  }

  private getStepEnvironment(): StepEnvironment {
    return {
      windAccelX:
        this.isDynamicArenaActive() && this.arenaTheme === 'bamboo_courtyard'
          ? this.windSpeedX * 0.95
          : 0,
      portalRing: this.getActivePortalRing(),
    };
  }

  public subscribe(listener: HudListener): () => void {
    this.listeners.add(listener);
    listener(this.buildSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private finalizeMatchOverIfNeeded(): void {
    if (!this.isCompetitiveMode()) return;
    if (this.matchRules.phase !== 'match_over' || this.lastMatchOverFlag) {
      return;
    }
    this.lastMatchOverFlag = true;
    if (!this.lastSettledRallyFlag) {
      this.recordSettledPoint();
    }
    this.lastSettledRallyFlag = true;
    const playerWon =
      this.gameMode === 'trials'
        ? Boolean(this.trialsMgr.getSnapshot().completed) ||
          this.matchRules.matchWinner === 'player'
        : this.matchRules.matchWinner === 'player';

    // 整局获胜或试炼成功：立即触发全场观众起立欢呼蹦跳 + 礼花庆典！
    this.setCrowdMood(playerWon ? 'victory_cheer' : 'idle');

    if (
      (this.gameMode === 'tournament' || this.gameMode === 'world_tour') &&
      this.tournamentMgr.isActive()
    ) {
      const res = this.tournamentMgr.onMatchFinished(playerWon);
      if (res === 'champion') {
        void this.ensureManifestSlotLoaded('podium', 'high');
        void this.ensureManifestSlotLoaded('trophy', 'high');
        this.showPodium = true;
        this.cameraController.setShowcaseMode('podium');
        this.player.pos = { x: -0.18, y: 0.55, z: 2.2 };
        this.player.vel = { x: 0, y: 0, z: 0 };
        this.player.facingDir = { x: 0.12, y: 0, z: 0.99 };
        this.player.emoteKind = 'win';
        this.player.emoteTimer = 99;
        this.aiRenderer.setVisible(false);
      }
    }
    this.soundEngine.playMatchResult(playerWon);
  }

  private emitSnapshot(): void {
    this.finalizeMatchOverIfNeeded();
    const snap = this.buildSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private buildSnapshot(): HudSnapshot {
    const profile = getDifficultyProfile(this.difficulty);
    const isOnlineGuest =
      this.gameMode === 'online_pvp' && this.onlineSession?.role === 'guest';
    const localActor = isOnlineGuest ? this.aiPlayer : this.player;
    const oppActor = isOnlineGuest ? this.player : this.aiPlayer;
    const localSide: Side = isOnlineGuest ? 'ai' : 'player';
    const localReach = isOnlineGuest
      ? this.getAiReachProfile()
      : this.getPlayerReachProfile(profile);
    const inBeacon = Boolean(
      this.beacon &&
        this.beacon.side === localSide &&
        Math.hypot(
          localActor.pos.x - this.beacon.pos.x,
          localActor.pos.z - this.beacon.pos.z,
        ) <=
          this.beacon.radius + 0.35,
    );
    const rawMatch = this.matchRules.getSnapshot();
    const flipSide = (s: Side | null): Side | null =>
      s === null ? null : s === 'player' ? 'ai' : 'player';
    const viewMatch = isOnlineGuest
      ? {
          ...rawMatch,
          playerScore: rawMatch.aiScore,
          aiScore: rawMatch.playerScore,
          server: (rawMatch.server === 'player' ? 'ai' : 'player') as Side,
          lastPointWinner: flipSide(rawMatch.lastPointWinner),
          matchWinner: flipSide(rawMatch.matchWinner),
        }
      : rawMatch;
    const onlineInfo: OnlineHudInfo | null =
      this.gameMode === 'online_pvp' && this.onlineSession
        ? {
            role: this.onlineSession.role,
            roomCode: this.onlineSession.roomCode,
            localName:
              this.onlineSession.role === 'host'
                ? this.onlineSession.hostName
                : this.onlineSession.guestName,
            opponentName:
              this.onlineSession.role === 'host'
                ? this.onlineSession.guestName
                : this.onlineSession.hostName,
            pingMs: this.onlineSession.pingMs,
            connected: !this.onlineSession.peerDisconnected,
            peerDisconnected: this.onlineSession.peerDisconnected,
            rematchLocalReady: this.onlineSession.rematchLocalReady,
            rematchPeerReady: this.onlineSession.rematchPeerReady,
          }
        : null;
    return {
      gameMode: this.gameMode,
      campaignKind: this.tournamentMgr.getCampaignKind(),
      ruleVariant: this.ruleVariant,
      difficulty: this.difficulty,
      arenaTheme: this.arenaTheme,
      dynamicCourtEnabled: this.dynamicCourtEnabled,
      playerCharId: isOnlineGuest ? this.aiCharId : this.playerCharId,
      playerPaddleId: isOnlineGuest ? this.aiPaddleId : this.playerPaddleId,
      aiCharId: isOnlineGuest ? this.playerCharId : this.aiCharId,
      aiPaddleId: isOnlineGuest ? this.playerPaddleId : this.aiPaddleId,
      paused: this.paused,
      pauseReason: this.pauseReason,
      muted: this.soundEngine.isMuted(),
      feedMode: this.ballMachine.getFeedMode(),
      cameraLabel: this.cameraController.getPresetLabel(),
      phase: localActor.phase,
      chargeButton: localActor.chargeButton,
      chargeRatio: localActor.chargeRatio,
      footworkStability: localActor.footworkStability ?? 1,
      stamina: localActor.stamina,
      isSprinting: localActor.isSprinting,
      smashReady: isSmashEligible(this.ball, localActor, localReach) || inBeacon,
      beaconActive: Boolean(this.beacon && this.beacon.side === localSide),
      playerSurge: Math.round(localActor.surgeEnergy ?? 0),
      playerFlowActive: Boolean(localActor.flowActive),
      playerOverdriveArmed: Boolean(localActor.overdriveArmed),
      playerGuard: localActor.stabilityGuard ?? GUARD_MAX,
      aiSurge: Math.round(oppActor.surgeEnergy ?? 0),
      aiOverdriveArmed: Boolean(oppActor.overdriveArmed),
      aiGuard: oppActor.stabilityGuard ?? GUARD_MAX,
      windSpeedX: this.windSpeedX,
      rallyCount: this.rallyCount,
      bestRally: this.bestRally,
      shotsAttempted: this.shotsAttempted,
      shotsInCourt: this.shotsInCourt,
      ballSpeedMps: lenV3(this.ball.vel) * profile.ballTimeScale,
      ballHeightM: this.ball.pos.y,
      ballSpinRad: lenV3(this.ball.spin),
      fps: this.currentFps,
      physicsStepMs: this.lastPhysicsStepMs,
      lastFeedback: this.lastFeedback ? { ...this.lastFeedback } : null,
      statusBanner: this.statusBanner,
      cinematic: this.cameraController.isCinematicActive()
        ? { ...this.cinematicMeta }
        : { kind: 'none' },
      isMatchPoint: this.isMatchPointNow(),
      online: onlineInfo,
      match: viewMatch,
      stats: {
        maxBallSpeedKmh: this.matchStats.maxBallSpeedKmh,
        winnersByShot: { ...this.matchStats.winnersByShot },
        playerUnforcedErrors: this.matchStats.playerUnforcedErrors,
        aiErrors: this.matchStats.aiErrors,
        currentStreak: this.matchStats.currentStreak,
        landingMarks: [...this.matchStats.landingMarks],
      },
      tournament: this.tournamentMgr.getSnapshot(),
      trial: this.gameMode === 'trials' ? this.trialsMgr.getSnapshot() : null,
    };
  }

  public unlockAudio(): void {
    this.soundEngine.unlock();
  }

  public setRuleVariant(variant: RuleVariant): void {
    this.ruleVariant = variant;
    if (variant === 'classic') {
      this.player.surgeEnergy = 0;
      this.player.flowActive = false;
      this.player.overdriveArmed = false;
      this.aiPlayer.surgeEnergy = 0;
      this.aiPlayer.flowActive = false;
      this.aiPlayer.overdriveArmed = false;
      this.hazards = [];
      this.beacon = null;
      this.windSpeedX = 0;
    }
    this.emitSnapshot();
  }

  public setArenaTheme(theme: ArenaThemeId): void {
    this.arenaTheme = theme;
    this.windSpeedX = 0;
    this.windPhase = 0;
    this.portalPhase = 0;
    this.courtRenderer.setArenaTheme(theme);
    void this.ensureArenaLandmarkLoaded(theme, 'low');
    this.statusBanner = `已切换赛场：${ARENA_THEMES[theme].name}（${ARENA_THEMES[theme].dynamicMechanicTitle}）`;
    this.emitSnapshot();
  }

  /** 赛前导播台仅预览 3D 球场布景，不改写正在挂起中的对局状态 */
  public previewArenaBackdrop(theme: ArenaThemeId): void {
    this.courtRenderer.setArenaTheme(theme);
    void this.ensureArenaLandmarkLoaded(theme, 'low');
  }

  public setDynamicCourtEnabled(enabled: boolean): void {
    this.dynamicCourtEnabled = enabled;
    if (!enabled) {
      this.windSpeedX = 0;
    }
    this.emitSnapshot();
  }

  /**
   * 设定玩家出战全明星角色（强约束：严禁选用大师杯专属机器 BOSS，若传入则自动回退至 'momo'）
   */
  public setPlayerCharacter(charId: CharacterId): void {
    const safeCharId = isPlayableCharacter(charId)
      ? charId
      : DEFAULT_PLAYER_CHAR_ID;
    this.setLoadout('player', safeCharId);
  }

  public getCampaignKind(): CampaignKind {
    return this.tournamentMgr.getCampaignKind();
  }

  public setLoadout(
    side: Side,
    charId: CharacterId,
    _paddleId?: CorePaddleId,
  ): void {
    this.manualCharOverride[side] = false;
    this.manualPaddleOverride[side] = false;
    // 玩家阵营严禁装备大师杯专属机器 BOSS；所有角色自动绑定其专属本命球拍
    const safeCharId: CharacterId =
      side === 'player'
        ? isPlayableCharacter(charId)
          ? charId
          : DEFAULT_PLAYER_CHAR_ID
        : CHARACTER_ROSTER[charId]
          ? charId
          : 'baobao';
    const signaturePaddleId = getCharacterProfile(safeCharId).signaturePaddleId;
    if (side === 'player') {
      const changed = this.playerCharId !== safeCharId;
      this.playerCharId = safeCharId;
      this.playerPaddleId = signaturePaddleId;
      if (changed) {
        this.player.surgeEnergy = this.gameMode === 'training' ? 100 : 0;
        this.player.overdriveArmed = false;
        this.player.flowActive = false;
        this.hazards = this.hazards.filter((h) => h.owner !== 'player');
      }
    } else {
      const changed = this.aiCharId !== safeCharId;
      this.aiCharId = safeCharId;
      this.aiPaddleId = signaturePaddleId;
      if (changed) {
        this.aiPlayer.surgeEnergy = 0;
        this.aiPlayer.overdriveArmed = false;
        this.aiPlayer.flowActive = false;
        this.hazards = this.hazards.filter((h) => h.owner !== 'ai');
      }
    }
    this.syncRosterAndArenaVisuals();
    this.emitSnapshot();
  }

  /** 若在大师杯、世界巡回赛或试炼中途打开外部预览后直接返回赛场，恢复当前关卡锁定镇守对手 */
  public enforceCampaignOpponentIfNeeded(): void {
    if (
      (this.gameMode === 'tournament' || this.gameMode === 'world_tour') &&
      this.tournamentMgr.isActive()
    ) {
      const roundCfg = this.tournamentMgr.getCurrentRoundConfig();
      const sigPad = getCharacterProfile(roundCfg.opponentCharId).signaturePaddleId;
      if (this.aiCharId !== roundCfg.opponentCharId || this.aiPaddleId !== sigPad) {
        this.aiCharId = roundCfg.opponentCharId;
        this.aiPaddleId = sigPad;
        this.syncRosterAndArenaVisuals();
        this.emitSnapshot();
      }
    } else if (this.gameMode === 'trials') {
      const def = this.trialsMgr.getDefinition();
      const sigPad = getCharacterProfile(def.opponentCharId).signaturePaddleId;
      if (this.aiCharId !== def.opponentCharId || this.aiPaddleId !== sigPad) {
        this.aiCharId = def.opponentCharId;
        this.aiPaddleId = sigPad;
        this.syncRosterAndArenaVisuals();
        this.emitSnapshot();
      }
    }
  }

  private applySafePlayerIfProvided(playerCharId?: CharacterId): void {
    if (!playerCharId) {
      if (!isPlayableCharacter(this.playerCharId)) {
        this.playerCharId = DEFAULT_PLAYER_CHAR_ID;
        this.playerPaddleId =
          getCharacterProfile(DEFAULT_PLAYER_CHAR_ID).signaturePaddleId;
      }
      return;
    }
    const safeCharId = isPlayableCharacter(playerCharId)
      ? playerCharId
      : DEFAULT_PLAYER_CHAR_ID;
    this.manualCharOverride.player = false;
    this.manualPaddleOverride.player = false;
    this.playerCharId = safeCharId;
    this.playerPaddleId = getCharacterProfile(safeCharId).signaturePaddleId;
  }

  /** 启动「破界大师杯」（4轮超频特殊技能赛，由 4 台专属机器 BOSS 固定守关） */
  public startTournament(playerCharId?: CharacterId): void {
    this.applySafePlayerIfProvided(playerCharId);
    this.gameMode = 'tournament';
    this.ruleVariant = 'surge';
    this.dynamicCourtEnabled = true;
    this.showPodium = false;
    if (this.cameraController.getShowcaseMode() === 'podium') {
      this.cameraController.setShowcaseMode('off');
    }
    const round0 = this.tournamentMgr.startTournament('masters', this.playerCharId);
    this.applyRoundConfig(
      round0.opponentCharId,
      round0.opponentPaddleId,
      round0.arenaId,
      round0.difficulty,
    );
    this.resetFullMatchCounters();
    this.applyModeSetup();
    this.setCrowdMood('idle');
    this.statusBanner = `破界大师杯 · ${round0.roundTitle} · 对阵 ${getCharacterProfile(this.aiCharId).name}`;
    this.emitSnapshot();
  }

  /** 启动「世界巡回赛」（4站纯粹标准匹克球巡回赛，无特殊技能、无机关、绝无机器人） */
  public startWorldTour(playerCharId?: CharacterId): void {
    this.applySafePlayerIfProvided(playerCharId);
    this.gameMode = 'world_tour';
    this.ruleVariant = 'classic';
    this.dynamicCourtEnabled = false;
    this.showPodium = false;
    if (this.cameraController.getShowcaseMode() === 'podium') {
      this.cameraController.setShowcaseMode('off');
    }
    const round0 = this.tournamentMgr.startTournament(
      'world_tour',
      this.playerCharId,
    );
    this.applyRoundConfig(
      round0.opponentCharId,
      round0.opponentPaddleId,
      round0.arenaId,
      round0.difficulty,
    );
    this.resetFullMatchCounters();
    this.applyModeSetup();
    this.setCrowdMood('idle');
    this.statusBanner = `世界巡回赛 · ${round0.roundTitle} · 对阵 ${getCharacterProfile(this.aiCharId).name}`;
    this.emitSnapshot();
  }

  /** 推进当前巡回赛（破界大师杯或世界巡回赛）至下一轮/下一站 */
  public advanceTournamentRound(): void {
    if (!this.tournamentMgr.isActive()) return;
    const isWorldTour = this.tournamentMgr.getCampaignKind() === 'world_tour';
    this.gameMode = isWorldTour ? 'world_tour' : 'tournament';
    this.ruleVariant = isWorldTour ? 'classic' : 'surge';
    this.dynamicCourtEnabled = !isWorldTour;
    this.showPodium = false;
    if (this.cameraController.getShowcaseMode() === 'podium') {
      this.cameraController.setShowcaseMode('off');
    }
    const nextRound = this.tournamentMgr.advanceToNextRound();
    this.applyRoundConfig(
      nextRound.opponentCharId,
      nextRound.opponentPaddleId,
      nextRound.arenaId,
      nextRound.difficulty,
    );
    this.resetFullMatchCounters();
    this.applyModeSetup();
    this.setCrowdMood('idle');
    const prefix = isWorldTour ? '世界巡回赛' : '破界大师杯';
    this.statusBanner = `${prefix} · ${nextRound.roundTitle} · 对阵 ${getCharacterProfile(this.aiCharId).name}`;
    this.emitSnapshot();
  }

  /** 推进世界巡回赛至下一站 */
  public advanceWorldTourRound(): void {
    this.advanceTournamentRound();
  }

  /** 重试当前巡回赛轮次（保留当前站进度） */
  public retryTournamentRound(): void {
    if (!this.tournamentMgr.isActive()) return;
    const isWorldTour = this.tournamentMgr.getCampaignKind() === 'world_tour';
    this.gameMode = isWorldTour ? 'world_tour' : 'tournament';
    this.ruleVariant = isWorldTour ? 'classic' : 'surge';
    this.dynamicCourtEnabled = !isWorldTour;
    this.showPodium = false;
    if (this.cameraController.getShowcaseMode() === 'podium') {
      this.cameraController.setShowcaseMode('off');
    }
    const roundCfg = this.tournamentMgr.retryCurrentRound();
    this.applyRoundConfig(
      roundCfg.opponentCharId,
      roundCfg.opponentPaddleId,
      roundCfg.arenaId,
      roundCfg.difficulty,
    );
    this.resetFullMatchCounters();
    this.applyModeSetup();
    this.setCrowdMood('idle');
    const prefix = isWorldTour ? '世界巡回赛' : '破界大师杯';
    this.statusBanner = `${prefix} · ${roundCfg.roundTitle} · 对阵 ${getCharacterProfile(this.aiCharId).name}`;
    this.emitSnapshot();
  }

  /** 重试世界巡回赛当前站 */
  public retryWorldTourRound(): void {
    this.retryTournamentRound();
  }

  public startTrialMission(missionId: number): void {
    this.applySafePlayerIfProvided();
    this.gameMode = 'trials';
    this.ruleVariant = 'surge';
    this.dynamicCourtEnabled = true;
    this.showPodium = false;
    if (this.cameraController.getShowcaseMode() === 'podium') {
      this.cameraController.setShowcaseMode('off');
    }
    this.tournamentMgr.stopTournament();
    const def = this.trialsMgr.startMission(missionId);
    this.applyRoundConfig(
      def.opponentCharId,
      def.opponentPaddleId,
      def.arenaId,
      def.difficulty,
    );
    this.resetFullMatchCounters();
    this.applyModeSetup();
    this.setCrowdMood('idle');
    this.statusBanner = `${def.title}：${def.objectiveText}`;
    this.emitSnapshot();
  }

  private applyRoundConfig(
    oppChar: CharacterId,
    _oppPaddle: CorePaddleId,
    arena: ArenaThemeId,
    diff: DifficultyLevel,
  ): void {
    this.aiCharId = oppChar;
    this.aiPaddleId = getCharacterProfile(oppChar).signaturePaddleId;
    this.arenaTheme = arena;
    this.difficulty = diff;
    const prof = getDifficultyProfile(diff);
    this.labOptions = {
      ...this.labOptions,
      showLandingGuide: prof.defaultShowLandingGuide,
    };
    this.syncRosterAndArenaVisuals();
  }

  private resetFullMatchCounters(): void {
    this.rallyCount = 0;
    this.bestRally = 0;
    this.shotsAttempted = 0;
    this.shotsInCourt = 0;
    this.playerShotSeq = 0;
    this.lastFeedback = null;
    this.matchStats = createEmptyMatchStats();
    this.player.surgeEnergy = 0;
    this.player.overdriveArmed = false;
    this.player.flowActive = false;
    this.aiPlayer.surgeEnergy = 0;
    this.aiPlayer.overdriveArmed = false;
    this.aiPlayer.flowActive = false;
    this.hazards = [];
    this.beacon = null;
    this.stepInputBuffer.clear();
  }

  private pushLandingMark(record: LandingRecord): void {
    this.matchStats.landingMarks.push(record);
    if (this.matchStats.landingMarks.length > 80) {
      this.matchStats.landingMarks.shift();
    }
  }

  private recordSettledPoint(): void {
    const outcome = this.matchRules.lastOutcome;
    const winner = outcome?.winner ?? this.matchRules.lastPointWinner;
    const faultBy = outcome?.faultBy ?? null;
    const isFaultCall = faultBy !== null;

    this.courtRenderer.triggerRefereeCall(isFaultCall ? 'fault' : 'good');

    if (winner === 'player') {
      this.player.emoteKind = 'win';
      this.player.emoteTimer = 1.3;
      this.aiPlayer.emoteKind = 'lose';
      this.aiPlayer.emoteTimer = 1.3;
      if (outcome?.scoredPoint ?? true) {
        this.matchStats.currentStreak += 1;
      }
      if (faultBy === 'ai') {
        this.matchStats.aiErrors += 1;
      } else if (this.playerShotSeq > 0) {
        this.matchStats.winnersByShot[this.lastPlayerShotType] += 1;
      }
    } else if (winner === 'ai') {
      this.player.emoteKind = 'lose';
      this.player.emoteTimer = 1.3;
      this.aiPlayer.emoteKind = 'win';
      this.aiPlayer.emoteTimer = 1.3;
      this.matchStats.currentStreak = 0;
      if (faultBy === 'player') {
        this.matchStats.playerUnforcedErrors += 1;
      }
    }

    if (this.gameMode === 'trials') {
      this.trialsMgr.recordEvent({
        playerScore: this.matchRules.playerScore,
        aiScore: this.matchRules.aiScore,
      });
      const tSnap = this.trialsMgr.getSnapshot();
      if (tSnap.completed) {
        this.matchRules.matchWinner = 'player';
        this.matchRules.phase = 'match_over';
      } else if (tSnap.failed) {
        this.matchRules.matchWinner = 'ai';
        this.matchRules.phase = 'match_over';
      }
    }

    // 同步体育馆观众席情绪与庆祝：普通得分原地欢乐庆祝绝不放大/放慢镜头，仅整局比赛获胜触发放大特写与全场起立礼花！
    if (
      this.gameMode === 'online_pvp' &&
      this.onlineSession?.role === 'host' &&
      winner
    ) {
      this.emitPvpEvent({
        kind: 'point_result',
        winner,
        winnerPos: cloneV3(winner === 'player' ? this.player.pos : this.aiPlayer.pos),
        isMatchOver: this.matchRules.phase === 'match_over',
      });
    }
    if (
      this.matchRules.phase === 'match_over' &&
      this.matchRules.matchWinner === 'player'
    ) {
      this.setCrowdMood('victory_cheer');
      this.soundEngine.playCrowdCheer(true);
      this.effectsRenderer.spawnCelebrationFireworks(this.player.pos, true);
      this.cameraController.triggerPointCelebration(this.player.pos, true, 1.9);
      this.cinematicMeta = {
        kind: 'celebration',
        actorName: getCharacterProfile(this.playerCharId).name,
        headline: '制胜登顶 · 夺冠欢呼！',
      };
    } else if (winner === 'player' && this.matchRules.phase !== 'match_over') {
      this.setCrowdMood('point_cheer');
      this.soundEngine.playCrowdCheer(false);
      this.player.emoteKind = 'win';
      this.player.emoteTimer = 1.45;
      this.effectsRenderer.spawnCelebrationFireworks(this.player.pos, false);
      // 超频赛中对手丢分获得反击聚能，保证每场大师杯都能正面见识到机甲 BOSS 开大对轰！
      if (this.ruleVariant === 'surge') {
        gainSurge(this.aiPlayer, 14);
      }
    } else if (winner === 'ai') {
      this.setCrowdMood('idle');
      if (this.matchRules.phase === 'match_over') {
        this.effectsRenderer.spawnCelebrationFireworks(this.aiPlayer.pos, true);
      }
    }
  }

  public setGameMode(mode: GameMode): void {
    if (mode === 'tournament') {
      this.startTournament();
      return;
    }
    if (mode === 'world_tour') {
      this.startWorldTour();
      return;
    }
    if (mode === 'trials') {
      this.startTrialMission(this.trialsMgr.getDefinition().id);
      return;
    }
    this.tournamentMgr.stopTournament();
    this.showPodium = false;
    if (this.cameraController.getShowcaseMode() === 'podium') {
      this.cameraController.setShowcaseMode('off');
    }
    this.gameMode = mode;
    this.resetFullMatchCounters();
    this.applyModeSetup();
    this.setCrowdMood('idle');
    this.emitSnapshot();
  }

  public setDifficulty(level: DifficultyLevel): void {
    this.difficulty = level;
    const profile = getDifficultyProfile(level);
    this.labOptions = {
      ...this.labOptions,
      showLandingGuide: profile.defaultShowLandingGuide,
    };
    this.emitSnapshot();
  }

  public setScoringMode(mode: ScoringMode): void {
    this.matchRules.setScoringMode(mode);
    this.resetFullMatchCounters();
    if (this.isCompetitiveMode()) {
      this.setupMatchPoint();
    }
    this.emitSnapshot();
  }

  public restartMatch(): void {
    this.showPodium = false;
    if (this.cameraController.getShowcaseMode() === 'podium') {
      this.cameraController.setShowcaseMode('off');
    }
    if (this.gameMode === 'trials') {
      this.startTrialMission(this.trialsMgr.getDefinition().id);
      return;
    }
    if (
      (this.gameMode === 'tournament' || this.gameMode === 'world_tour') &&
      this.tournamentMgr.isActive()
    ) {
      if (this.tournamentMgr.getSnapshot().championWon) {
        if (this.tournamentMgr.getCampaignKind() === 'world_tour') {
          this.startWorldTour();
        } else {
          this.startTournament();
        }
        return;
      }
      this.retryTournamentRound();
      return;
    }
    this.resetFullMatchCounters();
    this.matchRules.resetMatch('player');
    this.setupMatchPoint();
    this.setCrowdMood('idle');
    this.emitSnapshot();
  }

  private applyModeSetup(): void {
    this.setCrowdMood('idle');
    if (this.isCompetitiveMode()) {
      this.courtRenderer.setMachineVisible(false);
      this.aiRenderer.setVisible(true);
      this.matchRules.resetMatch('player');
      this.setupMatchPoint();
    } else {
      void this.ensureManifestSlotLoaded('machine', 'high');
      this.courtRenderer.setMachineVisible(true);
      this.courtRenderer.setServiceTargetHighlight(null);
      this.aiRenderer.setVisible(false);
      this.hazards = [];
      this.beacon = null;
      this.player = createInitialPlayerState();
      this.player.surgeEnergy = 100;
      this.spawnMachineFeed();
    }
  }

  private setupMatchPoint(): void {
    const prevPSurge = this.player.surgeEnergy ?? 0;
    const prevPOverdrive = Boolean(this.player.overdriveArmed);
    const prevASurge = this.aiPlayer.surgeEnergy ?? 0;
    const prevAOverdrive = Boolean(this.aiPlayer.overdriveArmed);

    const serverScore =
      this.matchRules.server === 'player'
        ? this.matchRules.playerScore
        : this.matchRules.aiScore;
    const placement = getServePositions(this.matchRules.server, serverScore);

    this.player = createInitialPlayerState();
    this.player.surgeEnergy = prevPSurge;
    this.player.overdriveArmed = prevPOverdrive;
    this.player.stabilityGuard = GUARD_MAX;

    this.aiPlayer = createInitialAiState();
    this.aiPlayer.surgeEnergy = prevASurge;
    this.aiPlayer.overdriveArmed = prevAOverdrive;
    this.aiPlayer.stabilityGuard = GUARD_MAX;

    this.hazards = [];
    this.beacon = null;
    this.aiController.resetPoint();
    this.ballRenderer.clearShotTrails();
    this.ballRenderer.clearLastLanding();
    this.effectsRenderer.clearTrail();
    this.currentPrediction = null;
    this.actualTrail = [];
    this.rallyCount = 0;
    this.lastSettledRallyFlag = false;
    this.lastMatchOverFlag = false;
    this.stepInputBuffer.clear();
    this.setCrowdMood('idle');
    this.pvpBallResetSeq += 1;

    const aiName =
      this.gameMode === 'online_pvp' && this.onlineSession
        ? this.onlineSession.guestName
        : getCharacterProfile(this.aiCharId).name;
    const hostName =
      this.gameMode === 'online_pvp' && this.onlineSession
        ? this.onlineSession.hostName
        : '玩家';
    if (this.matchRules.server === 'player') {
      this.player.pos = cloneV3(placement.serverPos);
      this.player.phase = 'serve_ready';
      this.aiPlayer.pos = cloneV3(placement.receiverPos);
      this.ball = {
        pos: {
          x: this.player.pos.x + 0.3,
          y: 0.88,
          z: this.player.pos.z - 0.16,
        },
        vel: { x: 0, y: 0, z: 0 },
        spin: { x: 0, y: 0, z: 0 },
        active: true,
        resting: false,
        lastHitBy: null,
        bounceCountOnSide: 0,
      };
      this.prevBallPos = cloneV3(this.ball.pos);
      this.courtRenderer.setServiceTargetHighlight(placement.targetBoxSignX, 'ai');
      this.statusBanner = `${hostName}发球（${placement.sideLabel}）：瞄准绿色对角区，左键蓄力松开发球`;
    } else {
      this.aiPlayer.pos = cloneV3(placement.serverPos);
      if (this.gameMode === 'online_pvp') {
        this.aiPlayer.phase = 'serve_ready';
        this.matchRules.phase = 'serve_ready';
      }
      this.player.pos = cloneV3(placement.receiverPos);
      this.ball = {
        pos: {
          x: this.aiPlayer.pos.x - 0.28,
          y: 0.88,
          z: this.aiPlayer.pos.z + 0.16,
        },
        vel: { x: 0, y: 0, z: 0 },
        spin: { x: 0, y: 0, z: 0 },
        active: true,
        resting: false,
        lastHitBy: null,
        bounceCountOnSide: 0,
      };
      this.prevBallPos = cloneV3(this.ball.pos);
      this.courtRenderer.setServiceTargetHighlight(
        this.gameMode === 'online_pvp' ? placement.targetBoxSignX : null,
        'player',
      );
      this.statusBanner = `${aiName} 发球准备（${placement.sideLabel}）· 接发球须先等球落地`;
    }
    if (this.gameMode === 'online_pvp' && this.onlineSession?.role === 'host') {
      this.broadcastHostPvpState();
    }
  }

  /** 注册联机传输回调（房主发状态/事件，客队发操作） */
  public setOnlinePvpBridge(
    bridge: {
      onSendGuestInput?: (inp: PvpInputPacket) => void;
      onSendHostState?: (state: PvpStatePacket) => void;
      onSendHostEvent?: (ev: PvpVfxEvent) => void;
    } | null,
  ): void {
    this.onlineBridge = bridge;
  }

  /** 启动双人实时联机对战（房主运行权威 60Hz 仿真，客队自动切北侧镜像视角与本地地面箭头） */
  public startOnlinePvpMatch(config: {
    role: PvpRole;
    roomCode: string;
    hostCharId: CharacterId;
    guestCharId: CharacterId;
    hostName: string;
    guestName: string;
    arenaTheme: ArenaThemeId;
    ruleVariant: RuleVariant;
    scoringMode: ScoringMode;
    dynamicCourtEnabled: boolean;
    pingMs?: number;
  }): void {
    this.tournamentMgr.stopTournament();
    this.showPodium = false;
    this.gameMode = 'online_pvp';
    this.difficulty = 'normal';
    this.arenaTheme = config.arenaTheme;
    this.ruleVariant = config.ruleVariant;
    this.dynamicCourtEnabled = config.dynamicCourtEnabled;
    this.matchRules.setScoringMode(config.scoringMode);

    this.playerCharId = isPlayableCharacter(config.hostCharId)
      ? config.hostCharId
      : DEFAULT_PLAYER_CHAR_ID;
    this.playerPaddleId = getCharacterProfile(this.playerCharId).signaturePaddleId;
    this.aiCharId = isPlayableCharacter(config.guestCharId)
      ? config.guestCharId
      : 'baobao';
    this.aiPaddleId = getCharacterProfile(this.aiCharId).signaturePaddleId;

    this.onlineSession = {
      role: config.role,
      roomCode: config.roomCode,
      hostName: config.hostName,
      guestName: config.guestName,
      pingMs: config.pingMs ?? 12,
      peerDisconnected: false,
      rematchLocalReady: false,
      rematchPeerReady: false,
    };
    this.guestSyncTarget = null;
    this.guestLastBallResetSeq = -1;
    this.pvpInputSeq = 0;
    this.pvpStateSeq = 0;
    this.pvpInputSendAccum = 0;
    this.pvpStateSendAccum = 0;
    this.remoteGuestInput = {
      seq: 0,
      worldMoveX: 0,
      worldMoveZ: 0,
      sprint: false,
      leftDown: false,
      rightDown: false,
      curveDown: false,
      justPressedLeft: false,
      justPressedRight: false,
      justPressedCurve: false,
      justPressedJump: false,
      justPressedDive: false,
      justPressedCancelCharge: false,
      justPressedServeReady: false,
      flowDown: false,
      justPressedOverdrive: false,
      aimDir: { x: 0, y: 0, z: 1 },
    };

    const isGuest = config.role === 'guest';
    this.cameraController.setViewSide(isGuest ? 'north' : 'south');
    this.cameraController.setShowcaseMode('off');
    this.playerRenderer.setLocalGroundAidEnabled(!isGuest);
    this.aiRenderer.setLocalGroundAidEnabled(isGuest);

    this.labOptions = {
      ...this.labOptions,
      showLandingGuide: true,
    };
    this.syncRosterAndArenaVisuals();
    this.resetFullMatchCounters();
    this.applyModeSetup();
    this.setPaused(false);
    this.stopOnlineHostKeepAlive();
    if (!isGuest) {
      this.lastHostRafMs = performance.now();
      this.broadcastHostPvpState();
      this.startOnlineHostKeepAlive();
    }
    this.emitSnapshot();
  }

  private startOnlineHostKeepAlive(): void {
    this.stopOnlineHostKeepAlive();
    if (typeof window === 'undefined') return;
    this.onlineHostKeepAliveTimer = window.setInterval(() => {
      if (
        this.disposed ||
        this.paused ||
        this.uiBlockingInput ||
        this.gameMode !== 'online_pvp' ||
        this.onlineSession?.role !== 'host'
      ) {
        return;
      }
      const now = performance.now();
      if (now - this.lastHostRafMs < 55) return;
      this.lastHostRafMs = now;
      const activePhysics = this.getActivePhysicsConfig();
      const fixedDt = activePhysics.fixedDt;
      const neutralInput: InputSnapshot = {
        moveX: 0,
        moveZ: 0,
        sprint: false,
        leftDown: false,
        rightDown: false,
        curveDown: false,
        flowDown: false,
        justPressedLeft: false,
        justPressedRight: false,
        justPressedCurve: false,
        justPressedJump: false,
        justPressedDive: false,
        justPressedOverdrive: false,
        justPressedServe: false,
        justPressedFeed: false,
        justPressedCamera: false,
        justPressedLab: false,
        justPressedMute: false,
        justPressedCancelCharge: false,
        justPressedPause: false,
        pointerNdcX: 0,
        pointerNdcY: 0,
        hasPointerMoved: false,
      };
      const basis = this.cameraController.getBasisXZ();
      this.stepSimulation(fixedDt, neutralInput, this.player.aimDir, basis);
      this.stepSimulation(fixedDt, neutralInput, this.player.aimDir, basis);
      this.broadcastHostPvpState();
      this.emitSnapshot();
    }, 33);
  }

  private stopOnlineHostKeepAlive(): void {
    if (this.onlineHostKeepAliveTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.onlineHostKeepAliveTimer);
      this.onlineHostKeepAliveTimer = null;
    }
  }

  /** 退出联机对局并完整还原单人南侧视角与地面箭头 */
  public exitOnlinePvpMatch(): void {
    this.stopOnlineHostKeepAlive();
    this.onlineSession = null;
    this.guestSyncTarget = null;
    this.cameraController.setViewSide('south');
    this.playerRenderer.setLocalGroundAidEnabled(true);
    this.aiRenderer.setLocalGroundAidEnabled(false);
    if (this.gameMode === 'online_pvp') {
      this.gameMode = 'world_tour';
    }
    this.emitSnapshot();
  }

  public setOnlineMetaUpdate(meta: {
    pingMs?: number;
    peerDisconnected?: boolean;
    rematchLocalReady?: boolean;
    rematchPeerReady?: boolean;
  }): void {
    if (!this.onlineSession) return;
    if (meta.pingMs !== undefined) this.onlineSession.pingMs = meta.pingMs;
    if (meta.peerDisconnected !== undefined) {
      this.onlineSession.peerDisconnected = meta.peerDisconnected;
      if (meta.peerDisconnected) {
        this.statusBanner = '⚠️ 对手已断开联机连接，可返回联机大厅重新约战';
      }
    }
    if (meta.rematchLocalReady !== undefined) {
      this.onlineSession.rematchLocalReady = meta.rematchLocalReady;
    }
    if (meta.rematchPeerReady !== undefined) {
      this.onlineSession.rematchPeerReady = meta.rematchPeerReady;
    }
    this.emitSnapshot();
  }

  /** 房主接收客队发来的实时操作包（锁存单帧按键边沿避免丢拍） */
  public receiveRemoteGuestInput(inp: PvpInputPacket): void {
    if (this.gameMode !== 'online_pvp' || this.onlineSession?.role !== 'host') {
      return;
    }
    this.remoteGuestInput = {
      ...inp,
      justPressedLeft: this.remoteGuestInput.justPressedLeft || inp.justPressedLeft,
      justPressedRight: this.remoteGuestInput.justPressedRight || inp.justPressedRight,
      justPressedCurve: this.remoteGuestInput.justPressedCurve || inp.justPressedCurve,
      justPressedJump: this.remoteGuestInput.justPressedJump || inp.justPressedJump,
      justPressedDive: this.remoteGuestInput.justPressedDive || inp.justPressedDive,
      justPressedCancelCharge:
        this.remoteGuestInput.justPressedCancelCharge || inp.justPressedCancelCharge,
      justPressedServeReady:
        this.remoteGuestInput.justPressedServeReady || inp.justPressedServeReady,
      justPressedOverdrive:
        this.remoteGuestInput.justPressedOverdrive || inp.justPressedOverdrive,
    };
  }

  /** 客队接收房主权威状态快照（驱动球体、双方动作、得分、机关与镜头） */
  public receiveRemoteHostState(state: PvpStatePacket): void {
    if (this.gameMode !== 'online_pvp' || this.onlineSession?.role !== 'guest') {
      return;
    }
    this.guestSyncTarget = state;
    const snapChangedReset = state.ballResetSeq !== this.guestLastBallResetSeq;
    if (snapChangedReset) {
      this.guestLastBallResetSeq = state.ballResetSeq;
      this.ball = {
        ...state.ball,
        pos: cloneV3(state.ball.pos),
        vel: cloneV3(state.ball.vel),
        spin: cloneV3(state.ball.spin),
      };
      this.prevBallPos = cloneV3(state.ball.pos);
      this.player = { ...state.hostPlayer, pos: cloneV3(state.hostPlayer.pos), vel: cloneV3(state.hostPlayer.vel) };
      this.aiPlayer = { ...state.guestPlayer, pos: cloneV3(state.guestPlayer.pos), vel: cloneV3(state.guestPlayer.vel) };
      this.effectsRenderer.clearTrail();
      this.ballRenderer.clearShotTrails();
    } else {
      // 动作状态/能量/护盾/蓄力立即同步，三维位移交由逐帧插值丝滑过渡
      const curBallPos = cloneV3(this.ball.pos);
      const curHostPos = cloneV3(this.player.pos);
      const curGuestPos = cloneV3(this.aiPlayer.pos);
      this.ball = {
        ...state.ball,
        pos: curBallPos,
        vel: cloneV3(state.ball.vel),
        spin: cloneV3(state.ball.spin),
      };
      this.player = {
        ...state.hostPlayer,
        pos: curHostPos,
        vel: cloneV3(state.hostPlayer.vel),
      };
      this.aiPlayer = {
        ...state.guestPlayer,
        pos: curGuestPos,
        vel: cloneV3(state.guestPlayer.vel),
      };
    }

    this.matchRules.applySyncedSnapshot(state.match);
    this.matchStats = {
      ...state.stats,
      winnersByShot: { ...state.stats.winnersByShot },
      landingMarks: [...state.stats.landingMarks],
    };
    this.hazards = state.hazards.map((h) => ({ ...h, pos: cloneV3(h.pos) }));
    this.beacon = state.beacon ? { ...state.beacon, pos: cloneV3(state.beacon.pos) } : null;
    this.windSpeedX = state.windSpeedX;
    this.portalPhase = state.portalPhase;
    this.rallyCount = state.rallyCount;
    this.bestRally = state.bestRally;
    this.statusBanner = state.statusBanner;
    this.lastFeedback = state.lastFeedback ? { ...state.lastFeedback } : null;

    // 同步客队发球对角高亮提示
    if (this.matchRules.phase === 'serve_ready' && this.matchRules.shotNumberInRally === 0) {
      const targetSide = this.matchRules.server === 'ai' ? 'player' : 'ai';
      this.courtRenderer.setServiceTargetHighlight(
        this.matchRules.expectedServeTargetSignX,
        targetSide,
      );
    } else {
      this.courtRenderer.setServiceTargetHighlight(null);
    }
    this.emitSnapshot();
  }

  /** 客队精准回放房主下发的离散视听特效（击球拖尾/冲击波/弹地/大招特写/胜利礼花） */
  public receiveRemoteHostEvent(ev: PvpVfxEvent): void {
    if (this.gameMode !== 'online_pvp' || this.onlineSession?.role !== 'guest') {
      return;
    }
    switch (ev.kind) {
      case 'hit': {
        this.applyImpactFeedback(
          ev.shotType,
          ev.timing,
          ev.contactZone,
          ev.speed,
          ev.contactPos,
          ev.hitter === 'ai',
          ev.customTrailHex,
        );
        break;
      }
      case 'bounce': {
        this.soundEngine.playBounce(ev.speed, ev.isKitchen);
        this.effectsRenderer.spawnBounceRipple(ev.pos, ev.rippleKind);
        break;
      }
      case 'net': {
        this.soundEngine.playNetHit(ev.isTapeClip);
        if (!ev.isTapeClip) {
          this.cameraController.triggerShake(0.045, 0.09);
        }
        break;
      }
      case 'portal': {
        this.soundEngine.playFlowEnter();
        this.effectsRenderer.spawnHitBurst(ev.pos, '#38BDF8', 1.45);
        break;
      }
      case 'jump': {
        this.soundEngine.playJump();
        this.effectsRenderer.spawnGroundWave(ev.pos, ev.accentHex, 2.7);
        break;
      }
      case 'dive': {
        this.soundEngine.playDiveWhoosh();
        this.effectsRenderer.spawnGroundWave(ev.pos, ev.accentHex, 2.8);
        break;
      }
      case 'parry': {
        if (ev.guardBroken) {
          this.soundEngine.playGuardBreak();
          this.effectsRenderer.spawnHitBurst(ev.pos, '#EF4444', 1.7);
          this.cameraController.triggerShake(0.14, 0.2);
        } else {
          this.soundEngine.playParryClang();
          this.effectsRenderer.spawnHitBurst(ev.pos, '#38BDF8', 1.5);
        }
        break;
      }
      case 'ultimate': {
        this.soundEngine.playUltimateCutIn();
        this.effectsRenderer.triggerUltimateAura(ev.actorPos, ev.accentHex, 1.05);
        this.cameraController.triggerUltimateCutIn(
          ev.actorPos,
          ev.side === 'player',
          0.84,
        );
        this.ultimateSlowMoTimer = 0.72;
        this.cinematicMeta = {
          kind: 'ultimate',
          actorName: ev.actorName,
          skillName: ev.skillName,
          accentHex: ev.accentHex,
        };
        break;
      }
      case 'point_result': {
        const guestWon = ev.winner === 'ai';
        this.courtRenderer.triggerRefereeCall('good');
        if (ev.isMatchOver) {
          this.soundEngine.playMatchResult(guestWon);
          this.setCrowdMood(guestWon ? 'victory_cheer' : 'idle');
          this.effectsRenderer.spawnCelebrationFireworks(ev.winnerPos, true);
          if (guestWon) {
            this.cameraController.triggerPointCelebration(ev.winnerPos, false, 1.9);
            this.cinematicMeta = {
              kind: 'celebration',
              actorName: this.onlineSession.guestName,
              headline: '联机决胜 · 制霸全场！',
            };
          }
        } else {
          this.soundEngine.playPointResult(guestWon);
          this.setCrowdMood(guestWon ? 'point_cheer' : 'idle');
          if (guestWon) {
            this.effectsRenderer.spawnCelebrationFireworks(ev.winnerPos, false);
          }
        }
        break;
      }
      default:
        break;
    }
  }

  private emitPvpEvent(ev: PvpVfxEvent): void {
    if (this.gameMode === 'online_pvp' && this.onlineSession?.role === 'host') {
      this.onlineBridge?.onSendHostEvent?.(ev);
    }
  }

  private broadcastHostPvpState(): void {
    if (
      this.gameMode !== 'online_pvp' ||
      this.onlineSession?.role !== 'host' ||
      !this.onlineBridge?.onSendHostState
    ) {
      return;
    }
    this.pvpStateSeq += 1;
    const packet: PvpStatePacket = {
      seq: this.pvpStateSeq,
      serverTimeMs: performance.now(),
      ball: {
        ...this.ball,
        pos: cloneV3(this.ball.pos),
        vel: cloneV3(this.ball.vel),
        spin: cloneV3(this.ball.spin),
      },
      hostPlayer: {
        ...this.player,
        pos: cloneV3(this.player.pos),
        vel: cloneV3(this.player.vel),
      },
      guestPlayer: {
        ...this.aiPlayer,
        pos: cloneV3(this.aiPlayer.pos),
        vel: cloneV3(this.aiPlayer.vel),
      },
      match: this.matchRules.getSnapshot(),
      stats: {
        ...this.matchStats,
        winnersByShot: { ...this.matchStats.winnersByShot },
        landingMarks: [...this.matchStats.landingMarks],
      },
      hazards: this.hazards.map((h) => ({ ...h, pos: cloneV3(h.pos) })),
      beacon: this.beacon ? { ...this.beacon, pos: cloneV3(this.beacon.pos) } : null,
      windSpeedX: this.windSpeedX,
      portalPhase: this.portalPhase,
      rallyCount: this.rallyCount,
      bestRally: this.bestRally,
      statusBanner: this.statusBanner,
      lastFeedback: this.lastFeedback ? { ...this.lastFeedback } : null,
      cinematic:
        this.cinematicMeta.kind === 'none'
          ? null
          : {
              kind: this.cinematicMeta.kind,
              headline: this.cinematicMeta.headline,
              actorName: this.cinematicMeta.actorName,
              skillName: this.cinematicMeta.skillName,
              accentHex: this.cinematicMeta.accentHex,
            },
      ballResetSeq: this.pvpBallResetSeq,
    };
    this.onlineBridge.onSendHostState(packet);
  }

  public setFeedMode(mode: FeedMode): void {
    this.ballMachine.setFeedMode(mode);
    if (this.gameMode === 'training') {
      this.spawnMachineFeed();
    }
    this.emitSnapshot();
  }

  public triggerManualFeed(): void {
    if (this.isCompetitiveMode()) {
      this.restartMatch();
      return;
    }
    if (this.player.phase === 'serve_ready') {
      this.player.phase = 'idle';
      this.player.lockedIsServe = false;
    }
    this.spawnMachineFeed();
    this.emitSnapshot();
  }

  public enterServeReady(): void {
    if (this.isCompetitiveMode()) {
      if (this.matchRules.server === 'player' && this.matchRules.shotNumberInRally === 0) {
        this.setupMatchPoint();
      }
      this.emitSnapshot();
      return;
    }
    this.ball = this.ballMachine.preparePlayerServe(this.player);
    this.prevBallPos = cloneV3(this.ball.pos);
    this.currentPrediction = null;
    this.actualTrail = [];
    this.ballRenderer.clearShotTrails();
    this.ballRenderer.clearLastLanding();
    this.effectsRenderer.clearTrail();
    this.courtRenderer.setServiceTargetHighlight(-1, 'ai');
    this.statusBanner =
      '发球演练就绪：瞄准左前方绿色对角发球区并越过非截击厨房线，按住左键蓄力松开发球';
    this.emitSnapshot();
  }

  public cycleCamera(): void {
    this.cameraController.cyclePreset();
    this.emitSnapshot();
  }

  public toggleMute(): void {
    this.soundEngine.toggleMute();
    this.emitSnapshot();
  }

  public setShowcaseMode(mode: ShowcaseCameraMode): void {
    this.cameraController.setShowcaseMode(mode);
  }

  public setUiBlockingInput(blocked: boolean): void {
    this.uiBlockingInput = blocked;
    if (blocked) {
      this.cancelDanglingPlayerCharge();
      this.soundEngine.setMatchBgmState(false, this.arenaTheme, false);
      this.cameraController.cancelCinematic();
      this.ultimateSlowMoTimer = 0;
      this.cinematicMeta = { kind: 'none' };
      this.inputManager.clearAll();
      this.stepInputBuffer.clear();
    }
  }

  public applyUserSettings(settings: {
    masterVolume: number;
    bgmEnabled: boolean;
    bgmVolume: number;
    uiSfxEnabled: boolean;
    cameraShakeEnabled: boolean;
  }): void {
    this.soundEngine.setMasterVolume(settings.masterVolume);
    this.soundEngine.setBgmEnabled(settings.bgmEnabled);
    this.soundEngine.setBgmVolume(settings.bgmVolume);
    this.soundEngine.setUiSfxEnabled(settings.uiSfxEnabled);
    this.cameraController.setShakeEnabled(settings.cameraShakeEnabled);
  }

  public setMenuBgmActive(active: boolean): void {
    this.soundEngine.setMenuBgmActive(active);
  }

  public playUiSound(
    kind:
      | 'hover'
      | 'click'
      | 'back'
      | 'title_start'
      | 'vs_clash'
      | 'achievement',
  ): void {
    this.soundEngine.unlock();
    if (kind === 'hover') this.soundEngine.playUiHover();
    else if (kind === 'click') this.soundEngine.playUiClick();
    else if (kind === 'back') this.soundEngine.playUiBack();
    else if (kind === 'title_start') this.soundEngine.playTitleStart();
    else if (kind === 'vs_clash') this.soundEngine.playVsClash();
    else if (kind === 'achievement') this.soundEngine.playAchievementUnlock();
  }

  public setPaused(paused: boolean, reason: 'manual' | 'blur' = 'manual'): void {
    this.paused = paused;
    this.pauseReason = paused ? reason : null;
    if (paused) {
      this.cancelDanglingPlayerCharge();
      this.inputManager.clearAll();
      this.stepInputBuffer.clear();
    } else {
      this.lastFrameMs = performance.now();
    }
    this.emitSnapshot();
  }

  public getPhysicsConfig(): PhysicsConfig {
    return clonePhysicsConfig(this.physicsConfig);
  }

  public getChargeConfig(): ChargeConfig {
    return { ...this.chargeConfig };
  }

  public getLabOptions(): LabOverlayOptions {
    return { ...this.labOptions };
  }

  public updatePhysicsConfig(partial: Partial<PhysicsConfig>): void {
    this.physicsConfig = { ...this.physicsConfig, ...partial };
    this.emitSnapshot();
  }

  public updateChargeConfig(partial: Partial<ChargeConfig>): void {
    this.chargeConfig = { ...this.chargeConfig, ...partial };
    this.emitSnapshot();
  }

  public resetPhysicsConfig(): void {
    this.physicsConfig = clonePhysicsConfig(DEFAULT_PHYSICS_CONFIG);
    this.chargeConfig = { ...DEFAULT_CHARGE_CONFIG };
    this.emitSnapshot();
  }

  public setLabOptions(partial: Partial<LabOverlayOptions>): void {
    this.labOptions = { ...this.labOptions, ...partial };
    this.emitSnapshot();
  }

  private getLandmarkSlotForArena(theme: ArenaThemeId): ArenaExtraPropSlot {
    switch (theme) {
      case 'bamboo_courtyard':
        return 'lantern';
      case 'crimson_arena':
        return 'torch';
      case 'cyber_rooftop':
        return 'neonRing';
      case 'sunshine_coast':
      default:
        return 'palm';
    }
  }

  private async ensureArenaLandmarkLoaded(
    theme: ArenaThemeId,
    priority: GlbLoadPriority = 'low',
  ): Promise<void> {
    await this.ensureManifestSlotLoaded(
      this.getLandmarkSlotForArena(theme),
      priority,
    );
  }

  private async ensureManifestSlotLoaded(
    slot: ScenePropSlot | ManifestExtraSlot,
    priority: GlbLoadPriority = 'low',
  ): Promise<void> {
    if (this.disposed || this.loadedManifestSlots.has(slot)) return;

    await this.manifestConfigPromise;
    if (this.disposed || this.loadedManifestSlots.has(slot)) return;

    const rawFile = this.manifestData?.[slot]?.trim();
    if (!rawFile) return;

    const url = resolveModelUrl(rawFile);
    if (!url) return;

    const existing = this.inflightManifestSlots.get(slot);
    if (existing) {
      if (priority === 'high') {
        void fetchCachedGlbBuffer(url, 'high');
      }
      await existing;
      return;
    }

    const propHeights: Record<ScenePropSlot, number> = {
      umpire: 0.92,
      chair: 2.15,
      machine: 0.98,
      bench: 0.85,
      parasol: 2.45,
      tree: 2.65,
    };
    const propYaws: Partial<Record<ScenePropSlot, number>> = {
      bench: (-113.5 * Math.PI) / 180,
    };

    const task = (async () => {
      const gltf = await fetchAndParseGlbUrl(url, priority);
      if (!gltf) return;
      if (this.disposed) {
        disposeObject3DResources(gltf.scene);
        return;
      }

      const courtCap = this.courtRenderer as StadiumCrowdCapable;
      try {
        if (slot === 'umpire') {
          this.courtRenderer.setCustomUmpireAsset(
            buildNormalizedCharacterAsset(
              gltf,
              propHeights.umpire,
              'humanoid',
            ),
          );
        } else if (
          slot === 'chair' ||
          slot === 'machine' ||
          slot === 'bench' ||
          slot === 'parasol' ||
          slot === 'tree'
        ) {
          this.courtRenderer.setCustomSceneProp(
            slot,
            buildNormalizedPropAsset(gltf, propHeights[slot], propYaws[slot]),
          );
        } else if (slot === 'stadiumSeat') {
          courtCap.setCustomStadiumSeatModel?.(gltf);
        } else if (
          slot === 'spectatorA' ||
          slot === 'spectatorB' ||
          slot === 'spectatorC'
        ) {
          // 离线骨骼烘焙前主动让出一帧宏任务，确保首屏与菜单点击交互全程丝滑零卡顿
          await new Promise<void>((r) => setTimeout(r, 0));
          if (this.disposed) {
            disposeObject3DResources(gltf.scene);
            return;
          }
          const variantIndex: 0 | 1 | 2 =
            slot === 'spectatorA' ? 0 : slot === 'spectatorB' ? 1 : 2;
          courtCap.setCustomSpectatorVariant?.(variantIndex, gltf);
        } else if (slot === 'pickleball') {
          const ballBuilder = (
            gltfModelAdapter as {
              buildNormalizedBallAsset?: (
                g: GLTF,
                targetDiameterM?: number,
              ) => THREE.Group;
            }
          ).buildNormalizedBallAsset;
          if (!ballBuilder) {
            disposeObject3DResources(gltf.scene);
            return;
          }
          (this.ballRenderer as CustomBallCapable).setCustomBallGroup?.(
            ballBuilder(gltf),
          );
        } else {
          const extraSlot = slot as ArenaExtraPropSlot;
          const targetHeight = ARENA_EXTRA_PROP_HEIGHTS[extraSlot];
          courtCap.setCustomArenaExtraProp?.(
            extraSlot,
            buildNormalizedPropAsset(gltf, targetHeight),
          );
        }
        this.loadedManifestSlots.add(slot);
      } catch {
        disposeObject3DResources(gltf.scene);
      }
    })().finally(() => {
      this.inflightManifestSlots.delete(slot);
    });

    this.inflightManifestSlots.set(slot, task);
    await task;
  }

  private async tryLoadManifestModels(): Promise<void> {
    let resolveConfig!: () => void;
    this.manifestConfigPending = true;
    this.manifestConfigPromise = new Promise<void>((resolve) => {
      resolveConfig = () => {
        this.manifestConfigPending = false;
        resolve();
      };
    });

    try {
      const res = await fetch('/models/manifest.json');
      if (!res.ok) {
        resolveConfig();
        return;
      }
      const manifest = (await res.json()) as Partial<
        Record<CustomModelSlot | 'paddle' | ManifestExtraSlot, string>
      >;
      if (this.disposed) {
        resolveConfig();
        return;
      }
      this.manifestData = manifest;
      resolveConfig();

      const customTasks: Promise<void>[] = [];
      const loadUrl = (rawFile: string | undefined): string | null => {
        const trimmed = rawFile?.trim();
        return trimmed ? resolveModelUrl(trimmed) : null;
      };

      const playerUrl = loadUrl(manifest.player);
      if (playerUrl && manifest.player) {
        const fileName = manifest.player;
        customTasks.push(
          (async () => {
            const isHoverBot = /bot|hover|robot|drone|mecha|pixie/i.test(fileName);
            const gltf = await fetchAndParseGlbUrl(playerUrl, 'high');
            if (!gltf) return;
            if (this.disposed) {
              disposeObject3DResources(gltf.scene);
              return;
            }
            try {
              this.manualCharOverride.player = true;
              this.playerRenderer.setCustomCharacterAsset(
                buildNormalizedCharacterAsset(
                  gltf,
                  isHoverBot ? 1.06 : 1.28,
                  isHoverBot ? 'hover_mecha' : 'humanoid',
                ),
              );
              this.playerRenderer.setHoverMode(isHoverBot);
            } catch {
              disposeObject3DResources(gltf.scene);
            }
          })(),
        );
      }

      const aiUrl = loadUrl(manifest.ai);
      if (aiUrl && manifest.ai) {
        const fileName = manifest.ai;
        customTasks.push(
          (async () => {
            const isHoverBot = /bot|hover|robot|drone|mecha|pixie/i.test(fileName);
            const gltf = await fetchAndParseGlbUrl(aiUrl, 'high');
            if (!gltf) return;
            if (this.disposed) {
              disposeObject3DResources(gltf.scene);
              return;
            }
            try {
              this.manualCharOverride.ai = true;
              this.aiRenderer.setCustomCharacterAsset(
                buildNormalizedCharacterAsset(
                  gltf,
                  isHoverBot ? 1.06 : 1.28,
                  isHoverBot ? 'hover_mecha' : 'humanoid',
                ),
              );
              this.aiRenderer.setHoverMode(isHoverBot);
            } catch {
              disposeObject3DResources(gltf.scene);
            }
          })(),
        );
      }

      const pPaddleUrl = loadUrl(manifest.playerPaddle || manifest.paddle);
      if (pPaddleUrl) {
        customTasks.push(
          (async () => {
            const gltfP = await fetchAndParseGlbUrl(pPaddleUrl, 'high');
            if (!gltfP) return;
            if (this.disposed) {
              disposeObject3DResources(gltfP.scene);
              return;
            }
            try {
              this.manualPaddleOverride.player = true;
              this.playerRenderer.setCustomPaddleGroup(
                buildNormalizedPaddleAsset(gltfP),
              );
            } catch {
              disposeObject3DResources(gltfP.scene);
            }
          })(),
        );
      }

      const aPaddleUrl = loadUrl(manifest.aiPaddle || manifest.paddle);
      if (aPaddleUrl) {
        customTasks.push(
          (async () => {
            const gltfA = await fetchAndParseGlbUrl(aPaddleUrl, 'high');
            if (!gltfA) return;
            if (this.disposed) {
              disposeObject3DResources(gltfA.scene);
              return;
            }
            try {
              this.manualPaddleOverride.ai = true;
              this.aiRenderer.setCustomPaddleGroup(
                buildNormalizedPaddleAsset(gltfA),
              );
            } catch {
              disposeObject3DResources(gltfA.scene);
            }
          })(),
        );
      }

      // 分阶有序加载体育馆 3D 资产（受底层低优 2 并发队列节流，全程让路给首屏 UI 贴图与出战角色）：
      // 第一阶段：优先挂载当前可见核心球场设施、看台座椅/观众与当前场馆地标
      const activeLandmark = this.getLandmarkSlotForArena(this.arenaTheme);
      const stage1Order: Array<ScenePropSlot | ManifestExtraSlot> = [
        'pickleball',
        'stadiumSeat',
        'chair',
        'umpire',
        'parasol',
        'bench',
        activeLandmark,
        'spectatorA',
        'spectatorB',
        'spectatorC',
        'billboard',
        'scoreboard',
        'tree',
      ];
      // 第二阶段：后台空闲静默补齐其余场馆专属地标、发球机与总决赛领奖台（若中途切到对应模式/场馆则自动插队高优加载）
      const allLandmarks: ArenaExtraPropSlot[] = [
        'palm',
        'lantern',
        'torch',
        'neonRing',
      ];
      const stage2Order: Array<ScenePropSlot | ManifestExtraSlot> = [
        ...allLandmarks.filter((s) => s !== activeLandmark),
        'machine',
        'trophy',
        'podium',
      ];

      await Promise.allSettled([
        ...customTasks,
        ...stage1Order.map((slot) => this.ensureManifestSlotLoaded(slot, 'low')),
      ]);
      if (this.disposed) return;

      await Promise.allSettled(
        stage2Order.map((slot) => this.ensureManifestSlotLoaded(slot, 'low')),
      );
    } catch {
      resolveConfig();
      // 未配置外部模型清单时默认使用内置双关节高精潮玩模型
    }
  }

  public async loadCustomModelFile(
    slot: CustomModelSlot,
    file: File,
  ): Promise<boolean> {
    const isActorOrPaddleSlot =
      slot === 'player' ||
      slot === 'ai' ||
      slot === 'playerPaddle' ||
      slot === 'aiPaddle';
    if (this.isCompetitiveMode() && isActorOrPaddleSlot) {
      this.statusBanner =
        '正式对局锁定角色与本命拍原子装配，请前往全息训练馆工坊预览独立实验模型';
      this.emitSnapshot();
      return false;
    }
    const reqGen = this.bumpSlotLoadGen(slot);
    const isHoverBot = /bot|hover|robot|drone|mecha|pixie/i.test(file.name);
    const propHeights: Record<ScenePropSlot, number> = {
      umpire: 0.92,
      chair: 2.15,
      machine: 0.98,
      bench: 0.85,
      parasol: 2.45,
      tree: 2.65,
    };

    try {
      const buf = await file.arrayBuffer();
      const gltf = await parseGlbBuffer(buf);
      if (this.disposed || this.slotLoadGen[slot] !== reqGen) {
        disposeObject3DResources(gltf.scene);
        return false;
      }

      if (slot === 'player') {
        const asset = buildNormalizedCharacterAsset(
          gltf,
          isHoverBot ? 1.06 : 1.28,
          isHoverBot ? 'hover_mecha' : 'humanoid',
        );
        this.manualCharOverride.player = true;
        this.loadedRosterCharId.player = null;
        this.inflightRosterCharId.player = null;
        this.playerRenderer.setCustomCharacterAsset(asset);
        this.playerRenderer.setHoverMode(isHoverBot);
        this.statusBanner = `已实时装入玩家 3D 模型：${file.name}${isHoverBot ? '（磁悬浮模式）' : ''}`;
      } else if (slot === 'ai') {
        const asset = buildNormalizedCharacterAsset(
          gltf,
          isHoverBot ? 1.06 : 1.28,
          isHoverBot ? 'hover_mecha' : 'humanoid',
        );
        this.manualCharOverride.ai = true;
        this.loadedRosterCharId.ai = null;
        this.inflightRosterCharId.ai = null;
        this.aiRenderer.setCustomCharacterAsset(asset);
        this.aiRenderer.setHoverMode(isHoverBot);
        this.statusBanner = `已实时装入对手 3D 模型：${file.name}${isHoverBot ? '（磁悬浮模式）' : ''}`;
      } else if (slot === 'playerPaddle') {
        const padAsset = buildNormalizedPaddleAsset(gltf);
        this.manualPaddleOverride.player = true;
        this.loadedRosterPaddleId.player = null;
        this.inflightRosterPaddleId.player = null;
        this.playerRenderer.setCustomPaddleGroup(padAsset);
        this.statusBanner = `已实时装入玩家实验球拍：${file.name}`;
      } else if (slot === 'aiPaddle') {
        const padAsset = buildNormalizedPaddleAsset(gltf);
        this.manualPaddleOverride.ai = true;
        this.loadedRosterPaddleId.ai = null;
        this.inflightRosterPaddleId.ai = null;
        this.aiRenderer.setCustomPaddleGroup(padAsset);
        this.statusBanner = `已实时装入对手实验球拍：${file.name}`;
      } else if (slot === 'umpire') {
        const umpireAsset = buildNormalizedCharacterAsset(
          gltf,
          propHeights.umpire,
          'humanoid',
        );
        this.courtRenderer.setCustomUmpireAsset(umpireAsset);
        this.statusBanner = `已实时替换坐姿骨骼裁判员：${file.name}`;
      } else {
        const customYaw =
          slot === 'bench' ? (-113.5 * Math.PI) / 180 : undefined;
        const propAsset = buildNormalizedPropAsset(
          gltf,
          propHeights[slot],
          customYaw,
        );
        this.courtRenderer.setCustomSceneProp(slot, propAsset);
        this.statusBanner = `已实时替换赛场场景道具：${file.name}`;
      }
      this.emitSnapshot();
      return isHoverBot;
    } catch {
      this.statusBanner = `模型装入失败（${file.name} 不含有效三维网格或格式损坏），已保持当前场上模型`;
      this.emitSnapshot();
      return false;
    }
  }

  public rotateCustomModel(slot: CustomModelSlot): void {
    if (slot === 'player') {
      this.playerRenderer.rotateCustomCharacterYaw();
    } else if (slot === 'ai') {
      this.aiRenderer.rotateCustomCharacterYaw();
    } else if (slot === 'playerPaddle') {
      this.playerRenderer.rotateCustomPaddleYaw();
    } else if (slot === 'aiPaddle') {
      this.aiRenderer.rotateCustomPaddleYaw();
    } else {
      this.courtRenderer.rotateScenePropYaw(slot);
    }
  }

  private resetExtraManifestAssets(): void {
    const courtCap = this.courtRenderer as StadiumCrowdCapable;
    courtCap.setCustomSpectatorVariant?.(0, null);
    courtCap.setCustomSpectatorVariant?.(1, null);
    courtCap.setCustomSpectatorVariant?.(2, null);
    courtCap.setCustomStadiumSeatModel?.(null);
    for (const extraSlot of Object.keys(
      ARENA_EXTRA_PROP_HEIGHTS,
    ) as ArenaExtraPropSlot[]) {
      courtCap.setCustomArenaExtraProp?.(extraSlot, null);
    }
    (this.ballRenderer as CustomBallCapable).setCustomBallGroup?.(null);
  }

  public resetCustomModels(): void {
    this.manualCharOverride = { player: false, ai: false };
    this.manualPaddleOverride = { player: false, ai: false };
    this.loadedRosterCharId = { player: null, ai: null };
    this.loadedRosterPaddleId = { player: null, ai: null };
    this.inflightRosterCharId = { player: null, ai: null };
    this.inflightRosterPaddleId = { player: null, ai: null };
    this.loadedManifestSlots.clear();
    this.inflightManifestSlots.clear();
    this.missingGlbCache.clear();
    this.playerRenderer.clearHoverOverride();
    this.aiRenderer.clearHoverOverride();
    this.playerRenderer.setCustomCharacterAsset(null);
    this.aiRenderer.setCustomCharacterAsset(null);
    this.playerRenderer.setCustomPaddleGroup(null);
    this.aiRenderer.setCustomPaddleGroup(null);
    this.courtRenderer.resetCustomSceneProps();
    this.resetExtraManifestAssets();
    this.syncRosterAndArenaVisuals('high');
    void this.tryLoadManifestModels();
    this.statusBanner = '已恢复全部内置全明星角色、共鸣球拍与赛场道具';
    this.emitSnapshot();
  }

  public setCustomModelScale(scale: number): void {
    this.playerRenderer.setCustomModelScale(scale);
    this.aiRenderer.setCustomModelScale(scale);
  }

  public setCharacterHoverMode(role: 'player' | 'ai', enabled: boolean): void {
    if (role === 'player') {
      this.playerRenderer.setHoverMode(enabled);
    } else {
      this.aiRenderer.setHoverMode(enabled);
    }
  }

  /** 手机触控虚拟手柄桥接接口：支持双拇指摇杆、长按蓄力、滑动瞄准与单帧技能触发 */
  public setTouchControlsEnabled(enabled: boolean): void {
    this.inputManager.setTouchControlsEnabled(enabled);
  }

  public setVirtualMove(moveX: number, moveZ: number, sprint: boolean): void {
    this.inputManager.setVirtualMove(moveX, moveZ, sprint);
  }

  public setVirtualButton(btn: VirtualHoldButton, down: boolean): void {
    if (down) this.soundEngine.unlock();
    this.inputManager.setVirtualButton(btn, down);
  }

  public triggerVirtualAction(action: VirtualPulseAction): void {
    this.soundEngine.unlock();
    this.inputManager.triggerVirtualAction(action);
  }

  public setVirtualAim(aimX: number, aimForward = 1): void {
    this.inputManager.setVirtualAim(aimX, aimForward);
  }

  public clearVirtualAim(): void {
    this.inputManager.clearVirtualAim();
  }

  public clearVirtualInputs(): void {
    this.inputManager.clearVirtualInputs();
  }

  private spawnMachineFeed(): void {
    const res = this.ballMachine.createFeedBall(this.physicsConfig);
    this.ball = res.ball;
    this.prevBallPos = cloneV3(this.ball.pos);
    this.currentShotIsServe = false;
    this.actualTrail = [cloneV3(this.ball.pos)];
    this.currentPrediction = predictTrajectory(
      this.ball,
      this.physicsConfig,
      3.0,
      3,
      0.55,
      this.physicsConfig.fixedDt,
      this.getStepEnvironment(),
    );
    this.ballRenderer.setPrediction(this.currentPrediction);
    this.effectsRenderer.clearTrail();
    if (res.feedKind === 'heavy') {
      this.effectsRenderer.setTrailStyle('#FF7B1C', 0.21, true, 'heavy', 20, 0.96);
    } else {
      this.effectsRenderer.setTrailStyle('#C4FF0E', 0.1, true, 'subtle', 10, 0.58);
    }
    const kindNames = {
      drive: '底线抽球',
      dink: '网前轻吊',
      lob: '高弧吊球',
      heavy: '重炮破防球（按住 E 练习完美弹反）',
    };
    this.statusBanner = `全息发球：${kindNames[res.feedKind]} · 左键抽扣 / 右键放短高吊 / C 侧旋`;
  }

  private resolveActiveAimDirection(
    input: InputSnapshot,
    cameraBasis: ReturnType<CameraController['getBasisXZ']>,
  ): Vec3 {
    const isGuest =
      this.gameMode === 'online_pvp' && this.onlineSession?.role === 'guest';
    const actor = isGuest ? this.aiPlayer : this.player;

    if (input.isTouchInputMode) {
      if (input.virtualAimActive || !input.hasPointerMoved) {
        const isServe =
          actor.phase === 'serve_ready' ||
          Boolean(actor.lockedIsServe) ||
          (this.isCompetitiveMode() &&
            this.matchRules.phase === 'serve_ready' &&
            this.matchRules.shotNumberInRally === 0);
        const targetSignX =
          this.isCompetitiveMode() && this.matchRules.expectedServeTargetSignX
            ? this.matchRules.expectedServeTargetSignX
            : actor.pos.x >= 0
              ? -1
              : 1;
        return computeMobileTouchAimDirection({
          actorPos: actor.pos,
          cameraForwardXZ: cameraBasis.forwardXZ,
          cameraRightXZ: cameraBasis.rightXZ,
          virtualAimActive: Boolean(input.virtualAimActive),
          virtualAimX: input.virtualAimX ?? 0,
          virtualAimForward: input.virtualAimForward ?? 1,
          moveX: input.moveX,
          isServe,
          serveTargetSignX: targetSignX,
          isNorthSide: isGuest,
        });
      }
    }

    return this.projectMouseAim(
      input.pointerNdcX,
      input.pointerNdcY,
      input.hasPointerMoved,
    );
  }

  private projectMouseAim(ndcX: number, ndcY: number, hasMoved: boolean): Vec3 {
    const isGuest =
      this.gameMode === 'online_pvp' && this.onlineSession?.role === 'guest';
    const actor = isGuest ? this.aiPlayer : this.player;
    if (!hasMoved) {
      return isGuest ? { x: 0, y: 0, z: 1 } : actor.aimDir;
    }
    this.ndcPointer.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndcPointer, this.cameraController.camera);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.groundHit);
    const hitPoint = hit ? { x: hit.x, y: hit.y, z: hit.z } : null;
    if (isGuest) {
      if (!hitPoint) return { x: 0, y: 0, z: 1 };
      const dx = hitPoint.x - actor.pos.x;
      const dz = Math.max(0.25, hitPoint.z - actor.pos.z);
      const len = Math.hypot(dx, dz) || 1;
      return { x: dx / len, y: 0, z: dz / len };
    }
    return computeAimDirection(actor.pos, hitPoint, actor.aimDir);
  }

  private readonly loop = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = Math.min(0.05, Math.max(0, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    this.fpsAccumTime += rawDt;
    this.fpsFrames += 1;
    if (this.fpsAccumTime >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccumTime);
      this.fpsAccumTime = 0;
      this.fpsFrames = 0;
    }

    const input = this.inputManager.pollSnapshot();

    if (this.uiBlockingInput) {
      this.stepInputBuffer.clear();
      if (this.backgroundSuspended) {
        return;
      }
      const showcaseMode = this.cameraController.getShowcaseMode();
      if (showcaseMode === 'off' && this.crowdMood !== 'victory_cheer') {
        this.idleRenderAccum += rawDt;
        if (this.idleRenderAccum < 0.055) {
          return;
        }
        const idleDt = this.idleRenderAccum;
        this.idleRenderAccum = 0;
        this.cameraController.update(idleDt);
        this.renderer.shadowMap.autoUpdate = false;
        this.renderScene();
        return;
      }
      this.idleRenderAccum = 0;
      this.renderer.shadowMap.autoUpdate = true;
      this.cameraController.update(rawDt);
      this.tickArenaEnvironment(rawDt);
      const profile = getDifficultyProfile(this.difficulty);
      const reach = this.getPlayerReachProfile(profile);
      const aiReach = this.getAiReachProfile();
      this.playerRenderer.sync(
        this.player,
        false,
        rawDt,
        reach.standardReachRadius,
        profile.paddleVisualScale,
        false,
      );
      if (this.isCompetitiveMode()) {
        this.aiRenderer.sync(
          this.aiPlayer,
          false,
          rawDt,
          aiReach.standardReachRadius,
          1,
          false,
        );
      }
      (this.courtRenderer as StadiumCrowdCapable).update?.(
        rawDt,
        this.windSpeedX,
        this.ball.pos,
      );
      this.courtRenderer.syncArenaDynamics({
        hazards: this.hazards,
        beacon: this.beacon,
        portalRing: this.getActivePortalRing(),
        windSpeedX: this.windSpeedX,
        showPodium: this.showPodium,
        dt: rawDt,
      });
      this.renderScene();
      return;
    }

    if (input.justPressedPause) {
      this.setPaused(!this.paused, 'manual');
      return;
    }
    if (
      input.leftDown ||
      input.rightDown ||
      input.curveDown ||
      input.justPressedLeft ||
      input.justPressedRight ||
      input.justPressedCurve ||
      input.justPressedJump ||
      input.justPressedDive ||
      input.justPressedOverdrive ||
      input.justPressedServe ||
      input.justPressedFeed ||
      input.justPressedMute ||
      input.justPressedCancelCharge ||
      input.moveX !== 0 ||
      input.moveZ !== 0
    ) {
      this.soundEngine.unlock();
    }
    if (input.justPressedLab && !this.isCompetitiveMode()) {
      this.onToggleLab?.();
    }
    if (input.justPressedCamera) {
      this.cycleCamera();
    }
    if (input.justPressedMute) {
      this.toggleMute();
    }

    if (this.paused) {
      if (input.justPressedFeed) {
        this.triggerManualFeed();
        this.setPaused(false, 'manual');
        return;
      }
      this.idleRenderAccum += rawDt;
      if (this.idleRenderAccum < 0.055) {
        return;
      }
      const pausedDt = this.idleRenderAccum;
      this.idleRenderAccum = 0;
      this.cameraController.update(pausedDt);
      this.renderer.shadowMap.autoUpdate = false;
      this.renderScene();
      return;
    }

    this.idleRenderAccum = 0;
    this.renderer.shadowMap.autoUpdate = true;

    // 赛前入场运镜期间若玩家主动按键或点击，立刻丝滑跳过直接进入实战
    if (
      this.cameraController.getCinematicKind() === 'intro' &&
      (input.justPressedLeft ||
        input.justPressedRight ||
        input.justPressedServe ||
        input.justPressedJump ||
        input.moveX !== 0 ||
        input.moveZ !== 0)
    ) {
      this.skipCinematic();
    }

    // 同步四座场馆专属对局动态配乐与赛点/多拍高潮提速
    this.soundEngine.setMatchBgmState(
      true,
      this.arenaTheme,
      this.isMatchPointNow() || this.rallyCount >= 6,
    );

    if (this.gameMode !== 'online_pvp') {
      if (input.justPressedServe) {
        this.enterServeReady();
      } else if (input.justPressedFeed) {
        this.triggerManualFeed();
      }
    } else if (this.onlineSession?.role === 'host' && input.justPressedServe) {
      this.enterServeReady();
    }

    this.stepInputBuffer.ingestFrame(input);
    const continuousInput = this.stepInputBuffer.peekContinuous();
    const cameraBasis = this.cameraController.getBasisXZ();
    const aimDir = this.resolveActiveAimDirection(continuousInput, cameraBasis);

    const activePhysics = this.getActivePhysicsConfig();
    const fixedDt = activePhysics.fixedDt;
    const physStart = performance.now();
    let stepCount = 0;
    const maxStepsPerFrame = 8;

    if (this.ultimateSlowMoTimer > 0) {
      this.ultimateSlowMoTimer = Math.max(0, this.ultimateSlowMoTimer - rawDt);
    }

    const isOnlineGuest =
      this.gameMode === 'online_pvp' && this.onlineSession?.role === 'guest';
    if (isOnlineGuest) {
      // 联机客队：将北侧镜像视角下的 WASD/鼠标转为世界坐标发送给房主，同时丝滑插值渲染权威状态
      this.guestPendingEdges.justPressedLeft ||= input.justPressedLeft;
      this.guestPendingEdges.justPressedRight ||= input.justPressedRight;
      this.guestPendingEdges.justPressedCurve ||= input.justPressedCurve;
      this.guestPendingEdges.justPressedJump ||= input.justPressedJump;
      this.guestPendingEdges.justPressedDive ||= input.justPressedDive;
      this.guestPendingEdges.justPressedCancelCharge ||= input.justPressedCancelCharge;
      this.guestPendingEdges.justPressedServeReady ||= input.justPressedServe;
      this.guestPendingEdges.justPressedOverdrive ||= input.justPressedOverdrive;

      const hasAnyEdge = Object.values(this.guestPendingEdges).some(Boolean);
      this.pvpInputSendAccum += rawDt;
      if (hasAnyEdge || this.pvpInputSendAccum >= 0.02) {
        this.pvpInputSendAccum = 0;
        const wishX =
          cameraBasis.rightXZ.x * input.moveX + cameraBasis.forwardXZ.x * input.moveZ;
        const wishZ =
          cameraBasis.rightXZ.z * input.moveX + cameraBasis.forwardXZ.z * input.moveZ;
        this.pvpInputSeq += 1;
        this.onlineBridge?.onSendGuestInput?.({
          seq: this.pvpInputSeq,
          worldMoveX: wishX,
          worldMoveZ: wishZ,
          sprint: input.sprint,
          leftDown: input.leftDown,
          rightDown: input.rightDown,
          curveDown: input.curveDown,
          justPressedLeft: this.guestPendingEdges.justPressedLeft,
          justPressedRight: this.guestPendingEdges.justPressedRight,
          justPressedCurve: this.guestPendingEdges.justPressedCurve,
          justPressedJump: this.guestPendingEdges.justPressedJump,
          justPressedDive: this.guestPendingEdges.justPressedDive,
          justPressedCancelCharge: this.guestPendingEdges.justPressedCancelCharge,
          justPressedServeReady: this.guestPendingEdges.justPressedServeReady,
          flowDown: input.flowDown,
          justPressedOverdrive: this.guestPendingEdges.justPressedOverdrive,
          aimDir,
        });
        this.guestPendingEdges.justPressedLeft = false;
        this.guestPendingEdges.justPressedRight = false;
        this.guestPendingEdges.justPressedCurve = false;
        this.guestPendingEdges.justPressedJump = false;
        this.guestPendingEdges.justPressedDive = false;
        this.guestPendingEdges.justPressedCancelCharge = false;
        this.guestPendingEdges.justPressedServeReady = false;
        this.guestPendingEdges.justPressedOverdrive = false;
      }

      // 客队本地丝滑平滑插值球体与双方位置（距离跳变 > 1.8m 自动瞬时贴合）
      if (this.guestSyncTarget) {
        const interp = Math.min(1, rawDt * 24);
        const lerpPos = (cur: Vec3, dst: Vec3) => {
          const dist = Math.hypot(dst.x - cur.x, dst.y - cur.y, dst.z - cur.z);
          if (dist > 1.8) {
            cur.x = dst.x;
            cur.y = dst.y;
            cur.z = dst.z;
          } else {
            cur.x += (dst.x - cur.x) * interp;
            cur.y += (dst.y - cur.y) * interp;
            cur.z += (dst.z - cur.z) * interp;
          }
        };
        this.prevBallPos = cloneV3(this.ball.pos);
        lerpPos(this.ball.pos, this.guestSyncTarget.ball.pos);
        lerpPos(this.player.pos, this.guestSyncTarget.hostPlayer.pos);
        lerpPos(this.aiPlayer.pos, this.guestSyncTarget.guestPlayer.pos);
        // 客队本地瞄准箭头实时响应本地鼠标，零延迟反馈
        this.aiPlayer.aimDir = cloneV3(aimDir);
      }
      this.stepInputBuffer.clear();
    } else {
      // 大招特写期间采用 0.42 倍流畅电影慢动作，确保挥拍与完整随挥舒展连贯、毫不僵硬
      const simScale = this.ultimateSlowMoTimer > 0 ? 0.42 : 1;
      const simDt = rawDt * simScale;

      if (this.hitStopTimer > 0) {
        this.hitStopTimer = Math.max(0, this.hitStopTimer - rawDt);
      } else {
        this.accumulator += simDt;
        while (this.accumulator >= fixedDt && stepCount < maxStepsPerFrame) {
          const stepInput = this.stepInputBuffer.consumeForStep();
          this.stepSimulation(fixedDt, stepInput, aimDir, cameraBasis);
          this.accumulator -= fixedDt;
          stepCount += 1;
        }
        if (stepCount >= maxStepsPerFrame) {
          this.accumulator = 0;
        }
      }
      if (
        this.gameMode === 'online_pvp' &&
        this.onlineSession?.role === 'host'
      ) {
        this.lastHostRafMs = performance.now();
        this.pvpStateSendAccum += rawDt;
        if (this.pvpStateSendAccum >= 0.025) {
          this.pvpStateSendAccum = 0;
          this.broadcastHostPvpState();
        }
      }
    }
    this.lastPhysicsStepMs =
      stepCount > 0 ? performance.now() - physStart : this.lastPhysicsStepMs;

    // 球鞋急停变向摩擦声效（带冷却防刷屏）
    if (this.shoeSqueakCooldown > 0) {
      this.shoeSqueakCooldown = Math.max(0, this.shoeSqueakCooldown - rawDt);
    } else if (this.player.pos.y <= 0.02) {
      const prevSpd = Math.hypot(this.lastPlayerVelX, this.lastPlayerVelZ);
      const curSpd = Math.hypot(this.player.vel.x, this.player.vel.z);
      const dot =
        this.lastPlayerVelX * this.player.vel.x +
        this.lastPlayerVelZ * this.player.vel.z;
      if (prevSpd > 3.8 && (curSpd < 1.2 || dot < -4.0)) {
        this.soundEngine.playShoeSqueak();
        this.shoeSqueakCooldown = 0.65;
      }
    }
    this.lastPlayerVelX = this.player.vel.x;
    this.lastPlayerVelZ = this.player.vel.z;

    this.cameraController.update(rawDt);
    if (!this.cameraController.isCinematicActive() && this.cinematicMeta.kind !== 'none') {
      this.cinematicMeta = { kind: 'none' };
    }
    this.effectsRenderer.update(rawDt);

    const profile = getDifficultyProfile(this.difficulty);
    const reach = this.getPlayerReachProfile(profile);
    const aiReach = this.getAiReachProfile();
    const showGuard = this.ruleVariant === 'surge';
    const alpha = Math.min(1, Math.max(0, this.accumulator / fixedDt));
    const renderBallPos = isOnlineGuest
      ? cloneV3(this.ball.pos)
      : {
          x: this.prevBallPos.x + (this.ball.pos.x - this.prevBallPos.x) * alpha,
          y: this.prevBallPos.y + (this.ball.pos.y - this.prevBallPos.y) * alpha,
          z: this.prevBallPos.z + (this.ball.pos.z - this.prevBallPos.z) * alpha,
        };

    this.playerRenderer.sync(
      this.player,
      this.labOptions.showReachRing,
      rawDt,
      reach.standardReachRadius,
      profile.paddleVisualScale,
      showGuard,
    );
    if (this.isCompetitiveMode()) {
      this.aiRenderer.sync(
        this.aiPlayer,
        false,
        rawDt,
        aiReach.standardReachRadius,
        1,
        showGuard,
      );
    }
    this.ballRenderer.sync(
      this.ball,
      renderBallPos,
      this.currentPrediction,
      this.actualTrail,
      this.labOptions,
      rawDt,
      profile.ballTimeScale,
      {
        showZoneRings: profile.showZoneRings,
        greenRadius: reach.standardReachRadius,
        yellowRadius: reach.scrambleReachRadius,
        redRadius: reach.redReachRadius ?? reach.scrambleReachRadius,
        playerPos: this.player.pos,
      },
      Boolean(this.player.flowActive),
    );
    this.effectsRenderer.pushBallPos(
      renderBallPos,
      this.ball.active && !this.ball.resting && lenV3(this.ball.vel) > 1.2,
    );
    this.courtRenderer.pulseMachine(rawDt, renderBallPos);
    (this.courtRenderer as StadiumCrowdCapable).update?.(
      rawDt,
      this.windSpeedX,
      renderBallPos,
    );
    this.courtRenderer.syncArenaDynamics({
      hazards: this.hazards,
      beacon: this.beacon,
      portalRing: this.getActivePortalRing(),
      windSpeedX: this.windSpeedX,
      showPodium: this.showPodium,
      dt: rawDt,
    });

    this.renderScene();

    this.hudEmitTimer += rawDt;
    if (this.hudEmitTimer >= 0.05) {
      this.hudEmitTimer = 0;
      this.emitSnapshot();
    }
  };

  private applyImpactFeedback(
    shotType: ShotType,
    timing: TimingQuality,
    contactZone: ContactZone | undefined,
    speed: number,
    contactPos: Vec3,
    isHumanPlayer: boolean,
    customTrailHex?: string,
  ): void {
    this.soundEngine.playPaddleHit(shotType, timing, contactZone, speed);
    if (this.gameMode === 'online_pvp' && this.onlineSession?.role === 'host') {
      this.emitPvpEvent({
        kind: 'hit',
        hitter: isHumanPlayer ? 'player' : 'ai',
        shotType,
        timing,
        contactZone,
        speed,
        contactPos: cloneV3(contactPos),
        customTrailHex,
      });
    }
    const style = getShotTrailStyle(shotType, timing, contactZone, speed);
    const color =
      shotType === 'overdrive' && customTrailHex ? customTrailHex : style.color;
    this.effectsRenderer.setTrailStyle(
      color,
      style.width,
      style.enabled,
      style.tier,
      style.maxPoints,
      style.opacityScale,
    );
    const burstIntensity =
      shotType === 'overdrive'
        ? 2.4
        : shotType === 'smash'
          ? 1.6
          : timing === 'PERFECT'
            ? 1.25
            : 0.9;
    this.effectsRenderer.spawnHitBurst(contactPos, color, burstIntensity);
    this.ballRenderer.triggerImpactSquash(
      shotType === 'overdrive'
        ? 0.55
        : shotType === 'smash'
          ? 0.45
          : timing === 'PERFECT'
            ? 0.34
            : 0.22,
    );

    if (contactZone !== 'red') {
      if (shotType === 'overdrive') {
        this.hitStopTimer = Math.max(this.hitStopTimer, 0.048);
        this.cameraController.triggerShake(0.18, 0.26);
        this.cameraController.triggerPunch(5.0, isHumanPlayer ? 0.032 : -0.032, 0.36);
        this.effectsRenderer.spawnImpactShockwave(contactPos, color, 6.0);
        this.effectsRenderer.spawnImpactShockwave(contactPos, '#FFFFFF', 3.8);
        this.effectsRenderer.spawnSwingSlash(contactPos, color, isHumanPlayer, 2.1, false);
      } else if (shotType === 'smash') {
        const isAirSmash = isHumanPlayer
          ? this.player.pos.y >= 0.14
          : this.aiPlayer.pos.y >= 0.14;
        this.hitStopTimer = Math.max(
          this.hitStopTimer,
          isAirSmash ? 0.075 : 0.06,
        );
        this.cameraController.triggerShake(
          isAirSmash ? 0.135 : 0.105,
          isAirSmash ? 0.2 : 0.16,
        );
        this.cameraController.triggerPunch(
          isAirSmash ? 3.6 : 2.7,
          isHumanPlayer ? 0.022 : -0.022,
          0.26,
        );
        this.effectsRenderer.spawnImpactShockwave(contactPos, '#FF8C1A', isAirSmash ? 4.2 : 3.3);
        this.effectsRenderer.spawnSwingSlash(contactPos, '#FF8C1A', isHumanPlayer, isAirSmash ? 1.52 : 1.25, true);
      } else if (shotType === 'curve' || shotType === 'drive') {
        const isHeavy = timing === 'PERFECT' || speed >= 18.2;
        this.effectsRenderer.spawnSwingSlash(
          contactPos,
          color,
          isHumanPlayer,
          isHeavy ? 1.18 : 0.76,
          false,
        );
        if (isHumanPlayer && isHeavy) {
          this.hitStopTimer = Math.max(this.hitStopTimer, 0.032);
          this.cameraController.triggerShake(0.045, 0.1);
          this.cameraController.triggerPunch(1.8, 0.012, 0.2);
        }
      }
    }
  }

  private tickArenaEnvironment(dt: number): void {
    if (this.isDynamicArenaActive() && this.arenaTheme === 'bamboo_courtyard') {
      this.windPhase += dt * 0.65;
      this.windSpeedX = Math.sin(this.windPhase) * 2.15;
    } else {
      this.windSpeedX = 0;
    }
    if (this.isDynamicArenaActive() && this.arenaTheme === 'cyber_rooftop') {
      this.portalPhase += dt * 1.15;
    }
    if (this.beacon) {
      this.beacon.remainingSec -= dt;
      if (this.beacon.remainingSec <= 0) {
        this.beacon = null;
      }
    }
  }

  private stepSimulation(
    dt: number,
    input: ReturnType<InputManager['pollSnapshot']>,
    aimDir: Vec3,
    cameraBasis: ReturnType<CameraController['getBasisXZ']>,
  ): void {
    this.tickArenaEnvironment(dt);
    const profile = getDifficultyProfile(this.difficulty);
    const playerReach = this.getPlayerReachProfile(profile);
    const ballDt = dt * profile.ballTimeScale;

    if (this.isCompetitiveMode()) {
      this.stepMatchSimulation(
        dt,
        ballDt,
        input,
        aimDir,
        cameraBasis,
        profile,
        playerReach,
      );
    } else {
      this.stepTrainingSimulation(
        dt,
        ballDt,
        input,
        aimDir,
        cameraBasis,
        playerReach,
      );
    }
  }

  private stepMatchSimulation(
    dt: number,
    ballDt: number,
    input: ReturnType<InputManager['pollSnapshot']>,
    aimDir: Vec3,
    cameraBasis: ReturnType<CameraController['getBasisXZ']>,
    profile: DifficultyProfile,
    playerReach: ReachProfile,
  ): void {
    if (this.showPodium) return;

    const allowSurge = this.ruleVariant === 'surge';
    const lockInputs =
      this.matchRules.phase === 'point_over' ||
      this.matchRules.phase === 'match_over';

    // 1. 心流感知（Flow Shift）与破界绝技上膛（Overdrive Arm）
    const prevPlayerFlow = Boolean(this.player.flowActive);
    const pFlow = updateFlowShift(
      this.player,
      !lockInputs && input.flowDown,
      dt,
      allowSurge,
    );
    if (!prevPlayerFlow && pFlow) {
      this.soundEngine.playFlowEnter();
    }

    if (!lockInputs && input.justPressedOverdrive) {
      if (tryArmOverdrive(this.player, allowSurge)) {
        const pad = getCorePaddleProfile(this.playerPaddleId);
        // 按技能键只做瞬时上膛（绝不打断跑位），大招特写慢动作与光柱严格延迟至击球爆发瞬间触发
        this.soundEngine.playOverdriveArm();
        this.statusBanner = `⚡ 【${pad.skillName}】已蓄势上膛！挥拍击球瞬间引爆破界大招特写！`;
        this.emitSnapshot();
      }
    }

    const activePhysics = this.getActivePhysicsConfig();
    const activeCharge = this.getActiveChargeConfig();

    const isOnlineHost =
      this.gameMode === 'online_pvp' && this.onlineSession?.role === 'host';
    let aiCmd: {
      shouldEnterServeReady: boolean;
      shouldArmOverdrive?: boolean;
      flowDown?: boolean;
      stepInput: {
        moveX: number;
        moveZ: number;
        sprint: boolean;
        leftDown: boolean;
        rightDown: boolean;
        curveDown?: boolean;
        justPressedLeft: boolean;
        justPressedRight: boolean;
        justPressedCurve?: boolean;
        jump?: boolean;
        dive?: boolean;
        cancelCharge?: boolean;
        aimDir: Vec3;
      };
    };
    if (lockInputs) {
      aiCmd = {
        shouldEnterServeReady: false,
        shouldArmOverdrive: false,
        flowDown: false,
        stepInput: {
          moveX: 0,
          moveZ: 0,
          sprint: false,
          leftDown: false,
          rightDown: false,
          justPressedLeft: false,
          justPressedRight: false,
          aimDir: { x: 0, y: 0, z: 1 },
        },
      };
    } else if (isOnlineHost) {
      // 联机房主模式：直接以远端客队玩家实时操作驱动北侧选手（零 AI 干预，完全真人实时对决！）
      const g = this.remoteGuestInput;
      const canGuestEnterServe =
        g.justPressedServeReady &&
        this.matchRules.server === 'ai' &&
        this.matchRules.phase === 'pre_serve';
      aiCmd = {
        shouldEnterServeReady: canGuestEnterServe,
        shouldArmOverdrive: g.justPressedOverdrive,
        flowDown: g.flowDown,
        stepInput: {
          moveX: g.worldMoveX,
          moveZ: -g.worldMoveZ,
          sprint: g.sprint,
          leftDown: g.leftDown,
          rightDown: g.rightDown,
          curveDown: g.curveDown,
          justPressedLeft: g.justPressedLeft,
          justPressedRight: g.justPressedRight,
          justPressedCurve: g.justPressedCurve,
          jump: g.justPressedJump,
          dive: g.justPressedDive,
          cancelCharge: g.justPressedCancelCharge,
          aimDir: g.aimDir,
        },
      };
      // 消费本物理步的单帧按键边沿
      g.justPressedLeft = false;
      g.justPressedRight = false;
      g.justPressedCurve = false;
      g.justPressedJump = false;
      g.justPressedDive = false;
      g.justPressedCancelCharge = false;
      g.justPressedServeReady = false;
      g.justPressedOverdrive = false;
    } else {
      aiCmd = this.aiController.computeInput(
        this.aiPlayer,
        this.player,
        this.ball,
        profile,
        activePhysics,
        activeCharge,
        dt,
        {
          phase: this.matchRules.phase,
          server: this.matchRules.server,
          aiScore: this.matchRules.aiScore,
          shotNumberInRally: this.matchRules.shotNumberInRally,
          playerShotSeq: this.playerShotSeq,
        },
        this.getStepEnvironment(),
      );
    }

    const aFlow = updateFlowShift(
      this.aiPlayer,
      !lockInputs && Boolean(aiCmd.flowDown),
      dt,
      allowSurge,
    );
    if (!lockInputs && aiCmd.shouldArmOverdrive) {
      if (tryArmOverdrive(this.aiPlayer, allowSurge)) {
        // 对手上膛同样不打断节奏，真正挥拍击球打出大招时才触发慢动作特写演出
        this.soundEngine.playOverdriveArm();
        this.emitSnapshot();
      }
    }

    const playerDt = aFlow && !pFlow ? dt * FLOW_TIME_SCALE : dt;
    const aiDt = pFlow && !aFlow ? dt * FLOW_TIME_SCALE : dt;
    const effectiveBallDt =
      (pFlow && !aFlow) || (aFlow && !pFlow)
        ? ballDt * FLOW_TIME_SCALE
        : ballDt;

    // 2. 更新地面战术机关并获取冰面/火圈/森灵/太极修正
    const hazardMods = tickHazardsAndAffectActors(
      this.hazards,
      this.player,
      this.aiPlayer,
      effectiveBallDt,
    );

    const prevPlayerPhase = this.player.phase;
    const prevPlayerY = this.player.pos.y;
    const prevAiPhase = this.aiPlayer.phase;
    const prevAiY = this.aiPlayer.pos.y;
    const pChar = getCharacterProfile(this.playerCharId);
    const aChar = getCharacterProfile(this.aiCharId);

    // 3. 更新玩家动作与蓄力
    updatePlayer(
      this.player,
      {
        moveX: lockInputs ? 0 : input.moveX,
        moveZ: lockInputs ? 0 : input.moveZ,
        sprint: lockInputs ? false : input.sprint,
        leftDown: lockInputs ? false : input.leftDown,
        rightDown: lockInputs ? false : input.rightDown,
        curveDown: lockInputs ? false : input.curveDown,
        justPressedLeft: lockInputs ? false : input.justPressedLeft,
        justPressedRight: lockInputs ? false : input.justPressedRight,
        justPressedCurve: lockInputs ? false : input.justPressedCurve,
        jump: lockInputs ? false : input.justPressedJump,
        dive: lockInputs ? false : input.justPressedDive,
        cancelCharge: lockInputs ? false : input.justPressedCancelCharge,
        aimDir,
      },
      cameraBasis,
      this.ball,
      playerDt,
      activeCharge,
      {
        bounds: PLAYER_BOUNDS,
        activeWindowScale: profile.activeWindowScale,
        charSpeedMult: pChar.speedMult,
        onIce: hazardMods.playerMod.onIce,
        hazardSpeedMult: hazardMods.playerMod.speedMult,
        seaBreezeStaminaBonus:
          this.isDynamicArenaActive() &&
          ((this.arenaTheme === 'sunshine_coast' &&
            Math.abs(this.player.pos.x) > 2.45) ||
            (this.arenaTheme === 'crimson_arena' &&
              Math.abs(this.player.pos.z) > 4.6)),
      },
    );
    if (prevPlayerPhase !== 'diving' && this.player.phase === 'diving') {
      this.soundEngine.playDiveWhoosh();
      this.effectsRenderer.spawnGroundWave(this.player.pos, '#00E5FF', 2.9);
      this.cameraController.triggerPunch(2.1, 0.022, 0.22);
      this.emitPvpEvent({ kind: 'dive', side: 'player', pos: cloneV3(this.player.pos), accentHex: '#00E5FF' });
    } else if (!this.showPodium && prevPlayerY <= 1e-4 && this.player.pos.y > 1e-4) {
      this.soundEngine.playJump();
      this.emitPvpEvent({ kind: 'jump', side: 'player', pos: cloneV3(this.player.pos), accentHex: pChar.palette.primaryHex });
    } else if (!this.showPodium && prevPlayerY > 1e-4 && this.player.pos.y <= 1e-4) {
      this.soundEngine.playLand();
    }
    if (this.showPodium) {
      this.player.pos = { x: -0.18, y: 0.55, z: 2.2 };
      this.player.vel = { x: 0, y: 0, z: 0 };
      this.player.facingDir = { x: 0.12, y: 0, z: 0.99 };
      this.player.emoteKind = 'win';
      this.player.emoteTimer = 99;
    }
    if (
      prevPlayerPhase === 'charging' &&
      (this.player.phase === 'idle' || this.player.phase === 'serve_ready')
    ) {
      this.soundEngine.playCancelCharge();
      this.emitSnapshot();
    }
    if (prevPlayerPhase !== 'active' && this.player.phase === 'active') {
      this.soundEngine.playSwingWhoosh(this.player.lockedShotButton === 'right');
    }

    // 4. 更新 AI 动作
    if (aiCmd.shouldEnterServeReady) {
      this.aiPlayer.phase = 'serve_ready';
      this.matchRules.phase = 'serve_ready';
    }

    updatePlayer(
      this.aiPlayer,
      aiCmd.stepInput,
      DEFAULT_CAMERA_BASIS,
      this.ball,
      aiDt,
      activeCharge,
      {
        bounds: AI_BOUNDS,
        activeWindowScale: profile.activeWindowScale,
        maxWalkSpeed: isOnlineHost ? undefined : profile.aiMaxWalkSpeed,
        charSpeedMult: aChar.speedMult,
        onIce: hazardMods.aiMod.onIce,
        hazardSpeedMult: hazardMods.aiMod.speedMult,
        seaBreezeStaminaBonus:
          this.isDynamicArenaActive() &&
          ((this.arenaTheme === 'sunshine_coast' &&
            Math.abs(this.aiPlayer.pos.x) > 2.45) ||
            (this.arenaTheme === 'crimson_arena' &&
              Math.abs(this.aiPlayer.pos.z) > 4.6)),
      },
    );
    if (prevAiPhase !== 'diving' && this.aiPlayer.phase === 'diving') {
      this.soundEngine.playDiveWhoosh();
      this.effectsRenderer.spawnGroundWave(this.aiPlayer.pos, aChar.palette.primaryHex, 2.6);
      this.emitPvpEvent({ kind: 'dive', side: 'ai', pos: cloneV3(this.aiPlayer.pos), accentHex: aChar.palette.primaryHex });
    } else if (prevAiY <= 1e-4 && this.aiPlayer.pos.y > 1e-4) {
      this.soundEngine.playJump();
      // 机器人 / 对手起跳扣杀瞬间在脚底绽放升空推进波，让腾空动作醒目有力！
      this.effectsRenderer.spawnGroundWave(this.aiPlayer.pos, aChar.palette.primaryHex, 2.75);
      this.emitPvpEvent({ kind: 'jump', side: 'ai', pos: cloneV3(this.aiPlayer.pos), accentHex: aChar.palette.primaryHex });
    } else if (prevAiY > 1e-4 && this.aiPlayer.pos.y <= 1e-4) {
      this.soundEngine.playLand();
    }
    if (prevAiPhase !== 'active' && this.aiPlayer.phase === 'active') {
      this.soundEngine.playSwingWhoosh(this.aiPlayer.lockedShotButton === 'right');
    }

    // 5. 发球托球与发球站位保护
    if (
      this.matchRules.server === 'player' &&
      this.matchRules.shotNumberInRally === 0
    ) {
      this.player.pos.z = Math.max(COURT_HALF_LENGTH + 0.08, this.player.pos.z);
      if (this.matchRules.expectedServerSignX > 0) {
        this.player.pos.x = Math.max(0.18, this.player.pos.x);
      } else {
        this.player.pos.x = Math.min(-0.18, this.player.pos.x);
      }
    } else if (
      isOnlineHost &&
      this.matchRules.server === 'ai' &&
      this.matchRules.shotNumberInRally === 0
    ) {
      this.aiPlayer.pos.z = Math.min(-COURT_HALF_LENGTH - 0.08, this.aiPlayer.pos.z);
      if (this.matchRules.expectedServerSignX > 0) {
        this.aiPlayer.pos.x = Math.max(0.18, this.aiPlayer.pos.x);
      } else {
        this.aiPlayer.pos.x = Math.min(-0.18, this.aiPlayer.pos.x);
      }
    }

    const playerServingHold =
      this.matchRules.server === 'player' &&
      this.matchRules.shotNumberInRally === 0 &&
      (this.player.phase === 'serve_ready' ||
        (this.player.lockedIsServe && this.player.phase === 'charging'));
    if (playerServingHold) {
      this.ball.pos = {
        x: this.player.pos.x + 0.3,
        y: 0.88 - Math.sin(this.player.chargeRatio * Math.PI) * 0.08,
        z: this.player.pos.z - 0.16,
      };
      this.prevBallPos = cloneV3(this.ball.pos);
      return;
    }

    const aiServingHold =
      this.matchRules.server === 'ai' &&
      this.matchRules.shotNumberInRally === 0 &&
      (this.matchRules.phase === 'pre_serve' ||
        this.aiPlayer.phase === 'serve_ready' ||
        (this.aiPlayer.lockedIsServe && this.aiPlayer.phase === 'charging'));
    if (aiServingHold) {
      this.ball.pos = {
        x: this.aiPlayer.pos.x - 0.28,
        y: 0.88 - Math.sin(this.aiPlayer.chargeRatio * Math.PI) * 0.08,
        z: this.aiPlayer.pos.z + 0.16,
      };
      this.prevBallPos = cloneV3(this.ball.pos);
      return;
    }

    // 6. 球体确定性物理积分（含动态环境风场与赛博超频环）
    const env = this.getStepEnvironment();
    this.prevBallPos = cloneV3(this.ball.pos);
    const stepRes = stepBall(this.ball, effectiveBallDt, activePhysics, env);
    this.ball = stepRes.next;

    if (this.ball.active && !this.ball.resting) {
      const lastPt = this.actualTrail[this.actualTrail.length - 1];
      if (
        !lastPt ||
        Math.hypot(
          this.ball.pos.x - lastPt.x,
          this.ball.pos.y - lastPt.y,
          this.ball.pos.z - lastPt.z,
        ) > 0.08
      ) {
        this.actualTrail.push(cloneV3(this.ball.pos));
      }
    }

    for (const ev of stepRes.events) {
      this.matchRules.onPhysicsEvent(ev, this.ball);

      if (ev.type === 'PortalBoost') {
        this.soundEngine.playFlowEnter();
        this.effectsRenderer.spawnHitBurst(ev.pos, '#38BDF8', 1.45);
        this.emitPvpEvent({ kind: 'portal', pos: cloneV3(ev.pos) });
        if (allowSurge && (this.ball.lastHitBy === 'player' || this.ball.lastHitBy === 'ai')) {
          gainSurge(
            this.ball.lastHitBy === 'player' ? this.player : this.aiPlayer,
            15,
          );
        }
        this.currentPrediction = predictTrajectory(
          this.ball,
          activePhysics,
          3.2,
          3,
          0.55,
          activePhysics.fixedDt,
          env,
        );
        this.ballRenderer.setPrediction(this.currentPrediction);
      } else if (ev.type === 'NetContact') {
        this.soundEngine.playNetHit(ev.isTapeClip);
        this.emitPvpEvent({ kind: 'net', isTapeClip: ev.isTapeClip });
        if (!ev.isTapeClip) {
          this.cameraController.triggerShake(0.045, 0.09);
        }
      } else if (ev.type === 'BallBounce') {
        const isKitchenBounce =
          ev.courtZone === 'kitchen_player' || ev.courtZone === 'kitchen_opponent';
        this.soundEngine.playBounce(ev.speed, isKitchenBounce);
        const rippleKind =
          ev.courtZone === 'out'
            ? 'fault'
            : isKitchenBounce
              ? 'kitchen'
              : 'good';
        this.effectsRenderer.spawnBounceRipple(ev.pos, rippleKind);
        this.emitPvpEvent({
          kind: 'bounce',
          pos: cloneV3(ev.pos),
          speed: ev.speed,
          isKitchen: isKitchenBounce,
          rippleKind,
        });

        if (this.ball.bounceCountOnSide === 1) {
          // 破界超频绝技落点触发地面机关或冲击波
          if (
            allowSurge &&
            this.ball.overdrivePaddle &&
            ev.courtZone !== 'out' &&
            (this.ball.lastHitBy === 'player' || this.ball.lastHitBy === 'ai')
          ) {
            const hitterSide: Side = this.ball.lastHitBy;
            const onOpponentSide =
              hitterSide === 'player' ? ev.pos.z < 0 : ev.pos.z > 0;
            if (onOpponentSide) {
              const bounceFx = triggerOverdriveOnBounce(
                this.ball.overdrivePaddle,
                hitterSide,
                ev.pos,
                hitterSide === 'player' ? this.aiPlayer : this.player,
                this.hazards,
                this.nextHazardId,
              );
              this.nextHazardId = bounceFx.nextId;
              if (bounceFx.stunnedOpponent) {
                this.cameraController.triggerShake(0.09, 0.14);
              }
            }
          }

          if (this.ball.lastHitBy === 'player') {
            let info = formatLandingLabel(ev.courtZone, this.currentShotIsServe);
          if (this.currentShotIsServe) {
            const serveCheck = MatchRules.isLegalServeBounce(ev.pos, 'ai', -1);
            if (!serveCheck.ok) {
              info = {
                label: serveCheck.reason ?? '发球未落入对角发球区',
                kind: 'fault',
              };
            }
          }
            const settledFault =
              this.matchRules.rallySettled &&
              this.matchRules.lastPointWinner !== 'player';
            const finalKind = settledFault ? 'fault' : info.kind;
            this.ballRenderer.markLastLanding(ev.pos, finalKind);
            this.pushLandingMark({
              x: ev.pos.x,
              z: ev.pos.z,
              kind: finalKind,
              shotType: this.lastPlayerShotType,
            });
            if (this.lastFeedback) {
              this.lastFeedback = {
                ...this.lastFeedback,
                landingLabel: settledFault
                  ? (this.matchRules.lastPointReason ?? info.label)
                  : info.label,
                landingKind: finalKind,
              };
            }
            if (!settledFault && info.kind !== 'fault') {
              this.shotsInCourt += 1;
              if (this.gameMode === 'trials') {
                this.trialsMgr.recordEvent({
                  shotType: this.lastPlayerShotType,
                  shotSeq: this.playerShotSeq,
                  inCourt: true,
                  inKitchen: ev.courtZone === 'kitchen_opponent',
                  isTrickDive: Boolean(this.lastFeedback?.isTrickDive),
                  isPerfect: this.lastFeedback?.timing === 'PERFECT',
                  playerScore: this.matchRules.playerScore,
                  aiScore: this.matchRules.aiScore,
                });
                if (this.trialsMgr.getSnapshot().completed) {
                  this.matchRules.matchWinner = 'player';
                  this.matchRules.phase = 'match_over';
                  this.setCrowdMood('victory_cheer');
                }
              }
            }
          } else if (this.ball.lastHitBy === 'ai') {
            this.ballRenderer.markLastLanding(
              ev.pos,
              ev.courtZone === 'out' ? 'fault' : 'good',
            );
          }
        }
      }
    }

    // 7. 星环全息协防分身自动拦截检测
    const cloneHz = checkHoloCloneIntercept(
      this.hazards,
      this.ball,
      this.matchRules.shotNumberInRally,
    );
    if (cloneHz && !this.matchRules.rallySettled) {
      cloneHz.remainingSec -= 3.2;
      const owner = cloneHz.owner;
      const zSign = owner === 'player' ? -1 : 1;
      this.matchRules.shotNumberInRally += 1;
      this.soundEngine.playParryClang();
      this.effectsRenderer.spawnHitBurst(this.ball.pos, '#38BDF8', 1.4);
      this.ball = {
        pos: cloneV3(this.ball.pos),
        vel: { x: -this.ball.pos.x * 0.36, y: 5.2, z: zSign * 13.4 },
        spin: { x: zSign * 16, y: 0, z: 0 },
        active: true,
        resting: false,
        lastHitBy: owner,
        bounceCountOnSide: 0,
      };
      this.prevBallPos = cloneV3(this.ball.pos);
      this.currentPrediction = predictTrajectory(
        this.ball,
        activePhysics,
        3.2,
        3,
        0.55,
        activePhysics.fixedDt,
        env,
      );
      this.ballRenderer.setPrediction(this.currentPrediction);
      if (owner === 'player') {
        this.playerShotSeq += 1;
      }
      this.statusBanner = '🛡️ 星环全息协防卫成功自动救球反击！';
      this.emitSnapshot();
    }

    // 8. 检测玩家挥拍与鱼跃飞扑接触
    const canPlayerSwingHit =
      !this.matchRules.rallySettled &&
      this.matchRules.phase !== 'point_over' &&
      this.matchRules.phase !== 'match_over' &&
      this.ball.lastHitBy !== 'player' &&
      (this.player.phase === 'active' || this.player.phase === 'diving') &&
      !this.player.hasHitInCurrentSwing;

    if (canPlayerSwingHit) {
      const isServeAttempt =
        this.player.lockedIsServe || this.matchRules.shotNumberInRally === 0;
      const mustWaitPlayerBounce =
        !isServeAttempt &&
        this.matchRules.shotNumberInRally <= 2 &&
        this.ball.bounceCountOnSide === 0;
      const intentionalEarlyVolley =
        this.player.pos.z < 3.0 &&
        this.ball.pos.y > 1.0 &&
        Math.hypot(
          this.ball.pos.x - this.player.pos.x,
          this.ball.pos.z - this.player.pos.z,
        ) < 0.65;

      const zoneAnchor = getActiveZoneAnchor(
        this.ball,
        this.currentPrediction,
        profile.showZoneRings,
        this.labOptions.showLandingGuide,
      );
      const contact =
        mustWaitPlayerBounce && !intentionalEarlyVolley
          ? {
              hit: false,
              isScramble: false,
              contactZone: 'miss' as const,
              timing: 'MISS' as const,
              contactPos: this.ball.pos,
            }
          : evaluateSwingContact(
              this.player,
              this.ball,
              this.prevBallPos,
              playerReach,
              zoneAnchor,
            );
      if (contact.hit) {
        this.player.hasHitInCurrentSwing = true;
        this.player.isScrambleSwing = contact.isScramble;

        const legalHit = this.matchRules.onShotHit(
          'player',
          this.player.pos,
          this.player.vel,
          this.ball,
          isServeAttempt,
        );

        this.courtRenderer.setServiceTargetHighlight(null);

        if (!legalHit) {
          this.ball = {
            ...this.ball,
            vel: { x: 0, y: 0, z: 0 },
            spin: { x: 0, y: 0, z: 0 },
            resting: true,
          };
          this.lastFeedback = {
            shotType: this.player.activeShotType,
            timing: contact.timing,
            isScramble: contact.isScramble,
            speedMps: 0,
            chargeRatio: this.player.lockedChargeRatio,
            landingLabel: this.matchRules.lastPointReason ?? '击球犯规',
            landingKind: 'fault',
          };
          this.emitSnapshot();
        } else {
          // 拍面定力护盾与卸力弹反判定
          const parryEval = evaluateStabilityGuardOnHit(
            this.player,
            this.ball,
            contact.timing,
            allowSurge,
          );
          if (parryEval.isParry) {
            this.soundEngine.playParryClang();
            this.effectsRenderer.spawnHitBurst(contact.contactPos, '#38BDF8', 1.5);
          } else if (parryEval.guardBroken) {
            this.soundEngine.playGuardBreak();
            this.effectsRenderer.spawnHitBurst(contact.contactPos, '#EF4444', 1.8);
            this.cameraController.triggerShake(0.14, 0.22);
            this.ball = {
              ...this.ball,
              vel: { x: 0, y: 0, z: 0 },
              resting: true,
            };
            this.matchRules.settleRally('ai', '玩家拍面定力崩溃破防！');
            this.emitSnapshot();
            return;
          }

          const inBeacon = Boolean(
            this.beacon &&
              this.beacon.side === 'player' &&
              Math.hypot(
                this.player.pos.x - this.beacon.pos.x,
                this.player.pos.z - this.beacon.pos.z,
              ) <=
                this.beacon.radius + 0.35,
          );
          if (inBeacon) {
            this.beacon = null;
          }

          const launch = computeShotLaunch({
            player: this.player,
            ball: this.ball,
            contactPos: contact.contactPos,
            timing: contact.timing,
            isScramble: contact.isScramble,
            isTrickDive: contact.isTrickDive,
            inBreakBeacon: inBeacon,
            overdrivePaddleId: this.player.overdriveArmed
              ? this.playerPaddleId
              : null,
            charPowerMult: pChar.powerMult,
            charSpinMult: pChar.spinMult,
            contactZone: contact.contactZone,
            randomJitter: (Math.random() - 0.5) * 2,
            reachProfile: playerReach,
          });

          const hitGroundSweet = Boolean(this.player.lockedInSweetSpot);
          const firedOverdrive = launch.resolvedShotType === 'overdrive';
          this.shotsAttempted += 1;
          this.playerShotSeq += 1;
          if (firedOverdrive) {
            this.player.overdriveArmed = false;
            this.player.surgeEnergy = 0;
            if (this.gameMode === 'trials') {
              this.trialsMgr.recordEvent({
                shotType: 'overdrive',
                shotSeq: this.playerShotSeq,
                playerScore: this.matchRules.playerScore,
                aiScore: this.matchRules.aiScore,
              });
            }
          } else if (allowSurge) {
            let gain = 8 + Math.round(this.player.lockedChargeRatio * 7);
            if (hitGroundSweet) gain += 4;
            if (contact.timing === 'PERFECT') gain += 10;
            if (contact.isTrickDive) gain += 25;
            if (launch.resolvedShotType === 'curve') gain += 4;
            // 炽阳红土大满贯馆「烈阳热风涡」：甜点绿区或完美时机击球额外 +25% 聚能
            if (
              this.isDynamicArenaActive() &&
              this.arenaTheme === 'crimson_arena' &&
              (hitGroundSweet || contact.timing === 'PERFECT')
            ) {
              gain = Math.round(gain * 1.25);
            }
            gainSurge(this.player, gain);
          }

          const padProf = getCorePaddleProfile(this.playerPaddleId);
          this.player.activeShotType = launch.resolvedShotType;
          this.lastPlayerShotType = launch.resolvedShotType;
          this.currentShotIsServe = isServeAttempt;
          const speedKmh = Math.round(launch.speed * profile.ballTimeScale * 3.6);
          this.matchStats.maxBallSpeedKmh = Math.max(
            this.matchStats.maxBallSpeedKmh,
            speedKmh,
          );
          this.applyImpactFeedback(
            launch.resolvedShotType,
            contact.timing,
            contact.contactZone,
            launch.speed,
            contact.contactPos,
            true,
            padProf.trailHex,
          );

          this.ball = {
            pos: cloneV3(contact.contactPos),
            vel: launch.vel,
            spin: launch.spin,
            active: true,
            resting: false,
            lastHitBy: 'player',
            bounceCountOnSide: 0,
            overdrivePaddle: firedOverdrive ? this.playerPaddleId : null,
            powerStrike:
              allowSurge &&
              (firedOverdrive ||
                (launch.resolvedShotType === 'smash' && inBeacon)),
            mirageOffset: null,
          };

          if (firedOverdrive) {
            this.nextHazardId = triggerOverdriveOnLaunch(
              this.playerPaddleId,
              'player',
              this.player,
              this.ball,
              this.hazards,
              this.nextHazardId,
            );
            // 击球爆发瞬间触发大招特写流畅慢动作运镜、元素光柱与大招横幅，并确保完整呈现挥拍与随挥！
            this.player.phaseElapsed = Math.min(this.player.phaseElapsed, 0.025);
            this.soundEngine.playUltimateCutIn();
            this.effectsRenderer.triggerUltimateAura(
              this.player.pos,
              padProf.trailHex,
              1.1,
            );
            this.cameraController.triggerUltimateCutIn(this.player.pos, true, 0.92);
            this.ultimateSlowMoTimer = 0.82;
            this.cinematicMeta = {
              kind: 'ultimate',
              actorName: pChar.name,
              skillName: padProf.skillName,
              accentHex: padProf.trailHex,
            };
            this.emitPvpEvent({
              kind: 'ultimate',
              side: 'player',
              actorPos: cloneV3(this.player.pos),
              actorName: pChar.name,
              skillName: padProf.skillName,
              accentHex: padProf.trailHex,
            });
          }

          this.prevBallPos = cloneV3(this.ball.pos);
          this.actualTrail = [cloneV3(this.ball.pos)];
          this.currentPrediction = predictTrajectory(
            this.ball,
            activePhysics,
            3.2,
            3,
            0.55,
            activePhysics.fixedDt,
            env,
          );
          this.ballRenderer.setPrediction(this.currentPrediction);

          const weakPlayerReturn =
            contact.isScramble ||
            (launch.speed < 11.2 && launch.resolvedShotType !== 'dink');
          this.beacon = maybeCreateBreakBeacon(
            'ai',
            this.currentPrediction.firstBounce?.pos ?? null,
            weakPlayerReturn,
            allowSurge,
          );

          this.rallyCount += 1;
          this.bestRally = Math.max(this.bestRally, this.rallyCount);
          const stage = this.matchRules.getTwoBounceStage();
          this.statusBanner = firedOverdrive
            ? `🔥 破界超频绝技【${padProf.skillName}】轰出！`
            : parryEval.isParry
              ? '✨ 完美卸力弹反！无伤化解重球并反充聚能！'
              : stage === 'await_serve_bounce'
                ? '发球已出：接发方须等球落地后再击打'
                : stage === 'await_return_bounce'
                  ? '接发已回：发球方回球须等落地（之后可截击）'
                  : '自由对抗中：C 键香蕉侧旋 / 按住 E 心流感知 / 满能按 F 破界绝技';

          this.lastFeedback = {
            shotType: launch.resolvedShotType,
            timing: contact.timing,
            isScramble: contact.isScramble,
            isTrickDive: contact.isTrickDive,
            isParry: parryEval.isParry,
            sweetSpotHit: hitGroundSweet,
            contactZone: contact.contactZone,
            speedMps: launch.speed * profile.ballTimeScale,
            chargeRatio: this.player.lockedChargeRatio,
            landingLabel:
              contact.contactZone === 'red' ? '红圈失位勉强碰球！' : '飞行中...',
            landingKind: 'pending',
          };
          this.emitSnapshot();
        }
      }
    }

    if (
      prevPlayerPhase === 'active' &&
      this.player.phase === 'recovery' &&
      !this.player.hasHitInCurrentSwing
    ) {
      this.lastFeedback = {
        shotType: this.player.activeShotType,
        timing: 'MISS',
        isScramble: false,
        speedMps: 0,
        chargeRatio: this.player.lockedChargeRatio,
        landingLabel: '挥空未接触',
        landingKind: 'fault',
      };
      this.emitSnapshot();
    }

    // 9. 检测 AI 挥拍与飞扑接触
    if (
      !this.matchRules.rallySettled &&
      this.matchRules.phase !== 'point_over' &&
      this.matchRules.phase !== 'match_over' &&
      this.ball.lastHitBy !== 'ai' &&
      (this.aiPlayer.phase === 'active' || this.aiPlayer.phase === 'diving') &&
      !this.aiPlayer.hasHitInCurrentSwing
    ) {
      const aiReach = this.getAiReachProfile();
      const aiContact = evaluateSwingContact(
        this.aiPlayer,
        this.ball,
        this.prevBallPos,
        aiReach,
      );
      if (aiContact.hit) {
        this.aiPlayer.hasHitInCurrentSwing = true;
        this.aiPlayer.isScrambleSwing = aiContact.isScramble;

        const isServe =
          this.aiPlayer.lockedIsServe || this.matchRules.shotNumberInRally === 0;
        const legalHit = this.matchRules.onShotHit(
          'ai',
          this.aiPlayer.pos,
          this.aiPlayer.vel,
          this.ball,
          isServe,
        );

        if (!legalHit) {
          this.ball = {
            ...this.ball,
            vel: { x: 0, y: 0, z: 0 },
            spin: { x: 0, y: 0, z: 0 },
            resting: true,
          };
          this.emitSnapshot();
        } else {
          const aiParry = evaluateStabilityGuardOnHit(
            this.aiPlayer,
            this.ball,
            aiContact.timing,
            allowSurge,
          );
          if (aiParry.isParry) {
            this.soundEngine.playParryClang();
            this.effectsRenderer.spawnHitBurst(
              aiContact.contactPos,
              '#38BDF8',
              1.4,
            );
          } else if (aiParry.guardBroken) {
            this.soundEngine.playGuardBreak();
            this.effectsRenderer.spawnHitBurst(
              aiContact.contactPos,
              '#EF4444',
              1.8,
            );
            this.cameraController.triggerShake(0.14, 0.2);
            this.ball = {
              ...this.ball,
              vel: { x: 0, y: 0, z: 0 },
              resting: true,
            };
            this.matchRules.settleRally('player', '击碎对手拍面定力直接破防得分！');
            this.emitSnapshot();
            return;
          }

          const aiInBeacon = Boolean(
            this.beacon &&
              this.beacon.side === 'ai' &&
              Math.hypot(
                this.aiPlayer.pos.x - this.beacon.pos.x,
                this.aiPlayer.pos.z - this.beacon.pos.z,
              ) <=
                this.beacon.radius + 0.35,
          );
          if (aiInBeacon) {
            this.beacon = null;
          }

          const aiLaunch = computeShotLaunch({
            player: this.aiPlayer,
            ball: this.ball,
            contactPos: aiContact.contactPos,
            timing: aiContact.timing,
            isScramble: aiContact.isScramble,
            isTrickDive: aiContact.isTrickDive,
            inBreakBeacon: aiInBeacon,
            overdrivePaddleId: this.aiPlayer.overdriveArmed
              ? this.aiPaddleId
              : null,
            charPowerMult: aChar.powerMult,
            charSpinMult: aChar.spinMult,
            randomJitter: (Math.random() - 0.5) * 1.4,
            reachProfile: aiReach,
          });

          const aiFiredOverdrive = aiLaunch.resolvedShotType === 'overdrive';
          if (aiFiredOverdrive) {
            this.aiPlayer.overdriveArmed = false;
            this.aiPlayer.surgeEnergy = 0;
          } else if (allowSurge) {
            let gain = 16 + Math.round(this.aiPlayer.lockedChargeRatio * 10);
            if (aiContact.timing === 'PERFECT') gain += 10;
            if (aiContact.isTrickDive) gain += 24;
            if (
              this.isDynamicArenaActive() &&
              this.arenaTheme === 'crimson_arena' &&
              aiContact.timing === 'PERFECT'
            ) {
              gain = Math.round(gain * 1.25);
            }
            gainSurge(this.aiPlayer, gain);
          }

          const aiPadProf = getCorePaddleProfile(this.aiPaddleId);
          this.aiPlayer.activeShotType = aiLaunch.resolvedShotType;
          const aiSpeedKmh = Math.round(
            aiLaunch.speed * profile.ballTimeScale * 3.6,
          );
          this.matchStats.maxBallSpeedKmh = Math.max(
            this.matchStats.maxBallSpeedKmh,
            aiSpeedKmh,
          );
          this.applyImpactFeedback(
            aiLaunch.resolvedShotType,
            aiContact.timing,
            aiContact.contactZone,
            aiLaunch.speed,
            aiContact.contactPos,
            false,
            aiPadProf.trailHex,
          );
          this.ball = {
            pos: cloneV3(aiContact.contactPos),
            vel: aiLaunch.vel,
            spin: aiLaunch.spin,
            active: true,
            resting: false,
            lastHitBy: 'ai',
            bounceCountOnSide: 0,
            overdrivePaddle: aiFiredOverdrive ? this.aiPaddleId : null,
            powerStrike:
              allowSurge &&
              (aiFiredOverdrive ||
                (aiLaunch.resolvedShotType === 'smash' && aiInBeacon)),
            mirageOffset: null,
          };
          if (aiFiredOverdrive) {
            this.nextHazardId = triggerOverdriveOnLaunch(
              this.aiPaddleId,
              'ai',
              this.aiPlayer,
              this.ball,
              this.hazards,
              this.nextHazardId,
            );
            // 对手挥拍击球打出绝技瞬间触发特写慢动作演出，完整呈现挥拍随挥
            this.aiPlayer.phaseElapsed = Math.min(this.aiPlayer.phaseElapsed, 0.025);
            this.soundEngine.playUltimateCutIn();
            this.effectsRenderer.triggerUltimateAura(
              this.aiPlayer.pos,
              aiPadProf.trailHex,
              1.0,
            );
            this.cameraController.triggerUltimateCutIn(this.aiPlayer.pos, false, 0.84);
            this.ultimateSlowMoTimer = 0.72;
            this.cinematicMeta = {
              kind: 'ultimate',
              actorName: aChar.name,
              skillName: aiPadProf.skillName,
              accentHex: aiPadProf.trailHex,
            };
            this.emitPvpEvent({
              kind: 'ultimate',
              side: 'ai',
              actorPos: cloneV3(this.aiPlayer.pos),
              actorName: aChar.name,
              skillName: aiPadProf.skillName,
              accentHex: aiPadProf.trailHex,
            });
          }

          this.prevBallPos = cloneV3(this.ball.pos);
          this.actualTrail = [cloneV3(this.ball.pos)];
          this.currentPrediction = predictTrajectory(
            this.ball,
            activePhysics,
            3.2,
            3,
            0.55,
            activePhysics.fixedDt,
            env,
          );
          this.ballRenderer.setPrediction(this.currentPrediction);

          const weakAiReturn =
            aiContact.isScramble ||
            (aiLaunch.speed < 11.4 && aiLaunch.resolvedShotType !== 'dink');
          this.beacon = maybeCreateBreakBeacon(
            'player',
            this.currentPrediction.firstBounce?.pos ?? null,
            weakAiReturn,
            allowSurge,
          );

          this.rallyCount += 1;
          this.bestRally = Math.max(this.bestRally, this.rallyCount);
          const stage = this.matchRules.getTwoBounceStage();
          this.statusBanner = aiFiredOverdrive
            ? `⚠️ 小心！${aChar.name} 释放【${aiPadProf.skillName}】，按住 E 心流弹反！`
            : this.beacon?.side === 'player'
              ? '🎯 对手回球偏软出现金色破绽信标！踏入光圈重扣强攻！'
              : stage === 'await_serve_bounce'
                ? `${aChar.name} 发球过来：必须等球落地后再接发！`
                : stage === 'await_return_bounce'
                  ? '对手回球：须等球落地后再回击'
                  : `${aChar.name} 回击：左键抽扣 / 右键放短高吊 / C 香蕉侧旋`;
          this.emitSnapshot();
        }
      }
    }

    // 10. 规则巡检与赛事晋级结算
    const tickRes = this.matchRules.tickStep(
      dt,
      this.player,
      this.aiPlayer,
      this.ball,
    );
    const isMatchOver = this.matchRules.phase === 'match_over';
    if (isMatchOver && !this.lastMatchOverFlag) {
      this.finalizeMatchOverIfNeeded();
      this.emitSnapshot();
    } else if (this.matchRules.rallySettled && !this.lastSettledRallyFlag) {
      this.lastSettledRallyFlag = true;
      this.recordSettledPoint();
      this.soundEngine.playPointResult(
        this.matchRules.lastPointWinner === 'player',
      );
      this.emitSnapshot();
    }
    if (
      (this.matchRules.phase === 'point_over' ||
        this.matchRules.phase === 'match_over') &&
      this.matchRules.lastPointReason
    ) {
      this.statusBanner = this.matchRules.lastPointReason;
      this.courtRenderer.setServiceTargetHighlight(null);
    }
    if (tickRes === 'start_next_point') {
      this.setupMatchPoint();
      this.emitSnapshot();
    }
  }

  private stepTrainingSimulation(
    dt: number,
    ballDt: number,
    input: ReturnType<InputManager['pollSnapshot']>,
    aimDir: Vec3,
    cameraBasis: ReturnType<CameraController['getBasisXZ']>,
    playerReach: ReachProfile,
  ): void {
    const allowSurge = this.ruleVariant === 'surge';
    const prevFlow = Boolean(this.player.flowActive);
    const pFlow = updateFlowShift(this.player, input.flowDown, dt, allowSurge);
    if (!prevFlow && pFlow) {
      this.soundEngine.playFlowEnter();
    }
    if (input.justPressedOverdrive) {
      // 训练馆中方便随时测试破界绝技：若未满能量也一键充能上膛
      if (allowSurge) {
        this.player.surgeEnergy = 100;
        if (tryArmOverdrive(this.player, true)) {
          this.soundEngine.playOverdriveArm();
          const pad = getCorePaddleProfile(this.playerPaddleId);
          this.statusBanner = `全息训练：【${pad.skillName}】已上膛，挥拍即可预览破界特效！`;
          this.emitSnapshot();
        }
      }
    }

    const effectiveBallDt = pFlow ? ballDt * FLOW_TIME_SCALE : ballDt;
    const hazardMods = tickHazardsAndAffectActors(
      this.hazards,
      this.player,
      this.aiPlayer,
      effectiveBallDt,
    );

    const prevPhase = this.player.phase;
    const prevY = this.player.pos.y;
    const pChar = getCharacterProfile(this.playerCharId);

    updatePlayer(
      this.player,
      {
        moveX: input.moveX,
        moveZ: input.moveZ,
        sprint: input.sprint,
        leftDown: input.leftDown,
        rightDown: input.rightDown,
        curveDown: input.curveDown,
        justPressedLeft: input.justPressedLeft,
        justPressedRight: input.justPressedRight,
        justPressedCurve: input.justPressedCurve,
        jump: input.justPressedJump,
        dive: input.justPressedDive,
        cancelCharge: input.justPressedCancelCharge,
        aimDir,
      },
      cameraBasis,
      this.ball,
      dt,
      this.chargeConfig,
      {
        bounds: PLAYER_BOUNDS,
        activeWindowScale: playerReach.activeWindowScale,
        charSpeedMult: pChar.speedMult,
        onIce: hazardMods.playerMod.onIce,
        hazardSpeedMult: hazardMods.playerMod.speedMult,
        seaBreezeStaminaBonus:
          this.isDynamicArenaActive() &&
          ((this.arenaTheme === 'sunshine_coast' &&
            Math.abs(this.player.pos.x) > 2.45) ||
            (this.arenaTheme === 'crimson_arena' &&
              Math.abs(this.player.pos.z) > 4.6)),
      },
    );
    if (prevPhase !== 'diving' && this.player.phase === 'diving') {
      this.soundEngine.playDiveWhoosh();
      this.effectsRenderer.spawnGroundWave(this.player.pos, '#00E5FF', 2.8);
      this.cameraController.triggerPunch(2.0, 0.02, 0.2);
    } else if (prevY <= 1e-4 && this.player.pos.y > 1e-4) {
      this.soundEngine.playJump();
    } else if (prevY > 1e-4 && this.player.pos.y <= 1e-4) {
      this.soundEngine.playLand();
    }
    if (
      prevPhase === 'charging' &&
      (this.player.phase === 'idle' || this.player.phase === 'serve_ready')
    ) {
      this.soundEngine.playCancelCharge();
      this.emitSnapshot();
    }
    if (prevPhase !== 'active' && this.player.phase === 'active') {
      this.soundEngine.playSwingWhoosh(this.player.lockedShotButton === 'right');
    }

    if (this.player.phase === 'serve_ready') {
      this.ball.pos = {
        x: this.player.pos.x + 0.3,
        y: 0.88,
        z: this.player.pos.z - 0.16,
      };
      this.prevBallPos = cloneV3(this.ball.pos);
      return;
    }

    if (this.player.lockedIsServe && this.player.phase === 'charging') {
      this.ball.pos = {
        x: this.player.pos.x + 0.3,
        y: 0.88 - Math.sin(this.player.chargeRatio * Math.PI) * 0.08,
        z: this.player.pos.z - 0.16,
      };
      this.prevBallPos = cloneV3(this.ball.pos);
      return;
    }

    const activePhysics = this.getActivePhysicsConfig();
    const env = this.getStepEnvironment();
    this.prevBallPos = cloneV3(this.ball.pos);
    const stepRes = stepBall(this.ball, effectiveBallDt, activePhysics, env);
    this.ball = stepRes.next;

    if (this.ball.active && !this.ball.resting) {
      const lastPt = this.actualTrail[this.actualTrail.length - 1];
      if (
        !lastPt ||
        Math.hypot(
          this.ball.pos.x - lastPt.x,
          this.ball.pos.y - lastPt.y,
          this.ball.pos.z - lastPt.z,
        ) > 0.08
      ) {
        this.actualTrail.push(cloneV3(this.ball.pos));
      }
    }

    for (const ev of stepRes.events) {
      if (ev.type === 'PortalBoost') {
        this.soundEngine.playFlowEnter();
        this.effectsRenderer.spawnHitBurst(ev.pos, '#38BDF8', 1.45);
        this.emitPvpEvent({ kind: 'portal', pos: cloneV3(ev.pos) });
        gainSurge(this.player, 25);
      } else if (ev.type === 'NetContact') {
        this.soundEngine.playNetHit(ev.isTapeClip);
        if (!ev.isTapeClip) {
          this.cameraController.triggerShake(0.045, 0.09);
        }
        if (
          !ev.isTapeClip &&
          this.ball.lastHitBy === 'player' &&
          this.lastFeedback?.landingKind === 'pending'
        ) {
          this.lastFeedback = {
            ...this.lastFeedback,
            landingLabel: '击球下网',
            landingKind: 'fault',
          };
          this.courtRenderer.triggerRefereeCall('fault');
          this.rallyCount = 0;
          this.statusBanner = '击球下网！调整蓄力或等待下一球';
          this.ballMachine.scheduleNextFeed(0.9);
          this.emitSnapshot();
        }
      } else if (ev.type === 'BallBounce') {
        const isKitchenBounce =
          ev.courtZone === 'kitchen_player' || ev.courtZone === 'kitchen_opponent';
        this.soundEngine.playBounce(ev.speed, isKitchenBounce);
        const rippleKind =
          ev.courtZone === 'out'
            ? 'fault'
            : isKitchenBounce
              ? 'kitchen'
              : 'good';
        this.effectsRenderer.spawnBounceRipple(ev.pos, rippleKind);

        if (this.ball.lastHitBy === 'player' && this.ball.bounceCountOnSide === 1) {
          if (this.ball.overdrivePaddle && ev.pos.z < 0 && ev.courtZone !== 'out') {
            const bounceFx = triggerOverdriveOnBounce(
              this.ball.overdrivePaddle,
              'player',
              ev.pos,
              this.aiPlayer,
              this.hazards,
              this.nextHazardId,
            );
            this.nextHazardId = bounceFx.nextId;
          }
          let info = formatLandingLabel(ev.courtZone, this.currentShotIsServe);
          if (this.currentShotIsServe) {
            const serveCheck = MatchRules.isLegalServeBounce(ev.pos, 'ai', -1);
            if (!serveCheck.ok) {
              info = {
                label: serveCheck.reason ?? '发球未落入对角发球区',
                kind: 'fault',
              };
            }
          }
          this.ballRenderer.markLastLanding(ev.pos, info.kind);
          this.pushLandingMark({
            x: ev.pos.x,
            z: ev.pos.z,
            kind: info.kind,
            shotType: this.lastPlayerShotType,
          });
          this.courtRenderer.triggerRefereeCall(
            info.kind === 'fault' ? 'fault' : 'good',
          );

          if (this.lastFeedback) {
            this.lastFeedback = {
              ...this.lastFeedback,
              landingLabel: info.label,
              landingKind: info.kind,
            };
          }

          if (info.kind === 'fault') {
            this.rallyCount = 0;
            this.statusBanner = `${info.label} · 即将发下一球`;
          } else {
            this.shotsInCourt += 1;
            this.rallyCount += 1;
            this.bestRally = Math.max(this.bestRally, this.rallyCount);
            this.statusBanner = `${info.label} · 连击 ${this.rallyCount}`;
          }
          this.ballMachine.scheduleNextFeed(1.0);
          this.emitSnapshot();
        } else if (
          this.ball.lastHitBy === 'machine' &&
          this.ball.bounceCountOnSide >= 2
        ) {
          this.rallyCount = 0;
          this.statusBanner = '来球二次落地 · 准备下一球';
          this.ballMachine.scheduleNextFeed(0.7);
          this.emitSnapshot();
        }
      }
    }

    if (
      (this.player.phase === 'active' || this.player.phase === 'diving') &&
      !this.player.hasHitInCurrentSwing
    ) {
      const profile = getDifficultyProfile(this.difficulty);
      const zoneAnchor = getActiveZoneAnchor(
        this.ball,
        this.currentPrediction,
        profile.showZoneRings,
        this.labOptions.showLandingGuide,
      );
      const contact = evaluateSwingContact(
        this.player,
        this.ball,
        this.prevBallPos,
        playerReach,
        zoneAnchor,
      );
      if (contact.hit) {
        this.player.hasHitInCurrentSwing = true;
        this.player.isScrambleSwing = contact.isScramble;
        this.courtRenderer.setServiceTargetHighlight(null);

        const parryEval = evaluateStabilityGuardOnHit(
          this.player,
          this.ball,
          contact.timing,
          allowSurge,
        );
        if (parryEval.isParry) {
          this.soundEngine.playParryClang();
          this.effectsRenderer.spawnHitBurst(contact.contactPos, '#38BDF8', 1.5);
        } else if (parryEval.guardBroken) {
          this.soundEngine.playGuardBreak();
          this.effectsRenderer.spawnHitBurst(contact.contactPos, '#EF4444', 1.6);
          this.player.stabilityGuard = GUARD_MAX;
          this.player.phase = 'idle';
          this.statusBanner =
            '重球震碎护盾！建议按住 E 开启心流并在绿区完美甜点时机挥拍触发完美弹反';
        }
        const hitGroundSweet = Boolean(this.player.lockedInSweetSpot);

        const launch = computeShotLaunch({
          player: this.player,
          ball: this.ball,
          contactPos: contact.contactPos,
          timing: contact.timing,
          isScramble: contact.isScramble,
          isTrickDive: contact.isTrickDive,
          overdrivePaddleId: this.player.overdriveArmed
            ? this.playerPaddleId
            : null,
          charPowerMult: pChar.powerMult,
          charSpinMult: pChar.spinMult,
          contactZone: contact.contactZone,
          randomJitter: (Math.random() - 0.5) * 2,
          reachProfile: playerReach,
        });

        const firedOverdrive = launch.resolvedShotType === 'overdrive';
        if (firedOverdrive) {
          this.player.overdriveArmed = false;
          this.player.surgeEnergy = 50;
        } else if (allowSurge) {
          let trainGain = 35;
          if (
            this.isDynamicArenaActive() &&
            this.arenaTheme === 'crimson_arena' &&
            (hitGroundSweet || contact.timing === 'PERFECT')
          ) {
            trainGain = Math.round(trainGain * 1.25);
          }
          gainSurge(this.player, trainGain);
        }

        const padProf = getCorePaddleProfile(this.playerPaddleId);
        this.player.activeShotType = launch.resolvedShotType;
        this.lastPlayerShotType = launch.resolvedShotType;
        this.currentShotIsServe = launch.resolvedShotType === 'serve';
        const trainSpeedKmh = Math.round(
          launch.speed * getDifficultyProfile(this.difficulty).ballTimeScale * 3.6,
        );
        this.matchStats.maxBallSpeedKmh = Math.max(
          this.matchStats.maxBallSpeedKmh,
          trainSpeedKmh,
        );
        this.applyImpactFeedback(
          launch.resolvedShotType,
          contact.timing,
          contact.contactZone,
          launch.speed,
          contact.contactPos,
          true,
          padProf.trailHex,
        );

        this.ball = {
          pos: cloneV3(contact.contactPos),
          vel: launch.vel,
          spin: launch.spin,
          active: true,
          resting: false,
          lastHitBy: 'player',
          bounceCountOnSide: 0,
          overdrivePaddle: firedOverdrive ? this.playerPaddleId : null,
          powerStrike: firedOverdrive,
          mirageOffset: null,
        };
        if (firedOverdrive) {
          this.nextHazardId = triggerOverdriveOnLaunch(
            this.playerPaddleId,
            'player',
            this.player,
            this.ball,
            this.hazards,
            this.nextHazardId,
          );
          this.player.phaseElapsed = Math.min(this.player.phaseElapsed, 0.025);
          this.soundEngine.playUltimateCutIn();
          this.effectsRenderer.triggerUltimateAura(
            this.player.pos,
            padProf.trailHex,
            1.1,
          );
          this.cameraController.triggerUltimateCutIn(this.player.pos, true, 0.92);
          this.ultimateSlowMoTimer = 0.82;
          this.cinematicMeta = {
            kind: 'ultimate',
            actorName: pChar.name,
            skillName: padProf.skillName,
            accentHex: padProf.trailHex,
          };
        }
        this.prevBallPos = cloneV3(this.ball.pos);
        this.actualTrail = [cloneV3(this.ball.pos)];
        this.currentPrediction = predictTrajectory(
          this.ball,
          activePhysics,
          3.2,
          3,
          0.55,
          activePhysics.fixedDt,
          env,
        );
        this.ballRenderer.setPrediction(this.currentPrediction);
        this.shotsAttempted += 1;
        this.playerShotSeq += 1;

        this.lastFeedback = {
          shotType: launch.resolvedShotType,
          timing: contact.timing,
          isScramble: contact.isScramble,
          isTrickDive: contact.isTrickDive,
          isParry: parryEval.isParry,
          sweetSpotHit: hitGroundSweet,
          contactZone: contact.contactZone,
          speedMps:
            launch.speed * getDifficultyProfile(this.difficulty).ballTimeScale,
          chargeRatio: this.player.lockedChargeRatio,
          landingLabel:
            contact.contactZone === 'red' ? '红圈失位勉强碰球！' : '飞行中...',
          landingKind: 'pending',
        };
        this.emitSnapshot();
      }
    }

    if (
      prevPhase === 'active' &&
      this.player.phase === 'recovery' &&
      !this.player.hasHitInCurrentSwing
    ) {
      this.lastFeedback = {
        shotType: this.player.activeShotType,
        timing: 'MISS',
        isScramble: false,
        speedMps: 0,
        chargeRatio: this.player.lockedChargeRatio,
        landingLabel: '挥空未接触',
        landingKind: 'fault',
      };
      this.rallyCount = 0;
      this.emitSnapshot();
    }

    if (this.ballMachine.tickAutoFeed(dt, this.ball, this.player)) {
      this.spawnMachineFeed();
      this.emitSnapshot();
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopOnlineHostKeepAlive();
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    window.visualViewport?.removeEventListener('resize', this.handleResize);
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    this.inputManager.dispose();
    this.soundEngine.dispose();
    this.playerRenderer.setCustomCharacterAsset(null);
    this.playerRenderer.setCustomPaddleGroup(null);
    this.aiRenderer.setCustomCharacterAsset(null);
    this.aiRenderer.setCustomPaddleGroup(null);
    this.courtRenderer.resetCustomSceneProps();
    this.resetExtraManifestAssets();
    this.ballRenderer.dispose();
    this.listeners.clear();
    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
      this.envRenderTarget = null;
    }
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
