import {
  COURT_HALF_LENGTH,
  COURT_HALF_WIDTH,
  LINE_WIDTH,
  NET_HALF_WIDTH,
  NVZ_DEPTH,
  getNetHeightAtX,
} from '../config/courtConfig';
import { PhysicsConfig } from '../config/physicsConfig';
import {
  BallState,
  CourtZone,
  PhysicsEvent,
  TrajectoryPoint,
  Vec3,
} from '../types/gameTypes';
import { cloneV3, crossV3, lenV3 } from './vec3';

export interface StepEnvironment {
  /** 竹林流风阵横向风力加速度 (m/s²) */
  windAccelX?: number;
  /** 赛博天台球网上方移动超频加速光环 */
  portalRing?: { x: number; y: number; radius: number } | null;
}

export interface StepBallResult {
  next: BallState;
  events: PhysicsEvent[];
}

export interface TrajectoryPrediction {
  points: TrajectoryPoint[];
  firstBounce: {
    pos: Vec3;
    time: number;
    zone: CourtZone;
  } | null;
  /** 球在首次落地弹起后进入最佳自然击球高度窗口的推荐接球点（若未落地则 null） */
  idealReturnPos: Vec3 | null;
  hitNet: boolean;
}

/** 创建空球体状态 */
export function createIdleBallState(): BallState {
  return {
    pos: { x: 0, y: 0.037, z: -5.8 },
    vel: { x: 0, y: 0, z: 0 },
    spin: { x: 0, y: 0, z: 0 },
    active: false,
    resting: true,
    lastHitBy: null,
    bounceCountOnSide: 0,
  };
}

/** 克隆球体状态 */
export function cloneBallState(b: BallState): BallState {
  return {
    pos: cloneV3(b.pos),
    vel: cloneV3(b.vel),
    spin: cloneV3(b.spin),
    active: b.active,
    resting: b.resting,
    lastHitBy: b.lastHitBy,
    bounceCountOnSide: b.bounceCountOnSide,
    overdrivePaddle: b.overdrivePaddle ?? null,
    powerStrike: b.powerStrike ?? false,
    mirageOffset: b.mirageOffset ? cloneV3(b.mirageOffset) : null,
  };
}

/**
 * 判定水平坐标 (x, z) 属于哪一个场地分区
 * 普通回球压线算界内；Kitchen 线含入非截击区以便后续规则与发球校验
 */
export function classifyCourtPoint(x: number, z: number): CourtZone {
  const halfLine = LINE_WIDTH * 0.5;
  const maxX = COURT_HALF_WIDTH + halfLine;
  const maxZ = COURT_HALF_LENGTH + halfLine;

  if (Math.abs(x) > maxX || Math.abs(z) > maxZ) {
    return 'out';
  }

  const nvzLimit = NVZ_DEPTH + halfLine;
  if (z < 0) {
    return Math.abs(z) <= nvzLimit ? 'kitchen_opponent' : 'in_opponent';
  }
  return Math.abs(z) <= nvzLimit ? 'kitchen_player' : 'in_player';
}

/**
 * 确定性单步球体物理积分（无副作用纯函数）
 * 包含：重力、二次方空气阻力、马格努斯旋转力、球网扫掠 CCD、地面扫掠 CCD 与自旋反弹耦合
 */
export function stepBall(
  state: BallState,
  dt: number,
  cfg: PhysicsConfig,
  env: StepEnvironment = {},
): StepBallResult {
  if (!state.active || state.resting || dt <= 0) {
    return { next: cloneBallState(state), events: [] };
  }

  const events: PhysicsEvent[] = [];
  const next = cloneBallState(state);
  const r = cfg.ballRadius;

  // 若球已在地面滚动（y 接近 r 且几乎无竖直速度）
  if (next.pos.y <= r + 1e-4 && Math.abs(next.vel.y) < 0.05) {
    const horizSpeed = Math.hypot(next.vel.x, next.vel.z);
    if (horizSpeed < 0.08) {
      next.pos.y = r;
      next.vel = { x: 0, y: 0, z: 0 };
      next.spin = { x: 0, y: 0, z: 0 };
      next.resting = true;
      return { next, events };
    }
    const decel = cfg.rollingFriction * dt;
    const scale = Math.max(0, (horizSpeed - decel) / horizSpeed);
    next.vel.x *= scale;
    next.vel.y = 0;
    next.vel.z *= scale;
    next.pos.x += next.vel.x * dt;
    next.pos.y = r;
    next.pos.z += next.vel.z * dt;
    return { next, events };
  }

  // 1. 计算空气动力学加速度：重力（含星砂重力拍星穹沉坠场） + 二次方空气阻力 + 马格努斯力（强化侧旋横向弧度） + 动态横风
  const speed = lenV3(next.vel);
  const crossArea = Math.PI * r * r;
  const dragFactor =
    (0.5 * cfg.airDensity * cfg.dragCoefficient * crossArea) / cfg.ballMass;
  const magnus = crossV3(next.spin, next.vel);

  const onOpponentHalf =
    (next.lastHitBy === 'player' && next.pos.z < -0.15) ||
    (next.lastHitBy === 'ai' && next.pos.z > 0.15);
  const gravityMult =
    next.overdrivePaddle === 'star_clock' && onOpponentHalf ? 2.15 : 1.0;
  const lateralMagnusScale = Math.abs(next.spin.y) > 25 ? 1.55 : 1.0;

  const ax =
    -dragFactor * speed * next.vel.x +
    cfg.magnusCoeff * magnus.x * lateralMagnusScale +
    (env.windAccelX ?? 0);
  const ay =
    -cfg.gravity * gravityMult -
    dragFactor * speed * next.vel.y +
    cfg.magnusCoeff * magnus.y;
  const az = -dragFactor * speed * next.vel.z + cfg.magnusCoeff * magnus.z;

  const velAfterAir: Vec3 = {
    x: next.vel.x + ax * dt,
    y: next.vel.y + ay * dt,
    z: next.vel.z + az * dt,
  };

  let curPos = cloneV3(next.pos);
  let curVel = velAfterAir;
  let curSpin = cloneV3(next.spin);
  let remainingDt = dt;

  // 2. 球网连续碰撞检测（实体网面检测 z = ±R；高空赛博超频环严格按 z = 0 球心单次穿越结算）
  const nextPosTry: Vec3 = {
    x: curPos.x + curVel.x * remainingDt,
    y: curPos.y + curVel.y * remainingDt,
    z: curPos.z + curVel.z * remainingDt,
  };

  const centerCrossedZero =
    (curPos.z < 0 && nextPosTry.z >= 0 && curVel.z > 0) ||
    (curPos.z > 0 && nextPosTry.z <= 0 && curVel.z < 0);

  const crossedNegToPos = curPos.z <= -r && nextPosTry.z > -r && curVel.z > 0;
  const crossedPosToNeg = curPos.z >= r && nextPosTry.z < r && curVel.z < 0;
  const alreadyInsideSignFlip =
    curPos.z * nextPosTry.z <= 0 && Math.abs(curPos.z - nextPosTry.z) > 1e-6;

  let hitSolidOrTapeNet = false;
  if (crossedNegToPos || crossedPosToNeg || alreadyInsideSignFlip) {
    const targetZ = crossedNegToPos ? -r : crossedPosToNeg ? r : 0;
    const denom = nextPosTry.z - curPos.z;
    const tNet =
      Math.abs(denom) > 1e-7
        ? Math.min(1, Math.max(0, (targetZ - curPos.z) / denom))
        : 0;

    const hitX = curPos.x + (nextPosTry.x - curPos.x) * tNet;
    const hitY = curPos.y + (nextPosTry.y - curPos.y) * tNet;

    if (Math.abs(hitX) <= NET_HALF_WIDTH + r) {
      const netH = getNetHeightAtX(hitX);
      if (hitY < netH - r * 0.25) {
        // 撞击网面主体：反弹减速并落在本侧
        hitSolidOrTapeNet = true;
        const hitSpeed = lenV3(curVel);
        const sideSign = curPos.z >= 0 ? 1 : -1;
        curPos = { x: hitX, y: Math.max(r, hitY), z: sideSign * (r + 0.002) };
        curVel = {
          x: curVel.x * 0.35,
          y: Math.min(curVel.y * 0.25, 0.45),
          z: -curVel.z * cfg.netDampingZ,
        };
        curSpin = { x: curSpin.x * 0.35, y: curSpin.y * 0.35, z: curSpin.z * 0.35 };
        remainingDt *= 1 - tNet;
        events.push({
          type: 'NetContact',
          pos: cloneV3(curPos),
          speed: hitSpeed,
          isTapeClip: false,
        });
      } else if (hitY <= netH + r * 1.05) {
        // 擦网顶部白边带：减速但略微向上弹起继续过网
        hitSolidOrTapeNet = true;
        const hitSpeed = lenV3(curVel);
        curVel = {
          x: curVel.x * cfg.netTapeDamping,
          y: Math.max(curVel.y * cfg.netTapeDamping, 1.35),
          z: curVel.z * cfg.netTapeDamping,
        };
        curSpin = { x: curSpin.x * 0.5, y: curSpin.y * 0.5, z: curSpin.z * 0.5 };
        events.push({
          type: 'NetContact',
          pos: { x: hitX, y: hitY, z: 0 },
          speed: hitSpeed,
          isTapeClip: true,
        });
      }
    }
  }

  if (!hitSolidOrTapeNet && env.portalRing && centerCrossedZero) {
    const denomZero = nextPosTry.z - curPos.z;
    const tZero =
      Math.abs(denomZero) > 1e-7
        ? Math.min(1, Math.max(0, -curPos.z / denomZero))
        : 0;
    const hitX0 = curPos.x + (nextPosTry.x - curPos.x) * tZero;
    const hitY0 = curPos.y + (nextPosTry.y - curPos.y) * tZero;
    const netH0 = getNetHeightAtX(hitX0);
    if (
      Math.abs(hitX0) <= NET_HALF_WIDTH + r &&
      hitY0 > netH0 + r * 1.05
    ) {
      const distToRing = Math.hypot(
        hitX0 - env.portalRing.x,
        hitY0 - env.portalRing.y,
      );
      if (distToRing <= env.portalRing.radius) {
        curVel = {
          x: curVel.x * 1.16,
          y: curVel.y * 0.92 - 0.6,
          z: curVel.z * 1.26,
        };
        events.push({
          type: 'PortalBoost',
          pos: { x: hitX0, y: hitY0, z: 0 },
          newSpeed: lenV3(curVel),
        });
      }
    }
  }

  // 3. 地面连续碰撞检测（解耦触地事件、弹跳冲量与贴地滚动，低速首触同样完整上报规则层）
  const wasRollingOnGround =
    next.pos.y <= r + 1e-4 && Math.abs(next.vel.y) < 1e-4 && next.bounceCountOnSide > 0;
  const postNetPos: Vec3 = {
    x: curPos.x + curVel.x * remainingDt,
    y: curPos.y + curVel.y * remainingDt,
    z: curPos.z + curVel.z * remainingDt,
  };

  if (wasRollingOnGround && postNetPos.y <= r + 1e-4) {
    const rollDamp = Math.max(0, 1 - 2.4 * remainingDt);
    curPos = { x: postNetPos.x, y: r, z: postNetPos.z };
    curVel = { x: curVel.x * rollDamp, y: 0, z: curVel.z * rollDamp };
    curSpin = { x: 0, y: 0, z: 0 };
  } else if (curPos.y >= r && postNetPos.y < r && curVel.y < 0) {
    const denom = curPos.y - postNetPos.y;
    const tGround =
      denom > 1e-7 ? Math.min(1, Math.max(0, (curPos.y - r) / denom)) : 0;

    const bx = curPos.x + curVel.x * remainingDt * tGround;
    const bz = curPos.z + curVel.z * remainingDt * tGround;
    const impactSpeed = lenV3(curVel);

    if (next.mirageOffset) {
      next.mirageOffset = null;
    }

    if (Math.abs(curVel.y) < cfg.restBounceThreshold) {
      // 低速触地：不产生向上反弹冲量，但作为真实触地计入 bounceCountOnSide 并向规则层派发 BallBounce
      const leftDt = remainingDt * (1 - tGround);
      curVel = { x: curVel.x * 0.82, y: 0, z: curVel.z * 0.82 };
      curPos = {
        x: bx + curVel.x * leftDt,
        y: r,
        z: bz + curVel.z * leftDt,
      };
      curSpin = { x: 0, y: 0, z: 0 };
    } else {
      // 只施加一次地面弹性恢复冲量 + 自旋切向耦合（强下旋额外产生刹停减弹或回旋效果）
      const spinKick = crossV3(curSpin, { x: 0, y: r, z: 0 });
      const horizSpeedPre = Math.hypot(curVel.x, curVel.z);
      const kickDotVel =
        horizSpeedPre > 0.1
          ? (spinKick.x * curVel.x + spinKick.z * curVel.z) / horizSpeedPre
          : 0;
      const backspinStrength = Math.max(0, -kickDotVel);
      const isAstralSink =
        next.overdrivePaddle === 'star_clock' && next.bounceCountOnSide === 0;
      const effectiveRestitution = isAstralSink
        ? 0.22
        : cfg.groundRestitution * Math.max(0.74, 1 - backspinStrength * 0.16);
      const spinKickScale = backspinStrength > 0.05 ? 1.4 : 1.0;

      // 侧旋(spin.y)触地额外侧跳 + 莓果电波拍首次落地星电急拐
      const sideSpinKickX = -curSpin.y * 0.022;
      let postBounceVx =
        curVel.x * (1 - cfg.groundFriction) +
        spinKick.x * cfg.spinBounceCoupling * 60 * spinKickScale +
        sideSpinKickX;
      const postBounceVz =
        curVel.z * (1 - cfg.groundFriction) +
        spinKick.z * cfg.spinBounceCoupling * 60 * spinKickScale *
          (isAstralSink ? 0.55 : 1);
      const postBounceVy = -curVel.y * effectiveRestitution;

      if (next.overdrivePaddle === 'berry_spark' && next.bounceCountOnSide === 0) {
        const zigSign = bx > 0.4 ? -1 : bx < -0.4 ? 1 : curVel.x >= 0 ? -1 : 1;
        postBounceVx += zigSign * 4.4;
      }

      curVel = { x: postBounceVx, y: postBounceVy, z: postBounceVz };
      curSpin = { x: curSpin.x * 0.55, y: curSpin.y * 0.65, z: curSpin.z * 0.55 };

      const leftDt = remainingDt * (1 - tGround);
      curPos = {
        x: bx + curVel.x * leftDt,
        y: Math.max(r + 2e-4, r + curVel.y * leftDt),
        z: bz + curVel.z * leftDt,
      };
    }

    next.bounceCountOnSide += 1;
    const bouncePos = { x: bx, y: r, z: bz };
    events.push({
      type: 'BallBounce',
      pos: bouncePos,
      speed: impactSpeed,
      courtZone: classifyCourtPoint(bx, bz),
    });
  } else {
    curPos = postNetPos;
    if (curPos.y < r) {
      curPos.y = r;
    }
  }

  // 4. 旋转在空气中的轻微衰减
  const spinDecay = Math.exp(-0.35 * dt);
  next.pos = curPos;
  next.vel = curVel;
  next.spin = {
    x: curSpin.x * spinDecay,
    y: curSpin.y * spinDecay,
    z: curSpin.z * spinDecay,
  };

  return { next, events };
}

/**
 * 前向预测球体飞行轨迹（与实战积分共用同一个 stepBall，误差严格为 0）
 */
export function predictTrajectory(
  initial: BallState,
  cfg: PhysicsConfig,
  maxTime = 3.0,
  sampleEverySteps = 3,
  postBounceDuration = 0.55,
  stepDt = cfg.fixedDt,
  env: StepEnvironment = {},
): TrajectoryPrediction {
  const points: TrajectoryPoint[] = [{ pos: cloneV3(initial.pos), time: 0 }];
  let sim = cloneBallState(initial);
  let firstBounce: TrajectoryPrediction['firstBounce'] = null;
  let idealReturnPos: Vec3 | null = null;
  let postBouncePeak: Vec3 | null = null;
  let postBounceMaxY = -1;
  let hitNet = false;

  const steps = Math.floor(maxTime / Math.max(1e-5, stepDt));
  for (let i = 1; i <= steps; i++) {
    const res = stepBall(sim, stepDt, cfg, env);
    sim = res.next;
    const t = i * stepDt;

    for (const ev of res.events) {
      if (ev.type === 'NetContact' && !ev.isTapeClip) {
        hitNet = true;
      }
      if (ev.type === 'BallBounce' && !firstBounce) {
        firstBounce = {
          pos: cloneV3(ev.pos),
          time: t,
          zone: ev.courtZone,
        };
      }
    }

    if (firstBounce && !hitNet) {
      if (sim.pos.y > postBounceMaxY) {
        postBounceMaxY = sim.pos.y;
        postBouncePeak = cloneV3(sim.pos);
      }
      if (idealReturnPos === null && sim.pos.y >= 0.76 && sim.vel.y > 0) {
        idealReturnPos = cloneV3(sim.pos);
      }
    }

    if (i % sampleEverySteps === 0 || sim.resting) {
      points.push({ pos: cloneV3(sim.pos), time: t });
    }

    if (sim.resting || (firstBounce && t - firstBounce.time > postBounceDuration)) {
      break;
    }
  }

  if (firstBounce && !idealReturnPos) {
    idealReturnPos = postBouncePeak ?? cloneV3(firstBounce.pos);
  }

  return { points, firstBounce, idealReturnPos, hitNet };
}
