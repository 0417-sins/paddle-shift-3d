import type { DifficultyLevel } from '../config/difficultyConfig';
import type { OnlineHudInfo } from '../net/pvpTypes';

/** 三维向量（米制，Y 向上，Z=0 为球网，玩家在 Z>0） */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** 击球类型（抽球、下旋放短、越顶高吊、扣杀、发球、香蕉侧旋、破界超频绝技） */
export type ShotType =
  | 'drive'
  | 'dink'
  | 'lob'
  | 'smash'
  | 'serve'
  | 'curve'
  | 'overdrive';

/** 挥拍按键通道 */
export type ShotButton = 'left' | 'right' | 'curve';

/** 对局双方阵营 */
export type Side = 'player' | 'ai';

/** 核心游戏模式（破界大师杯 / 世界巡回赛 / 联机对战 / 专项试炼 / 发球机训练 / 兼容旧1V1） */
export type GameMode =
  | 'tournament'
  | 'world_tour'
  | 'online_pvp'
  | 'trials'
  | 'training'
  | 'match';

/** 巡回淘汰赛类型：破界大师杯（超频技能+机器BOSS） | 世界巡回赛（纯粹标准匹克球+全明星） */
export type CampaignKind = 'masters' | 'world_tour';

/** 体育馆观众席情绪状态 */
export type CrowdMood = 'idle' | 'point_cheer' | 'victory_cheer';

/** 比赛规则变体：超频竞技模式 | 纯粹标准竞技 */
export type RuleVariant = 'surge' | 'classic';

/** 计分制度：每球得分制 | 传统发球方得分制 */
export type ScoringMode = 'rally' | 'sideout';

/** 10 位全明星与大师杯专属机器 BOSS ID（前 6 位玩家可选，后 4 位仅限大师杯对手） */
export type CharacterId =
  | 'momo'
  | 'tangyuan'
  | 'baobao'
  | 'mantou'
  | 'huohuo'
  | 'keke'
  | 'bot_papa'
  | 'bot_bobo'
  | 'bot_dudu'
  | 'bot_kaka';

/** 10 把专属本命核心球拍 ID */
export type CorePaddleId =
  | 'cream_bubble'
  | 'peach_prism'
  | 'shell_wave'
  | 'bamboo_jade'
  | 'flame_pop'
  | 'berry_spark'
  | 'bubble_jet'
  | 'cloud_core'
  | 'star_clock'
  | 'crown_hammer';

/** 4 大动态主题赛场 ID */
export type ArenaThemeId =
  | 'sunshine_coast'
  | 'bamboo_courtyard'
  | 'crimson_arena'
  | 'cyber_rooftop';

/** 角色全身动作与挥拍状态机阶段 */
export type SwingPhase =
  | 'idle'
  | 'serve_ready'
  | 'charging'
  | 'windup'
  | 'active'
  | 'recovery'
  | 'sliding'
  | 'diving'
  | 'dive_recovery'
  | 'stagger'
  | 'overdrive_windup';

/** 挥拍接触时机评价 */
export type TimingQuality = 'PERFECT' | 'GOOD' | 'EARLY' | 'LATE' | 'MISS';

/** 球场落点区域分类 */
export type CourtZone =
  | 'in_opponent'
  | 'kitchen_opponent'
  | 'in_player'
  | 'kitchen_player'
  | 'out';

/** 发球机训练模式（含可重复重炮弹反专项喂球） */
export type FeedMode = 'drive' | 'dink' | 'lob' | 'heavy' | 'mixed';

/** 比赛回合状态 */
export type MatchPhase =
  | 'pre_serve'
  | 'serve_ready'
  | 'in_play'
  | 'point_over'
  | 'match_over';

/** 匹克球两次落地规则阶段 */
export type TwoBounceStage =
  | 'await_serve_bounce'
  | 'await_return_bounce'
  | 'open_volley';

/** 球体实时物理状态（含超频绝技附加轨迹特效标记） */
export interface BallState {
  pos: Vec3;
  vel: Vec3;
  spin: Vec3;
  active: boolean;
  resting: boolean;
  lastHitBy: 'player' | 'ai' | 'machine' | null;
  bounceCountOnSide: number;
  /** 若本拍为破界超频绝技或强攻信标球，附带对应共鸣球拍效果 */
  overdrivePaddle?: CorePaddleId | null;
  /** 是否为携带破防威力的强袭重球（破界绝技或信标跳扣） */
  powerStrike?: boolean;
  /** 蜜桃双星拍双生泡泡影偏移量（仅视觉迷惑，心流态可识破） */
  mirageOffset?: Vec3 | null;
}

/** 物理内核产生的离散事件 */
export type PhysicsEvent =
  | {
      type: 'BallBounce';
      pos: Vec3;
      speed: number;
      courtZone: CourtZone;
    }
  | {
      type: 'NetContact';
      pos: Vec3;
      speed: number;
      isTapeClip: boolean;
    }
  | {
      type: 'PortalBoost';
      pos: Vec3;
      newSpeed: number;
    };

/** 玩家 / AI 共用的角色状态（逻辑层，与 Three.js 解耦） */
export interface PlayerState {
  pos: Vec3;
  vel: Vec3;
  facingDir: Vec3;
  aimDir: Vec3;
  stamina: number;
  isSprinting: boolean;
  phase: SwingPhase;
  phaseElapsed: number;
  chargeButton: ShotButton | null;
  chargeTime: number;
  chargeRatio: number;
  lockedAim: Vec3;
  lockedChargeRatio: number;
  lockedShotButton: ShotButton;
  lockedIsServe: boolean;
  hasHitInCurrentSwing: boolean;
  isScrambleSwing: boolean;
  handSide: 'forehand' | 'backhand';
  activeShotType: ShotType;
  bufferedButton?: ShotButton | null;
  bufferTimer?: number;
  /** 飞扑救球锁定冲刺方向 */
  diveDir?: Vec3;
  /** 聚能槽（0 ~ 100） */
  surgeEnergy?: number;
  /** 是否按住 E 开启心流感知慢放 */
  flowActive?: boolean;
  /** 是否已按 F 激活下一拍破界超频绝技上膛 */
  overdriveArmed?: boolean;
  /** 拍面定力护盾值（0 ~ 3，归零触发破防丢分） */
  stabilityGuard?: number;
  /** 步法稳态系数（0.4 ~ 1.0，站稳蓄力高，急跑失位低，影响地面瞄准箭头甜点绿区宽度） */
  footworkStability?: number;
  /** 松开蓄力挥拍瞬间锁定的步法稳态系数 */
  lockedFootworkStability?: number;
  /** 松开蓄力瞬间是否精准命中地面瞄准箭头的动态甜点绿区 */
  lockedInSweetSpot?: boolean;
  /** 最近得分/失分情绪动画计时 */
  emoteKind?: 'win' | 'lose' | null;
  emoteTimer?: number;
}

/** 赛场地面持续性区域机关（由共鸣球拍破界绝技或动态球场生成） */
export type CourtHazardKind =
  | 'ice_sheet'
  | 'blaze_ring'
  | 'forest_grove'
  | 'tidal_wave'
  | 'taichi_vortex'
  | 'holo_clone';

export interface CourtHazardZone {
  id: number;
  owner: Side;
  kind: CourtHazardKind;
  pos: Vec3;
  radius: number;
  remainingSec: number;
  maxSec: number;
}

/** 地面破绽强攻信标（抓对手软球出现的最佳甜点强攻圈） */
export interface BreakBeacon {
  side: Side;
  pos: Vec3;
  radius: number;
  remainingSec: number;
}

/** 击球瞬间的三色圈接触区域 */
export type ContactZone = 'green' | 'yellow' | 'red' | 'miss';

/** 击球结算结果（用于 HUD 与训练统计） */
export interface ShotFeedback {
  shotType: ShotType;
  timing: TimingQuality;
  isScramble: boolean;
  isTrickDive?: boolean;
  isParry?: boolean;
  /** 本次挥拍蓄力释放是否精准落在地面箭头动态甜点绿区内 */
  sweetSpotHit?: boolean;
  contactZone?: ContactZone;
  speedMps: number;
  chargeRatio: number;
  landingLabel: string | null;
  landingKind: 'good' | 'kitchen' | 'fault' | 'pending';
}

/** 轨迹采样点 */
export interface TrajectoryPoint {
  pos: Vec3;
  time: number;
}

/** 物理实验室调试视觉开关 */
export interface LabOverlayOptions {
  showTrajectories: boolean;
  showLandingGuide: boolean;
  showReachRing: boolean;
}

/** 1V1 比赛实时记分与规则快照 */
export interface MatchSnapshot {
  scoringMode: ScoringMode;
  playerScore: number;
  aiScore: number;
  server: Side;
  serviceSideLabel: string;
  phase: MatchPhase;
  twoBounceStage: TwoBounceStage;
  lastPointReason: string | null;
  lastPointWinner: Side | null;
  matchWinner: Side | null;
  ralliesPlayed: number;
}

/** 破界大师杯（4轮晋级淘汰赛）状态快照 */
export interface TournamentRoundInfo {
  roundIndex: number;
  roundTitle: string;
  opponentCharId: CharacterId;
  opponentPaddleId: CorePaddleId;
  arenaId: ArenaThemeId;
  difficulty: DifficultyLevel;
  completed: boolean;
}

export interface TournamentSnapshot {
  active: boolean;
  /** 巡回赛事类型：破界大师杯 | 世界巡回赛 */
  campaignKind?: CampaignKind;
  currentRound: number;
  championWon: boolean;
  eliminated: boolean;
  rounds: TournamentRoundInfo[];
}

/** 战术试炼塔（5大特色挑战关）状态快照 */
export interface TrialMissionSnapshot {
  missionId: number;
  title: string;
  objectiveText: string;
  progress: number;
  target: number;
  completed: boolean;
  failed: boolean;
  remainingTimeSec?: number;
}

/** 单拍球场落点采样 */
export interface LandingRecord {
  x: number;
  z: number;
  kind: 'good' | 'kitchen' | 'fault';
  shotType: ShotType;
}

/** 本局技术统计快照 */
export interface MatchStatsSnapshot {
  maxBallSpeedKmh: number;
  winnersByShot: Record<ShotType, number>;
  playerUnforcedErrors: number;
  aiErrors: number;
  currentStreak: number;
  landingMarks: LandingRecord[];
}

/** 推送给 React UI 层的只读状态快照 */
export interface HudSnapshot {
  gameMode: GameMode;
  campaignKind?: CampaignKind;
  ruleVariant: RuleVariant;
  difficulty: DifficultyLevel;
  arenaTheme: ArenaThemeId;
  dynamicCourtEnabled: boolean;
  playerCharId: CharacterId;
  playerPaddleId: CorePaddleId;
  aiCharId: CharacterId;
  aiPaddleId: CorePaddleId;
  paused: boolean;
  pauseReason: 'manual' | 'blur' | null;
  muted: boolean;
  feedMode: FeedMode;
  cameraLabel: string;
  phase: SwingPhase;
  chargeButton: ShotButton | null;
  chargeRatio: number;
  footworkStability: number;
  stamina: number;
  isSprinting: boolean;
  smashReady: boolean;
  beaconActive: boolean;
  playerSurge: number;
  playerFlowActive: boolean;
  playerOverdriveArmed: boolean;
  playerGuard: number;
  aiSurge: number;
  aiOverdriveArmed: boolean;
  aiGuard: number;
  windSpeedX: number;
  rallyCount: number;
  bestRally: number;
  shotsAttempted: number;
  shotsInCourt: number;
  ballSpeedMps: number;
  ballHeightM: number;
  ballSpinRad: number;
  fps: number;
  physicsStepMs: number;
  lastFeedback: ShotFeedback | null;
  statusBanner: string;
  /** 电影级演出状态（入场仪式 / 大招特写慢动作 / 得分夺冠庆祝） */
  cinematic?: {
    kind: 'none' | 'intro' | 'ultimate' | 'celebration';
    actorName?: string;
    skillName?: string;
    accentHex?: string;
    headline?: string;
  };
  /** 当前是否处于赛点/决胜分高潮状态 */
  isMatchPoint?: boolean;
  /** 联机对战模式实时房间与延迟信息 */
  online?: OnlineHudInfo | null;
  match: MatchSnapshot;
  stats: MatchStatsSnapshot;
  tournament: TournamentSnapshot;
  trial: TrialMissionSnapshot | null;
}
