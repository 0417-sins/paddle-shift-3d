import React, { useEffect } from 'react';
import { CareerProfile } from '../career/careerSystem';
import { CutoutImg } from './cutoutImage';
import { UI_TEXTURES } from './uiTextureAssets';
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
        <div className="title-emblem-wrap" aria-hidden="true">
          <CutoutImg
            src={UI_TEXTURES.titleEmblem}
            alt=""
            className="title-emblem-img"
          />
        </div>

        <h1 className="title-minimal-logo is-sculpted-v7" data-text="破界匹克球">
          <span className="title-v7-sr-only">破界匹克球</span>
          <svg
            className="title-v7-svg-lockup"
            viewBox="0 0 640 162"
            role="img"
            aria-label="破界匹克球"
          >
            <defs>
              <linearGradient id="v7LogoFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FFFDF2" />
                <stop offset="46%" stopColor="#FFF0A8" />
                <stop offset="76%" stopColor="#FFC83D" />
                <stop offset="100%" stopColor="#FF8A1F" />
              </linearGradient>
              <linearGradient id="v7LogoGloss" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
                <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="v7Swoosh" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#00D2FF" stopOpacity="0" />
                <stop offset="28%" stopColor="#00D2FF" stopOpacity="0.95" />
                <stop offset="72%" stopColor="#FFE156" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#FF6B24" stopOpacity="0" />
              </linearGradient>
              <clipPath id="v7LogoTopHalf">
                <rect x="0" y="0" width="640" height="72" />
              </clipPath>
            </defs>

            {/* 底部流光动感彩带 */}
            <path
              d="M94 134 Q320 156 546 130 Q320 144 94 134 Z"
              fill="url(#v7Swoosh)"
            />

            {/* 立体深宝蓝物理厚底挤出层 */}
            <g
              fontFamily="ResourceHanRoundedCN, PingFang SC, Microsoft YaHei UI, sans-serif"
              fontWeight="900"
              fontSize="104"
              textAnchor="middle"
              strokeLinejoin="round"
              strokeLinecap="round"
            >
              <g transform="translate(0, 12)" fill="#0D2F7A" stroke="#0D2F7A" strokeWidth="26">
                <text x="112" y="110" transform="rotate(-4 112 110)">破</text>
                <text x="216" y="106" transform="rotate(2.5 216 106)">界</text>
                <text x="320" y="104" transform="rotate(-2 320 104)">匹</text>
                <text x="424" y="106" transform="rotate(2.5 424 106)">克</text>
                <text x="528" y="110" transform="rotate(-3.5 528 110)">球</text>
              </g>

              {/* 厚实奶油白 Q 萌贴纸外轮廓 */}
              <g transform="translate(0, 2)" fill="#FFFFFF" stroke="#FFFFFF" strokeWidth="24">
                <text x="112" y="110" transform="rotate(-4 112 110)">破</text>
                <text x="216" y="106" transform="rotate(2.5 216 106)">界</text>
                <text x="320" y="104" transform="rotate(-2 320 104)">匹</text>
                <text x="424" y="106" transform="rotate(2.5 424 106)">克</text>
                <text x="528" y="110" transform="rotate(-3.5 528 110)">球</text>
              </g>

              {/* 钴蓝内描边 + 暖阳糖果光泽填充 */}
              <g fill="url(#v7LogoFill)" stroke="#1247C6" strokeWidth="9" paintOrder="stroke fill">
                <text x="112" y="110" transform="rotate(-4 112 110)">破</text>
                <text x="216" y="106" transform="rotate(2.5 216 106)">界</text>
                <text x="320" y="104" transform="rotate(-2 320 104)">匹</text>
                <text x="424" y="106" transform="rotate(2.5 424 106)">克</text>
                <text x="528" y="110" transform="rotate(-3.5 528 110)">球</text>
              </g>

              {/* 上半截果冻高光反光层 */}
              <g fill="url(#v7LogoGloss)" clipPath="url(#v7LogoTopHalf)">
                <text x="112" y="110" transform="rotate(-4 112 110)">破</text>
                <text x="216" y="106" transform="rotate(2.5 216 106)">界</text>
                <text x="320" y="104" transform="rotate(-2 320 104)">匹</text>
                <text x="424" y="106" transform="rotate(2.5 424 106)">克</text>
                <text x="528" y="110" transform="rotate(-3.5 528 110)">球</text>
              </g>
            </g>
          </svg>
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
