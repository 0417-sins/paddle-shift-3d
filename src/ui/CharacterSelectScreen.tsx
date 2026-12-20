import React, { useEffect } from 'react';
import { CareerProfile } from '../career/careerSystem';
import { ARENA_THEMES, ARENA_THEME_IDS } from '../config/arenaConfig';
import { DifficultyLevel } from '../config/difficultyConfig';
import {
  DEFAULT_PLAYER_CHAR_ID,
  PLAYABLE_CHARACTER_IDS,
  getCharacterProfile,
  getSignaturePaddleProfile,
  isPlayableCharacter,
} from '../config/rosterConfig';
import {
  GRAND_PRIX_TEMPLATE,
  TRIAL_MISSIONS,
  buildWorldTourRounds,
} from '../modes/campaignModes';
import { prefetchModelFiles } from '../render/gltfModelAdapter';
import {
  ArenaThemeId,
  CampaignKind,
  CharacterId,
  FeedMode,
  GameMode,
  HudSnapshot,
  RuleVariant,
  ScoringMode,
} from '../types/gameTypes';
import { CutoutImg } from './cutoutImage';
import { CharacterTurntable3D } from './CharacterTurntable3D';
import { GlobalTopBar } from './GlobalTopBar';
import { getArenaBannerUrl, UI_TEXTURES } from './uiTextureAssets';
import { BoltIcon, CrownIcon, ShieldIcon, StadiumIcon } from './UiIcons';

export interface PendingLaunchFlow {
  mode: GameMode;
  ruleVariant: RuleVariant;
  campaignKind?: CampaignKind;
  trialMissionId?: number;
  feedMode?: FeedMode;
}

export interface CharacterSelectScreenProps {
  snapshot: HudSnapshot;
  career: CareerProfile;
  flow: PendingLaunchFlow;
  hasActiveMatch: boolean;
  onResumeActiveMatch: () => void;
  onBack: () => void;
  onSelectPlayerCharacter: (charId: CharacterId) => void;
  onChangeArena: (arenaId: ArenaThemeId) => void;
  onChangeScoringMode: (scoring: ScoringMode) => void;
  onChangeDifficulty: (level: DifficultyLevel) => void;
  onLaunchMatch: () => void;
  onOpenSettings: () => void;
  onToggleMute: () => void;
  onHoverSound?: () => void;
}

const FEED_LABEL: Record<FeedMode, string> = {
  drive: '底线抽球',
  dink: '网前轻吊',
  lob: '高球扣杀',
  heavy: '重炮弹反',
  mixed: '综合随机',
};

const DIFF_OPTIONS: { id: DifficultyLevel; label: string }[] = [
  { id: 'easy', label: '轻松' },
  { id: 'normal', label: '标准' },
  { id: 'hard', label: '进阶' },
];

const HERO_PLAYSTYLE_TAG: Record<CharacterId, string> = {
  momo: '弧线拉扯 · 冰面控场',
  tangyuan: '极速抢网 · 幻影压迫',
  baobao: '浪涌节奏 · 稳健反击',
  mantou: '铁壁防守 · 太极旋控',
  huohuo: '底线重炮 · 烈焰压制',
  keke: '鬼魅变线 · 暗影奇袭',
  bot_bobo: '磁浮巡航 · 全息协防',
  bot_papa: '翠翼疾风 · 侧翼压网',
  bot_dudu: '星轨折射 · 幻影牵制',
  bot_kaka: '重装强袭 · 震地重扣',
};

function statPct(mult: number): number {
  return Math.min(100, Math.max(34, Math.round(48 + (mult - 0.92) * 245)));
}

/**
 * 第 4 层 · 独立出战英雄选择页
 * 仅展示 6 位非机器人玩家可选可爱全明星（PLAYABLE_CHARACTER_IDS），严禁出现任何机器人与选对手控件！
 */
export const CharacterSelectScreen: React.FC<CharacterSelectScreenProps> = ({
  snapshot,
  career,
  flow,
  hasActiveMatch,
  onResumeActiveMatch,
  onBack,
  onSelectPlayerCharacter,
  onChangeArena,
  onChangeScoringMode,
  onChangeDifficulty,
  onLaunchMatch,
  onOpenSettings,
  onToggleMute,
  onHoverSound,
}) => {
  const safePlayerId: CharacterId = isPlayableCharacter(snapshot.playerCharId)
    ? snapshot.playerCharId
    : DEFAULT_PLAYER_CHAR_ID;

  const charProf = getCharacterProfile(safePlayerId);
  const paddleProf = getSignaturePaddleProfile(safePlayerId);
  const isClassic = flow.mode === 'world_tour' || flow.ruleVariant === 'classic';
  const isTraining = flow.mode === 'training';
  const isCampaign = flow.mode === 'tournament' || flow.mode === 'world_tour';

  // 计算顶部来源横幅文案（只读展示固定首站对手或训练内容，绝无选对手操作）
  let contextLabel = '选择出战英雄';
  let upcomingOpponentId: CharacterId | null = null;
  if (flow.mode === 'tournament') {
    upcomingOpponentId = GRAND_PRIX_TEMPLATE[0].opponentCharId;
    const firstOpp = getCharacterProfile(upcomingOpponentId);
    contextLabel = `破界大师杯 · 首站将迎战 ${firstOpp.name}`;
  } else if (flow.mode === 'world_tour') {
    const tourRounds = buildWorldTourRounds(safePlayerId);
    upcomingOpponentId = tourRounds[0].opponentCharId;
    const firstOpp = getCharacterProfile(upcomingOpponentId);
    contextLabel = `世界巡回赛 · 首站将迎战 ${firstOpp.name}`;
  } else if (flow.mode === 'trials') {
    const tm =
      TRIAL_MISSIONS.find((m) => m.id === (flow.trialMissionId ?? 1)) ??
      TRIAL_MISSIONS[0];
    upcomingOpponentId = tm.opponentCharId;
    contextLabel = `专项战术试炼 · ${tm.title}`;
  } else if (isTraining) {
    const fm = flow.feedMode ?? snapshot.feedMode;
    contextLabel = `发球机自由练 · ${FEED_LABEL[fm]}`;
  }

  // 玩家在选人页浏览时，提前高优预取我方与即将迎战的固定对手（或发球机）GLB 至全局字节缓存，确保点击「出战开球」零原型闪烁秒进赛场
  useEffect(() => {
    const preloadList = [
      charProf.glbFileName,
      paddleProf.glbFileName,
      'scene_pickleball.glb',
    ];
    if (upcomingOpponentId) {
      const oppProf = getCharacterProfile(upcomingOpponentId);
      const oppPad = getSignaturePaddleProfile(upcomingOpponentId);
      preloadList.push(oppProf.glbFileName, oppPad.glbFileName);
    } else if (isTraining) {
      preloadList.push('scene_machine.glb');
    }
    void prefetchModelFiles(preloadList, 'high');
  }, [
    charProf.glbFileName,
    paddleProf.glbFileName,
    upcomingOpponentId,
    isTraining,
  ]);

  const stats: [string, number][] = [
    ['移速爆发', statPct(charProf.speedMult)],
    ['击球力量', statPct(charProf.powerMult)],
    ['弧线旋转', statPct(charProf.spinMult)],
    ['防守覆盖', statPct(charProf.reachMult)],
  ];
  const overallRating = Math.round(
    stats.reduce((sum, [, v]) => sum + v, 0) / stats.length,
  );
  const heroUsage = career.characterUsage[safePlayerId];
  const heroMatches = heroUsage?.matches ?? 0;
  const heroWinRate =
    heroMatches > 0 ? Math.round(((heroUsage?.wins ?? 0) / heroMatches) * 100) : null;

  const panelBgTex =
    flow.mode === 'tournament'
      ? UI_TEXTURES.texPanelMasters
      : flow.mode === 'world_tour'
        ? UI_TEXTURES.texPanelTour
        : UI_TEXTURES.texPanelTraining;

  return (
    <div
      className="pop-stage-shell char-select-stage"
      style={
        {
          '--hero-primary': charProf.palette.primaryHex,
          '--hero-accent': charProf.palette.accentHex,
          '--paddle-glow': paddleProf.primaryHex,
          '--panel-bg-tex': `url(${panelBgTex})`,
          '--arena-bg-tex': `url(${getArenaBannerUrl(snapshot.arenaTheme)})`,
        } as React.CSSProperties
      }
    >
      {/* 动态英雄专属赛场聚光背景层（告别单调纯白，随选中英雄实时切换主题光束与巨幅水印） */}
      <div className="cs-v8-stage-bg" aria-hidden="true">
        <div className="cs-v8-bg-photo" />
        <div className="cs-v8-bg-beam left" />
        <div className="cs-v8-bg-beam right" />
        <div className="cs-v8-bg-stripes" />
        <span className="cs-v8-watermark">{charProf.name}</span>
      </div>

      <GlobalTopBar
        currentSection="选择出战英雄"
        canGoBack
        backLabel="返回上一步"
        onBack={onBack}
        hasActiveMatch={hasActiveMatch}
        onResumeActiveMatch={onResumeActiveMatch}
        muted={snapshot.muted}
        onOpenSettings={onOpenSettings}
        onToggleMute={onToggleMute}
        onHoverSound={onHoverSound}
      />

      {/* 顶部赛程来源提示条 */}
      <div className="cs-context-banner">
        <span className="cs-context-pill">{contextLabel}</span>
      </div>

      {/* 中央双栏：左侧全开放 3D 聚光冠军舞台，右侧主机级流光战术档案卡（彻底告别纯白大片留白） */}
      <main className="cs-two-col-stage cs-v8-layout">
        <section className="cs-visual-pedestal cs-v8-hero-stage">
          <div className="cs-v8-stage-spotlight" aria-hidden="true" />
          <div className="cs-v8-stage-floor-glow" aria-hidden="true" />
          <div className="cs-v8-stage-badge-row">
            <span className="cs-v8-stage-role">{charProf.archetypeLabel}</span>
            {(career.characterUsage[safePlayerId]?.cupCrowns ?? 0) > 0 && (
              <span className="cs-crown-pill">
                <CrownIcon size={12} />{' '}
                {career.characterUsage[safePlayerId]?.cupCrowns} 冠王
              </span>
            )}
          </div>
          <CharacterTurntable3D
            charId={charProf.id}
            prewarmIds={PLAYABLE_CHARACTER_IDS}
          />
        </section>

        <section className="cs-profile-card cs-v8-dossier">
          <div className="cs-profile-head">
            <div>
              <div className="cs-tag-row">
                <span className="cs-archetype-pill">
                  {charProf.archetypeLabel}
                </span>
                <span className="cs-v8-paddle-pill">
                  专属本命拍 · {paddleProf.name}
                </span>
              </div>
              <h2>{charProf.name}</h2>
              <small className="cs-epithet">{charProf.title}</small>
            </div>
          </div>

          <p className="cs-bio">{charProf.bio}</p>

          {/* 英雄战术定位与综合战力信息带（填补右侧视觉层次，信息饱满零空洞） */}
          <div className="cs-v9-combat-strip">
            <div className="cs-v9-metric">
              <span>综合评级</span>
              <strong className="is-gold">{overallRating} · 王牌</strong>
            </div>
            <div className="cs-v9-metric">
              <span>核心打法</span>
              <strong>{HERO_PLAYSTYLE_TAG[safePlayerId]}</strong>
            </div>
            <div className="cs-v9-metric">
              <span>生涯战绩</span>
              <strong>
                {heroMatches > 0
                  ? `${heroMatches} 场 · 胜率 ${heroWinRate}%`
                  : '新秀首战待发'}
              </strong>
            </div>
          </div>

          {/* 主机级流光四维能力槽 */}
          <div className="cs-stats-bars cs-v8-stats">
            {stats.map(([label, val]) => {
              const tier = val >= 85 ? '顶尖' : val >= 72 ? '强势' : '均衡';
              return (
                <div key={label} className="cs-stat-item">
                  <div className="cs-stat-head">
                    <span>{label}</span>
                    <div className="cs-v8-stat-num">
                      <em className={`cs-v8-tier ${val >= 85 ? 'top' : ''}`}>
                        {tier}
                      </em>
                      <strong>{val}</strong>
                    </div>
                  </div>
                  <div className="cs-stat-track">
                    <i style={{ width: `${val}%` }} />
                  </div>
                </div>
              );
            })}
          </div>

          {/* 专属本命球拍实景立绘 + 破界绝技高燃展示卡片 */}
          <div className="cs-skill-card cs-v8-skill-showcase">
            <div className="cs-v8-paddle-thumb">
              <CutoutImg
                src={paddleProf.portraitUrl}
                alt={paddleProf.name}
                className="cs-v8-paddle-img"
              />
            </div>
            <div className="cs-v8-skill-body">
              <div className="cs-skill-head">
                <strong>
                  <BoltIcon size={14} />
                  {isClassic
                    ? `专属球拍 · ${paddleProf.name}`
                    : `破界绝技 · ${paddleProf.skillName}`}
                </strong>
                <span className="cs-skill-tag">
                  {isClassic ? '纯标准竞技' : paddleProf.skillTag}
                </span>
              </div>
              <p className="cs-skill-desc">
                {isClassic
                  ? `世界巡回赛为纯粹标准匹克球，关闭超频绝技与机关，专注体验【${paddleProf.name}】的原汁原味手感。`
                  : paddleProf.description}
              </p>
              {!isClassic && (
                <div className="cs-skill-tip">
                  <ShieldIcon size={13} />
                  <span>实战贴士：{paddleProf.counterTip}</span>
                </div>
              )}
            </div>
          </div>

          {/* 场景化精简选项：自由练选 3 座体育馆背景与节奏，巡回赛可选 11 分赛制 */}
          {isTraining && (
            <div className="cs-contextual-options">
              <div className="cs-opt-group">
                <span className="cs-opt-label">
                  <StadiumIcon size={14} /> 练习体育馆
                </span>
                <div className="cs-opt-pills">
                  {ARENA_THEME_IDS.map((aid) => (
                    <button
                      key={aid}
                      type="button"
                      className={`cs-opt-pill ${
                        snapshot.arenaTheme === aid ? 'active' : ''
                      }`}
                      onClick={() => onChangeArena(aid)}
                      onMouseEnter={onHoverSound}
                    >
                      {ARENA_THEMES[aid].name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="cs-opt-group">
                <span className="cs-opt-label">发球速度</span>
                <div className="cs-opt-pills">
                  {DIFF_OPTIONS.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      className={`cs-opt-pill ${
                        snapshot.difficulty === d.id ? 'active' : ''
                      }`}
                      onClick={() => onChangeDifficulty(d.id)}
                      onMouseEnter={onHoverSound}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {isCampaign && (
            <div className="cs-contextual-options">
              <div className="cs-opt-group">
                <span className="cs-opt-label">计分规则</span>
                <div className="cs-opt-pills">
                  <button
                    type="button"
                    className={`cs-opt-pill ${
                      snapshot.match.scoringMode === 'rally' ? 'active' : ''
                    }`}
                    onClick={() => onChangeScoringMode('rally')}
                    onMouseEnter={onHoverSound}
                  >
                    11 分每球得分
                  </button>
                  <button
                    type="button"
                    className={`cs-opt-pill ${
                      snapshot.match.scoringMode === 'sideout' ? 'active' : ''
                    }`}
                    onClick={() => onChangeScoringMode('sideout')}
                    onMouseEnter={onHoverSound}
                  >
                    11 分发球得分
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      </main>

      {/* 底部 6 位全明星可选英雄坞 + 「出战开球」主按键 */}
      <footer className="cs-bottom-bar">
        <div
          className="cs-roster-six"
          role="listbox"
          aria-label="六位全明星可选角色"
        >
          {PLAYABLE_CHARACTER_IDS.map((cid) => {
            const c = getCharacterProfile(cid);
            const active = cid === safePlayerId;
            return (
              <button
                key={cid}
                type="button"
                className={`cs-hero-tile ${active ? 'active' : ''}`}
                style={
                  {
                    '--tile-color': c.palette.primaryHex,
                  } as React.CSSProperties
                }
                onClick={() => onSelectPlayerCharacter(cid)}
                onMouseEnter={onHoverSound}
                aria-selected={active}
              >
                <CutoutImg
                  src={c.portraitUrl}
                  alt={c.name}
                  className="cs-tile-img"
                />
                <strong className="cs-tile-name">{c.name}</strong>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="toy-btn primary-giant"
          onClick={onLaunchMatch}
          onMouseEnter={onHoverSound}
        >
          <strong>出战开球</strong>
        </button>
      </footer>
    </div>
  );
};
