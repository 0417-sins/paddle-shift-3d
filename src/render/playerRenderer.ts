import * as THREE from 'three';
import {
  CharacterProfile,
  CharacterVisorStyle,
  CorePaddleProfile,
} from '../config/rosterConfig';
import {
  LOB_CHARGE_THRESHOLD,
  OVERCHARGE_WARNING_THRESHOLD,
  REACH_CONFIG,
  SWING_TIMING,
  computeFootworkSweetWindow,
} from '../config/shotConfig';
import { PlayerState, Vec3 } from '../types/gameTypes';
import {
  NormalizedCharacterAsset,
  applySafePaddleVisualScale,
  disposeObject3DResources,
} from './gltfModelAdapter';
import {
  applyTennisPoseToAsset,
  buildMatchTennisPoseTarget,
  createTennisRigSolverState,
  resetTennisRigSolverState,
} from './tennisPoseSolver';

type VisorStyle = CharacterVisorStyle;
type RobotVisorStyle = 'bubble_bot' | 'egg_bot' | 'clock_bot' | 'crown_bot';

/** 地面一体式蓄力与步法甜点瞄准箭头实时几何指标（严守无头顶悬浮条规范） */
export interface GroundArrowMetrics {
  isChargingPhase: boolean;
  progressRatio: number;
  stability: number;
  railStartOffset: number;
  railLength: number;
  sweetCenterRatio: number;
  sweetMinRatio: number;
  sweetMaxRatio: number;
  sweetLengthM: number;
  sweetCenterZ: number;
  cursorZ: number;
  fillLengthM: number;
  fillCenterZ: number;
  inSweetSpot: boolean;
  showLobThreshold: boolean;
  lobThresholdZ: number;
  arrowColor: string;
}

/**
 * 获取地面战术瞄准箭头当前应显示的方向向量：
 * - 松手后的挥拍锁定阶段（windup / overdrive_windup / active）严格使用松手瞬间锁定的 lockedAim，
 *   确保玩家在抬拍期间移动鼠标也不会导致地面预览箭头与实际出球方向脱节；
 * - 其余自由移动或蓄力中阶段实时跟随 aimDir。
 */
export function getGroundArrowDisplayAim(player: PlayerState): Vec3 {
  const isLockedSwingPhase =
    player.phase === 'windup' ||
    player.phase === 'overdrive_windup' ||
    player.phase === 'active';
  return isLockedSwingPhase ? player.lockedAim : player.aimDir;
}

/**
 * 计算玩家脚下地面瞄准箭头的蓄力进度、步法稳态动态甜点绿区及游标空间坐标：
 * - 站稳蓄力（footworkStability = 1.0）时地面箭头甜点绿区舒展宽阔；
 * - 急跑失位（footworkStability = 0.4）时地面箭头甜点绿区显著收窄；
 * - 松手抬拍阶段严格锁定松手瞬间的步法稳态、甜点判定与按键类型，与实际击球结果 100% 一致。
 */
export function computeGroundArrowMetrics(player: PlayerState): GroundArrowMetrics {
  const isLockedWindup =
    player.phase === 'windup' || player.phase === 'overdrive_windup';
  const isLockedSwingPhase = isLockedWindup || player.phase === 'active';
  const isChargingPhase = player.phase === 'charging' || isLockedWindup;

  const rawProgress =
    player.phase === 'overdrive_windup'
      ? 1
      : player.phase === 'charging'
        ? player.chargeRatio
        : isLockedSwingPhase
          ? player.lockedChargeRatio
          : 0;
  const progressRatio = Math.min(1, Math.max(0, rawProgress));

  const railStartOffset = 0.66;
  const railLength = 1.46;

  const effectiveStability = isLockedSwingPhase
    ? (player.lockedFootworkStability ?? player.footworkStability ?? 1)
    : (player.footworkStability ?? 1);
  const sweetWin = computeFootworkSweetWindow(effectiveStability);
  const {
    stability,
    sweetCenterRatio,
    sweetMinRatio,
    sweetMaxRatio,
  } = sweetWin;
  const sweetLengthM = (sweetMaxRatio - sweetMinRatio) * railLength;
  const sweetCenterZ = -(railStartOffset + sweetCenterRatio * railLength);

  const cursorZ = -(railStartOffset + progressRatio * railLength);
  const visualFillRatio = isChargingPhase ? Math.max(0.04, progressRatio) : 0.26;
  const fillLengthM = visualFillRatio * railLength;
  const fillCenterZ = -(railStartOffset + fillLengthM * 0.5);

  const inSweetSpot = isLockedWindup
    ? player.phase === 'overdrive_windup'
      ? true
      : Boolean(player.lockedInSweetSpot)
    : player.phase === 'charging' &&
      progressRatio >= sweetMinRatio &&
      progressRatio <= sweetMaxRatio;

  const activeNonIdle = player.phase !== 'idle' && player.phase !== 'serve_ready';
  const effectiveButton = isLockedSwingPhase
    ? player.lockedShotButton
    : player.chargeButton;
  const isOverdrive =
    Boolean(player.overdriveArmed) ||
    player.phase === 'overdrive_windup' ||
    (activeNonIdle && player.activeShotType === 'overdrive');
  const isCurve =
    effectiveButton === 'curve' ||
    (activeNonIdle && player.activeShotType === 'curve');
  const isRightButton =
    effectiveButton === 'right' ||
    (activeNonIdle &&
      (player.activeShotType === 'dink' || player.activeShotType === 'lob'));
  const isLob =
    (effectiveButton === 'right' && progressRatio >= LOB_CHARGE_THRESHOLD) ||
    (activeNonIdle && player.activeShotType === 'lob');

  const arrowColor = isOverdrive
    ? '#EC4899'
    : isCurve
      ? '#06B6D4'
      : isLob
        ? '#A855F7'
        : isRightButton
          ? '#14B8A6'
          : progressRatio > OVERCHARGE_WARNING_THRESHOLD
            ? '#EF4444'
            : inSweetSpot
              ? '#22C55E'
              : '#D9FF43';

  const showLobThreshold = Boolean(effectiveButton === 'right' && isChargingPhase);
  const lobThresholdZ = -(railStartOffset + LOB_CHARGE_THRESHOLD * railLength);

  return {
    isChargingPhase,
    progressRatio,
    stability,
    railStartOffset,
    railLength,
    sweetCenterRatio,
    sweetMinRatio,
    sweetMaxRatio,
    sweetLengthM,
    sweetCenterZ,
    cursorZ,
    fillLengthM,
    fillCenterZ,
    inSweetSpot,
    showLobThreshold,
    lobThresholdZ,
    arrowColor,
  };
}

/** 将 hex 颜色转换为带透明度的 rgba 字符串 */
function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = Number.parseInt(full, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** 一体化光绘地面箭头的世界坐标空间范围（严格对齐 railStartOffset=0.66m, railLength=1.46m） */
const ARROW_PLANE_WIDTH = 1.12;
const ARROW_PLANE_LENGTH = 2.34;
const ARROW_PLANE_CENTER_Z = -1.54; // 覆盖 z = -0.37m (尾端) 至 z = -2.71m (尖端光晕)
const ARROW_Z_TOP = ARROW_PLANE_CENTER_Z - ARROW_PLANE_LENGTH / 2; // -2.71m -> canvas y = 0

function worldZToArrowCanvasY(z: number): number {
  return ((z - ARROW_Z_TOP) / ARROW_PLANE_LENGTH) * 1024;
}

/** 绘制无缝流线型圆角能量箭头单一闭合贝塞尔轮廓（泪滴圆尾 -> 渐宽箭身 -> 柔和内凹过渡 -> 锐利圆润箭尖） */
function traceSeamlessArrowPath(ctx: CanvasRenderingContext2D): void {
  const cx = 256;
  const tailY = 958;
  const neckY = 286;
  const wingY = 308;
  const tipY = 74;

  ctx.beginPath();
  // 圆润泪滴尾端
  ctx.moveTo(cx, tailY);
  ctx.bezierCurveTo(cx + 38, tailY, cx + 44, 922, cx + 46, 876);
  // 右侧流畅渐宽能量箭身
  ctx.bezierCurveTo(cx + 50, 720, cx + 62, 470, cx + 68, neckY + 24);
  // 右侧柔和圆角过渡至宽阔翼角
  ctx.quadraticCurveTo(cx + 70, neckY, cx + 98, wingY);
  ctx.lineTo(cx + 152, wingY + 12);
  ctx.quadraticCurveTo(cx + 178, wingY + 16, cx + 162, wingY - 12);
  // 右翼流畅汇聚至圆润锐利箭尖
  ctx.bezierCurveTo(cx + 118, 224, cx + 48, 134, cx + 16, tipY + 14);
  ctx.quadraticCurveTo(cx, tipY - 4, cx - 16, tipY + 14);
  // 左翼对称返回
  ctx.bezierCurveTo(cx - 48, 134, cx - 118, 224, cx - 162, wingY - 12);
  ctx.quadraticCurveTo(cx - 178, wingY + 16, cx - 152, wingY + 12);
  ctx.lineTo(cx - 98, wingY);
  ctx.quadraticCurveTo(cx - 70, neckY, cx - 68, neckY + 24);
  // 左侧渐窄回流畅泪滴尾端
  ctx.bezierCurveTo(cx - 62, 470, cx - 50, 720, cx - 46, 876);
  ctx.bezierCurveTo(cx - 44, 922, cx - 38, tailY, cx, tailY);
  ctx.closePath();
}

/** 绘制单张 512×1024 高分辨率动态一体化流畅光绘地面能量箭头 */
function renderLuminousArrowCanvas(
  ctx: CanvasRenderingContext2D,
  arrow: GroundArrowMetrics,
  pulsePhase: number,
): void {
  const w = 512;
  const h = 1024;
  ctx.clearRect(0, 0, w, h);

  const charging = arrow.isChargingPhase;
  const pulse = 0.5 + 0.5 * Math.sin(pulsePhase);
  const sweetGlowBoost = arrow.inSweetSpot ? 1 : 0;

  const railStartY = worldZToArrowCanvasY(-arrow.railStartOffset);
  const sweetMinY = worldZToArrowCanvasY(
    -(arrow.railStartOffset + arrow.sweetMinRatio * arrow.railLength),
  );
  const sweetMaxY = worldZToArrowCanvasY(
    -(arrow.railStartOffset + arrow.sweetMaxRatio * arrow.railLength),
  );
  const cursorY = worldZToArrowCanvasY(arrow.cursorZ);
  const lobY = worldZToArrowCanvasY(arrow.lobThresholdZ);
  const fillTopY = charging
    ? arrow.progressRatio > 0.88
      ? Math.max(82, cursorY - (arrow.progressRatio - 0.88) * 1500)
      : cursorY
    : worldZToArrowCanvasY(-(arrow.railStartOffset + 0.34 * arrow.railLength));

  // 1. 柔光触地投影晕染 + 外圈辉光（确保在蓝/绿/红土/暗紫 4 种球场上都立体清晰、浑然一体）
  ctx.save();
  ctx.shadowColor = 'rgba(8, 16, 38, 0.72)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 8;
  traceSeamlessArrowPath(ctx);
  ctx.fillStyle = charging ? 'rgba(10, 20, 44, 0.74)' : 'rgba(10, 20, 44, 0.46)';
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.shadowColor = hexToRgba(
    arrow.inSweetSpot ? '#00FF88' : arrow.arrowColor,
    charging ? 0.65 + pulse * 0.2 : 0.32,
  );
  ctx.shadowBlur = charging ? 34 : 20;
  traceSeamlessArrowPath(ctx);
  ctx.strokeStyle = hexToRgba(arrow.arrowColor, charging ? 0.45 : 0.22);
  ctx.lineWidth = charging ? 12 : 8;
  ctx.stroke();
  ctx.restore();

  // 2. 剪裁到单一无缝流线箭头内部，融合绘制底色玻璃感 + 柔光翡翠甜点区 + 流光蓄力液 + 能量波前
  ctx.save();
  traceSeamlessArrowPath(ctx);
  ctx.clip();

  // 2A. 一体化深邃半透玻璃能量基底
  const bodyGrad = ctx.createLinearGradient(0, 960, 0, 74);
  if (charging) {
    bodyGrad.addColorStop(0, 'rgba(11, 22, 52, 0.82)');
    bodyGrad.addColorStop(0.7, 'rgba(15, 30, 68, 0.72)');
    bodyGrad.addColorStop(1, 'rgba(20, 42, 92, 0.68)');
  } else {
    bodyGrad.addColorStop(0, 'rgba(11, 22, 52, 0.48)');
    bodyGrad.addColorStop(0.75, 'rgba(15, 30, 68, 0.38)');
    bodyGrad.addColorStop(1, 'rgba(20, 42, 92, 0.44)');
  }
  ctx.fillStyle = bodyGrad;
  ctx.fillRect(0, 0, w, h);

  // 2B. 柔和微光纵向轨道导流中轴线
  const spineGrad = ctx.createLinearGradient(0, 950, 0, 120);
  spineGrad.addColorStop(0, 'rgba(255, 255, 255, 0.04)');
  spineGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.14)');
  spineGrad.addColorStop(1, 'rgba(255, 255, 255, 0.06)');
  ctx.fillStyle = spineGrad;
  ctx.fillRect(249, 120, 14, 830);

  // 2C. 柔光翡翠绿甜点区（无缝融于箭身内部，站稳舒展、失位收窄）
  const sweetTop = Math.min(sweetMinY, sweetMaxY);
  const sweetBot = Math.max(sweetMinY, sweetMaxY);
  const sweetH = Math.max(12, sweetBot - sweetTop);
  const sweetGrad = ctx.createLinearGradient(0, sweetTop, 0, sweetBot);
  const sweetAlpha = arrow.inSweetSpot
    ? 0.92
    : charging
      ? 0.68
      : 0.34;
  sweetGrad.addColorStop(0, hexToRgba('#4ADE80', sweetAlpha * 0.6));
  sweetGrad.addColorStop(0.18, hexToRgba('#00E676', sweetAlpha));
  sweetGrad.addColorStop(0.5, hexToRgba(arrow.inSweetSpot ? '#A7F3D0' : '#22C55E', sweetAlpha));
  sweetGrad.addColorStop(0.82, hexToRgba('#00E676', sweetAlpha));
  sweetGrad.addColorStop(1, hexToRgba('#4ADE80', sweetAlpha * 0.6));
  ctx.fillStyle = sweetGrad;
  ctx.fillRect(140, sweetTop, 232, sweetH);

  // 甜点区上下柔光弧形边界线
  ctx.strokeStyle = hexToRgba(
    arrow.inSweetSpot ? '#FFFFFF' : '#86EFAC',
    charging ? 0.94 : 0.48,
  );
  ctx.lineWidth = arrow.inSweetSpot ? 6 : 4;
  for (const boundY of [sweetTop, sweetBot]) {
    ctx.beginPath();
    ctx.moveTo(165, boundY + 4);
    ctx.quadraticCurveTo(256, boundY - 8, 347, boundY + 4);
    ctx.stroke();
  }

  // 2D. 平滑蓄力光液进度条（从泪滴圆尾顺畅推进至游标前沿）
  const liqGrad = ctx.createLinearGradient(0, 960, 0, fillTopY);
  liqGrad.addColorStop(0, hexToRgba(arrow.arrowColor, charging ? 0.36 : 0.2));
  liqGrad.addColorStop(0.45, hexToRgba(arrow.arrowColor, charging ? 0.82 : 0.45));
  liqGrad.addColorStop(0.92, hexToRgba(arrow.arrowColor, charging ? 0.96 : 0.62));
  liqGrad.addColorStop(1, hexToRgba('#FFFFFF', charging ? 0.92 : 0.45));
  ctx.fillStyle = liqGrad;
  ctx.fillRect(0, fillTopY, w, 970 - fillTopY);

  // 光液核心纯白流光脊（让蓄力充满流动液体能量感）
  const coreGrad = ctx.createLinearGradient(0, railStartY + 30, 0, fillTopY);
  coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0.05)');
  coreGrad.addColorStop(0.6, 'rgba(255, 255, 255, 0.38)');
  coreGrad.addColorStop(1, 'rgba(255, 255, 255, 0.82)');
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.moveTo(256, railStartY + 34);
  ctx.quadraticCurveTo(272, (railStartY + fillTopY) * 0.5, 270, fillTopY);
  ctx.lineTo(242, fillTopY);
  ctx.quadraticCurveTo(240, (railStartY + fillTopY) * 0.5, 256, railStartY + 34);
  ctx.closePath();
  ctx.fill();

  // 2E. 右键高吊 75% 柔光金色弧形分界线
  if (arrow.showLobThreshold) {
    ctx.save();
    ctx.shadowColor = '#FFBE00';
    ctx.shadowBlur = 14;
    ctx.strokeStyle = '#FFF08A';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(155, lobY + 6);
    ctx.quadraticCurveTo(256, lobY - 12, 357, lobY + 6);
    ctx.stroke();
    ctx.restore();
  }

  // 2F. 箭尖内部一体化流光冠（始终保持方向明确、无拼接缝）
  const headGrad = ctx.createLinearGradient(0, 315, 0, 78);
  headGrad.addColorStop(0, hexToRgba(arrow.arrowColor, charging ? 0.28 : 0.16));
  headGrad.addColorStop(0.55, hexToRgba(arrow.arrowColor, charging ? 0.72 : 0.55));
  headGrad.addColorStop(1, hexToRgba('#FFFFFF', charging ? 0.94 : 0.8));
  ctx.fillStyle = headGrad;
  ctx.beginPath();
  ctx.moveTo(256, 86);
  ctx.bezierCurveTo(298, 148, 356, 224, 396, 294);
  ctx.quadraticCurveTo(256, 232, 116, 294);
  ctx.bezierCurveTo(156, 224, 214, 148, 256, 86);
  ctx.closePath();
  ctx.fill();

  // 2G. 蓄力前沿弯月流光游标波前
  if (charging) {
    ctx.save();
    ctx.shadowColor = arrow.inSweetSpot ? '#FFFFFF' : arrow.arrowColor;
    ctx.shadowBlur = 22;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 10 + sweetGlowBoost * 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(176, cursorY + 12);
    ctx.quadraticCurveTo(256, cursorY - 14, 336, cursorY + 12);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();

  // 3. 连续一体化高亮流光外描边（完整串联泪滴尾端 -> 箭身 -> 箭尖，零分段断点！）
  ctx.save();
  ctx.shadowColor = arrow.inSweetSpot ? '#4ADE80' : arrow.arrowColor;
  ctx.shadowBlur = charging ? 18 : 10;
  traceSeamlessArrowPath(ctx);
  ctx.strokeStyle = arrow.inSweetSpot
    ? '#ECFDF5'
    : hexToRgba(arrow.arrowColor, charging ? 0.98 : 0.85);
  ctx.lineWidth = charging ? 9 : 6.5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();

  // 内侧细腻纯白高光丝线
  traceSeamlessArrowPath(ctx);
  ctx.strokeStyle = `rgba(255, 255, 255, ${charging ? 0.58 + pulse * 0.2 : 0.35})`;
  ctx.lineWidth = 2.6;
  ctx.stroke();
  ctx.restore();
}

/** 构造精致大圆角潮流碳纤维球拍轮廓 */
function buildRoundedPaddleGeometry(
  w: number,
  h: number,
  r: number,
  depth: number,
): THREE.ExtrudeGeometry {
  const hw = w / 2;
  const hh = h / 2;
  const rr = Math.min(r, hw, hh);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + rr, -hh);
  shape.lineTo(hw - rr, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + rr);
  shape.lineTo(hw, hh - rr);
  shape.quadraticCurveTo(hw, hh, hw - rr, hh);
  shape.lineTo(-hw + rr, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - rr);
  shape.lineTo(-hw, -hh + rr);
  shape.quadraticCurveTo(-hw, -hh, -hw + rr, -hh);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

/**
 * 2.55 头身潮流盲盒 3D 运动角色 + 4 台原版帅气科幻悬浮机甲 + 一体化光绘地面箭头渲染器
 * - 6 位玩家可选全明星保持精致 2.55 头身潮玩盲盒运动比例与高饱和纯色丝缎材质（roughness 0.50~0.58, metalness 0.04~0.14）；
 * - 4 台大师杯专属机器 BOSS（脉冲·苍岚 / 零号·白星 / 星冕·薇拉 / 曜星·V型）回归原版帅气无腿悬浮推进器机甲剪影；
 * - 地面瞄准箭头彻底升级为单张 512×1024 动态 CanvasTexture 绘制的一体化无缝流线型光绘能量箭头（零塑料拼接感，严守零头顶条红线）。
 */
export class PlayerRenderer {
  private readonly root = new THREE.Group();
  private readonly shadowMesh: THREE.Mesh;
  private readonly bodyGroup = new THREE.Group();
  private readonly customCharSlot = new THREE.Group();

  // 双段式全身骨骼枢轴层级
  private readonly hipNode = new THREE.Group();
  private readonly waistNode = new THREE.Group();
  private readonly chestNode = new THREE.Group();
  private readonly headNode = new THREE.Group();

  private readonly hitShoulder = new THREE.Group();
  private readonly hitElbow = new THREE.Group();
  private readonly offShoulder = new THREE.Group();
  private readonly offElbow = new THREE.Group();

  private readonly leftHip = new THREE.Group();
  private readonly leftKnee = new THREE.Group();
  private readonly rightHip = new THREE.Group();
  private readonly rightKnee = new THREE.Group();
  private readonly leftFootGroup: THREE.Group;
  private readonly rightFootGroup: THREE.Group;

  // 人形素体与 4 台原版科幻悬浮机甲分体结构
  private readonly pelvisMeshes = new THREE.Group();
  private readonly organicFaceGroup = new THREE.Group();
  private readonly sideEarsGroup = new THREE.Group();
  private readonly baseHairGroup = new THREE.Group();
  private readonly mechaChestOverlays: Record<RobotVisorStyle, THREE.Group>;
  private readonly mechaLowerPods: Record<RobotVisorStyle, THREE.Group>;
  private readonly hoverCushionRing: THREE.Mesh;
  private readonly veraGyroSpinGroup = new THREE.Group();

  private readonly proceduralMeshGroups: THREE.Object3D[] = [];

  private readonly paddleGroup = new THREE.Group();
  private readonly handPaddleMount = new THREE.Group();
  private readonly proceduralPaddle = new THREE.Group();
  private readonly customPaddleSlot = new THREE.Group();

  // 高饱和纯色丝缎潮玩材质（roughness 0.50~0.58, metalness 0.04~0.14）
  private readonly skinMat: THREE.MeshStandardMaterial;
  private readonly jerseyMat: THREE.MeshStandardMaterial;
  private readonly shortsMat: THREE.MeshStandardMaterial;
  private readonly primaryMat: THREE.MeshStandardMaterial;
  private readonly accentMat: THREE.MeshStandardMaterial;
  private readonly hairMat: THREE.MeshStandardMaterial;
  private readonly paddleFaceMat: THREE.MeshStandardMaterial;
  private readonly paddleRimMat: THREE.MeshStandardMaterial;
  private readonly paddleCoreMat: THREE.MeshBasicMaterial;

  // 10 套角色头饰与原版科幻悬浮机甲头盔组
  private readonly headgearMap: Record<VisorStyle, THREE.Group>;

  // 一体化流畅光绘地面瞄准箭头（单张 512×1024 动态 CanvasTexture Mesh，彻底告别方块拼接！）
  private readonly aimArrowGroup = new THREE.Group();
  private readonly aimArrowMesh: THREE.Mesh;
  private readonly aimArrowCanvas: HTMLCanvasElement | null = null;
  private readonly aimArrowCtx: CanvasRenderingContext2D | null = null;
  private readonly aimArrowTexture: THREE.CanvasTexture | null = null;
  private lastArrowRenderKey = '';

  // 其余地面战术辅视（蓄力圈、挥拍刀光、触球圈、超频光环、三格定力护盾，严禁头顶条！）
  private readonly chargeArcMesh: THREE.Mesh;
  private readonly swingArcMesh: THREE.Mesh;
  private readonly reachRing: THREE.Mesh;
  private readonly overdriveAuraMesh: THREE.Mesh;
  private readonly flowHaloMesh: THREE.Mesh;
  private readonly guardGroup = new THREE.Group();
  private readonly guardSegments: THREE.Mesh[] = [];

  private readonly role: 'player' | 'ai';
  private localGroundAidEnabled: boolean;
  private customAsset: NormalizedCharacterAsset | null = null;
  private customScale = 1;
  private readonly tennisRigState = createTennisRigSolverState();
  private hoverMode = false;
  private charDefaultHover = false;
  private hoverOverride: boolean | null = null;
  private activeVisorStyle: VisorStyle = 'shiba_ears';
  private activeClipKey: 'idle' | 'run' | 'jump' | null = null;
  private walkCycle = 0;
  private auraPulse = 0;
  private wasAirborne = false;
  private landSquashTimer = 0;

  constructor(scene: THREE.Scene, role: 'player' | 'ai' = 'player') {
    this.role = role;
    this.localGroundAidEnabled = role === 'player';
    const isPlayer = role === 'player';

    this.shadowMesh = new THREE.Mesh(
      new THREE.CircleGeometry(0.32, 26),
      new THREE.MeshBasicMaterial({
        color: '#0F1B35',
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    );
    this.shadowMesh.rotation.x = -Math.PI / 2;
    this.shadowMesh.position.y = 0.007;
    this.root.add(this.shadowMesh);

    // 丝缎哑光潮玩与机甲材质（严控 roughness 0.50~0.58, metalness 0.04~0.14）
    this.skinMat = new THREE.MeshStandardMaterial({
      color: '#FFE8D8',
      roughness: 0.58,
      metalness: 0.04,
    });
    this.jerseyMat = new THREE.MeshStandardMaterial({
      color: isPlayer ? '#FFFFFF' : '#0F1B35',
      roughness: 0.54,
      metalness: 0.06,
    });
    this.shortsMat = new THREE.MeshStandardMaterial({
      color: isPlayer ? '#0F1B35' : '#1E293B',
      roughness: 0.56,
      metalness: 0.05,
    });
    this.primaryMat = new THREE.MeshStandardMaterial({
      color: isPlayer ? '#0066FF' : '#FF2E54',
      roughness: 0.52,
      metalness: 0.1,
    });
    this.accentMat = new THREE.MeshStandardMaterial({
      color: isPlayer ? '#C4FF0E' : '#FFBE00',
      roughness: 0.5,
      metalness: 0.12,
    });
    this.hairMat = new THREE.MeshStandardMaterial({
      color: isPlayer ? '#FFBE00' : '#FF2E54',
      roughness: 0.56,
      metalness: 0.05,
    });
    this.paddleFaceMat = new THREE.MeshStandardMaterial({
      color: isPlayer ? '#0066FF' : '#FF2E54',
      roughness: 0.52,
      metalness: 0.12,
    });
    this.paddleRimMat = new THREE.MeshStandardMaterial({
      color: isPlayer ? '#C4FF0E' : '#FFBE00',
      roughness: 0.5,
      metalness: 0.14,
    });
    this.paddleCoreMat = new THREE.MeshBasicMaterial({
      color: isPlayer ? '#C4FF0E' : '#FFBE00',
    });

    const navyDarkMat = new THREE.MeshStandardMaterial({
      color: '#0F1B35',
      roughness: 0.52,
      metalness: 0.1,
    });
    const pureWhiteMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.52,
      metalness: 0.06,
    });
    const titaniumMat = new THREE.MeshStandardMaterial({
      color: '#CBD5E1',
      roughness: 0.5,
      metalness: 0.14,
    });
    const goldSatinMat = new THREE.MeshStandardMaterial({
      color: '#FFBE00',
      roughness: 0.5,
      metalness: 0.14,
    });
    const lilacSatinMat = new THREE.MeshStandardMaterial({
      color: '#C4B5FD',
      roughness: 0.54,
      metalness: 0.08,
    });

    // 1. 骨盆节点（2.55 头身基准高度 0.44m）
    this.hipNode.position.set(0, 0.44, 0);
    const shortsHip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.215, 0.225, 0.15, 18),
      this.shortsMat,
    );
    shortsHip.castShadow = true;
    this.pelvisMeshes.add(shortsHip);
    this.hipNode.add(this.pelvisMeshes);
    this.proceduralMeshGroups.push(this.pelvisMeshes);

    // 4 台原版帅气科幻悬浮机甲专属无腿悬浮下身底座（替代运动双腿）
    this.mechaLowerPods = this.buildMechaLowerPods(
      navyDarkMat,
      pureWhiteMat,
      titaniumMat,
      goldSatinMat,
    );
    for (const pod of Object.values(this.mechaLowerPods)) {
      pod.visible = false;
      this.hipNode.add(pod);
      this.proceduralMeshGroups.push(pod);
    }

    // 磁浮机甲反重力底环
    this.hoverCushionRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.25, 0.026, 10, 28),
      new THREE.MeshBasicMaterial({
        color: '#00D1FF',
        transparent: true,
        opacity: 0.82,
      }),
    );
    this.hoverCushionRing.rotation.x = Math.PI / 2;
    this.hoverCushionRing.position.set(0, -0.34, 0);
    this.hoverCushionRing.visible = false;
    this.hipNode.add(this.hoverCushionRing);

    // 2. 人形双段式运动腿部关节（髋 -> 膝 -> 潮玩双色球鞋）
    const buildSneaker = (): THREE.Group => {
      const g = new THREE.Group();
      const upper = new THREE.Mesh(
        new THREE.SphereGeometry(0.096, 14, 12),
        this.primaryMat,
      );
      upper.scale.set(0.92, 0.65, 1.38);
      upper.position.set(0, 0.066, -0.02);
      upper.castShadow = true;

      const sole = new THREE.Mesh(
        new THREE.BoxGeometry(0.168, 0.036, 0.256),
        pureWhiteMat,
      );
      sole.position.set(0, 0.02, -0.02);

      const heelTab = new THREE.Mesh(
        new THREE.BoxGeometry(0.108, 0.048, 0.04),
        this.accentMat,
      );
      heelTab.position.set(0, 0.078, 0.094);

      const sock = new THREE.Mesh(
        new THREE.CylinderGeometry(0.062, 0.062, 0.058, 12),
        pureWhiteMat,
      );
      sock.position.set(0, 0.112, 0.01);

      g.add(sole, upper, heelTab, sock);
      return g;
    };

    const buildLegChain = (
      sideX: number,
      hipPivot: THREE.Group,
      kneePivot: THREE.Group,
    ): THREE.Group => {
      hipPivot.position.set(sideX, -0.04, 0);
      const thighShort = new THREE.Mesh(
        new THREE.CylinderGeometry(0.092, 0.086, 0.13, 14),
        this.shortsMat,
      );
      thighShort.position.set(0, -0.065, 0);
      thighShort.castShadow = true;
      hipPivot.add(thighShort);

      kneePivot.position.set(0, -0.14, 0);
      const calf = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.056, 0.11, 6, 12),
        this.skinMat,
      );
      calf.position.set(0, -0.08, 0);
      kneePivot.add(calf);

      const foot = buildSneaker();
      foot.position.set(0, -0.26, 0);
      kneePivot.add(foot);

      hipPivot.add(kneePivot);
      this.hipNode.add(hipPivot);
      this.proceduralMeshGroups.push(hipPivot);
      return foot;
    };

    this.leftFootGroup = buildLegChain(-0.118, this.leftHip, this.leftKnee);
    this.rightFootGroup = buildLegChain(0.118, this.rightHip, this.rightKnee);

    // 3. 腰腹与胸腔双段躯干（waistNode -> chestNode）
    this.waistNode.position.set(0, 0.08, 0);
    this.chestNode.position.set(0, 0.12, 0);
    const chestMeshes = new THREE.Group();

    const torso = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.205, 0.24, 12, 20),
      this.jerseyMat,
    );
    torso.castShadow = true;

    const chestBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.214, 0.214, 0.072, 20),
      this.primaryMat,
    );
    chestBand.position.y = 0.05;

    const chestTrim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.217, 0.217, 0.024, 20),
      this.accentMat,
    );
    chestTrim.position.y = 0.008;

    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(0.142, 0.026, 8, 18),
      this.primaryMat,
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.21;

    chestMeshes.add(torso, chestBand, chestTrim, collar);

    // 4 台原版帅气科幻机甲专属胸背装甲/双翼/推进背包
    this.mechaChestOverlays = this.buildMechaChestOverlays(
      navyDarkMat,
      pureWhiteMat,
      titaniumMat,
      goldSatinMat,
    );
    for (const overlay of Object.values(this.mechaChestOverlays)) {
      overlay.visible = false;
      chestMeshes.add(overlay);
    }

    this.chestNode.add(chestMeshes);
    this.proceduralMeshGroups.push(chestMeshes);

    // 4. 精致 2.55 头身潮玩盲盒头部（基准高度 0.49m, 半径 0.245m）
    this.headNode.position.set(0, 0.49, 0);
    const headSphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.245, 24, 20),
      this.skinMat,
    );
    headSphere.castShadow = true;
    this.headNode.add(headSphere);

    for (const sx of [-0.235, 0.235]) {
      const ear = new THREE.Mesh(
        new THREE.SphereGeometry(0.046, 10, 8),
        this.skinMat,
      );
      ear.position.set(sx, -0.01, 0);
      this.sideEarsGroup.add(ear);
    }
    this.headNode.add(this.sideEarsGroup);

    const blushMat = new THREE.MeshBasicMaterial({
      color: '#FF7EA5',
      transparent: true,
      opacity: 0.42,
    });
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(
        new THREE.SphereGeometry(0.029, 12, 10),
        navyDarkMat,
      );
      eye.scale.set(0.95, 1.28, 0.6);
      eye.position.set(sx * 0.082, -0.005, -0.226);

      const shine = new THREE.Mesh(
        new THREE.SphereGeometry(0.011, 6, 6),
        pureWhiteMat,
      );
      shine.position.set(sx * 0.082 + 0.01, 0.008, -0.242);

      const brow = new THREE.Mesh(
        new THREE.BoxGeometry(0.056, 0.013, 0.014),
        this.hairMat,
      );
      brow.position.set(sx * 0.084, 0.042, -0.224);
      brow.rotation.z = isPlayer ? sx * -0.06 : sx * 0.12;

      const cheek = new THREE.Mesh(
        new THREE.CircleGeometry(0.026, 12),
        blushMat,
      );
      cheek.position.set(sx * 0.132, -0.048, -0.214);
      cheek.rotation.y = Math.PI + sx * 0.42;

      this.organicFaceGroup.add(eye, shine, brow, cheek);
    }
    this.headNode.add(this.organicFaceGroup);

    const hairCrown = new THREE.Mesh(
      new THREE.SphereGeometry(0.251, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.48),
      this.hairMat,
    );
    hairCrown.position.y = 0.018;
    const hairTuft = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 10, 10),
      this.hairMat,
    );
    hairTuft.scale.set(1.1, 0.85, 1.25);
    hairTuft.position.set(0, -0.03, 0.242);
    this.baseHairGroup.add(hairCrown, hairTuft);
    this.headNode.add(this.baseHairGroup);

    this.headgearMap = this.buildHeadgearVariants(
      navyDarkMat,
      pureWhiteMat,
      titaniumMat,
      goldSatinMat,
      lilacSatinMat,
    );
    for (const hg of Object.values(this.headgearMap)) {
      this.headNode.add(hg);
    }
    this.setActiveVisorStyle(isPlayer ? 'shiba_ears' : 'fox_headband');

    this.chestNode.add(this.headNode);
    this.proceduralMeshGroups.push(this.headNode);

    // 5. 非持拍平衡手（offShoulder -> offElbow）
    this.offShoulder.position.set(-0.26, 0.11, 0);
    const offSleeve = new THREE.Mesh(
      new THREE.SphereGeometry(0.07, 12, 10),
      this.primaryMat,
    );
    const offUpper = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.05, 0.11, 6, 10),
      this.skinMat,
    );
    offUpper.position.set(0, -0.075, 0);
    this.offShoulder.add(offSleeve, offUpper);

    this.offElbow.position.set(0, -0.14, 0);
    const offForearm = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.048, 0.11, 6, 10),
      this.skinMat,
    );
    offForearm.rotation.x = Math.PI / 2;
    offForearm.position.set(0, 0, -0.075);
    const offWrist = new THREE.Mesh(
      new THREE.CylinderGeometry(0.054, 0.054, 0.042, 12),
      this.accentMat,
    );
    offWrist.rotation.x = Math.PI / 2;
    offWrist.position.set(0, 0, -0.13);
    this.offElbow.add(offForearm, offWrist);
    this.offShoulder.add(this.offElbow);
    this.chestNode.add(this.offShoulder);
    this.proceduralMeshGroups.push(this.offShoulder);

    // 6. 持拍主手臂（hitShoulder -> hitElbow -> paddleGroup）
    this.hitShoulder.position.set(0.27, 0.11, 0);
    const hitArmUpperMeshes = new THREE.Group();
    const hitSleeve = new THREE.Mesh(
      new THREE.SphereGeometry(0.074, 12, 10),
      this.primaryMat,
    );
    const hitUpper = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.053, 0.12, 6, 10),
      this.skinMat,
    );
    hitUpper.rotation.x = Math.PI / 2;
    hitUpper.position.set(0, 0, -0.08);
    hitArmUpperMeshes.add(hitSleeve, hitUpper);
    this.hitShoulder.add(hitArmUpperMeshes);
    this.proceduralMeshGroups.push(hitArmUpperMeshes);

    this.hitElbow.position.set(0, 0, -0.16);
    const hitForearmMeshes = new THREE.Group();
    const hitForearm = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.05, 0.13, 6, 10),
      this.skinMat,
    );
    hitForearm.rotation.x = Math.PI / 2;
    hitForearm.position.set(0, 0, -0.085);
    const wristBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.058, 0.058, 0.046, 12),
      this.accentMat,
    );
    wristBand.rotation.x = Math.PI / 2;
    wristBand.position.set(0, 0, -0.15);
    hitForearmMeshes.add(hitForearm, wristBand);
    this.hitElbow.add(hitForearmMeshes);
    this.proceduralMeshGroups.push(hitForearmMeshes);

    // 共鸣核心球拍
    this.paddleGroup.position.set(0, 0.02, -0.32);
    const grip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.021, 0.024, 0.13, 10),
      navyDarkMat,
    );
    grip.rotation.x = Math.PI * 0.46;
    grip.position.set(0, -0.03, 0.15);

    const throat = new THREE.Mesh(
      new THREE.ConeGeometry(0.056, 0.07, 4),
      this.paddleRimMat,
    );
    throat.rotation.x = -Math.PI * 0.45;
    throat.position.set(0, -0.01, 0.08);

    const rimGuard = new THREE.Mesh(
      buildRoundedPaddleGeometry(0.232, 0.292, 0.058, 0.018),
      this.paddleRimMat,
    );
    rimGuard.castShadow = true;

    const paddleFace = new THREE.Mesh(
      buildRoundedPaddleGeometry(0.198, 0.256, 0.048, 0.024),
      this.paddleFaceMat,
    );
    paddleFace.castShadow = true;

    const coreGem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.036, 0),
      this.paddleCoreMat,
    );
    coreGem.scale.set(1, 1.2, 0.55);
    coreGem.position.set(0, 0.01, 0.01);

    this.proceduralPaddle.add(grip, throat, rimGuard, paddleFace, coreGem);
    this.paddleGroup.add(this.proceduralPaddle, this.customPaddleSlot);
    this.hitElbow.add(this.paddleGroup);
    this.hitShoulder.add(this.hitElbow);
    this.chestNode.add(this.hitShoulder);

    this.waistNode.add(this.chestNode);
    this.hipNode.add(this.waistNode);
    this.bodyGroup.add(this.hipNode, this.customCharSlot);
    this.root.add(this.bodyGroup);

    // 7. 一体化流畅光绘地面能量箭头（单张 512×1024 动态 CanvasTexture Mesh，彻底告别方块拼接塑料感！）
    this.aimArrowGroup.name = 'groundAimArrowGroup';
    let arrowMat: THREE.MeshBasicMaterial;
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 1024;
      let ctx: CanvasRenderingContext2D | null = null;
      try {
        ctx = canvas.getContext('2d');
      } catch {
        ctx = null;
      }
      if (ctx) {
        this.aimArrowCanvas = canvas;
        this.aimArrowCtx = ctx;
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        this.aimArrowTexture = tex;
        arrowMat = new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          opacity: 1,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
      } else {
        arrowMat = new THREE.MeshBasicMaterial({
          color: '#D9FF43',
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
      }
    } else {
      arrowMat = new THREE.MeshBasicMaterial({
        color: '#D9FF43',
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
    }

    this.aimArrowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(ARROW_PLANE_WIDTH, ARROW_PLANE_LENGTH),
      arrowMat,
    );
    this.aimArrowMesh.name = 'luminousGroundArrowMesh';
    this.aimArrowMesh.rotation.x = -Math.PI / 2;
    this.aimArrowMesh.position.set(0, 0.018, ARROW_PLANE_CENTER_Z);
    this.aimArrowMesh.renderOrder = 14;
    this.aimArrowGroup.add(this.aimArrowMesh);

    if (this.role === 'ai') {
      this.aimArrowGroup.visible = false;
    }
    this.root.add(this.aimArrowGroup);

    // 其余地面战术辅视
    this.chargeArcMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.46, 0.56, 36),
      new THREE.MeshBasicMaterial({
        color: '#C4FF0E',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
      }),
    );
    this.chargeArcMesh.rotation.x = -Math.PI / 2;
    this.chargeArcMesh.position.y = 0.014;
    this.chargeArcMesh.visible = false;
    this.root.add(this.chargeArcMesh);

    this.overdriveAuraMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.54, 0.72, 40),
      new THREE.MeshBasicMaterial({
        color: '#FF2E54',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
      }),
    );
    this.overdriveAuraMesh.rotation.x = -Math.PI / 2;
    this.overdriveAuraMesh.position.y = 0.018;
    this.overdriveAuraMesh.visible = false;
    this.root.add(this.overdriveAuraMesh);

    this.flowHaloMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.38, 0.45, 32),
      new THREE.MeshBasicMaterial({
        color: '#00D1FF',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.76,
        depthWrite: false,
      }),
    );
    this.flowHaloMesh.rotation.x = -Math.PI / 2;
    this.flowHaloMesh.position.y = 0.92;
    this.flowHaloMesh.visible = false;
    this.bodyGroup.add(this.flowHaloMesh);

    this.guardGroup.position.y = 0.013;
    const segSpan = (Math.PI * 2) / 3 - 0.24;
    for (let i = 0; i < 3; i++) {
      const startAngle = i * ((Math.PI * 2) / 3) + 0.12;
      const segMesh = new THREE.Mesh(
        new THREE.RingGeometry(0.38, 0.44, 16, 1, startAngle, segSpan),
        new THREE.MeshBasicMaterial({
          color: '#00C968',
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
        }),
      );
      segMesh.rotation.x = -Math.PI / 2;
      this.guardSegments.push(segMesh);
      this.guardGroup.add(segMesh);
    }
    this.root.add(this.guardGroup);

    this.swingArcMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.34, 0.64, 24, 1, -0.75, 1.5),
      new THREE.MeshBasicMaterial({
        color: '#C4FF0E',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.84,
        depthWrite: false,
      }),
    );
    this.swingArcMesh.rotation.x = -Math.PI / 2;
    this.swingArcMesh.position.set(0, 0.78, -0.18);
    this.swingArcMesh.visible = false;
    this.bodyGroup.add(this.swingArcMesh);

    this.reachRing = new THREE.Mesh(
      new THREE.RingGeometry(
        REACH_CONFIG.standardReachRadius - 0.04,
        REACH_CONFIG.standardReachRadius,
        48,
      ),
      new THREE.MeshBasicMaterial({
        color: '#00D1FF',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.58,
      }),
    );
    this.reachRing.rotation.x = -Math.PI / 2;
    this.reachRing.position.y = 0.012;
    this.reachRing.visible = false;
    this.root.add(this.reachRing);

    scene.add(this.root);
  }

  /**
   * 建造 4 台原版帅气科幻悬浮机甲专属无腿推进下身（彻底告别幼龄感！）
   */
  private buildMechaLowerPods(
    navyDarkMat: THREE.Material,
    pureWhiteMat: THREE.Material,
    titaniumMat: THREE.Material,
    goldSatinMat: THREE.Material,
  ): Record<RobotVisorStyle, THREE.Group> {
    const jadeCarbonMat = new THREE.MeshStandardMaterial({
      color: '#152822',
      roughness: 0.52,
      metalness: 0.12,
    });
    const emeraldSatinMat = new THREE.MeshStandardMaterial({
      color: '#00C864',
      roughness: 0.5,
      metalness: 0.12,
    });
    const sunGoldSatinMat = new THREE.MeshStandardMaterial({
      color: '#FFB000',
      roughness: 0.5,
      metalness: 0.14,
    });
    const emeraldGlowMat = new THREE.MeshBasicMaterial({ color: '#00FF88' });
    const limeGlowMat = new THREE.MeshBasicMaterial({ color: '#C4FF0E' });
    const crimsonGlowMat = new THREE.MeshBasicMaterial({ color: '#FF2E54' });

    // 1. 翠影·疾风号 (bubble_bot)：翡翠翠绿 #00C864 + 太阳金 #FFB000 + 深墨玉碳纤 #152822 疾风推进锥尾
    const pulsePod = new THREE.Group();
    const pulseBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.095, 0.34, 18),
      emeraldSatinMat,
    );
    pulseBody.position.y = -0.09;
    pulseBody.castShadow = true;
    const pulseCarbonTrim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.145, 0.105, 0.11, 16),
      jadeCarbonMat,
    );
    pulseCarbonTrim.position.y = -0.2;
    const pulseCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.188, 0.022, 8, 20),
      sunGoldSatinMat,
    );
    pulseCollar.rotation.x = Math.PI / 2;
    pulseCollar.position.y = 0.04;
    const pulseNozzle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.112, 0.09, 14),
      jadeCarbonMat,
    );
    pulseNozzle.position.y = -0.28;
    const pulseFlame = new THREE.Mesh(
      new THREE.TorusGeometry(0.084, 0.017, 8, 18),
      emeraldGlowMat,
    );
    pulseFlame.rotation.x = Math.PI / 2;
    pulseFlame.position.y = -0.32;
    for (const sx of [-1, 1]) {
      const fin = new THREE.Mesh(
        new THREE.BoxGeometry(0.034, 0.28, 0.13),
        jadeCarbonMat,
      );
      fin.position.set(sx * 0.205, -0.14, 0.04);
      fin.rotation.z = sx * 0.22;
      const finTrim = new THREE.Mesh(
        new THREE.BoxGeometry(0.038, 0.24, 0.032),
        sunGoldSatinMat,
      );
      finTrim.position.set(sx * 0.215, -0.14, -0.02);
      finTrim.rotation.z = sx * 0.22;
      pulsePod.add(fin, finTrim);
    }
    pulsePod.add(pulseBody, pulseCarbonTrim, pulseCollar, pulseNozzle, pulseFlame);

    // 2. 零号·白星 (egg_bot / hover_bot_white)：经典流线白蓝悬浮推进舱 + 青柠发光带
    const whiteStarPod = new THREE.Group();
    const wsShell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.21, 0.115, 0.34, 20),
      pureWhiteMat,
    );
    wsShell.position.y = -0.08;
    wsShell.castShadow = true;
    const wsBlueBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.125, 0.105, 0.07, 18),
      this.primaryMat,
    );
    wsBlueBand.position.y = -0.24;
    const wsLimeTrim = new THREE.Mesh(
      new THREE.TorusGeometry(0.19, 0.014, 8, 22),
      limeGlowMat,
    );
    wsLimeTrim.rotation.x = Math.PI / 2;
    wsLimeTrim.position.y = -0.02;
    const wsNozzle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.105, 0.08, 16),
      titaniumMat,
    );
    wsNozzle.position.y = -0.3;
    whiteStarPod.add(wsShell, wsBlueBand, wsLimeTrim, wsNozzle);

    // 3. 星冕·薇拉 (clock_bot / hover_astral_pixie)：象牙金优雅双翼裙甲 + 旋转鎏金星轨陀螺底座
    const veraPod = new THREE.Group();
    const veraCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.12, 0.26, 18),
      pureWhiteMat,
    );
    veraCore.position.y = -0.06;
    veraCore.castShadow = true;
    for (const sx of [-1, 1]) {
      const skirtWing = new THREE.Mesh(
        new THREE.BoxGeometry(0.055, 0.32, 0.22),
        goldSatinMat,
      );
      skirtWing.position.set(sx * 0.22, -0.08, 0.02);
      skirtWing.rotation.z = sx * 0.42;
      skirtWing.castShadow = true;
      veraPod.add(skirtWing);
    }
    this.veraGyroSpinGroup.position.set(0, -0.24, 0);
    const gyroRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.145, 0.018, 8, 22),
      goldSatinMat,
    );
    gyroRing.rotation.x = Math.PI / 2;
    const gyroFinA = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.06, 4),
      goldSatinMat,
    );
    gyroFinA.rotation.x = Math.PI;
    const gyroBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.105, 0.14, 16),
      goldSatinMat,
    );
    gyroBase.position.y = -0.08;
    this.veraGyroSpinGroup.add(gyroRing, gyroFinA, gyroBase);
    veraPod.add(veraCore, this.veraGyroSpinGroup);

    // 4. 曜星·V型 (crown_bot / hover_bot_rival)：重装双刃侧翼安定鳍 + 中央暗金矢量喷口
    const rivalPod = new THREE.Group();
    const rivalPelvis = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.12, 0.22, 8),
      titaniumMat,
    );
    rivalPelvis.position.y = -0.05;
    rivalPelvis.castShadow = true;
    const rivalJet = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.07, 0.24, 12),
      navyDarkMat,
    );
    rivalJet.position.y = -0.22;
    const rivalGlow = new THREE.Mesh(
      new THREE.TorusGeometry(0.072, 0.016, 8, 16),
      crimsonGlowMat,
    );
    rivalGlow.rotation.x = Math.PI / 2;
    rivalGlow.position.y = -0.34;
    for (const sx of [-1, 1]) {
      const bladeFin = new THREE.Mesh(
        new THREE.ConeGeometry(0.085, 0.44, 4),
        titaniumMat,
      );
      bladeFin.rotation.x = Math.PI;
      bladeFin.position.set(sx * 0.21, -0.18, 0.02);
      bladeFin.rotation.z = sx * -0.1;
      bladeFin.castShadow = true;
      rivalPod.add(bladeFin);
    }
    rivalPod.add(rivalPelvis, rivalJet, rivalGlow);

    return {
      bubble_bot: pulsePod,
      egg_bot: whiteStarPod,
      clock_bot: veraPod,
      crown_bot: rivalPod,
    };
  }

  /**
   * 建造 4 台原版科幻悬浮机甲专属胸背装甲（脉冲双翼 / 零号能源环 / 星冕星芒 / 曜星重装双推进器）
   */
  private buildMechaChestOverlays(
    navyDarkMat: THREE.Material,
    _pureWhiteMat: THREE.Material,
    titaniumMat: THREE.Material,
    goldSatinMat: THREE.Material,
  ): Record<RobotVisorStyle, THREE.Group> {
    const jadeCarbonMat = new THREE.MeshStandardMaterial({
      color: '#152822',
      roughness: 0.52,
      metalness: 0.12,
    });
    const emeraldSatinMat = new THREE.MeshStandardMaterial({
      color: '#00C864',
      roughness: 0.5,
      metalness: 0.12,
    });
    const sunGoldSatinMat = new THREE.MeshStandardMaterial({
      color: '#FFB000',
      roughness: 0.5,
      metalness: 0.14,
    });
    const cyanGlowMat = new THREE.MeshBasicMaterial({ color: '#00D1FF' });
    const limeGlowMat = new THREE.MeshBasicMaterial({ color: '#C4FF0E' });
    const emeraldGlowMat = new THREE.MeshBasicMaterial({ color: '#00FF88' });
    const lilacGlowMat = new THREE.MeshBasicMaterial({ color: '#C084FC' });
    const crimsonGlowMat = new THREE.MeshBasicMaterial({ color: '#FF2E54' });

    // 1. 翠影·疾风号 (bubble_bot)：对称后掠翡翠翠绿+太阳金疾风双翼 + 墨玉碳纤肩甲 + 翠金能源胸核
    const pulseOverlay = new THREE.Group();
    const pCoreOuter = new THREE.Mesh(
      new THREE.TorusGeometry(0.068, 0.015, 8, 18),
      sunGoldSatinMat,
    );
    pCoreOuter.position.set(0, 0.06, -0.214);
    const pCoreInner = new THREE.Mesh(
      new THREE.CircleGeometry(0.052, 16),
      emeraldGlowMat,
    );
    pCoreInner.rotation.y = Math.PI;
    pCoreInner.position.set(0, 0.06, -0.218);
    pulseOverlay.add(pCoreOuter, pCoreInner);
    for (const sx of [-1, 1]) {
      // 流线墨玉翠金肩甲
      const shoulder = new THREE.Mesh(
        new THREE.BoxGeometry(0.145, 0.105, 0.17),
        emeraldSatinMat,
      );
      shoulder.position.set(sx * 0.27, 0.12, 0);
      shoulder.rotation.z = sx * -0.24;
      shoulder.castShadow = true;

      // 主后掠翠绿疾风翼
      const wingMain = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.092, 0.036),
        emeraldSatinMat,
      );
      wingMain.position.set(sx * 0.36, 0.15, 0.22);
      wingMain.rotation.z = sx * 0.38;
      wingMain.rotation.y = sx * -0.34;
      wingMain.castShadow = true;

      // 太阳金锋锐前缘刃
      const wingGoldEdge = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.034, 0.044),
        sunGoldSatinMat,
      );
      wingGoldEdge.position.set(sx * 0.38, 0.205, 0.22);
      wingGoldEdge.rotation.z = sx * 0.38;
      wingGoldEdge.rotation.y = sx * -0.34;

      // 墨玉碳纤副风翼
      const wingSub = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.058, 0.032),
        jadeCarbonMat,
      );
      wingSub.position.set(sx * 0.3, 0.02, 0.24);
      wingSub.rotation.z = sx * -0.16;
      wingSub.rotation.y = sx * -0.3;

      pulseOverlay.add(shoulder, wingMain, wingGoldEdge, wingSub);
    }

    // 2. 零号·白星 (egg_bot)：胸口标志性荧光青柠能源圆环 + 蓝白流线胸甲
    const whiteStarOverlay = new THREE.Group();
    const wsCoreRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.068, 0.015, 8, 20),
      limeGlowMat,
    );
    wsCoreRing.position.set(0, 0.065, -0.215);
    const wsCoreCenter = new THREE.Mesh(
      new THREE.CircleGeometry(0.056, 16),
      this.primaryMat,
    );
    wsCoreCenter.rotation.y = Math.PI;
    wsCoreCenter.position.set(0, 0.065, -0.212);
    whiteStarOverlay.add(wsCoreRing, wsCoreCenter);

    // 3. 星冕·薇拉 (clock_bot)：鎏金肩关节球 + 胸口紫水晶四芒星能源灯
    const veraOverlay = new THREE.Group();
    const veraStar = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.052, 0),
      lilacGlowMat,
    );
    veraStar.scale.set(1, 1.25, 0.38);
    veraStar.position.set(0, 0.08, -0.215);
    veraOverlay.add(veraStar);
    for (const sx of [-0.25, 0.25]) {
      const goldJoint = new THREE.Mesh(
        new THREE.SphereGeometry(0.068, 12, 10),
        goldSatinMat,
      );
      goldJoint.position.set(sx, 0.11, 0);
      veraOverlay.add(goldJoint);
    }

    // 4. 曜星·V型 (crown_bot / hover_bot_rival)：重装双肩甲 + 背后高耸双矢量推进器背包 + V型银甲胸盾
    const rivalOverlay = new THREE.Group();
    const chestPlate = new THREE.Mesh(
      new THREE.ConeGeometry(0.22, 0.24, 4),
      titaniumMat,
    );
    chestPlate.rotation.x = Math.PI;
    chestPlate.rotation.y = Math.PI / 4;
    chestPlate.scale.set(1.05, 1, 0.55);
    chestPlate.position.set(0, 0.06, -0.18);
    rivalOverlay.add(chestPlate);
    for (const sx of [-1, 1]) {
      // 棱角钛银重装肩甲
      const pauldron = new THREE.Mesh(
        new THREE.BoxGeometry(0.17, 0.13, 0.2),
        titaniumMat,
      );
      pauldron.position.set(sx * 0.29, 0.14, 0);
      pauldron.rotation.z = sx * -0.22;
      pauldron.castShadow = true;

      // 背后倾斜高耸双矢量推进器
      const thrusterPack = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.34, 0.16),
        navyDarkMat,
      );
      thrusterPack.position.set(sx * 0.2, 0.2, 0.22);
      thrusterPack.rotation.z = sx * -0.34;
      thrusterPack.rotation.x = 0.22;
      thrusterPack.castShadow = true;

      const ventGlow = new THREE.Mesh(
        new THREE.BoxGeometry(0.118, 0.032, 0.165),
        cyanGlowMat,
      );
      ventGlow.position.set(sx * 0.22, 0.28, 0.23);
      ventGlow.rotation.z = sx * -0.34;
      ventGlow.rotation.x = 0.22;

      const redStripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.025, 0.02),
        crimsonGlowMat,
      );
      redStripe.position.set(sx * 0.12, 0.03, -0.228);
      redStripe.rotation.z = sx * 0.38;

      rivalOverlay.add(pauldron, thrusterPack, ventGlow, redStripe);
    }

    return {
      bubble_bot: pulseOverlay,
      egg_bot: whiteStarOverlay,
      clock_bot: veraOverlay,
      crown_bot: rivalOverlay,
    };
  }

  /**
   * 建造全部 10 套角色头饰与 4 台原版帅气科幻机甲头盔（全部丝缎质感 roughness 0.50~0.58, metalness 0.04~0.14）
   */
  private buildHeadgearVariants(
    navyDarkMat: THREE.Material,
    pureWhiteMat: THREE.Material,
    titaniumMat: THREE.Material,
    goldSatinMat: THREE.Material,
    lilacSatinMat: THREE.Material,
  ): Record<VisorStyle, THREE.Group> {
    const makeSportBand = () => {
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(0.252, 0.252, 0.044, 22),
        this.primaryMat,
      );
      band.position.y = 0.045;
      return band;
    };

    const visorObsidianMat = new THREE.MeshStandardMaterial({
      color: '#0B1326',
      roughness: 0.5,
      metalness: 0.14,
    });

    // 1. 'shiba_ears' — 糯米团：潮玩运动耳机发带 + 雕塑感双柴耳
    const shibaGroup = new THREE.Group();
    shibaGroup.add(makeSportBand());
    for (const sx of [-1, 1]) {
      const earOuter = new THREE.Mesh(
        new THREE.ConeGeometry(0.082, 0.165, 10),
        this.hairMat,
      );
      earOuter.scale.set(1, 1, 0.65);
      earOuter.position.set(sx * 0.155, 0.245, -0.01);
      earOuter.rotation.z = sx * -0.34;
      const earInner = new THREE.Mesh(
        new THREE.ConeGeometry(0.048, 0.11, 8),
        pureWhiteMat,
      );
      earInner.scale.set(1, 1, 0.55);
      earInner.position.set(sx * 0.155, 0.242, -0.036);
      earInner.rotation.z = sx * -0.34;
      const earPod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.062, 0.062, 0.042, 12),
        this.accentMat,
      );
      earPod.rotation.z = Math.PI / 2;
      earPod.position.set(sx * 0.25, -0.01, 0);
      shibaGroup.add(earOuter, earInner, earPod);
    }

    // 2. 'bun_ribbons' — 糖圆：潮玩双丸子头 + 高饱和飘带发环
    const bunGroup = new THREE.Group();
    bunGroup.add(makeSportBand());
    for (const sx of [-1, 1]) {
      const bun = new THREE.Mesh(
        new THREE.SphereGeometry(0.105, 16, 14),
        this.hairMat,
      );
      bun.position.set(sx * 0.19, 0.23, 0.02);
      bun.castShadow = true;

      const ribbonRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.08, 0.022, 8, 18),
        this.accentMat,
      );
      ribbonRing.position.set(sx * 0.165, 0.19, 0.02);
      ribbonRing.rotation.y = Math.PI / 2;
      ribbonRing.rotation.x = sx * 0.65;

      const ribbonTail = new THREE.Mesh(
        new THREE.BoxGeometry(0.042, 0.18, 0.018),
        this.accentMat,
      );
      ribbonTail.position.set(sx * 0.23, 0.12, 0.09);
      ribbonTail.rotation.z = sx * 0.36;
      ribbonTail.rotation.x = 0.28;
      bunGroup.add(bun, ribbonRing, ribbonTail);
    }

    // 3. 'otter_goggles' — 泡泡海獭：潮流冲浪护目镜 + 雕塑感圆耳
    const otterGroup = new THREE.Group();
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(
        new THREE.SphereGeometry(0.062, 12, 10),
        this.hairMat,
      );
      ear.scale.set(1, 0.9, 0.68);
      ear.position.set(sx * 0.205, 0.165, 0.02);
      otterGroup.add(ear);
    }
    const goggleStrap = new THREE.Mesh(
      new THREE.TorusGeometry(0.248, 0.024, 8, 24),
      this.accentMat,
    );
    goggleStrap.rotation.x = Math.PI / 2 - 0.34;
    goggleStrap.position.set(0, 0.105, -0.01);
    otterGroup.add(goggleStrap);
    const lensMat = new THREE.MeshStandardMaterial({
      color: '#00D1FF',
      roughness: 0.5,
      metalness: 0.12,
    });
    for (const sx of [-0.082, 0.082]) {
      const goggleRim = new THREE.Mesh(
        new THREE.TorusGeometry(0.058, 0.018, 8, 16),
        this.accentMat,
      );
      goggleRim.position.set(sx, 0.14, -0.218);
      goggleRim.rotation.x = -0.34;
      const goggleLens = new THREE.Mesh(
        new THREE.CircleGeometry(0.05, 14),
        lensMat,
      );
      goggleLens.position.set(sx, 0.14, -0.224);
      goggleLens.rotation.y = Math.PI;
      goggleLens.rotation.x = 0.34;
      otterGroup.add(goggleRim, goggleLens);
    }

    // 4. 'panda_bamboo' — 团团熊猫：国潮竹编宗师斗笠 + 熊猫圆耳
    const pandaGroup = new THREE.Group();
    const bambooHat = new THREE.Mesh(
      new THREE.ConeGeometry(0.38, 0.16, 20),
      goldSatinMat,
    );
    bambooHat.position.y = 0.23;
    bambooHat.castShadow = true;
    const hatBand = new THREE.Mesh(
      new THREE.TorusGeometry(0.18, 0.02, 8, 20),
      this.primaryMat,
    );
    hatBand.rotation.x = Math.PI / 2;
    hatBand.position.y = 0.205;
    for (const sx of [-0.19, 0.19]) {
      const pandaEar = new THREE.Mesh(
        new THREE.SphereGeometry(0.074, 12, 10),
        navyDarkMat,
      );
      pandaEar.position.set(sx, 0.19, 0.02);
      const patch = new THREE.Mesh(
        new THREE.SphereGeometry(0.048, 10, 8),
        navyDarkMat,
      );
      patch.scale.set(1.1, 1.25, 0.45);
      patch.position.set(sx * 0.43, -0.005, -0.214);
      pandaGroup.add(pandaEar, patch);
    }
    pandaGroup.add(bambooHat, hatBand);

    // 5. 'fox_headband' — 小辣椒：高饱和竞技发带 + 锐气潮玩狐耳
    const foxGroup = new THREE.Group();
    const headband = new THREE.Mesh(
      new THREE.TorusGeometry(0.246, 0.032, 10, 26),
      pureWhiteMat,
    );
    headband.rotation.x = Math.PI / 2 - 0.1;
    headband.position.set(0, 0.082, 0);
    foxGroup.add(headband);
    for (const sx of [-1, 1]) {
      const foxEar = new THREE.Mesh(
        new THREE.ConeGeometry(0.088, 0.21, 8),
        this.hairMat,
      );
      foxEar.scale.set(1, 1, 0.65);
      foxEar.position.set(sx * 0.155, 0.255, -0.01);
      foxEar.rotation.z = sx * -0.32;
      const foxIn = new THREE.Mesh(
        new THREE.ConeGeometry(0.05, 0.135, 8),
        pureWhiteMat,
      );
      foxIn.scale.set(1, 1, 0.55);
      foxIn.position.set(sx * 0.155, 0.252, -0.036);
      foxIn.rotation.z = sx * -0.32;
      const tail = new THREE.Mesh(
        new THREE.BoxGeometry(0.036, 0.16, 0.016),
        pureWhiteMat,
      );
      tail.position.set(sx * 0.055, 0.03, 0.29);
      tail.rotation.x = 0.55;
      tail.rotation.z = sx * -0.24;
      foxGroup.add(foxEar, foxIn, tail);
    }

    // 6. 'cat_beanie' — 可可猫：高饱和潮酷猫耳针织冷帽
    const catBeanieGroup = new THREE.Group();
    const beanieDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.52),
      this.primaryMat,
    );
    beanieDome.position.set(0, 0.03, 0);
    beanieDome.castShadow = true;
    const beanieCuff = new THREE.Mesh(
      new THREE.TorusGeometry(0.248, 0.042, 10, 26),
      this.accentMat,
    );
    beanieCuff.rotation.x = Math.PI / 2;
    beanieCuff.position.set(0, 0.052, 0);
    catBeanieGroup.add(beanieDome, beanieCuff);
    for (const sx of [-1, 1]) {
      const catEar = new THREE.Mesh(
        new THREE.ConeGeometry(0.078, 0.15, 4),
        this.primaryMat,
      );
      catEar.position.set(sx * 0.145, 0.26, -0.01);
      catEar.rotation.y = Math.PI / 4;
      catEar.rotation.z = sx * -0.22;
      catBeanieGroup.add(catEar);
    }

    // 7. 'bubble_bot' — 翠影·疾风号（翡翠翠绿 #00C864 流线头盔 + 太阳金冠刃 + 深墨玉面罩 + 荧光青金锐眼）
    const jadeCarbonHeadMat = new THREE.MeshStandardMaterial({
      color: '#152822',
      roughness: 0.52,
      metalness: 0.12,
    });
    const emeraldHeadMat = new THREE.MeshStandardMaterial({
      color: '#00C864',
      roughness: 0.5,
      metalness: 0.12,
    });
    const sunGoldHeadMat = new THREE.MeshStandardMaterial({
      color: '#FFB000',
      roughness: 0.5,
      metalness: 0.14,
    });
    const pulseBotGroup = new THREE.Group();
    const pulseHelmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.252, 24, 18),
      emeraldHeadMat,
    );
    pulseHelmet.scale.set(1.02, 0.96, 1.08);
    const pulseVisor = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 20, 14),
      jadeCarbonHeadMat,
    );
    pulseVisor.scale.set(1.04, 0.64, 0.62);
    pulseVisor.position.set(0, -0.008, -0.148);
    const limeGoldEyeMat = new THREE.MeshBasicMaterial({ color: '#D9FF3F' });
    const crestCenter = new THREE.Mesh(
      new THREE.BoxGeometry(0.038, 0.12, 0.3),
      sunGoldHeadMat,
    );
    crestCenter.position.set(0, 0.245, 0.02);
    crestCenter.rotation.x = -0.18;
    pulseBotGroup.add(pulseHelmet, pulseVisor, crestCenter);

    for (const sx of [-1, 1]) {
      // 荧光青金锐利疾风眼
      const pulseEye = new THREE.Mesh(
        new THREE.PlaneGeometry(0.084, 0.03),
        limeGoldEyeMat,
      );
      pulseEye.position.set(sx * 0.078, 0.004, -0.282);
      pulseEye.rotation.y = Math.PI;
      pulseEye.rotation.z = sx * 0.2;

      // 对称后掠翡翠+太阳金风翼耳鳍
      const aeroFin = new THREE.Mesh(
        new THREE.BoxGeometry(0.034, 0.25, 0.115),
        emeraldHeadMat,
      );
      aeroFin.position.set(sx * 0.265, 0.115, 0.02);
      aeroFin.rotation.z = sx * -0.28;
      aeroFin.rotation.x = -0.24;

      const aeroGoldRim = new THREE.Mesh(
        new THREE.BoxGeometry(0.038, 0.22, 0.032),
        sunGoldHeadMat,
      );
      aeroGoldRim.position.set(sx * 0.275, 0.125, -0.032);
      aeroGoldRim.rotation.z = sx * -0.28;
      aeroGoldRim.rotation.x = -0.24;

      pulseBotGroup.add(pulseEye, aeroFin, aeroGoldRim);
    }

    // 8. 'egg_bot' — 零号·白星（原版 hover_bot_white：流线珍珠白圆盔 + 后掠蓝白双耳鳍 + 宽屏电青弧眼 ^ ^）
    const whiteStarGroup = new THREE.Group();
    const wsHelmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.255, 24, 18),
      pureWhiteMat,
    );
    wsHelmet.scale.set(1.06, 0.94, 0.98);
    const wsVisor = new THREE.Mesh(
      new THREE.SphereGeometry(0.228, 20, 14),
      visorObsidianMat,
    );
    wsVisor.scale.set(1.06, 0.72, 0.56);
    wsVisor.position.set(0, -0.005, -0.15);
    const wsCyanMat = new THREE.MeshBasicMaterial({ color: '#00E5FF' });
    whiteStarGroup.add(wsHelmet, wsVisor);

    for (const sx of [-1, 1]) {
      // 标志性 ^ ^ 发光电青弯弧像素眼
      const eyeArc = new THREE.Mesh(
        new THREE.TorusGeometry(0.036, 0.011, 6, 12, Math.PI),
        wsCyanMat,
      );
      eyeArc.position.set(sx * 0.082, 0.002, -0.278);

      // 标志性蓝白后掠机甲耳翼
      const earBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.068, 0.068, 0.048, 14),
        this.primaryMat,
      );
      earBase.rotation.z = Math.PI / 2;
      earBase.position.set(sx * 0.27, 0.01, 0);
      const earWing = new THREE.Mesh(
        new THREE.BoxGeometry(0.032, 0.22, 0.088),
        this.primaryMat,
      );
      earWing.position.set(sx * 0.29, 0.13, 0.01);
      earWing.rotation.z = sx * -0.22;
      whiteStarGroup.add(eyeArc, earBase, earWing);
    }

    // 9. 'clock_bot' — 星冕·薇拉（原版 hover_astral_pixie：瓷白星穹偶颜 + 飘逸薰衣草波浪发 + 三星鎏金星冕发冠）
    const veraGroup = new THREE.Group();
    const veraFace = new THREE.Mesh(
      new THREE.SphereGeometry(0.246, 24, 20),
      pureWhiteMat,
    );
    const veraHairCrown = new THREE.Mesh(
      new THREE.SphereGeometry(0.256, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.54),
      lilacSatinMat,
    );
    veraHairCrown.position.y = 0.015;
    // 两侧与后方优雅波浪长发
    const veraBackHair = new THREE.Mesh(
      new THREE.ConeGeometry(0.27, 0.42, 14),
      lilacSatinMat,
    );
    veraBackHair.position.set(0, -0.14, 0.16);
    veraBackHair.rotation.x = 0.34;
    // 鎏金三星冠发箍
    const tiaraArc = new THREE.Mesh(
      new THREE.TorusGeometry(0.252, 0.022, 8, 24, Math.PI),
      goldSatinMat,
    );
    tiaraArc.position.set(0, 0.045, -0.05);
    const centerStar = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.068, 0),
      goldSatinMat,
    );
    centerStar.scale.set(1, 1.15, 0.45);
    centerStar.position.set(0, 0.295, -0.06);
    veraGroup.add(veraFace, veraHairCrown, veraBackHair, tiaraArc, centerStar);

    const lilacEyeMat = new THREE.MeshBasicMaterial({ color: '#A855F7' });
    for (const sx of [-1, 1]) {
      const sideStar = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.044, 0),
        goldSatinMat,
      );
      sideStar.scale.set(1, 1.1, 0.45);
      sideStar.position.set(sx * 0.145, 0.245, -0.06);
      const starEye = new THREE.Mesh(
        new THREE.CircleGeometry(0.036, 14),
        lilacEyeMat,
      );
      starEye.position.set(sx * 0.082, -0.012, -0.245);
      starEye.rotation.y = Math.PI;
      const eyeHighlight = new THREE.Mesh(
        new THREE.CircleGeometry(0.014, 10),
        new THREE.MeshBasicMaterial({ color: '#FFFFFF' }),
      );
      eyeHighlight.position.set(sx * 0.082 + 0.01, 0.002, -0.248);
      eyeHighlight.rotation.y = Math.PI;
      veraGroup.add(sideStar, starEye, eyeHighlight);
    }

    // 10. 'crown_bot' — 曜星·V型（原版 hover_bot_rival：暗钛锐角机甲头盔 + 高耸双 V 角冠 + 酷炫橙红棱镜战眼）
    const rivalGroup = new THREE.Group();
    const rivalHelmet = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.248, 2),
      navyDarkMat,
    );
    rivalHelmet.scale.set(0.96, 1.04, 1.06);
    const rivalFaceVisor = new THREE.Mesh(
      new THREE.ConeGeometry(0.21, 0.28, 6),
      visorObsidianMat,
    );
    rivalFaceVisor.rotation.x = Math.PI;
    rivalFaceVisor.scale.set(0.95, 1, 0.55);
    rivalFaceVisor.position.set(0, -0.02, -0.175);
    const browShield = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.055, 0.18),
      titaniumMat,
    );
    browShield.position.set(0, 0.12, -0.15);
    browShield.rotation.x = 0.24;
    rivalGroup.add(rivalHelmet, rivalFaceVisor, browShield);

    const amberOpticMat = new THREE.MeshBasicMaterial({ color: '#FF6B00' });
    for (const sx of [-1, 1]) {
      // 标志性高耸后掠 V 型机甲角冠
      const vHorn = new THREE.Mesh(
        new THREE.ConeGeometry(0.044, 0.28, 4),
        titaniumMat,
      );
      vHorn.position.set(sx * 0.15, 0.27, -0.02);
      vHorn.rotation.z = sx * -0.42;
      vHorn.rotation.x = -0.22;

      // 侧颊机甲护翼
      const cheekGuard = new THREE.Mesh(
        new THREE.BoxGeometry(0.036, 0.18, 0.12),
        titaniumMat,
      );
      cheekGuard.position.set(sx * 0.22, -0.02, -0.08);
      cheekGuard.rotation.z = sx * 0.18;

      // 锐利橙金像素战眼
      const rivalEye = new THREE.Mesh(
        new THREE.PlaneGeometry(0.078, 0.026),
        amberOpticMat,
      );
      rivalEye.position.set(sx * 0.074, 0.008, -0.268);
      rivalEye.rotation.y = Math.PI;
      rivalEye.rotation.z = sx * 0.28;

      rivalGroup.add(vHorn, cheekGuard, rivalEye);
    }

    return {
      shiba_ears: shibaGroup,
      bun_ribbons: bunGroup,
      otter_goggles: otterGroup,
      panda_bamboo: pandaGroup,
      fox_headband: foxGroup,
      cat_beanie: catBeanieGroup,
      bubble_bot: pulseBotGroup,
      egg_bot: whiteStarGroup,
      clock_bot: veraGroup,
      crown_bot: rivalGroup,
    };
  }

  private setActiveVisorStyle(style: VisorStyle): void {
    this.activeVisorStyle = style;
    for (const [key, grp] of Object.entries(this.headgearMap) as [
      VisorStyle,
      THREE.Group,
    ][]) {
      grp.visible = key === style;
    }

    const isRobot =
      style === 'bubble_bot' ||
      style === 'egg_bot' ||
      style === 'clock_bot' ||
      style === 'crown_bot';

    // 4 台原版悬浮机甲隐藏运动双腿与常规短裤，展示流线悬浮推进器底座与专属胸背装甲！
    this.organicFaceGroup.visible = !isRobot;
    this.sideEarsGroup.visible = !isRobot;
    this.baseHairGroup.visible = !isRobot && style !== 'cat_beanie';

    const showLegs = !isRobot && this.customAsset === null;
    this.pelvisMeshes.visible = showLegs;
    this.leftHip.visible = showLegs;
    this.rightHip.visible = showLegs;

    for (const [rKey, pod] of Object.entries(this.mechaLowerPods) as [
      RobotVisorStyle,
      THREE.Group,
    ][]) {
      pod.visible = isRobot && rKey === style && this.customAsset === null;
    }
    for (const [rKey, overlay] of Object.entries(this.mechaChestOverlays) as [
      RobotVisorStyle,
      THREE.Group,
    ][]) {
      overlay.visible = isRobot && rKey === style;
    }
  }

  /**
   * 实时应用 10 位潮玩角色与 10 把本命球拍的高饱和纯色丝缎材质与悬浮机甲属性
   */
  public applyCharacterVisuals(
    charProfile: CharacterProfile,
    paddleProfile: CorePaddleProfile,
  ): void {
    const pal = charProfile.palette;
    this.skinMat.color.set(pal.skinHex);
    this.jerseyMat.color.set(pal.jerseyHex);
    this.shortsMat.color.set(pal.shortsHex);
    this.primaryMat.color.set(pal.primaryHex);
    this.accentMat.color.set(pal.accentHex);
    this.hairMat.color.set(pal.hairHex);

    if (charProfile.isHover) {
      this.jerseyMat.roughness = 0.5;
      this.jerseyMat.metalness = 0.14;
      this.primaryMat.roughness = 0.5;
      this.primaryMat.metalness = 0.14;
    } else {
      this.jerseyMat.roughness = 0.56;
      this.jerseyMat.metalness = 0.05;
      this.primaryMat.roughness = 0.52;
      this.primaryMat.metalness = 0.08;
    }
    this.setActiveVisorStyle(pal.visorStyle);

    this.paddleFaceMat.color.set(paddleProfile.primaryHex);
    this.paddleRimMat.color.set(paddleProfile.accentHex);
    this.paddleCoreMat.color.set(paddleProfile.trailHex);
    (this.overdriveAuraMesh.material as THREE.MeshBasicMaterial).color.set(
      paddleProfile.trailHex,
    );
    (this.hoverCushionRing.material as THREE.MeshBasicMaterial).color.set(
      pal.primaryHex,
    );

    this.charDefaultHover = charProfile.isHover;
    if (this.hoverOverride === null) {
      this.hoverMode = charProfile.isHover;
    }
    this.hoverCushionRing.visible = this.hoverMode;
  }

  public setCustomCharacterAsset(asset: NormalizedCharacterAsset | null): void {
    // 切换或卸载角色前先安全摘下球拍与手部挂点，防止误释放球拍几何体/贴图资源
    if (this.handPaddleMount.parent) {
      this.handPaddleMount.parent.remove(this.handPaddleMount);
    }
    this.hitElbow.add(this.paddleGroup);
    this.paddleGroup.position.set(0, 0.02, -0.32);
    this.paddleGroup.rotation.set(0, 0, 0);
    this.customCharSlot.rotation.set(0, 0, 0);

    if (this.customAsset && this.customAsset !== asset) {
      this.customAsset.mixer?.stopAllAction();
      this.customAsset.mixer?.uncacheRoot(this.customAsset.wrapper);
      disposeObject3DResources(this.customAsset.wrapper);
    }
    this.customCharSlot.clear();
    this.customAsset = asset;
    this.activeClipKey = null;
    resetTennisRigSolverState(this.tennisRigState);

    const showProcedural = asset === null;
    for (const grp of this.proceduralMeshGroups) {
      grp.visible = showProcedural;
    }

    if (asset) {
      asset.wrapper.scale.setScalar(this.customScale);
      this.customCharSlot.add(asset.wrapper);
      this.hoverCushionRing.visible = this.hoverMode;

      if (asset.rightHandSocket) {
        // rightHandSocket 已精确落位于卷曲掌心内窝并预对齐握手式拍柄坐标系，挂载节点保持单位旋转刚性随手腕联动
        this.handPaddleMount.position.set(0, 0, 0);
        this.handPaddleMount.rotation.set(0, 0, 0);
        this.handPaddleMount.scale.setScalar(1);
        this.paddleGroup.position.set(0, 0.132, 0);
        this.handPaddleMount.add(this.paddleGroup);
        asset.rightHandSocket.add(this.handPaddleMount);
      } else if (asset.bones.rightHand) {
        this.handPaddleMount.position.set(0.012, -0.015, -0.025);
        this.handPaddleMount.rotation.set(0, 0, 0);
        this.handPaddleMount.scale.setScalar(1);
        this.paddleGroup.position.set(0, 0.132, 0);
        this.handPaddleMount.add(this.paddleGroup);
        asset.bones.rightHand.add(this.handPaddleMount);
      } else {
        // 无腿悬浮机甲 BOSS：拉近球拍锚点紧贴右侧浮游臂，杜绝半米外悬空脱节
        this.paddleGroup.position.set(0, 0.04, -0.17);
      }
    } else {
      this.setActiveVisorStyle(this.activeVisorStyle);
      if (this.hoverOverride === null) {
        this.hoverMode = this.charDefaultHover;
      }
      this.hoverCushionRing.visible = this.hoverMode;
    }
  }

  public setCustomModelScale(scale: number): void {
    this.customScale = scale;
    if (this.customAsset) {
      this.customAsset.wrapper.scale.setScalar(scale);
    }
  }

  public setHoverMode(enabled: boolean): void {
    this.hoverOverride = enabled;
    this.hoverMode = enabled;
    this.hoverCushionRing.visible = enabled;
  }

  /** 解除实验工坊手动磁浮覆盖，使悬浮模式严格跟随当前官方角色的 isHover 设定 */
  public clearHoverOverride(): void {
    this.hoverOverride = null;
    this.hoverMode = this.charDefaultHover;
    this.hoverCushionRing.visible = this.hoverMode;
  }

  public setCustomPaddleGroup(paddleObj: THREE.Group | null): void {
    for (const prev of this.customPaddleSlot.children) {
      if (prev !== paddleObj) {
        disposeObject3DResources(prev);
      }
    }
    this.customPaddleSlot.clear();
    if (paddleObj) {
      this.proceduralPaddle.visible = false;
      this.customPaddleSlot.add(paddleObj);
    } else {
      this.proceduralPaddle.visible = true;
    }
  }

  public rotateCustomCharacterYaw(stepRad = Math.PI / 2): void {
    if (this.customAsset) {
      this.customAsset.yawNode.rotation.y += stepRad;
    }
  }

  public rotateCustomPaddleYaw(stepRad = Math.PI / 2): void {
    this.customPaddleSlot.rotation.y += stepRad;
  }

  public hasCustomCharacter(): boolean {
    return this.customAsset !== null;
  }

  public hasCustomPaddle(): boolean {
    return this.customPaddleSlot.children.length > 0;
  }

  public setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  private updateCustomAnimation(
    dt: number,
    isAirborne: boolean,
    speed: number,
  ): void {
    const asset = this.customAsset;
    if (!asset?.mixer) return;

    const desiredKey: 'idle' | 'run' | 'jump' = isAirborne
      ? asset.clips.jump
        ? 'jump'
        : 'idle'
      : speed > 0.35 && asset.clips.run
        ? 'run'
        : 'idle';

    if (desiredKey !== this.activeClipKey) {
      const nextAction = asset.clips[desiredKey] ?? asset.clips.idle;
      if (nextAction) {
        if (this.activeClipKey) {
          const prevAction = asset.clips[this.activeClipKey];
          prevAction?.fadeOut(0.15);
        }
        nextAction.reset().fadeIn(0.15).play();
      }
      this.activeClipKey = desiredKey;
    }

    asset.mixer.update(dt);
  }

  /**
   * 驱动已绑骨 3D 角色（官方 Mixamo/Tripo 骨架主角与 8 骨悬浮机甲 BOSS）执行
   * 网球级协调全身动作：正手（右侧低到高甩鞭+左肩高随挥）、反手（左转体横收左胯+右前高展随挥）、
   * 低手钟摆发球、奖杯式高压扣杀、开面切削、奔跑摆臂与掌心拍面精确控向。
   */
  private driveCustomCharacterBones(
    player: PlayerState,
    isAirborne: boolean,
    speed: number,
    _sideSign: number,
    dt: number,
  ): void {
    const asset = this.customAsset;
    if (!asset) return;

    // 1. 兼容未绑骨静态导入模型：通过整机偏航跟随击球发力扭身
    if (!asset.isAutoRigged && !asset.bones.rightArm && !asset.bones.leftLeg) {
      const targetTwist =
        this.waistNode.rotation.y + this.chestNode.rotation.y * 0.65;
      const blend = Math.min(1, dt * 18);
      this.customCharSlot.rotation.y +=
        (targetTwist - this.customCharSlot.rotation.y) * blend;
      return;
    }

    // 若携带原生 AnimationMixer 动画片段则交由 mixer 驱动，否则用网球级实时骨架求解器驱动
    if (asset.mixer) return;

    const target = buildMatchTennisPoseTarget(
      player,
      isAirborne,
      speed,
      this.walkCycle,
      Boolean(asset.isHoverMechaRig),
    );
    const fastResponse =
      player.phase === 'active' ||
      player.phase === 'windup' ||
      player.phase === 'diving';
    const bodyTurnYaw = applyTennisPoseToAsset(
      asset,
      target,
      this.tennisRigState,
      dt,
      this.handPaddleMount,
      fastResponse,
    );
    this.customCharSlot.rotation.y = bodyTurnYaw;
    // 确保挂载于手部挂点的球拍不会残余任何程序化角色的局部倾斜旋转
    if (asset.rightHandSocket || asset.bones.rightHand) {
      this.paddleGroup.rotation.set(0, 0, 0);
    }
  }

  private resetJointRotations(): void {
    this.hipNode.position.set(0, 0.44, 0);
    this.hipNode.rotation.set(0, 0, 0);
    this.waistNode.rotation.set(0, 0, 0);
    this.chestNode.rotation.set(0, 0, 0);
    this.headNode.rotation.set(0, 0, 0);
    this.leftHip.rotation.set(0, 0, 0);
    this.leftKnee.rotation.set(0, 0, 0);
    this.rightHip.rotation.set(0, 0, 0);
    this.rightKnee.rotation.set(0, 0, 0);
    this.leftFootGroup.rotation.set(0, 0, 0);
    this.rightFootGroup.rotation.set(0, 0, 0);
    this.hitShoulder.rotation.set(0, 0, 0);
    this.hitElbow.rotation.set(0, 0, 0);
    this.offShoulder.rotation.set(0, 0, 0);
    this.offElbow.rotation.set(0, 0, 0);
    this.paddleGroup.rotation.set(0, 0, 0);
  }

  public sync(
    player: PlayerState,
    showReachRing: boolean,
    dt: number,
    reachRadius: number = REACH_CONFIG.standardReachRadius,
    paddleScale = 1,
    showGuardRing = true,
  ): void {
    if (!this.root.visible) return;
    this.root.position.set(player.pos.x, 0, player.pos.z);
    this.auraPulse += dt * 5.2;

    if (this.activeVisorStyle === 'clock_bot') {
      this.veraGyroSpinGroup.rotation.y += dt * 4.5;
    }

    const speed = Math.hypot(player.vel.x, player.vel.z);
    const isAirborne = player.pos.y > 0.02;
    const sideSign = player.handSide === 'forehand' ? 1 : -1;

    if (this.wasAirborne && !isAirborne) {
      this.landSquashTimer = 0.14;
    }
    this.wasAirborne = isAirborne;

    if (this.landSquashTimer > 0) {
      this.landSquashTimer = Math.max(0, this.landSquashTimer - dt);
      const sq = Math.sin((this.landSquashTimer / 0.14) * Math.PI) * 0.09;
      this.bodyGroup.scale.set(1 + sq, 1 - sq * 1.1, 1 + sq);
    } else if (isAirborne) {
      const stretch = Math.min(0.08, Math.abs(player.vel.y) * 0.012);
      this.bodyGroup.scale.set(1 - stretch * 0.5, 1 + stretch, 1 - stretch * 0.5);
    } else {
      this.bodyGroup.scale.set(1, 1, 1);
    }

    this.updateCustomAnimation(dt, isAirborne, speed);
    this.resetJointRotations();

    this.hitShoulder.position.x = 0.27 * sideSign;
    this.offShoulder.position.x = -0.26 * sideSign;
    this.hoverCushionRing.visible = this.hoverMode;

    const liveAimYaw = Math.atan2(-player.aimDir.x, -player.aimDir.z);
    const displayAim = getGroundArrowDisplayAim(player);
    const arrowYaw = Math.atan2(-displayAim.x, -displayAim.z);
    const baseYaw = player.facingDir.z >= 0 ? Math.PI : 0;
    const relYaw = ((liveAimYaw - baseYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    this.aimArrowGroup.rotation.y = arrowYaw;

    // ================== 12 套全身双关节运动姿态驱动 ==================
    if (player.phase === 'diving') {
      const dDir = player.diveDir ?? { x: player.vel.x, y: 0, z: player.vel.z };
      const diveYaw =
        Math.hypot(dDir.x, dDir.z) > 0.05
          ? Math.atan2(-dDir.x, -dDir.z)
          : baseYaw;
      this.bodyGroup.rotation.set(1.22, diveYaw, 0);
      this.bodyGroup.position.y = Math.max(0.24, player.pos.y + 0.22);
      this.chestNode.rotation.x = -0.18;
      this.headNode.rotation.x = -0.55;
      this.hitShoulder.rotation.x = 1.38;
      this.hitElbow.rotation.x = 0.15;
      this.offShoulder.rotation.x = 0.65;
      this.offShoulder.rotation.z = -sideSign * 0.45;
      this.leftHip.rotation.x = -0.25;
      this.rightHip.rotation.x = -0.18;
      this.leftKnee.rotation.x = 0.22;
      this.rightKnee.rotation.x = 0.35;
      this.swingArcMesh.visible = false;
    } else if (player.phase === 'dive_recovery') {
      const t = Math.min(1, player.phaseElapsed / SWING_TIMING.diveRecoveryDuration);
      this.bodyGroup.position.y = 0.26 * Math.sin(t * Math.PI);
      this.bodyGroup.rotation.x = (1 - t) * Math.PI * 1.65;
      this.bodyGroup.rotation.z = 0;
      this.leftHip.rotation.x = 0.95 * (1 - t);
      this.rightHip.rotation.x = 0.95 * (1 - t);
      this.leftKnee.rotation.x = -1.1 * (1 - t);
      this.rightKnee.rotation.x = -1.1 * (1 - t);
      this.swingArcMesh.visible = false;
    } else if (player.phase === 'stagger') {
      const wob = Math.sin(player.phaseElapsed * 22);
      this.bodyGroup.position.y = player.pos.y;
      this.bodyGroup.rotation.set(-0.22, baseYaw, wob * 0.14);
      this.waistNode.rotation.x = -0.26;
      this.headNode.rotation.z = wob * 0.25;
      this.hitShoulder.rotation.z = sideSign * 0.65;
      this.offShoulder.rotation.z = -sideSign * 0.65;
      this.leftHip.rotation.x = 0.25;
      this.rightHip.rotation.x = -0.2;
      this.swingArcMesh.visible = false;
    } else {
      this.bodyGroup.rotation.y = baseYaw + relYaw * 0.42;

      if (player.phase === 'overdrive_windup') {
        const t = Math.min(1, player.phaseElapsed / SWING_TIMING.overdriveWindupDuration);
        this.bodyGroup.position.y = player.pos.y + 0.28 + Math.sin(t * Math.PI) * 0.12;
        this.bodyGroup.rotation.x = -0.14;
        this.bodyGroup.rotation.z = 0;
        this.waistNode.rotation.y = -sideSign * 0.72;
        this.chestNode.rotation.y = -sideSign * 0.48;
        this.leftHip.rotation.x = 0.35;
        this.leftKnee.rotation.x = -0.55;
        this.rightHip.rotation.x = 0.18;
        this.rightKnee.rotation.x = -0.35;
      } else if (this.hoverMode) {
        this.walkCycle += dt * (4.2 + speed * 0.65);
        const hoverFloat = 0.24 + Math.sin(this.walkCycle) * 0.055;
        // 磁浮机器人起跳扣杀时开启高推力纵跃升空并点亮喷射底环，空中动作清晰震撼！
        const jumpBoostY = isAirborne ? player.pos.y * 1.32 : player.pos.y;
        this.bodyGroup.position.y = jumpBoostY + hoverFloat;
        const targetBankZ = -player.vel.x * 0.062;
        const targetBankX = isAirborne
          ? player.phase === 'active'
            ? 0.24
            : player.vel.y >= 0
              ? -0.2
              : 0.1
          : player.vel.z * 0.048;
        this.bodyGroup.rotation.z +=
          (targetBankZ - this.bodyGroup.rotation.z) * Math.min(1, dt * 12);
        this.bodyGroup.rotation.x +=
          (targetBankX - this.bodyGroup.rotation.x) * Math.min(1, dt * 14);
        const cushionScale = isAirborne ? 1.55 + Math.sin(this.auraPulse * 3.5) * 0.15 : 1.0;
        this.hoverCushionRing.scale.setScalar(cushionScale);
        (this.hoverCushionRing.material as THREE.MeshBasicMaterial).opacity = isAirborne
          ? 0.96
          : 0.72;
      } else if (isAirborne) {
        this.bodyGroup.position.y = player.pos.y;
        this.bodyGroup.rotation.z = -player.vel.x * 0.025;
        this.bodyGroup.rotation.x = player.vel.y >= 0 ? -0.12 : 0.08;
        this.waistNode.rotation.x = player.phase === 'active' ? 0.18 : -0.24;
        this.leftHip.rotation.x = 0.38;
        this.leftKnee.rotation.x = -0.68;
        this.rightHip.rotation.x = 0.22;
        this.rightKnee.rotation.x = -0.52;
      } else if (player.phase === 'sliding') {
        this.bodyGroup.position.y = 0;
        this.hipNode.position.y = 0.33;
        const slideSign = player.vel.x >= 0 ? 1 : -1;
        this.bodyGroup.rotation.z = -slideSign * 0.18;
        this.bodyGroup.rotation.x = 0.08;
        this.leftHip.rotation.z = -0.46;
        this.leftKnee.rotation.x = -0.38;
        this.rightHip.rotation.z = 0.46;
        this.rightKnee.rotation.x = -0.18;
      } else if (speed > 0.25) {
        this.walkCycle += dt * (8.2 + speed * 1.65);
        const s = Math.sin(this.walkCycle);
        this.bodyGroup.position.y = Math.abs(s) * (this.customAsset ? 0.082 : 0.068);
        this.bodyGroup.rotation.z = -player.vel.x * 0.036;
        this.bodyGroup.rotation.x =
          (player.isSprinting ? 0.15 : 0.07) + player.vel.z * 0.018;
        this.chestNode.rotation.y = s * 0.18;

        this.leftHip.rotation.x = s * 0.68;
        this.leftKnee.rotation.x = -Math.max(0, -s) * 0.85 - 0.12;
        this.rightHip.rotation.x = -s * 0.68;
        this.rightKnee.rotation.x = -Math.max(0, s) * 0.85 - 0.12;
      } else if (player.emoteKind === 'win') {
        this.walkCycle += dt * 9.5;
        const hop = Math.max(0, Math.sin(this.walkCycle));
        this.bodyGroup.position.y = hop * 0.18;
        this.bodyGroup.rotation.x = -0.06;
        this.bodyGroup.rotation.z = Math.sin(this.walkCycle * 0.5) * 0.08;
      } else if (player.emoteKind === 'lose') {
        this.walkCycle += dt * 4.2;
        this.bodyGroup.position.y = 0;
        this.hipNode.position.y = 0.38;
        this.waistNode.rotation.x = 0.24;
        this.headNode.rotation.x = 0.28;
        this.headNode.rotation.y = Math.sin(this.walkCycle) * 0.22;
      } else {
        this.walkCycle += dt * 3.8;
        const splitHop = Math.abs(Math.sin(this.walkCycle));
        this.bodyGroup.position.y = splitHop * 0.026;
        this.bodyGroup.rotation.z *= 0.85;
        this.bodyGroup.rotation.x = 0.05;
        this.hipNode.position.y = 0.42;
        this.leftHip.rotation.z = -0.1;
        this.rightHip.rotation.z = 0.1;
        this.leftHip.rotation.x = 0.16;
        this.rightHip.rotation.x = 0.16;
        this.leftKnee.rotation.x = -0.22;
        this.rightKnee.rotation.x = -0.22;
      }

      const runArmPump = speed > 0.25 && !isAirborne ? Math.sin(this.walkCycle) * 0.45 : 0;

      if (player.phase === 'charging' || player.phase === 'overdrive_windup') {
        const c = player.phase === 'overdrive_windup' ? 1 : player.chargeRatio;
        const coil = 0.42 + c * 0.65;
        this.waistNode.rotation.y = -sideSign * coil * 0.55;
        this.chestNode.rotation.y = -sideSign * coil * 0.65;
        if (isAirborne) {
          this.hitShoulder.rotation.x = 1.65;
          this.hitElbow.rotation.x = 0.48;
        } else {
          this.hitShoulder.rotation.y = -sideSign * (0.45 + c * 0.72);
          this.hitShoulder.rotation.x = player.chargeButton === 'curve' ? 0.45 : -0.2;
          this.hitElbow.rotation.y = -sideSign * (0.35 + c * 0.4);
        }
        this.offShoulder.rotation.y = sideSign * (0.35 + c * 0.35);
        this.offShoulder.rotation.x = 0.35;
        this.offElbow.rotation.x = 0.42;
        this.swingArcMesh.visible = false;
      } else if (player.phase === 'windup') {
        const t = Math.min(1, player.phaseElapsed / SWING_TIMING.windupDuration);
        this.waistNode.rotation.y = -sideSign * (0.45 * (1 - t));
        this.chestNode.rotation.y = -sideSign * (0.65 - t * 0.4);
        this.hitShoulder.rotation.y = -sideSign * (1.05 - t * 0.45);
        this.hitElbow.rotation.y = -sideSign * 0.55;
        this.offShoulder.rotation.y = sideSign * 0.5;
        this.swingArcMesh.visible = false;
      } else if (player.phase === 'active') {
        const t = Math.min(1, player.phaseElapsed / SWING_TIMING.activeDuration);
        const isSmash =
          player.activeShotType === 'smash' ||
          (isAirborne && player.activeShotType === 'overdrive');
        const isSlice =
          player.activeShotType === 'curve' || player.activeShotType === 'dink';

        this.waistNode.rotation.y = sideSign * (-0.15 + t * 0.55);
        this.chestNode.rotation.y = sideSign * (-0.25 + t * 0.85);

        if (isSmash) {
          this.hitShoulder.rotation.x = 1.75 - t * 2.35;
          this.hitShoulder.rotation.y = sideSign * (-0.2 + t * 0.55);
          this.hitElbow.rotation.x = 0.45 * (1 - t);
        } else if (isSlice) {
          this.hitShoulder.rotation.y = sideSign * (-0.65 + t * 1.65);
          this.hitShoulder.rotation.x = 0.55 - t * 0.95;
          if (!this.customAsset) {
            this.paddleGroup.rotation.z = sideSign * 0.52;
          }
        } else {
          this.hitShoulder.rotation.y = sideSign * (-0.55 + t * 1.85);
          this.hitShoulder.rotation.x = 0.14;
          this.hitElbow.rotation.y = sideSign * (-0.35 + t * 0.55);
        }
        this.offShoulder.rotation.y = -sideSign * (t * 0.55);
        this.offShoulder.rotation.x = 0.2;

        this.swingArcMesh.visible = true;
        this.swingArcMesh.rotation.z =
          (sideSign > 0 ? 0.35 : Math.PI - 0.35) - sideSign * t * 0.68;
        const arcMat = this.swingArcMesh.material as THREE.MeshBasicMaterial;
        arcMat.color.set(
          player.activeShotType === 'overdrive'
            ? '#FF2E54'
            : player.activeShotType === 'curve'
              ? '#00D1FF'
              : player.activeShotType === 'smash'
                ? '#FF6B00'
                : player.activeShotType === 'lob'
                  ? '#7B2FFF'
                  : player.activeShotType === 'dink'
                    ? '#00C968'
                    : '#C4FF0E',
        );
        arcMat.opacity = 0.88 * (1 - t * 0.72);
      } else if (player.phase === 'recovery') {
        const t = Math.min(1, player.phaseElapsed / SWING_TIMING.recoveryDuration);
        this.chestNode.rotation.y = sideSign * 0.48 * (1 - t);
        this.hitShoulder.rotation.y = sideSign * (1.22 * (1 - t));
        this.hitElbow.rotation.y = sideSign * (0.25 * (1 - t));
        this.swingArcMesh.visible = false;
      } else if (player.emoteKind === 'win') {
        this.hitShoulder.rotation.x = 1.35;
        this.offShoulder.rotation.x = 1.55;
        this.offElbow.rotation.x = 0.45;
        this.swingArcMesh.visible = false;
      } else {
        this.hitShoulder.rotation.y = sideSign * 0.16;
        this.hitShoulder.rotation.x = -runArmPump * 0.55;
        this.hitElbow.rotation.x = 0.26;
        this.offShoulder.rotation.x = runArmPump * 0.75 + 0.15;
        this.offElbow.rotation.x = 0.38;
        this.swingArcMesh.visible = false;
      }
    }

    // 驱动已绑骨 3D 主角的全身跑跳、转体蓄力、挥拍与真实持拍动作（以及悬浮机甲转体）
    this.driveCustomCharacterBones(player, isAirborne, speed, sideSign, dt);

    // ================== 阴影、超频光环、三格定力护盾与一体化流畅光绘地面箭头 ==================
    const hRatio = Math.min(1, Math.max(0, player.pos.y / 1.25));
    const shadowScale = 1 - hRatio * 0.35;
    this.shadowMesh.scale.set(shadowScale, shadowScale, 1);
    (this.shadowMesh.material as THREE.MeshBasicMaterial).opacity =
      0.28 - hRatio * 0.16;

    const customPaddle = this.customPaddleSlot.children[0] as
      | THREE.Group
      | undefined;
    if (customPaddle && this.customAsset) {
      // 3D 绑骨角色持握真实 GLB 球拍时：严格锁定握柄段位置与直径，仅平滑放大拍喉以上拍面区
      this.paddleGroup.scale.set(1, 1, 1);
      applySafePaddleVisualScale(customPaddle, paddleScale);
    } else {
      this.paddleGroup.scale.set(paddleScale, paddleScale, 1);
    }

    if (player.overdriveArmed || player.phase === 'overdrive_windup') {
      this.overdriveAuraMesh.visible = true;
      const pulseS = 0.96 + Math.sin(this.auraPulse * 1.8) * 0.12;
      this.overdriveAuraMesh.scale.set(pulseS, pulseS, 1);
    } else {
      this.overdriveAuraMesh.visible = false;
    }

    this.flowHaloMesh.visible = Boolean(player.flowActive);
    if (player.flowActive) {
      this.flowHaloMesh.rotation.z += dt * 3.5;
    }

    this.guardGroup.visible = showGuardRing;
    if (showGuardRing) {
      const guardVal = player.stabilityGuard ?? 3;
      const guardColor =
        guardVal >= 3 ? '#00C968' : guardVal === 2 ? '#FFBE00' : '#FF2E54';
      for (let i = 0; i < 3; i++) {
        const seg = this.guardSegments[i];
        seg.visible = i < guardVal;
        if (seg.visible) {
          const mat = seg.material as THREE.MeshBasicMaterial;
          mat.color.set(guardColor);
          mat.opacity =
            guardVal === 1 ? 0.55 + Math.abs(Math.sin(this.auraPulse * 2)) * 0.4 : 0.78;
        }
      }
    }

    // 本地操控角色专属一体化流畅光绘地面能量箭头
    if (this.localGroundAidEnabled) {
      this.aimArrowGroup.visible = true;
      this.aimArrowMesh.visible = true;
      const arrow = computeGroundArrowMetrics(player);
      const showCharging = arrow.isChargingPhase;

      const scaleX = arrow.inSweetSpot
        ? 1.07 + Math.sin(this.auraPulse * 2.4) * 0.03
        : showCharging
          ? 1.03
          : 0.96;
      this.aimArrowMesh.scale.set(scaleX, 1, 1);

      if (this.aimArrowCtx && this.aimArrowTexture) {
        const pulseBucket =
          showCharging || arrow.inSweetSpot
            ? Math.floor((this.auraPulse * 2.2) % 12)
            : 0;
        const renderKey = `${showCharging ? 1 : 0}|${Math.round(arrow.progressRatio * 100)}|${Math.round(arrow.stability * 40)}|${arrow.arrowColor}|${arrow.inSweetSpot ? 1 : 0}|${arrow.showLobThreshold ? 1 : 0}|${pulseBucket}`;
        if (renderKey !== this.lastArrowRenderKey) {
          this.lastArrowRenderKey = renderKey;
          renderLuminousArrowCanvas(this.aimArrowCtx, arrow, this.auraPulse * 2.2);
          this.aimArrowTexture.needsUpdate = true;
        }
      } else {
        const mat = this.aimArrowMesh.material as THREE.MeshBasicMaterial;
        mat.color.set(arrow.arrowColor);
        mat.opacity = showCharging ? 0.95 : 0.65;
      }

      if (showCharging) {
        this.chargeArcMesh.visible = true;
        const s = 0.88 + arrow.progressRatio * 0.42;
        this.chargeArcMesh.scale.set(s, s, 1);
        (this.chargeArcMesh.material as THREE.MeshBasicMaterial).color.set(
          arrow.inSweetSpot ? '#22C55E' : arrow.arrowColor,
        );
      } else {
        this.chargeArcMesh.visible = false;
      }
    } else {
      this.chargeArcMesh.visible = false;
    }

    const ringScale = reachRadius / REACH_CONFIG.standardReachRadius;
    this.reachRing.scale.set(ringScale, ringScale, 1);
    this.reachRing.visible = this.localGroundAidEnabled && showReachRing;
  }

  /** 动态切换是否在该角色脚下显示本地瞄准箭头与接球范围圈（联机客队切换到北侧角色时开启） */
  public setLocalGroundAidEnabled(enabled: boolean): void {
    this.localGroundAidEnabled = enabled;
    this.aimArrowGroup.visible = enabled;
    this.aimArrowMesh.visible = enabled;
    if (!enabled) {
      this.chargeArcMesh.visible = false;
      this.reachRing.visible = false;
    }
  }

  /** 供测试校验角色根节点下用于地面战术指示的组引用 */
  public getRootGroup(): THREE.Group {
    return this.root;
  }

  /** 供测试校验一体化光绘地面瞄准箭头组与单网格材质 */
  public getAimArrowGroup(): THREE.Group {
    return this.aimArrowGroup;
  }

  public getAimArrowMesh(): THREE.Mesh {
    return this.aimArrowMesh;
  }

  public getAimArrowCanvas(): HTMLCanvasElement | null {
    return this.aimArrowCanvas;
  }

  public getActiveVisorStyle(): VisorStyle {
    return this.activeVisorStyle;
  }
}
