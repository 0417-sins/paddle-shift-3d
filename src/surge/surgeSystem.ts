import { COURT_HALF_LENGTH, COURT_HALF_WIDTH, NVZ_DEPTH } from '../config/courtConfig';
import { SWING_TIMING } from '../config/shotConfig';
import {
  BallState,
  BreakBeacon,
  CorePaddleId,
  CourtHazardZone,
  PlayerState,
  Side,
  TimingQuality,
  Vec3,
} from '../types/gameTypes';

export const SURGE_MAX = 100;
export const GUARD_MAX = 3;
export const FLOW_TIME_SCALE = 0.38;
export const FLOW_DRAIN_PER_SEC = 28;

export function clampSurge(val: number): number {
  return Math.max(0, Math.min(SURGE_MAX, val));
}

export function gainSurge(player: PlayerState, delta: number): void {
  player.surgeEnergy = clampSurge((player.surgeEnergy ?? 0) + delta);
}

/**
 * 更新心流感知（Flow Shift）状态：按住 E 且聚能 >= 8 时进入心流慢放，松开或耗尽自动退出
 */
export function updateFlowShift(
  player: PlayerState,
  wantsFlow: boolean,
  dt: number,
  allowSurgeRules: boolean,
): boolean {
  if (!allowSurgeRules) {
    player.flowActive = false;
    return false;
  }
  const current = player.surgeEnergy ?? 0;
  const minThreshold = player.flowActive ? 1.0 : 10.0;
  if (wantsFlow && current >= minThreshold) {
    player.flowActive = true;
    player.surgeEnergy = clampSurge(current - FLOW_DRAIN_PER_SEC * dt);
    if (player.surgeEnergy <= 0.5) {
      player.flowActive = false;
    }
  } else {
    player.flowActive = false;
  }
  return Boolean(player.flowActive);
}

/**
 * 尝试激活下一拍「破界超频绝技（Overdrive）」上膛状态（按 F 触发，需满 100 聚能）
 */
export function tryArmOverdrive(
  player: PlayerState,
  allowSurgeRules: boolean,
): boolean {
  if (!allowSurgeRules) return false;
  if (player.overdriveArmed) return false;
  if ((player.surgeEnergy ?? 0) >= SURGE_MAX) {
    player.overdriveArmed = true;
    player.flowActive = false;
    return true;
  }
  return false;
}

export interface ParryEvaluation {
  isParry: boolean;
  guardDamage: number;
  guardBroken: boolean;
}

/**
 * 定力护盾与卸力弹反（Perfect Parry）判定：
 * 当接击对方轰来的超频重球（powerStrike = true）时：
 * - PERFECT 时机（或开启心流感知下 GOOD 时机）触发【卸力弹反】，0 伤并反充 +18 聚能；
 * - EARLY / LATE 仓促硬接则扣除 1 格定力（爆米花烈焰拍炽焰重炮球扣 2 格）并震退；定力归零直接破防失衡丢分！
 */
export function evaluateStabilityGuardOnHit(
  defender: PlayerState,
  incomingBall: BallState,
  timing: TimingQuality,
  allowSurgeRules: boolean,
): ParryEvaluation {
  if (!allowSurgeRules || !incomingBall.powerStrike) {
    return { isParry: false, guardDamage: 0, guardBroken: false };
  }

  const perfectWindow =
    timing === 'PERFECT' || (Boolean(defender.flowActive) && timing === 'GOOD');
  if (perfectWindow) {
    gainSurge(defender, 18);
    return { isParry: true, guardDamage: 0, guardBroken: false };
  }

  const dmg = incomingBall.overdrivePaddle === 'flame_pop' ? 2 : 1;
  const prevGuard = defender.stabilityGuard ?? GUARD_MAX;
  const nextGuard = Math.max(0, prevGuard - dmg);
  defender.stabilityGuard = nextGuard;

  if (nextGuard <= 0) {
    defender.phase = 'stagger';
    defender.phaseElapsed = 0;
    return { isParry: false, guardDamage: dmg, guardBroken: true };
  }

  // 未破防但震退后仰
  const pushZ = defender.facingDir.z < 0 ? 2.4 : -2.4;
  defender.vel.z += pushZ;
  return { isParry: false, guardDamage: dmg, guardBroken: false };
}

/**
 * 挥出破界绝技瞬间触发的己方增益机关（蜜桃双星拍双生泡泡影、云朵磁浮拍全息萌盾分身）
 */
export function triggerOverdriveOnLaunch(
  paddleId: CorePaddleId,
  hitter: Side,
  actor: PlayerState,
  launchedBall: BallState,
  hazards: CourtHazardZone[],
  nextHazardId: number,
): number {
  let idCounter = nextHazardId;
  const sideSignZ = hitter === 'player' ? 1 : -1;

  if (paddleId === 'peach_prism') {
    const offsetSign = actor.pos.x >= 0 ? -1 : 1;
    launchedBall.mirageOffset = { x: offsetSign * 1.45, y: 0.08, z: 0 };
  } else if (paddleId === 'cloud_core') {
    const cloneX = actor.pos.x >= 0 ? -1.55 : 1.55;
    hazards.push({
      id: idCounter++,
      owner: hitter,
      kind: 'holo_clone',
      pos: { x: cloneX, y: 0, z: sideSignZ * 3.85 },
      radius: 1.45,
      remainingSec: 6.2,
      maxSec: 6.2,
    });
  }

  return idCounter;
}

/**
 * 破界绝技在对方场地首次触地时触发的区域机关或冲击波
 */
export function triggerOverdriveOnBounce(
  paddleId: CorePaddleId | null | undefined,
  hitter: Side,
  bouncePos: Vec3,
  opponent: PlayerState,
  hazards: CourtHazardZone[],
  nextHazardId: number,
): { nextId: number; stunnedOpponent: boolean } {
  let idCounter = nextHazardId;
  let stunnedOpponent = false;
  if (!paddleId) return { nextId: idCounter, stunnedOpponent };

  const clampedX = Math.max(-COURT_HALF_WIDTH + 0.3, Math.min(COURT_HALF_WIDTH - 0.3, bouncePos.x));
  const clampedZ = Math.max(-COURT_HALF_LENGTH + 0.3, Math.min(COURT_HALF_LENGTH - 0.3, bouncePos.z));
  const center = { x: clampedX, y: 0.012, z: clampedZ };

  if (paddleId === 'cream_bubble') {
    hazards.push({
      id: idCounter++,
      owner: hitter,
      kind: 'ice_sheet',
      pos: center,
      radius: 1.7,
      remainingSec: 5.0,
      maxSec: 5.0,
    });
  } else if (paddleId === 'flame_pop') {
    hazards.push({
      id: idCounter++,
      owner: hitter,
      kind: 'blaze_ring',
      pos: center,
      radius: 1.55,
      remainingSec: 4.5,
      maxSec: 4.5,
    });
  } else if (paddleId === 'shell_wave' || paddleId === 'bubble_jet') {
    hazards.push({
      id: idCounter++,
      owner: hitter,
      kind: 'tidal_wave',
      pos: center,
      radius: 1.9,
      remainingSec: 1.2,
      maxSec: 1.2,
    });
    const dx = opponent.pos.x - center.x;
    const dz = opponent.pos.z - center.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 2.1) {
      const pushDirX = dist > 0.05 ? dx / dist : opponent.pos.x >= 0 ? 1 : -1;
      opponent.vel.x += pushDirX * 6.8;
    }
  } else if (paddleId === 'bamboo_jade') {
    hazards.push({
      id: idCounter++,
      owner: hitter,
      kind: 'taichi_vortex',
      pos: center,
      radius: 1.95,
      remainingSec: 4.8,
      maxSec: 4.8,
    });
  } else if (paddleId === 'crown_hammer') {
    hazards.push({
      id: idCounter++,
      owner: hitter,
      kind: 'tidal_wave',
      pos: center,
      radius: 2.15,
      remainingSec: 0.9,
      maxSec: 0.9,
    });
    const dist = Math.hypot(opponent.pos.x - center.x, opponent.pos.z - center.z);
    // 地面未起跳的对手被咚咚震地波短暂震晕失衡；按 Space 起跳可完美躲避
    if (dist <= 2.15 && opponent.pos.y <= 0.08) {
      opponent.phase = 'stagger';
      opponent.phaseElapsed = SWING_TIMING.staggerDuration * 0.25;
      stunnedOpponent = true;
    }
  }

  return { nextId: idCounter, stunnedOpponent };
}

export interface HazardActorModifier {
  onIce: boolean;
  speedMult: number;
}

/**
 * 每步更新场地机关倒计时，并对角色施加冰面打滑、火圈灼烧、森灵提速与太极牵引
 */
export function tickHazardsAndAffectActors(
  hazards: CourtHazardZone[],
  player: PlayerState,
  ai: PlayerState,
  dt: number,
): { playerMod: HazardActorModifier; aiMod: HazardActorModifier } {
  for (let i = hazards.length - 1; i >= 0; i--) {
    hazards[i].remainingSec -= dt;
    if (hazards[i].remainingSec <= 0) {
      hazards.splice(i, 1);
    }
  }

  const evalFor = (actor: PlayerState, side: Side): HazardActorModifier => {
    let onIce = false;
    let speedMult = 1.0;

    for (const hz of hazards) {
      const dx = actor.pos.x - hz.pos.x;
      const dz = actor.pos.z - hz.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > hz.radius) continue;

      if (hz.kind === 'ice_sheet' && hz.owner !== side) {
        onIce = true;
        speedMult *= 1.08;
      } else if (hz.kind === 'blaze_ring' && hz.owner !== side) {
        speedMult *= 0.66;
        actor.stamina = Math.max(0, actor.stamina - 28 * dt);
      } else if (hz.kind === 'forest_grove' && hz.owner === side) {
        speedMult *= 1.24;
        actor.stamina = Math.min(100, actor.stamina + 24 * dt);
      } else if (
        hz.kind === 'taichi_vortex' &&
        hz.owner !== side &&
        actor.phase !== 'diving'
      ) {
        if (dist > 0.12) {
          actor.vel.x -= (dx / dist) * 14 * dt;
          actor.vel.z -= (dz / dist) * 14 * dt;
        }
        actor.stamina = Math.max(0, actor.stamina - 18 * dt);
      }
    }
    return { onIce, speedMult };
  };

  return {
    playerMod: evalFor(player, 'player'),
    aiMod: evalFor(ai, 'ai'),
  };
}

/**
 * 检测全息萌盾分身（云朵磁浮拍）是否自动帮忙救回经过其半径内的来球
 */
export function checkHoloCloneIntercept(
  hazards: CourtHazardZone[],
  ball: BallState,
  shotNumberInRally: number,
): CourtHazardZone | null {
  if (!ball.active || ball.resting) return null;
  // 遵守两跳规则：前两拍未落地前分身绝不违规抢截击
  if (shotNumberInRally <= 2 && ball.bounceCountOnSide === 0) return null;

  for (const hz of hazards) {
    if (hz.kind !== 'holo_clone') continue;
    if (ball.lastHitBy === hz.owner) continue;
    const onCloneSide = hz.owner === 'player' ? ball.pos.z > 0.3 : ball.pos.z < -0.3;
    if (!onCloneSide) continue;
    const dist = Math.hypot(ball.pos.x - hz.pos.x, ball.pos.z - hz.pos.z);
    if (dist <= hz.radius && ball.pos.y <= 2.2) {
      return hz;
    }
  }
  return null;
}

/**
 * 当对手打出偏软/救球高球时，在接球方场地生成「破绽强攻信标（Break Beacon）」
 */
export function maybeCreateBreakBeacon(
  receiver: Side,
  predictedLanding: Vec3 | null,
  wasWeakReturn: boolean,
  allowSurgeRules: boolean,
): BreakBeacon | null {
  if (!allowSurgeRules || !wasWeakReturn || !predictedLanding) return null;
  const validSide =
    receiver === 'player'
      ? predictedLanding.z > NVZ_DEPTH + 0.35 && predictedLanding.z < COURT_HALF_LENGTH - 0.3
      : predictedLanding.z < -(NVZ_DEPTH + 0.35) && predictedLanding.z > -(COURT_HALF_LENGTH - 0.3);
  if (!validSide || Math.abs(predictedLanding.x) > COURT_HALF_WIDTH - 0.2) {
    return null;
  }
  return {
    side: receiver,
    pos: {
      x: predictedLanding.x,
      y: 0.015,
      z: predictedLanding.z + (receiver === 'player' ? 0.35 : -0.35),
    },
    radius: 1.15,
    remainingSec: 2.6,
  };
}
