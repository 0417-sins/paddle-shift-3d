import React, { useEffect, useRef, useState } from 'react';
import {
  computeFootworkSweetWindow,
  isChargeInSweetSpot,
} from '../config/shotConfig';
import {
  VirtualHoldButton,
  VirtualPulseAction,
} from '../input/inputManager';
import { HudSnapshot } from '../types/gameTypes';
import { triggerHapticPulse } from '../utils/mobileDetect';

export interface MobileTouchControlsProps {
  visible: boolean;
  snapshot: HudSnapshot;
  isLandscape: boolean;
  onVirtualMove: (moveX: number, moveZ: number, sprint: boolean) => void;
  onVirtualButton: (btn: VirtualHoldButton, down: boolean) => void;
  onVirtualAction: (action: VirtualPulseAction) => void;
  onVirtualAim: (aimX: number, aimForward?: number) => void;
  onClearVirtualAim: () => void;
  onClearAll: () => void;
  onCoachMoved?: () => void;
}

interface StickVisualState {
  active: boolean;
  anchorX: number;
  anchorY: number;
  knobX: number;
  knobY: number;
  sprinting: boolean;
}

interface ActiveShotDrag {
  btn: 'left' | 'right' | 'curve';
  pointerId: number;
  startX: number;
  startY: number;
  aimX: number;
  aimY: number;
  draggingAim: boolean;
}

const STICK_MAX_RADIUS = 44;
const STICK_SPRINT_RATIO = 0.84;

/**
 * 手机双拇指街机级虚拟手柄（竖屏/横屏双自适应）：
 * - 左下区：随落随现 360° 模拟摇杆，推至发光外圈自动触发冲刺；
 * - 右下区：大拇指扇形街机按键群（抽/扣、短/吊、侧旋、起跳、飞扑、心流、绝技与动态收拍）；
 * - 按住任意出球键时，按钮外环实时呈现蓄力进度与动态绿区甜点弧，左右滑动拇指即可精细调整落点方向。
 */
export const MobileTouchControls: React.FC<MobileTouchControlsProps> = ({
  visible,
  snapshot,
  isLandscape,
  onVirtualMove,
  onVirtualButton,
  onVirtualAction,
  onVirtualAim,
  onClearVirtualAim,
  onClearAll,
  onCoachMoved,
}) => {
  const stickZoneRef = useRef<HTMLDivElement | null>(null);
  const stickPointerIdRef = useRef<number | null>(null);
  const stickOriginRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const flowPointerIdRef = useRef<number | null>(null);
  const shotDragRef = useRef<ActiveShotDrag | null>(null);
  const prevSweetSpotRef = useRef(false);

  const [stickVis, setStickVis] = useState<StickVisualState>({
    active: false,
    anchorX: 74,
    anchorY: 118,
    knobX: 0,
    knobY: 0,
    sprinting: false,
  });
  const [heldShotBtn, setHeldShotBtn] = useState<'left' | 'right' | 'curve' | null>(null);
  const [aimPreview, setAimPreview] = useState<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: -1,
    active: false,
  });
  const [flowHeld, setFlowHeld] = useState(false);

  const isSurge = snapshot.ruleVariant === 'surge';
  const isCharging = snapshot.phase === 'charging';
  const isServeReady =
    snapshot.phase === 'serve_ready' ||
    (snapshot.gameMode !== 'training' &&
      snapshot.match.phase === 'serve_ready' &&
      snapshot.match.server === 'player');
  const liveSweetSpot =
    isCharging &&
    isChargeInSweetSpot(snapshot.chargeRatio, snapshot.footworkStability);
  const sweetWindow = computeFootworkSweetWindow(snapshot.footworkStability);

  // 蓄力刚步入绿区甜点瞬间轻震提示
  useEffect(() => {
    if (visible && liveSweetSpot && !prevSweetSpotRef.current) {
      triggerHapticPulse(10);
    }
    prevSweetSpotRef.current = liveSweetSpot;
  }, [visible, liveSweetSpot]);

  // 隐藏、暂停或卸载时立刻复位所有虚拟按键与摇杆，杜绝卡键
  useEffect(() => {
    if (!visible || snapshot.paused) {
      stickPointerIdRef.current = null;
      flowPointerIdRef.current = null;
      shotDragRef.current = null;
      setStickVis((prev) =>
        prev.active
          ? { ...prev, active: false, knobX: 0, knobY: 0, sprinting: false }
          : prev,
      );
      setHeldShotBtn(null);
      setAimPreview({ x: 0, y: -1, active: false });
      setFlowHeld(false);
      onClearAll();
    }
  }, [visible, snapshot.paused, onClearAll]);

  useEffect(() => {
    return () => {
      onClearAll();
    };
  }, [onClearAll]);

  if (!visible || snapshot.paused) return null;

  // ==================== 左下虚拟摇杆 ====================
  const handleStickDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (stickPointerIdRef.current !== null) return;
    e.preventDefault();
    e.stopPropagation();
    const zone = stickZoneRef.current;
    if (!zone) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    stickPointerIdRef.current = e.pointerId;

    const rect = zone.getBoundingClientRect();
    const localX = Math.max(
      56,
      Math.min(rect.width - 56, e.clientX - rect.left),
    );
    const localY = Math.max(
      56,
      Math.min(rect.height - 56, e.clientY - rect.top),
    );
    stickOriginRef.current = { x: rect.left + localX, y: rect.top + localY };
    setStickVis({
      active: true,
      anchorX: localX,
      anchorY: localY,
      knobX: 0,
      knobY: 0,
      sprinting: false,
    });
    onCoachMoved?.();
  };

  const handleStickMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (stickPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();

    const dx = e.clientX - stickOriginRef.current.x;
    const dy = e.clientY - stickOriginRef.current.y;
    const rawDist = Math.hypot(dx, dy);
    const clampedDist = Math.min(STICK_MAX_RADIUS, rawDist);
    const nx = rawDist > 1e-4 ? dx / rawDist : 0;
    const ny = rawDist > 1e-4 ? dy / rawDist : 0;
    const knobX = nx * clampedDist;
    const knobY = ny * clampedDist;
    const normMag = clampedDist / STICK_MAX_RADIUS;
    const sprinting = rawDist >= STICK_MAX_RADIUS * STICK_SPRINT_RATIO;

    setStickVis((prev) => ({
      ...prev,
      knobX,
      knobY,
      sprinting,
    }));

    // 屏幕上推 (-Y) 对应球场前向 (+moveZ)
    onVirtualMove(nx * normMag, -ny * normMag, sprinting);
    if (normMag > 0.12) {
      onCoachMoved?.();
    }
  };

  const releaseStick = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (stickPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    stickPointerIdRef.current = null;
    setStickVis((prev) => ({
      ...prev,
      active: false,
      knobX: 0,
      knobY: 0,
      sprinting: false,
    }));
    onVirtualMove(0, 0, false);
  };

  // ==================== 右下出球蓄力 + 拇指滑动实时瞄准 ====================
  const startShotHold = (
    btn: 'left' | 'right' | 'curve',
    e: React.PointerEvent<HTMLButtonElement>,
  ): void => {
    e.preventDefault();
    e.stopPropagation();
    if (shotDragRef.current && shotDragRef.current.btn !== btn) {
      onVirtualButton(shotDragRef.current.btn, false);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    shotDragRef.current = {
      btn,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      aimX: 0,
      aimY: -1,
      draggingAim: false,
    };
    setHeldShotBtn(btn);
    setAimPreview({ x: 0, y: -1, active: false });
    onClearVirtualAim();
    onVirtualButton(btn, true);
    triggerHapticPulse(8);
  };

  const moveShotHold = (
    btn: 'left' | 'right' | 'curve',
    e: React.PointerEvent<HTMLButtonElement>,
  ): void => {
    const cur = shotDragRef.current;
    if (!cur || cur.btn !== btn || cur.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();

    const dx = e.clientX - cur.startX;
    const dy = e.clientY - cur.startY;
    const dist = Math.hypot(dx, dy);
    if (dist >= 10) {
      const aimX = Math.max(-1.15, Math.min(1.15, dx / 48));
      const aimForward = Math.max(0.42, Math.min(1.18, 0.96 - dy / 76));
      cur.draggingAim = true;
      cur.aimX = aimX;
      cur.aimY = -aimForward;
      onVirtualAim(aimX, aimForward);
      const visLen = Math.hypot(aimX, aimForward) || 1;
      setAimPreview({
        x: aimX / visLen,
        y: -aimForward / visLen,
        active: true,
      });
    }
  };

  const endShotHold = (
    btn: 'left' | 'right' | 'curve',
    e: React.PointerEvent<HTMLButtonElement>,
    cancelled: boolean,
  ): void => {
    const cur = shotDragRef.current;
    if (!cur || cur.btn !== btn || cur.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    shotDragRef.current = null;
    setHeldShotBtn(null);
    setAimPreview({ x: 0, y: -1, active: false });
    if (cancelled) {
      onVirtualAction('cancelCharge');
    } else {
      onVirtualButton(btn, false);
    }
  };

  // ==================== 心流长按与瞬间技能按钮 ====================
  const handleFlowDown = (e: React.PointerEvent<HTMLButtonElement>): void => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    flowPointerIdRef.current = e.pointerId;
    setFlowHeld(true);
    onVirtualButton('flow', true);
    triggerHapticPulse(8);
  };

  const handleFlowUp = (e: React.PointerEvent<HTMLButtonElement>): void => {
    if (flowPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    flowPointerIdRef.current = null;
    setFlowHeld(false);
    onVirtualButton('flow', false);
  };

  const firePulse = (
    action: VirtualPulseAction,
    e: React.PointerEvent<HTMLButtonElement>,
  ): void => {
    e.preventDefault();
    e.stopPropagation();
    if (action === 'cancelCharge') {
      shotDragRef.current = null;
      setHeldShotBtn(null);
      setAimPreview({ x: 0, y: -1, active: false });
    }
    onVirtualAction(action);
    triggerHapticPulse(action === 'overdrive' ? 18 : 10);
  };

  // 主抽扣按钮的 SVG 蓄力外环与甜点绿区弧
  const ringR = 36;
  const ringCirc = 2 * Math.PI * ringR;
  const activeChargeBtn = snapshot.chargeButton ?? heldShotBtn;
  const chargePct = Math.max(0, Math.min(1, snapshot.chargeRatio));
  const sweetArcLen = Math.max(
    4,
    (sweetWindow.sweetMaxRatio - sweetWindow.sweetMinRatio) * ringCirc,
  );
  const sweetDashOffset = -sweetWindow.sweetMinRatio * ringCirc;
  const surgePct = Math.max(0, Math.min(100, snapshot.playerSurge));
  const ultRingR = 23;
  const ultRingCirc = 2 * Math.PI * ultRingR;
  const ultReady = surgePct >= 100 && !snapshot.playerOverdriveArmed;

  const primaryLabel = isServeReady
    ? '发球'
    : snapshot.smashReady || snapshot.beaconActive
      ? '重扣'
      : '抽扣';
  const secondaryLabel =
    activeChargeBtn === 'right' && chargePct >= 0.75 ? '高吊' : '短/吊';

  return (
    <div
      className={`mobile-touch-controls ${isLandscape ? 'is-landscape' : 'is-portrait'}`}
      aria-label="手机虚拟双拇指触控手柄"
    >
      {/* 左下区：随落随现 360° 模拟摇杆 */}
      <div
        ref={stickZoneRef}
        className="mtc-stick-zone"
        onPointerDown={handleStickDown}
        onPointerMove={handleStickMove}
        onPointerUp={releaseStick}
        onPointerCancel={releaseStick}
      >
        <div
          className={`mtc-stick-base ${stickVis.active ? 'is-active' : ''} ${
            stickVis.sprinting ? 'is-sprinting' : ''
          }`}
          style={
            stickVis.active
              ? {
                  left: `${stickVis.anchorX}px`,
                  top: `${stickVis.anchorY}px`,
                  bottom: 'auto',
                  transform: 'translate(-50%, -50%)',
                }
              : undefined
          }
        >
          <span className="mtc-stick-dir n" aria-hidden="true" />
          <span className="mtc-stick-dir s" aria-hidden="true" />
          <span className="mtc-stick-dir w" aria-hidden="true" />
          <span className="mtc-stick-dir e" aria-hidden="true" />
          <div
            className="mtc-stick-knob"
            style={{
              transform: `translate3d(${stickVis.knobX}px, ${stickVis.knobY}px, 0)`,
            }}
          />
          <span className="mtc-stick-caption">
            {stickVis.sprinting ? '冲刺中' : '移动'}
          </span>
        </div>
      </div>

      {/* 右下区：街机扇形按键群（支持按住蓄力 + 滑动拇指实时瞄准） */}
      <div className="mtc-action-cluster">
        {/* 蓄力期间浮现的「收拍取消」胶囊 */}
        {isCharging && (
          <button
            type="button"
            className="mtc-btn mtc-btn-cancel"
            onPointerDown={(e) => firePulse('cancelCharge', e)}
            aria-label="收拍取消蓄力"
          >
            <span>收拍</span>
          </button>
        )}

        {/* 上排辅助技能槽：心流 + 绝技（仅超频赛显示） */}
        {isSurge && (
          <div className="mtc-surge-arc">
            <button
              type="button"
              className={`mtc-btn mtc-btn-flow ${
                flowHeld || snapshot.playerFlowActive ? 'is-active' : ''
              }`}
              onPointerDown={handleFlowDown}
              onPointerUp={handleFlowUp}
              onPointerCancel={handleFlowUp}
              aria-label="按住开启心流弹反"
            >
              <span>心流</span>
            </button>

            <button
              type="button"
              className={`mtc-btn mtc-btn-ult ${
                snapshot.playerOverdriveArmed
                  ? 'is-armed'
                  : ultReady
                    ? 'is-ready'
                    : ''
              }`}
              onPointerDown={(e) => firePulse('overdrive', e)}
              aria-label="破界绝技上膛"
            >
              <svg
                className="mtc-ult-svg"
                viewBox="0 0 54 54"
                aria-hidden="true"
              >
                <circle
                  cx="27"
                  cy="27"
                  r={ultRingR}
                  fill="none"
                  stroke="rgba(255,255,255,0.2)"
                  strokeWidth="4"
                />
                <circle
                  cx="27"
                  cy="27"
                  r={ultRingR}
                  fill="none"
                  stroke={
                    snapshot.playerOverdriveArmed
                      ? '#FF3B7F'
                      : ultReady
                        ? '#FFE047'
                        : '#38BDF8'
                  }
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeDasharray={ultRingCirc}
                  strokeDashoffset={ultRingCirc * (1 - surgePct / 100)}
                  transform="rotate(-90 27 27)"
                />
              </svg>
              <strong>
                {snapshot.playerOverdriveArmed
                  ? '已上膛'
                  : ultReady
                    ? '开大!'
                    : `${Math.round(surgePct)}%`}
              </strong>
              <em>绝技</em>
            </button>
          </div>
        )}

        {/* 中排战术动作：飞扑 + 起跳 + 短/吊 + 侧旋 */}
        <button
          type="button"
          className="mtc-btn mtc-btn-dive"
          onPointerDown={(e) => firePulse('dive', e)}
          aria-label="鱼跃飞扑救球"
        >
          <span>飞扑</span>
        </button>

        <button
          type="button"
          className={`mtc-btn mtc-btn-jump ${
            snapshot.smashReady || snapshot.beaconActive ? 'is-highlight' : ''
          }`}
          onPointerDown={(e) => firePulse('jump', e)}
          aria-label="跃起跳扣"
        >
          <span>起跳</span>
        </button>

        <button
          type="button"
          className={`mtc-btn mtc-btn-curve ${
            heldShotBtn === 'curve' || activeChargeBtn === 'curve'
              ? 'is-held'
              : ''
          }`}
          onPointerDown={(e) => startShotHold('curve', e)}
          onPointerMove={(e) => moveShotHold('curve', e)}
          onPointerUp={(e) => endShotHold('curve', e, false)}
          onPointerCancel={(e) => endShotHold('curve', e, true)}
          aria-label="按住蓄力香蕉侧旋球"
        >
          <span>侧旋</span>
        </button>

        <button
          type="button"
          className={`mtc-btn mtc-btn-soft ${
            heldShotBtn === 'right' || activeChargeBtn === 'right'
              ? 'is-held'
              : ''
          } ${
            activeChargeBtn === 'right' && chargePct >= 0.75 ? 'is-lob' : ''
          }`}
          onPointerDown={(e) => startShotHold('right', e)}
          onPointerMove={(e) => moveShotHold('right', e)}
          onPointerUp={(e) => endShotHold('right', e, false)}
          onPointerCancel={(e) => endShotHold('right', e, true)}
          aria-label="短按放短长按高吊"
        >
          <span>{secondaryLabel}</span>
          {activeChargeBtn === 'right' && (
            <i
              className="mtc-mini-charge-bar"
              style={{ width: `${Math.round(chargePct * 100)}%` }}
            />
          )}
        </button>

        {/* 核心主按键：抽扣 / 发球（自带绿区甜点蓄力环 + 拇指滑动瞄准方向标） */}
        <button
          type="button"
          className={`mtc-btn mtc-btn-primary ${
            heldShotBtn === 'left' || activeChargeBtn === 'left'
              ? 'is-held'
              : ''
          } ${liveSweetSpot ? 'is-sweet' : ''} ${
            snapshot.smashReady || snapshot.beaconActive ? 'is-smash' : ''
          }`}
          onPointerDown={(e) => startShotHold('left', e)}
          onPointerMove={(e) => moveShotHold('left', e)}
          onPointerUp={(e) => endShotHold('left', e, false)}
          onPointerCancel={(e) => endShotHold('left', e, true)}
          aria-label="按住蓄力平抽发球并拖动瞄准"
        >
          <svg
            className="mtc-charge-ring"
            viewBox="0 0 82 82"
            aria-hidden="true"
          >
            <circle
              cx="41"
              cy="41"
              r={ringR}
              fill="none"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="5"
            />
            {/* 动态绿区甜点窗口弧 */}
            <circle
              cx="41"
              cy="41"
              r={ringR}
              fill="none"
              stroke="rgba(196, 255, 14, 0.55)"
              strokeWidth="5"
              strokeDasharray={`${sweetArcLen} ${ringCirc}`}
              strokeDashoffset={sweetDashOffset}
              transform="rotate(-90 41 41)"
            />
            {/* 实时蓄力进度弧 */}
            {isCharging && (
              <circle
                cx="41"
                cy="41"
                r={ringR}
                fill="none"
                stroke={
                  liveSweetSpot
                    ? '#C4FF0E'
                    : chargePct > sweetWindow.sweetMaxRatio
                      ? '#FF4D6D'
                      : '#FFE047'
                }
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={ringCirc}
                strokeDashoffset={ringCirc * (1 - chargePct)}
                transform="rotate(-90 41 41)"
              />
            )}
          </svg>

          {aimPreview.active && (
            <span
              className="mtc-aim-dot"
              style={{
                transform: `translate3d(${aimPreview.x * 36}px, ${aimPreview.y * 36}px, 0)`,
              }}
              aria-hidden="true"
            />
          )}

          <strong>{primaryLabel}</strong>
          <em>{isCharging ? (liveSweetSpot ? '绿区松手!' : '拖动瞄准') : '按住蓄力'}</em>
        </button>
      </div>
    </div>
  );
};
