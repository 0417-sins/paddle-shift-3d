import { Vec3 } from '../types/gameTypes';
import { cloneV3 } from '../physics/vec3';

export type VirtualHoldButton = 'left' | 'right' | 'curve' | 'flow';
export type VirtualPulseAction =
  | 'jump'
  | 'dive'
  | 'overdrive'
  | 'cancelCharge'
  | 'serve'
  | 'feed';

export interface InputSnapshot {
  moveX: number;
  moveZ: number;
  sprint: boolean;
  leftDown: boolean;
  rightDown: boolean;
  curveDown: boolean;
  flowDown: boolean;
  justPressedLeft: boolean;
  justPressedRight: boolean;
  justPressedCurve: boolean;
  justPressedJump: boolean;
  justPressedDive: boolean;
  justPressedOverdrive: boolean;
  justPressedServe: boolean;
  justPressedFeed: boolean;
  justPressedCamera: boolean;
  justPressedLab: boolean;
  justPressedMute: boolean;
  justPressedCancelCharge: boolean;
  justPressedPause: boolean;
  pointerNdcX: number;
  pointerNdcY: number;
  hasPointerMoved: boolean;
  virtualAimActive?: boolean;
  virtualAimX?: number;
  virtualAimForward?: number;
  isTouchInputMode?: boolean;
}

const DEFAULT_AIM: Vec3 = { x: 0, y: 0, z: -1 };

/**
 * 纯函数：根据鼠标在地面平面的投影点计算水平击球单位方向。
 * 严格遵循铁律：鼠标距离不参与力度计算，仅取归一化方向，并设死区与前方角度限制。
 */
export function computeAimDirection(
  playerOrigin: Vec3,
  groundHitPoint: Vec3 | null,
  lastAim: Vec3,
  deadzone = 0.25,
  maxAngleFromForwardRad = (72 * Math.PI) / 180,
): Vec3 {
  if (!groundHitPoint) {
    return cloneV3(lastAim);
  }

  const dx = groundHitPoint.x - playerOrigin.x;
  const dz = groundHitPoint.z - playerOrigin.z;
  const dist = Math.hypot(dx, dz);
  if (dist < deadzone) {
    return cloneV3(lastAim);
  }

  let nx = dx / dist;
  let nz = dz / dist;

  const minForwardZ = -Math.cos(maxAngleFromForwardRad);
  if (nz > minForwardZ) {
    const signX = nx >= 0 ? 1 : -1;
    nx = signX * Math.sin(maxAngleFromForwardRad);
    nz = minForwardZ;
  }

  const len = Math.hypot(nx, nz);
  if (len < 1e-6) {
    return cloneV3(DEFAULT_AIM);
  }
  return { x: nx / len, y: 0, z: nz / len };
}

export interface MobileAimParams {
  actorPos: Vec3;
  cameraForwardXZ: Vec3;
  cameraRightXZ: Vec3;
  virtualAimActive: boolean;
  virtualAimX: number;
  virtualAimForward: number;
  moveX: number;
  isServe: boolean;
  serveTargetSignX: number;
  isNorthSide: boolean;
  maxAngleFromForwardRad?: number;
}

/**
 * 纯函数：手机双拇指触控模式下的智能水平瞄准方向解算：
 * - 按住出球键拖动瞄准时，按当前摄像机水平基向量实时输出高精度出球方向；
 * - 发球未手动拖动时，自动对准合法对角发球区中心，杜绝手机端无鼠标导致的发球出界；
 * - 对拉中未拖动出球键时，自然融合左摇杆横移倾向与回中修正，保证点击即出好球且能微调斜线。
 */
export function computeMobileTouchAimDirection(params: MobileAimParams): Vec3 {
  const maxRad = params.maxAngleFromForwardRad ?? (66 * Math.PI) / 180;
  const fwdX = params.cameraForwardXZ.x;
  const fwdZ = params.cameraForwardXZ.z;
  const rightX = params.cameraRightXZ.x;
  const rightZ = params.cameraRightXZ.z;

  const normalizeClampedForward = (rawX: number, rawZ: number): Vec3 => {
    const rawLen = Math.hypot(rawX, rawZ);
    if (rawLen < 1e-5) {
      return { x: fwdX, y: 0, z: fwdZ };
    }
    const nx = rawX / rawLen;
    const nz = rawZ / rawLen;
    const fwdDot = nx * fwdX + nz * fwdZ;
    const rightDot = nx * rightX + nz * rightZ;
    const minFwdDot = Math.cos(maxRad);
    if (fwdDot >= minFwdDot) {
      return { x: nx, y: 0, z: nz };
    }
    const signR = rightDot >= 0 ? 1 : -1;
    const clampedRight = signR * Math.sin(maxRad);
    const clampedFwd = minFwdDot;
    const fx = rightX * clampedRight + fwdX * clampedFwd;
    const fz = rightZ * clampedRight + fwdZ * clampedFwd;
    const fl = Math.hypot(fx, fz) || 1;
    return { x: fx / fl, y: 0, z: fz / fl };
  };

  if (params.virtualAimActive) {
    const aimRight = Math.max(-1.25, Math.min(1.25, params.virtualAimX));
    const aimFwd = Math.max(0.32, Math.min(1.25, params.virtualAimForward));
    return normalizeClampedForward(
      rightX * aimRight + fwdX * aimFwd,
      rightZ * aimRight + fwdZ * aimFwd,
    );
  }

  if (params.isServe) {
    const targetSign = params.serveTargetSignX >= 0 ? 1 : -1;
    const targetX = targetSign * 1.48;
    const targetZ = params.isNorthSide ? 4.4 : -4.4;
    return normalizeClampedForward(
      targetX - params.actorPos.x,
      targetZ - params.actorPos.z,
    );
  }

  // 对拉默认瞄准：结合左摇杆横向意图与边线安全回收，轻点即稳健过网
  const courtCenterBiasX = params.isNorthSide
    ? params.actorPos.x * 0.11
    : -params.actorPos.x * 0.11;
  const steerRight = Math.max(
    -0.82,
    Math.min(0.82, params.moveX * 0.58 + courtCenterBiasX),
  );
  return normalizeClampedForward(
    rightX * steerRight + fwdX * 1.0,
    rightZ * steerRight + fwdZ * 1.0,
  );
}

/**
 * 固定步长（120Hz）离散动作锁存缓冲器：
 * - 将任意刷新率（60 / 120 / 144 / 240Hz）或击球顿帧（hit-stop）期间采集到的边沿动作合并锁存；
 * - 仅在真正推进物理步（stepSimulation）的首个子步消费一次，彻底根治高刷屏漏键与低帧率单帧多步重复触发。
 */
export class StepInputBuffer {
  private latest: InputSnapshot = {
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

  public ingestFrame(frame: InputSnapshot): void {
    const cancelLatch =
      this.latest.justPressedCancelCharge || frame.justPressedCancelCharge;
    const chordUpgrade = frame.justPressedCurve;

    this.latest = {
      ...frame,
      justPressedLeft: cancelLatch || chordUpgrade
        ? false
        : this.latest.justPressedLeft || frame.justPressedLeft,
      justPressedRight: cancelLatch || chordUpgrade
        ? false
        : this.latest.justPressedRight || frame.justPressedRight,
      justPressedCurve: cancelLatch
        ? false
        : this.latest.justPressedCurve || frame.justPressedCurve,
      justPressedJump: this.latest.justPressedJump || frame.justPressedJump,
      justPressedDive: this.latest.justPressedDive || frame.justPressedDive,
      justPressedOverdrive:
        this.latest.justPressedOverdrive || frame.justPressedOverdrive,
      justPressedCancelCharge: cancelLatch,
      justPressedServe: false,
      justPressedFeed: false,
      justPressedCamera: false,
      justPressedLab: false,
      justPressedMute: false,
      justPressedPause: false,
    };
  }

  public consumeForStep(): InputSnapshot {
    const out: InputSnapshot = { ...this.latest };
    this.latest.justPressedLeft = false;
    this.latest.justPressedRight = false;
    this.latest.justPressedCurve = false;
    this.latest.justPressedJump = false;
    this.latest.justPressedDive = false;
    this.latest.justPressedOverdrive = false;
    this.latest.justPressedCancelCharge = false;
    return out;
  }

  public peekContinuous(): InputSnapshot {
    return {
      ...this.latest,
      justPressedLeft: false,
      justPressedRight: false,
      justPressedCurve: false,
      justPressedJump: false,
      justPressedDive: false,
      justPressedOverdrive: false,
      justPressedCancelCharge: false,
    };
  }

  public clear(): void {
    this.latest = {
      ...this.latest,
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
      justPressedCancelCharge: false,
    };
  }
}

/** 键鼠输入管理器：支持香蕉侧旋(C/侧键/双键位图)、心流感知(E)、破界绝技(F)、鱼跃飞扑(Shift+Space/双击Shift) */
export class InputManager {
  private readonly keys = new Set<string>();
  private mouseButtonsMask = 0;
  private chordLatched = false;
  private suppressHoldUntilRelease = false;
  private leftDown = false;
  private rightDown = false;
  private sideMouseCurveDown = false;
  private justPressedLeft = false;
  private justPressedRight = false;
  private justPressedCurve = false;
  private justPressedJump = false;
  private justPressedDive = false;
  private justPressedOverdrive = false;
  private justPressedServe = false;
  private justPressedFeed = false;
  private justPressedCamera = false;
  private justPressedLab = false;
  private justPressedMute = false;
  private justPressedCancelCharge = false;
  private justPressedPause = false;
  private lastShiftTapMs = 0;
  private pointerNdcX = 0;
  private pointerNdcY = 0;
  private hasPointerMoved = false;

  // 手机触控虚拟手柄状态
  private touchControlsEnabled = false;
  private virtualMoveX = 0;
  private virtualMoveZ = 0;
  private virtualSprint = false;
  private virtualLeftDown = false;
  private virtualRightDown = false;
  private virtualCurveDown = false;
  private virtualFlowDown = false;
  private virtualAimActive = false;
  private virtualAimX = 0;
  private virtualAimForward = 1;

  private readonly targetElement: HTMLElement;
  private readonly onBlurAutoPause?: () => void;

  constructor(targetElement: HTMLElement, onBlurAutoPause?: () => void) {
    this.targetElement = targetElement;
    this.onBlurAutoPause = onBlurAutoPause;
    this.bindEvents();
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Space' && e.target === document.body) {
      e.preventDefault();
    }
    if (!e.repeat) {
      const shiftHeld =
        this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || e.shiftKey;

      if (e.code === 'Space') {
        if (shiftHeld) {
          this.justPressedDive = true;
        } else {
          this.justPressedJump = true;
        }
      }
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        const now = performance.now();
        if (now - this.lastShiftTapMs <= 260) {
          this.justPressedDive = true;
          this.lastShiftTapMs = 0;
        } else {
          this.lastShiftTapMs = now;
        }
      }
      if (e.code === 'KeyC') this.justPressedCurve = true;
      if (e.code === 'KeyF') this.justPressedOverdrive = true;
      if (e.code === 'KeyG') this.justPressedServe = true;
      if (e.code === 'KeyR') this.justPressedFeed = true;
      if (e.code === 'KeyV') this.justPressedCamera = true;
      if (e.code === 'KeyL') this.justPressedLab = true;
      if (e.code === 'KeyM') this.justPressedMute = true;
      if (e.code === 'KeyQ') {
        this.justPressedCancelCharge = true;
        this.suppressHoldUntilRelease = true;
        this.leftDown = false;
        this.rightDown = false;
        this.sideMouseCurveDown = false;
        this.chordLatched = false;
        this.keys.delete('KeyC');
      }
      if (e.code === 'Escape') this.justPressedPause = true;
    }
    this.keys.add(e.code);
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private syncButtonsFromMask(mask: number): void {
    this.mouseButtonsMask = mask;
    if ((mask & 31) === 0) {
      this.suppressHoldUntilRelease = false;
      this.chordLatched = false;
    }
    if (this.suppressHoldUntilRelease) {
      this.leftDown = false;
      this.rightDown = false;
      this.sideMouseCurveDown = false;
      return;
    }
    this.leftDown = (mask & 1) !== 0;
    this.rightDown = (mask & 2) !== 0;
    this.sideMouseCurveDown = (mask & 28) !== 0;
    if ((mask & 3) === 3) {
      if (!this.chordLatched) {
        this.justPressedCurve = true;
        this.justPressedLeft = false;
        this.justPressedRight = false;
      }
      this.chordLatched = true;
    } else if ((mask & 3) === 0) {
      this.chordLatched = false;
    }
  }

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (this.touchControlsEnabled && e.pointerType === 'touch') {
      if (e.target === this.targetElement) {
        const rect = this.targetElement.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          this.pointerNdcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          this.pointerNdcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          this.hasPointerMoved = true;
        }
      }
      return;
    }

    this.syncButtonsFromMask(e.buttons);

    const rect = this.targetElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.pointerNdcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.hasPointerMoved = true;
  };

  private readonly handlePointerDown = (e: PointerEvent): void => {
    const rect = this.targetElement.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      this.pointerNdcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.hasPointerMoved = true;
    }

    // 手机虚拟手柄启用时，画布上的触控仅用于指点瞄准，绝不误触发鼠标左键蓄力
    if (this.touchControlsEnabled && e.pointerType === 'touch') {
      return;
    }

    const bit =
      e.button === 0
        ? 1
        : e.button === 2
          ? 2
          : e.button === 1
            ? 4
            : e.button === 3
              ? 8
              : e.button === 4
                ? 16
                : 0;
    if (e.button === 2 || e.button === 1 || e.button === 3 || e.button === 4) {
      e.preventDefault();
    }

    this.suppressHoldUntilRelease = false;
    const prevMask = this.mouseButtonsMask;
    const nextMask = (e.buttons || 0) | prevMask | bit;

    if ((nextMask & 3) === 3) {
      if (!this.chordLatched) {
        this.justPressedCurve = true;
        this.justPressedLeft = false;
        this.justPressedRight = false;
      }
      this.chordLatched = true;
    } else if (bit === 1 && (prevMask & 1) === 0) {
      this.justPressedLeft = true;
    } else if (bit === 2 && (prevMask & 2) === 0) {
      this.justPressedRight = true;
    } else if ((bit & 28) !== 0 && (prevMask & 28) === 0) {
      this.justPressedCurve = true;
    }

    this.syncButtonsFromMask(nextMask);
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    if (this.touchControlsEnabled && e.pointerType === 'touch') {
      return;
    }
    const clearBit =
      e.button === 0
        ? 1
        : e.button === 2
          ? 2
          : e.button === 1
            ? 4
            : e.button === 3
              ? 8
              : e.button === 4
                ? 16
                : 0;
    const nextMask = e.buttons !== undefined ? e.buttons & ~clearBit : this.mouseButtonsMask & ~clearBit;
    this.syncButtonsFromMask(nextMask);
  };

  private readonly handleMouseUp = (e: MouseEvent): void => {
    const clearBit =
      e.button === 0
        ? 1
        : e.button === 2
          ? 2
          : e.button === 1
            ? 4
            : e.button === 3
              ? 8
              : e.button === 4
                ? 16
                : 0;
    const nextMask = e.buttons !== undefined ? e.buttons & ~clearBit : this.mouseButtonsMask & ~clearBit;
    this.syncButtonsFromMask(nextMask);
  };

  private readonly handlePointerCancel = (): void => {
    this.syncButtonsFromMask(0);
  };

  private readonly handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private readonly handleWindowBlur = (): void => {
    this.clearAll();
    this.onBlurAutoPause?.();
  };

  private readonly handleVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      this.clearAll();
      this.onBlurAutoPause?.();
    }
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('pointercancel', this.handlePointerCancel);
    window.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.targetElement.addEventListener('pointerdown', this.handlePointerDown);
  }

  public setTouchControlsEnabled(enabled: boolean): void {
    this.touchControlsEnabled = enabled;
    if (!enabled) {
      this.clearVirtualInputs();
    }
  }

  public setVirtualMove(moveX: number, moveZ: number, sprint: boolean): void {
    const len = Math.hypot(moveX, moveZ);
    if (len < 0.06) {
      this.virtualMoveX = 0;
      this.virtualMoveZ = 0;
      this.virtualSprint = false;
      return;
    }
    const clampedLen = Math.min(1, len);
    this.virtualMoveX = (moveX / len) * clampedLen;
    this.virtualMoveZ = (moveZ / len) * clampedLen;
    this.virtualSprint = sprint;
  }

  public setVirtualButton(btn: VirtualHoldButton, down: boolean): void {
    if (down) {
      this.suppressHoldUntilRelease = false;
    }
    if (btn === 'left') {
      if (down && !this.virtualLeftDown) this.justPressedLeft = true;
      this.virtualLeftDown = down;
    } else if (btn === 'right') {
      if (down && !this.virtualRightDown) this.justPressedRight = true;
      this.virtualRightDown = down;
    } else if (btn === 'curve') {
      if (down && !this.virtualCurveDown) this.justPressedCurve = true;
      this.virtualCurveDown = down;
    } else if (btn === 'flow') {
      this.virtualFlowDown = down;
    }
  }

  public triggerVirtualAction(action: VirtualPulseAction): void {
    switch (action) {
      case 'jump':
        this.justPressedJump = true;
        break;
      case 'dive':
        this.justPressedDive = true;
        break;
      case 'overdrive':
        this.justPressedOverdrive = true;
        break;
      case 'cancelCharge':
        this.justPressedCancelCharge = true;
        this.virtualLeftDown = false;
        this.virtualRightDown = false;
        this.virtualCurveDown = false;
        this.virtualAimActive = false;
        break;
      case 'serve':
        this.justPressedServe = true;
        break;
      case 'feed':
        this.justPressedFeed = true;
        break;
    }
  }

  public setVirtualAim(aimX: number, aimForward = 1): void {
    this.virtualAimActive = true;
    this.virtualAimX = aimX;
    this.virtualAimForward = aimForward;
    this.hasPointerMoved = false;
  }

  public clearVirtualAim(): void {
    this.virtualAimActive = false;
  }

  public clearVirtualInputs(): void {
    this.virtualMoveX = 0;
    this.virtualMoveZ = 0;
    this.virtualSprint = false;
    this.virtualLeftDown = false;
    this.virtualRightDown = false;
    this.virtualCurveDown = false;
    this.virtualFlowDown = false;
    this.virtualAimActive = false;
    this.virtualAimX = 0;
    this.virtualAimForward = 1;
  }

  public clearAll(): void {
    this.keys.clear();
    this.clearVirtualInputs();
    this.mouseButtonsMask = 0;
    this.chordLatched = false;
    this.suppressHoldUntilRelease = false;
    this.leftDown = false;
    this.rightDown = false;
    this.sideMouseCurveDown = false;
    this.justPressedLeft = false;
    this.justPressedRight = false;
    this.justPressedCurve = false;
    this.justPressedJump = false;
    this.justPressedDive = false;
    this.justPressedOverdrive = false;
    this.justPressedServe = false;
    this.justPressedFeed = false;
    this.justPressedCamera = false;
    this.justPressedLab = false;
    this.justPressedMute = false;
    this.justPressedCancelCharge = false;
    this.justPressedPause = false;
  }

  public pollSnapshot(): InputSnapshot {
    const keyMoveX =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const keyMoveZ =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const moveX = keyMoveX !== 0 ? keyMoveX : this.virtualMoveX;
    const moveZ = keyMoveZ !== 0 ? keyMoveZ : this.virtualMoveZ;
    const sprint =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.virtualSprint;
    const chordCurve = this.chordLatched || (this.leftDown && this.rightDown);
    const curveDown =
      this.keys.has('KeyC') ||
      this.sideMouseCurveDown ||
      chordCurve ||
      this.virtualCurveDown;
    const flowDown = this.keys.has('KeyE') || this.virtualFlowDown;
    const resolvedLeftDown = (this.leftDown && !chordCurve) || this.virtualLeftDown;
    const resolvedRightDown =
      (this.rightDown && !chordCurve) || this.virtualRightDown;

    const snapshot: InputSnapshot = {
      moveX,
      moveZ,
      sprint,
      leftDown: resolvedLeftDown,
      rightDown: resolvedRightDown,
      curveDown,
      flowDown,
      justPressedLeft: this.justPressedLeft && !chordCurve,
      justPressedRight: this.justPressedRight && !chordCurve,
      justPressedCurve: this.justPressedCurve,
      justPressedJump: this.justPressedJump,
      justPressedDive: this.justPressedDive,
      justPressedOverdrive: this.justPressedOverdrive,
      justPressedServe: this.justPressedServe,
      justPressedFeed: this.justPressedFeed,
      justPressedCamera: this.justPressedCamera,
      justPressedLab: this.justPressedLab,
      justPressedMute: this.justPressedMute,
      justPressedCancelCharge: this.justPressedCancelCharge,
      justPressedPause: this.justPressedPause,
      pointerNdcX: this.pointerNdcX,
      pointerNdcY: this.pointerNdcY,
      hasPointerMoved: this.hasPointerMoved,
      virtualAimActive: this.virtualAimActive,
      virtualAimX: this.virtualAimX,
      virtualAimForward: this.virtualAimForward,
      isTouchInputMode: this.touchControlsEnabled,
    };

    this.justPressedLeft = false;
    this.justPressedRight = false;
    this.justPressedCurve = false;
    this.justPressedJump = false;
    this.justPressedDive = false;
    this.justPressedOverdrive = false;
    this.justPressedServe = false;
    this.justPressedFeed = false;
    this.justPressedCamera = false;
    this.justPressedLab = false;
    this.justPressedMute = false;
    this.justPressedCancelCharge = false;
    this.justPressedPause = false;

    return snapshot;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('pointercancel', this.handlePointerCancel);
    window.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.targetElement.removeEventListener('pointerdown', this.handlePointerDown);
  }
}
