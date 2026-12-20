import React, { useState } from 'react';
import {
  ACHIEVEMENT_DEFS,
  CareerProfile,
  RANK_TIERS,
  computeLevelInfo,
  getTotalTrialStars,
} from '../career/careerSystem';
import { ARENA_THEMES } from '../config/arenaConfig';
import { CHARACTER_IDS, CHARACTER_ROSTER } from '../config/rosterConfig';
import { CharacterId, GameMode, HudSnapshot } from '../types/gameTypes';
import { CutoutImg } from './cutoutImage';
import { GlobalTopBar, NavDestination } from './GlobalTopBar';
import { getMedalEmblemUrl, UI_TEXTURES } from './uiTextureAssets';
import {
  CrownIcon,
  MedalIcon,
  RankCrestSvg,
} from './UiIcons';

interface CareerProfileScreenProps {
  snapshot: HudSnapshot;
  career: CareerProfile;
  hasActiveMatch: boolean;
  onResumeActiveMatch: () => void;
  onNavigate: (dest: NavDestination) => void;
  onBack: () => void;
  onUpdateAvatar: (charId: CharacterId) => void;
  onUpdateTitle: (title: string) => void;
  onOpenSettings: () => void;
  onToggleLab: () => void;
  onToggleMute: () => void;
  onHoverSound?: () => void;
}

const MODE_LABEL: Record<GameMode, string> = {
  match: '1V1 对决',
  tournament: '破界大师杯',
  world_tour: '世界巡回赛',
  online_pvp: '联机对战',
  trials: '战术试炼塔',
  training: '全息训练馆',
};

/**
 * 18 枚勋章专属独立内芯剪影（保留同稀有度的统一 3D 外环，以球路、奖杯、护盾和试炼层数剪影区分内芯，
 * 确保即使在锁定灰度态下每一枚勋章也清晰可辨）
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

export const CareerProfileScreen: React.FC<CareerProfileScreenProps> = ({
  snapshot,
  career,
  hasActiveMatch,
  onResumeActiveMatch,
  onNavigate,
  onBack,
  onUpdateAvatar,
  onUpdateTitle,
  onOpenSettings,
  onToggleLab,
  onToggleMute,
  onHoverSound,
}) => {
  const [subView, setSubView] = useState<'medals' | 'history'>('medals');
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);

  const lv = computeLevelInfo(career.totalXp);
  const avatarChar = CHARACTER_ROSTER[career.avatarCharId];
  const totalStars = getTotalTrialStars(career);
  const winRate =
    career.matchesPlayed > 0
      ? Math.round((career.matchesWon / career.matchesPlayed) * 100)
      : 0;
  const unlockedCount = Object.keys(career.unlockedAchievements).length;

  return (
    <div
      className="pop-stage-shell career-license-stage"
      style={
        {
          '--hero-primary': avatarChar.palette.primaryHex,
        } as React.CSSProperties
      }
    >
      <div className="pop-showcase-backdrop" aria-hidden="true">
        <div className="pop-hero-color-slash gold-theme" />
        <div className="pop-halftone-dots" />
        <div className="pop-hollow-watermark">荣耀执照</div>
      </div>

      <GlobalTopBar
        currentSection="选手执照与勋章墙"
        activeNav="career"
        canGoBack
        backLabel="返回主赛场"
        onBack={onBack}
        hasActiveMatch={hasActiveMatch}
        onResumeActiveMatch={onResumeActiveMatch}
        career={career}
        muted={snapshot.muted}
        onNavigate={onNavigate}
        onOpenSettings={onOpenSettings}
        onToggleLab={onToggleLab}
        onToggleMute={onToggleMute}
        onHoverSound={onHoverSound}
      />

      <main className="career-pop-grid">
        {/* 左栏：一体成型巡回赛选手执照证 + 内嵌八维生涯战绩矩阵（彻底消除下方 8 个孤立黑框格子） */}
        <aside className="pro-license-column">
          <div className="pro-license-card">
            <div className="plc-lanyard-strip">
              <span className="plc-lanyard-slot" aria-hidden="true" />
              <span>官方巡回赛选手执照 · 第一赛季</span>
              <em>Lv.{lv.level}</em>
            </div>

            <div className="plc-identity-row">
              <button
                type="button"
                className="plc-avatar-frame"
                onClick={() => setAvatarPickerOpen((v) => !v)}
                onMouseEnter={onHoverSound}
                title="点击更换执照代表手办头像"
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
                {CHARACTER_IDS.map((cid) => {
                  const c = CHARACTER_ROSTER[cid];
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

            {/* 内嵌式一体化生涯数据仪表盘 */}
            <div className="license-kpi-matrix">
              <div className="lkpi-tile gold">
                <span>
                  <img
                    src={UI_TEXTURES.emblemMastersTrophy}
                    alt=""
                    className="lkpi-3d-pin"
                    aria-hidden="true"
                  />
                  大师杯桂冠
                </span>
                <strong>{career.cupChampionships} 冠</strong>
              </div>
              <div className="lkpi-tile sky">
                <span>
                  <img
                    src={UI_TEXTURES.emblemTrialsStar}
                    alt=""
                    className="lkpi-3d-pin"
                    aria-hidden="true"
                  />
                  试炼塔星数
                </span>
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

        {/* 右栏：18 枚一体压铸珐琅勋章陈列舱 & 最近对局手账 */}
        <section className="enamel-display-board">
          <div className="edb-topbar">
            <div className="pop-folder-tabs">
              <button
                type="button"
                className={`pop-folder-tab ${
                  subView === 'medals' ? 'active' : ''
                }`}
                onClick={() => setSubView('medals')}
                onMouseEnter={onHoverSound}
              >
                <MedalIcon size={15} />
                <span>
                  珐琅勋章陈列板 ({unlockedCount} / {ACHIEVEMENT_DEFS.length})
                </span>
              </button>
              <button
                type="button"
                className={`pop-folder-tab ${
                  subView === 'history' ? 'active' : ''
                }`}
                onClick={() => setSubView('history')}
                onMouseEnter={onHoverSound}
              >
                <CrownIcon size={15} />
                <span>最近对局战果手账 ({career.recentMatches.length})</span>
              </button>
            </div>
          </div>

          {subView === 'medals' ? (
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
                        <span>奖励称号：「{ach.rewardTitle}」</span>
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
                    完成任意一场 1V1 对决、大师杯或试炼塔挑战后，比分与评级勋章将自动收录进战果手账！
                  </p>
                </div>
              ) : (
                career.recentMatches.map((item) => {
                  const p = CHARACTER_ROSTER[item.playerCharId];
                  const a = CHARACTER_ROSTER[item.aiCharId];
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
                        <strong>{MODE_LABEL[item.mode]}</strong>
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
    </div>
  );
};
