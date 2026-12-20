import {
  AI_SPAWN_POS,
  CourtBounds,
  PLAYER_BOUNDS,
  PLAYER_SPAWN_POS,
} from '../config/courtConfig';
import {
  ChargeConfig,
  DEFAULT_CHARGE_CONFIG,
  PLAYER_MOVE_CONFIG,
  SWING_TIMING,
  isChargeInSweetSpot,
} from '../config/shotConfig';
import { cloneV3 } from '../physics/vec3';
import { BallState, PlayerState, ShotButton, Vec3 } from '../types/gameTypes';

export interface PlayerStepInput {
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
}

export interface CameraBasisXZ {
  forwardXZ: Vec3;
  rightXZ: Vec3;
}

export interface UpdatePlayerOptions {
  bounds?: CourtBounds;
  activeWindowScale?: number;
  maxWalkSpeed?: number;
  charSpeedMult?: number;
  onIce?: boolean;
  hazardSpeedMult?: number;
  seaBreezeStaminaBonus?: boolean;
}

export const DEFAULT_CAMERA_BASIS: CameraBasisXZ = {
  forwardXZ: { x: 0, y: 0, z: -1 },
  rightXZ: { x: 1, y: 0, z: 0 },
};

export function createInitialPlayerState(): PlayerState {
  return {
    pos: cloneV3(PLAYER_SPAWN_POS),
    vel: { x: 0, y: 0, z: 0 },
    facingDir: { x: 0, y: 0, z: -1 },
    aimDir: { x: 0, y: 0, z: -1 },
    stamina: PLAYER_MOVE_CONFIG.staminaMax,
    isSprinting: false,
    phase: 'idle',
    phaseElapsed: 0,
    chargeButton: null,
    chargeTime: 0,
    chargeRatio: 0,
    lockedAim: { x: 0, y: 0, z: -1 },
    lockedChargeRatio: 0,
    lockedShotButton: 'left',
    lockedIsServe: false,
    hasHitInCurrentSwing: false,
    isScrambleSwing: false,
    handSide: 'forehand',
    activeShotType: 'drive',
    bufferedButton: null,
    bufferTimer: 0,
    diveDir: { x: 0, y: 0, z: 0 },
    surgeEnergy: 0,
    flowActive: false,
    overdriveArmed: false,
    stabilityGuard: 3,
    footworkStability: 1,
    lockedFootworkStability: 1,
    lockedInSweetSpot: false,
    emoteKind: null,
    emoteTimer: 0,
  };
}

export function createInitialAiState(): PlayerState {
  return {
    ...createInitialPlayerState(),
    pos: cloneV3(AI_SPAWN_POS),
    facingDir: { x: 0, y: 0, z: 1 },
    aimDir: { x: 0, y: 0, z: 1 },
    lockedAim: { x: 0, y: 0, z: 1 },
  };
}

/**
 * 依据来球相对角色身体左右侧的位置判定正反手：
 * - 玩家面朝球网(-Z)：身体右侧为 +X（正手），身体左侧为 -X（反手）；
 * - 对手面朝球网(+Z)：身体右侧为 -X（正手），身体左侧为 +X（反手）。
 */
export function resolveHandSideForBall(
  player: Pick<PlayerState, 'pos' | 'facingDir' | 'handSide'>,
  ballPos: Vec3,
  hysteresis = 0,
): 'forehand' | 'backhand' {
  const rightOffset =
    player.facingDir.z < 0
      ? ballPos.x - player.pos.x
      : player.pos.x - ballPos.x;
  if (hysteresis > 0 && Math.abs(rightOffset) <= hysteresis) {
    return player.handSide;
  }
  return rightOffset >= 0 ? 'forehand' : 'backhand';
}

/**
 * 角色单步更新（玩家与 AI 共用：八向跑位、冰面/急停滑步、鱼跃飞扑、蓄力与挥拍状态机）
 */
export function updatePlayer(
  player: PlayerState,
  input: PlayerStepInput,
  basis: CameraBasisXZ,
  ball: BallState,
  dt: number,
  chargeCfg: ChargeConfig = DEFAULT_CHARGE_CONFIG,
  options: UpdatePlayerOptions = {},
): void {
  const bounds = options.bounds ?? PLAYER_BOUNDS;
  const airWindowScale = player.pos.y >= 0.12 ? 1.35 : 1;
  const activeDuration =
    SWING_TIMING.activeDuration * (options.activeWindowScale ?? 1) * airWindowScale;
  const charSpeedMult = options.charSpeedMult ?? 1.0;
  const hazardSpeedMult = options.hazardSpeedMult ?? 1.0;
  const baseWalkSpeed =
    (options.maxWalkSpeed ?? PLAYER_MOVE_CONFIG.walkSpeed) * charSpeedMult;

  if ((player.emoteTimer ?? 0) > 0) {
    player.emoteTimer = Math.max(0, (player.emoteTimer ?? 0) - dt);
    if (player.emoteTimer === 0) player.emoteKind = null;
  }

  player.aimDir = cloneV3(input.aimDir);

  if (
    ball.active &&
    (player.phase === 'idle' ||
      player.phase === 'sliding' ||
      player.phase === 'serve_ready' ||
      player.phase === 'charging')
  ) {
    if (player.phase === 'serve_ready' || player.lockedIsServe) {
      player.handSide = 'forehand';
    } else {
      player.handSide = resolveHandSideForBall(
        player,
        ball.pos,
        player.phase === 'charging' ? 0.015 : 0,
      );
    }
  }

  let wishX =
    basis.rightXZ.x * input.moveX + basis.forwardXZ.x * input.moveZ;
  let wishZ =
    basis.rightXZ.z * input.moveX + basis.forwardXZ.z * input.moveZ;
  const wishLen = Math.hypot(wishX, wishZ);
  const hasMoveInput = wishLen > 1e-5;
  if (hasMoveInput) {
    wishX /= wishLen;
    wishZ /= wishLen;
  }

  const isGrounded = player.pos.y <= 1e-4 && player.vel.y <= 0;

  // 鱼跃飞扑救球触发（移动中按 Shift+Space 或双击 Shift）
  if (
    input.dive &&
    isGrounded &&
    hasMoveInput &&
    player.stamina >= 10 &&
    player.phase !== 'serve_ready' &&
    player.phase !== 'diving' &&
    player.phase !== 'dive_recovery' &&
    player.phase !== 'stagger' &&
    !player.lockedIsServe
  ) {
    player.phase = 'diving';
    player.phaseElapsed = 0;
    player.chargeButton = null;
    player.chargeRatio = 0;
    player.hasHitInCurrentSwing = false;
    player.diveDir = { x: wishX, y: 0, z: wishZ };
    player.vel.x = wishX * PLAYER_MOVE_CONFIG.diveSpeed * charSpeedMult;
    player.vel.z = wishZ * PLAYER_MOVE_CONFIG.diveSpeed * charSpeedMult;
    player.vel.y = 1.85;
    player.stamina = Math.max(0, player.stamina - PLAYER_MOVE_CONFIG.diveStaminaCost);
  }

  const inLockedBodyPhase =
    player.phase === 'diving' ||
    player.phase === 'dive_recovery' ||
    player.phase === 'stagger';

  const canSprint =
    !inLockedBodyPhase &&
    isGrounded &&
    input.sprint &&
    hasMoveInput &&
    player.stamina > 1 &&
    player.phase !== 'windup' &&
    player.phase !== 'active' &&
    player.phase !== 'recovery';

  player.isSprinting = canSprint;
  const regenRate =
    PLAYER_MOVE_CONFIG.staminaRegenPerSec *
    (options.seaBreezeStaminaBonus ? 1.4 : 1.0);
  if (canSprint) {
    player.stamina = Math.max(
      0,
      player.stamina - PLAYER_MOVE_CONFIG.staminaDrainPerSec * dt,
    );
  } else if (!inLockedBodyPhase) {
    player.stamina = Math.min(
      PLAYER_MOVE_CONFIG.staminaMax,
      player.stamina + regenRate * dt,
    );
  }

  // 水平速度积分
  if (player.phase === 'diving') {
    const drag = Math.max(0, 1 - 1.4 * dt);
    player.vel.x *= drag;
    player.vel.z *= drag;
  } else if (player.phase === 'dive_recovery' || player.phase === 'stagger') {
    const drag = Math.max(0, 1 - 6.5 * dt);
    player.vel.x *= drag;
    player.vel.z *= drag;
  } else {
    let maxSpeed =
      (canSprint ? PLAYER_MOVE_CONFIG.sprintSpeed * charSpeedMult : baseWalkSpeed) *
      hazardSpeedMult;

    if (player.phase === 'charging') {
      maxSpeed *= PLAYER_MOVE_CONFIG.chargeSpeedMultiplier;
    } else if (
      player.phase === 'windup' ||
      player.phase === 'active' ||
      player.phase === 'recovery' ||
      player.phase === 'overdrive_windup'
    ) {
      maxSpeed *= PLAYER_MOVE_CONFIG.swingSpeedMultiplier;
    }

    const curHorizSpd = Math.hypot(player.vel.x, player.vel.z);
    // 高速急转弯检测：自动进入短暂急停侧滑步姿态
    if (
      player.phase === 'idle' &&
      isGrounded &&
      hasMoveInput &&
      curHorizSpd > 5.1 &&
      player.vel.x * wishX + player.vel.z * wishZ < -1.2
    ) {
      player.phase = 'sliding';
      player.phaseElapsed = 0;
    }

    const iceFrictionMult = options.onIce ? 0.2 : 1.0;
    const slideFrictionMult = player.phase === 'sliding' ? 0.52 : 1.0;
    const targetVx = hasMoveInput ? wishX * maxSpeed : 0;
    const targetVz = hasMoveInput ? wishZ * maxSpeed : 0;
    const accelRate =
      (hasMoveInput
        ? PLAYER_MOVE_CONFIG.acceleration
        : PLAYER_MOVE_CONFIG.deceleration) *
      iceFrictionMult *
      slideFrictionMult;

    const dvx = targetVx - player.vel.x;
    const dvz = targetVz - player.vel.z;
    const dvLen = Math.hypot(dvx, dvz);
    const maxStep = accelRate * dt;
    if (dvLen <= maxStep) {
      player.vel.x = targetVx;
      player.vel.z = targetVz;
    } else if (dvLen > 1e-6) {
      player.vel.x += (dvx / dvLen) * maxStep;
      player.vel.z += (dvz / dvLen) * maxStep;
    }
  }

  player.pos.x += player.vel.x * dt;
  player.pos.z += player.vel.z * dt;

  // 步法稳态评估（供地面瞄准箭头甜点绿区与挥拍精度使用）
  const liveHorizSpeed = Math.hypot(player.vel.x, player.vel.z);
  const rawStability =
    1.0 -
    Math.min(0.46, liveHorizSpeed * 0.055) +
    (player.phase === 'charging' ? 0.12 : 0) -
    (options.onIce ? 0.16 : 0);
  player.footworkStability = Math.max(0.4, Math.min(1.0, rawStability));

  // 空格跳跃起跳
  if (
    input.jump &&
    isGrounded &&
    !inLockedBodyPhase &&
    player.phase !== 'serve_ready' &&
    !player.lockedIsServe
  ) {
    player.vel.y = PLAYER_MOVE_CONFIG.jumpVelocity;
    player.stamina = Math.max(
      0,
      player.stamina - PLAYER_MOVE_CONFIG.jumpStaminaCost,
    );
  }

  if (player.pos.y > 0 || player.vel.y > 0) {
    player.vel.y -= PLAYER_MOVE_CONFIG.jumpGravity * dt;
    player.pos.y += player.vel.y * dt;
    if (player.pos.y <= 0) {
      player.pos.y = 0;
      player.vel.y = 0;
    }
  }

  player.pos.x = Math.min(bounds.maxX, Math.max(bounds.minX, player.pos.x));
  player.pos.z = Math.min(bounds.maxZ, Math.max(bounds.minZ, player.pos.z));

  // 输入缓冲计时
  if (input.cancelCharge) {
    player.bufferedButton = null;
    player.bufferTimer = 0;
  } else if ((player.bufferTimer ?? 0) > 0) {
    player.bufferTimer = Math.max(0, (player.bufferTimer ?? 0) - dt);
    if (player.bufferTimer === 0) {
      player.bufferedButton = null;
    }
  }
  if (
    !input.cancelCharge &&
    chargeCfg.inputBufferSeconds > 0 &&
    (player.phase === 'active' || player.phase === 'recovery')
  ) {
    if (input.justPressedCurve) {
      player.bufferedButton = 'curve';
      player.bufferTimer = chargeCfg.inputBufferSeconds;
    } else if (input.justPressedLeft) {
      player.bufferedButton = 'left';
      player.bufferTimer = chargeCfg.inputBufferSeconds;
    } else if (input.justPressedRight) {
      player.bufferedButton = 'right';
      player.bufferTimer = chargeCfg.inputBufferSeconds;
    }
  }

  const startCharging = (btn: ShotButton, wasServe: boolean): void => {
    player.phase = 'charging';
    player.phaseElapsed = 0;
    player.chargeButton = btn;
    player.chargeTime = 0;
    player.chargeRatio = 0;
    player.lockedIsServe = wasServe;
    if (wasServe) {
      player.handSide = 'forehand';
    } else if (ball.active) {
      player.handSide = resolveHandSideForBall(player, ball.pos, 0);
    }
    player.activeShotType = wasServe
      ? 'serve'
      : player.overdriveArmed
        ? 'overdrive'
        : btn === 'right'
          ? 'dink'
          : btn === 'curve'
            ? 'curve'
            : 'drive';
    player.bufferedButton = null;
    player.bufferTimer = 0;
  };

  switch (player.phase) {
    case 'sliding': {
      player.phaseElapsed += dt;
      if (player.phaseElapsed >= 0.18) {
        player.phase = 'idle';
        player.phaseElapsed = 0;
      }
      // 滑步途中允许无缝接蓄力
      if (!input.cancelCharge) {
        if (input.justPressedCurve || input.curveDown) {
          startCharging('curve', false);
        } else if (input.justPressedLeft || (input.leftDown && !input.rightDown)) {
          startCharging('left', false);
        } else if (input.justPressedRight || input.rightDown) {
          startCharging('right', false);
        }
      }
      break;
    }

    case 'idle':
    case 'serve_ready': {
      if (input.cancelCharge) break;
      const wasServeReady = player.phase === 'serve_ready';
      const buf = (player.bufferTimer ?? 0) > 0 ? player.bufferedButton : null;

      if (!wasServeReady && (input.justPressedCurve || buf === 'curve' || input.curveDown)) {
        startCharging('curve', false);
      } else if (
        input.justPressedLeft ||
        buf === 'left' ||
        (input.leftDown && !input.rightDown)
      ) {
        startCharging('left', wasServeReady);
      } else if (
        !wasServeReady &&
        (input.justPressedRight || buf === 'right' || input.rightDown)
      ) {
        startCharging('right', false);
      }
      break;
    }

    case 'charging': {
      if (input.cancelCharge) {
        player.phase = player.lockedIsServe ? 'serve_ready' : 'idle';
        player.phaseElapsed = 0;
        player.chargeButton = null;
        player.chargeTime = 0;
        player.chargeRatio = 0;
        player.lockedChargeRatio = 0;
        player.lockedInSweetSpot = false;
        break;
      }
      // 若先按了单键紧接着补按另一键凑成双键同按，平滑升格为 curve 蓄力
      if (!player.lockedIsServe && input.curveDown && player.chargeButton !== 'curve') {
        player.chargeButton = 'curve';
        player.activeShotType = player.overdriveArmed ? 'overdrive' : 'curve';
      }

      player.phaseElapsed += dt;
      player.chargeTime = Math.min(
        chargeCfg.maxChargeTime,
        player.chargeTime + dt,
      );
      player.chargeRatio =
        chargeCfg.maxChargeTime > 0
          ? player.chargeTime / chargeCfg.maxChargeTime
          : 1;

      const stillHeld =
        player.chargeButton === 'curve'
          ? Boolean(input.curveDown)
          : player.chargeButton === 'left'
            ? input.leftDown
            : input.rightDown;
      if (!stillHeld) {
        if (player.lockedIsServe) {
          player.handSide = 'forehand';
        } else if (ball.active) {
          player.handSide = resolveHandSideForBall(player, ball.pos, 0);
        }
        player.lockedAim = cloneV3(player.aimDir);
        player.lockedChargeRatio = player.chargeRatio;
        player.lockedFootworkStability = player.footworkStability ?? 1;
        player.lockedInSweetSpot = isChargeInSweetSpot(
          player.chargeRatio,
          player.lockedFootworkStability,
        );
        player.lockedShotButton = player.chargeButton ?? 'left';
        player.hasHitInCurrentSwing = false;
        player.isScrambleSwing = false;
        player.phase =
          player.overdriveArmed && !player.lockedIsServe
            ? 'overdrive_windup'
            : 'windup';
        player.phaseElapsed = 0;
        player.chargeButton = null;
      }
      break;
    }

    case 'overdrive_windup': {
      player.phaseElapsed += dt;
      if (player.phaseElapsed >= SWING_TIMING.overdriveWindupDuration) {
        player.phase = 'active';
        player.phaseElapsed = 0;
      }
      break;
    }

    case 'windup': {
      player.phaseElapsed += dt;
      if (player.phaseElapsed >= SWING_TIMING.windupDuration) {
        player.phase = 'active';
        player.phaseElapsed = 0;
      }
      break;
    }

    case 'active': {
      player.phaseElapsed += dt;
      if (player.phaseElapsed >= activeDuration) {
        player.phase = 'recovery';
        player.phaseElapsed = 0;
      }
      break;
    }

    case 'recovery': {
      player.phaseElapsed += dt;
      const recDur = player.isScrambleSwing
        ? SWING_TIMING.scrambleRecoveryDuration
        : SWING_TIMING.recoveryDuration;
      if (player.phaseElapsed >= recDur) {
        player.phase = 'idle';
        player.phaseElapsed = 0;
        player.chargeTime = 0;
        player.chargeRatio = 0;
        player.lockedIsServe = false;
        player.lockedInSweetSpot = false;
        player.isScrambleSwing = false;
      }
      break;
    }

    case 'diving': {
      player.phaseElapsed += dt;
      if (player.phaseElapsed >= SWING_TIMING.diveDuration) {
        player.phase = 'dive_recovery';
        player.phaseElapsed = 0;
      }
      break;
    }

    case 'dive_recovery': {
      player.phaseElapsed += dt;
      if (player.phaseElapsed >= SWING_TIMING.diveRecoveryDuration) {
        player.phase = 'idle';
        player.phaseElapsed = 0;
      }
      break;
    }

    case 'stagger': {
      player.phaseElapsed += dt;
      if (player.phaseElapsed >= SWING_TIMING.staggerDuration) {
        player.phase = 'idle';
        player.phaseElapsed = 0;
      }
      break;
    }
  }
}
