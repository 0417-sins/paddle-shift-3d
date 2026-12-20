import React, { useState } from 'react';
import { UserSettingsProfile } from '../career/careerSystem';
import { LabOverlayOptions } from '../types/gameTypes';
import { UI_TEXTURES } from './uiTextureAssets';
import {
  CameraIcon,
  CubeIcon,
  GearIcon,
  VolumeIcon,
} from './UiIcons';

export interface SettingsModalProps {
  open: boolean;
  muted: boolean;
  cameraLabel: string;
  settings: UserSettingsProfile;
  labOptions: LabOverlayOptions;
  onUpdateSettings: (partial: Partial<UserSettingsProfile>) => void;
  onUpdateLabOptions: (partial: Partial<LabOverlayOptions>) => void;
  onToggleMute: () => void;
  onCycleCamera: () => void;
  onOpenLabDrawer: () => void;
  onResetCareerData: () => void;
  onClose: () => void;
  onHoverSound?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  muted,
  cameraLabel,
  settings,
  labOptions,
  onUpdateSettings,
  onUpdateLabOptions,
  onToggleMute,
  onCycleCamera,
  onOpenLabDrawer,
  onResetCareerData,
  onClose,
  onHoverSound,
}) => {
  const [tab, setTab] = useState<'audio_video' | 'controls' | 'assist_dev'>(
    'audio_video',
  );
  const [confirmReset, setConfirmReset] = useState(false);

  if (!open) return null;

  return (
    <div
      className="pop-modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-label="系统设置中心"
    >
      <div
        className="pop-sheet-modal"
        style={
          {
            '--panel-bg-tex': `url(${UI_TEXTURES.texPanelCodex})`,
          } as React.CSSProperties
        }
        onClick={(e) => e.stopPropagation()}
      >
        <header className="psm-header">
          <div className="psm-title-lockup">
            <span className="psm-gear-badge">
              <GearIcon size={20} />
            </span>
            <div>
              <h2>系统设置与操控说明</h2>
              <small>声音音量 · 球场视角 · 辅助显示与本地存档</small>
            </div>
          </div>
          <button
            type="button"
            className="toy-close-btn"
            onClick={onClose}
            aria-label="关闭系统设置"
          >
            ✕
          </button>
        </header>

        <div className="pop-folder-tabs modal-tabs">
          <button
            type="button"
            className={`pop-folder-tab ${
              tab === 'audio_video' ? 'active' : ''
            }`}
            onClick={() => setTab('audio_video')}
            onMouseEnter={onHoverSound}
          >
            <VolumeIcon size={15} muted={muted} />
            <span>视听与视角</span>
          </button>
          <button
            type="button"
            className={`pop-folder-tab ${tab === 'controls' ? 'active' : ''}`}
            onClick={() => setTab('controls')}
            onMouseEnter={onHoverSound}
          >
            <span>操控说明</span>
          </button>
          <button
            type="button"
            className={`pop-folder-tab ${
              tab === 'assist_dev' ? 'active' : ''
            }`}
            onClick={() => setTab('assist_dev')}
            onMouseEnter={onHoverSound}
          >
            <CubeIcon size={15} />
            <span>辅助与存档</span>
          </button>
        </div>

        <div className="psm-body">
          {tab === 'audio_video' && (
            <div className="pop-settings-list two-col-grid">
              <div className="pop-setting-row">
                <div>
                  <strong>全局音频静音</strong>
                  <small>一键关闭或恢复赛场音效与菜单音乐 [快捷键 M]</small>
                </div>
                <button
                  type="button"
                  className={`toy-toggle-switch ${!muted ? 'on' : ''}`}
                  onClick={onToggleMute}
                >
                  {muted ? '已静音' : '声音开启'}
                </button>
              </div>

              <div className="pop-setting-row">
                <div>
                  <strong>
                    全局主音量 ({Math.round(settings.masterVolume * 100)}%)
                  </strong>
                  <small>控制挥拍击球声、落地弹跳声与欢呼音效音量</small>
                </div>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.02"
                  value={settings.masterVolume}
                  onChange={(e) =>
                    onUpdateSettings({ masterVolume: Number(e.target.value) })
                  }
                  className="pop-range-slider"
                />
              </div>

              <div className="pop-setting-row">
                <div>
                  <strong>大厅轻快背景音乐</strong>
                  <small>在菜单大厅播放轻松背景音乐（入场开赛自动静音）</small>
                </div>
                <button
                  type="button"
                  className={`toy-toggle-switch ${
                    settings.bgmEnabled ? 'on' : ''
                  }`}
                  onClick={() =>
                    onUpdateSettings({ bgmEnabled: !settings.bgmEnabled })
                  }
                >
                  {settings.bgmEnabled ? '已开启' : '已关闭'}
                </button>
              </div>

              {settings.bgmEnabled && (
                <div className="pop-setting-row">
                  <div>
                    <strong>
                      大厅音乐音量 ({Math.round(settings.bgmVolume * 100)}%)
                    </strong>
                    <small>调节菜单背景音乐音量大小</small>
                  </div>
                  <input
                    type="range"
                    min="0.05"
                    max="1"
                    step="0.05"
                    value={settings.bgmVolume}
                    onChange={(e) =>
                      onUpdateSettings({ bgmVolume: Number(e.target.value) })
                    }
                    className="pop-range-slider"
                  />
                </div>
              )}

              <div className="pop-setting-row">
                <div>
                  <strong>界面按键提示音</strong>
                  <small>悬停、点击确认与返回时的轻快反馈音效</small>
                </div>
                <button
                  type="button"
                  className={`toy-toggle-switch ${
                    settings.uiSfxEnabled ? 'on' : ''
                  }`}
                  onClick={() =>
                    onUpdateSettings({ uiSfxEnabled: !settings.uiSfxEnabled })
                  }
                >
                  {settings.uiSfxEnabled ? '已开启' : '已关闭'}
                </button>
              </div>

              <div className="pop-setting-row">
                <div>
                  <strong>重扣与绝技打击微震屏</strong>
                  <small>重扣杀或破界绝技命中瞬间触发柔和震屏反馈</small>
                </div>
                <button
                  type="button"
                  className={`toy-toggle-switch ${
                    settings.cameraShakeEnabled ? 'on' : ''
                  }`}
                  onClick={() =>
                    onUpdateSettings({
                      cameraShakeEnabled: !settings.cameraShakeEnabled,
                    })
                  }
                >
                  {settings.cameraShakeEnabled ? '已开启' : '已关闭'}
                </button>
              </div>

              <div className="pop-setting-row">
                <div>
                  <strong>局内赛点与连击横幅</strong>
                  <small>在赛点、平分决胜时刻弹出醒目提示横幅</small>
                </div>
                <button
                  type="button"
                  className={`toy-toggle-switch ${
                    settings.showAnnouncementCallouts ? 'on' : ''
                  }`}
                  onClick={() =>
                    onUpdateSettings({
                      showAnnouncementCallouts:
                        !settings.showAnnouncementCallouts,
                    })
                  }
                >
                  {settings.showAnnouncementCallouts ? '已开启' : '已关闭'}
                </button>
              </div>

              <div className="pop-setting-row">
                <div>
                  <strong>对局摄像机视角预设</strong>
                  <small>比赛途中可随时按 [V 键] 切换机位</small>
                </div>
                <button
                  type="button"
                  className="toy-btn cobalt compact"
                  onClick={onCycleCamera}
                >
                  <CameraIcon size={14} />
                  <span>{cameraLabel} ↻</span>
                </button>
              </div>

              <div className="pop-setting-row">
                <div>
                  <strong>手机触控虚拟手柄</strong>
                  <small>自动在手机与平板触控屏开启，也可手动强制显示或关闭</small>
                </div>
                <div className="pop-touch-mode-pills" role="group" aria-label="手机触控虚拟手柄开关">
                  {(
                    [
                      { id: 'auto', label: '自动' },
                      { id: 'on', label: '常显' },
                      { id: 'off', label: '关闭' },
                    ] as const
                  ).map((opt) => {
                    const currentMode = settings.touchControlsMode ?? 'auto';
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`ptm-pill ${currentMode === opt.id ? 'active' : ''}`}
                        onClick={() =>
                          onUpdateSettings({ touchControlsMode: opt.id })
                        }
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'controls' && (
            <div className="pop-controls-guide-wrap">
              <div className="pop-controls-section-head">手机触控双拇指操控（横竖屏自适应）</div>
              <div className="pop-keymap-grid mobile-guide-grid">
                <div className="pop-keymap-tile">
                  <span className="toy-keycap">左下虚拟摇杆</span>
                  <strong>360° 走位 · 推满外圈自动冲刺</strong>
                  <small>左下区域随落随现摇杆，轻推微调站稳，推至发光外圈自动加速冲刺</small>
                </div>
                <div className="pop-keymap-tile">
                  <span className="toy-keycap">按住「抽/扣」拖动松手</span>
                  <strong>蓄力击球 · 滑动拇指实时瞄准</strong>
                  <small>按住按钮蓄力看外圈甜点绿区，左右滑动拇指微调出球落点，松手出拍</small>
                </div>
                <div className="pop-keymap-tile">
                  <span className="toy-keycap">短/吊 · 侧旋 · 跳 · 扑</span>
                  <strong>短按放短 / 长按高吊 · 侧旋与飞扑</strong>
                  <small>点击「起跳」凌空重扣，跑动时点「飞扑」极限救险，蓄力中可点「收拍」取消</small>
                </div>
                <div className="pop-keymap-tile">
                  <span className="toy-keycap">按住「心流」· 点击「绝技」</span>
                  <strong>慢放弹反重球 · 满能一键开大</strong>
                  <small>超频赛专属：按住心流 0.38 倍慢放无伤弹反，满能点击绝技上膛后挥拍爆发</small>
                </div>
              </div>

              <div className="pop-controls-section-head">电脑键鼠操控</div>
              <div className="pop-keymap-grid">
              <div className="pop-keymap-tile">
                <span className="toy-keycap">W A S D / 方向键</span>
                <strong>全向灵活跑位</strong>
                <small>提前站稳可大幅拓宽脚下地面瞄准箭头的甜点绿区</small>
              </div>
              <div className="pop-keymap-tile">
                <span className="toy-keycap">鼠标移动</span>
                <strong>方向精准瞄准</strong>
                <small>控制水平出球方向，蓄力长短决定击球力度与弧线</small>
              </div>
              <div className="pop-keymap-tile">
                <span className="toy-keycap">鼠标左键（按住松开）</span>
                <strong>发球 / 上旋平抽 / 凌空重扣</strong>
                <small>蓄力至脚下地面箭头绿区松手打出完美甜点回球</small>
              </div>
              <div className="pop-keymap-tile">
                <span className="toy-keycap">鼠标右键（短按 / 长按）</span>
                <strong>下旋放短 (&lt;75%) / 越顶高吊 (≥75%)</strong>
                <small>短搓落入网前厨房区，长按挑过对手头顶</small>
              </div>
              <div className="pop-keymap-tile">
                <span className="toy-keycap">C 键 / 鼠标侧键</span>
                <strong>香蕉大侧旋球</strong>
                <small>也可左右键同按触发，轰出强烈横向拐弯弧线</small>
              </div>
              <div className="pop-keymap-tile">
                <span className="toy-keycap">Shift / Space</span>
                <strong>冲刺 [Shift] · 跃起跳扣 [Space]</strong>
                <small>【Shift + Space】或双击 Shift 触发鱼跃飞扑救球</small>
              </div>
              <div className="pop-keymap-tile">
                <span className="toy-keycap">按住 E 键 / 按 F 键</span>
                <strong>心流弹反 [E] · 破界绝技上膛 [F]</strong>
                <small>大师杯与试炼模式专属：慢放零伤弹反重炮或施放绝技</small>
              </div>
              <div className="pop-keymap-tile">
                <span className="toy-keycap">Q / Tab / V / Esc</span>
                <strong>
                  收拍 [Q] · 战报 [Tab] · 视角 [V] · 暂停 [Esc]
                </strong>
                <small>发球机训练馆内按 [R] 立即出球、按 [G] 切换发球演练</small>
              </div>
              </div>
            </div>
          )}

          {tab === 'assist_dev' && (
            <div className="pop-settings-list">
              <div className="pop-setting-row">
                <div>
                  <strong>地面来球落点与收缩时机环</strong>
                  <small>在己方半场地面提前标示来球第一落点与收缩提示圈</small>
                </div>
                <button
                  type="button"
                  className={`toy-toggle-switch ${
                    labOptions.showLandingGuide ? 'on' : ''
                  }`}
                  onClick={() =>
                    onUpdateLabOptions({
                      showLandingGuide: !labOptions.showLandingGuide,
                    })
                  }
                >
                  {labOptions.showLandingGuide ? '显示中' : '已隐藏'}
                </button>
              </div>

              <div className="pop-setting-row">
                <div>
                  <strong>气动飞行轨迹预测虚线</strong>
                  <small>实时渲染马格努斯抛物线预测轨迹与真实轨迹对比</small>
                </div>
                <button
                  type="button"
                  className={`toy-toggle-switch ${
                    labOptions.showTrajectories ? 'on' : ''
                  }`}
                  onClick={() =>
                    onUpdateLabOptions({
                      showTrajectories: !labOptions.showTrajectories,
                    })
                  }
                >
                  {labOptions.showTrajectories ? '显示中' : '已隐藏'}
                </button>
              </div>

              <div className="pop-setting-row">
                <div>
                  <strong>选手标准挥拍触球范围圈</strong>
                  <small>在角色脚下显示标准甜点触球半径圆环</small>
                </div>
                <button
                  type="button"
                  className={`toy-toggle-switch ${
                    labOptions.showReachRing ? 'on' : ''
                  }`}
                  onClick={() =>
                    onUpdateLabOptions({
                      showReachRing: !labOptions.showReachRing,
                    })
                  }
                >
                  {labOptions.showReachRing ? '显示中' : '已隐藏'}
                </button>
              </div>

              <div className="pop-setting-row">
                <div>
                  <strong>3D 模型工坊 & 物理实验室</strong>
                  <small>
                    导入外部 .glb 角色/球拍模型，或在训练馆微调物理参数 [L]
                  </small>
                </div>
                <button
                  type="button"
                  className="toy-btn cobalt compact"
                  onClick={() => {
                    onClose();
                    onOpenLabDrawer();
                  }}
                >
                  <CubeIcon size={14} />
                  <span>打开 3D 工坊抽屉</span>
                </button>
              </div>

              <div className="pop-setting-row danger-row">
                <div>
                  <strong>重置本地选手执照与勋章存档</strong>
                  <small>清空段位经验、试炼星数、大师杯桂冠与勋章墙</small>
                </div>
                {!confirmReset ? (
                  <button
                    type="button"
                    className="toy-danger-btn"
                    onClick={() => setConfirmReset(true)}
                  >
                    重置生涯存档
                  </button>
                ) : (
                  <div className="pop-confirm-pair">
                    <button
                      type="button"
                      className="toy-danger-btn solid"
                      onClick={() => {
                        onResetCareerData();
                        setConfirmReset(false);
                      }}
                    >
                      确认清空
                    </button>
                    <button
                      type="button"
                      className="toy-btn cream compact"
                      onClick={() => setConfirmReset(false)}
                    >
                      <span>取消</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <footer className="psm-footer">
          <button
            type="button"
            className="toy-btn primary-giant"
            onClick={onClose}
            onMouseEnter={onHoverSound}
          >
            <strong>保存并返回</strong>
          </button>
        </footer>
      </div>
    </div>
  );
};
