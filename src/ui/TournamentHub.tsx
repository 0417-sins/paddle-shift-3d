import React, { useEffect, useState } from 'react';
import { CareerProfile } from '../career/careerSystem';
import { ARENA_THEMES } from '../config/arenaConfig';
import { DIFFICULTY_PROFILES } from '../config/difficultyConfig';
import {
  getCharacterProfile,
  getSignaturePaddleProfile,
} from '../config/rosterConfig';
import {
  GRAND_PRIX_TEMPLATE,
  WORLD_TOUR_TEMPLATE,
} from '../modes/campaignModes';
import { CampaignKind, HudSnapshot } from '../types/gameTypes';
import { CutoutImg } from './cutoutImage';
import { CharacterTurntable3D } from './CharacterTurntable3D';
import { GlobalTopBar } from './GlobalTopBar';
import { getArenaBannerUrl, handleImgLoadRetry, UI_TEXTURES } from './uiTextureAssets';
import {
  BoltIcon,
  CrownIcon,
  ShieldIcon,
  StadiumIcon,
  TrophyIcon,
} from './UiIcons';

export interface TournamentHubProps {
  campaignKind: CampaignKind;
  snapshot: HudSnapshot;
  career: CareerProfile;
  hasActiveMatch: boolean;
  onResumeActiveMatch: () => void;
  onBack: () => void;
  onProceedToCharSelect: (kind: CampaignKind) => void;
  onContinueActiveCampaign: () => void;
  onOpenSettings: () => void;
  onToggleMute: () => void;
  onHoverSound?: () => void;
}

/**
 * 第 3 层 · 巡回赛程大厅（统一承载「破界大师杯」与「世界巡回赛」）
 * 展示 4 站固定赛程卡片（均不可挑选对手），点击「下一步 · 选择出战英雄」进入第 4 层独立选人页。
 */
export const TournamentHub: React.FC<TournamentHubProps> = ({
  campaignKind,
  snapshot,
  career,
  hasActiveMatch,
  onResumeActiveMatch,
  onBack,
  onProceedToCharSelect,
  onContinueActiveCampaign,
  onOpenSettings,
  onToggleMute,
  onHoverSound,
}) => {
  const isMasters = campaignKind === 'masters';
  const tour = snapshot.tournament;
  const activeKindMatches =
    tour.active &&
    !tour.championWon &&
    !tour.eliminated &&
    (tour.campaignKind ?? 'masters') === campaignKind;

  const stations = activeKindMatches
    ? tour.rounds
    : (isMasters ? GRAND_PRIX_TEMPLATE : WORLD_TOUR_TEMPLATE).map((r) => ({
        ...r,
        completed: false,
      }));

  const currentRoundDone =
    activeKindMatches && Boolean(tour.rounds[tour.currentRound]?.completed);
  const activeStationIdx = activeKindMatches
    ? currentRoundDone
      ? Math.min(stations.length - 1, tour.currentRound + 1)
      : tour.currentRound
    : 0;

  const [focusedIdx, setFocusedIdx] = useState<number>(activeStationIdx);

  useEffect(() => {
    setFocusedIdx(activeStationIdx);
  }, [campaignKind, activeKindMatches, activeStationIdx]);

  const focusedRound = stations[focusedIdx] ?? stations[0];
  const oppChar = getCharacterProfile(focusedRound.opponentCharId);
  const oppPad = getSignaturePaddleProfile(focusedRound.opponentCharId);
  const arena = ARENA_THEMES[focusedRound.arenaId];
  const diff = DIFFICULTY_PROFILES[focusedRound.difficulty];

  const pageTitle = isMasters ? '破界大师杯' : '世界巡回赛';

  return (
    <div
      className={`pop-stage-shell campaign-hub-stage ${
        isMasters ? 'kind-masters' : 'kind-world-tour'
      }`}
      style={
        {
          '--hero-primary': oppChar.palette.primaryHex,
          '--hero-accent': oppChar.palette.accentHex,
          '--panel-bg-tex': `url(${
            isMasters ? UI_TEXTURES.texPanelMasters : UI_TEXTURES.texPanelTour
          })`,
          '--arena-bg-tex': `url(${getArenaBannerUrl(focusedRound.arenaId)})`,
        } as React.CSSProperties
      }
    >
      <GlobalTopBar
        currentSection={pageTitle}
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

      <main className="campaign-hub-layout">
        {/* 顶部赛事简介栏 */}
        <section className="campaign-intro-bar">
          <div className="cib-left">
            <span className={`cib-mode-pill ${isMasters ? 'gold' : 'sky'}`}>
              {isMasters ? <TrophyIcon size={15} /> : <StadiumIcon size={15} />}
              <span>
                {isMasters
                  ? '特殊技能超频赛 · 固定赛程'
                  : '纯粹标准匹克球 · 固定巡回赛'}
              </span>
            </span>
            <p className="cib-desc">
              {isMasters
                ? '四站单败晋级制，迎战大师杯专属破界机器 BOSS，开启超频绝技与场地机关全力争冠！'
                : '零技能、零机关的纯粹标准匹克球四站环游赛，与全明星王牌用纯正步法与落点一决高下！'}
            </p>
          </div>

          {isMasters && career.cupChampionships > 0 && (
            <div className="cib-record-chip">
              <CrownIcon size={14} />
              <span>已夺大师杯 {career.cupChampionships} 冠</span>
            </div>
          )}
          {!isMasters && (career.worldTourChampionships ?? 0) > 0 && (
            <div className="cib-record-chip">
              <CrownIcon size={14} />
              <span>已夺巡回赛 {career.worldTourChampionships} 冠</span>
            </div>
          )}
        </section>

        {/* 4 站固定赛程卡片（仅支持点选侦察，绝不可挑选/替换对手） */}
        <section
          className="campaign-stations-grid"
          role="listbox"
          aria-label={`${pageTitle}四站固定赛程`}
        >
          {stations.map((rd, idx) => {
            const opp = getCharacterProfile(rd.opponentCharId);
            const ar = ARENA_THEMES[rd.arenaId];
            const df = DIFFICULTY_PROFILES[rd.difficulty];
            const isSelected = idx === focusedIdx;
            const isDone = activeKindMatches && Boolean(rd.completed);
            const isCurrent =
              activeKindMatches && !isDone && idx === activeStationIdx;
            const isFinal = idx === stations.length - 1;

            return (
              <button
                key={rd.roundIndex}
                type="button"
                className={`station-preview-card ${
                  isSelected ? 'is-selected' : ''
                } ${isDone ? 'is-done' : ''} ${
                  isCurrent ? 'is-current' : ''
                } ${opp.mastersBossOnly || isFinal ? 'is-boss' : ''}`}
                onClick={() => setFocusedIdx(idx)}
                onMouseEnter={onHoverSound}
                aria-selected={isSelected}
              >
                <div className="spc-badge-row">
                  <span className="spc-round-pill">
                    {isFinal ? '总决赛' : `第 ${idx + 1} 站`}
                  </span>
                  {opp.mastersBossOnly && (
                    <span className="spc-boss-tag">机器 BOSS</span>
                  )}
                  {isDone && <span className="spc-status-tag done">已通关</span>}
                  {isCurrent && (
                    <span className="spc-status-tag live">
                      {currentRoundDone ? '下一战' : '进行中'}
                    </span>
                  )}
                </div>

                <div className="spc-portrait">
                  <CutoutImg src={opp.portraitUrl} alt={opp.name} />
                </div>

                <div className="spc-meta">
                  <strong className="spc-opp-name">{opp.name}</strong>
                  <span className="spc-round-title">{rd.roundTitle}</span>
                  <small className="spc-venue">
                    {ar.name} · {df.label}
                  </small>
                </div>
              </button>
            );
          })}
        </section>

        {/* 当前侦察站点详情预览卡（左侧升级为可旋转 3D 持拍模型展示） */}
        <section className="campaign-focus-card">
          <div className="cfc-art-col">
            <CharacterTurntable3D
              charId={oppChar.id}
              compact
              prewarmIds={stations.map((r) => r.opponentCharId)}
            />
          </div>

          <div className="cfc-info-col">
            <div className="cfc-title-row">
              <h2>{oppChar.name}</h2>
              <span className="cfc-epithet">{oppChar.title}</span>
              <span className="cfc-diff-pill">强度：{diff.label}</span>
            </div>

            <p className="cfc-bio">{oppChar.bio}</p>

            {isMasters ? (
              <div className="cfc-skill-tip">
                <div className="cfc-skill-head">
                  <strong>
                    <BoltIcon size={14} /> 专属绝技 · {oppPad.skillName}
                  </strong>
                  <span>{oppPad.skillTag}</span>
                </div>
                <p>{oppPad.description}</p>
                <div className="cfc-counter-line">
                  <ShieldIcon size={13} />
                  <span>破招提示：{oppPad.counterTip}</span>
                </div>
              </div>
            ) : (
              <div className="cfc-skill-tip classic">
                <div className="cfc-skill-head">
                  <strong>纯粹标准巡回赛规则</strong>
                  <span>无绝技 · 无机关</span>
                </div>
                <p>
                  本模式关闭一切超频绝技与场地机关，遵循国际标准匹克球两跳规则与厨房区规则；若你选择与本站相同的全明星，赛程将自动替补其他全明星选手迎战。
                </p>
              </div>
            )}

            <div className="cfc-arena-pill">
              <img
                src={getArenaBannerUrl(focusedRound.arenaId)}
                alt={arena.name}
                decoding="async"
                onError={handleImgLoadRetry}
                className="cfc-arena-thumb"
              />
              <div>
                <strong>
                  {arena.name}
                  {isMasters ? ` · ${arena.dynamicMechanicTitle}` : ' · 标准赛场'}
                </strong>
                <small>
                  {isMasters
                    ? arena.dynamicMechanicDesc
                    : `${arena.subtitle}，还原纯粹清透的户外匹克球竞技氛围。`}
                </small>
              </div>
            </div>
          </div>
        </section>

        {/* 底部主操作栏 */}
        <footer className="campaign-action-bar">
          {activeKindMatches ? (
            <>
              <button
                type="button"
                className="toy-btn cream"
                onClick={() => onProceedToCharSelect(campaignKind)}
                onMouseEnter={onHoverSound}
              >
                <span>重新开启 · 选择出战英雄</span>
              </button>
              <button
                type="button"
                className="toy-btn primary-giant"
                onClick={onContinueActiveCampaign}
                onMouseEnter={onHoverSound}
              >
                <strong>
                  {currentRoundDone
                    ? `迎战第 ${activeStationIdx + 1} 站 · ${
                        getCharacterProfile(
                          stations[activeStationIdx].opponentCharId,
                        ).name
                      } →`
                    : `继续第 ${activeStationIdx + 1} 站赛程 →`}
                </strong>
              </button>
            </>
          ) : (
            <button
              type="button"
              className="toy-btn primary-giant"
              onClick={() => onProceedToCharSelect(campaignKind)}
              onMouseEnter={onHoverSound}
            >
              <strong>下一步 · 选择出战英雄 →</strong>
            </button>
          )}
        </footer>
      </main>
    </div>
  );
};
