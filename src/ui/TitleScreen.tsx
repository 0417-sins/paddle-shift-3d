import React, { useEffect } from 'react';
import { CareerProfile } from '../career/careerSystem';
import { handleImgLoadRetry, UI_TEXTURES } from './uiTextureAssets';
import { GearIcon, VolumeIcon } from './UiIcons';

export interface TitleScreenProps {
  career?: CareerProfile;
  muted: boolean;
  modalOpen?: boolean;
  onStartGame: () => void;
  onOpenSettings: () => void;
  onToggleMute: () => void;
  onHoverSound?: () => void;
}

/**
 * 第 1 层 · 极简大厂开场标题屏
 * 全景呈现实时 3D 可爱体育馆，画面正中仅放专属可爱徽章、游戏名称与超大圆角「开始游戏」主按键。
 */
export const TitleScreen: React.FC<TitleScreenProps> = ({
  muted,
  modalOpen = false,
  onStartGame,
  onOpenSettings,
  onToggleMute,
  onHoverSound,
}) => {
  useEffect(() => {
    if (modalOpen) return;
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.code !== 'Enter' && e.code !== 'Space') {
        return;
      }
      if (
        e.target instanceof HTMLElement &&
        e.target.closest('.title-minimal-utils')
      ) {
        return;
      }
      e.preventDefault();
      onStartGame();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [modalOpen, onStartGame]);

  return (
    <div
      className="pop-title-stage is-minimal-title"
      role="region"
      aria-label="破界匹克球开场标题画面"
    >
      {/* 右上角仅保留极简声音与设置双圆钮 */}
      <div
        className="title-minimal-utils"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className={`toy-circle-btn ${muted ? 'is-muted' : ''}`}
          onClick={onToggleMute}
          onMouseEnter={onHoverSound}
          title={muted ? '开启声音' : '静音'}
          aria-label={muted ? '开启声音' : '静音'}
        >
          <VolumeIcon size={18} muted={muted} />
        </button>
        <button
          type="button"
          className="toy-circle-btn"
          onClick={onOpenSettings}
          onMouseEnter={onHoverSound}
          title="系统设置"
          aria-label="系统设置"
        >
          <GearIcon size={18} />
        </button>
      </div>

      {/* 居中纯净视觉焦点：柔光太阳氛围 + 浮游星芒 + 3D 徽章 + 雕塑级 Q 萌立体标题 + 暖阳糖果开始按键 */}
      <div className="title-v7-ambient-aura" aria-hidden="true" />
      <div className="title-v7-sparkles" aria-hidden="true">
        {(['s1', 's2', 's3', 's4', 's5'] as const).map((cls) => (
          <svg key={cls} className={`title-v7-spark ${cls}`} viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 1.5l2.7 7.8L22.5 12l-7.8 2.7L12 22.5l-2.7-7.8L1.5 12l7.8-2.7L12 1.5z" />
          </svg>
        ))}
      </div>

      <main className="title-minimal-center">
        <h1
          className="title-minimal-logo is-sculpted-v7 is-master-lockup-heading"
          data-text="破界匹克球"
        >
          <span className="title-v7-sr-only title-v7-svg-lockup">
            破界匹克球
          </span>
          <span
            className="title-emblem-wrap is-master-logo-lockup"
            aria-hidden="true"
          >
            <img
              src={UI_TEXTURES.titleEmblem}
              alt=""
              loading="eager"
              decoding="async"
              fetchPriority="high"
              onError={handleImgLoadRetry}
              className="title-emblem-img is-master-logo-img"
            />
          </span>
        </h1>

        <button
          type="button"
          className="title-start-primary-btn"
          onClick={onStartGame}
          onMouseEnter={onHoverSound}
        >
          <span className="tsb-play-dot" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
              <path d="M8.5 5.6a1.6 1.6 0 0 1 2.45-1.36l8.6 5.4a1.6 1.6 0 0 1 0 2.72l-8.6 5.4A1.6 1.6 0 0 1 8.5 16.4V5.6Z" />
            </svg>
          </span>
          <span className="tsb-label">开始游戏</span>
        </button>
      </main>
    </div>
  );
};
