import React, { useState } from 'react';
import { PhysicsConfig } from '../config/physicsConfig';
import { ChargeConfig } from '../config/shotConfig';
import { CustomModelSlot } from '../render/gltfModelAdapter';
import { HudSnapshot, LabOverlayOptions } from '../types/gameTypes';
import { UI_TEXTURES } from './uiTextureAssets';
import { BoltIcon, CubeIcon } from './UiIcons';

export interface PhysicsLabDrawerProps {
  open: boolean;
  snapshot: HudSnapshot;
  physicsConfig: PhysicsConfig;
  chargeConfig: ChargeConfig;
  labOptions: LabOverlayOptions;
  modelNames: Record<CustomModelSlot, string>;
  customModelScale: number;
  hoverFlags: { player: boolean; ai: boolean };
  onToggleHover: (role: 'player' | 'ai', enabled: boolean) => void;
  onChangeModelScale: (scale: number) => void;
  onUploadModel: (slot: CustomModelSlot, file: File) => Promise<void>;
  onRotateModel: (slot: CustomModelSlot) => void;
  onResetModels: () => void;
  onUpdatePhysics: (partial: Partial<PhysicsConfig>) => void;
  onUpdateCharge: (partial: Partial<ChargeConfig>) => void;
  onUpdateLabOptions: (partial: Partial<LabOverlayOptions>) => void;
  onReset: () => void;
  onClose: () => void;
}

const MODEL_SLOTS: { slot: CustomModelSlot; title: string }[] = [
  { slot: 'player', title: '玩家角色模型' },
  { slot: 'playerPaddle', title: '玩家专属球拍' },
  { slot: 'ai', title: '对手角色模型' },
  { slot: 'aiPaddle', title: '对手专属球拍' },
  { slot: 'umpire', title: '场边主裁判' },
  { slot: 'chair', title: '高脚裁判椅' },
  { slot: 'machine', title: '智能发球机' },
  { slot: 'bench', title: '场边休息椅' },
  { slot: 'parasol', title: '遮阳伞道具' },
  { slot: 'tree', title: '场外景观树' },
];

export const PhysicsLabDrawer: React.FC<PhysicsLabDrawerProps> = ({
  open,
  snapshot,
  physicsConfig,
  chargeConfig,
  labOptions,
  modelNames,
  customModelScale,
  hoverFlags,
  onToggleHover,
  onChangeModelScale,
  onUploadModel,
  onRotateModel,
  onResetModels,
  onUpdatePhysics,
  onUpdateCharge,
  onUpdateLabOptions,
  onReset,
  onClose,
}) => {
  const [labTab, setLabTab] = useState<'models' | 'physics'>('models');
  const isCompetitiveLocked = snapshot.gameMode !== 'training';

  if (!open) return null;

  return (
    <aside
      className="pop-lab-drawer"
      style={
        {
          '--panel-bg-tex': `url(${UI_TEXTURES.texPanelCodex})`,
        } as React.CSSProperties
      }
      role="dialog"
      aria-label="3D 模型工坊与物理实验室"
    >
      <div className="pld-header">
        <div className="pld-title-wrap">
          <span className="pld-cube-icon">
            <CubeIcon size={18} />
          </span>
          <div>
            <h3>3D 模型工坊 & 物理台</h3>
            <small>支持 .glb 拖拽热插拔 · 120Hz 气动物理</small>
          </div>
        </div>
        <button
          type="button"
          className="toy-close-btn"
          onClick={onClose}
          title="关闭工坊抽屉 [Esc]"
        >
          ✕
        </button>
      </div>

      <div className="pld-tabs-bar">
        <button
          type="button"
          className={`pld-tab-pill ${labTab === 'models' ? 'active' : ''}`}
          onClick={() => setLabTab('models')}
        >
          <CubeIcon size={14} />
          <span>3D 模型装入 (10)</span>
        </button>
        <button
          type="button"
          className={`pld-tab-pill ${labTab === 'physics' ? 'active' : ''}`}
          onClick={() => setLabTab('physics')}
        >
          <BoltIcon size={14} />
          <span>气动物理与辅助线</span>
        </button>
      </div>

      <div className="pld-scroll-body">
        {isCompetitiveLocked && (
          <div className="pld-competitive-lock-banner" role="status">
            <strong>正式赛事保护中</strong>
            <span>
              当前正式对局锁定角色本命球拍与赛事标准物理。独立换模与物理实验请进入【发球机训练馆】调试。
            </span>
          </div>
        )}
        {labTab === 'models' ? (
          <div className="pld-card">
            <p className="pld-tip">
              可将外部 <code>.glb</code> 模型拖入训练馆画面，或按槽位一键装入：
            </p>
            <div className="pld-slots-grid">
              {MODEL_SLOTS.map(({ slot, title }) => {
                const isActorSlot =
                  slot === 'player' ||
                  slot === 'ai' ||
                  slot === 'playerPaddle' ||
                  slot === 'aiPaddle';
                const slotLocked = isCompetitiveLocked && isActorSlot;
                return (
                  <div key={slot} className="pld-slot-row">
                    <div className="pld-slot-info">
                      <strong>{title}</strong>
                      <span title={modelNames[slot]}>
                        {slotLocked ? '正式赛锁定官方配置' : modelNames[slot]}
                      </span>
                    </div>
                    <div className="pld-slot-btns">
                      <label
                        className={`pld-upload-pill ${
                          slotLocked ? 'is-disabled' : ''
                        }`}
                        title={
                          slotLocked
                            ? '正式赛锁定，请在发球机训练馆调试'
                            : '装入 .glb 模型'
                        }
                      >
                        {slotLocked ? '锁定' : '装入'}
                        <input
                          type="file"
                          accept=".glb,.gltf"
                          hidden
                          disabled={slotLocked}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f && !slotLocked) void onUploadModel(slot, f);
                            e.currentTarget.value = '';
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        className="pld-rot-pill"
                        title="点击每次旋转 90° 修正朝向"
                        disabled={slotLocked}
                        onClick={() => onRotateModel(slot)}
                      >
                        ↻90°
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <label className="pld-slider-row">
              <div className="pld-slider-head">
                <span>导入角色体型倍率</span>
                <strong>{customModelScale.toFixed(2)}x</strong>
              </div>
              <input
                type="range"
                min="0.7"
                max="1.4"
                step="0.02"
                value={customModelScale}
                onChange={(e) => onChangeModelScale(Number(e.target.value))}
                className="pop-range-slider full"
              />
            </label>

            <div className="pld-checks-inline">
              <label className="pld-check">
                <input
                  type="checkbox"
                  checked={hoverFlags.player}
                  onChange={(e) => onToggleHover('player', e.target.checked)}
                />
                <span>我方悬浮姿态</span>
              </label>
              <label className="pld-check">
                <input
                  type="checkbox"
                  checked={hoverFlags.ai}
                  onChange={(e) => onToggleHover('ai', e.target.checked)}
                />
                <span>对手悬浮姿态</span>
              </label>
            </div>

            <button
              type="button"
              className="toy-btn cream full-w compact"
              onClick={onResetModels}
            >
              <span>恢复内置 3D 潮玩模型</span>
            </button>
          </div>
        ) : (
          <>
            <div className="pld-telemetry-grid">
              <div>
                <span>渲染帧率</span>
                <strong>{snapshot.fps} FPS</strong>
              </div>
              <div>
                <span>物理步耗时</span>
                <strong>{snapshot.physicsStepMs.toFixed(2)} ms</strong>
              </div>
              <div>
                <span>实时球速</span>
                <strong>{(snapshot.ballSpeedMps * 3.6).toFixed(0)} km/h</strong>
              </div>
              <div>
                <span>球高 / 旋转</span>
                <strong>
                  {snapshot.ballHeightM.toFixed(2)}m ·{' '}
                  {snapshot.ballSpinRad.toFixed(0)}r/s
                </strong>
              </div>
            </div>

            <div className="pld-card">
              <h4>赛场视觉辅助线</h4>
              <label className="pld-check">
                <input
                  type="checkbox"
                  checked={labOptions.showTrajectories}
                  onChange={(e) =>
                    onUpdateLabOptions({ showTrajectories: e.target.checked })
                  }
                />
                <span>显示预测虚线与真实飞行弧线</span>
              </label>
              <label className="pld-check">
                <input
                  type="checkbox"
                  checked={labOptions.showLandingGuide}
                  onChange={(e) =>
                    onUpdateLabOptions({ showLandingGuide: e.target.checked })
                  }
                />
                <span>显示地面来球落点与收缩时机环</span>
              </label>
              <label className="pld-check">
                <input
                  type="checkbox"
                  checked={labOptions.showReachRing}
                  onChange={(e) =>
                    onUpdateLabOptions({ showReachRing: e.target.checked })
                  }
                />
                <span>显示人物标准甜点触球范围圈</span>
              </label>
            </div>

            <div className="pld-card">
              <h4>
                实时气动力学常数
                {isCompetitiveLocked ? '（正式赛锁定标准值，训练馆生效）' : ''}
              </h4>
              <label className="pld-slider-row">
                <div className="pld-slider-head">
                  <span>重力加速度 (g)</span>
                  <strong>{physicsConfig.gravity.toFixed(2)} m/s²</strong>
                </div>
                <input
                  type="range"
                  min="4"
                  max="16"
                  step="0.1"
                  disabled={isCompetitiveLocked}
                  value={physicsConfig.gravity}
                  onChange={(e) =>
                    onUpdatePhysics({ gravity: Number(e.target.value) })
                  }
                  className="pop-range-slider full"
                />
              </label>

              <label className="pld-slider-row">
                <div className="pld-slider-head">
                  <span>空气阻力系数 (Cd)</span>
                  <strong>{physicsConfig.dragCoefficient.toFixed(2)}</strong>
                </div>
                <input
                  type="range"
                  min="0"
                  max="1.2"
                  step="0.02"
                  disabled={isCompetitiveLocked}
                  value={physicsConfig.dragCoefficient}
                  onChange={(e) =>
                    onUpdatePhysics({
                      dragCoefficient: Number(e.target.value),
                    })
                  }
                  className="pop-range-slider full"
                />
              </label>

              <label className="pld-slider-row">
                <div className="pld-slider-head">
                  <span>马格努斯旋转系数</span>
                  <strong>{physicsConfig.magnusCoeff.toFixed(5)}</strong>
                </div>
                <input
                  type="range"
                  min="0"
                  max="0.0015"
                  step="0.00005"
                  disabled={isCompetitiveLocked}
                  value={physicsConfig.magnusCoeff}
                  onChange={(e) =>
                    onUpdatePhysics({ magnusCoeff: Number(e.target.value) })
                  }
                  className="pop-range-slider full"
                />
              </label>

              <label className="pld-slider-row">
                <div className="pld-slider-head">
                  <span>球场弹性恢复 (e)</span>
                  <strong>{physicsConfig.groundRestitution.toFixed(2)}</strong>
                </div>
                <input
                  type="range"
                  min="0.3"
                  max="0.9"
                  step="0.02"
                  disabled={isCompetitiveLocked}
                  value={physicsConfig.groundRestitution}
                  onChange={(e) =>
                    onUpdatePhysics({
                      groundRestitution: Number(e.target.value),
                    })
                  }
                  className="pop-range-slider full"
                />
              </label>

              <label className="pld-slider-row">
                <div className="pld-slider-head">
                  <span>满蓄力时长</span>
                  <strong>{chargeConfig.maxChargeTime.toFixed(2)} s</strong>
                </div>
                <input
                  type="range"
                  min="0.35"
                  max="1.2"
                  step="0.05"
                  disabled={isCompetitiveLocked}
                  value={chargeConfig.maxChargeTime}
                  onChange={(e) =>
                    onUpdateCharge({ maxChargeTime: Number(e.target.value) })
                  }
                  className="pop-range-slider full"
                />
              </label>
            </div>

            <button
              type="button"
              className="toy-btn cobalt full-w compact"
              onClick={onReset}
            >
              <span>恢复赛事标准物理参数</span>
            </button>
          </>
        )}
      </div>
    </aside>
  );
};
