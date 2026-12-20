import * as THREE from 'three';
import { SWING_TIMING } from '../config/shotConfig';
import { PlayerState } from '../types/gameTypes';
import { BoneRigFrame, NormalizedCharacterAsset } from './gltfModelAdapter';

/** 角色局部躯干空间下的网球姿态目标集（+X右, +Y上, -Z面朝球网） */
export interface TennisPoseTarget {
  bodyTurnYaw: number;
  spine: [number, number, number];
  head: [number, number, number];
  leftLeg: [number, number, number];
  leftLowerLeg: [number, number, number];
  rightLeg: [number, number, number];
  rightLowerLeg: [number, number, number];
  rightUpperDir: [number, number, number];
  rightForeDir: [number, number, number];
  leftUpperDir: [number, number, number];
  leftForeDir: [number, number, number];
  paddleAxis: [number, number, number];
  paddleNormal: [number, number, number];
}

/** 可复用的零 GC 骨骼姿态平滑器状态（每个渲染器/展示台各持有一份） */
export interface TennisRigSolverState {
  initialized: boolean;
  bodyTurnYaw: number;
  euler: Record<string, [number, number, number]>;
  rUpper: THREE.Vector3;
  rFore: THREE.Vector3;
  lUpper: THREE.Vector3;
  lFore: THREE.Vector3;
  pAxis: THREE.Vector3;
  pNorm: THREE.Vector3;
}

export function createTennisRigSolverState(): TennisRigSolverState {
  return {
    initialized: false,
    bodyTurnYaw: 0,
    euler: {},
    rUpper: new THREE.Vector3(0.3, -0.78, -0.55).normalize(),
    rFore: new THREE.Vector3(-0.26, 0.16, -0.95).normalize(),
    lUpper: new THREE.Vector3(-0.36, -0.76, -0.54).normalize(),
    lFore: new THREE.Vector3(0.32, 0.16, -0.93).normalize(),
    pAxis: new THREE.Vector3(-0.14, 0.88, -0.45).normalize(),
    pNorm: new THREE.Vector3(0, 0.16, -0.98).normalize(),
  };
}

export function resetTennisRigSolverState(state: TennisRigSolverState): void {
  state.initialized = false;
  state.bodyTurnYaw = 0;
  for (const k of Object.keys(state.euler)) {
    delete state.euler[k];
  }
}

// 共享临时对象，避免渲染循环高频分配
const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const tmpQuatA = new THREE.Quaternion();
const tmpQuatB = new THREE.Quaternion();
const tmpQuatUpper = new THREE.Quaternion();
const tmpQuatForeStep = new THREE.Quaternion();
const tmpQuatForeTotal = new THREE.Quaternion();
const tmpQuatForeRel = new THREE.Quaternion();
const tmpQuatPaddle = new THREE.Quaternion();
const tmpQuatPaddleBack = new THREE.Quaternion();
const tmpQuatNatural = new THREE.Quaternion();
const tmpQuatWristRel = new THREE.Quaternion();
const tmpQuatTwist = new THREE.Quaternion();
const tmpQuatIdentity = new THREE.Quaternion();
const tmpVecA = new THREE.Vector3();
const tmpVecB = new THREE.Vector3();
const tmpVecC = new THREE.Vector3();
const tmpBasisX = new THREE.Vector3();
const tmpBasisY = new THREE.Vector3();
const tmpBasisZ = new THREE.Vector3();
const tmpMat4 = new THREE.Matrix4();

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpTriplet(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function sample3Vec(
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  p: number,
  midP = 0.42,
): [number, number, number] {
  if (p <= midP) {
    const u = Math.max(0, Math.min(1, p / Math.max(1e-4, midP)));
    return lerpTriplet(a, b, u);
  }
  const u = Math.max(0, Math.min(1, (p - midP) / Math.max(1e-4, 1 - midP)));
  return lerpTriplet(b, c, u);
}

function sample3Num(
  a: number,
  b: number,
  c: number,
  p: number,
  midP = 0.42,
): number {
  if (p <= midP) {
    const u = Math.max(0, Math.min(1, p / Math.max(1e-4, midP)));
    return lerpNum(a, b, u);
  }
  const u = Math.max(0, Math.min(1, (p - midP) / Math.max(1e-4, 1 - midP)));
  return lerpNum(b, c, u);
}

function safeSetFromUnitVectors(
  out: THREE.Quaternion,
  from: THREE.Vector3,
  to: THREE.Vector3,
): THREE.Quaternion {
  const dot = from.dot(to);
  if (dot < -0.999) {
    // 防止 180° 反向奇异点抖动：优先绕角色前进轴 -Z 偏转半圈
    tmpVecC.set(0, 0, -1);
    if (Math.abs(from.dot(tmpVecC)) > 0.9) {
      tmpVecC.set(1, 0, 0);
    }
    tmpVecC.crossVectors(from, tmpVecC).normalize();
    return out.setFromAxisAngle(tmpVecC, Math.PI);
  }
  return out.setFromUnitVectors(from, to);
}

function applyConjugatedQuat(
  frame: BoneRigFrame,
  qDeltaChar: THREE.Quaternion,
): void {
  tmpQuatB
    .copy(frame.restParentCharQuatInv)
    .multiply(qDeltaChar)
    .multiply(frame.restParentCharQuat)
    .multiply(frame.restLocalQuat);
  frame.bone.quaternion.copy(tmpQuatB);
}

/**
 * 求解单条双段手臂链（上臂 -> 前臂），直接将绑定姿态向量精准映射至目标网球方向，
 * 彻底消除 Mixamo / Tripo / 自绑骨架的 A-Pose 夹角差异，并返回前臂在躯干空间下的净四元数。
 */
function solveArmChain(
  upperFrame: BoneRigFrame | undefined,
  foreFrame: BoneRigFrame | undefined,
  targetUpperDir: THREE.Vector3,
  targetForeDir: THREE.Vector3,
  fallbackRestX: number,
  outForeTotal: THREE.Quaternion,
): boolean {
  if (!upperFrame) {
    outForeTotal.identity();
    return false;
  }
  const restUpper =
    upperFrame.restDirChar ??
    tmpVecA.set(fallbackRestX, -0.92, 0.04).normalize();
  const restFore = foreFrame?.restDirChar ?? restUpper;

  safeSetFromUnitVectors(tmpQuatUpper, restUpper, targetUpperDir);
  applyConjugatedQuat(upperFrame, tmpQuatUpper);

  if (foreFrame) {
    tmpVecB.copy(restFore).applyQuaternion(tmpQuatUpper).normalize();
    safeSetFromUnitVectors(tmpQuatForeStep, tmpVecB, targetForeDir);
    outForeTotal.copy(tmpQuatForeStep).multiply(tmpQuatUpper);
    tmpQuatForeRel.copy(tmpQuatUpper).invert().multiply(outForeTotal);
    applyConjugatedQuat(foreFrame, tmpQuatForeRel);
  } else {
    outForeTotal.copy(tmpQuatUpper);
  }
  return true;
}

/**
 * 依据网球/匹克球比赛实时状态生成协调的全身骨骼目标姿态：
 * - 严格区分正手（球在身体右侧：右转体+左臂指球+右侧低到高甩鞭+左肩高随挥）与
 *   反手（球在身体左侧：左转体+右臂横收左胯+左手扶拍+左侧迎前抽击+右前高展随挥）；
 * - 同步支持发球低手钟摆、高压奖杯式扣杀、切削/轻吊开面削球、奔跑摆臂与胜利欢呼。
 */
export function buildMatchTennisPoseTarget(
  player: PlayerState,
  isAirborne: boolean,
  speed: number,
  walkCycle: number,
  isHoverMecha: boolean,
): TennisPoseTarget {
  const isForehand = player.handSide === 'forehand';
  const s = Math.sin(walkCycle);
  const isRunning = speed > 0.25 && !isAirborne;

  // 默认运动准备姿（微屈膝分腿步、球拍置于右前胸外侧安全净空区，绝不削入大头盲盒头部/面部）
  const target: TennisPoseTarget = {
    bodyTurnYaw: 0,
    spine: [0.09, 0, 0],
    head: [-0.05, 0, 0],
    leftLeg: [0.2, 0, -0.07],
    leftLowerLeg: [-0.34, 0, 0],
    rightLeg: [0.2, 0, 0.07],
    rightLowerLeg: [-0.34, 0, 0],
    rightUpperDir: [0.54, -0.66, -0.52],
    rightForeDir: [0.32, 0.02, -0.95],
    leftUpperDir: [-0.46, -0.72, -0.52],
    leftForeDir: [-0.14, -0.06, -0.99],
    paddleAxis: [0.48, 0.62, -0.62],
    paddleNormal: [0.1, 0.16, -0.98],
  };

  if (player.phase === 'diving') {
    target.spine = [-0.18, 0, 0];
    target.head = [-0.46, 0, 0];
    target.leftLeg = [-0.32, 0, -0.08];
    target.leftLowerLeg = [-0.18, 0, 0];
    target.rightLeg = [-0.24, 0, 0.08];
    target.rightLowerLeg = [-0.28, 0, 0];
    // 鱼跃扑救时右臂向右前方充分展伸并略压低，拍面彻底避开仰起的 Q 版大头与双马尾
    target.rightUpperDir = [0.8, -0.32, -0.51];
    target.rightForeDir = [0.74, -0.24, -0.63];
    target.leftUpperDir = [-0.66, 0.04, -0.75];
    target.leftForeDir = [-0.58, 0.1, -0.81];
    target.paddleAxis = [0.68, -0.18, -0.71];
    target.paddleNormal = [0, 0.96, 0.28];
    return target;
  }

  if (player.phase === 'dive_recovery') {
    const t = Math.min(1, player.phaseElapsed / SWING_TIMING.diveRecoveryDuration);
    const k = 1 - t;
    target.leftLeg = [0.82 * k + 0.16 * t, 0, -0.07];
    target.rightLeg = [0.82 * k + 0.16 * t, 0, 0.07];
    target.leftLowerLeg = [-0.96 * k - 0.24 * t, 0, 0];
    target.rightLowerLeg = [-0.96 * k - 0.24 * t, 0, 0];
    return target;
  }

  if (player.phase === 'stagger') {
    const wob = Math.sin(player.phaseElapsed * 22);
    target.spine = [-0.22, wob * 0.14, wob * 0.1];
    target.head = [-0.08, 0, wob * 0.24];
    target.leftLeg = [0.24, 0, -0.14];
    target.rightLeg = [-0.18, 0, 0.14];
    target.rightUpperDir = [0.76, -0.22, -0.61];
    target.rightForeDir = [0.58, 0.24, -0.78];
    target.leftUpperDir = [-0.76, -0.22, -0.61];
    target.leftForeDir = [-0.58, 0.24, -0.78];
    return target;
  }

  // ---- 基础下肢与跑跳/情绪动作 ----
  if (isAirborne) {
    target.spine = [player.vel.y >= 0 ? -0.1 : 0.1, 0, 0];
    target.leftLeg = [0.58, 0, -0.08];
    target.leftLowerLeg = [-0.92, 0, 0];
    target.rightLeg = [0.34, 0, 0.08];
    target.rightLowerLeg = [-0.74, 0, 0];
    target.leftUpperDir = [-0.56, 0.24, -0.79];
    target.leftForeDir = [-0.36, 0.44, -0.82];
  } else if (player.phase === 'sliding') {
    target.spine = [0.16, 0, 0];
    target.leftLeg = [0.36, 0, -0.42];
    target.leftLowerLeg = [-0.52, 0, 0];
    target.rightLeg = [0.2, 0, 0.42];
    target.rightLowerLeg = [-0.36, 0, 0];
  } else if (isRunning) {
    const sprintBoost = player.isSprinting ? 1.15 : 1;
    const lKneeBend =
      -(0.22 + 0.84 * Math.pow(Math.max(0, Math.sin(walkCycle + 1.48)), 1.35));
    const rKneeBend =
      -(0.22 + 0.84 * Math.pow(Math.max(0, Math.sin(walkCycle + Math.PI + 1.48)), 1.35));
    const lArmS = -s;
    target.spine = [player.isSprinting ? 0.17 : 0.11, s * 0.16, -s * 0.03];
    target.head = [-0.07, -s * 0.1, 0];
    target.leftLeg = [0.06 + s * 0.72 * sprintBoost, 0, -0.05];
    target.leftLowerLeg = [lKneeBend, 0, 0];
    target.rightLeg = [0.06 - s * 0.72 * sprintBoost, 0, 0.05];
    target.rightLowerLeg = [rKneeBend, 0, 0];
    // 实战奔跑持拍：右手稳托球拍于右前外侧随步频自然微摆，左手严格按 90° 真人屈肘前后摆臂
    target.rightUpperDir = [0.46, -0.7 + s * 0.05, -0.52 - s * 0.12];
    target.rightForeDir = [0.3, -0.02 + s * 0.1, -0.94];
    target.paddleAxis = [0.44, 0.56, -0.7];
    target.paddleNormal = [0.14, 0.14, -0.98];
    target.leftUpperDir = [-0.28, -0.82, -0.48 * lArmS - 0.1];
    target.leftForeDir = [-0.14 + lArmS * 0.04, -0.04 + lArmS * 0.46, -0.86];
  } else if (player.emoteKind === 'win') {
    // 得分原地欢快小舞步与胜利摆拍（轻快交替踏步 + 欢脱挥拍，右臂保持宽外展净空 0 穿模）
    const groove = Math.sin(walkCycle * 1.9);
    const wave = Math.sin(walkCycle * 2.2) * 0.14;
    target.bodyTurnYaw = groove * 0.18;
    target.spine = [-0.08, groove * 0.08, 0];
    target.head = [-0.05, -groove * 0.1, 0];
    target.leftLeg = [0.22 + Math.max(0, groove) * 0.3, 0, -0.11];
    target.leftLowerLeg = [-0.36 - Math.max(0, groove) * 0.36, 0, 0];
    target.rightLeg = [0.22 + Math.max(0, -groove) * 0.3, 0, 0.11];
    target.rightLowerLeg = [-0.36 - Math.max(0, -groove) * 0.36, 0, 0];
    target.rightUpperDir = [0.88 + wave * 0.1, 0.48, -0.26];
    target.rightForeDir = [0.82 + wave * 0.12, 0.56, -0.28];
    target.paddleAxis = [0.76 + wave * 0.12, 0.65, -0.26];
    target.paddleNormal = [0, 0.12, -0.99];
    target.leftUpperDir = [-0.88 - wave * 0.1, 0.48, -0.26];
    target.leftForeDir = [-0.82 - wave * 0.12, 0.56, -0.28];
  } else if (player.emoteKind === 'lose') {
    target.spine = [0.24, 0, 0];
    target.head = [0.28, Math.sin(walkCycle) * 0.22, 0];
    target.rightUpperDir = [0.5, -0.82, -0.26];
    target.rightForeDir = [0.46, -0.74, -0.49];
    target.paddleAxis = [0.42, -0.66, -0.62];
    target.paddleNormal = [0.85, 0.12, -0.5];
    target.leftUpperDir = [-0.32, -0.92, -0.22];
    target.leftForeDir = [-0.24, -0.86, -0.42];
  } else if (player.phase === 'serve_ready') {
    // 匹克球标准发球准备姿：微侧身、左手前托来球、右手轻放右后侧准备低手发球
    const breath = Math.sin(walkCycle) * 0.03;
    target.bodyTurnYaw = -0.34;
    target.spine = [0.12 + breath, -0.18, 0];
    target.head = [-0.04, 0.44, 0];
    target.rightUpperDir = [0.48, -0.82, 0.3];
    target.rightForeDir = [0.44, -0.62, 0.65];
    target.paddleAxis = [0.34, -0.32, 0.88];
    target.paddleNormal = [0.06, 0.25, -0.96];
    target.leftUpperDir = [-0.18, -0.46, -0.87];
    target.leftForeDir = [0.14, -0.12, -0.98];
  } else {
    // 原地弹性准备步（球拍在右前安全区随呼吸微幅起伏）
    const breath = Math.sin(walkCycle) * 0.04;
    target.spine = [0.09 + breath * 0.5, 0, 0];
    target.rightForeDir = [0.32, 0.02 + breath, -0.95];
    target.leftForeDir = [-0.14, -0.06 + breath, -0.99];
  }

  // ---- 网球/匹克球级蓄力引拍 -> 迎前鞭打 -> 随挥收拍 ----
  const isServeSwing = player.lockedIsServe || player.activeShotType === 'serve';
  const isSmashPose =
    player.activeShotType === 'smash' ||
    (isAirborne &&
      (player.phase === 'charging' ||
        player.phase === 'overdrive_windup' ||
        player.phase === 'windup' ||
        player.activeShotType === 'overdrive'));
  const isSlicePose =
    player.activeShotType === 'curve' ||
    player.activeShotType === 'dink' ||
    (player.phase === 'charging' &&
      (player.chargeButton === 'curve' || player.chargeButton === 'right'));

  if (player.phase === 'charging' || player.phase === 'overdrive_windup') {
    const c = player.phase === 'overdrive_windup' ? 1 : player.chargeRatio;
    // 蓄力膝盖微蹲蓄能
    if (!isAirborne && !isRunning) {
      target.leftLeg = [0.28 + c * 0.08, 0, -0.1];
      target.leftLowerLeg = [-0.46 - c * 0.12, 0, 0];
      target.rightLeg = [0.28 + c * 0.08, 0, 0.1];
      target.rightLowerLeg = [-0.46 - c * 0.12, 0, 0];
    }

    if (isSmashPose) {
      // 奖杯式高压扣杀引拍：侧身仰胸、左手高指来球、右臂高举拍头落于脑后
      target.bodyTurnYaw = -0.52;
      target.spine = [-0.14, -0.34, 0];
      target.head = [-0.24, 0.68, 0];
      target.rightUpperDir = [0.54, 0.74, 0.4];
      target.rightForeDir = [0.14, 0.52, 0.84];
      target.paddleAxis = [0.08, 0.24, 0.97];
      target.paddleNormal = [0.32, 0.18, -0.93];
      target.leftUpperDir = [-0.26, 0.78, -0.57];
      target.leftForeDir = [-0.16, 0.88, -0.45];
    } else if (isServeSwing) {
      // 低手发球后摆蓄力
      target.bodyTurnYaw = -0.42 - c * 0.16;
      target.spine = [0.14, -0.22 - c * 0.16, 0];
      target.head = [-0.04, 0.54 + c * 0.24, 0];
      target.rightUpperDir = [0.42, -0.76, 0.48 + c * 0.22];
      target.rightForeDir = [0.36, -0.52, 0.76 + c * 0.14];
      target.paddleAxis = [0.28, -0.22, 0.93];
      target.paddleNormal = [0.05, 0.24, -0.97];
      target.leftUpperDir = [-0.18, -0.42, -0.89];
      target.leftForeDir = [0.12, -0.08, -0.98];
    } else if (isForehand) {
      // 正手（球在身体右侧）：全身右转体（单元转身带动引拍，大臂保持在胸廓平面前方不反折）+ 左臂直指球网平衡
      target.bodyTurnYaw = -(0.42 + c * 0.22);
      target.spine = [0.12 + c * 0.05, -(0.24 + c * 0.22), 0];
      target.head = [-0.04, 0.56 + c * 0.34, 0];
      const backLift = isSlicePose ? 0.24 : -0.28 - c * 0.06;
      // 胸廓已右转 ~63°，躯干局部 (+X, -Z) 在世界空间恰好直指身体右外侧并向后舒展引拍
      target.rightUpperDir = [0.58 + c * 0.14, backLift, -0.74 + c * 0.24];
      target.rightForeDir = [0.76 + c * 0.08, isSlicePose ? 0.34 : -0.08, -0.62 + c * 0.32];
      target.paddleAxis = [0.68, isSlicePose ? 0.72 : 0.52, -0.32 + c * 0.45];
      target.paddleNormal = [0.22, isSlicePose ? 0.48 : 0.12, -0.96];
      // 左臂在右转胸廓下朝 (-X, -Z) 伸展，在世界空间笔直指向来球方向
      target.leftUpperDir = [-0.8, -0.14, -0.58];
      target.leftForeDir = [-0.84, 0.14, -0.52];
    } else {
      // 反手（球在身体左侧）：全身左转体（右肩朝网）+ 右臂前伸横收至身前左侧净空区 + 左臂外展平衡，零胸腔/头/左手穿模
      target.bodyTurnYaw = 0.46 + c * 0.24;
      target.spine = [0.12 + c * 0.05, 0.26 + c * 0.24, 0];
      target.head = [-0.04, -(0.62 + c * 0.36), 0];
      target.rightUpperDir = [0.22, isSlicePose ? -0.22 : -0.42, -0.88];
      target.rightForeDir = [-0.22, isSlicePose ? 0.06 : -0.22, -0.95];
      target.paddleAxis = [-0.42, isSlicePose ? 0.32 : 0.1, -0.9];
      target.paddleNormal = [-0.24, isSlicePose ? 0.48 : 0.14, -0.95];
      target.leftUpperDir = [-0.78, -0.48, -0.4];
      target.leftForeDir = [-0.72, -0.22, -0.66];
    }
  } else if (player.phase === 'windup') {
    const t = Math.min(1, player.phaseElapsed / SWING_TIMING.windupDuration);
    if (isSmashPose) {
      target.bodyTurnYaw = lerpNum(-0.52, -0.32, t);
      target.spine = [lerpNum(-0.14, -0.18, t), lerpNum(-0.34, -0.2, t), 0];
      target.head = [-0.22, lerpNum(0.68, 0.42, t), 0];
      target.rightUpperDir = lerpTriplet([0.54, 0.74, 0.4], [0.36, 0.88, 0.12], t);
      target.rightForeDir = lerpTriplet([0.14, 0.52, 0.84], [0.12, 0.86, 0.48], t);
      target.paddleAxis = lerpTriplet([0.08, 0.24, 0.97], [0.06, 0.84, 0.54], t);
      target.paddleNormal = [0.15, 0.08, -0.98];
      target.leftUpperDir = lerpTriplet([-0.26, 0.78, -0.57], [-0.42, 0.24, -0.88], t);
      target.leftForeDir = lerpTriplet([-0.16, 0.88, -0.45], [-0.36, -0.04, -0.93], t);
    } else if (isServeSwing) {
      target.bodyTurnYaw = lerpNum(-0.56, -0.4, t);
      target.spine = [0.14, lerpNum(-0.36, -0.24, t), 0];
      target.head = [-0.04, lerpNum(0.72, 0.52, t), 0];
      target.rightUpperDir = [0.38, -0.82, 0.44];
      target.rightForeDir = [0.32, -0.64, 0.7];
      target.paddleAxis = [0.24, -0.4, 0.88];
      target.paddleNormal = [0.04, 0.22, -0.97];
      target.leftUpperDir = [-0.22, -0.44, -0.87];
      target.leftForeDir = [0.06, -0.1, -0.99];
    } else if (isForehand) {
      // 正手掉拍头蓄鞭（slot drop）并启动蹬地转髋
      target.bodyTurnYaw = lerpNum(-0.62, -0.42, t);
      target.spine = [0.14, lerpNum(-0.44, -0.32, t), 0];
      target.head = [-0.04, lerpNum(0.86, 0.64, t), 0];
      target.rightUpperDir = lerpTriplet(
        [0.7, isSlicePose ? 0.24 : -0.34, -0.52],
        [0.68, isSlicePose ? 0.16 : -0.42, -0.58],
        t,
      );
      target.rightForeDir = lerpTriplet(
        [0.82, isSlicePose ? 0.34 : -0.16, -0.34],
        [0.78, isSlicePose ? 0.22 : -0.28, -0.48],
        t,
      );
      target.paddleAxis = lerpTriplet(
        [0.72, isSlicePose ? 0.72 : 0.42, 0.1],
        [0.78, isSlicePose ? 0.64 : 0.16, -0.1],
        t,
      );
      target.paddleNormal = [0.14, isSlicePose ? 0.48 : 0.1, -0.98];
      target.leftUpperDir = [-0.76, -0.22, -0.61];
      target.leftForeDir = [-0.72, 0.08, -0.69];
    } else {
      // 反手左前蓄鞭并向前脚压重心（保持右臂与拍面位于胸前与左臂之外，彻底零穿胸/零穿左手）
      target.bodyTurnYaw = lerpNum(0.68, 0.52, t);
      target.spine = [0.14, lerpNum(0.48, 0.38, t), 0];
      target.head = [-0.04, lerpNum(-0.94, -0.76, t), 0];
      target.rightUpperDir = lerpTriplet(
        [0.22, isSlicePose ? -0.22 : -0.42, -0.88],
        [0.2, isSlicePose ? -0.18 : -0.42, -0.89],
        t,
      );
      target.rightForeDir = lerpTriplet(
        [-0.22, isSlicePose ? 0.06 : -0.22, -0.95],
        [-0.24, isSlicePose ? 0.04 : -0.24, -0.94],
        t,
      );
      target.paddleAxis = lerpTriplet(
        [-0.42, isSlicePose ? 0.32 : 0.1, -0.9],
        [-0.44, isSlicePose ? 0.28 : 0.06, -0.9],
        t,
      );
      target.paddleNormal = [-0.18, isSlicePose ? 0.48 : 0.12, -0.97];
      target.leftUpperDir = [-0.78, -0.46, -0.42];
      target.leftForeDir = [-0.72, -0.18, -0.67];
    }
  } else if (player.phase === 'active') {
    const t = Math.min(1, player.phaseElapsed / SWING_TIMING.activeDuration);
    // 鞭打速度曲线：前半拍迅猛加速至甜点击球，后半拍舒展随挥
    const p = 1 - Math.pow(1 - t, 2.2);

    if (isSmashPose) {
      target.bodyTurnYaw = sample3Num(-0.32, 0.08, 0.32, p, 0.4);
      target.spine = [
        sample3Num(-0.18, 0.08, 0.26, p, 0.4),
        sample3Num(-0.2, 0.14, 0.38, p, 0.4),
        0,
      ];
      target.head = [sample3Num(-0.22, -0.06, 0.06, p, 0.4), -target.bodyTurnYaw * 0.75, 0];
      target.rightUpperDir = sample3Vec(
        [0.44, 0.84, 0.14],
        [0.34, 0.86, -0.38],
        [0.14, -0.42, -0.9],
        p,
        0.38,
      );
      target.rightForeDir = sample3Vec(
        [0.24, 0.82, 0.5],
        [0.24, 0.82, -0.52],
        [-0.14, -0.38, -0.91],
        p,
        0.38,
      );
      target.paddleAxis = sample3Vec(
        [0.18, 0.82, 0.54],
        [0.18, 0.74, -0.65],
        [-0.18, -0.42, -0.89],
        p,
        0.38,
      );
      target.paddleNormal = sample3Vec(
        [0.15, 0.08, -0.98],
        [0, -0.34, -0.94],
        [-0.4, -0.62, -0.67],
        p,
        0.38,
      );
      target.leftUpperDir = sample3Vec(
        [-0.42, 0.24, -0.88],
        [-0.58, -0.48, 0.65],
        [-0.62, -0.64, 0.45],
        p,
        0.4,
      );
      target.leftForeDir = sample3Vec(
        [-0.36, -0.04, -0.93],
        [-0.32, -0.18, -0.93],
        [-0.32, -0.26, -0.91],
        p,
        0.4,
      );
    } else if (isServeSwing) {
      // 标准匹克球低手发球钟摆扫击（从右下方摆过腰前至右前低中位净空随挥，彻底避开 Q 版大头与双马尾）
      target.bodyTurnYaw = sample3Num(-0.4, -0.04, 0.2, p, 0.42);
      target.spine = [0.12, sample3Num(-0.24, 0.04, 0.22, p, 0.42), 0];
      target.head = [-0.04, sample3Num(0.52, 0, -0.34, p, 0.42), 0];
      target.rightUpperDir = sample3Vec(
        [0.48, -0.78, 0.39],
        [0.44, -0.58, -0.69],
        [0.44, -0.16, -0.88],
        p,
        0.42,
      );
      target.rightForeDir = sample3Vec(
        [0.42, -0.62, 0.66],
        [0.36, -0.32, -0.88],
        [0.38, -0.02, -0.92],
        p,
        0.42,
      );
      target.paddleAxis = sample3Vec(
        [0.32, -0.4, 0.86],
        [0.38, -0.18, -0.91],
        [0.46, 0.06, -0.88],
        p,
        0.42,
      );
      target.paddleNormal = sample3Vec(
        [0.04, 0.22, -0.97],
        [0.02, 0.28, -0.96],
        [-0.28, 0.14, -0.95],
        p,
        0.42,
      );
      target.leftUpperDir = [-0.46, -0.62, 0.63];
      target.leftForeDir = [-0.3, -0.18, -0.94];
    } else if (isForehand) {
      if (isSlicePose) {
        // 正手削球/轻吊：右侧高位切下至右前外侧开面收拍，全程保持大头净空
        target.bodyTurnYaw = sample3Num(-0.48, -0.08, 0.14, p, 0.44);
        target.spine = [0.14, sample3Num(-0.34, 0.04, 0.18, p, 0.44), 0];
        target.head = [-0.04, sample3Num(0.7, 0.02, -0.26, p, 0.44), 0];
        target.rightUpperDir = sample3Vec(
          [0.82, 0.1, 0.22],
          [0.64, -0.28, -0.71],
          [0.38, -0.22, -0.9],
          p,
          0.44,
        );
        target.rightForeDir = sample3Vec(
          [0.78, 0.18, 0.44],
          [0.54, -0.18, -0.82],
          [0.22, -0.14, -0.96],
          p,
          0.44,
        );
        target.paddleAxis = sample3Vec(
          [0.74, 0.48, 0.34],
          [0.76, 0.08, -0.64],
          [0.48, 0.08, -0.87],
          p,
          0.44,
        );
        target.paddleNormal = sample3Vec(
          [0.12, 0.52, -0.84],
          [0.04, 0.56, -0.83],
          [-0.1, 0.68, -0.73],
          p,
          0.44,
        );
      } else {
        // 正手标准抽击/高吊：右侧低到高爆发鞭打 -> 拍面方正迎球 -> 雨刷式前外上方高随挥（全程绕开 Q 版大头与双马尾）
        const lobLift = player.activeShotType === 'lob' ? 0.18 : 0;
        target.bodyTurnYaw = sample3Num(-0.56, -0.05, 0.26, p, 0.42);
        target.spine = [
          sample3Num(0.14, 0.08, 0.02, p, 0.42),
          sample3Num(-0.42, 0.08, 0.34, p, 0.42),
          0,
        ];
        target.head = [-0.04, sample3Num(0.84, -0.02, -0.5, p, 0.42), 0];
        target.rightUpperDir = sample3Vec(
          [0.74, -0.4, -0.54],
          [0.68, -0.28 + lobLift * 0.3, -0.68],
          [0.52, -0.08 + lobLift * 0.32, -0.85],
          p,
          0.42,
        );
        target.rightForeDir = sample3Vec(
          [0.82, -0.26, -0.44],
          [0.6, -0.08 + lobLift * 0.35, -0.79],
          [0.34, -0.02 + lobLift * 0.32, -0.94],
          p,
          0.42,
        );
        target.paddleAxis = sample3Vec(
          [0.8, 0.14, -0.14],
          [0.76, 0.18 + lobLift * 0.35, -0.62],
          [0.28, 0.04 + lobLift * 0.28, -0.96],
          p,
          0.42,
        );
        target.paddleNormal = sample3Vec(
          [0.14, 0.08, -0.98],
          [0.04, 0.14 + lobLift, -0.99],
          [-0.48, -0.16, -0.86],
          p,
          0.42,
        );
      }
      // 非持拍左手自然收拢于左肋前产生转髋扭矩
      target.leftUpperDir = sample3Vec(
        [-0.54, -0.2, -0.82],
        [-0.52, -0.62, 0.58],
        [-0.58, -0.66, 0.48],
        p,
        0.44,
      );
      target.leftForeDir = sample3Vec(
        [-0.36, 0.08, -0.93],
        [-0.28, -0.1, -0.95],
        [-0.24, -0.12, -0.96],
        p,
        0.44,
      );
    } else {
      // 反手（球在身体左侧）：左侧迎前向外展臂抽击 -> 高展收拍至右前上方 + 左臂后展平衡
      if (isSlicePose) {
        target.bodyTurnYaw = sample3Num(0.56, 0.22, -0.06, p, 0.44);
        target.spine = [0.14, sample3Num(0.42, 0.1, -0.12, p, 0.44), 0];
        target.head = [-0.04, sample3Num(-0.82, -0.26, 0.14, p, 0.44), 0];
        target.rightUpperDir = sample3Vec(
          [0.14, -0.12, -0.98],
          [0.12, -0.24, -0.96],
          [0.52, -0.14, -0.84],
          p,
          0.44,
        );
        target.rightForeDir = sample3Vec(
          [-0.34, 0.14, -0.93],
          [-0.1, -0.08, -0.99],
          [0.6, -0.06, -0.8],
          p,
          0.44,
        );
        target.paddleAxis = sample3Vec(
          [-0.48, 0.52, -0.71],
          [-0.48, 0.18, -0.86],
          [0.52, 0.24, -0.82],
          p,
          0.44,
        );
        target.paddleNormal = sample3Vec(
          [-0.16, 0.52, -0.84],
          [-0.04, 0.56, -0.83],
          [0.14, 0.68, -0.72],
          p,
          0.44,
        );
      } else {
        const lobLift = player.activeShotType === 'lob' ? 0.18 : 0;
        target.bodyTurnYaw = sample3Num(0.64, 0.18, -0.22, p, 0.42);
        target.spine = [
          sample3Num(0.14, 0.08, 0.02, p, 0.42),
          sample3Num(0.46, 0.06, -0.24, p, 0.42),
          0,
        ];
        target.head = [-0.04, sample3Num(-0.92, -0.22, 0.4, p, 0.42), 0];
        target.rightUpperDir = sample3Vec(
          [0.2, -0.4, -0.89],
          [0.26, -0.34 + lobLift * 0.28, -0.9],
          [0.82, 0.28 + lobLift * 0.45, -0.5],
          p,
          0.42,
        );
        target.rightForeDir = sample3Vec(
          [-0.24, -0.24, -0.94],
          [0.1, -0.14 + lobLift * 0.3, -0.98],
          [0.86, 0.34 + lobLift * 0.45, -0.38],
          p,
          0.42,
        );
        target.paddleAxis = sample3Vec(
          [-0.42, 0.08, -0.9],
          [-0.28, -0.02 + lobLift * 0.3, -0.96],
          [0.8, 0.46, -0.38],
          p,
          0.42,
        );
        target.paddleNormal = sample3Vec(
          [-0.18, 0.12, -0.97],
          [-0.04, 0.14 + lobLift, -0.99],
          [0.34, 0.2, -0.92],
          p,
          0.42,
        );
      }
      // 经典网球单反左手向后展臂平衡，轮廓舒展优雅
      target.leftUpperDir = sample3Vec(
        [-0.64, -0.46, -0.61],
        [-0.64, -0.32, 0.7],
        [-0.74, -0.18, 0.65],
        p,
        0.42,
      );
      target.leftForeDir = sample3Vec(
        [-0.44, -0.16, -0.88],
        [-0.54, -0.14, 0.83],
        [-0.68, 0.04, 0.73],
        p,
        0.42,
      );
    }
  } else if (player.phase === 'recovery') {
    const t = Math.min(1, player.phaseElapsed / SWING_TIMING.recoveryDuration);
    const isOverdriveFinish = player.activeShotType === 'overdrive';
    // 大招随挥采用更饱满舒展的二段缓动（先延伸满幅随挥，再优雅回位），普通挥拍利落回位
    const ease = isOverdriveFinish
      ? Math.pow(Math.max(0, (t - 0.22) / 0.78), 1.35)
      : 1 - (1 - t) * (1 - t);
    if (isForehand) {
      target.bodyTurnYaw = lerpNum(isOverdriveFinish ? 0.42 : 0.24, 0, ease);
      target.spine = [
        lerpNum(isOverdriveFinish ? -0.02 : 0.03, 0.09, ease),
        lerpNum(isOverdriveFinish ? 0.46 : 0.32, 0, ease),
        0,
      ];
      target.head = [-0.04, lerpNum(isOverdriveFinish ? -0.58 : -0.46, 0, ease), 0];
      target.rightUpperDir = lerpTriplet(
        isOverdriveFinish ? [0.64, 0.08, -0.76] : [0.58, -0.14, -0.8],
        target.rightUpperDir,
        ease,
      );
      target.rightForeDir = lerpTriplet(
        isOverdriveFinish ? [0.46, 0.24, -0.85] : [0.42, -0.06, -0.91],
        target.rightForeDir,
        ease,
      );
      target.paddleAxis = lerpTriplet(
        isOverdriveFinish ? [0.4, 0.48, -0.78] : [0.38, 0.16, -0.91],
        target.paddleAxis,
        ease,
      );
      target.paddleNormal = lerpTriplet([-0.48, -0.16, -0.86], target.paddleNormal, ease);
      target.leftUpperDir = lerpTriplet([-0.56, -0.66, 0.44], target.leftUpperDir, ease);
      target.leftForeDir = lerpTriplet([-0.24, -0.1, -0.96], target.leftForeDir, ease);
    } else {
      target.bodyTurnYaw = lerpNum(-0.2, 0, ease);
      target.spine = [
        lerpNum(0.03, 0.09, ease),
        lerpNum(-0.22, 0, ease),
        0,
      ];
      target.head = [-0.04, lerpNum(0.36, 0, ease), 0];
      target.rightUpperDir = lerpTriplet([0.82, 0.28, -0.5], target.rightUpperDir, ease);
      target.rightForeDir = lerpTriplet([0.86, 0.34, -0.38], target.rightForeDir, ease);
      target.paddleAxis = lerpTriplet([0.8, 0.46, -0.38], target.paddleAxis, ease);
      target.paddleNormal = lerpTriplet([0.3, 0.2, -0.93], target.paddleNormal, ease);
      target.leftUpperDir = lerpTriplet([-0.7, -0.22, 0.68], target.leftUpperDir, ease);
      target.leftForeDir = lerpTriplet([-0.64, 0, 0.77], target.leftForeDir, ease);
    }
  }

  // 悬浮机甲在非挥拍冲刺时微掠左臂与压低目镜，强化磁浮飞行张力
  if (isHoverMecha) {
    const isSwingingNow =
      player.phase === 'charging' ||
      player.phase === 'overdrive_windup' ||
      player.phase === 'windup' ||
      player.phase === 'active';
    if (!isSwingingNow && player.emoteKind !== 'win') {
      const jetSweep = Math.min(0.45, speed * 0.09);
      target.leftUpperDir = [-0.52, -0.62, -0.42 + jetSweep * 1.1];
      target.leftForeDir = [-0.42, -0.34, -0.64 + jetSweep * 1.2];
      target.head[0] -= jetSweep * 0.2;
      target.head[1] = -player.vel.x * 0.045;
    }
  }

  return target;
}

/**
 * 选角界面 / 图鉴 3D 旋转互动展示台专用持拍姿态（含自然呼吸、轻微环顾与点击挥拍表演）
 */
/** 赛前 3D 球员通道跑步进场统一标准步频（供姿态求解器与垂直腾空起伏完全锁频同步） */
export const TUNNEL_RUN_CADENCE = 8.8;

/** 计算真人奔跑周期内单腿膝关节屈伸角（中摆折叠离地、落地微屈缓冲、蹬伸顺畅自然） */
function computeRunnerKneeFlex(phaseRad: number): number {
  const swingTuck = Math.max(0, Math.sin(phaseRad + 1.48));
  return -(0.24 + 0.88 * Math.pow(swingTuck, 1.35));
}

/** 赛前 3D 球员通道跑步进场专属骨骼动态（严格遵循真人生物力学：90° 自然屈肘前后反相摆臂、肩髋反扭、中摆折膝、手拍一体顺滑奔跑） */
export function buildTunnelRunPoseTarget(
  animTime: number,
  isHoverMecha: boolean,
): TennisPoseTarget {
  const phase = animTime * TUNNEL_RUN_CADENCE;
  const s = Math.sin(phase);
  if (isHoverMecha) {
    return {
      bodyTurnYaw: Math.sin(animTime * 3.2) * 0.08,
      spine: [0.22, Math.sin(animTime * 3.2) * 0.06, 0],
      head: [-0.14, 0, 0],
      leftLeg: [0.1, 0, -0.05],
      leftLowerLeg: [-0.2, 0, 0],
      rightLeg: [0.1, 0, 0.05],
      rightLowerLeg: [-0.2, 0, 0],
      rightUpperDir: [0.42, -0.78, -0.45],
      rightForeDir: [0.24, -0.18, -0.95],
      leftUpperDir: [-0.42, -0.78, -0.45],
      leftForeDir: [-0.24, -0.18, -0.95],
      paddleAxis: [0.2, 0.14, -0.97],
      paddleNormal: [0.94, 0.12, -0.32],
    };
  }
  // rS=+1 表示左腿前迈、右臂前摆（前臂自然上抬至胸前）；rS=-1 表示右臂后拉（前臂顺势落至胯侧），肘角恒定在 95° 左右！
  const rS = s;
  const lS = -s;
  return {
    bodyTurnYaw: -s * 0.07,
    spine: [0.16 + 0.03 * s * s, s * 0.19, -s * 0.035],
    head: [-0.11, -s * 0.12, s * 0.025],
    leftLeg: [0.08 + s * 0.68, 0, -0.04],
    leftLowerLeg: [computeRunnerKneeFlex(phase), 0, 0],
    rightLeg: [0.08 - s * 0.68, 0, 0.04],
    rightLowerLeg: [computeRunnerKneeFlex(phase + Math.PI), 0, 0],
    // 右臂：自然贴近躯干外侧，大臂前后大幅摆动、前臂保持 ~96° 屈肘随前摆上扬/后摆下垂
    rightUpperDir: [0.25, -0.84, -0.54 * rS - 0.06],
    rightForeDir: [0.1 - rS * 0.04, -0.06 + rS * 0.54, -0.84],
    // 左臂：完全镜像真人跑步摆臂，与右臂/双腿精准反相协调
    leftUpperDir: [-0.25, -0.84, -0.54 * lS - 0.06],
    leftForeDir: [-0.1 + lS * 0.04, -0.06 + lS * 0.54, -0.84],
    // 球拍严格保持真人自然握手式放松腕角（始终相对前臂自然前上倾 ~47°，零折腕畸变、零刮头，随摆臂顺风律动）
    paddleAxis: [0.22 - rS * 0.01, 0.62 + rS * 0.36, -0.66 + rS * 0.36],
    paddleNormal: [0.94, 0.08, -0.32],
  };
}

export function buildShowcaseTennisPoseTarget(
  timeSec: number,
  flourish: { side: 'forehand' | 'backhand'; progress: number } | null,
  isHoverMecha: boolean,
): TennisPoseTarget {
  const breath = Math.sin(timeSec * 2.4);
  const glance = Math.sin(timeSec * 0.9) * 0.08;

  // 帅气自然握手式持拍站姿：球拍清晰立于身体右前方（不遮挡角色五官与球衣，手腕零别扭弯折），方便 360° 观赏
  const base: TennisPoseTarget = {
    bodyTurnYaw: 0,
    spine: [0.03 + breath * 0.018, -0.14, 0],
    head: [-0.03 + breath * 0.012, 0.14 + glance, 0],
    leftLeg: [0.1, 0, -0.06],
    leftLowerLeg: [-0.16, 0, 0],
    rightLeg: [0.08, 0, 0.06],
    rightLowerLeg: [-0.14, 0, 0],
    rightUpperDir: [0.42, -0.74 + breath * 0.02, -0.52],
    rightForeDir: [0.22, 0.14 + breath * 0.025, -0.96],
    leftUpperDir: [-0.44, -0.82, -0.34],
    leftForeDir: [-0.22, -0.44 + breath * 0.02, -0.87],
    paddleAxis: [0.18, 0.94, -0.28],
    paddleNormal: [-0.42, 0.06, -0.9],
  };

  if (isHoverMecha) {
    base.rightUpperDir = [0.46, -0.7, -0.54];
    base.rightForeDir = [0.28, 0.1, -0.95];
    base.paddleAxis = [0.2, 0.93, -0.3];
    base.paddleNormal = [-0.36, 0.06, -0.93];
    base.leftUpperDir = [-0.48, -0.68, -0.55];
    base.leftForeDir = [-0.32, -0.32, -0.89];
  }

  if (!flourish || flourish.progress <= 0 || flourish.progress >= 1) {
    return base;
  }

  // 点击交互表演：0..0.28 引拍 -> 0.28..0.72 帅气正/反手挥拍 -> 0.72..1.0 优雅收拍回展示姿
  const p = flourish.progress;
  const fakePlayer = {
    pos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    facingDir: { x: 0, y: 0, z: -1 },
    aimDir: { x: 0, y: 0, z: -1 },
    stamina: 100,
    isSprinting: false,
    phase: p < 0.28 ? 'charging' : p < 0.72 ? 'active' : 'recovery',
    phaseElapsed:
      p < 0.28
        ? (p / 0.28) * 0.35
        : p < 0.72
          ? ((p - 0.28) / 0.44) * SWING_TIMING.activeDuration
          : ((p - 0.72) / 0.28) * SWING_TIMING.recoveryDuration,
    chargeButton: 'left',
    chargeTime: 0.3,
    chargeRatio: p < 0.28 ? Math.min(1, p / 0.28) : 1,
    lockedAim: { x: 0, y: 0, z: -1 },
    lockedChargeRatio: 0.85,
    lockedShotButton: 'left',
    lockedIsServe: false,
    hasHitInCurrentSwing: false,
    isScrambleSwing: false,
    handSide: flourish.side,
    activeShotType: 'drive',
  } as PlayerState;

  const swingPose = buildMatchTennisPoseTarget(
    fakePlayer,
    false,
    0,
    timeSec * 3.5,
    isHoverMecha,
  );

  // 首尾平滑过渡回展示站姿
  const env =
    p < 0.12 ? p / 0.12 : p > 0.82 ? Math.max(0, (1 - p) / 0.18) : 1;
  return {
    bodyTurnYaw: lerpNum(base.bodyTurnYaw, swingPose.bodyTurnYaw, env),
    spine: lerpTriplet(base.spine, swingPose.spine, env),
    head: lerpTriplet(base.head, swingPose.head, env),
    leftLeg: lerpTriplet(base.leftLeg, swingPose.leftLeg, env),
    leftLowerLeg: lerpTriplet(base.leftLowerLeg, swingPose.leftLowerLeg, env),
    rightLeg: lerpTriplet(base.rightLeg, swingPose.rightLeg, env),
    rightLowerLeg: lerpTriplet(base.rightLowerLeg, swingPose.rightLowerLeg, env),
    rightUpperDir: lerpTriplet(base.rightUpperDir, swingPose.rightUpperDir, env),
    rightForeDir: lerpTriplet(base.rightForeDir, swingPose.rightForeDir, env),
    leftUpperDir: lerpTriplet(base.leftUpperDir, swingPose.leftUpperDir, env),
    leftForeDir: lerpTriplet(base.leftForeDir, swingPose.leftForeDir, env),
    paddleAxis: lerpTriplet(base.paddleAxis, swingPose.paddleAxis, env),
    paddleNormal: lerpTriplet(base.paddleNormal, swingPose.paddleNormal, env),
  };
}

/**
 * 将 TennisPoseTarget 平滑求解并写入角色骨骼与右手掌心球拍挂点（handPaddleMount），
 * 返回平滑后的全身转体偏航角（bodyTurnYaw）供外层角色容器应用。
 */
export function applyTennisPoseToAsset(
  asset: NormalizedCharacterAsset,
  target: TennisPoseTarget,
  state: TennisRigSolverState,
  dt: number,
  handPaddleMount: THREE.Group | null,
  fastResponse = false,
): number {
  const frames = asset.rigFrames;
  const blend = !state.initialized
    ? 1
    : Math.min(1, Math.max(0.2, dt * (fastResponse ? 26 : 16)));
  state.initialized = true;

  state.bodyTurnYaw += (target.bodyTurnYaw - state.bodyTurnYaw) * blend;

  const applyEulerBone = (
    key: keyof NormalizedCharacterAsset['bones'],
    val: [number, number, number],
  ): void => {
    const frame = frames?.[key];
    const bone = frame?.bone ?? asset.bones[key];
    if (!bone) return;
    let cur = state.euler[key];
    if (!cur) {
      cur = [val[0], val[1], val[2]];
      state.euler[key] = cur;
    } else {
      cur[0] += (val[0] - cur[0]) * blend;
      cur[1] += (val[1] - cur[1]) * blend;
      cur[2] += (val[2] - cur[2]) * blend;
    }
    if (frame) {
      tmpEuler.set(cur[0], cur[1], cur[2], 'YXZ');
      tmpQuatA.setFromEuler(tmpEuler);
      applyConjugatedQuat(frame, tmpQuatA);
    } else {
      bone.rotation.set(cur[0], cur[1], cur[2]);
    }
  };

  applyEulerBone('spine', target.spine);
  applyEulerBone('head', target.head);
  applyEulerBone('leftLeg', target.leftLeg);
  applyEulerBone('leftLowerLeg', target.leftLowerLeg);
  applyEulerBone('rightLeg', target.rightLeg);
  applyEulerBone('rightLowerLeg', target.rightLowerLeg);

  const smoothDir = (
    cur: THREE.Vector3,
    tVec: [number, number, number],
  ): THREE.Vector3 => {
    tmpVecC.set(tVec[0], tVec[1], tVec[2]).normalize();
    if (blend >= 0.999) {
      cur.copy(tmpVecC);
    } else {
      cur.lerp(tmpVecC, blend).normalize();
    }
    return cur;
  };

  const rUpper = smoothDir(state.rUpper, target.rightUpperDir);
  const rFore = smoothDir(state.rFore, target.rightForeDir);
  const lUpper = smoothDir(state.lUpper, target.leftUpperDir);
  const lFore = smoothDir(state.lFore, target.leftForeDir);
  const pAxis = smoothDir(state.pAxis, target.paddleAxis);
  const pNorm = smoothDir(state.pNorm, target.paddleNormal);

  // 先求解左臂平衡链，再求解右臂持拍链（保留 tmpQuatUpper 为右上臂四元数，供前臂旋前/旋后分解复用）
  solveArmChain(
    frames?.leftArm,
    frames?.leftForearm,
    lUpper,
    lFore,
    -0.42,
    tmpQuatA,
  );
  const solvedRight = solveArmChain(
    frames?.rightArm,
    frames?.rightForearm,
    rUpper,
    rFore,
    0.42,
    tmpQuatForeTotal,
  );

  // 手腕骨骼与掌心球拍刚性联动：球拍始终稳锁在卷曲手指与掌心内窝中，绝不斜穿手背！
  if (solvedRight && asset.rightHandSocket) {
    tmpBasisY.copy(pAxis).normalize();
    const dotYZ = pNorm.dot(tmpBasisY);
    tmpBasisZ.copy(pNorm).addScaledVector(tmpBasisY, -dotYZ);
    if (tmpBasisZ.lengthSq() < 1e-4) {
      tmpBasisZ.set(0, 0, -1).addScaledVector(tmpBasisY, tmpBasisY.z);
    }
    tmpBasisZ.normalize();
    tmpBasisX.crossVectors(tmpBasisY, tmpBasisZ).normalize();
    tmpMat4.makeBasis(tmpBasisX, tmpBasisY, tmpBasisZ);
    tmpQuatPaddle.setFromRotationMatrix(tmpMat4);

    // 匹克球拍正反拍面对称：同时构造反面朝向，自动选取手腕扭转角最小的一侧（正手掌心迎球、反手手背迎球）
    tmpBasisX.negate();
    tmpBasisZ.negate();
    tmpMat4.makeBasis(tmpBasisX, tmpBasisY, tmpBasisZ);
    tmpQuatPaddleBack.setFromRotationMatrix(tmpMat4);

    const gripBasis = asset.rightHandGripQuat;
    const wristFrame = frames?.rightHand;

    if (gripBasis && wristFrame) {
      // 自然放松手腕时球拍所在躯干空间朝向 = tmpQuatForeTotal * gripBasis
      tmpQuatNatural.copy(tmpQuatForeTotal).multiply(gripBasis);
      const bestPaddleQuat =
        Math.abs(tmpQuatNatural.dot(tmpQuatPaddle)) >=
        Math.abs(tmpQuatNatural.dot(tmpQuatPaddleBack))
          ? tmpQuatPaddle
          : tmpQuatPaddleBack;

      // 计算手腕相对前臂所需增量旋转，使整个卷曲手掌连同球拍一起自然转向目标拍面
      tmpQuatA.copy(gripBasis).invert();
      tmpQuatB.copy(bestPaddleQuat).multiply(tmpQuatA);
      tmpQuatWristRel.copy(tmpQuatForeTotal).invert().multiply(tmpQuatB);

      // 保持最短四元数半球
      if (tmpQuatWristRel.w < 0) {
        tmpQuatWristRel.set(
          -tmpQuatWristRel.x,
          -tmpQuatWristRel.y,
          -tmpQuatWristRel.z,
          -tmpQuatWristRel.w,
        );
      }

      // 悬浮机甲绕前臂纵轴（restFore）做 Swing-Twist 旋前/旋后分解：由机甲圆柱前臂分担 72% 轴向翻转，
      // 既完全不改变肘/腕三维位置，又大幅减轻腕关节扭转角度，令 4 台机甲全部自然竖直亮拍！
      const rightForeFrame = asset.isHoverMechaRig ? frames?.rightForearm : undefined;
      if (rightForeFrame?.restDirChar) {
        const foreAxis = rightForeFrame.restDirChar;
        const proj =
          tmpQuatWristRel.x * foreAxis.x +
          tmpQuatWristRel.y * foreAxis.y +
          tmpQuatWristRel.z * foreAxis.z;
        const twistLen = Math.hypot(tmpQuatWristRel.w, proj);
        if (twistLen > 1e-5) {
          tmpQuatTwist.set(
            (proj * foreAxis.x) / twistLen,
            (proj * foreAxis.y) / twistLen,
            (proj * foreAxis.z) / twistLen,
            tmpQuatWristRel.w / twistLen,
          );
          if (tmpQuatTwist.w < 0) {
            tmpQuatTwist.set(
              -tmpQuatTwist.x,
              -tmpQuatTwist.y,
              -tmpQuatTwist.z,
              -tmpQuatTwist.w,
            );
          }
          const twistAng = 2 * Math.acos(Math.min(1, Math.max(-1, tmpQuatTwist.w)));
          if (twistAng > 1e-4) {
            const shareRatio = Math.min(0.72, 1.85 / twistAng);
            tmpQuatA.copy(tmpQuatTwist);
            tmpQuatTwist.slerpQuaternions(tmpQuatIdentity, tmpQuatA, shareRatio);
            tmpQuatForeTotal.multiply(tmpQuatTwist);
            tmpQuatForeRel
              .copy(tmpQuatUpper)
              .invert()
              .multiply(tmpQuatForeTotal);
            applyConjugatedQuat(rightForeFrame, tmpQuatForeRel);

            tmpQuatA.copy(tmpQuatTwist).invert();
            tmpQuatWristRel.premultiply(tmpQuatA);
            if (tmpQuatWristRel.w < 0) {
              tmpQuatWristRel.set(
                -tmpQuatWristRel.x,
                -tmpQuatWristRel.y,
                -tmpQuatWristRel.z,
                -tmpQuatWristRel.w,
              );
            }
          }
        }
      }

      // 将残余手腕屈伸角限制在自然活动范围内（注意勿将 this 与 qb 传同一对象避免 slerpQuaternions 覆盖清零！）
      // 悬浮机甲因前臂已分担 72% 轴向旋前/旋后，残余腕角限制在 51.5°(0.90rad) 即可 100% 达成展示台竖直亮拍且杜绝屈腕时拍底盖刮擦护腕
      const wristAngle = 2 * Math.acos(Math.min(1, Math.max(-1, tmpQuatWristRel.w)));
      const maxWristAngle = asset.isHoverMechaRig ? 0.9 : 1.28;
      if (wristAngle > maxWristAngle && wristAngle > 1e-4) {
        tmpQuatA.copy(tmpQuatWristRel);
        tmpQuatWristRel.slerpQuaternions(
          tmpQuatIdentity,
          tmpQuatA,
          maxWristAngle / wristAngle,
        );
      }

      applyConjugatedQuat(wristFrame, tmpQuatWristRel);
      if (handPaddleMount) {
        handPaddleMount.quaternion.identity();
      }
    } else if (handPaddleMount) {
      handPaddleMount.quaternion
        .copy(tmpQuatForeTotal)
        .invert()
        .multiply(tmpQuatPaddle);
    }
  }

  return state.bodyTurnYaw;
}
