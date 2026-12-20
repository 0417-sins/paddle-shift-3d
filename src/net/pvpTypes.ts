import {
  ArenaThemeId,
  BallState,
  BreakBeacon,
  CharacterId,
  ContactZone,
  CourtHazardZone,
  MatchSnapshot,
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

export type PvpRole = 'host' | 'guest';

export type PvpTransportMode = 'ws' | 'local' | 'webrtc';

export type PvpConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error';

export interface PvpLobbyMember {
  name: string;
  charId: CharacterId;
  ready: boolean;
}

export interface PvpRoomState {
  roomCode: string;
  inMatch: boolean;
  isPublic: boolean;
  arenaTheme: ArenaThemeId;
  ruleVariant: RuleVariant;
  scoringMode: ScoringMode;
  dynamicCourtEnabled: boolean;
  host: PvpLobbyMember | null;
  guest: PvpLobbyMember | null;
  rematchHost: boolean;
  rematchGuest: boolean;
}

export interface PvpPublicRoomItem {
  roomCode: string;
  hostName: string;
  hostCharId: CharacterId;
  arenaTheme: ArenaThemeId;
  ruleVariant: RuleVariant;
  createdAt: number;
}

export interface PvpChatMessage {
  from: PvpRole;
  senderName: string;
  text: string;
  ts: number;
}

/** 客队每帧发给房主的世界空间操控包 */
export interface PvpInputPacket {
  seq: number;
  worldMoveX: number;
  worldMoveZ: number;
  sprint: boolean;
  leftDown: boolean;
  rightDown: boolean;
  curveDown: boolean;
  justPressedLeft: boolean;
  justPressedRight: boolean;
  justPressedCurve: boolean;
  justPressedJump: boolean;
  justPressedDive: boolean;
  justPressedCancelCharge: boolean;
  justPressedServeReady: boolean;
  flowDown: boolean;
  justPressedOverdrive: boolean;
  aimDir: Vec3;
}

/** 房主广播给客队的权威对局同步包（约 30~50Hz） */
export interface PvpStatePacket {
  seq: number;
  serverTimeMs: number;
  ball: BallState;
  hostPlayer: PlayerState;
  guestPlayer: PlayerState;
  match: MatchSnapshot;
  stats: MatchStatsSnapshot;
  hazards: CourtHazardZone[];
  beacon: BreakBeacon | null;
  windSpeedX: number;
  portalPhase: number;
  rallyCount: number;
  bestRally: number;
  statusBanner: string;
  lastFeedback: ShotFeedback | null;
  cinematic: {
    kind: 'intro' | 'ultimate' | 'celebration';
    headline?: string;
    actorName?: string;
    skillName?: string;
    accentHex?: string;
  } | null;
  ballResetSeq: number;
}

/** 房主广播给客队的离散视听事件（击球特效/弹地/大招特写/得分欢呼等） */
export type PvpVfxEvent =
  | {
      kind: 'hit';
      hitter: Side;
      shotType: ShotType;
      timing: TimingQuality;
      contactZone?: ContactZone;
      speed: number;
      contactPos: Vec3;
      customTrailHex?: string;
    }
  | {
      kind: 'bounce';
      pos: Vec3;
      speed: number;
      isKitchen: boolean;
      rippleKind: 'good' | 'kitchen' | 'fault';
    }
  | {
      kind: 'net';
      isTapeClip: boolean;
    }
  | {
      kind: 'portal';
      pos: Vec3;
    }
  | {
      kind: 'jump';
      side: Side;
      pos: Vec3;
      accentHex: string;
    }
  | {
      kind: 'dive';
      side: Side;
      pos: Vec3;
      accentHex: string;
    }
  | {
      kind: 'parry';
      pos: Vec3;
      guardBroken: boolean;
    }
  | {
      kind: 'ultimate';
      side: Side;
      actorPos: Vec3;
      actorName: string;
      skillName: string;
      accentHex: string;
    }
  | {
      kind: 'point_result';
      winner: Side;
      winnerPos: Vec3;
      isMatchOver: boolean;
    };

export interface OnlineHudInfo {
  role: PvpRole;
  roomCode: string;
  localName: string;
  opponentName: string;
  pingMs: number;
  connected: boolean;
  peerDisconnected: boolean;
  rematchLocalReady: boolean;
  rematchPeerReady: boolean;
}
