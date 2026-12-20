import React, { useEffect, useState } from 'react';
import {
  ACHIEVEMENT_DEFS,
  CareerProfile,
  RANK_TIERS,
  computeLevelInfo,
  getTotalTrialStars,
} from '../career/careerSystem';
import { ARENA_THEMES, ARENA_THEME_IDS } from '../config/arenaConfig';
import {
  CHARACTER_IDS,
  DEFAULT_PLAYER_CHAR_ID,
  PLAYABLE_CHARACTER_IDS,
  getCharacterProfile,
  getSignaturePaddleProfile,
} from '../config/rosterConfig';
import { CharacterId, GameMode, HudSnapshot } from '../types/gameTypes';
import { CutoutImg } from './cutoutImage';
import { CharacterTurntable3D } from './CharacterTurntable3D';
import { GlobalTopBar } from './GlobalTopBar';
import {
  getArenaBannerUrl,
  getMedalEmblemUrl,
  UI_TEXTURES,
} from './uiTextureAssets';
import {
  BookIcon,
  CrownIcon,
  MedalIcon,
  PaddleIcon,
  PickleballSvg,
  RankCrestSvg,
  ShieldIcon,
  StadiumIcon,
} from './UiIcons';

export type CodexTabId = 'heroes' | 'arenas' | 'academy' | 'license';

export interface CodexAcademyScreenProps {
  snapshot: HudSnapshot;
  career: CareerProfile;
  initialTab?: CodexTabId;
  hasActiveMatch: boolean;
  onResumeActiveMatch: () => void;
  onBack: () => void;
  onLaunchPracticeWithHero: (charId: CharacterId) => void;
  onUpdateAvatar: (charId: CharacterId) => void;
  onUpdateTitle: (title: string) => void;
  onOpenSettings: () => void;
  onToggleMute: () => void;
  onHoverSound?: () => void;
}

const MODE_LABEL: Record<GameMode, string> = {
  match: '巡回赛',
  tournament: '破界大师杯',
  world_tour: '世界巡回赛',
  online_pvp: '联机对战',
  trials: '专项试炼',
  training: '发球机训练',
};

function statPct(mult: number): number {
  return Math.min(100, Math.max(34, Math.round(48 + (mult - 0.92) * 245)));
}

/**
 * 18 枚勋章专属独立内芯剪影（每枚勋章即便在未解锁态下也可清晰分辨独特造型）
 */
const MedalCoreGlyph: React.FC<{ achievementId: string }> = ({
  achievementId,
}) => {
  switch (achievementId) {
    case 'first_match':
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
          <circle cx="9.5" cy="10" r="1.3" fill="currentColor" />
          <circle cx="14.5" cy="10" r="1.3" fill="currentColor" />
          <circle cx="12" cy="14.5" r="1.3" fill="currentColor" />
        </svg>
      );
    case 'first_win':
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <path d="M5 13l4.2 4.2L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'shutout_win':
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <path d="M12 4l7 3v5c0 4.4-3 7.6-7 8.8C8 19.6 5 16.4 5 12V7l7-3z" fill="none" stroke="currentColor" strokeWidth="2.2" />
          <circle cx="12" cy="12" r="2.6" fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
      );
    case 'hard_victor':
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <circle cx="12" cy="12" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M12 3v4M12 17v4M3 12h4M17 12h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'speed_85':
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <path d="M13 3L6 13h5l-1 8 8-11h-5l0-7z" fill="currentColor" />
        </svg>
      );
    case 'rally_12':
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <path d="M7.5 9.5a3.2 3.2 0 1 0 0 5c2.2 0 3.8-5 9-5a3.2 3.2 0 1 1 0 5c-5.2 0-6.8-5-9-5z" fill="none" stroke="currentColor" strokeWidth="2.2" />
        </svg>
      );
    case 'overdrive_slayer':
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <path d="M12 4c3 3.5 5 6.2 5 9.2a5 5 0 1 1-10 0c0-2 1-3.8 2.4-5.4.2 1.8 1.2 2.7 2.6 2.7 0-2.4 0-4.5 0-6.5z" fill="currentColor" />
        </svg>
      );
    case 'curve_artist':
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <path d="M6 18C15 16 17 10 9 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M12.5 5L8.5 5.8 10.2 9.5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'smash_king':
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <path d="M6 5l10 10M16 9v6h-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M5 19h14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'precision_sniper':
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <polygon points="12,4 20,12 12,20 4,12" fill="none" stroke="currentColor" strokeWidth="2.1" />
          <circle cx="12" cy="12" r="2.2" fill="currentColor" />
        </svg>
      );
    case 'grade_sss':
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <polygon points="12,3.5 14.6,9 20.5,9.7 16.1,13.9 17.3,19.8 12,16.9 6.7,19.8 7.9,13.9 3.5,9.7 9.4,9" fill="currentColor" />
        </svg>
      );
    case 'cup_finalist':
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <path d="M6 19V8l6-4 6 4v11M10 19v-5h4v5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinejoin="round" />
        </svg>
      );
    case 'cup_champion':
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <path d="M7 5h10v4a5 5 0 0 1-10 0V5zm5 9v4m-3.5 0h7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'dual_crown':
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <path d="M4 16l2-7 4 3 2-4 2 4 4-3 2 7H4z" fill="currentColor" />
        </svg>
      );
    case 'trial_first':
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <path d="M7 18h10M8.5 14h7M10 10h4M12 6v2" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
        </svg>
      );
    case 'trial_all_clear':
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <path d="M6 19h12M7 15.5h10M8.2 12h7.6M9.5 8.5h5M11 5h2" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
    case 'trial_12_stars':
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <circle cx="12" cy="6.5" r="2.1" fill="currentColor" />
          <circle cx="7" cy="15.5" r="2.1" fill="currentColor" />
          <circle cx="17" cy="15.5" r="2.1" fill="currentColor" />
          <polygon points="12,6.5 7,15.5 17,15.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" className="emt-core-glyph" aria-hidden="true">
          <path d="M6 5v14M6 6h11l-2.5 3.5L17 13H6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
  }
};

/**
 * 第 3 层 · 统一「图鉴」页
 * 整合：选手与球拍（6 全明星 + 大师杯专属机器 BOSS）、三大体育馆、战术手册、选手执照与 18 枚勋章。
 */
export const CodexAcademyScreen: React.FC<CodexAcademyScreenProps> = ({
  snapshot,
  career,
  initialTab = 'heroes',
  hasActiveMatch,
  onResumeActiveMatch,
  onBack,
  onLaunchPracticeWithHero,
  onUpdateAvatar,
  onUpdateTitle,
  onOpenSettings,
  onToggleMute,
  onHoverSound,
}) => {
  const [tab, setTab] = useState<CodexTabId>(initialTab);
  const [selectedHeroId, setSelectedHeroId] = useState<CharacterId>(
    snapshot.playerCharId ?? DEFAULT_PLAYER_CHAR_ID,
  );
  const [licenseSubView, setLicenseSubView] = useState<'medals' | 'history'>(
    'medals',
  );
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const hero = getCharacterProfile(selectedHeroId);
  const paddle = getSignaturePaddleProfile(hero.id);
  const usage = career.characterUsage[hero.id] ?? {
    matches: 0,
    wins: 0,
    cupCrowns: 0,
  };

  const lv = computeLevelInfo(career.totalXp);
  const avatarChar = getCharacterProfile(career.avatarCharId);
  const totalStars = getTotalTrialStars(career);
  const winRate =
    career.matchesPlayed > 0
      ? Math.round((career.matchesWon / career.matchesPlayed) * 100)
      : 0;
  const unlockedCount = Object.keys(career.unlockedAchievements).length;

  return (
    <div
      className="pop-stage-shell codex-unified-stage"
      style={
        {
          '--hero-primary': hero.palette.primaryHex,
          '--hero-accent': hero.palette.accentHex,
          '--panel-bg-tex': `url(${UI_TEXTURES.texPanelCodex})`,
        } as React.CSSProperties
      }
    >
      <GlobalTopBar
        currentSection="图鉴"
        canGoBack
        backLabel="返回"
        onBack={onBack}
        hasActiveMatch={hasActiveMatch}
        onResumeActiveMatch={onResumeActiveMatch}
        muted={snapshot.muted}
        onOpenSettings={onOpenSettings}
        onToggleMute={onToggleMute}
        onHoverSound={onHoverSound}
      />

      {/* 顶部 4 个大圆角柔和分页标签 */}
      <div className="codex-tabs-wrapper">
        <div
          className="segmented-pill-switch codex-tabs-bar"
          role="tablist"
          aria-label="图鉴分栏"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'heroes'}
            className={`sps-tab ${tab === 'heroes' ? 'active' : ''}`}
            onClick={() => setTab('heroes')}
            onMouseEnter={onHoverSound}
          >
            <PaddleIcon size={15} />
            <span>选手与球拍</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'arenas'}
            className={`sps-tab ${tab === 'arenas' ? 'active' : ''}`}
            onClick={() => setTab('arenas')}
            onMouseEnter={onHoverSound}
          >
            <StadiumIcon size={15} />
            <span>四大体育馆</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'academy'}
            className={`sps-tab ${tab === 'academy' ? 'active' : ''}`}
            onClick={() => setTab('academy')}
            onMouseEnter={onHoverSound}
          >
            <BookIcon size={15} />
            <span>战术手册</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'license'}
            className={`sps-tab ${tab === 'license' ? 'active' : ''}`}
            onClick={() => setTab('license')}
            onMouseEnter={onHoverSound}
          >
            <MedalIcon size={15} />
            <span>选手执照与勋章</span>
          </button>
        </div>
      </div>

      {/* 页签 1：选手与球拍（全部全明星 + 大师杯专属机器 BOSS） */}
      {tab === 'heroes' && (
        <main className="album-heroes-grid">
          <aside className="album-roster-rail" aria-label="全部选手与机器 BOSS 目录">
            {CHARACTER_IDS.map((cid, idx) => {
              const c = getCharacterProfile(cid);
              const p = getSignaturePaddleProfile(cid);
              const u = career.characterUsage[cid];
              const active = cid === hero.id;
              return (
                <button
                  key={cid}
                  type="button"
                  className={`album-hero-pill ${active ? 'active' : ''} ${
                    c.mastersBossOnly ? 'is-boss-entry' : ''
                  }`}
                  onClick={() => setSelectedHeroId(cid)}
                  onMouseEnter={onHoverSound}
                >
                  <span className="ahp-idx">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <div className="ahp-face">
                    <CutoutImg src={c.portraitUrl} alt={c.name} />
                  </div>
                  <div className="ahp-meta">
                    <div className="ahp-name-line">
                      <strong>{c.name}</strong>
                      {c.mastersBossOnly && (
                        <span className="boss-only-badge">大师杯专属 BOSS</span>
                      )}
                    </div>
                    <small>
                      {c.archetypeLabel} · {p.name}
                    </small>
                  </div>
                  {(u?.cupCrowns ?? 0) > 0 && (
                    <span className="ahp-crown" title="已夺大师杯冠军">
                      <CrownIcon size={13} />
                    </span>
                  )}
                </button>
              );
            })}
          </aside>

          <section className="collector-trading-card album-detail-card">
            <div className="ctc-jersey-banner">
              <div className="ctc-tags-row">
                <span className="ctc-kicker-tag">{hero.archetypeLabel}</span>
                <span className="ctc-kicker-tag gold">
                  专属本命拍 · {paddle.name}
                </span>
                {hero.mastersBossOnly && (
                  <span className="boss-only-badge large">大师杯专属 BOSS</span>
                )}
              </div>
              <div className="ctc-title-line">
                <h2>{hero.name}</h2>
                <span className="ctc-epithet">{hero.title}</span>
              </div>
            </div>

            <div className="album-detail-split">
              <div className="ads-open-studio">
                <CharacterTurntable3D
                  charId={hero.id}
                  compact
                  prewarmIds={CHARACTER_IDS}
                />
              </div>

              <div className="ads-spec-col">
                <p className="ctc-bio">{hero.bio}</p>

                {!hero.mastersBossOnly && (
                  <div className="ads-telemetry-strip">
                    <div className="ats-item">
                      <span>累计出战</span>
                      <strong>{usage.matches} 场</strong>
                    </div>
                    <div className="ats-item">
                      <span>胜利场次</span>
                      <strong>{usage.wins} 胜</strong>
                    </div>
                    <div className="ats-item">
                      <span>大师杯桂冠</span>
                      <strong>{usage.cupCrowns} 冠</strong>
                    </div>
                    <div className="ats-item">
                      <span>实战胜率</span>
                      <strong>
                        {usage.matches > 0
                          ? `${Math.round((usage.wins / usage.matches) * 100)}%`
                          : '--'}
                      </strong>
                    </div>
                  </div>
                )}

                <div className="ctc-stats-panel single-bars">
                  <div className="candy-stats-list two-by-two">
                    {(
                      [
                        ['移速爆发', statPct(hero.speedMult)],
                        ['击球力量', statPct(hero.powerMult)],
                        ['弧线旋转', statPct(hero.spinMult)],
                        ['防守覆盖', statPct(hero.reachMult)],
                      ] as [string, number][]
                    ).map(([k, v]) => (
                      <div key={k} className="candy-stat-row">
                        <div className="csr-head">
                          <span>{k}</span>
                          <strong>{v}</strong>
                        </div>
                        <div className="sport-meter-track">
                          <i
                            className="sport-meter-fill"
                            style={{ width: `${v}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="ctc-weapon-ticket">
                  <div className="cwt-header">
                    <strong>
                      本命拍：{paddle.name} · 【{paddle.skillName}】
                    </strong>
                    <span className="cwt-skill-badge">{paddle.skillTag}</span>
                  </div>
                  <p className="cwt-desc">{paddle.description}</p>
                  <div className="cwt-counter-tip">
                    <span>
                      <ShieldIcon size={12} /> 破招指南
                    </span>
                    <p>{paddle.counterTip}</p>
                  </div>
                </div>

                <div className="ads-cta-bar">
                  {hero.mastersBossOnly ? (
                    <div className="codex-boss-lock-note">
                      <span>
                        该机体为「破界大师杯」专属守关机器 BOSS，不可由玩家选用，欢迎前往大师杯迎战！
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="toy-btn primary-giant"
                      onClick={() => onLaunchPracticeWithHero(hero.id)}
                      onMouseEnter={onHoverSound}
                    >
                      <PickleballSvg size={22} />
                      <strong>带【{hero.name}】进训练馆试拍 →</strong>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>
        </main>
      )}

      {/* 页签 2：四大体育馆 */}
      {tab === 'arenas' && (
        <main className="album-world-scroll">
          <div className="world-arenas-trio world-arenas-quad">
            {ARENA_THEME_IDS.map((aid) => {
              const ar = ARENA_THEMES[aid];
              return (
                <article
                  key={aid}
                  className={`toy-world-arena-card theme-${aid}`}
                >
                  <div className="twac-photo-banner">
                    <img
                      src={getArenaBannerUrl(aid)}
                      alt={ar.name}
                      className="twac-panorama-img"
                    />
                    <span className="twac-floating-tag">
                      {ar.dynamicMechanicTitle}
                    </span>
                  </div>
                  <div className="twac-copy">
                    <strong>{ar.name}</strong>
                    <em>{ar.subtitle}</em>
                    <p>{ar.dynamicMechanicDesc}</p>
                  </div>
                </article>
              );
            })}
          </div>
        </main>
      )}

      {/* 页签 3：战术手册 */}
      {tab === 'academy' && (
        <main className="playbook-academy-scroll">
          <div className="playbook-four-grid">
            <article className="playbook-card">
              <div className="pbc-head">
                <span className="pbc-lesson-tag cobalt">01 · 场地铁律</span>
                <h3>国际标准匹克球三大黄金规则</h3>
              </div>

              <div className="pbc-illustrated-row">
                <svg
                  viewBox="0 0 220 130"
                  className="playbook-svg"
                  aria-label="匹克球场地分区图解"
                >
                  <rect
                    x="8"
                    y="8"
                    width="204"
                    height="114"
                    rx="14"
                    fill="#EEF3FA"
                    stroke="#0F1B35"
                    strokeWidth="2.4"
                  />
                  <rect
                    x="22"
                    y="20"
                    width="176"
                    height="90"
                    rx="6"
                    fill="#0066FF"
                    stroke="#FFFFFF"
                    strokeWidth="2.2"
                  />
                  <rect
                    x="82"
                    y="20"
                    width="56"
                    height="90"
                    fill="#FF2E54"
                  />
                  <line
                    x1="110"
                    y1="14"
                    x2="110"
                    y2="116"
                    stroke="#0F1B35"
                    strokeWidth="4.2"
                  />
                  <line
                    x1="110"
                    y1="14"
                    x2="110"
                    y2="116"
                    stroke="#C4FF0E"
                    strokeWidth="2.4"
                  />
                  <line
                    x1="22"
                    y1="65"
                    x2="82"
                    y2="65"
                    stroke="#FFFFFF"
                    strokeWidth="1.6"
                  />
                  <line
                    x1="138"
                    y1="65"
                    x2="198"
                    y2="65"
                    stroke="#FFFFFF"
                    strokeWidth="1.6"
                  />
                  <path
                    d="M 42 92 Q 110 56 168 38"
                    fill="none"
                    stroke="#C4FF0E"
                    strokeWidth="2.6"
                    strokeDasharray="5 3"
                  />
                  <circle
                    cx="168"
                    cy="38"
                    r="4.5"
                    fill="#C4FF0E"
                    stroke="#0F1B35"
                    strokeWidth="1.6"
                  />
                  <rect
                    x="64"
                    y="56"
                    width="92"
                    height="18"
                    rx="9"
                    fill="#FFFFFF"
                    stroke="#0F1B35"
                    strokeWidth="1.6"
                  />
                  <text
                    x="110"
                    y="68"
                    textAnchor="middle"
                    fill="#0F1B35"
                    fontSize="8"
                    fontWeight="900"
                  >
                    禁截击厨房区
                  </text>
                </svg>

                <ul className="pbc-list">
                  <li>
                    <strong>对角发球铁律：</strong>
                    发球须打向对角发球格，且严禁压在或落入网前橙色厨房区。
                  </li>
                  <li>
                    <strong>两跳落地规则：</strong>
                    接发球与第三拍均须等球落地弹起一次后再挥拍；第 4 拍起解锁凌空截击！
                  </li>
                  <li>
                    <strong>非截击厨房区 (2.13m)：</strong>
                    踩在橙色区严禁凌空截击空中来球；若球已在橙区落地弹起，可随时踏入放短回击。
                  </li>
                </ul>
              </div>
            </article>

            <article className="playbook-card">
              <div className="pbc-head">
                <span className="pbc-lesson-tag volt">02 · 步法甜点</span>
                <h3>地面瞄准箭头：站稳拓宽甜点绿区</h3>
              </div>

              <div className="pbc-illustrated-row">
                <svg
                  viewBox="0 0 220 120"
                  className="playbook-svg"
                  aria-label="地面瞄准箭头甜点绿区对比图"
                >
                  <rect
                    x="8"
                    y="8"
                    width="204"
                    height="104"
                    rx="14"
                    fill="#FFFFFF"
                    stroke="#0F1B35"
                    strokeWidth="2.4"
                  />
                  <text
                    x="18"
                    y="29"
                    fill="#0F1B35"
                    fontSize="8.5"
                    fontWeight="900"
                  >
                    站稳蓄力（稳态 100% · 绿区宽阔易中）
                  </text>
                  <rect
                    x="18"
                    y="36"
                    width="172"
                    height="12"
                    rx="6"
                    fill="#DCE5F2"
                    stroke="#0F1B35"
                    strokeWidth="1.5"
                  />
                  <rect x="84" y="37" width="64" height="10" rx="5" fill="#00C968" />
                  <rect x="168" y="37" width="21" height="10" rx="5" fill="#FF2E54" />
                  <circle cx="116" cy="42" r="6" fill="#C4FF0E" stroke="#0F1B35" strokeWidth="1.8" />

                  <text
                    x="18"
                    y="74"
                    fill="#475E80"
                    fontSize="8.5"
                    fontWeight="900"
                  >
                    急跑失位（稳态 40% · 绿区明显收窄）
                  </text>
                  <rect
                    x="18"
                    y="81"
                    width="172"
                    height="12"
                    rx="6"
                    fill="#DCE5F2"
                    stroke="#0F1B35"
                    strokeWidth="1.5"
                  />
                  <rect x="108" y="82" width="22" height="10" rx="5" fill="#00C968" />
                  <rect x="168" y="82" width="21" height="10" rx="5" fill="#FF2E54" />
                </svg>

                <ul className="pbc-list">
                  <li>
                    <strong>脚下地面瞄准箭头：</strong>
                    蓄力进度与动态甜点全部内嵌在角色脚下前方的地面瞄准箭头上，角色头顶零遮挡。
                  </li>
                  <li>
                    <strong>站稳奖励：</strong>
                    站定脚步再蓄力，绿区明显拓宽，松手即享更宽完美甜点窗口！
                  </li>
                  <li>
                    <strong>[Q 键] 无损收拍：</strong>
                    超过 92% 滑入红区会散射加大；蓄力途中按 <strong>[Q]</strong> 可随时取消。
                  </li>
                </ul>
              </div>
            </article>

            <article className="playbook-card">
              <div className="pbc-head">
                <span className="pbc-lesson-tag gold">03 · 六大球路</span>
                <h3>多维旋转球种与鱼跃飞扑出招表</h3>
              </div>

              <div className="playbook-key-grid">
                <div className="pkg-tile">
                  <span className="toy-keycap">鼠标左键</span>
                  <div>
                    <strong>上旋平抽</strong>
                    <small>高速过网急坠，压制底线深区</small>
                  </div>
                </div>
                <div className="pkg-tile">
                  <span className="toy-keycap">Space + 左键</span>
                  <div>
                    <strong>凌空重扣</strong>
                    <small>抓高球或金色破绽信标跃起暴扣</small>
                  </div>
                </div>
                <div className="pkg-tile">
                  <span className="toy-keycap">右键 &lt; 75%</span>
                  <div>
                    <strong>下旋放短</strong>
                    <small>轻搓坠入对方橙色厨房区</small>
                  </div>
                </div>
                <div className="pkg-tile">
                  <span className="toy-keycap">右键 ≥ 75%</span>
                  <div>
                    <strong>越顶高吊</strong>
                    <small>挑过压网对手头顶化解逼抢</small>
                  </div>
                </div>
                <div className="pkg-tile">
                  <span className="toy-keycap">C键 / 侧键</span>
                  <div>
                    <strong>香蕉侧旋</strong>
                    <small>强烈横向马格努斯拐弯弧线</small>
                  </div>
                </div>
                <div className="pkg-tile">
                  <span className="toy-keycap">Shift + Space</span>
                  <div>
                    <strong>鱼跃飞扑</strong>
                    <small>或双击 Shift，极限扑救远角球</small>
                  </div>
                </div>
              </div>
            </article>

            <article className="playbook-card">
              <div className="pbc-head">
                <span className="pbc-lesson-tag coral">04 · 超频博弈</span>
                <h3>心流凝时弹反 vs 本命破界绝技</h3>
              </div>

              <ul className="pbc-list">
                <li>
                  <strong>拍面定力护盾（3 格）：</strong>
                  大师杯中硬接机器 BOSS 的破界绝技会损耗护盾，归零即破防失分！
                </li>
                <li>
                  <strong>按住 [E 键] 心流凝时弹反：</strong>
                  全场球速缓降至 0.38x，抓准地面箭头绿区即可零伤弹反重炮并反制！
                </li>
                <li>
                  <strong>满能按 [F 键] 觉醒释放：</strong>
                  多拍对拉与弹反积满 100% 聚能后按 F 上膛，下一拍即可施放本命球拍破界绝技！
                </li>
              </ul>
            </article>
          </div>
        </main>
      )}

      {/* 页签 4：选手执照与 18 枚勋章（完整融合原 CareerProfileScreen） */}
      {tab === 'license' && (
        <main className="career-pop-grid">
          <aside className="pro-license-column">
            <div className="pro-license-card">
              <div className="plc-lanyard-strip">
                <span>官方巡回赛选手执照</span>
                <em>Lv.{lv.level}</em>
              </div>

              <div className="plc-identity-row">
                <button
                  type="button"
                  className="plc-avatar-frame"
                  onClick={() => setAvatarPickerOpen((v) => !v)}
                  onMouseEnter={onHoverSound}
                  title="点击更换执照头像"
                >
                  <CutoutImg src={avatarChar.portraitUrl} alt={avatarChar.name} />
                  <span className="plc-swap-tag">换头像</span>
                </button>

                <div className="plc-meta">
                  <div className="plc-rank-line">
                    <RankCrestSvg tier={lv.rank.id} size={36} />
                    <div>
                      <strong>{lv.rank.name}</strong>
                      <small>累计 {career.totalXp} 经验</small>
                    </div>
                  </div>

                  <label className="plc-title-picker">
                    <span>称号</span>
                    <select
                      value={career.equippedTitle}
                      onChange={(e) => onUpdateTitle(e.target.value)}
                    >
                      {career.unlockedTitles.map((t) => (
                        <option key={t} value={t}>
                          「{t}」
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              {avatarPickerOpen && (
                <div className="plc-avatar-tray">
                  {PLAYABLE_CHARACTER_IDS.map((cid) => {
                    const c = getCharacterProfile(cid);
                    return (
                      <button
                        key={cid}
                        type="button"
                        className={`tray-avatar-token ${
                          cid === career.avatarCharId ? 'active' : ''
                        }`}
                        onClick={() => {
                          onUpdateAvatar(cid);
                          setAvatarPickerOpen(false);
                        }}
                        title={c.name}
                      >
                        <CutoutImg src={c.portraitUrl} alt={c.name} />
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="plc-xp-section">
                <div className="plc-xp-label">
                  <span>段位晋升进度</span>
                  <strong>
                    {lv.currentLevelXp} / {lv.nextLevelXp} 经验 ({lv.progressPct}%)
                  </strong>
                </div>
                <div className="candy-xp-bar-large">
                  <i style={{ width: `${lv.progressPct}%` }} />
                </div>
              </div>

              <div className="plc-tiers-row">
                {RANK_TIERS.map((rt) => {
                  const reached = career.totalXp >= rt.minXp;
                  const isCurrent = lv.rank.id === rt.id;
                  return (
                    <div
                      key={rt.id}
                      className={`plc-tier-pin ${reached ? 'reached' : ''} ${
                        isCurrent ? 'current' : ''
                      }`}
                      title={`${rt.name}（需 ${rt.minXp} 经验）`}
                    >
                      <RankCrestSvg tier={rt.id} size={22} />
                      <span>{rt.name}</span>
                    </div>
                  );
                })}
              </div>

              <div className="license-kpi-matrix">
                <div className="lkpi-tile gold">
                  <span>大赛夺冠数</span>
                  <strong>
                    大师 {career.cupChampionships} · 巡回{' '}
                    {career.worldTourChampionships ?? 0}
                  </strong>
                </div>
                <div className="lkpi-tile sky">
                  <span>试炼摘星数</span>
                  <strong>{totalStars} / 15 ★</strong>
                </div>
                <div className="lkpi-tile">
                  <span>总完赛场次</span>
                  <strong>{career.matchesPlayed} 场</strong>
                </div>
                <div className="lkpi-tile">
                  <span>生涯胜场 / 胜率</span>
                  <strong>
                    {career.matchesWon} 胜 <small>({winRate}%)</small>
                  </strong>
                </div>
                <div className="lkpi-tile">
                  <span>历史最高球速</span>
                  <strong>{career.bestSpeedKmh} km/h</strong>
                </div>
                <div className="lkpi-tile">
                  <span>最长多拍对拉</span>
                  <strong>{career.longestRally} 拍</strong>
                </div>
                <div className="lkpi-tile">
                  <span>累计直接制胜</span>
                  <strong>{career.totalWinners} 分</strong>
                </div>
                <div className="lkpi-tile">
                  <span>破界绝技制胜</span>
                  <strong>{career.totalOverdriveWinners} 分</strong>
                </div>
              </div>
            </div>
          </aside>

          <section className="enamel-display-board">
            <div className="edb-topbar">
              <div className="pop-folder-tabs">
                <button
                  type="button"
                  className={`pop-folder-tab ${
                    licenseSubView === 'medals' ? 'active' : ''
                  }`}
                  onClick={() => setLicenseSubView('medals')}
                  onMouseEnter={onHoverSound}
                >
                  <MedalIcon size={15} />
                  <span>
                    荣誉勋章墙 ({unlockedCount} / {ACHIEVEMENT_DEFS.length})
                  </span>
                </button>
                <button
                  type="button"
                  className={`pop-folder-tab ${
                    licenseSubView === 'history' ? 'active' : ''
                  }`}
                  onClick={() => setLicenseSubView('history')}
                  onMouseEnter={onHoverSound}
                >
                  <CrownIcon size={15} />
                  <span>近期战果手账 ({career.recentMatches.length})</span>
                </button>
              </div>
            </div>

            {licenseSubView === 'medals' ? (
              <div className="enamel-pins-board-grid">
                {ACHIEVEMENT_DEFS.map((ach) => {
                  const isUnlocked = Boolean(career.unlockedAchievements[ach.id]);
                  return (
                    <article
                      key={ach.id}
                      className={`enamel-medal-tile rarity-${ach.rarity} ${
                        isUnlocked ? 'unlocked' : 'locked'
                      }`}
                    >
                      <div className="emt-emblem has-3d-medal">
                        <img
                          src={getMedalEmblemUrl(ach.rarity)}
                          alt={ach.title}
                          className="emt-3d-medal-img"
                        />
                        <span
                          className={`emt-core-overlay motif-${ach.id}`}
                          aria-hidden="true"
                        >
                          <MedalCoreGlyph achievementId={ach.id} />
                        </span>
                      </div>
                      <div className="emt-copy">
                        <div className="emt-head">
                          <strong>{ach.title}</strong>
                          <span className="emt-xp">+{ach.xpBonus} 经验</span>
                        </div>
                        <p>{ach.description}</p>
                        <div className="emt-foot">
                          <span>称号：「{ach.rewardTitle}」</span>
                          <em className={isUnlocked ? 'state-lit' : 'state-dim'}>
                            {isUnlocked ? '★ 已点亮' : '○ 未解锁'}
                          </em>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="pop-history-scroll">
                {career.recentMatches.length === 0 ? (
                  <div className="pop-empty-journal">
                    <strong>暂无完赛战果记录</strong>
                    <p>
                      完成任意一场破界大师杯、世界巡回赛或专项试炼后，比分与评级勋章将自动收录进战果手账！
                    </p>
                  </div>
                ) : (
                  career.recentMatches.map((item) => {
                    const p = getCharacterProfile(item.playerCharId);
                    const a = getCharacterProfile(item.aiCharId);
                    const ar = ARENA_THEMES[item.arena];
                    return (
                      <div
                        key={item.id}
                        className={`journal-match-row ${
                          item.won ? 'win' : 'lose'
                        }`}
                      >
                        <span
                          className={`pop-sticker ${
                            item.won ? 'volt' : 'coral'
                          }`}
                        >
                          {item.won ? '胜利' : '惜败'}
                        </span>
                        <div className="jmr-duel">
                          <CutoutImg src={p.portraitUrl} alt={p.name} />
                          <strong>{p.name}</strong>
                          <span className="jmr-score">
                            {item.playerScore} : {item.aiScore}
                          </span>
                          <strong>{a.name}</strong>
                          <CutoutImg src={a.portraitUrl} alt={a.name} />
                        </div>
                        <div className="jmr-meta">
                          <strong>{MODE_LABEL[item.mode] ?? '巡回赛'}</strong>
                          <small>{ar.name}</small>
                        </div>
                        <span
                          className={`jmr-grade grade-${item.grade.toLowerCase()}`}
                        >
                          {item.grade}
                        </span>
                        <strong className="jmr-xp">+{item.xpEarned} 经验</strong>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </section>
        </main>
      )}
    </div>
  );
};
