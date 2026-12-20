import React from 'react';
import { CareerProfile } from '../career/careerSystem';
import { ARENA_THEMES, ARENA_THEME_IDS } from '../config/arenaConfig';
import {
  DIFFICULTY_PROFILES,
  DifficultyLevel,
} from '../config/difficultyConfig';
import {
  CHARACTER_ROSTER,
  getSignaturePaddleProfile,
} from '../config/rosterConfig';
import {
  ArenaThemeId,
  FeedMode,
  HudSnapshot,
  RuleVariant,
  ScoringMode,
} from '../types/gameTypes';
import { PendingLaunchFlow } from './CharacterSelectScreen';
import { CutoutImg } from './cutoutImage';
import { GlobalTopBar, NavDestination } from './GlobalTopBar';
import { getArenaBannerUrl, UI_TEXTURES } from './uiTextureAssets';
import {
  BoltIcon,
  PaddleIcon,
  PickleballSvg,
  StadiumIcon,
} from './UiIcons';

interface ArenaSelectScreenProps {
  snapshot: HudSnapshot;
  career: CareerProfile;
  flow: PendingLaunchFlow;
  hasActiveMatch: boolean;
  onResumeActiveMatch: () => void;
  onNavigate: (dest: NavDestination) => void;
  onBackToCharSelect: () => void;
  onChangeArena: (arena: ArenaThemeId) => void;
  onChangeRuleVariant: (variant: RuleVariant) => void;
  onToggleDynamicCourt: (enabled: boolean) => void;
  onChangeDifficulty: (diff: DifficultyLevel) => void;
  onChangeScoringMode: (scoring: ScoringMode) => void;
  onChangeFeedMode: (feed: FeedMode) => void;
  onConfirmLaunch: () => void;
  onOpenSettings: () => void;
  onToggleLab: () => void;
  onToggleMute: () => void;
  onHoverSound?: () => void;
}

const ARENA_PROP_PREVIEW: Record<ArenaThemeId, string> = {
  sunshine_coast: '/concepts/scene_resort_parasol.jpg',
  bamboo_courtyard: '/concepts/scene_park_tree.jpg',
  crimson_arena: '/textures/qstyle/arena_crimson.png',
  cyber_rooftop: '/concepts/scene_umpire_chair.jpg',
};

const FEED_OPTIONS: { id: FeedMode; title: string; desc: string }[] = [
  { id: 'drive', title: '底线平抽球', desc: '练习地面箭头绿区蓄力对拉' },
  { id: 'dink', title: '网前轻吊球', desc: '演练非截击厨房区搓短博弈' },
  { id: 'lob', title: '越顶高吊球', desc: '练习 Space 起跳凌空重扣杀球' },
  { id: 'heavy', title: '重炮弹反球', desc: '按住 E 练习心流凝时与完美弹反' },
  { id: 'mixed', title: '综合随机喂球', desc: '多落点多球种实战反应拉练' },
];

export const ArenaSelectScreen: React.FC<ArenaSelectScreenProps> = ({
  snapshot,
  career,
  flow,
  hasActiveMatch,
  onResumeActiveMatch,
  onNavigate,
  onBackToCharSelect,
  onChangeArena,
  onChangeRuleVariant,
  onToggleDynamicCourt,
  onChangeDifficulty,
  onChangeScoringMode,
  onChangeFeedMode,
  onConfirmLaunch,
  onOpenSettings,
  onToggleLab,
  onToggleMute,
  onHoverSound,
}) => {
  const activeArena = ARENA_THEMES[snapshot.arenaTheme];
  const isTraining = flow.mode === 'training';
  const isClassic = flow.ruleVariant === 'classic';

  const pChar = CHARACTER_ROSTER[snapshot.playerCharId];
  const pPad = getSignaturePaddleProfile(snapshot.playerCharId);
  const aChar = CHARACTER_ROSTER[snapshot.aiCharId];
  const aPad = getSignaturePaddleProfile(snapshot.aiCharId);

  return (
    <div className="pop-stage-shell arena-transparent-stage">
      <GlobalTopBar
        currentSection="决战球场与赛制"
        canGoBack
        backLabel="返回选人"
        onBack={onBackToCharSelect}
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

      <div className="pop-step-strip">
        <div className="pss-left">
          <span className="pop-sticker cobalt">
            <StadiumIcon size={13} /> 实时 3D 球场全景巡礼
          </span>
          <span className="pop-sticker white-ink">
            {activeArena.name} · {activeArena.subtitle}
          </span>
        </div>

        <div className="pss-breadcrumbs">
          <span className="pss-node done">01 选定手办与本命拍</span>
          <i className="pss-chevron">▶</i>
          <span className="pss-node active">02 决战球场与赛制</span>
          <i className="pss-chevron">▶</i>
          <span className="pss-node">03 赛前对决开球</span>
        </div>
      </div>

      <main className="arena-panoramic-layout">
        {/* 左栏：三张一体斜切主题赛场登机牌 */}
        <section className="arena-tickets-column" aria-label="三大主题赛场门票">
          <div className="board-section-heading">
            <StadiumIcon size={15} />
            <strong>决战赛场巡礼（点击实时切换）</strong>
          </div>

          <div className="stadium-tickets-stack">
            {ARENA_THEME_IDS.map((aid, idx) => {
              const ar = ARENA_THEMES[aid];
              const isSelected = snapshot.arenaTheme === aid;
              return (
                <button
                  key={aid}
                  type="button"
                  className={`stadium-ticket-card is-photo-card ${
                    isSelected ? 'selected' : ''
                  }`}
                  style={
                    {
                      '--ar-court': ar.courtHex,
                      '--ar-kitchen': ar.kitchenHex,
                    } as React.CSSProperties
                  }
                  onClick={() => onChangeArena(aid)}
                  onMouseEnter={onHoverSound}
                >
                  <div className="stc-panorama-banner" aria-hidden="true">
                    <img src={getArenaBannerUrl(aid)} alt="" />
                    <span className="stc-index-pill">0{idx + 1}</span>
                    <span className="stc-mech-pill">
                      {isClassic ? '标准无机关硬地' : ar.dynamicMechanicTitle}
                    </span>
                  </div>

                  <div className="stc-card-lower">
                    <div className="stc-info">
                      <div className="stc-head">
                        <strong>{ar.name}</strong>
                        <em>{ar.subtitle}</em>
                      </div>
                      <p>
                        {isClassic
                          ? '纯粹竞技规则已关闭环境风力与加速光环，还原标准锦标赛球速。'
                          : ar.dynamicMechanicDesc}
                      </p>
                    </div>
                    <div className="stc-prop-figurine" aria-hidden="true">
                      <CutoutImg src={ARENA_PROP_PREVIEW[aid]} alt={ar.name} />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 中央全通透无遮挡实时 3D 赛场视窗 */}
        <div className="arena-clear-viewport" aria-hidden="true">
          <div className="live-stadium-pill">
            <span className="live-dot" />
            <span>3D 实景环场巡礼 · {activeArena.name}</span>
          </div>
        </div>

        {/* 右栏：一体成型赛事导播控制台（彻底消除四层独立白框套小框的网页表单感） */}
        <aside className="referee-rule-board">
          <div className="director-console-chassis">
            <div className="dcc-header">
              <BoltIcon size={16} />
              <div>
                <strong>赛制规则与对抗强度导播台</strong>
                <small>实时联动球场物理与战术规则</small>
              </div>
            </div>

            <div className="dcc-body">
              <div className="dcc-section">
                <span className="rgb-title">核心竞技规则</span>
                <div className="rgb-two-cols">
                  <button
                    type="button"
                    className={`toy-rule-tile ${!isClassic ? 'active volt' : ''}`}
                    onClick={() => onChangeRuleVariant('surge')}
                    onMouseEnter={onHoverSound}
                  >
                    <div className="trt-head">
                      <BoltIcon size={14} />
                      <strong>超频破界模式</strong>
                    </div>
                    <small>聚能槽 · E心流弹反 · F本命绝技</small>
                  </button>

                  <button
                    type="button"
                    className={`toy-rule-tile ${isClassic ? 'active cobalt' : ''}`}
                    onClick={() => onChangeRuleVariant('classic')}
                    onMouseEnter={onHoverSound}
                  >
                    <div className="trt-head">
                      <PaddleIcon size={14} />
                      <strong>纯粹标准竞技</strong>
                    </div>
                    <small>零技能零机关 · 纯步法甜点对抗</small>
                  </button>
                </div>
              </div>

              {!isClassic && (
                <div className="dcc-section">
                  <span className="rgb-title">赛场动态环境机关</span>
                  <div className="dcc-segmented-track">
                    <button
                      type="button"
                      className={`dcc-seg-btn ${
                        snapshot.dynamicCourtEnabled ? 'active' : ''
                      }`}
                      onClick={() => onToggleDynamicCourt(true)}
                      onMouseEnter={onHoverSound}
                    >
                      开启 · {activeArena.dynamicMechanicTitle}
                    </button>
                    <button
                      type="button"
                      className={`dcc-seg-btn ${
                        !snapshot.dynamicCourtEnabled ? 'active' : ''
                      }`}
                      onClick={() => onToggleDynamicCourt(false)}
                      onMouseEnter={onHoverSound}
                    >
                      关闭环境机关
                    </button>
                  </div>
                </div>
              )}

              {!isTraining ? (
                <>
                  <div className="dcc-section">
                    <span className="rgb-title">11 分锦标赛计分制（净胜 2 分）</span>
                    <div className="rgb-two-cols">
                      <button
                        type="button"
                        className={`toy-rule-tile ${
                          snapshot.match.scoringMode === 'rally'
                            ? 'active cobalt'
                            : ''
                        }`}
                        onClick={() => onChangeScoringMode('rally')}
                        onMouseEnter={onHoverSound}
                      >
                        <strong>每球得分制</strong>
                        <small>节奏爽快，赢下回合直接加分</small>
                      </button>
                      <button
                        type="button"
                        className={`toy-rule-tile ${
                          snapshot.match.scoringMode === 'sideout'
                            ? 'active cobalt'
                            : ''
                        }`}
                        onClick={() => onChangeScoringMode('sideout')}
                        onMouseEnter={onHoverSound}
                      >
                        <strong>发球得分制</strong>
                        <small>仅发球方计分，接发赢球夺发球权</small>
                      </button>
                    </div>
                  </div>

                  <div className="dcc-section">
                    <span className="rgb-title">AI 对手战术强度</span>
                    <div className="rgb-three-cols">
                      {(['easy', 'normal', 'hard'] as DifficultyLevel[]).map(
                        (lv) => {
                          const prof = DIFFICULTY_PROFILES[lv];
                          const active = snapshot.difficulty === lv;
                          return (
                            <button
                              key={lv}
                              type="button"
                              className={`toy-diff-badge diff-${lv} ${
                                active ? 'active' : ''
                              }`}
                              onClick={() => onChangeDifficulty(lv)}
                              onMouseEnter={onHoverSound}
                            >
                              <strong>{prof.label}</strong>
                              <small>
                                {lv === 'easy'
                                  ? '球速缓 · 引导圈'
                                  : lv === 'normal'
                                    ? '标准球速 · 调动'
                                    : '高速压网 · 重扣'}
                              </small>
                            </button>
                          );
                        },
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="dcc-section">
                  <span className="rgb-title">智能发球机初始喂球球路</span>
                  <div className="rgb-two-cols">
                    {FEED_OPTIONS.map((fd) => (
                      <button
                        key={fd.id}
                        type="button"
                        className={`toy-rule-tile ${
                          snapshot.feedMode === fd.id ? 'active mint' : ''
                        }`}
                        onClick={() => onChangeFeedMode(fd.id)}
                        onMouseEnter={onHoverSound}
                      >
                        <strong>{fd.title}</strong>
                        <small>{fd.desc}</small>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </aside>
      </main>

      {/* 底部悬浮对阵铭牌与开赛主按钮 */}
      <footer className="arena-floating-footer">
        <div className="aff-vs-ticket">
          <div className="aff-fighter">
            <CutoutImg src={pChar.portraitUrl} alt={pChar.name} />
            <div>
              <span>我方出战</span>
              <strong>
                {pChar.name} · <em>{pPad.name}</em>
              </strong>
            </div>
          </div>

          <span className="jersey-vs-badge has-clash-icon">
            {isTraining ? (
              '⚡'
            ) : (
              <img
                src={UI_TEXTURES.emblemVsClash}
                alt="VS"
                className="jvb-clash-img"
              />
            )}
          </span>

          {isTraining ? (
            <div className="aff-fighter">
              <CutoutImg
                src="/concepts/scene_ball_machine.jpg"
                alt="全息发球机"
              />
              <div>
                <span>陪练搭档</span>
                <strong>智能全息发球机</strong>
              </div>
            </div>
          ) : (
            <div className="aff-fighter">
              <CutoutImg src={aChar.portraitUrl} alt={aChar.name} />
              <div>
                <span>
                  电脑对手 ({DIFFICULTY_PROFILES[snapshot.difficulty].label})
                </span>
                <strong>
                  {aChar.name} · <em>{aPad.name}</em>
                </strong>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          className="toy-btn volt-giant"
          onClick={onConfirmLaunch}
          onMouseEnter={onHoverSound}
        >
          <PickleballSvg size={28} />
          <span className="tbg-copy">
            <small>
              {activeArena.name} · {isClassic ? '纯粹标准赛' : '超频破界赛'}
              {!isClassic
                ? snapshot.dynamicCourtEnabled
                  ? ` · ${activeArena.dynamicMechanicTitle}`
                  : ' · 无机关'
                : ''}
              {!isTraining
                ? ` · ${snapshot.match.scoringMode === 'rally' ? '每球得分' : '发球得分'} · ${DIFFICULTY_PROFILES[snapshot.difficulty].label}`
                : ''}
            </small>
            <strong>
              {isTraining ? '进入全息训练馆 →' : '启动赛前对决 →'}
            </strong>
          </span>
        </button>
      </footer>
    </div>
  );
};
