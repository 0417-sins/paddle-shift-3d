import * as THREE from 'three';
import { CameraBasisXZ } from '../player/playerController';
import { Vec3 } from '../types/gameTypes';

export type ShowcaseCameraMode = 'off' | 'orbit' | 'arena_pan' | 'podium';
export type CinematicCameraKind = 'none' | 'intro' | 'ultimate' | 'celebration';

interface CameraPreset {
  label: string;
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
}

const CAMERA_PRESETS: CameraPreset[] = [
  {
    label: '竞技高位视角',
    position: [0, 10.2, 16.6],
    target: [0, 0.2, 1.15],
    fov: 48,
  },
  {
    label: '赛事俯视视角',
    position: [0, 14.6, 16.8],
    target: [0, 0, 0.7],
    fov: 45,
  },
  {
    label: '侧边训练视角',
    position: [10.6, 5.0, 2.6],
    target: [0, 0.65, 0.2],
    fov: 46,
  },
];

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutQuad(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

export interface ResponsiveFramingResult {
  fov: number;
  distanceScale: number;
  showcaseFovBoost: number;
}

/**
 * 纯函数：计算竖屏/窄屏手机下的自适应三维镜头视场角与安全拉远倍率。
 * - 横屏桌面与标准 4:3 (aspect >= 1.22)：严格保持 1.0 倍与原始视场角，零偏移；
 * - 竖屏手机 (aspect < 1.22，如 390×844 ≈ 0.46)：平滑增宽视场角并沿光轴微拉远，
 *   确保球场双边线、底线退防与落点箭头 100% 完整呈现在手机屏内且零畸变。
 */
export function computeResponsiveFraming(
  aspect: number,
  baseFov: number,
): ResponsiveFramingResult {
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  if (safeAspect >= 1.22) {
    return { fov: baseFov, distanceScale: 1, showcaseFovBoost: 0 };
  }
  const narrowT = Math.min(1, Math.max(0, (1.22 - safeAspect) / (1.22 - 0.45)));
  return {
    fov: baseFov + narrowT * 14,
    distanceScale: 1 + narrowT * 0.16,
    showcaseFovBoost: narrowT * 11,
  };
}

/**
 * 商业级稳定竞技与电影演出镜头控制器：
 * - 常规对局严格锁定预设基准坐标，提供零漂移水平基向量；
 * - 支持竖屏/横屏手机自适应视场角与光轴距离补偿，完整覆盖整座球场边线；
 * - 支持重击微震 + 瞬间冲击微缩放微倾（Camera Punch）；
 * - 支持三套电影级特写演出运镜：赛前体育馆入场仪式、大招拉近慢动作英雄特写、得分/夺冠庆祝特写，结束瞬间丝滑精准归位。
 */
export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  private presetIndex = 0;
  private aspect = 16 / 9;
  private basePosition = new THREE.Vector3();
  private effectivePosition = new THREE.Vector3();
  private baseTarget = new THREE.Vector3();
  private baseFov = 48;
  private effectiveFov = 48;

  private shakeTimer = 0;
  private shakeDuration = 0;
  private shakeIntensity = 0;
  private shakeEnabled = true;

  private punchTimer = 0;
  private punchDuration = 0;
  private punchZoom = 0;
  private punchTilt = 0;

  private cinematicKind: CinematicCameraKind = 'none';
  private cinematicElapsed = 0;
  private cinematicDuration = 0;
  private cinematicFocus = new THREE.Vector3();
  private cinematicIsPlayer = true;
  private cinematicAuxPos = new THREE.Vector3();

  private showcaseMode: ShowcaseCameraMode = 'off';
  private showcaseAngle = 0.42;
  /** 视角所在半场：south(房主/单人南侧视角，面朝 -Z) | north(联机客队北侧镜像视角，面朝 +Z) */
  private viewSide: 'south' | 'north' = 'south';

  constructor(aspect: number) {
    const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
    this.aspect = safeAspect;
    const p = CAMERA_PRESETS[0];
    this.camera = new THREE.PerspectiveCamera(p.fov, safeAspect, 0.1, 120);
    this.applyPreset(0);
  }

  public getPresetLabel(): string {
    return CAMERA_PRESETS[this.presetIndex].label;
  }

  public setViewSide(side: 'south' | 'north'): void {
    if (this.viewSide === side) return;
    this.viewSide = side;
    if (this.showcaseMode === 'off') {
      this.applyPreset(this.presetIndex);
    }
  }

  public getViewSide(): 'south' | 'north' {
    return this.viewSide;
  }

  public cyclePreset(): void {
    this.presetIndex = (this.presetIndex + 1) % CAMERA_PRESETS.length;
    if (this.showcaseMode === 'off') {
      this.applyPreset(this.presetIndex);
    }
  }

  public setShakeEnabled(enabled: boolean): void {
    this.shakeEnabled = enabled;
    if (!enabled && (this.shakeTimer > 0 || this.punchTimer > 0)) {
      this.shakeTimer = 0;
      this.shakeIntensity = 0;
      this.shakeDuration = 0;
      this.punchTimer = 0;
      this.punchDuration = 0;
      this.punchZoom = 0;
      this.punchTilt = 0;
      if (this.showcaseMode === 'off' && this.cinematicKind === 'none') {
        this.restoreExactBaseCamera();
      }
    }
  }

  public setShowcaseMode(mode: ShowcaseCameraMode): void {
    if (this.showcaseMode === mode) return;
    this.showcaseMode = mode;
    if (mode !== 'off') {
      this.cinematicKind = 'none';
      this.cinematicElapsed = 0;
      this.cinematicDuration = 0;
    }
    if (mode === 'off') {
      this.applyPreset(this.presetIndex);
    } else {
      const framing = computeResponsiveFraming(this.aspect, this.baseFov);
      const rawShowcaseFov =
        mode === 'podium' ? 40 : mode === 'arena_pan' ? 44 : 43;
      this.camera.fov = rawShowcaseFov + framing.showcaseFovBoost;
      this.camera.updateProjectionMatrix();
      this.updateShowcase(0);
    }
  }

  public getShowcaseMode(): ShowcaseCameraMode {
    return this.showcaseMode;
  }

  public getCinematicKind(): CinematicCameraKind {
    return this.cinematicKind;
  }

  public isCinematicActive(): boolean {
    return this.cinematicKind !== 'none';
  }

  /** 启动赛前 360° 体育馆扫场入场仪式运镜（支持按键或点击随时跳过） */
  public triggerMatchIntro(
    playerPos: Vec3,
    aiPos: Vec3,
    durationSec = 2.0,
  ): void {
    if (this.showcaseMode !== 'off') return;
    this.cinematicKind = 'intro';
    this.cinematicElapsed = 0;
    this.cinematicDuration = Math.max(0.4, durationSec);
    this.cinematicFocus.set(playerPos.x, 1.0, playerPos.z);
    this.cinematicAuxPos.set(aiPos.x, 1.0, aiPos.z);
    this.cinematicIsPlayer = true;
  }

  /** 启动角色开大招电影级拉近特写运镜（配合慢动作展现炫酷技能特效） */
  public triggerUltimateCutIn(
    actorPos: Vec3,
    isPlayer: boolean,
    durationSec = 0.92,
  ): void {
    if (this.showcaseMode !== 'off') return;
    this.cinematicKind = 'ultimate';
    this.cinematicElapsed = 0;
    this.cinematicDuration = Math.max(0.35, durationSec);
    this.cinematicFocus.set(actorPos.x, Math.max(0.95, actorPos.y + 0.95), actorPos.z);
    this.cinematicIsPlayer = isPlayer;
  }

  /** 启动关键得分/赢球庆祝特写运镜 */
  public triggerPointCelebration(
    winnerPos: Vec3,
    isPlayer: boolean,
    durationSec = 1.15,
  ): void {
    if (this.showcaseMode !== 'off') return;
    this.cinematicKind = 'celebration';
    this.cinematicElapsed = 0;
    this.cinematicDuration = Math.max(0.4, durationSec);
    this.cinematicFocus.set(winnerPos.x, 1.05, winnerPos.z);
    this.cinematicIsPlayer = isPlayer;
  }

  /** 立即取消演出镜头并精确回正至竞技视角 */
  public cancelCinematic(): void {
    if (this.cinematicKind === 'none') return;
    this.cinematicKind = 'none';
    this.cinematicElapsed = 0;
    this.cinematicDuration = 0;
    if (this.showcaseMode === 'off') {
      this.restoreExactBaseCamera();
    }
  }

  public updateShowcase(dt: number): void {
    if (this.showcaseMode === 'off') return;
    if (this.showcaseMode === 'podium') {
      this.showcaseAngle = (this.showcaseAngle + dt * 0.35) % (Math.PI * 2);
      const swayX = Math.sin(this.showcaseAngle) * 0.32;
      const swayY = Math.cos(this.showcaseAngle * 0.8) * 0.12;
      this.camera.position.set(-1.55 + swayX, 2.86 + swayY, 7.85);
      this.camera.lookAt(1.75, 0.96, 2.2);
      return;
    }
    const speed = this.showcaseMode === 'arena_pan' ? 0.22 : 0.13;
    this.showcaseAngle = (this.showcaseAngle + dt * speed) % (Math.PI * 2);

    const radiusX = this.showcaseMode === 'arena_pan' ? 10.0 : 10.4;
    const radiusZ = this.showcaseMode === 'arena_pan' ? 11.4 : 12.0;
    const camX = Math.sin(this.showcaseAngle) * radiusX;
    const camZ = Math.cos(this.showcaseAngle) * radiusZ;
    const camY =
      this.showcaseMode === 'arena_pan'
        ? 7.8 + Math.sin(this.showcaseAngle * 1.6) * 0.85
        : 6.8 + Math.sin(this.showcaseAngle * 1.4) * 1.0;

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(
      0,
      this.showcaseMode === 'arena_pan' ? 1.15 : 1.05,
      this.showcaseMode === 'arena_pan' ? -0.6 : -0.4,
    );
  }

  private recomputeResponsivePose(): void {
    const framing = computeResponsiveFraming(this.aspect, this.baseFov);
    this.effectiveFov = framing.fov;
    if (framing.distanceScale === 1) {
      this.effectivePosition.copy(this.basePosition);
    } else {
      this.effectivePosition
        .subVectors(this.basePosition, this.baseTarget)
        .multiplyScalar(framing.distanceScale)
        .add(this.baseTarget);
    }
  }

  private restoreExactBaseCamera(): void {
    this.recomputeResponsivePose();
    this.camera.fov = this.effectiveFov;
    this.camera.position.copy(this.effectivePosition);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.baseTarget);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  private applyPreset(index: number): void {
    const p = CAMERA_PRESETS[index];
    const sideSign = this.viewSide === 'north' ? -1 : 1;
    this.baseFov = p.fov;
    this.basePosition.set(
      p.position[0] * sideSign,
      p.position[1],
      p.position[2] * sideSign,
    );
    this.baseTarget.set(
      p.target[0] * sideSign,
      p.target[1],
      p.target[2] * sideSign,
    );
    this.shakeTimer = 0;
    this.punchTimer = 0;
    this.cinematicKind = 'none';
    this.restoreExactBaseCamera();
  }

  /** 触发短暂且自动归位的镜头微震（如重扣杀 / 撞网） */
  public triggerShake(intensity: number, durationSec: number): void {
    if (!this.shakeEnabled || this.showcaseMode !== 'off') return;
    if (intensity <= 0 || durationSec <= 0) return;
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeDuration = Math.max(this.shakeDuration, durationSec);
    this.shakeTimer = this.shakeDuration;
  }

  /** 触发击球瞬间冲击微缩放与微倾斜（强化暴扣、甜点抽球与极限救球的打击张力） */
  public triggerPunch(
    zoomFovDelta: number,
    tiltRad = 0,
    durationSec = 0.24,
  ): void {
    if (!this.shakeEnabled || this.showcaseMode !== 'off') return;
    if (durationSec <= 0) return;
    this.punchZoom = Math.max(this.punchZoom, Math.min(6, Math.abs(zoomFovDelta)));
    this.punchTilt = Math.max(-0.045, Math.min(0.045, tiltRad));
    this.punchDuration = Math.max(this.punchDuration, durationSec);
    this.punchTimer = this.punchDuration;
  }

  private updateCinematic(dt: number): boolean {
    if (this.cinematicKind === 'none') return false;
    this.cinematicElapsed += dt;
    const progress = Math.min(1, this.cinematicElapsed / this.cinematicDuration);

    if (progress >= 1) {
      this.cinematicKind = 'none';
      this.cinematicElapsed = 0;
      this.cinematicDuration = 0;
      this.restoreExactBaseCamera();
      return false;
    }

    if (this.cinematicKind === 'ultimate') {
      // 0~0.22 顺滑推近至英雄 3/4 侧前全景特写；0.22~0.78 宽弧环绕完整跟拍挥拍随挥与技能光柱；0.78~1.0 利落回正
      const dirSign = this.cinematicIsPlayer ? 1 : -1;
      const orbitAngle = THREE.MathUtils.lerp(-0.46, 0.52, easeInOutQuad(progress));
      const radius = 3.55;
      const heroCamPos = new THREE.Vector3(
        this.cinematicFocus.x + Math.sin(orbitAngle) * radius * dirSign + 1.05 * dirSign,
        this.cinematicFocus.y + 0.62,
        this.cinematicFocus.z + Math.cos(orbitAngle) * radius * dirSign,
      );
      const heroTarget = new THREE.Vector3(
        this.cinematicFocus.x,
        this.cinematicFocus.y + 0.04,
        this.cinematicFocus.z - 0.18 * dirSign,
      );

      let blend = 1;
      if (progress < 0.22) {
        blend = easeOutCubic(progress / 0.22);
      } else if (progress > 0.78) {
        blend = 1 - easeInOutQuad((progress - 0.78) / 0.22);
      }

      const framing = computeResponsiveFraming(this.aspect, 37);
      this.camera.position.lerpVectors(this.effectivePosition, heroCamPos, blend);
      const look = new THREE.Vector3().lerpVectors(this.baseTarget, heroTarget, blend);
      this.camera.fov = THREE.MathUtils.lerp(this.effectiveFov, framing.fov, blend);
      const tilt = 0.026 * dirSign * blend;
      this.camera.up.set(Math.sin(tilt), Math.cos(tilt), 0);
      this.camera.lookAt(look);
      this.camera.updateProjectionMatrix();
      return true;
    }

    if (this.cinematicKind === 'intro') {
      // 赛前入场仪式：环绕体育馆低空掠过球网与双方选手，最后 35% 丝滑落位至标准发球视角（自动适配南北镜像）
      const sideSign = this.viewSide === 'north' ? -1 : 1;
      const arcAngle = THREE.MathUtils.lerp(-0.92, 0.0, easeInOutQuad(progress));
      const sweepPos = new THREE.Vector3(
        Math.sin(arcAngle) * 12.2 * sideSign,
        THREE.MathUtils.lerp(5.2, this.effectivePosition.y, easeInOutQuad(progress)),
        THREE.MathUtils.lerp(10.8 * sideSign, this.effectivePosition.z, easeInOutQuad(progress)),
      );
      const sweepTarget = new THREE.Vector3(
        0,
        THREE.MathUtils.lerp(1.15, this.baseTarget.y, easeInOutQuad(progress)),
        THREE.MathUtils.lerp(-0.8 * sideSign, this.baseTarget.z, easeInOutQuad(progress)),
      );
      const blendTail = progress > 0.75 ? easeInOutQuad((progress - 0.75) / 0.25) : 0;
      const introStartFraming = computeResponsiveFraming(this.aspect, 42);
      this.camera.position.lerpVectors(sweepPos, this.effectivePosition, blendTail);
      const look = new THREE.Vector3().lerpVectors(sweepTarget, this.baseTarget, blendTail);
      this.camera.fov = THREE.MathUtils.lerp(introStartFraming.fov, this.effectiveFov, easeInOutQuad(progress));
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(look);
      this.camera.updateProjectionMatrix();
      return true;
    }

    if (this.cinematicKind === 'celebration') {
      // 得分/赢球庆祝：快速推近至得分方举拍欢呼特写，再柔和回正
      const dirSign = this.cinematicIsPlayer ? 1 : -1;
      const celebCam = new THREE.Vector3(
        this.cinematicFocus.x + 1.55 * dirSign,
        2.35,
        this.cinematicFocus.z + 4.25 * dirSign,
      );
      const celebTarget = new THREE.Vector3(
        this.cinematicFocus.x,
        1.1,
        this.cinematicFocus.z,
      );
      let blend = 1;
      if (progress < 0.28) {
        blend = easeOutCubic(progress / 0.28);
      } else if (progress > 0.72) {
        blend = 1 - easeInOutQuad((progress - 0.72) / 0.28);
      }
      const celebFraming = computeResponsiveFraming(this.aspect, 39);
      this.camera.position.lerpVectors(this.effectivePosition, celebCam, blend * 0.82);
      const look = new THREE.Vector3().lerpVectors(this.baseTarget, celebTarget, blend * 0.82);
      this.camera.fov = THREE.MathUtils.lerp(this.effectiveFov, celebFraming.fov, blend * 0.82);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(look);
      this.camera.updateProjectionMatrix();
      return true;
    }

    return false;
  }

  /** 更新电影演出、镜头冲击缩放与微震，并在结束时精确归位至基准坐标 */
  public update(dt: number): void {
    if (this.showcaseMode !== 'off') {
      this.updateShowcase(dt);
      return;
    }

    if (this.updateCinematic(dt)) {
      return;
    }

    const hadEffect = this.shakeTimer > 0 || this.punchTimer > 0;
    if (!hadEffect) return;

    let dx = 0;
    let dy = 0;
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      if (this.shakeTimer > 0 && this.shakeDuration > 0) {
        const decay = this.shakeTimer / this.shakeDuration;
        const phase = (this.shakeDuration - this.shakeTimer) * 75;
        const amp = this.shakeIntensity * decay;
        dx = Math.sin(phase) * amp;
        dy = Math.cos(phase * 1.37) * amp * 0.7;
      } else {
        this.shakeIntensity = 0;
        this.shakeDuration = 0;
      }
    }

    let fovDelta = 0;
    let tilt = 0;
    if (this.punchTimer > 0) {
      this.punchTimer = Math.max(0, this.punchTimer - dt);
      if (this.punchTimer > 0 && this.punchDuration > 0) {
        const k = 1 - this.punchTimer / this.punchDuration;
        // 极速前冲（前 25%）后丝滑弹回
        const env = k < 0.25 ? easeOutCubic(k / 0.25) : 1 - easeInOutQuad((k - 0.25) / 0.75);
        fovDelta = this.punchZoom * env;
        tilt = this.punchTilt * env;
      } else {
        this.punchZoom = 0;
        this.punchTilt = 0;
        this.punchDuration = 0;
      }
    }

    if (this.shakeTimer === 0 && this.punchTimer === 0) {
      this.restoreExactBaseCamera();
      return;
    }

    this.camera.fov = this.effectiveFov - fovDelta;
    this.camera.position.set(
      this.effectivePosition.x + dx,
      this.effectivePosition.y + dy,
      this.effectivePosition.z,
    );
    this.camera.up.set(Math.sin(tilt), Math.cos(tilt), 0);
    this.camera.lookAt(this.baseTarget);
    this.camera.updateProjectionMatrix();
  }

  public resize(aspect: number): void {
    const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
    this.aspect = safeAspect;
    this.camera.aspect = safeAspect;
    if (this.showcaseMode !== 'off') {
      const framing = computeResponsiveFraming(this.aspect, this.baseFov);
      const rawShowcaseFov =
        this.showcaseMode === 'podium'
          ? 40
          : this.showcaseMode === 'arena_pan'
            ? 44
            : 43;
      this.camera.fov = rawShowcaseFov + framing.showcaseFovBoost;
      this.camera.updateProjectionMatrix();
      return;
    }
    if (this.cinematicKind === 'none') {
      this.restoreExactBaseCamera();
    } else {
      this.recomputeResponsivePose();
      this.camera.updateProjectionMatrix();
    }
  }

  /** 返回当前镜头基准朝向在地面 XZ 平面的前向与右向单位基向量（不受微震/演出影响） */
  public getBasisXZ(): CameraBasisXZ {
    const forward = new THREE.Vector3().subVectors(this.baseTarget, this.basePosition);
    forward.y = 0;
    if (forward.lengthSq() < 1e-6) {
      forward.set(0, 0, -1);
    } else {
      forward.normalize();
    }
    const right = new THREE.Vector3()
      .crossVectors(forward, new THREE.Vector3(0, 1, 0))
      .normalize();
    return {
      forwardXZ: { x: forward.x, y: 0, z: forward.z },
      rightXZ: { x: right.x, y: 0, z: right.z },
    };
  }
}
