import React from 'react';
import { GlobalTopBar } from './GlobalTopBar';
import { handleImgLoadRetry, UI_TEXTURES } from './uiTextureAssets';

export interface MainHubProps {
  muted: boolean;
  hasActiveMatch: boolean;
  onResumeActiveMatch: () => void;
  onOpenMasters: () => void;
  onOpenWorldTour: () => void;
  onOpenOnlinePvp?: () => void;
  onOpenTrainingHub: () => void;
  onOpenCodex: () => void;
  onOpenSettings: () => void;
  onToggleMute: () => void;
  onHoverSound?: () => void;
}

interface HubPortalItem {
  id: 'masters' | 'world_tour' | 'online_pvp' | 'training' | 'codex';
  className: string;
  badge: string;
  title: string;
  subtitle: string;
  artUrl: string;
  onSelect: () => void;
}

/**
 * 第 2 层 · 精简模式主大厅
 * 干净大气地呈现 4 张统一 Q 版呆萌大圆角插画模式入口卡片，彻底移除快速开战、自由选对手与多余杂项。
 */
export const MainHub: React.FC<MainHubProps> = ({
  muted,
  hasActiveMatch,
  onResumeActiveMatch,
  onOpenMasters,
  onOpenWorldTour,
  onOpenOnlinePvp,
  onOpenTrainingHub,
  onOpenCodex,
  onOpenSettings,
  onToggleMute,
  onHoverSound,
}) => {
  const portals: HubPortalItem[] = [
    {
      id: 'masters',
      className: 'mode-masters',
      badge: '超频大招赛',
      title: '破界大师杯',
      subtitle: '特殊技能超频赛 · 挑战专属机器 BOSS',
      artUrl: UI_TEXTURES.modeMasters,
      onSelect: onOpenMasters,
    },
    {
      id: 'world_tour',
      className: 'mode-world-tour',
      badge: '标准竞技赛',
      title: '世界巡回赛',
      subtitle: '纯粹标准匹克球 · 环游世界四站巡回',
      artUrl: UI_TEXTURES.modeWorldTour,
      onSelect: onOpenWorldTour,
    },
    ...(onOpenOnlinePvp
      ? [
          {
            id: 'online_pvp' as const,
            className: 'mode-online-pvp',
            badge: '实时双人联机',
            title: '联机对战',
            subtitle: '房间号跨端约战 · 公开大厅秒速切磋',
            artUrl: UI_TEXTURES.modeOnlinePvp,
            onSelect: onOpenOnlinePvp,
          },
        ]
      : []),
    {
      id: 'training',
      className: 'mode-training',
      badge: '试炼与陪练',
      title: '试炼与训练',
      subtitle: '专项战术试炼 · 发球机五球路自由练',
      artUrl: UI_TEXTURES.modeTraining,
      onSelect: onOpenTrainingHub,
    },
    {
      id: 'codex',
      className: 'mode-codex',
      badge: '3D 展台档案',
      title: '图鉴',
      subtitle: '选手球拍 · 四大体育馆 · 战术与勋章',
      artUrl: UI_TEXTURES.modeCodex,
      onSelect: onOpenCodex,
    },
  ];

  return (
    <div className="pop-stage-shell hub-four-card-stage">
      <GlobalTopBar
        currentSection="模式大厅"
        canGoBack={false}
        hasActiveMatch={hasActiveMatch}
        onResumeActiveMatch={onResumeActiveMatch}
        muted={muted}
        onOpenSettings={onOpenSettings}
        onToggleMute={onToggleMute}
        onHoverSound={onHoverSound}
      />

      <main className="hub-portal-container" aria-label="游戏模式选择">
        <div
          className={`hub-portal-grid ${portals.length >= 5 ? 'has-five-portals' : ''}`}
        >
          {portals.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`hub-mode-card ${item.className}`}
              onClick={item.onSelect}
              onMouseEnter={onHoverSound}
            >
              <span className="hmc-v7-pill">{item.badge}</span>
              <div className="hmc-art-layer" aria-hidden="true">
                <img
                  src={item.artUrl}
                  alt=""
                  loading="eager"
                  decoding="async"
                  fetchPriority="high"
                  onError={handleImgLoadRetry}
                  className="hmc-art-img"
                />
              </div>
              <div className="hmc-scrim" aria-hidden="true" />
              <div className="hmc-caption">
                <h2 className="hmc-title">{item.title}</h2>
                <p className="hmc-subtitle">{item.subtitle}</p>
              </div>
            </button>
          ))}
        </div>
      </main>
    </div>
  );
};
