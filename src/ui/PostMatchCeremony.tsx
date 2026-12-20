import React, { useState } from 'react';
import { MatchSettlementOutcome } from '../career/careerSystem';
import {
  COURT_HALF_LENGTH,
  COURT_HALF_WIDTH,
  COURT_LENGTH,
  COURT_WIDTH,
  NVZ_DEPTH,
} from '../config/courtConfig';
import { getDifficultyProfile } from '../config/difficultyConfig';
import {
  getCharacterProfile,
  getSignaturePaddleProfile,
} from '../config/rosterConfig';
import { HudSnapshot, ShotType } from '../types/gameTypes';
import { CutoutImg } from './cutoutImage';
import {
  getArenaBannerUrl,
  getMedalEmblemUrl,
  UI_TEXTURES,
} from './uiTextureAssets';
import {
  BoltIcon,
  CrownIcon,
  MedalIcon,
  PickleballSvg,
  RankCrestSvg,
  StarIcon,
  TrophyIcon,
} from './UiIcons';

export const MatchReportView: React.FC<{ snapshot: HudSnapshot }> = ({
  snapshot,
}) => {
  const { stats, bestRally, shotsAttempted, shotsInCourt } = snapshot;
  const inCourtPct =
    shotsAttempted > 0 ? Math.round((shotsInCourt / shotsAttempted) * 100) : 0;
  const totalWinners = Object.values(stats.winnersByShot).reduce(
    (acc, n) => acc + n,
    0,
  );
  const perfScore =
    inCourtPct * 0.45 +
    Math.min(30, totalWinners * 3.5) +
    Math.min(20, bestRally * 2.2) +
    (snapshot.match.matchWinner === 'player' ? 18 : 0);
  const gradeLetter =
    perfScore >= 86 ? 'S+' : perfScore >= 72 ? 'S' : perfScore >= 56 ? 'A' : 'B';
  const gradeSummary =
    gradeLetter === 'S+'
      ? '统治级表现 · 全场焦点巨星'
      : gradeLetter === 'S'
        ? '高燃精彩对局 · 技压全场'
        : gradeLetter === 'A'
          ? '节奏稳健 · 战术执行亮眼'
          : '渐入佳境 · 再来一局冲击高分';

  return (
    <div className="pop-report-grid">
      <div className="pop-heatmap-card">
        <div className="phc-title">击球落点俯视热区图</div>
        <svg
          className="pop-court-svg"
          viewBox="-4.1 -7.9 8.2 15.8"
          aria-label="球场落点俯视图"
        >
          <rect
            x={-3.95}
            y={-7.75}
            width={7.9}
            height={15.5}
            rx={0.65}
            fill="#EEF3FA"
            stroke="#0F1B35"
            strokeWidth={0.12}
          />
          <rect
            x={-COURT_HALF_WIDTH}
            y={-COURT_HALF_LENGTH}
            width={COURT_WIDTH}
            height={COURT_LENGTH}
            fill="#0066FF"
          />
          <rect
            x={-COURT_HALF_WIDTH}
            y={-NVZ_DEPTH}
            width={COURT_WIDTH}
            height={NVZ_DEPTH * 2}
            fill="#FF2E54"
          />
          <rect
            x={-COURT_HALF_WIDTH}
            y={-COURT_HALF_LENGTH}
            width={COURT_WIDTH}
            height={COURT_LENGTH}
            fill="none"
            stroke="#FFFFFF"
            strokeWidth={0.11}
          />
          <line
            x1={-COURT_HALF_WIDTH}
            y1={-NVZ_DEPTH}
            x2={COURT_HALF_WIDTH}
            y2={-NVZ_DEPTH}
            stroke="#FFFFFF"
            strokeWidth={0.09}
          />
          <line
            x1={-COURT_HALF_WIDTH}
            y1={NVZ_DEPTH}
            x2={COURT_HALF_WIDTH}
            y2={NVZ_DEPTH}
            stroke="#FFFFFF"
            strokeWidth={0.09}
          />
          <line
            x1={0}
            y1={-COURT_HALF_LENGTH}
            x2={0}
            y2={-NVZ_DEPTH}
            stroke="#FFFFFF"
            strokeWidth={0.09}
          />
          <line
            x1={0}
            y1={NVZ_DEPTH}
            x2={0}
            y2={COURT_HALF_LENGTH}
            stroke="#FFFFFF"
            strokeWidth={0.09}
          />
          <line
            x1={-COURT_HALF_WIDTH - 0.35}
            y1={0}
            x2={COURT_HALF_WIDTH + 0.35}
            y2={0}
            stroke="#0F1B35"
            strokeWidth={0.22}
          />
          <line
            x1={-COURT_HALF_WIDTH - 0.35}
            y1={0}
            x2={COURT_HALF_WIDTH + 0.35}
            y2={0}
            stroke="#C4FF0E"
            strokeWidth={0.12}
          />
          <text
            x={0}
            y={-7.02}
            textAnchor="middle"
            className="pop-svg-court-label"
          >
            对手半场
          </text>
          <text
            x={0}
            y={7.42}
            textAnchor="middle"
            className="pop-svg-court-label"
          >
            我方半场
          </text>

          {stats.landingMarks.map((mk, idx) => {
            const fill =
              mk.kind === 'fault'
                ? '#FF2E54'
                : mk.shotType === 'overdrive'
                  ? '#7B2FFF'
                  : mk.shotType === 'smash'
                    ? '#FFBE00'
                    : mk.shotType === 'curve'
                      ? '#00D1FF'
                      : mk.kind === 'kitchen'
                        ? '#FFBE00'
                        : '#C4FF0E';
            return (
              <circle
                key={`${idx}-${mk.x.toFixed(2)}-${mk.z.toFixed(2)}`}
                cx={Math.max(-3.75, Math.min(3.75, mk.x))}
                cy={Math.max(-7.55, Math.min(7.55, mk.z))}
                r={
                  mk.shotType === 'overdrive' || mk.shotType === 'smash'
                    ? 0.24
                    : 0.19
                }
                fill={fill}
                stroke="#0F1B35"
                strokeWidth={0.08}
              />
            );
          })}
        </svg>
        <div className="pop-heatmap-legend">
          <span>
            <i className="lg-dot lg-good" /> 有效
          </span>
          <span>
            <i className="lg-dot lg-overdrive" /> 绝技
          </span>
          <span>
            <i className="lg-dot lg-smash" /> 跳扣
          </span>
          <span>
            <i className="lg-dot lg-fault" /> 失误
          </span>
        </div>
      </div>

      <div className="pop-report-metrics">
        <div className="pop-grade-banner">
          <div>
            <div style={{ fontSize: 12, opacity: 0.88, fontWeight: 700 }}>
              本场高光表现评级
            </div>
            <strong style={{ fontSize: 17 }}>{gradeSummary}</strong>
          </div>
          <span className="pop-grade-badge" aria-label={`表现评级 ${gradeLetter}`}>
            {gradeLetter}
          </span>
        </div>

        <div className="pop-kpi-four">
          <div className="pop-kpi-tile">
            <span>最高球速</span>
            <strong>{stats.maxBallSpeedKmh} km/h</strong>
          </div>
          <div className="pop-kpi-tile">
            <span>有效上台率</span>
            <strong>
              {inCourtPct}% <small>({shotsInCourt}/{shotsAttempted})</small>
            </strong>
          </div>
          <div className="pop-kpi-tile">
            <span>最长多拍回合</span>
            <strong>{bestRally} 拍</strong>
          </div>
          <div className="pop-kpi-tile">
            <span>直接制胜 / 失误</span>
            <strong>
              {totalWinners} / {stats.playerUnforcedErrors}
            </strong>
          </div>
        </div>

        <div className="pop-shot-breakdown">
          <div className="psb-heading">制胜球种得分贡献</div>
          {(
            [
              ['overdrive', '破界绝技'],
              ['smash', '凌空重扣'],
              ['curve', '香蕉侧旋'],
              ['drive', '上旋平抽'],
              ['dink', '下旋放短'],
              ['lob', '越顶高吊'],
              ['serve', '发球直得'],
            ] as [ShotType, string][]
          ).map(([type, label]) => {
            const count = stats.winnersByShot[type];
            const pct =
              totalWinners > 0 ? Math.round((count / totalWinners) * 100) : 0;
            return (
              <div key={type} className="psb-row">
                <span className="psb-name">{label}</span>
                <div className="psb-track">
                  <div
                    className={`psb-fill bd-${type}`}
                    style={{ width: `${Math.max(count > 0 ? 12 : 0, pct)}%` }}
                  />
                </div>
                <strong className="psb-num">{count}</strong>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export interface PostMatchCeremonyProps {
  snapshot: HudSnapshot;
  outcome: MatchSettlementOutcome | null;
  onRestartMatch: () => void;
  onAdvanceTournament: () => void;
  onStartNextTrial: (nextMissionId: number) => void;
  onReturnToCampaignOrHub: () => void;
  onOnlineRematch?: () => void;
  onReturnToOnlineLobby?: () => void;
  onChangeCharacters?: () => void;
  onHoverSound?: () => void;
}

export const PostMatchCeremony: React.FC<PostMatchCeremonyProps> = ({
  snapshot,
  outcome,
  onRestartMatch,
  onAdvanceTournament,
  onStartNextTrial,
  onReturnToCampaignOrHub,
  onOnlineRematch,
  onReturnToOnlineLobby,
  onHoverSound,
}) => {
  const [activeTab, setActiveTab] = useState<'rewards' | 'analytics'>(
    'rewards',
  );

  const m = snapshot.match;
  const tour = snapshot.tournament;
  const trial = snapshot.trial;
  const diff = getDifficultyProfile(snapshot.difficulty);

  const pChar = getCharacterProfile(snapshot.playerCharId);
  const pPad = getSignaturePaddleProfile(snapshot.playerCharId);
  const aChar = getCharacterProfile(snapshot.aiCharId);

  const isCampaign =
    snapshot.gameMode === 'tournament' || snapshot.gameMode === 'world_tour';
  const isOnlinePvp = snapshot.gameMode === 'online_pvp';
  const onlineInfo = snapshot.online ?? null;
  const isWorldTour =
    snapshot.gameMode === 'world_tour' || tour.campaignKind === 'world_tour';
  const localTitleName =
    isOnlinePvp && onlineInfo?.localName
      ? `${onlineInfo.localName}（${pChar.name}）`
      : pChar.name;
  const oppTitleName =
    isOnlinePvp && onlineInfo?.opponentName
      ? `${onlineInfo.opponentName}（${aChar.name}）`
      : aChar.name;

  const playerWon =
    snapshot.gameMode === 'trials'
      ? Boolean(trial?.completed)
      : m.matchWinner === 'player';

  const isChampionPodium = isCampaign && tour.championWon && playerWon;

  const grade = outcome?.grade ?? (playerWon ? 'S' : 'B');
  const lvInfo = outcome?.nextLevelInfo;

  return (
    <div
      className={`pop-ceremony-backdrop ${
        isChampionPodium ? 'podium-view' : ''
      }`}
      style={
        {
          '--mvp-primary': pChar.palette.primaryHex,
          '--mvp-accent': pChar.palette.accentHex,
        } as React.CSSProperties
      }
      role="dialog"
      aria-label="赛后荣耀结算盛典"
    >
      <div
        className="pop-ceremony-card"
        style={
          {
            '--panel-bg-tex': `url(${UI_TEXTURES.texPanelMasters})`,
          } as React.CSSProperties
        }
      >
        {/* 左翼：领奖台 MVP 展区 + 比分牌 + 评级勋章 */}
        <section
          className={`pcc-hero-poster is-textured-poster ${
            isChampionPodium ? 'gold' : playerWon ? 'win' : 'lose'
          }`}
          style={
            {
              '--poster-arena-tex': `url(${getArenaBannerUrl(snapshot.arenaTheme)})`,
            } as React.CSSProperties
          }
        >
          <div className="pcc-kicker">
            {isChampionPodium ? (
              <span className="pop-sticker gold-ink">
                <CrownIcon size={14} />{' '}
                {isWorldTour
                  ? '荣耀加冕 · 世界巡回赛总冠军'
                  : '荣耀加冕 · 破界大师杯总冠军'}
              </span>
            ) : playerWon ? (
              <span className="pop-sticker volt">
                <TrophyIcon size={14} /> 全场起立欢呼 · 赢得胜利!
              </span>
            ) : (
              <span className="pop-sticker coral">本局完赛 · 复盘再战</span>
            )}
          </div>

          <h2 className="pcc-headline">
            {isChampionPodium
              ? `${pChar.name} 捧起总冠军金杯！`
              : snapshot.gameMode === 'trials' && trial
                ? trial.completed
                  ? `试炼通关 · ${trial.title}`
                  : `试炼惜败 · ${trial.title}`
                : playerWon
                  ? `${localTitleName} 战胜 ${oppTitleName}！`
                  : `惜败 ${oppTitleName}，调整手感再战！`}
          </h2>

          <div className="pcc-score-plaque-row">
            <div className="pcc-score-plaque">
              <span>
                {snapshot.gameMode === 'trials' ? '目标达成度' : '终场比分'}
              </span>
              {snapshot.gameMode === 'trials' && trial ? (
                <strong>
                  {trial.progress} <em>/</em> {trial.target}
                </strong>
              ) : (
                <strong>
                  {m.playerScore} <em>:</em> {m.aiScore}
                </strong>
              )}
              <small>
                {isOnlinePvp && onlineInfo
                  ? `联机房间 ${onlineInfo.roomCode} · ${m.ralliesPlayed} 回合`
                  : `强度：${diff.label} · ${m.ralliesPlayed} 回合`}
              </small>
            </div>

            <div className={`pcc-grade-stamp grade-${grade.toLowerCase()}`}>
              <span>本场评级</span>
              <strong>{grade}</strong>
            </div>
          </div>

          {snapshot.gameMode === 'trials' && outcome && (
            <div className="pcc-trial-stars-strip">
              <div className="pcc-stars">
                {[1, 2, 3].map((s) => (
                  <StarIcon
                    key={s}
                    size={26}
                    filled={s <= outcome.trialStarsEarned}
                    className={
                      s <= outcome.trialStarsEarned ? 'star-on' : 'star-off'
                    }
                  />
                ))}
              </div>
              {outcome.isNewTrialStarRecord && (
                <span className="pop-sticker gold-ink">★ 星级新纪录!</span>
              )}
            </div>
          )}

          {isCampaign && (
            <div className="pcc-tour-route-mini">
              {tour.rounds.map((r) => (
                <div
                  key={r.roundIndex}
                  className={`pcc-route-dot ${
                    r.completed
                      ? 'done'
                      : r.roundIndex === tour.currentRound
                        ? 'current'
                        : ''
                  }`}
                >
                  <span>第{r.roundIndex + 1}站</span>
                  <strong>{getCharacterProfile(r.opponentCharId).name}</strong>
                </div>
              ))}
            </div>
          )}

          <div
            className={`pcc-mvp-figurine-stage ${
              isChampionPodium ? 'champion-glow' : ''
            }`}
            aria-hidden="true"
          >
            <div className="pcc-stage-center">
              <CutoutImg
                src={pChar.portraitUrl}
                alt={pChar.name}
                className="pcc-hero-img"
              />
              <CutoutImg
                src={UI_TEXTURES.pedestalCute}
                alt=""
                className="prop-pedestal-img pcc-pedestal"
                aria-hidden="true"
              />
            </div>
            <CutoutImg
              src={pPad.portraitUrl}
              alt={pPad.name}
              className="pcc-paddle-img"
            />
          </div>
        </section>

        {/* 右翼：生涯晋升与落点战报 */}
        <section className="pcc-details-wing">
          <div className="pop-folder-tabs">
            <button
              type="button"
              className={`pop-folder-tab ${
                activeTab === 'rewards' ? 'active' : ''
              }`}
              onClick={() => setActiveTab('rewards')}
              onMouseEnter={onHoverSound}
            >
              <MedalIcon size={15} />
              <span>生涯晋升与荣誉勋章</span>
            </button>
            <button
              type="button"
              className={`pop-folder-tab ${
                activeTab === 'analytics' ? 'active' : ''
              }`}
              onClick={() => setActiveTab('analytics')}
              onMouseEnter={onHoverSound}
            >
              <BoltIcon size={15} />
              <span>球场落点与制胜统计</span>
            </button>
          </div>

          <div className="pcc-tab-viewport">
            {activeTab === 'rewards' && outcome && lvInfo ? (
              <div className="pop-rewards-stack">
                <div className="pop-rank-xp-ticket">
                  <div className="prxt-head">
                    <div className="prxt-left">
                      <RankCrestSvg tier={lvInfo.rank.id} size={44} />
                      <div>
                        <div className="prxt-title-row">
                          <strong>{lvInfo.rank.name}</strong>
                          <span className="pop-sticker cobalt">
                            Lv.{lvInfo.level}
                          </span>
                          {outcome.leveledUp && (
                            <span className="pop-sticker volt">等级提升!</span>
                          )}
                          {outcome.rankPromoted && (
                            <span className="pop-sticker gold-ink">
                              段位晋升!
                            </span>
                          )}
                        </div>
                        <small>
                          {lvInfo.nextRank
                            ? `下一段位：${lvInfo.nextRank.name}（满 ${lvInfo.nextRank.minXp} 经验晋升）`
                            : '已登顶最高荣誉传奇段位！'}
                        </small>
                      </div>
                    </div>
                    <div className="prxt-right">
                      <strong>+{outcome.xpGained} 经验</strong>
                      <small>
                        {lvInfo.currentLevelXp} / {lvInfo.nextLevelXp} 经验
                      </small>
                    </div>
                  </div>

                  <div className="candy-xp-bar-large">
                    <i style={{ width: `${lvInfo.progressPct}%` }} />
                  </div>
                </div>

                <div className="pop-xp-pills-grid">
                  {outcome.xpBreakdown.map((item, idx) => (
                    <div key={idx} className="pop-xp-chip">
                      <span>{item.label}</span>
                      <strong>+{item.amount} 经验</strong>
                    </div>
                  ))}
                </div>

                {outcome.newlyUnlockedAchievements.length > 0 ? (
                  <div className="pop-new-medals-box">
                    <h4>
                      <MedalIcon size={15} /> 本局点亮新勋章与称号
                    </h4>
                    <div className="pop-new-medals-list">
                      {outcome.newlyUnlockedAchievements.map((ach) => (
                        <div
                          key={ach.id}
                          className={`pop-enamel-unlock rarity-${ach.rarity}`}
                        >
                          <img
                            src={getMedalEmblemUrl(ach.rarity)}
                            alt=""
                            className="peu-3d-medal-img"
                            aria-hidden="true"
                          />
                          <div>
                            <strong>
                              {ach.title} <em>「{ach.rewardTitle}」</em>
                            </strong>
                            <p>{ach.description}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="pop-friendly-note">
                    <span>
                      小贴士：切换上方【球场落点与制胜统计】可复盘整场每一拍的落点与球种得分结构！
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <MatchReportView snapshot={snapshot} />
            )}
          </div>

          <div className="pcc-actions-dock">
            {isOnlinePvp ? (
              <>
                {!onlineInfo?.peerDisconnected && (
                  <button
                    type="button"
                    className="toy-btn primary-giant"
                    disabled={Boolean(onlineInfo?.rematchLocalReady)}
                    onClick={onOnlineRematch ?? onRestartMatch}
                    onMouseEnter={onHoverSound}
                  >
                    <PickleballSvg size={22} />
                    <strong>
                      {onlineInfo?.rematchLocalReady
                        ? '已发起重赛（等待对手确认...）'
                        : onlineInfo?.rematchPeerReady
                          ? '对手邀请再来一局！立即应战'
                          : '再来一局!'}
                    </strong>
                  </button>
                )}
                <button
                  type="button"
                  className={
                    onlineInfo?.peerDisconnected
                      ? 'toy-btn primary-giant'
                      : 'toy-btn cream'
                  }
                  onClick={onReturnToOnlineLobby ?? onReturnToCampaignOrHub}
                  onMouseEnter={onHoverSound}
                >
                  <span>
                    {onlineInfo?.peerDisconnected
                      ? '对手已离线 · 返回联机大厅'
                      : '返回联机房间'}
                  </span>
                </button>
              </>
            ) : isCampaign && playerWon && !tour.championWon ? (
              <button
                type="button"
                className="toy-btn primary-giant"
                onClick={onAdvanceTournament}
                onMouseEnter={onHoverSound}
              >
                <PickleballSvg size={22} />
                <strong>
                  {isWorldTour ? '前往下一站巡回赛 →' : '迎战下一站 BOSS →'}
                </strong>
              </button>
            ) : snapshot.gameMode === 'trials' &&
              trial &&
              trial.completed &&
              trial.missionId < 5 ? (
              <>
                <button
                  type="button"
                  className="toy-btn primary-giant"
                  onClick={() => onStartNextTrial(trial.missionId + 1)}
                  onMouseEnter={onHoverSound}
                >
                  <PickleballSvg size={22} />
                  <strong>挑战下一关 (试炼 {trial.missionId + 1}) →</strong>
                </button>
                <button
                  type="button"
                  className="toy-btn cream"
                  onClick={onRestartMatch}
                  onMouseEnter={onHoverSound}
                >
                  <span>重刷满星</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                className="toy-btn primary-giant"
                onClick={onRestartMatch}
                onMouseEnter={onHoverSound}
              >
                <PickleballSvg size={22} />
                <strong>
                  {isChampionPodium
                    ? isWorldTour
                      ? '开启新一届巡回赛'
                      : '开启新一届大师杯'
                    : '再来一局!'}
                </strong>
              </button>
            )}

            {!isOnlinePvp && (
              <button
                type="button"
                className="toy-btn cream"
                onClick={onReturnToCampaignOrHub}
                onMouseEnter={onHoverSound}
              >
                <span>
                  {isCampaign
                    ? isWorldTour
                      ? '返回巡回赛'
                      : '返回大师杯'
                    : snapshot.gameMode === 'trials'
                      ? '返回试炼与训练'
                      : '返回模式大厅'}
                </span>
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
