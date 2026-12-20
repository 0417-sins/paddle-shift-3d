import React from 'react';
import { CareerProfile } from '../career/careerSystem';
import {
  BackArrowIcon,
  BoltIcon,
  GearIcon,
  PickleballSvg,
  VolumeIcon,
} from './UiIcons';

export type NavDestination =
  | 'hub'
  | 'tournament_hub'
  | 'world_tour_hub'
  | 'trials_hub'
  | 'codex'
  | 'codex_heroes'
  | 'codex_academy'
  | 'career';

export interface GlobalTopBarProps {
  currentSection: string;
  canGoBack?: boolean;
  backLabel?: string;
  onBack?: () => void;
  hasActiveMatch?: boolean;
  onResumeActiveMatch?: () => void;
  muted: boolean;
  onOpenSettings: () => void;
  onToggleMute: () => void;
  onHoverSound?: () => void;
  // 兼容旧调用签名（不再渲染顶栏多频道导航）
  activeNav?: NavDestination;
  career?: CareerProfile;
  onNavigate?: (dest: NavDestination) => void;
  onToggleLab?: () => void;
}

/**
 * 全局极简顶栏
 * 彻底移除旧版多频道导航栏，仅保留子页返回与层级标题、挂起对局「回到赛场」胶囊以及极简声音/设置双圆钮。
 */
export const GlobalTopBar: React.FC<GlobalTopBarProps> = ({
  currentSection,
  canGoBack = false,
  backLabel = '返回',
  onBack,
  hasActiveMatch = false,
  onResumeActiveMatch,
  muted,
  onOpenSettings,
  onToggleMute,
  onHoverSound,
}) => {
  return (
    <header className="pop-minimal-topbar">
      <div className="topbar-left-group">
        {canGoBack && onBack ? (
          <>
            <button
              type="button"
              className="topbar-back-pill"
              onClick={onBack}
              onMouseEnter={onHoverSound}
            >
              <BackArrowIcon size={16} />
              <span>{backLabel}</span>
            </button>
            <span className="topbar-page-title">{currentSection}</span>
          </>
        ) : (
          <div className="topbar-hub-brand">
            <PickleballSvg size={26} />
            <strong>破界匹克球</strong>
          </div>
        )}
      </div>

      <div className="topbar-right-group">
        {hasActiveMatch && onResumeActiveMatch && (
          <button
            type="button"
            className="toy-resume-pill"
            onClick={onResumeActiveMatch}
            onMouseEnter={onHoverSound}
            title="回到挂起中的赛场对局"
          >
            <BoltIcon size={15} />
            <span>回到赛场</span>
          </button>
        )}

        <div className="toy-round-btns">
          <button
            type="button"
            className={`toy-circle-btn ${muted ? 'is-muted' : ''}`}
            onClick={onToggleMute}
            onMouseEnter={onHoverSound}
            title={muted ? '开启声音' : '静音'}
            aria-label={muted ? '开启声音' : '静音'}
          >
            <VolumeIcon size={17} muted={muted} />
          </button>
          <button
            type="button"
            className="toy-circle-btn"
            onClick={onOpenSettings}
            onMouseEnter={onHoverSound}
            title="系统设置"
            aria-label="系统设置"
          >
            <GearIcon size={17} />
          </button>
        </div>
      </div>
    </header>
  );
};
