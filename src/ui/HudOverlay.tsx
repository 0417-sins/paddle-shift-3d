import React, { useEffect, useRef, useState } from 'react';
import {
  AchievementDefinition,
  MatchSettlementOutcome,
} from '../career/careerSystem';
import { ARENA_THEMES } from '../config/arenaConfig';
import {
  DifficultyLevel,
  getDifficultyProfile,
} from '../config/difficultyConfig';
import {
  getCharacterProfile,
  getSignaturePaddleProfile,
} from '../config/rosterConfig';
import { isChargeInSweetSpot } from '../config/shotConfig';
import { VirtualHoldButton, VirtualPulseAction } from '../input/inputManager';
import {
  ContactZone,
  FeedMode,
  GameMode,
  HudSnapshot,
  RuleVariant,
  ScoringMode,
  ShotType,
  TimingQuality,
  TwoBounceStage,
} from '../types/gameTypes';
import {
  COMMENTATORS,
  CommentaryState,
  advanceCommentaryState,
  createInitialCommentaryState,
} from './commentaryEngine';
import { CutoutImg } from './cutoutImage';
import { MobileTouchControls } from './MobileTouchControls';
import { MatchReportView, PostMatchCeremony } from './PostMatchCeremony';
import {
  getArenaBannerUrl,
  getMedalEmblemUrl,
  handleImgLoadRetry,
  UI_TEXTURES,
} from './uiTextureAssets';
import {
  BoltIcon,
  CameraIcon,
  CubeIcon,
  GearIcon,
  PickleballSvg,
  ShieldIcon,
  VolumeIcon,
} from './UiIcons';

export interface HudOverlayProps {
  visible: boolean;
  snapshot: HudSnapshot;
  settlementOutcome: MatchSettlementOutcome | null;
  toastAchievements: AchievementDefinition[];
  showAnnouncementCallouts: boolean;
  labOpen: boolean;
  statsOpen: boolean;
  onReturnToMainHub: () => void;
  onReturnToCampaignOrHub: () => void;
  onOpenSettings: () => void;
  onToggleStats: () => void;
  onCycleArena: () => void;
  onSelectDifficulty: (level: DifficultyLevel) => void;
  onSelectFeedMode: (mode: FeedMode) => void;
  onManualFeed: () => void;
  onServeReady: () => void;
  onRestartMatch: () => void;
  onAdvanceTournament: () => void;
  onStartTrialMission: (missionId: number) => void;
  onCycleCamera: () => void;
  onToggleLab: () => void;
  onToggleMute: () => void;
  onResume: () => void;
  onTogglePause: () => void;
  onOnlineRematch?: () => void;
  onReturnToOnlineLobby?: () => void;
  onSkipCinematic?: () => void;
  onHoverSound?: () => void;
  touchControlsActive?: boolean;
  isMobileLandscape?: boolean;
  onVirtualMove?: (moveX: number, moveZ: number, sprint: boolean) => void;
  onVirtualButton?: (btn: VirtualHoldButton, down: boolean) => void;
  onVirtualAction?: (action: VirtualPulseAction) => void;
  onVirtualAim?: (aimX: number, aimForward?: number) => void;
  onClearVirtualAim?: () => void;
  onClearVirtualInputs?: () => void;
  // 兼容可选旧回调签名（局内已彻底移除换选手入口）
  onOpenCharacterSelect?: () => void;
  onSelectGameMode?: (mode: GameMode) => void;
  onSelectRuleVariant?: (variant: RuleVariant) => void;
  onSelectScoringMode?: (mode: ScoringMode) => void;
}

const FEED_MODES: { id: FeedMode; label: string }[] = [
  { id: 'drive', label: '底线抽球' },
  { id: 'dink', label: '网前轻吊' },
  { id: 'lob', label: '高球扣杀' },
  { id: 'heavy', label: '重炮弹反' },
  { id: 'mixed', label: '综合随机' },
];

const DIFFICULTIES: { id: DifficultyLevel; label: string }[] = [
  { id: 'easy', label: '简单' },
  { id: 'normal', label: '标准' },
  { id: 'hard', label: '困难' },
];

const MODE_SHORT_LABEL: Record<GameMode, string> = {
  match: '巡回对决',
  tournament: '破界大师杯',
  world_tour: '世界巡回赛',
  online_pvp: '联机对战',
  trials: '专项战术试炼',
  training: '发球机训练馆',
};

const SHOT_LABEL: Record<ShotType, string> = {
  drive: '上旋平抽',
  dink: '下旋放短',
  lob: '越顶高吊',
  smash: '凌空重扣',
  serve: '精准发球',
  curve: '香蕉侧旋',
  overdrive: '破界绝技',
};

const TIMING_LABEL: Record<TimingQuality, string> = {
  PERFECT: '完美甜点!',
  GOOD: '精准击球',
  EARLY: '挥拍偏早',
  LATE: '挥拍偏晚',
  MISS: '挥空',
};

const ZONE_LABEL: Record<Exclude<ContactZone, 'miss'>, string> = {
  green: '最佳甜点圈',
  yellow: '极限救球圈',
  red: '失位触球',
};

const TWO_BOUNCE_SHORT: Record<TwoBounceStage, string> = {
  await_serve_bounce: '两跳规则 · 接发须等落地',
  await_return_bounce: '两跳规则 · 第三拍须等落地',
  open_volley: '自由截击（禁入橙区截击）',
};

const GuardShields: React.FC<{ count: number }> = ({ count }) => (
  <span
    className="pop-guard-gems"
    title={`拍面定力护盾 ${count}/3（归零触发破防失分）`}
  >
    {[0, 1, 2].map((idx) => (
      <i
        key={idx}
        className={`pop-guard-gem ${
          idx < count ? (count === 1 ? 'danger' : 'on') : 'off'
        }`}
      />
    ))}
  </span>
);

export const HudOverlay: React.FC<HudOverlayProps> = ({
  visible,
  snapshot,
  settlementOutcome,
  toastAchievements,
  showAnnouncementCallouts,
  labOpen,
  statsOpen,
  onReturnToMainHub,
  onReturnToCampaignOrHub,
  onOpenSettings,
  onToggleStats,
  onCycleArena,
  onSelectDifficulty,
  onSelectFeedMode,
  onManualFeed,
  onServeReady,
  onRestartMatch,
  onAdvanceTournament,
  onStartTrialMission,
  onCycleCamera,
  onToggleLab,
  onToggleMute,
  onResume,
  onTogglePause,
  onOnlineRematch,
  onReturnToOnlineLobby,
  onSkipCinematic,
  onHoverSound,
  touchControlsActive = false,
  isMobileLandscape = false,
  onVirtualMove,
  onVirtualButton,
  onVirtualAction,
  onVirtualAim,
  onClearVirtualAim,
  onClearVirtualInputs,
}) => {
  const [showHints, setShowHints] = useState(false);
  const [drillOpen, setDrillOpen] = useState(!touchControlsActive);
  const [drillDone, setDrillDone] = useState<Record<string, boolean>>({});
  const drillResetFloorRef = useRef<number>(0);

  // 10秒首局无痛交互微引导状态（完成 移动→蓄力→击球 后自动消失）
  const [coachDismissed, setCoachDismissed] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage?.getItem('paddle_shift_v7_coach_done') === '1';
    } catch {
      return false;
    }
  });
  const [coachMoved, setCoachMoved] = useState(false);
  const [coachCharged, setCoachCharged] = useState(false);
  const [coachHit, setCoachHit] = useState(false);

  // 打击感瞬时艺术字飘字状态
  const [hitCallout, setHitCallout] = useState<{
    id: number;
    text: string;
    kind: 'perfect' | 'smash' | 'overdrive' | 'dive' | 'parry';
  } | null>(null);
  const lastCalloutKeyRef = useRef<string>('');

  useEffect(() => {
    if (!visible || coachDismissed) return;
    const onMoveKey = (e: KeyboardEvent) => {
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        setCoachMoved(true);
      }
    };
    window.addEventListener('keydown', onMoveKey);
    return () => window.removeEventListener('keydown', onMoveKey);
  }, [visible, coachDismissed]);

  useEffect(() => {
    if (!visible || coachDismissed) return;
    if (snapshot.chargeRatio > 0.15) setCoachCharged(true);
    if (snapshot.shotsAttempted > 0) setCoachHit(true);
  }, [visible, coachDismissed, snapshot.chargeRatio, snapshot.shotsAttempted]);

  useEffect(() => {
    if (coachMoved && coachCharged && coachHit && !coachDismissed) {
      const timer = window.setTimeout(() => {
        setCoachDismissed(true);
        try {
          window.localStorage?.setItem('paddle_shift_v7_coach_done', '1');
        } catch {
          // ignore storage errors
        }
      }, 1400);
      return () => window.clearTimeout(timer);
    }
  }, [coachMoved, coachCharged, coachHit, coachDismissed]);

  useEffect(() => {
    if (!visible || !showAnnouncementCallouts) return;
    const fb = snapshot.lastFeedback;
    if (!fb || fb.timing === 'MISS') return;
    const key = `${snapshot.shotsAttempted}-${fb.shotType}-${fb.timing}-${fb.isTrickDive ? 1 : 0}-${fb.isParry ? 1 : 0}`;
    if (key === lastCalloutKeyRef.current) return;
    lastCalloutKeyRef.current = key;

    let next: { text: string; kind: 'perfect' | 'smash' | 'overdrive' | 'dive' | 'parry' } | null = null;
    if (fb.shotType === 'overdrive') {
      next = { text: '破界绝技爆发！', kind: 'overdrive' };
    } else if (fb.isParry) {
      next = { text: '完美卸力弹反！', kind: 'parry' };
    } else if (fb.isTrickDive) {
      next = { text: '极限飞扑救险！', kind: 'dive' };
    } else if (fb.shotType === 'smash' && fb.contactZone !== 'red') {
      next = { text: '凌空重扣暴击！', kind: 'smash' };
    } else if (
      fb.shotType === 'curve' &&
      fb.timing === 'PERFECT' &&
      Boolean(fb.sweetSpotHit)
    ) {
      next = { text: '香蕉极限弧线！', kind: 'perfect' };
    } else if (
      fb.shotType === 'drive' &&
      fb.timing === 'PERFECT' &&
      Boolean(fb.sweetSpotHit) &&
      fb.speedMps >= 19.5
    ) {
      next = { text: '暴烈甜点重抽！', kind: 'perfect' };
    }

    if (next) {
      const id = Date.now();
      setHitCallout({ id, ...next });
      const t = window.setTimeout(() => {
        setHitCallout((cur) => (cur?.id === id ? null : cur));
      }, 850);
      return () => window.clearTimeout(t);
    }
  }, [visible, showAnnouncementCallouts, snapshot.shotsAttempted, snapshot.lastFeedback]);

  const [commentary, setCommentary] = useState<CommentaryState>(() =>
    createInitialCommentaryState(snapshot),
  );
  const sessionKeyRef = useRef<string>(
    `${snapshot.gameMode}-${snapshot.playerCharId}-${snapshot.aiCharId}-${snapshot.arenaTheme}`,
  );

  // 对局、角色或球场切换时重置解说台，对局中实时驱动左右滚动字幕
  useEffect(() => {
    if (!visible) return;
    const nextSessionKey = `${snapshot.gameMode}-${snapshot.playerCharId}-${snapshot.aiCharId}-${snapshot.arenaTheme}-${snapshot.trial?.missionId ?? 0}`;
    if (nextSessionKey !== sessionKeyRef.current) {
      sessionKeyRef.current = nextSessionKey;
      setCommentary(createInitialCommentaryState(snapshot));
      return;
    }
    setCommentary((prev) => advanceCommentaryState(prev, snapshot));
  }, [visible, snapshot]);

  useEffect(() => {
    if (snapshot.shotsAttempted === 0 && drillResetFloorRef.current > 0) {
      drillResetFloorRef.current = 0;
    }
    if (snapshot.gameMode !== 'training') return;
    if (snapshot.shotsAttempted <= drillResetFloorRef.current) return;
    const fb = snapshot.lastFeedback;
    if (!fb) return;
    setDrillDone((prev) => {
      let changed = false;
      const next = { ...prev };
      const mark = (k: string, cond: boolean): void => {
        if (cond && !next[k]) {
          next[k] = true;
          changed = true;
        }
      };
      mark(
        'sweet_drive',
        Boolean(
          fb.shotType === 'drive' &&
            (fb.sweetSpotHit || fb.timing === 'PERFECT'),
        ),
      );
      mark('dink', fb.shotType === 'dink');
      mark('lob', fb.shotType === 'lob');
      mark('curve', fb.shotType === 'curve');
      if (snapshot.ruleVariant === 'surge') {
        mark('surge', Boolean(fb.isParry || fb.shotType === 'overdrive'));
      } else {
        mark(
          'classic_serve',
          Boolean(fb.shotType === 'serve' && fb.landingKind === 'good'),
        );
      }
      return changed ? next : prev;
    });
  }, [
    snapshot.gameMode,
    snapshot.lastFeedback,
    snapshot.ruleVariant,
    snapshot.shotsAttempted,
  ]);

  if (!visible) return null;

  const staminaPct = Math.round(snapshot.stamina);
  const stabilityPct = Math.round(snapshot.footworkStability * 100);
  const liveSweetSpot =
    snapshot.phase === 'charging' &&
    isChargeInSweetSpot(snapshot.chargeRatio, snapshot.footworkStability);

  const fb = snapshot.lastFeedback;
  const diffProfile = getDifficultyProfile(snapshot.difficulty);
  const m = snapshot.match;
  const isCompetitive = snapshot.gameMode !== 'training';
  const isOnlinePvp = snapshot.gameMode === 'online_pvp';
  const onlineInfo = snapshot.online ?? null;
  const isSurge = snapshot.ruleVariant === 'surge';
  const isCampaignMode =
    snapshot.gameMode === 'tournament' || snapshot.gameMode === 'world_tour';
  const isWorldTour =
    snapshot.gameMode === 'world_tour' ||
    snapshot.tournament.campaignKind === 'world_tour';

  const pChar = getCharacterProfile(snapshot.playerCharId);
  const pPad = getSignaturePaddleProfile(snapshot.playerCharId);
  const aChar = getCharacterProfile(snapshot.aiCharId);
  const aPad = getSignaturePaddleProfile(snapshot.aiCharId);
  const arenaCfg = ARENA_THEMES[snapshot.arenaTheme];

  const tour = snapshot.tournament;
  const currentTourRound = tour.rounds[tour.currentRound];
  const trial = snapshot.trial;

  const targetWinScore =
    snapshot.gameMode === 'trials' && trial?.missionId === 5 ? 5 : 11;
  const isDeuce =
    isCompetitive &&
    targetWinScore === 11 &&
    m.playerScore >= 10 &&
    m.aiScore >= 10 &&
    m.playerScore === m.aiScore;
  const isPlayerMatchPoint =
    isCompetitive &&
    m.phase !== 'match_over' &&
    m.playerScore >= targetWinScore - 1 &&
    m.playerScore - m.aiScore >= (targetWinScore === 11 ? 1 : 0) &&
    !isDeuce;
  const isAiMatchPoint =
    isCompetitive &&
    m.phase !== 'match_over' &&
    m.aiScore >= targetWinScore - 1 &&
    m.aiScore - m.playerScore >= (targetWinScore === 11 ? 1 : 0) &&
    !isDeuce;

  const ringR = 30;
  const ringCirc = 2 * Math.PI * ringR;
  const surgeOffset =
    ringCirc -
    (Math.min(100, Math.max(0, snapshot.playerSurge)) / 100) * ringCirc;

  const drillItems = [
    { key: 'sweet_drive', label: '站稳按左键在地面箭头绿区打出平抽' },
    { key: 'dink', label: '短按右键 (<75%) 搓出网前放短球' },
    { key: 'lob', label: '长按右键 (≥75%) 挑出越顶高吊球' },
    { key: 'curve', label: '按住 C 键或侧键轰出香蕉侧旋球' },
    isSurge
      ? { key: 'surge', label: '重球来袭按住 E 完美弹反，或按 F 放绝技' }
      : { key: 'classic_serve', label: '按 G 进入发球位将球打入对角有效区' },
  ];
  const completedDrillCount = drillItems.filter((d) => drillDone[d.key]).length;

  const latestLeftEntry =
    commentary.leftFeed[commentary.leftFeed.length - 1];
  const latestRightEntry =
    commentary.rightFeed[commentary.rightFeed.length - 1];

  return (
    <div
      className={`pop-hud-root ${labOpen ? 'lab-active' : ''} ${
        touchControlsActive ? 'has-touch-controls' : ''
      } ${isMobileLandscape ? 'is-mobile-landscape' : ''}`}
    >
      {snapshot.playerFlowActive && <div className="flow-focus-vignette" />}

      {/* 荣誉勋章解锁悬浮吐司 */}
      {toastAchievements.length > 0 &&
        !(isCompetitive && m.phase === 'match_over') && (
          <div className="pop-toast-stack" aria-live="polite">
            {toastAchievements.slice(0, 2).map((ach) => (
              <div key={ach.id} className="pop-medal-toast">
                <div className="pmt-badge has-3d-medal">
                  <img
                    src={getMedalEmblemUrl(ach.rarity)}
                    alt=""
                    className="pmt-3d-medal-img"
                    aria-hidden="true"
                  />
                </div>
                <div className="pmt-copy">
                  <span>解锁荣誉勋章 · +{ach.xpBonus} 经验</span>
                  <strong>
                    {ach.title} <em>「{ach.rewardTitle}」</em>
                  </strong>
                </div>
              </div>
            ))}
            {toastAchievements.length > 2 && (
              <div className="pop-medal-toast-more">
                + 另有 {toastAchievements.length - 2} 枚新勋章已收入图鉴执照
              </div>
            )}
          </div>
        )}

      {/* 顶部广播导播区：左上返回大厅 | 正中放大计分板 + 正下方双解说员左右滚动信息栏 | 右上静音暂停 */}
      <header className="pop-hud-topbar">
        {/* 左上：清爽返回胶囊（已彻底移除「换选手」按钮） */}
        <div className="hud-corner-left">
          <button
            type="button"
            className="hud-home-pill"
            onClick={onReturnToMainHub}
            onMouseEnter={onHoverSound}
            title="返回模式大厅"
          >
            <PickleballSvg size={22} />
            <span>大厅</span>
          </button>
          {touchControlsActive && (
            <div className="hud-mobile-stamina-chip" aria-label="体力与步法稳态">
              <div className="hmsc-bar">
                <i style={{ width: `${staminaPct}%` }} />
              </div>
              <span>
                体 {staminaPct}% · 稳 {stabilityPct}%
              </span>
            </div>
          )}
        </div>

        {/* 正中：放大版高饱和计分板 + 紧贴正下方的双解说员左右滚动信息栏 */}
        <div className="hud-center-broadcast">
          {isCampaignMode && currentTourRound && (
            <div
              className={`hud-campaign-sticker ${
                isWorldTour ? 'sky' : 'gold'
              }`}
            >
              <span>
                {isWorldTour ? '世界巡回赛' : '破界大师杯'} 第{' '}
                {tour.currentRound + 1}/{tour.rounds.length} 站
              </span>
              <strong>{currentTourRound.roundTitle}</strong>
            </div>
          )}

          {snapshot.gameMode === 'trials' && trial && (
            <div className="hud-campaign-sticker violet">
              <strong>{trial.title}</strong>
              <span>{trial.objectiveText}</span>
              <em className="hud-trial-num">
                {trial.progress}/{trial.target}
              </em>
            </div>
          )}

          {isOnlinePvp && onlineInfo && (
            <div
              className={`hud-campaign-sticker ${
                onlineInfo.peerDisconnected ? 'coral-alert' : 'sky'
              }`}
            >
              <span>
                联机房间 {onlineInfo.roomCode} ·{' '}
                {onlineInfo.role === 'host' ? '房主南侧' : '客队北侧'}
              </span>
              <strong>
                {onlineInfo.peerDisconnected
                  ? '对手已断开连接'
                  : `延迟 ${Math.max(1, onlineInfo.pingMs)} 毫秒`}
              </strong>
            </div>
          )}

          {showAnnouncementCallouts &&
            (isDeuce || isPlayerMatchPoint || isAiMatchPoint) && (
              <div
                className={`pop-matchpoint-banner ${
                  isDeuce ? 'deuce' : isPlayerMatchPoint ? 'p1' : 'ai'
                }`}
              >
                {isDeuce
                  ? '平分决胜（须净胜 2 分）'
                  : isPlayerMatchPoint
                    ? `决胜赛点 · ${pChar.name}！`
                    : `危急赛点 · ${aChar.name} 握有赛点！`}
              </div>
            )}

          {/* 计分板与双解说席共用同宽容器 .hud-broadcast-stack，确保左右边缘 100% 像素级齐平并铺装转播底图 */}
          <div
            className="hud-broadcast-stack"
            style={
              {
                '--scoreboard-bg': `url(${UI_TEXTURES.texScoreboardBg})`,
                '--commentary-bg': `url(${UI_TEXTURES.texCommentaryBg})`,
              } as React.CSSProperties
            }
          >
            {isCompetitive ? (
              <div className="pop-broadcast-scorebug is-enlarged">
                {/* 我方选手翼 */}
                <div
                  className={`pbs-wing p1-side ${
                    m.server === 'player' ? 'is-serving' : ''
                  }`}
                  style={
                    {
                      '--side-color': pChar.palette.primaryHex,
                    } as React.CSSProperties
                  }
                >
                  <div className="pbs-avatar">
                    <CutoutImg src={pChar.portraitUrl} alt={pChar.name} />
                  </div>
                  <div className="pbs-meta">
                    <div className="pbs-name-row">
                      {m.server === 'player' && (
                        <span className="pbs-serve-dot" title="当前发球权" />
                      )}
                      <strong>
                        {isOnlinePvp && onlineInfo
                          ? onlineInfo.localName
                          : pChar.name}
                      </strong>
                      {isOnlinePvp && onlineInfo && (
                        <em className="pbs-diff-pill is-online">{pChar.name}</em>
                      )}
                    </div>
                    <small>{isSurge ? pPad.skillName : pPad.name}</small>
                  </div>
                  {isSurge && <GuardShields count={snapshot.playerGuard} />}
                  <span className="pbs-score-box">{m.playerScore}</span>

                  {isSurge && (
                    <div className="pbs-surge-strip">
                      <i
                        className={
                          snapshot.playerOverdriveArmed
                            ? 'armed'
                            : snapshot.playerSurge >= 100
                              ? 'full'
                              : ''
                        }
                        style={{ width: `${snapshot.playerSurge}%` }}
                      />
                    </div>
                  )}
                </div>

                {/* 中央发球区与风速牌 */}
                <div className="pbs-center-plaque">
                  <span className="pbs-arena-name">
                    {arenaCfg.name} ·{' '}
                    {m.scoringMode === 'rally' ? '11分每球' : '11分发球'}
                  </span>
                  <strong className="pbs-serve-zone">
                    {m.server === 'player' ? pChar.name : aChar.name} 发球 ·{' '}
                    {m.serviceSideLabel}
                  </strong>
                  {Math.abs(snapshot.windSpeedX) > 0.15 && (
                    <span className="pbs-wind-chip">
                      清风 {snapshot.windSpeedX > 0 ? '→' : '←'}{' '}
                      {Math.abs(snapshot.windSpeedX).toFixed(1)}m/s
                    </span>
                  )}
                </div>

                {/* 对手翼 */}
                <div
                  className={`pbs-wing ai-side ${
                    m.server === 'ai' ? 'is-serving' : ''
                  } ${snapshot.aiOverdriveArmed ? 'danger-pulse' : ''}`}
                  style={
                    {
                      '--side-color': aChar.palette.primaryHex,
                    } as React.CSSProperties
                  }
                >
                  <span className="pbs-score-box">{m.aiScore}</span>
                  {isSurge && <GuardShields count={snapshot.aiGuard} />}
                  <div className="pbs-meta align-right">
                    <div className="pbs-name-row">
                      <strong>
                        {isOnlinePvp && onlineInfo
                          ? onlineInfo.opponentName
                          : aChar.name}
                      </strong>
                      <em
                        className={`pbs-diff-pill ${
                          isOnlinePvp ? 'is-online' : ''
                        }`}
                      >
                        {isOnlinePvp ? aChar.name : diffProfile.label}
                      </em>
                      {m.server === 'ai' && (
                        <span className="pbs-serve-dot" title="当前发球权" />
                      )}
                    </div>
                    <small>
                      {snapshot.aiOverdriveArmed
                        ? `高危! 【${aPad.skillName}】上膛`
                        : isSurge
                          ? `${aPad.skillName} · ${snapshot.aiSurge}%`
                          : aPad.name}
                    </small>
                  </div>
                  <div className="pbs-avatar">
                    <CutoutImg src={aChar.portraitUrl} alt={aChar.name} />
                  </div>

                  {isSurge && (
                    <div className="pbs-surge-strip">
                      <i
                        className={`ai ${
                          snapshot.aiOverdriveArmed ? 'armed' : ''
                        }`}
                        style={{ width: `${snapshot.aiSurge}%` }}
                      />
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="pop-training-top-bar">
                <span className="pttb-label">
                  发球机训练馆 · {arenaCfg.name}
                </span>
                <div className="pttb-modes">
                  {FEED_MODES.map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      className={`pttb-pill ${
                        snapshot.feedMode === mode.id ? 'active' : ''
                      }`}
                      onClick={() => onSelectFeedMode(mode.id)}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 紧贴顶部计分板正下方且 100% 同宽齐平：左右双解说员实时滚动播报台 */}
            <div
              className="hud-commentary-subbar"
              aria-label="双解说员实时赛况与战术播报栏"
            >
              {/* 左栏：左解说员头像居左 + 上一拍击球判定与左侧动态滚动播报 */}
              <section className="hcs-side hcs-left">
                <div className="hcs-avatar-wrap left">
                  <div className="hcs-avatar-ring left">
                    <img
                      src={COMMENTATORS.left.avatarUrl}
                      alt={COMMENTATORS.left.name}
                      loading="eager"
                      decoding="async"
                      onError={handleImgLoadRetry}
                    />
                  </div>
                  <span className="hcs-name-tag left">
                    {COMMENTATORS.left.name}
                  </span>
                </div>

                <div className="hcs-body left">
                  <div className="hcs-meta-strip left">
                    {fb && m.phase !== 'point_over' ? (
                      <>
                        {fb.isParry && (
                          <span className="hcs-chip parry">⚡ 完美弹反</span>
                        )}
                        {fb.isTrickDive && (
                          <span className="hcs-chip dive">鱼跃救险</span>
                        )}
                        {fb.sweetSpotHit ? (
                          <span className="hcs-chip sweet">绿区甜点</span>
                        ) : (
                          fb.chargeRatio > 0.92 && (
                            <span className="hcs-chip warn">过蓄散射</span>
                          )
                        )}
                        <span className="hcs-chip shot">
                          {SHOT_LABEL[fb.shotType]}
                        </span>
                        {fb.speedMps > 0 && (
                          <span className="hcs-chip speed">
                            {(fb.speedMps * 3.6).toFixed(0)} km/h
                          </span>
                        )}
                        {fb.contactZone && fb.contactZone !== 'miss' && (
                          <span className="hcs-chip">
                            {ZONE_LABEL[fb.contactZone]} ·{' '}
                            {TIMING_LABEL[fb.timing]}
                          </span>
                        )}
                        {fb.landingLabel && (
                          <span className={`hcs-chip land-${fb.landingKind}`}>
                            {fb.landingLabel}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="hcs-chip">
                        {isCompetitive
                          ? m.phase === 'serve_ready'
                            ? '发球待命 · 脚下箭头瞄向对角有效区'
                            : `${COMMENTATORS.left.role} · 赛况实播`
                          : snapshot.statusBanner}
                      </span>
                    )}
                  </div>

                  <div className="hcs-ticker-box left" aria-live="polite">
                    {latestLeftEntry && (
                      <p
                        key={latestLeftEntry.id}
                        className={`hcs-ticker-line tone-${latestLeftEntry.tone}`}
                      >
                        {latestLeftEntry.tag && (
                          <em className="hcs-line-tag">{latestLeftEntry.tag}</em>
                        )}
                        <span>{latestLeftEntry.text}</span>
                      </p>
                    )}
                  </div>
                </div>
              </section>

              {/* 右栏：两跳规则/连拍/极速与右侧动态战术滚动点评 + 右解说员头像居右 */}
              <section className="hcs-side hcs-right">
                <div className="hcs-body right">
                  <div className="hcs-meta-strip right">
                    <span className="hcs-chip stat">
                      连拍 <strong>{snapshot.rallyCount}</strong>
                    </span>
                    <span className="hcs-chip stat">
                      极速 <strong>{snapshot.stats.maxBallSpeedKmh}</strong> km/h
                    </span>
                    {snapshot.beaconActive ? (
                      <span className="hcs-chip beacon">⚡ 破绽信标 · 跳扣!</span>
                    ) : snapshot.smashReady ? (
                      <span className="hcs-chip smash">高球可跳扣 [Space]</span>
                    ) : isCompetitive ? (
                      <span className="hcs-chip rule">
                        {TWO_BOUNCE_SHORT[m.twoBounceStage]}
                      </span>
                    ) : (
                      <span className="hcs-chip rule">
                        {COMMENTATORS.right.role} · 动作指导
                      </span>
                    )}
                  </div>

                  <div className="hcs-ticker-box right" aria-live="polite">
                    {latestRightEntry && (
                      <p
                        key={latestRightEntry.id}
                        className={`hcs-ticker-line tone-${latestRightEntry.tone}`}
                      >
                        {latestRightEntry.tag && (
                          <em className="hcs-line-tag">{latestRightEntry.tag}</em>
                        )}
                        <span>{latestRightEntry.text}</span>
                      </p>
                    )}
                  </div>
                </div>

                <div className="hcs-avatar-wrap right">
                  <div className="hcs-avatar-ring right">
                    <img
                      src={COMMENTATORS.right.avatarUrl}
                      alt={COMMENTATORS.right.name}
                      loading="eager"
                      decoding="async"
                      onError={handleImgLoadRetry}
                    />
                  </div>
                  <span className="hcs-name-tag right">
                    {COMMENTATORS.right.name}
                  </span>
                </div>
              </section>
            </div>
          </div>

          {/* 单球得分横幅（仅在 point_over 瞬间简洁浮现） */}
          {isCompetitive && m.phase === 'point_over' && m.lastPointWinner && (
            <div
              className={`pop-point-callout ${
                m.lastPointWinner === 'player' ? 'win' : 'lose'
              }`}
            >
              <strong>
                {m.lastPointWinner === 'player'
                  ? `${pChar.name} 拿下本分!`
                  : `${aChar.name} 拿下本分`}
              </strong>
              {m.lastPointWinner === 'player' &&
                snapshot.stats.currentStreak >= 2 && (
                  <span className="pop-sticker volt">
                    {snapshot.stats.currentStreak} 连击得分!
                  </span>
                )}
              {m.lastPointReason && <span>{m.lastPointReason}</span>}
            </div>
          )}
        </div>

        {/* 右上：训练快捷钮 + 静音 + 暂停 */}
        <div className="hud-corner-right">
          <div className="hud-quick-bar">
            {!isCompetitive && (
              <>
                <button
                  type="button"
                  className="hud-sub-pill"
                  onClick={onManualFeed}
                  title="发球机立即发球 [R]"
                >
                  <span>{touchControlsActive ? '出球' : '出球 R'}</span>
                </button>
                <button
                  type="button"
                  className="hud-sub-pill"
                  onClick={onServeReady}
                  title="进入玩家发球演练 [G]"
                >
                  <span>{touchControlsActive ? '发球' : '发球 G'}</span>
                </button>
              </>
            )}

            {touchControlsActive && (
              <button
                type="button"
                className="hud-mini-circle"
                onClick={onCycleCamera}
                title={`切换视角（${snapshot.cameraLabel}）`}
                aria-label="切换视角"
              >
                <CameraIcon size={15} />
              </button>
            )}

            <button
              type="button"
              className={`hud-mini-circle ${snapshot.muted ? 'muted' : ''}`}
              onClick={onToggleMute}
              title={snapshot.muted ? '恢复声音 [M]' : '静音开关 [M]'}
              aria-label={snapshot.muted ? '恢复赛场声音' : '赛场静音'}
            >
              <VolumeIcon size={15} muted={snapshot.muted} />
            </button>
            <button
              type="button"
              className="hud-pause-pill"
              onClick={onTogglePause}
              title="暂停菜单 [Esc]"
            >
              <span>暂停</span>
            </button>
          </div>
        </div>
      </header>

      {/* 手机双拇指触控虚拟手柄（仅在触控模式且未暂停/未弹结算时出现，零遮挡球场） */}
      {touchControlsActive &&
        onVirtualMove &&
        onVirtualButton &&
        onVirtualAction &&
        onVirtualAim &&
        onClearVirtualAim &&
        onClearVirtualInputs && (
          <MobileTouchControls
            visible={
              visible &&
              !snapshot.paused &&
              !statsOpen &&
              !labOpen &&
              !(isCompetitive && m.phase === 'match_over') &&
              snapshot.cinematic?.kind !== 'intro'
            }
            snapshot={snapshot}
            isLandscape={isMobileLandscape}
            onVirtualMove={onVirtualMove}
            onVirtualButton={onVirtualButton}
            onVirtualAction={onVirtualAction}
            onVirtualAim={onVirtualAim}
            onClearVirtualAim={onClearVirtualAim}
            onClearAll={onClearVirtualInputs}
            onCoachMoved={() => setCoachMoved(true)}
          />
        )}

      {/* 左下角：桌面版轻量化纯色大圆角「绝技聚能 / 冲刺体力与稳态」胶囊（触控模式下避让左摇杆） */}
      {!touchControlsActive && (
      <div
        className={`pop-reactor-hud ${
          snapshot.playerOverdriveArmed
            ? 'state-armed'
            : snapshot.playerSurge >= 100 && isSurge
              ? 'state-ready'
              : liveSweetSpot
                ? 'state-sweet'
                : ''
        }`}
        style={
          {
            '--hero-theme': pChar.palette.primaryHex,
          } as React.CSSProperties
        }
      >
        <div
          className="prh-paddle-orb"
          title={`${pChar.name} · 本命球拍【${pPad.name}】`}
        >
          <svg
            width="74"
            height="74"
            viewBox="0 0 74 74"
            className="prh-ring-svg"
            aria-hidden="true"
          >
            <circle
              cx="37"
              cy="37"
              r={ringR}
              fill="rgba(16, 36, 86, 0.88)"
              stroke="rgba(255, 255, 255, 0.34)"
              strokeWidth="4.5"
            />
            {isSurge && (
              <circle
                cx="37"
                cy="37"
                r={ringR}
                fill="none"
                stroke={
                  snapshot.playerOverdriveArmed
                    ? '#FF3B7F'
                    : snapshot.playerSurge >= 100
                      ? '#FFBE30'
                      : '#29B6FF'
                }
                strokeWidth="5.5"
                strokeLinecap="round"
                strokeDasharray={ringCirc}
                strokeDashoffset={surgeOffset}
                transform="rotate(-90 37 37)"
              />
            )}
          </svg>
          <CutoutImg
            src={pPad.portraitUrl}
            alt={pPad.name}
            className="prh-paddle-cutout"
          />
        </div>

        <div className="prh-bars-card">
          {isSurge && (
            <div className="prh-gauge-item">
              <div className="prh-gauge-head">
                <strong>{pPad.skillName}</strong>
                <em className="prh-surge-hint">
                  {snapshot.playerOverdriveArmed
                    ? '⚡ 已上膛 · 挥拍即发!'
                    : snapshot.playerSurge >= 100
                      ? '满能就绪 [按 F]'
                      : snapshot.playerFlowActive
                        ? '心流凝时 (0.38x)'
                        : `${snapshot.playerSurge}% · [按住 E 心流]`}
                </em>
              </div>
              <div className="candy-gauge-shell">
                <div
                  className={`candy-gauge-fill surge ${
                    snapshot.playerOverdriveArmed
                      ? 'armed'
                      : snapshot.playerSurge >= 100
                        ? 'full'
                        : ''
                  }`}
                  style={{ width: `${snapshot.playerSurge}%` }}
                />
              </div>
            </div>
          )}

          <div className="prh-gauge-item thin">
            <div className="prh-gauge-head">
              <span>
                {snapshot.phase === 'charging'
                  ? liveSweetSpot
                    ? '★ 地面箭头命中甜点绿区 [Q收拍]'
                    : '蓄力见脚下地面箭头 [Q收拍]'
                  : '冲刺体力 [Shift]'}
              </span>
              <strong>
                {staminaPct}% · 稳态 {stabilityPct}%
              </strong>
            </div>
            <div className="candy-gauge-shell small">
              <div
                className="candy-gauge-fill stamina"
                style={{ width: `${staminaPct}%` }}
              />
            </div>
          </div>
        </div>
      </div>
      )}

      {/* 右下角：桌面版轻量化可折叠出招锦囊 或 训练打卡单（触控模式下避让右手按键） */}
      {!touchControlsActive && (
      <div className={`pop-moveset-dock ${labOpen ? 'shift-for-lab' : ''}`}>
        {snapshot.gameMode === 'training' ? (
          <>
            <button
              type="button"
              className={`pop-playbook-toggle ${drillOpen ? 'open' : ''}`}
              onClick={() => setDrillOpen((v) => !v)}
            >
              <span>
                训练打卡单 ({completedDrillCount}/5) {drillOpen ? '▾' : '▴'}
              </span>
            </button>
            {drillOpen && (
              <div className="pop-playbook-card">
                <div className="ppc-head">
                  <strong>五步核心招式实操打卡</strong>
                  {completedDrillCount > 0 && (
                    <button
                      type="button"
                      className="ppc-reset"
                      onClick={() => {
                        drillResetFloorRef.current = snapshot.shotsAttempted;
                        setDrillDone({});
                      }}
                    >
                      重置
                    </button>
                  )}
                </div>
                {drillItems.map((item) => {
                  const done = Boolean(drillDone[item.key]);
                  return (
                    <div
                      key={item.key}
                      className={`ppc-drill-row ${done ? 'done' : ''}`}
                    >
                      <span className="ppc-check">{done ? '✓' : '·'}</span>
                      <span>{item.label}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <>
            <button
              type="button"
              className={`pop-playbook-toggle ${showHints ? 'open' : ''}`}
              onClick={() => setShowHints((v) => !v)}
            >
              <span>{showHints ? '收起出招锦囊 ▾' : '出招锦囊 ▴'}</span>
            </button>
            {showHints && (
              <div className="pop-playbook-card">
                <div className="ppc-tip-row">
                  <em>步法甜点</em>
                  <span>
                    脚下<strong>地面瞄准箭头</strong>含动态甜点绿区，站稳蓄力绿区更宽
                  </span>
                </div>
                <div className="ppc-tip-row">
                  <em>身法移动</em>
                  <span>
                    <strong>WASD</strong> 跑位 · <strong>Shift</strong> 冲刺 ·{' '}
                    <strong>Space</strong> 跳扣 · <strong>Shift+Space</strong>{' '}
                    鱼跃
                  </span>
                </div>
                <div className="ppc-tip-row">
                  <em>多维球路</em>
                  <span>
                    <strong>左键</strong> 平抽/跳扣 · <strong>右键短按</strong>{' '}
                    放短 · <strong>右键≥75%</strong> 高吊 · <strong>C键</strong>{' '}
                    侧旋
                  </span>
                </div>
                {isSurge && (
                  <div className="ppc-tip-row">
                    <em>破界超频</em>
                    <span>
                      <strong>按住 E</strong> 心流弹反 ·{' '}
                      <strong>满能按 F</strong> 释放本命球拍绝技
                    </span>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
      )}

      {/* 局内实时落点技术战报 [Tab] */}
      {statsOpen && !(isCompetitive && m.phase === 'match_over') && (
        <div className="pop-modal-backdrop">
          <div
            className="pop-sheet-modal wide"
            style={
              {
                '--panel-bg-tex': `url(${UI_TEXTURES.texPanelCodex})`,
              } as React.CSSProperties
            }
          >
            <header className="psm-header">
              <div>
                <h2>实时技术战报与落点热区图</h2>
                <small>
                  当前比分 {m.playerScore} : {m.aiScore} · 按 [Tab] 键随时开关
                </small>
              </div>
              <button
                type="button"
                className="toy-close-btn"
                onClick={onToggleStats}
              >
                ✕
              </button>
            </header>
            <div className="psm-body">
              <MatchReportView snapshot={snapshot} />
            </div>
            <footer className="psm-footer">
              <button
                type="button"
                className="toy-btn primary-giant"
                onClick={onToggleStats}
              >
                <strong>返回赛场</strong>
              </button>
            </footer>
          </div>
        </div>
      )}

      {/* 完赛荣耀领奖台盛典 */}
      {isCompetitive && m.phase === 'match_over' && (
        <PostMatchCeremony
          snapshot={snapshot}
          outcome={settlementOutcome}
          onRestartMatch={onRestartMatch}
          onAdvanceTournament={onAdvanceTournament}
          onStartNextTrial={onStartTrialMission}
          onReturnToCampaignOrHub={onReturnToCampaignOrHub}
          onOnlineRematch={onOnlineRematch}
          onReturnToOnlineLobby={onReturnToOnlineLobby}
          onHoverSound={onHoverSound}
        />
      )}

      {/* 战术暂停夹板菜单（已彻底移除「更换出战选手」按钮） */}
      {snapshot.paused &&
        !statsOpen &&
        !(isCompetitive && m.phase === 'match_over') && (
          <div className="pop-modal-backdrop">
            <div
              className="pop-pause-clipboard"
              style={
                {
                  '--panel-bg-tex': `url(${UI_TEXTURES.texPanelCodex})`,
                } as React.CSSProperties
              }
            >
              <section
                className="ppc-match-side is-textured-pause"
                style={
                  {
                    '--pause-arena-tex': `url(${getArenaBannerUrl(snapshot.arenaTheme)})`,
                  } as React.CSSProperties
                }
              >
                <div className="ppc-arena-photo-strip" aria-hidden="true">
                  <img
                    src={getArenaBannerUrl(snapshot.arenaTheme)}
                    alt=""
                    onError={handleImgLoadRetry}
                  />
                  <span className="ppc-arena-badge">{arenaCfg.name}</span>
                </div>
                <span className="pop-sticker cobalt">
                  {MODE_SHORT_LABEL[snapshot.gameMode]} · 赛场暂停
                </span>
                <h2>
                  {snapshot.pauseReason === 'blur'
                    ? '窗口切换自动暂停'
                    : '战术暂停 · 场边休息站'}
                </h2>

                {isCompetitive ? (
                  <>
                    <div className="ppc-vs-banner">
                      <div className="ppc-fighter">
                        <CutoutImg src={pChar.portraitUrl} alt={pChar.name} />
                        <strong>{pChar.name}</strong>
                      </div>
                      <span className="ppc-score-pill">
                        {m.playerScore} : {m.aiScore}
                      </span>
                      <div className="ppc-fighter">
                        <CutoutImg src={aChar.portraitUrl} alt={aChar.name} />
                        <strong>{aChar.name}</strong>
                      </div>
                    </div>

                    {isSurge && (
                      <div className="cwt-counter-tip">
                        <span>
                          <ShieldIcon size={12} /> 对手【{aPad.skillName}】破招备忘
                        </span>
                        <p>{aPad.counterTip}</p>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <p className="ppc-train-note">
                      当前位于【{arenaCfg.name}】发球机训练馆，可随时切换 3D 体育馆背景或发球节奏。
                    </p>
                    <div className="ppc-train-quick-pills">
                      <button
                        type="button"
                        className="pdp-chip outline"
                        onClick={onCycleArena}
                      >
                        切换场地：{arenaCfg.name} ↻
                      </button>
                      {DIFFICULTIES.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className={`pdp-chip ${
                            snapshot.difficulty === d.id ? 'active' : ''
                          }`}
                          onClick={() => onSelectDifficulty(d.id)}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </section>

              <nav className="ppc-commands" aria-label="暂停菜单">
                <button
                  type="button"
                  className="ppc-cmd-btn primary"
                  onClick={onResume}
                  onMouseEnter={onHoverSound}
                >
                  <BoltIcon size={17} />
                  <span>继续比赛</span>
                  <em>ESC</em>
                </button>

                <div className="ppc-cmd-group" role="group" aria-label="视听与查看">
                  <button
                    type="button"
                    className="ppc-cmd-btn"
                    onClick={onToggleStats}
                    onMouseEnter={onHoverSound}
                  >
                    <span>查看落点热区战报</span>
                    <em>TAB</em>
                  </button>
                  <button
                    type="button"
                    className="ppc-cmd-btn"
                    onClick={onCycleCamera}
                    onMouseEnter={onHoverSound}
                  >
                    <CameraIcon size={15} />
                    <span>切换机位（{snapshot.cameraLabel}）</span>
                    <em>V</em>
                  </button>
                  <button
                    type="button"
                    className="ppc-cmd-btn"
                    onClick={onOpenSettings}
                    onMouseEnter={onHoverSound}
                  >
                    <GearIcon size={15} />
                    <span>系统设置</span>
                  </button>
                  {!isCompetitive && (
                    <button
                      type="button"
                      className="ppc-cmd-btn"
                      onClick={() => {
                        onResume();
                        onToggleLab();
                      }}
                      onMouseEnter={onHoverSound}
                    >
                      <CubeIcon size={15} />
                      <span>3D 模型工坊 & 物理台</span>
                      <em>L</em>
                    </button>
                  )}
                </div>

                <div
                  className="ppc-cmd-group session-group"
                  role="group"
                  aria-label="对局管理"
                >
                  {isOnlinePvp ? (
                    <button
                      type="button"
                      className="ppc-cmd-btn"
                      onClick={onReturnToOnlineLobby ?? onReturnToMainHub}
                      onMouseEnter={onHoverSound}
                    >
                      <span>返回联机房间</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="ppc-cmd-btn"
                      onClick={onRestartMatch}
                      onMouseEnter={onHoverSound}
                    >
                      <span>
                        {isCompetitive ? '重新开始本局' : '重新发球练习'}
                      </span>
                      <em>R</em>
                    </button>
                  )}
                  <button
                    type="button"
                    className="ppc-cmd-btn coral-exit"
                    onClick={onReturnToMainHub}
                    onMouseEnter={onHoverSound}
                  >
                    <span>返回模式大厅</span>
                  </button>
                </div>
              </nav>
            </div>
          </div>
        )}
      {/* V7 赛点与多拍胶着高潮边缘光晕 */}
      <div
        className={`hud-climax-vignette ${
          snapshot.isMatchPoint
            ? 'is-match-point'
            : snapshot.rallyCount >= 6
              ? 'is-hot-rally'
              : ''
        }`}
        aria-hidden="true"
      />

      {/* V7 赛点徽章与实时多拍火热连击徽章 */}
      {(snapshot.isMatchPoint || snapshot.rallyCount >= 4) &&
        !snapshot.paused &&
        m.phase !== 'match_over' && (
          <div className="hud-climax-banner" aria-live="polite">
            {snapshot.isMatchPoint && (
              <span className="hud-matchpoint-pill">赛点决胜分</span>
            )}
            {snapshot.rallyCount >= 4 && (
              <span
                className={`hud-rally-fire-pill ${
                  snapshot.rallyCount >= 6 ? 'is-blazing' : ''
                }`}
              >
                {snapshot.rallyCount} 连拍火热对攻
              </span>
            )}
          </div>
        )}

      {/* V7 角色开大招慢动作特写动漫演出遮罩 */}
      {snapshot.cinematic?.kind === 'ultimate' && (
        <div
          className="hud-ult-cutin"
          style={
            {
              '--ult-color': snapshot.cinematic.accentHex ?? '#ff6b24',
              '--ult-accent': '#ffbe30',
            } as React.CSSProperties
          }
          aria-live="assertive"
        >
          <div className="hud-ult-speedlines" aria-hidden="true" />
          <div className="hud-ult-band">
            <span className="hud-ult-kicker">
              {snapshot.cinematic.actorName ?? pChar.name} · 破界绝技觉醒
            </span>
            <h2 className="hud-ult-title">
              {snapshot.cinematic.skillName ?? pPad.skillName}
            </h2>
          </div>
        </div>
      )}

      {/* V7 赛前入场仪式与关键得分/夺冠庆祝电影横幅 */}
      {(snapshot.cinematic?.kind === 'intro' ||
        snapshot.cinematic?.kind === 'celebration') &&
        !snapshot.paused && (
          <div className="hud-cinematic-banner" aria-live="polite">
            <div
              className={`hud-cinema-card ${
                snapshot.cinematic.kind === 'celebration' ? 'is-celebrate' : ''
              }`}
            >
              <span className="hud-cinema-kicker">
                {snapshot.cinematic.kind === 'intro'
                  ? `${snapshot.cinematic.actorName ?? arenaCfg.name} · 赛前入场`
                  : `${snapshot.cinematic.actorName ?? pChar.name} · 赛场欢呼`}
              </span>
              <div className="hud-cinema-headline">
                {snapshot.cinematic.headline ?? '精彩对决开启'}
              </div>
            </div>
            {snapshot.cinematic.kind === 'intro' && onSkipCinematic && (
              <button
                type="button"
                className="hud-cinema-skip-btn"
                onClick={onSkipCinematic}
              >
                {touchControlsActive
                  ? '轻触跳过入场'
                  : '点击或按任意键跳过入场'}
              </button>
            )}
          </div>
        )}

      {/* V7 高燃打击感瞬时艺术字飘字 */}
      {hitCallout && !snapshot.paused && (
        <div
          key={hitCallout.id}
          className={`hud-hit-callout kind-${hitCallout.kind}`}
          aria-hidden="true"
        >
          <span className="hud-hit-callout-main">{hitCallout.text}</span>
        </div>
      )}

      {/* V7 首局十秒无痛交互微引导（完成三步自动消失） */}
      {!coachDismissed &&
        !snapshot.paused &&
        m.phase !== 'match_over' &&
        snapshot.cinematic?.kind !== 'intro' && (
          <div className="hud-micro-coach" role="status">
            <span className={`hud-coach-step ${coachMoved ? 'is-done' : ''}`}>
              {coachMoved ? '✓' : '1'}{' '}
              {touchControlsActive ? '左摇杆跑位' : '方向键跑位'}
            </span>
            <span className={`hud-coach-step ${coachCharged ? 'is-done' : ''}`}>
              {coachCharged ? '✓' : '2'}{' '}
              {touchControlsActive ? '按住抽扣拖动瞄准' : '长按左键蓄力绿区'}
            </span>
            <span className={`hud-coach-step ${coachHit ? 'is-done' : ''}`}>
              {coachHit ? '✓' : '3'}{' '}
              {touchControlsActive ? '绿区松手出拍' : '松手出拍击球'}
            </span>
            <button
              type="button"
              className="hud-coach-close"
              onClick={() => {
                setCoachDismissed(true);
                try {
                  window.localStorage?.setItem('paddle_shift_v7_coach_done', '1');
                } catch {
                  // ignore
                }
              }}
              title="关闭引导"
              aria-label="关闭引导"
            >
              ✕
            </button>
          </div>
        )}
    </div>
  );
};
