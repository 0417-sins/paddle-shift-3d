import React, { useState } from 'react';
import { CareerProfile, getTotalTrialStars } from '../career/careerSystem';
import { ARENA_THEMES } from '../config/arenaConfig';
import { DIFFICULTY_PROFILES } from '../config/difficultyConfig';
import {
  getCharacterProfile,
  getSignaturePaddleProfile,
} from '../config/rosterConfig';
import { TRIAL_MISSIONS } from '../modes/campaignModes';
import { FeedMode, HudSnapshot } from '../types/gameTypes';
import { CutoutImg } from './cutoutImage';
import { GlobalTopBar } from './GlobalTopBar';
import { getArenaBannerUrl, UI_TEXTURES } from './uiTextureAssets';
import { ShieldIcon, StadiumIcon, StarIcon, TargetIcon } from './UiIcons';

export type TrainingSubTab = 'trials' | 'machine';

export interface TrainingSelectionPayload {
  mode: 'trials' | 'training';
  trialMissionId?: number;
  feedMode?: FeedMode;
}

export interface TrialsTowerHubProps {
  snapshot: HudSnapshot;
  career: CareerProfile;
  initialTab?: TrainingSubTab;
  initialMissionId?: number;
  initialFeedMode?: FeedMode;
  hasActiveMatch: boolean;
  onResumeActiveMatch: () => void;
  onBack: () => void;
  onProceedToCharSelect: (selection: TrainingSelectionPayload) => void;
  onOpenSettings: () => void;
  onToggleMute: () => void;
  onHoverSound?: () => void;
}

const TRIAL_KEY_TIPS: Record<number, string> = {
  1: '站稳脚步，移动鼠标瞄准大角度侧线，按住【C 键】或鼠标侧键蓄力至脚下地面箭头绿区甜点松手，即可打出凌厉侧旋弧线！',
  2: '观察顶部清风方向微调准星，轻点短按【鼠标右键】（蓄力 < 75%）即可搓出柔和下旋放短球，精准落入对方橙色厨房区！',
  3: '面对大角度调动球时按【Shift + Space】（或双击 Shift）鱼跃飞扑救球；站稳接球时紧盯脚下绿区打出完美甜点！',
  4: '多拍对拉或按住【E 键】心流弹反可快速积攒聚能槽；满 100% 后按【F 键】上膛，下一拍即可轰出本命球拍破界绝技！',
  5: '重炮全明星【小辣椒】火力十足！在星霓穹顶抢五决胜中善用【E 键】心流弹反化解火球重炮，抢占网前主动权率先拿下 5 分！',
};

interface MachineDrillDef {
  id: FeedMode;
  title: string;
  tag: string;
  rhythm: string;
  focusSkill: string;
  summary: string;
  tip: string;
}

const MACHINE_DRILLS: MachineDrillDef[] = [
  {
    id: 'drive',
    title: '底线抽球',
    tag: '节奏平抽',
    rhythm: '稳定中高速底线球',
    focusSkill: '站稳蓄力 · 绿区甜点',
    summary: '发球机稳定喂出底线深区平抽来球，专练站稳蓄力与甜点绿区回击。',
    tip: '提前跑到落点圈后方半步站稳，按住鼠标左键至脚下绿区松手，体验最清脆的甜点抽球手感。',
  },
  {
    id: 'dink',
    title: '网前轻吊',
    tag: '厨房博弈',
    rhythm: '柔和短距落网球',
    focusSkill: '右键短搓 · 厨房区步法',
    summary: '柔和短球连续落向网前非截击区，打磨细腻的网前短搓与放短控制。',
    tip: '等球在橙色厨房区落地弹起后再踏入，短按鼠标右键（< 75%）轻柔回吊，切勿踩线凌空截击。',
  },
  {
    id: 'lob',
    title: '高球扣杀',
    tag: '跃起暴扣',
    rhythm: '高抛滞空下坠球',
    focusSkill: 'Space 起跳 · 凌空重扣',
    summary: '发球机持续挑出高抛来球，专攻【Space + 左键】凌空跳扣与落点压制。',
    tip: '提前卡住落点下方位置，待球下落至头顶前方按【Space】跃起接左键扣杀！',
  },
  {
    id: 'heavy',
    title: '重炮弹反',
    tag: '心流守盾',
    rhythm: '高频破防强袭球',
    focusSkill: '按住 E 心流 · 零伤弹反',
    summary: '高速破防重球连续来袭，专项训练【按住 E】心流慢放零伤完美弹反。',
    tip: '重球出手瞬间按住【E 键】开启 0.38x 慢放视角，盯紧地面箭头绿区松手即可零损耗反打！',
  },
  {
    id: 'mixed',
    title: '综合随机',
    tag: '全能实战',
    rhythm: '全球路动态变速',
    focusSkill: '全向跑位 · 临场应变',
    summary: '平抽、轻吊、高球与重炮随机交替喂球，全面锤炼步法衔接与临场反应。',
    tip: '训练馆内随时可按【R 键】立刻出球、按【G 键】切换发球练习，下一屏还可选不同体育馆背景。',
  },
];

/**
 * 第 3 层 · 试炼与训练（统一训练内容选择页）
 * 顶部大圆角切换「专项战术试炼（5 关）」与「发球机自由练（5 种球路）」，
 * 选中训练内容后点击「下一步 · 选择出战英雄」进入第 4 层独立选人页。
 */
export const TrialsTowerHub: React.FC<TrialsTowerHubProps> = ({
  snapshot,
  career,
  initialTab = 'trials',
  initialMissionId = 1,
  initialFeedMode = 'drive',
  hasActiveMatch,
  onResumeActiveMatch,
  onBack,
  onProceedToCharSelect,
  onOpenSettings,
  onToggleMute,
  onHoverSound,
}) => {
  const [subTab, setSubTab] = useState<TrainingSubTab>(initialTab);
  const [selectedMissionId, setSelectedMissionId] =
    useState<number>(initialMissionId);
  const [selectedFeedMode, setSelectedFeedMode] =
    useState<FeedMode>(initialFeedMode);

  const mission =
    TRIAL_MISSIONS.find((m) => m.id === selectedMissionId) ?? TRIAL_MISSIONS[0];
  const oppChar = getCharacterProfile(mission.opponentCharId);
  const oppPad = getSignaturePaddleProfile(mission.opponentCharId);
  const arena = ARENA_THEMES[mission.arenaId];
  const diff = DIFFICULTY_PROFILES[mission.difficulty];
  const totalStars = getTotalTrialStars(career);
  const currentStars = career.trialStars[mission.id] ?? 0;

  const activeDrill =
    MACHINE_DRILLS.find((d) => d.id === selectedFeedMode) ?? MACHINE_DRILLS[0];

  const handleProceed = (): void => {
    if (subTab === 'trials') {
      onProceedToCharSelect({
        mode: 'trials',
        trialMissionId: mission.id,
      });
    } else {
      onProceedToCharSelect({
        mode: 'training',
        feedMode: selectedFeedMode,
      });
    }
  };

  return (
    <div
      className="pop-stage-shell training-hub-stage"
      style={
        {
          '--panel-bg-tex': `url(${UI_TEXTURES.texPanelTraining})`,
          '--arena-bg-tex': `url(${getArenaBannerUrl(mission.arenaId)})`,
        } as React.CSSProperties
      }
    >
      <GlobalTopBar
        currentSection="试炼与训练"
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

      <main className="training-hub-layout">
        {/* 顶部大圆角分页切换：专项战术试炼 vs 发球机自由练 */}
        <div className="training-switcher-bar">
          <div
            className="segmented-pill-switch training-mode-switcher"
            role="tablist"
            aria-label="训练模式切换"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'trials'}
              className={`sps-tab ${subTab === 'trials' ? 'active' : ''}`}
              onClick={() => setSubTab('trials')}
              onMouseEnter={onHoverSound}
            >
              <TargetIcon size={16} />
              <span>专项战术试炼（5 关）</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'machine'}
              className={`sps-tab ${subTab === 'machine' ? 'active' : ''}`}
              onClick={() => setSubTab('machine')}
              onMouseEnter={onHoverSound}
            >
              <StadiumIcon size={16} />
              <span>发球机自由练（5 种球路）</span>
            </button>
          </div>

          {subTab === 'trials' && (
            <div className="training-star-counter">
              <StarIcon size={15} filled />
              <span>已摘星 {totalStars} / 15 ★</span>
            </div>
          )}
        </div>

        {/* 内容一：专项战术试炼 5 关 */}
        {subTab === 'trials' ? (
          <>
            <section
              className="training-cards-grid trials-grid"
              role="listbox"
              aria-label="专项战术试炼五关"
            >
              {TRIAL_MISSIONS.map((tm) => {
                const opp = getCharacterProfile(tm.opponentCharId);
                const stars = career.trialStars[tm.id] ?? 0;
                const isSelected = tm.id === selectedMissionId;

                return (
                  <button
                    key={tm.id}
                    type="button"
                    className={`trial-item-card ${
                      isSelected ? 'is-selected' : ''
                    } ${stars >= 1 ? 'is-cleared' : ''}`}
                    onClick={() => setSelectedMissionId(tm.id)}
                    onMouseEnter={onHoverSound}
                    aria-selected={isSelected}
                  >
                    <div className="tic-head">
                      <span className="tic-floor">试炼 {tm.id}</span>
                      <div className="tic-stars" aria-label={`${stars}星`}>
                        {[1, 2, 3].map((s) => (
                          <StarIcon
                            key={s}
                            size={13}
                            filled={s <= stars}
                            className={s <= stars ? 'star-on' : 'star-off'}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="tic-avatar">
                      <CutoutImg src={opp.portraitUrl} alt={opp.name} />
                    </div>

                    <strong className="tic-title">
                      {tm.title.replace(/^试炼. · /, '')}
                    </strong>
                    <small className="tic-opp">陪练：{opp.name}</small>
                  </button>
                );
              })}
            </section>

            <section
              className="training-focus-card trial-focus"
              key={`trial-${mission.id}`}
            >
              {/* 左侧：守关陪练 3D 全身立绘 + 专属本命拍 */}
              <div className="tfc-hero-col">
                <div className="tfc-figurine-stage">
                  <CutoutImg
                    src={oppChar.portraitUrl}
                    alt={oppChar.name}
                    className="tfc-hero-img"
                  />
                  <CutoutImg
                    src={UI_TEXTURES.pedestalCute}
                    alt=""
                    className="tfc-pedestal-img"
                    aria-hidden="true"
                  />
                </div>
                <div className="tfc-paddle-badge">
                  <CutoutImg
                    src={oppPad.portraitUrl}
                    alt={oppPad.name}
                    className="tfc-paddle-img"
                  />
                  <span>{oppPad.name}</span>
                </div>
              </div>

              {/* 中间：标题、目标、三星条件、场地机关标签与实战秘籍 */}
              <div className="tfc-main">
                <div className="tfc-header">
                  <h2>{mission.title}</h2>
                  <span className="tfc-badge">
                    守关陪练：{oppChar.name} · {diff.label}
                  </span>
                  <span className="tfc-mechanic-pill">
                    {arena.dynamicMechanicTitle}
                  </span>
                </div>
                <p className="tfc-objective">
                  通关目标：{mission.objectiveText}
                </p>

                <div className="tfc-stars-criteria">
                  <span className={currentStars >= 1 ? 'lit' : ''}>
                    ★ 一星：达成目标 ({mission.target})
                  </span>
                  <span className={currentStars >= 2 ? 'lit' : ''}>
                    ★★ 二星：失分 ≤ 2 或上台率 ≥ 75%
                  </span>
                  <span className={currentStars >= 3 ? 'lit' : ''}>
                    ★★★ 三星：零封或高光制胜
                  </span>
                </div>

                <div className="tfc-tip-box">
                  <ShieldIcon size={14} />
                  <span>{TRIAL_KEY_TIPS[mission.id]}</span>
                </div>
              </div>

              {/* 右侧：16:9 体育馆高清全景预览 */}
              <div className="tfc-venue-preview">
                <img
                  src={getArenaBannerUrl(mission.arenaId)}
                  alt={arena.name}
                  className="tfc-venue-img"
                />
                <div className="tfc-venue-caption">
                  <strong>{arena.name}</strong>
                  <small>{arena.dynamicMechanicTitle}</small>
                </div>
              </div>
            </section>
          </>
        ) : (
          /* 内容二：发球机自由练 5 种球路 */
          <>
            <section
              className="training-cards-grid machine-grid"
              role="listbox"
              aria-label="发球机五种球路"
            >
              {MACHINE_DRILLS.map((drill, idx) => {
                const isSelected = drill.id === selectedFeedMode;
                return (
                  <button
                    key={drill.id}
                    type="button"
                    className={`drill-item-card ${
                      isSelected ? 'is-selected' : ''
                    }`}
                    onClick={() => setSelectedFeedMode(drill.id)}
                    onMouseEnter={onHoverSound}
                    aria-selected={isSelected}
                  >
                    <span className="dic-index">0{idx + 1}</span>
                    <strong className="dic-title">{drill.title}</strong>
                    <span className="dic-tag">{drill.tag}</span>
                    <p className="dic-summary">{drill.summary}</p>
                  </button>
                );
              })}
            </section>

            <section
              className="training-focus-card machine-focus"
              key={`drill-${activeDrill.id}`}
            >
              <div className="tfc-machine-visual">
                <img
                  src={UI_TEXTURES.modeTraining}
                  alt="智能发球机训练馆"
                  className="tfc-machine-img"
                />
              </div>

              <div className="tfc-main">
                <div className="tfc-header">
                  <h2>发球机自由练 · {activeDrill.title}</h2>
                  <span className="tfc-badge">{activeDrill.tag}</span>
                </div>
                <p className="tfc-objective">{activeDrill.summary}</p>

                <div className="tfc-param-pills">
                  <div className="tfc-param-chip">
                    <em>出球节奏</em>
                    <strong>{activeDrill.rhythm}</strong>
                  </div>
                  <div className="tfc-param-chip">
                    <em>核心专项</em>
                    <strong>{activeDrill.focusSkill}</strong>
                  </div>
                  <div className="tfc-param-chip">
                    <em>快捷操作</em>
                    <strong>[R] 立即出球 · [G] 发球练习</strong>
                  </div>
                </div>

                <div className="tfc-tip-box">
                  <ShieldIcon size={14} />
                  <span>训练要点：{activeDrill.tip}</span>
                </div>
              </div>
            </section>
          </>
        )}

        {/* 底部递进按钮：进入第 4 层选择出战英雄 */}
        <footer className="campaign-action-bar">
          <button
            type="button"
            className="toy-btn primary-giant"
            onClick={handleProceed}
            onMouseEnter={onHoverSound}
          >
            <strong>下一步 · 选择出战英雄 →</strong>
          </button>
        </footer>
      </main>
    </div>
  );
};
