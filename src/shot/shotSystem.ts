import {
  LOB_CHARGE_THRESHOLD,
  OVERCHARGE_WARNING_THRESHOLD,
  REACH_CONFIG,
  SHOT_CONFIGS,
  SWING_TIMING,
  isChargeInSweetSpot,
} from '../config/shotConfig';
import { crossV3, normalizeXZ, scaleV3 } from '../physics/vec3';
import {
  BallState,
  ContactZone,
  CorePaddleId,
  PlayerState,
  ShotType,
  TimingQuality,
  Vec3,
} from '../types/gameTypes';

export interface ReachProfile {
  standardReachRadius: number;
  scrambleReachRadius: number;
  /** 红圈外径（失位碰球区，超过 scrambleReachRadius 且 <= redReachRadius）；缺省时与 scrambleReachRadius 相等 */
  redReachRadius?: number;
  maxContactY: number;
  activeWindowScale: number;
  /** 绿圈内击球新手辅助校准（仅简单模式开启） */
  playerGreenAssist?: boolean;
}

export const DEFAULT_REACH_PROFILE: ReachProfile = {
  standardReachRadius: REACH_CONFIG.standardReachRadius,
  scrambleReachRadius: REACH_CONFIG.scrambleReachRadius,
  redReachRadius: REACH_CONFIG.scrambleReachRadius,
  maxContactY: REACH_CONFIG.maxContactY,
  activeWindowScale: 1,
  playerGreenAssist: false,
};

export interface SwingContactResult {
  hit: boolean;
  isScramble: boolean;
  isTrickDive?: boolean;
  contactZone: 'green' | 'yellow' | 'red' | 'miss';
  timing: TimingQuality;
  contactPos: Vec3;
}

export interface ShotLaunchParams {
  player: PlayerState;
  ball: BallState;
  contactPos: Vec3;
  timing: TimingQuality;
  isScramble: boolean;
  isTrickDive?: boolean;
  inBreakBeacon?: boolean;
  overdrivePaddleId?: CorePaddleId | null;
  charPowerMult?: number;
  charSpinMult?: number;
  contactZone?: ContactZone;
  /** 可选确定性偏差因子 [-1, 1]，默认 0 以便单元测试可复现 */
  randomJitter?: number;
  reachProfile?: ReachProfile;
}

export interface ShotLaunchResult {
  vel: Vec3;
  spin: Vec3;
  resolvedShotType: ShotType;
  speed: number;
}

/** 判断当前来球是否满足高球扣杀条件（低球禁止触发扣杀，放宽中高球与空中起跳扣杀包络以大幅提升扣球成功率） */
export function isSmashEligible(
  ball: BallState,
  player: PlayerState,
  reachProfile: ReachProfile = DEFAULT_REACH_PROFILE,
  contactPos?: Vec3,
): boolean {
  if (!ball.active || ball.resting) return false;
  const checkPos = contactPos ?? ball.pos;
  const isAirborne = player.pos.y >= 0.1;
  const minBallY = isAirborne ? 1.0 : 1.18;
  const maxBallY = reachProfile.maxContactY + player.pos.y * 1.35 + 0.35;
  const maxDistToNet = isAirborne ? 7.0 : 6.5;
  if (checkPos.y < minBallY || checkPos.y > maxBallY) return false;
  if (Math.abs(player.pos.z) > maxDistToNet) return false;
  const horizDist = Math.hypot(
    checkPos.x - player.pos.x,
    checkPos.z - player.pos.z,
  );
  const maxHoriz = isAirborne
    ? reachProfile.scrambleReachRadius * 1.32
    : reachProfile.standardReachRadius * 1.55;
  return horizDist <= maxHoriz;
}

export function getSwingStrikeCenter(player: PlayerState): Vec3 {
  const forwardSign = player.facingDir.z >= 0 ? 1 : -1;
  const handSign = player.handSide === 'forehand' ? 1 : -1;
  return {
    x: player.pos.x - handSign * forwardSign * 0.28,
    y: 0.95 + player.pos.y,
    z: player.pos.z + forwardSign * 0.16,
  };
}

/** 取球的扫掠线段上最靠近挥拍中心的位置。 */
export function getSweptContactPosition(
  strikeCenter: Vec3,
  previousBallPos: Vec3,
  ballPos: Vec3,
): Vec3 {
  const dx = ballPos.x - previousBallPos.x;
  const dy = ballPos.y - previousBallPos.y;
  const dz = ballPos.z - previousBallPos.z;
  const lengthSquared = dx * dx + dy * dy + dz * dz;
  if (lengthSquared < 1e-10) return { ...previousBallPos };

  const toCenterX = strikeCenter.x - previousBallPos.x;
  const toCenterY = strikeCenter.y - previousBallPos.y;
  const toCenterZ = strikeCenter.z - previousBallPos.z;
  const projection = (toCenterX * dx + toCenterY * dy + toCenterZ * dz) / lengthSquared;
  const t = Math.min(1, Math.max(0, projection));
  return {
    x: previousBallPos.x + dx * t,
    y: previousBallPos.y + dy * t,
    z: previousBallPos.z + dz * t,
  };
}

/**
 * 球拍有效击球窗口接触检测（扫掠线段检测，支持简单难度增大拍面接触半径，但绝不远程吸球）
 * 每次挥拍最多只触发一次有效击球；超出有效范围返回 MISS，不修改球速。
 */
export function evaluateSwingContact(
  player: PlayerState,
  ball: BallState,
  prevBallPos: Vec3,
  reachProfile: ReachProfile = DEFAULT_REACH_PROFILE,
  zoneAnchor: Vec3 | null = null,
): SwingContactResult {
  const isDiving = player.phase === 'diving';
  if (
    (player.phase !== 'active' && !isDiving) ||
    player.hasHitInCurrentSwing ||
    !ball.active ||
    ball.resting
  ) {
    return {
      hit: false,
      isScramble: false,
      contactZone: 'miss',
      timing: 'MISS',
      contactPos: { ...ball.pos },
    };
  }

  const strikeCenter = getSwingStrikeCenter(player);
  const contactPos = getSweptContactPosition(strikeCenter, prevBallPos, ball.pos);

  // 鱼跃飞扑专属大范围极限救球判定
  if (isDiving) {
    const horizDistDive = Math.hypot(
      contactPos.x - player.pos.x,
      contactPos.z - player.pos.z,
    );
    const maxDiveReach = reachProfile.scrambleReachRadius + 1.15;
    if (
      contactPos.y >= 0.05 &&
      contactPos.y <= reachProfile.maxContactY + 0.5 &&
      horizDistDive <= maxDiveReach
    ) {
      const diveProgress = player.phaseElapsed / SWING_TIMING.diveDuration;
      return {
        hit: true,
        isScramble: true,
        isTrickDive: true,
        contactZone: 'yellow',
        timing: diveProgress <= 0.62 ? 'PERFECT' : 'GOOD',
        contactPos,
      };
    }
    return {
      hit: false,
      isScramble: false,
      contactZone: 'miss',
      timing: 'MISS',
      contactPos,
    };
  }

  // 高度约束（起跳时显著抬升触球上限，让跳扣高吊球轻松命中不挥空）
  const minContactY = REACH_CONFIG.minContactY + Math.max(0, player.pos.y - 0.35);
  const maxContactY = reachProfile.maxContactY + player.pos.y * 1.35 + (player.pos.y >= 0.1 ? 0.35 : 0);
  if (contactPos.y < minContactY || contactPos.y > maxContactY) {
    return {
      hit: false,
      isScramble: false,
      contactZone: 'miss',
      timing: 'MISS',
      contactPos,
    };
  }

  const horizDist = Math.hypot(
    contactPos.x - strikeCenter.x,
    contactPos.z - strikeCenter.z,
  );

  // 三圈接触判定：绿圈最佳 / 黄圈极限救球 / 红圈失位碰球（必失误） / 圈外 MISS
  // 若传入简单模式地面三色圈锚点 zoneAnchor，则结合玩家脚下站位与锚点距离，禁止站在红圈原地等球混成绿圈好球；
  // 若玩家在球落地前主动起跳拦击高球，按空中球拍距离判定以支持起跳扣杀
  const redLimit = reachProfile.redReachRadius ?? reachProfile.scrambleReachRadius;
  let effectiveDist = horizDist;
  if (zoneAnchor && !player.lockedIsServe) {
    const ballFootDist = Math.hypot(
      contactPos.x - player.pos.x,
      contactPos.z - player.pos.z,
    );
    const anchorFootDist = Math.hypot(
      player.pos.x - zoneAnchor.x,
      player.pos.z - zoneAnchor.z,
    );
    const airOrHighSmashIntercept =
      (player.pos.y >= 0.1 &&
        contactPos.y >= 1.0 &&
        ballFootDist <= reachProfile.scrambleReachRadius * 1.22) ||
      (ball.bounceCountOnSide === 0 &&
        contactPos.y >= 1.18 &&
        ballFootDist <= reachProfile.standardReachRadius * 1.35);
    if (airOrHighSmashIntercept) {
      effectiveDist = ballFootDist;
    } else if (anchorFootDist <= redLimit) {
      effectiveDist = Math.max(ballFootDist, anchorFootDist);
    } else if (
      ball.bounceCountOnSide === 0 &&
      ballFootDist <= reachProfile.standardReachRadius * 0.72
    ) {
      effectiveDist = ballFootDist;
    } else {
      effectiveDist = anchorFootDist;
    }
  }

  let isScramble = false;
  let contactZone: ContactZone = 'green';
  if (effectiveDist <= reachProfile.standardReachRadius) {
    contactZone = 'green';
  } else if (effectiveDist <= reachProfile.scrambleReachRadius && !player.lockedIsServe) {
    isScramble = true;
    contactZone = 'yellow';
  } else if (effectiveDist <= redLimit && !player.lockedIsServe) {
    isScramble = true;
    contactZone = 'red';
  } else {
    return {
      hit: false,
      isScramble: false,
      contactZone: 'miss',
      timing: 'MISS',
      contactPos,
    };
  }

  // 计算挥拍时机质量（受移动速度、地面箭头步法甜点绿区命中状态、腾空跳扣窗口拓宽与难度倍率共同驱动）
  const airWindowScale = player.pos.y >= 0.1 ? 1.55 : 1;
  const activeDur =
    SWING_TIMING.activeDuration * reachProfile.activeWindowScale * airWindowScale;
  const activeProgress = Math.min(1, Math.max(0, player.phaseElapsed / activeDur));
  const moveSpeed = Math.hypot(player.vel.x, player.vel.z);
  const effStability =
    player.lockedFootworkStability ?? player.footworkStability ?? 1;
  const hitSweetSpot =
    player.lockedInSweetSpot ??
    (player.lockedChargeRatio > 0 &&
      isChargeInSweetSpot(player.lockedChargeRatio, effStability));
  const isOvercharged =
    player.lockedShotButton === 'left' &&
    !player.overdriveArmed &&
    player.lockedChargeRatio > OVERCHARGE_WARNING_THRESHOLD;
  const sweetTimingMod = hitSweetSpot
    ? 0.065
    : isOvercharged
      ? -0.025
      : player.lockedChargeRatio > 0.2
        ? 0.025
        : 0;
  const perfectHalf = Math.max(
    0.11,
    0.25 - moveSpeed * 0.012 + sweetTimingMod,
  );
  const goodHalf = Math.max(0.28, 0.44 - moveSpeed * 0.014);

  const delta = activeProgress - 0.45;
  let timing: TimingQuality;
  if (contactZone === 'red') {
    timing = 'LATE';
  } else if (isScramble) {
    timing = Math.abs(delta) <= goodHalf ? 'GOOD' : delta < 0 ? 'EARLY' : 'LATE';
  } else if (Math.abs(delta) <= perfectHalf) {
    timing = 'PERFECT';
  } else if (Math.abs(delta) <= goodHalf) {
    timing = 'GOOD';
  } else if (delta < 0) {
    timing = 'EARLY';
  } else {
    timing = 'LATE';
  }

  return {
    hit: true,
    isScramble,
    contactZone,
    timing,
    contactPos,
  };
}

/**
 * 计算击球瞬间的初始三维速度与自旋向量
 * 严格遵循：鼠标方向仅决定基础水平发射角，不计算目标落点；后续轨迹全交由物理系统积分。
 */
export function computeShotLaunch(params: ShotLaunchParams): ShotLaunchResult {
  const {
    player,
    ball,
    contactPos,
    timing,
    isScramble,
    isTrickDive = false,
    inBreakBeacon = false,
    overdrivePaddleId = null,
    charPowerMult = 1,
    charSpinMult = 1,
    contactZone = isScramble ? 'yellow' : 'green',
    randomJitter = 0,
    reachProfile = DEFAULT_REACH_PROFILE,
  } = params;

  const charge = Math.min(1, Math.max(0, player.lockedChargeRatio));

  // 决定最终球型（含破界超频绝技 overdrive、香蕉侧旋 curve、高球与破绽信标扣杀 smash）
  let resolvedShotType: ShotType;
  if (player.lockedIsServe) {
    resolvedShotType = 'serve';
  } else if (isTrickDive) {
    resolvedShotType = 'drive';
  } else if (player.overdriveArmed && contactZone !== 'red') {
    resolvedShotType = 'overdrive';
  } else if (player.lockedShotButton === 'curve' && contactZone !== 'red') {
    resolvedShotType = 'curve';
  } else if (player.lockedShotButton === 'right') {
    resolvedShotType =
      contactZone !== 'red' && charge >= LOB_CHARGE_THRESHOLD ? 'lob' : 'dink';
  } else if (
    contactZone !== 'red' &&
    (isSmashEligible(ball, player, reachProfile, contactPos) ||
      (inBreakBeacon && contactPos.y >= 0.85))
  ) {
    resolvedShotType = 'smash';
  } else {
    resolvedShotType = 'drive';
  }

  const cfg = SHOT_CONFIGS[resolvedShotType];
  const curvedCharge = Math.pow(charge, cfg.chargeExponent);

  const greenAssist = contactZone === 'green' && Boolean(reachProfile.playerGreenAssist);
  let horizontalSpeed: number;
  let verticalSpeed: number;
  let spinRate = cfg.spinRate;
  let yawOffsetDeg: number;
  let speedScale = 1;

  const defaultForward = player.facingDir.z >= 0 ? { x: 0, y: 0, z: 1 } : { x: 0, y: 0, z: -1 };
  const baseAim = normalizeXZ(player.lockedAim, defaultForward);

  if (contactZone === 'red') {
    // 红圈失位强行碰球：物理上必失误（无法有效得分，轻蓄力过不了网/落本方，重蓄力失控飙飞出界）
    if (charge < 0.5) {
      const distAlongAim = Math.max(
        0.35,
        Math.abs(contactPos.z) / Math.max(0.35, Math.abs(baseAim.z)),
      );
      const aimToLowNetDeg = (Math.atan2(0.28 - contactPos.y, distAlongAim) * 180) / Math.PI;
      const speed = 4.0 + charge * 1.8;
      const elevationDeg = Math.min(1.5, aimToLowNetDeg);
      const elevationRad = (elevationDeg * Math.PI) / 180;
      horizontalSpeed = speed * Math.cos(elevationRad);
      verticalSpeed = speed * Math.sin(elevationRad);
      spinRate = -4;
      yawOffsetDeg =
        Math.abs(contactPos.x) > 2.5 ? (contactPos.x >= 0 ? 12 : -12) : randomJitter * 5.0;
    } else {
      const speed = 31.0 + charge * 4.5;
      const elevationDeg = 25.5 + (charge - 0.5) * 7.0;
      const elevationRad = (elevationDeg * Math.PI) / 180;
      horizontalSpeed = speed * Math.cos(elevationRad);
      verticalSpeed = speed * Math.sin(elevationRad);
      spinRate = -14;
      const sideSign = contactPos.x >= 0 ? 1 : -1;
      yawOffsetDeg = sideSign * (18 + Math.abs(randomJitter) * 4);
    }
  } else {
    // 击球时机与地面箭头甜点绿区/红色过蓄区共同决定方向收敛度与初速表现
    const timingKey = timing === 'MISS' ? 'GOOD' : timing;
    const effStability =
      player.lockedFootworkStability ?? player.footworkStability ?? 1;
    const hitSweetSpot =
      player.lockedInSweetSpot ??
      (charge > 0 && isChargeInSweetSpot(charge, effStability));
    const isOvercharged =
      player.lockedShotButton === 'left' &&
      !player.overdriveArmed &&
      charge > OVERCHARGE_WARNING_THRESHOLD;
    const sweetSpreadScale = hitSweetSpot ? 0.62 : isOvercharged ? 1.38 : 1;
    const spreadDeg =
      cfg.errorSpreadDeg[timingKey] *
      (greenAssist ? 0.5 : 1) *
      sweetSpreadScale;
    yawOffsetDeg = randomJitter * spreadDeg;
    if (timing === 'PERFECT') {
      speedScale = 1.03;
    } else if (timing === 'EARLY') {
      speedScale = greenAssist ? 0.95 : 0.91;
      yawOffsetDeg += (player.handSide === 'forehand' ? -2.2 : 2.2) * (greenAssist ? 0.45 : 1);
    } else if (timing === 'LATE') {
      speedScale = greenAssist ? 0.94 : 0.89;
      yawOffsetDeg += (player.handSide === 'forehand' ? 2.2 : -2.2) * (greenAssist ? 0.45 : 1);
    }

    let speed =
      (cfg.minSpeed + (cfg.maxSpeed - cfg.minSpeed) * curvedCharge) * charPowerMult;
    let elevationDeg = cfg.baseElevationDeg;
    let extraSideSpinY = 0;

    if (isTrickDive) {
      // 鱼跃飞扑救险：稳定高弧度深场过渡回球
      speed = 12.6;
      elevationDeg = 32.0;
      spinRate = 8;
    } else if (resolvedShotType === 'overdrive') {
      // 破界超频绝技：依据击球深度（近网 / 中场 / 底线）与触球高度动态校准初速、仰角与强上旋下坠，
      // 既保留方向瞄准自由度（绝不锁死世界坐标落点），又确保 10 把本命拍在各常规站位均稳定过网且首跳落入对方界内深区
      const distToNet = Math.max(0.8, Math.abs(contactPos.z));
      const depthRatio = Math.min(1, Math.max(0, (distToNet - 2.1) / 4.4));
      const aimCos = Math.max(0.8, Math.min(1, Math.abs(baseAim.z)));
      const overdrivePowerScale = (1 + (charPowerMult - 1) * 0.35) / Math.max(0.95, speedScale);
      const dragK = 0.05707;

      const solveOverdriveElevation = (
        spd: number,
        topSpin: number,
        targetOpponentDepth: number,
        extraGravityPostNet = 1.0,
      ): { finalSpeed: number; elevDeg: number } => {
        let curSpd = spd;
        let vy0 = 1.5;
        for (let iter = 0; iter < 3; iter += 1) {
          const effLaunchSpd = Math.max(10, curSpd * speedScale);
          const distNetRay = distToNet / aimCos;
          const totalDistRay = (distToNet + targetOpponentDepth) / aimCos;
          const tNet = (Math.exp(dragK * distNetRay) - 1) / (dragK * effLaunchSpd);
          const tLand = (Math.exp(dragK * totalDistRay) - 1) / (dragK * effLaunchSpd);
          const gPre = 9.81 + 0.00055 * topSpin * (effLaunchSpd * 0.74);
          const tPost = Math.max(0.05, tLand - tNet);
          const gPost = 9.81 * extraGravityPostNet + 0.00055 * topSpin * (effLaunchSpd * 0.62);
          const totalDrop =
            0.5 * gPre * tNet * tNet +
            gPre * tNet * tPost +
            0.5 * gPost * tPost * tPost;
          const vDragLand = 1 / (1 + 0.23 * tLand);
          const vDragNet = 1 / (1 + 0.19 * tNet);
          const reqVyLand = (0.037 - contactPos.y + totalDrop) / (tLand * vDragLand);
          const minVyNet =
            (1.05 - contactPos.y + 0.5 * gPre * tNet * tNet) / (tNet * vDragNet);
          if (minVyNet > reqVyLand && iter < 2) {
            curSpd *= 0.9;
            continue;
          }
          vy0 = Math.max(reqVyLand, minVyNet);
          break;
        }
        const effSpd = Math.max(10, curSpd * speedScale);
        const sinEl = Math.max(-0.32, Math.min(0.46, vy0 / effSpd));
        return {
          finalSpeed: curSpd,
          elevDeg: (Math.asin(sinEl) * 180) / Math.PI,
        };
      };

      const chooseInwardCurveSign = (): 1 | -1 => {
        if (Math.abs(baseAim.x) >= 0.14) {
          return baseAim.x * -defaultForward.z >= 0 ? 1 : -1;
        }
        if (Math.abs(contactPos.x) > 0.35) {
          // 靠近边线直线出球时，先向球场内侧拉出弧度再拐回，防止擦出边线
          return (contactPos.x > 0 ? -1 : 1) * (-defaultForward.z >= 0 ? 1 : -1) >= 0
            ? 1
            : -1;
        }
        return 1;
      };

      if (overdrivePaddleId === 'star_clock') {
        spinRate = 56;
        const baseSpd = (16.2 + depthRatio * 3.9 + charge * 0.7) * overdrivePowerScale;
        const solved = solveOverdriveElevation(baseSpd, spinRate, 4.15, 2.15);
        speed = solved.finalSpeed;
        elevationDeg = solved.elevDeg;
      } else if (
        overdrivePaddleId === 'shell_wave' ||
        overdrivePaddleId === 'bubble_jet'
      ) {
        spinRate = 92;
        const curveSign = chooseInwardCurveSign();
        yawOffsetDeg += curveSign * (8.8 + depthRatio * 1.8);
        extraSideSpinY = curveSign * 68;
        const baseSpd = (15.8 + depthRatio * 4.2 + charge * 0.7) * overdrivePowerScale;
        const solved = solveOverdriveElevation(baseSpd, spinRate, 4.45);
        speed = solved.finalSpeed;
        elevationDeg = solved.elevDeg;
      } else if (overdrivePaddleId === 'berry_spark') {
        spinRate = 98 * (0.92 + 0.08 * charSpinMult);
        const curveSign = chooseInwardCurveSign();
        yawOffsetDeg += curveSign * 4.5;
        extraSideSpinY = curveSign * 34;
        const baseSpd = (16.1 + depthRatio * 4.6 + charge * 0.8) * overdrivePowerScale;
        const solved = solveOverdriveElevation(baseSpd, spinRate, 4.6);
        speed = solved.finalSpeed;
        elevationDeg = solved.elevDeg;
      } else if (overdrivePaddleId === 'flame_pop') {
        spinRate = 116;
        const baseSpd = (16.6 + depthRatio * 5.2 + charge * 0.9) * overdrivePowerScale;
        const solved = solveOverdriveElevation(baseSpd, spinRate, 4.8);
        speed = solved.finalSpeed;
        elevationDeg = solved.elevDeg;
      } else if (overdrivePaddleId === 'crown_hammer') {
        spinRate = 108;
        const baseSpd = (16.0 + depthRatio * 4.6 + charge * 0.8) * overdrivePowerScale;
        const solved = solveOverdriveElevation(baseSpd, spinRate, 4.5);
        speed = solved.finalSpeed;
        elevationDeg = solved.elevDeg;
      } else {
        // cream_bubble / peach_prism / bamboo_jade / cloud_core 标准强上旋破界绝技校准
        spinRate = 104 * (0.92 + 0.08 * charSpinMult);
        const baseSpd = (16.0 + depthRatio * 4.7 + charge * 0.8) * overdrivePowerScale;
        const solved = solveOverdriveElevation(baseSpd, spinRate, 4.65);
        speed = solved.finalSpeed;
        elevationDeg = solved.elevDeg;
      }
    } else if (resolvedShotType === 'curve') {
      // 高速香蕉侧旋球：先向外侧拉出 11.5° 偏角，再由高转速 Y 轴马格努斯侧旋+上旋急拐压落界内！
      const distToNet = Math.max(0.6, Math.abs(contactPos.z));
      const curveSign = baseAim.x * -defaultForward.z >= 0 ? 1 : -1;
      yawOffsetDeg += curveSign * 11.5;
      extraSideSpinY = curveSign * 66 * charSpinMult;
      spinRate = 30 * charSpinMult;
      elevationDeg =
        13.8 + (0.95 - contactPos.y) * 3.5 + Math.max(-1.2, (distToNet - 4.8) * 0.45);
    } else if (resolvedShotType === 'lob') {
      // 右键长按 >= 75% 越顶高吊 Lob：高抛越过压网对手头顶，微上旋落向对方后场深区（绝不锁落点）
      const lobRatio = Math.min(
        1,
        Math.max(0, (charge - LOB_CHARGE_THRESHOLD) / (1 - LOB_CHARGE_THRESHOLD)),
      );
      const distToNet = Math.max(0.6, Math.abs(contactPos.z));
      const heightCompDeg = Math.max(-2.0, Math.min(3.0, (0.95 - contactPos.y) * 2.5));
      elevationDeg =
        56.5 - Math.min(5.0, Math.max(0, (distToNet - 2.0) * 1.0)) + heightCompDeg;
      const sin2Elev = Math.sin((2 * elevationDeg * Math.PI) / 180);
      const desiredCarry = distToNet + 4.45 + lobRatio * 1.35;
      speed =
        Math.sqrt((desiredCarry * 9.81 * 1.02) / Math.max(0.5, sin2Elev)) *
        (1 + desiredCarry * 0.032);
      spinRate = 10;
    } else if (resolvedShotType === 'dink') {
      // 右键短/中按 < 75% 下旋放短 Drop（含黄圈救球与贴网超低球）：强下旋高抛落入非截击区并落地急刹
      const dropRatio = Math.min(1, charge / LOB_CHARGE_THRESHOLD);
      const distToNet = Math.max(0.35, Math.abs(contactPos.z));
      const baseElev =
        51.0 - Math.min(5.0, Math.max(0, (distToNet - 1.8) * 0.95)) + (isScramble ? 1.5 : 0);
      const heightCompDeg = Math.max(-2.5, Math.min(6.0, (0.95 - contactPos.y) * 4.0));
      const minClearElevDeg =
        (Math.atan2(Math.max(0.25, 1.32 - contactPos.y), distToNet) * 180) / Math.PI;
      elevationDeg = Math.min(73.0, Math.max(baseElev + heightCompDeg, minClearElevDeg));

      const sin2Elev = Math.sin((2 * elevationDeg * Math.PI) / 180);
      const desiredCarry = distToNet + 0.72 + Math.pow(dropRatio, 0.9) * 1.15;
      speed =
        Math.sqrt((desiredCarry * 9.81 * 0.95) / Math.max(0.38, sin2Elev)) *
          (1 + desiredCarry * 0.022) -
        0.24;

      const minVyForApex = Math.sqrt(Math.max(0, (1.45 - contactPos.y) * 2 * (9.81 + 0.8)));
      const elevRadCheck = (elevationDeg * Math.PI) / 180;
      if (speed * Math.sin(elevRadCheck) < minVyForApex) {
        speed = minVyForApex / Math.sin(elevRadCheck);
      }
      spinRate = -34;
    } else if (resolvedShotType === 'smash') {
      // 强化重扣物理校准：显著提高高球/跳扣的下砸速度与稳稳过网落界成功率（绝不锁死世界坐标落点）
      const isAirborne = player.pos.y >= 0.1;
      if (isAirborne) {
        speed += 2.2;
      }
      if (isScramble) {
        speed -= 0.7;
      }
      const distToNet = Math.max(0.75, Math.abs(contactPos.z));
      const highBonus = Math.max(0, contactPos.y - 1.35) * 4.8 + player.pos.y * 2.5;
      elevationDeg -= highBonus;

      // 依据触球高度与距网距离动态计算「安全过网仰角下限」与「防飞出底线仰角上限」
      const effectiveLaunchSpd = Math.max(10, speed * speedScale);
      const tToNet = distToNet / (effectiveLaunchSpd * 0.86);
      const dropAtNet = 0.5 * (9.81 + 2.4) * tToNet * tToNet;
      const minSafeElevDeg =
        (Math.atan2(1.06 + dropAtNet - contactPos.y, distToNet) * 180) / Math.PI;

      // 防止超高速扣杀飞出对方底线（6.1m 界内安全下砸倾角）
      const targetReachDist = distToNet + 4.35;
      const tLand = targetReachDist / (effectiveLaunchSpd * 0.8);
      const dropLand = 0.5 * (9.81 + 3.4) * tLand * tLand;
      const maxInCourtElevDeg =
        (Math.atan2(0.05 + dropLand - contactPos.y, targetReachDist) * 180) / Math.PI;

      const desiredCap = Math.min(2.2, maxInCourtElevDeg);
      elevationDeg = Math.max(minSafeElevDeg, Math.min(desiredCap, elevationDeg));
      // 距离网较近且触球点足够高（>1.55m）时保证干净利落的向下劈扣角
      if (contactPos.y >= 1.55 && distToNet <= 4.4 && minSafeElevDeg < -0.5) {
        elevationDeg = Math.min(elevationDeg, -1.6);
      }
      spinRate = cfg.spinRate * (0.95 + 0.35 * curvedCharge);
    } else if (isScramble) {
      // 左键极限扑救（黄圈 Scramble）：高弧度过渡救球，深底线外救险时自动补充过网推力防止短落己方网前
      const distToNetScr = Math.abs(contactPos.z);
      speed = 11.6 + charge * 2.4 + Math.max(0, distToNetScr - 6.6) * 0.85;
      elevationDeg = 34.0;
      spinRate = 4;
    } else {
      // 放宽简单模式绿圈速度区间，确保轻拍控球与满力重抽拥有鲜明的速度层次差异
      if (greenAssist && resolvedShotType === 'drive') {
        speed = Math.max(9.8, Math.min(25.0, speed));
      }

      // 力度决定球速与弧线：轻蓄力温和抬弧控落点，重蓄力压低弧线 + 强化上旋急坠，轰出暴烈高速重抽且稳落界内！
      if (resolvedShotType === 'drive') {
        const heightAdjustDeg = (0.95 - contactPos.y) * 4.2;
        const distToNet = Math.max(0.5, Math.abs(contactPos.z));
        const netClearAdjustDeg = Math.min(1.8, Math.max(-1.6, (distToNet - 5.2) * 0.55));
        const powerArcAdjustDeg = (1 - curvedCharge) * 3.8 - curvedCharge * 2.6;
        elevationDeg += heightAdjustDeg + netClearAdjustDeg + powerArcAdjustDeg;
        spinRate = cfg.spinRate * (0.62 + 0.88 * curvedCharge) * charSpinMult;
      }
    }

    const elevationRad = (elevationDeg * Math.PI) / 180;
    horizontalSpeed = speed * Math.cos(elevationRad);
    verticalSpeed = speed * Math.sin(elevationRad);
    // 将侧旋分量暂存到 spinRate 同侧轴合成
    if (extraSideSpinY !== 0) {
      const yawRadCurve = (yawOffsetDeg * Math.PI) / 180;
      const cosYC = Math.cos(yawRadCurve);
      const sinYC = Math.sin(yawRadCurve);
      const aimDirCurve: Vec3 = {
        x: baseAim.x * cosYC - baseAim.z * sinYC,
        y: 0,
        z: baseAim.x * sinYC + baseAim.z * cosYC,
      };
      const velCurve: Vec3 = {
        x: aimDirCurve.x * horizontalSpeed * speedScale,
        y: verticalSpeed * speedScale,
        z: aimDirCurve.z * horizontalSpeed * speedScale,
      };
      const topSpinAxis = crossV3({ x: 0, y: 1, z: 0 }, aimDirCurve);
      const combinedSpin = scaleV3(topSpinAxis, spinRate);
      combinedSpin.y += extraSideSpinY;
      return {
        vel: velCurve,
        spin: combinedSpin,
        resolvedShotType,
        speed: Math.hypot(horizontalSpeed, verticalSpeed) * speedScale,
      };
    }
  }

  const yawRad = (yawOffsetDeg * Math.PI) / 180;
  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);
  const aimDir: Vec3 = {
    x: baseAim.x * cosY - baseAim.z * sinY,
    y: 0,
    z: baseAim.x * sinY + baseAim.z * cosY,
  };

  const vel: Vec3 = {
    x: aimDir.x * horizontalSpeed * speedScale,
    y: verticalSpeed * speedScale,
    z: aimDir.z * horizontalSpeed * speedScale,
  };

  // up × aimDir 为球体左横向轴（正 spinRate 对应前滚上旋，经 Magnus cross(spin, vel) 产生向下弯坠）
  const spinAxis = crossV3({ x: 0, y: 1, z: 0 }, aimDir);
  const spin = scaleV3(spinAxis, spinRate);

  return {
    vel,
    spin,
    resolvedShotType,
    speed: Math.hypot(horizontalSpeed, verticalSpeed) * speedScale,
  };
}
