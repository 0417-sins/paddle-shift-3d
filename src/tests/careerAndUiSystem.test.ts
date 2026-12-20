import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SoundEngine } from '../audio/soundEngine';
import { DEFAULT_PHYSICS_CONFIG } from '../config/physicsConfig';
import {
  CHARACTER_IDS,
  CHARACTER_ROSTER,
  CORE_PADDLES,
  CORE_PADDLE_IDS,
  MASTERS_ROBOT_IDS,
  PLAYABLE_CHARACTER_IDS,
} from '../config/rosterConfig';
import { DEFAULT_CHARGE_CONFIG } from '../config/shotConfig';
import {
  ACHIEVEMENT_DEFS,
  computeLevelInfo,
  createDefaultCareerProfile,
  evaluateMatchGrade,
  evaluateTrialStars,
  getTotalTrialStars,
  loadCareerProfile,
  loadUserSettings,
  resetCareerProfile,
  saveCareerProfile,
  saveUserSettings,
  settleMatchCareer,
} from '../career/careerSystem';
import { GRAND_PRIX_TEMPLATE, TournamentManager } from '../modes/campaignModes';
import { CameraController } from '../render/cameraController';
import { getArenaTextureBundle } from '../render/proceduralCourtTextures';
import { HudSnapshot } from '../types/gameTypes';
import { CharacterSelectScreen } from '../ui/CharacterSelectScreen';
import { CodexAcademyScreen } from '../ui/CodexAcademyScreen';
import {
  COMMENTATORS,
  advanceCommentaryState,
  createInitialCommentaryState,
} from '../ui/commentaryEngine';
import { GlobalTopBar } from '../ui/GlobalTopBar';
import { HudOverlay } from '../ui/HudOverlay';
import { MainHub } from '../ui/MainHub';
import { PhysicsLabDrawer } from '../ui/PhysicsLabDrawer';
import { MatchReportView, PostMatchCeremony } from '../ui/PostMatchCeremony';
import { SettingsModal } from '../ui/SettingsModal';
import { TitleScreen } from '../ui/TitleScreen';
import { TournamentHub } from '../ui/TournamentHub';
import { TrialsTowerHub } from '../ui/TrialsTowerHub';
import { PickleballSvg } from '../ui/UiIcons';
import {
  getArenaBannerUrl,
  getMedalEmblemUrl,
  preloadUiTextures,
  UI_TEXTURES,
} from '../ui/uiTextureAssets';
import { VsLoadingSplash } from '../ui/VsLoadingSplash';

function makeBaseSnapshot(overrides?: Partial<HudSnapshot>): HudSnapshot {
  return {
    gameMode: 'tournament',
    campaignKind: 'masters',
    ruleVariant: 'surge',
    difficulty: 'normal',
    arenaTheme: 'sunshine_coast',
    dynamicCourtEnabled: true,
    playerCharId: 'momo',
    playerPaddleId: 'cream_bubble',
    aiCharId: 'huohuo',
    aiPaddleId: 'flame_pop',
    paused: false,
    pauseReason: 'manual',
    muted: false,
    feedMode: 'drive',
    cameraLabel: '竞技高位视角',
    phase: 'idle',
    chargeButton: null,
    chargeRatio: 0,
    footworkStability: 1,
    stamina: 100,
    isSprinting: false,
    smashReady: false,
    beaconActive: false,
    playerSurge: 100,
    playerFlowActive: false,
    playerOverdriveArmed: false,
    playerGuard: 3,
    aiSurge: 40,
    aiOverdriveArmed: false,
    aiGuard: 2,
    windSpeedX: 0,
    rallyCount: 6,
    bestRally: 14,
    shotsAttempted: 20,
    shotsInCourt: 19,
    ballSpeedMps: 24,
    ballHeightM: 0.9,
    ballSpinRad: 35,
    fps: 120,
    physicsStepMs: 0.4,
    lastFeedback: null,
    statusBanner: '比赛进行中',
    match: {
      scoringMode: 'rally',
      playerScore: 11,
      aiScore: 0,
      server: 'player',
      serviceSideLabel: '右侧偶数区',
      phase: 'match_over',
      twoBounceStage: 'open_volley',
      lastPointReason: '破界绝技直接得分',
      lastPointWinner: 'player',
      matchWinner: 'player',
      ralliesPlayed: 11,
    },
    stats: {
      maxBallSpeedKmh: 96,
      winnersByShot: {
        drive: 2,
        dink: 1,
        lob: 0,
        smash: 3,
        serve: 1,
        curve: 2,
        overdrive: 2,
      },
      playerUnforcedErrors: 0,
      aiErrors: 0,
      currentStreak: 11,
      landingMarks: [{ x: 1.1, z: -4.2, kind: 'good', shotType: 'overdrive' }],
    },
    tournament: {
      active: false,
      campaignKind: 'masters',
      currentRound: 0,
      championWon: false,
      eliminated: false,
      rounds: GRAND_PRIX_TEMPLATE.map((r) => ({ ...r, completed: false })),
    },
    trial: null,
    ...overrides,
  };
}

describe('生涯荣誉系统、镜头环场巡礼、UI音效与全界面体系验证', () => {
  it('computeLevelInfo 正确处理负数边界、五阶竞技段位晋升阈值与 99 级封顶', () => {
    const lvNeg = computeLevelInfo(-120);
    expect(lvNeg.level).toBe(1);
    expect(lvNeg.currentLevelXp).toBe(0);
    expect(lvNeg.rank.id).toBe('rookie');

    expect(computeLevelInfo(320).rank.id).toBe('rising');
    expect(computeLevelInfo(850).rank.id).toBe('ace');
    expect(computeLevelInfo(1650).rank.id).toBe('master');
    const legend = computeLevelInfo(2800);
    expect(legend.rank.id).toBe('legend');
    expect(legend.nextRank).toBeNull();

    const maxCap = computeLevelInfo(9_999_999);
    expect(maxCap.level).toBe(99);
    expect(maxCap.progressPct).toBe(100);
  });

  it('evaluateMatchGrade 与 evaluateTrialStars 在零封大胜、惜败失误及试炼三星条件下准确分级', () => {
    const dominantSnap = makeBaseSnapshot({ difficulty: 'hard' });
    expect(evaluateMatchGrade(dominantSnap)).toBe('SSS');

    const lossSnap = makeBaseSnapshot({
      shotsAttempted: 12,
      shotsInCourt: 4,
      match: {
        ...dominantSnap.match,
        playerScore: 2,
        aiScore: 11,
        matchWinner: 'ai',
      },
      stats: {
        ...dominantSnap.stats,
        winnersByShot: {
          drive: 0,
          dink: 0,
          lob: 0,
          smash: 0,
          serve: 0,
          curve: 0,
          overdrive: 0,
        },
        playerUnforcedErrors: 8,
      },
    });
    expect(evaluateMatchGrade(lossSnap)).toBe('B');

    // 未完成试炼 -> 0 星
    const failedTrial = makeBaseSnapshot({
      gameMode: 'trials',
      trial: {
        missionId: 1,
        title: '试炼一',
        objectiveText: '目标',
        progress: 2,
        target: 3,
        completed: false,
        failed: true,
      },
    });
    expect(evaluateTrialStars(failedTrial)).toBe(0);

    // 勉强过关（失分多且上台率低） -> 1 星
    const oneStarTrial = makeBaseSnapshot({
      gameMode: 'trials',
      shotsAttempted: 10,
      shotsInCourt: 5,
      match: { ...dominantSnap.match, playerScore: 3, aiScore: 4 },
      stats: {
        ...dominantSnap.stats,
        winnersByShot: {
          drive: 1,
          dink: 0,
          lob: 0,
          smash: 0,
          serve: 0,
          curve: 0,
          overdrive: 0,
        },
        playerUnforcedErrors: 4,
      },
      trial: {
        missionId: 1,
        title: '试炼一',
        objectiveText: '目标',
        progress: 3,
        target: 3,
        completed: true,
        failed: false,
      },
    });
    expect(evaluateTrialStars(oneStarTrial)).toBe(1);

    // 零失分满贯过关 -> 3 星
    const threeStarTrial = makeBaseSnapshot({
      gameMode: 'trials',
      trial: {
        missionId: 1,
        title: '试炼一',
        objectiveText: '目标',
        progress: 3,
        target: 3,
        completed: true,
        failed: false,
      },
    });
    expect(evaluateTrialStars(threeStarTrial)).toBe(3);
  });

  it('settleMatchCareer 保持原存档不可变，准确解锁多项成就、称号、大师杯双冠与试炼星级增量记录', () => {
    const initial = createDefaultCareerProfile();
    const frozenTitles = [...initial.unlockedTitles];

    const snap1 = makeBaseSnapshot({ difficulty: 'hard' });
    const res1 = settleMatchCareer(initial, snap1, 1700000000000);

    // 验证不污染输入对象
    expect(initial.matchesPlayed).toBe(0);
    expect(initial.unlockedTitles).toEqual(frozenTitles);

    // 验证首局大胜解锁了多项成就与对应称号
    expect(res1.grade).toBe('SSS');
    expect(res1.xpGained).toBeGreaterThan(400);
    expect(res1.updatedProfile.matchesPlayed).toBe(1);
    expect(res1.updatedProfile.matchesWon).toBe(1);
    const unlockedIds = res1.newlyUnlockedAchievements.map((a) => a.id);
    expect(unlockedIds).toContain('first_match');
    expect(unlockedIds).toContain('first_win');
    expect(unlockedIds).toContain('shutout_win');
    expect(unlockedIds).toContain('hard_victor');
    expect(unlockedIds).toContain('speed_85');
    expect(unlockedIds).toContain('rally_12');
    expect(unlockedIds).toContain('overdrive_slayer');
    expect(unlockedIds).toContain('curve_artist');
    expect(unlockedIds).toContain('smash_king');
    expect(unlockedIds).toContain('precision_sniper');
    expect(unlockedIds).toContain('grade_sss');

    // 再次用相同战果结算：已解锁成就不应重复触发
    const resRepeat = settleMatchCareer(
      res1.updatedProfile,
      snap1,
      1700000005000,
    );
    expect(resRepeat.newlyUnlockedAchievements.length).toBe(0);

    // 模拟两位不同角色夺得大师杯总冠军 -> 解锁 dual_crown
    const champSnapA = makeBaseSnapshot({
      gameMode: 'tournament',
      campaignKind: 'masters',
      playerCharId: 'momo',
      tournament: {
        active: true,
        campaignKind: 'masters',
        currentRound: 3,
        championWon: true,
        eliminated: false,
        rounds: GRAND_PRIX_TEMPLATE.map((r) => ({ ...r, completed: true })),
      },
    });
    const afterChampA = settleMatchCareer(
      resRepeat.updatedProfile,
      champSnapA,
    ).updatedProfile;
    expect(afterChampA.cupChampionships).toBe(1);
    expect(afterChampA.unlockedAchievements.cup_champion).toBeTruthy();
    expect(afterChampA.unlockedAchievements.dual_crown).toBeUndefined();

    const champSnapB = makeBaseSnapshot({
      ...champSnapA,
      playerCharId: 'huohuo',
    });
    const resChampB = settleMatchCareer(afterChampA, champSnapB);
    expect(resChampB.updatedProfile.cupChampionships).toBe(2);
    expect(resChampB.updatedProfile.unlockedAchievements.dual_crown).toBeTruthy();

    // 模拟试炼塔星级高分保留（先拿 2 星，再拿 1 星不降级，再拿 3 星仅发 +1★ 增量）
    const trial2Star = makeBaseSnapshot({
      gameMode: 'trials',
      shotsAttempted: 10,
      shotsInCourt: 7,
      match: { ...snap1.match, playerScore: 3, aiScore: 2 },
      stats: {
        ...snap1.stats,
        winnersByShot: {
          drive: 1,
          dink: 0,
          lob: 0,
          smash: 0,
          serve: 0,
          curve: 0,
          overdrive: 0,
        },
        playerUnforcedErrors: 3,
      },
      trial: {
        missionId: 2,
        title: '试炼二',
        objectiveText: '目标',
        progress: 3,
        target: 3,
        completed: true,
        failed: false,
      },
    });
    const rT2 = settleMatchCareer(resChampB.updatedProfile, trial2Star);
    expect(rT2.trialStarsEarned).toBe(2);
    expect(rT2.isNewTrialStarRecord).toBe(true);
    expect(rT2.updatedProfile.trialStars[2]).toBe(2);

    const trial1Star = makeBaseSnapshot({
      ...trial2Star,
      shotsInCourt: 4,
      match: { ...snap1.match, playerScore: 3, aiScore: 4 },
    });
    const rT1 = settleMatchCareer(rT2.updatedProfile, trial1Star);
    expect(rT1.trialStarsEarned).toBe(1);
    expect(rT1.isNewTrialStarRecord).toBe(false);
    expect(rT1.updatedProfile.trialStars[2]).toBe(2);
    expect(getTotalTrialStars(rT1.updatedProfile)).toBe(2);
  });

  it('localStorage 读写在异常/越界数据下具备完备容错与裁剪保护', () => {
    const store: Record<string, string> = {};
    const mockWindow = {
      localStorage: {
        getItem: (k: string) => store[k] ?? null,
        setItem: (k: string, v: string) => {
          store[k] = v;
        },
      },
    };
    const prevWin = (globalThis as unknown as { window?: unknown }).window;
    (globalThis as unknown as { window: unknown }).window = mockWindow;

    try {
      store.paddle_shift_career_v2 = '{corrupted_json';
      expect(loadCareerProfile().playerName).toBe('破界挑战者');

      store.paddle_shift_settings_v1 = JSON.stringify({
        masterVolume: 4.5,
        bgmVolume: -2,
        bgmEnabled: false,
      });
      const loadedSettings = loadUserSettings();
      expect(loadedSettings.masterVolume).toBe(1);
      expect(loadedSettings.bgmVolume).toBe(0);
      expect(loadedSettings.bgmEnabled).toBe(false);

      const p = createDefaultCareerProfile();
      p.totalXp = 640;
      saveCareerProfile(p);
      expect(loadCareerProfile().totalXp).toBe(640);

      saveUserSettings(loadedSettings);
      expect(loadUserSettings().bgmEnabled).toBe(false);

      const reset = resetCareerProfile();
      expect(reset.totalXp).toBe(0);
      expect(loadCareerProfile().totalXp).toBe(0);
    } finally {
      if (prevWin === undefined) {
        delete (globalThis as unknown as { window?: unknown }).window;
      } else {
        (globalThis as unknown as { window: unknown }).window = prevWin;
      }
    }
  });

  it('CameraController 环场巡礼运镜切换、SoundEngine 菜单音效与 TournamentManager 败北重试均精确可靠', () => {
    const cam = new CameraController(16 / 9);
    const matchPos = cam.camera.position.clone();
    expect(cam.getShowcaseMode()).toBe('off');

    cam.setShowcaseMode('orbit');
    cam.update(0.5);
    expect(cam.camera.position.distanceTo(matchPos)).toBeGreaterThan(1.0);

    cam.setShowcaseMode('arena_pan');
    cam.update(0.4);
    expect(cam.getShowcaseMode()).toBe('arena_pan');

    // 切回对局瞬间精确归位至竞技预设坐标
    cam.setShowcaseMode('off');
    expect(cam.camera.position.distanceTo(matchPos)).toBeLessThan(1e-6);

    // 关闭震屏开关立即消除残余抖动
    cam.triggerShake(0.2, 0.3);
    cam.update(0.04);
    expect(cam.camera.position.distanceTo(matchPos)).toBeGreaterThan(0.005);
    cam.setShakeEnabled(false);
    expect(cam.camera.position.distanceTo(matchPos)).toBeLessThan(1e-6);

    // SoundEngine 新增 UI 微交互音效与音量边界测试
    const snd = new SoundEngine();
    snd.setMasterVolume(2.5);
    expect(snd.getMasterVolume()).toBe(1);
    snd.setMasterVolume(-0.4);
    expect(snd.getMasterVolume()).toBe(0);
    expect(() => {
      snd.setBgmEnabled(true);
      snd.setBgmVolume(0.5);
      snd.setUiSfxEnabled(true);
      snd.setMenuBgmActive(true);
      snd.playUiHover();
      snd.playUiClick();
      snd.playUiBack();
      snd.playTitleStart();
      snd.playVsClash();
      snd.playAchievementUnlock();
      snd.setMenuBgmActive(false);
      snd.dispose();
    }).not.toThrow();

    // TournamentManager 淘汰后重试当前轮次恢复正常活跃状态
    const tour = new TournamentManager();
    tour.startTournament();
    expect(tour.onMatchFinished(true)).toBe('next_round');
    tour.advanceToNextRound();
    expect(tour.onMatchFinished(false)).toBe('eliminated');
    expect(tour.getSnapshot().eliminated).toBe(true);

    const retried = tour.retryCurrentRound();
    expect(retried.roundIndex).toBe(1);
    expect(tour.getSnapshot().eliminated).toBe(false);
    expect(tour.getSnapshot().rounds[0].completed).toBe(true);
    expect(tour.getSnapshot().rounds[1].completed).toBe(false);
  });

  it('全套极简 Q 版多层级界面与弹窗组件均可零异常静态渲染，严禁瑶音、严禁自选机器人与局内换选手', () => {
    const career = createDefaultCareerProfile();
    const snap = makeBaseSnapshot({
      paused: true,
      match: {
        ...makeBaseSnapshot().match,
        phase: 'serve_ready',
        playerScore: 10,
        aiScore: 9,
        matchWinner: null,
      },
    });
    const settled = settleMatchCareer(career, makeBaseSnapshot());
    const noop = (): void => {};

    // 1. 第 1 层极简开场屏：仅游戏名、专属可爱徽章与「开始游戏」，绝无人物图与多余底部小字
    const titleHtml = renderToStaticMarkup(
      React.createElement(TitleScreen, {
        career,
        muted: false,
        modalOpen: true,
        onStartGame: noop,
        onOpenSettings: noop,
        onToggleMute: noop,
      }),
    );
    expect(titleHtml).toContain('is-minimal-title');
    expect(titleHtml).toContain('title_emblem.png');
    expect(titleHtml).toContain('破界匹克球');
    expect(titleHtml).toContain('开始游戏');
    expect(titleHtml).not.toContain('char_');
    expect(titleHtml).not.toContain('第一赛季');
    expect(titleHtml).not.toContain('SEASON 01');

    // 2. 第 2 层精简 4 入口模式大厅：破界大师杯 / 世界巡回赛 / 试炼与训练 / 图鉴，彻底删除快速开战与自由 1V1
    const hubHtml = renderToStaticMarkup(
      React.createElement(MainHub, {
        muted: false,
        hasActiveMatch: true,
        onResumeActiveMatch: noop,
        onOpenMasters: noop,
        onOpenWorldTour: noop,
        onOpenTrainingHub: noop,
        onOpenCodex: noop,
        onOpenSettings: noop,
        onToggleMute: noop,
      }),
    );
    expect(hubHtml).toContain('hub-four-card-stage');
    expect(hubHtml).toContain('mode_masters.png');
    expect(hubHtml).toContain('mode_world_tour.png');
    expect(hubHtml).toContain('mode_training.png');
    expect(hubHtml).toContain('mode_codex.png');
    expect(hubHtml).toContain('破界大师杯');
    expect(hubHtml).toContain('世界巡回赛');
    expect(hubHtml).toContain('试炼与训练');
    expect(hubHtml).toContain('图鉴');
    expect(hubHtml).not.toContain('快速开战');
    expect(hubHtml).not.toContain('直接开球');
    expect(hubHtml).not.toContain('bento-card');
    expect(hubHtml).not.toContain('center-capsule-dock');

    // 3. 第 3 层巡回赛大厅：大师杯 4 站全机器 BOSS；世界巡回赛 4 站纯非机器人全明星
    const mastersHubHtml = renderToStaticMarkup(
      React.createElement(TournamentHub, {
        campaignKind: 'masters',
        snapshot: snap,
        career: settled.updatedProfile,
        hasActiveMatch: false,
        onResumeActiveMatch: noop,
        onBack: noop,
        onProceedToCharSelect: noop,
        onContinueActiveCampaign: noop,
        onOpenSettings: noop,
        onToggleMute: noop,
      }),
    );
    expect(mastersHubHtml).toContain('kind-masters');
    expect(mastersHubHtml).toContain('tex_panel_masters.png');
    expect(mastersHubHtml).toContain('零号·白星');
    expect(mastersHubHtml).toContain('翠影·疾风号');
    expect(mastersHubHtml).toContain('星冕·薇拉');
    expect(mastersHubHtml).toContain('曜星·V型');
    expect(mastersHubHtml.indexOf('零号·白星')).toBeLessThan(
      mastersHubHtml.indexOf('翠影·疾风号'),
    );
    expect(mastersHubHtml).toContain('炽阳红土大满贯馆');
    expect(mastersHubHtml).toContain('选择出战英雄');

    const worldTourHubHtml = renderToStaticMarkup(
      React.createElement(TournamentHub, {
        campaignKind: 'world_tour',
        snapshot: snap,
        career: settled.updatedProfile,
        hasActiveMatch: false,
        onResumeActiveMatch: noop,
        onBack: noop,
        onProceedToCharSelect: noop,
        onContinueActiveCampaign: noop,
        onOpenSettings: noop,
        onToggleMute: noop,
      }),
    );
    expect(worldTourHubHtml).toContain('kind-world-tour');
    expect(worldTourHubHtml).toContain('tex_panel_tour.png');
    expect(worldTourHubHtml).toContain('世界巡回赛');
    expect(worldTourHubHtml).toContain('泡泡海獭');
    expect(worldTourHubHtml).toContain('团团熊猫');
    expect(worldTourHubHtml).toContain('炽阳红土大满贯馆');
    expect(worldTourHubHtml).not.toContain('翠影·疾风号');
    expect(worldTourHubHtml).not.toContain('零号·白星');
    expect(worldTourHubHtml).not.toContain('星冕·薇拉');
    expect(worldTourHubHtml).not.toContain('曜星·V型');

    // 4. 第 3 层试炼与训练页：同时支持「专项战术试炼（5 关）」与「发球机自由练（5 球路）」，先选内容再选英雄
    const trialsTabHtml = renderToStaticMarkup(
      React.createElement(TrialsTowerHub, {
        snapshot: snap,
        career: settled.updatedProfile,
        initialTab: 'trials',
        initialMissionId: 3,
        hasActiveMatch: false,
        onResumeActiveMatch: noop,
        onBack: noop,
        onProceedToCharSelect: noop,
        onOpenSettings: noop,
        onToggleMute: noop,
      }),
    );
    expect(trialsTabHtml).toContain('training-hub-stage');
    expect(trialsTabHtml).toContain('tfc-hero-col');
    expect(trialsTabHtml).toContain('tfc-venue-preview');
    expect(trialsTabHtml).toContain('专项战术试炼');
    expect(trialsTabHtml).toContain('发球机自由练');
    expect(trialsTabHtml).toContain('选择出战英雄');

    const machineTabHtml = renderToStaticMarkup(
      React.createElement(TrialsTowerHub, {
        snapshot: snap,
        career: settled.updatedProfile,
        initialTab: 'machine',
        initialFeedMode: 'heavy',
        hasActiveMatch: false,
        onResumeActiveMatch: noop,
        onBack: noop,
        onProceedToCharSelect: noop,
        onOpenSettings: noop,
        onToggleMute: noop,
      }),
    );
    expect(machineTabHtml).toContain('tfc-machine-visual');
    expect(machineTabHtml).toContain('tfc-param-pills');
    expect(machineTabHtml).toContain('mode_training.png');
    expect(machineTabHtml).toContain('底线抽球');
    expect(machineTabHtml).toContain('网前轻吊');
    expect(machineTabHtml).toContain('高球扣杀');
    expect(machineTabHtml).toContain('重炮弹反');
    expect(machineTabHtml).toContain('综合随机');

    // 5. 第 4 层独立选英雄页：仅展示 6 位非机器人全明星，强行传入机器人也会安全回退至糯米团
    const charSelectHtml = renderToStaticMarkup(
      React.createElement(CharacterSelectScreen, {
        snapshot: makeBaseSnapshot({ playerCharId: 'bot_kaka' }),
        career: settled.updatedProfile,
        flow: { mode: 'world_tour', ruleVariant: 'classic', campaignKind: 'world_tour' },
        hasActiveMatch: false,
        onResumeActiveMatch: noop,
        onBack: noop,
        onSelectPlayerCharacter: noop,
        onChangeArena: noop,
        onChangeScoringMode: noop,
        onChangeDifficulty: noop,
        onLaunchMatch: noop,
        onOpenSettings: noop,
        onToggleMute: noop,
      }),
    );
    const tileMatches = charSelectHtml.match(/class="cs-hero-tile/g) ?? [];
    expect(tileMatches).toHaveLength(6);
    expect(charSelectHtml).toContain('cs-tile-img');
    expect(charSelectHtml).not.toContain('cs-tile-avatar');
    for (const pid of PLAYABLE_CHARACTER_IDS) {
      expect(charSelectHtml).toContain(CHARACTER_ROSTER[pid].name);
    }
    for (const botId of MASTERS_ROBOT_IDS) {
      expect(charSelectHtml).not.toContain(CHARACTER_ROSTER[botId].name);
    }
    expect(charSelectHtml).toContain('出战开球');

    // 6. VS 斜切加载页：精准斜切 polygon(56% -> 44%) + 全高 SVG 斜线贴合 + vs_badge.png
    const vsHtml = renderToStaticMarkup(
      React.createElement(VsLoadingSplash, {
        context: {
          stageHeading: '破界大师杯 · 总决赛',
          playerCharId: 'mantou',
          aiCharId: 'bot_kaka',
          arenaId: 'crimson_arena',
          difficulty: 'hard',
          ruleVariant: 'surge',
        },
        onFinish: noop,
      }),
    );
    expect(vsHtml).toContain('is-tunnel-walkout');
    expect(vsHtml).toContain('tunnel-canvas-host');
    expect(vsHtml).toContain('tunnel-matchup-strip');
    expect(vsHtml).toContain('球员通道进场中');
    expect(vsHtml).toContain('arena_crimson.png');
    expect(vsHtml).toContain('团团熊猫');
    expect(vsHtml).toContain('曜星·V型');
    expect(vsHtml).toContain('大师杯 BOSS');

    // 7. 统一「图鉴」页：4 大分页融合选手/球拍（含 4 机器 BOSS 标注）、四大体育馆、战术手册与选手执照 18 勋章
    const codexHeroesHtml = renderToStaticMarkup(
      React.createElement(CodexAcademyScreen, {
        snapshot: snap,
        career: settled.updatedProfile,
        initialTab: 'heroes',
        hasActiveMatch: false,
        onResumeActiveMatch: noop,
        onBack: noop,
        onLaunchPracticeWithHero: noop,
        onUpdateAvatar: noop,
        onUpdateTitle: noop,
        onOpenSettings: noop,
        onToggleMute: noop,
      }),
    );
    expect(codexHeroesHtml).toContain('图鉴');
    expect(codexHeroesHtml).toContain('tex_panel_codex.png');
    expect(codexHeroesHtml).toContain('boss-only-badge');
    expect(codexHeroesHtml).toContain('大师杯专属 BOSS');
    expect(codexHeroesHtml).toContain('翠影·疾风号');
    expect(codexHeroesHtml).toContain('零号·白星');
    expect(codexHeroesHtml).toContain('星冕·薇拉');
    expect(codexHeroesHtml).toContain('曜星·V型');

    const codexArenasHtml = renderToStaticMarkup(
      React.createElement(CodexAcademyScreen, {
        snapshot: snap,
        career: settled.updatedProfile,
        initialTab: 'arenas',
        hasActiveMatch: false,
        onResumeActiveMatch: noop,
        onBack: noop,
        onLaunchPracticeWithHero: noop,
        onUpdateAvatar: noop,
        onUpdateTitle: noop,
        onOpenSettings: noop,
        onToggleMute: noop,
      }),
    );
    expect(codexArenasHtml).toContain('四大体育馆');
    expect(codexArenasHtml).toContain('world-arenas-quad');
    expect(codexArenasHtml).toContain('arena_sunshine.png');
    expect(codexArenasHtml).toContain('arena_bamboo.png');
    expect(codexArenasHtml).toContain('arena_crimson.png');
    expect(codexArenasHtml).toContain('arena_cyber.png');

    const codexAcademyHtml = renderToStaticMarkup(
      React.createElement(CodexAcademyScreen, {
        snapshot: snap,
        career: settled.updatedProfile,
        initialTab: 'academy',
        hasActiveMatch: false,
        onResumeActiveMatch: noop,
        onBack: noop,
        onLaunchPracticeWithHero: noop,
        onUpdateAvatar: noop,
        onUpdateTitle: noop,
        onOpenSettings: noop,
        onToggleMute: noop,
      }),
    );
    expect(codexAcademyHtml).toContain('地面瞄准箭头');

    const codexLicenseHtml = renderToStaticMarkup(
      React.createElement(CodexAcademyScreen, {
        snapshot: snap,
        career: settled.updatedProfile,
        initialTab: 'license',
        hasActiveMatch: false,
        onResumeActiveMatch: noop,
        onBack: noop,
        onLaunchPracticeWithHero: noop,
        onUpdateAvatar: noop,
        onUpdateTitle: noop,
        onOpenSettings: noop,
        onToggleMute: noop,
      }),
    );
    expect(codexLicenseHtml).toContain('emblem_medal_legendary.png');
    expect(codexLicenseHtml).toContain('emblem_medal_epic.png');
    expect(codexLicenseHtml).toContain('emblem_medal_rare.png');
    expect((codexLicenseHtml.match(/emt-core-glyph/g) ?? []).length).toBe(18);

    // 8. 局内 HUD：放大积分条 + 紧贴其正下方的左右双解说员滚动栏（.hud-commentary-subbar），底部恢复轻量通透，彻底无「换选手」
    const hudHtml = renderToStaticMarkup(
      React.createElement(HudOverlay, {
        visible: true,
        snapshot: snap,
        settlementOutcome: settled,
        toastAchievements: [ACHIEVEMENT_DEFS[0]],
        showAnnouncementCallouts: true,
        labOpen: false,
        statsOpen: false,
        onReturnToMainHub: noop,
        onReturnToCampaignOrHub: noop,
        onOpenSettings: noop,
        onToggleStats: noop,
        onCycleArena: noop,
        onSelectDifficulty: noop,
        onSelectFeedMode: noop,
        onManualFeed: noop,
        onServeReady: noop,
        onRestartMatch: noop,
        onAdvanceTournament: noop,
        onStartTrialMission: noop,
        onCycleCamera: noop,
        onToggleLab: noop,
        onToggleMute: noop,
        onResume: noop,
        onTogglePause: noop,
      }),
    );
    expect(hudHtml).toContain('hud-center-broadcast');
    expect(hudHtml).toContain('hud-broadcast-stack');
    expect(hudHtml).toContain('tex_scoreboard_bg.png');
    expect(hudHtml).toContain('tex_commentary_bg.png');
    expect(hudHtml).toContain('pop-broadcast-scorebug is-enlarged');
    expect(hudHtml).toContain('hud-commentary-subbar');
    expect(hudHtml).toContain('hcs-side hcs-left');
    expect(hudHtml).toContain('hcs-side hcs-right');
    expect(hudHtml).toContain('commentator_left.png');
    expect(hudHtml).toContain('commentator_right.png');
    expect(hudHtml).toContain('团子主播');
    expect(hudHtml).toContain('糯米分析官');
    expect(hudHtml).toContain('pop-reactor-hud');
    expect(hudHtml).toContain('pop-moveset-dock');
    expect(hudHtml).not.toContain('hud-bottom-broadcast-row');
    expect(hudHtml).not.toContain('commentator-desk');
    // 严格校验布局顺序：计分板与双解说栏同置于顶部等宽 .hud-broadcast-stack 内，位于底部胶囊之前！
    const stackIdx = hudHtml.indexOf('hud-broadcast-stack');
    const scorebugIdx = hudHtml.indexOf('pop-broadcast-scorebug is-enlarged');
    const subbarIdx = hudHtml.indexOf('hud-commentary-subbar');
    const topbarEndIdx = hudHtml.indexOf('</header>');
    const reactorIdx = hudHtml.indexOf('pop-reactor-hud');
    expect(stackIdx).toBeGreaterThan(-1);
    expect(scorebugIdx).toBeGreaterThan(stackIdx);
    expect(subbarIdx).toBeGreaterThan(scorebugIdx);
    expect(subbarIdx).toBeLessThan(topbarEndIdx);
    expect(reactorIdx).toBeGreaterThan(topbarEndIdx);
    expect(hudHtml).toContain('决胜赛点');
    expect(hudHtml).not.toContain('换选手');
    expect(hudHtml).not.toContain('更换出战选手');
    expect(hudHtml).not.toContain('MATCH POINT');

    const ceremonyHtml = renderToStaticMarkup(
      React.createElement(PostMatchCeremony, {
        snapshot: makeBaseSnapshot(),
        outcome: settled,
        onRestartMatch: noop,
        onAdvanceTournament: noop,
        onStartNextTrial: noop,
        onReturnToCampaignOrHub: noop,
      }),
    );
    const settingsHtml = renderToStaticMarkup(
      React.createElement(SettingsModal, {
        open: true,
        muted: false,
        cameraLabel: '竞技高位视角',
        settings: loadUserSettings(),
        labOptions: {
          showTrajectories: false,
          showLandingGuide: true,
          showReachRing: false,
        },
        onUpdateSettings: noop,
        onUpdateLabOptions: noop,
        onToggleMute: noop,
        onCycleCamera: noop,
        onOpenLabDrawer: noop,
        onResetCareerData: noop,
        onClose: noop,
      }),
    );
    expect(settingsHtml).toContain('two-col-grid');
    expect(settingsHtml).not.toContain('CONSOLE PREFERENCES');

    const combinedHtml = [
      titleHtml,
      hubHtml,
      mastersHubHtml,
      worldTourHubHtml,
      trialsTabHtml,
      machineTabHtml,
      charSelectHtml,
      vsHtml,
      codexHeroesHtml,
      codexArenasHtml,
      codexAcademyHtml,
      codexLicenseHtml,
      hudHtml,
      ceremonyHtml,
      settingsHtml,
    ].join('\n');
    expect(combinedHtml).toContain('破界匹克球');
    expect(combinedHtml).not.toContain('瑶音');
    expect(combinedHtml).not.toContain('狂热');
  });

  it('极简顶栏、双解说员实时赛况滚动引擎、边界容错、平分播报与大师杯领奖台渲染稳健', () => {
    const career = createDefaultCareerProfile();
    const noop = (): void => {};

    // 1. 验证 40 孔匹克球矢量徽标与极简全局顶栏（彻底无旧版中央 6 频道导航栏）
    const ballSvg = renderToStaticMarkup(
      React.createElement(PickleballSvg, { size: 32 }),
    );
    expect(ballSvg).toContain('pickleball-toy-svg');

    const topBarHub = renderToStaticMarkup(
      React.createElement(GlobalTopBar, {
        currentSection: '模式大厅',
        canGoBack: false,
        muted: false,
        onOpenSettings: noop,
        onToggleMute: noop,
      }),
    );
    expect(topBarHub).toContain('pop-minimal-topbar');
    expect(topBarHub).toContain('topbar-hub-brand');
    expect(topBarHub).not.toContain('center-capsule-dock');
    expect(topBarHub).not.toContain('topbar-back-pill');

    const topBarSub = renderToStaticMarkup(
      React.createElement(GlobalTopBar, {
        currentSection: '图鉴',
        canGoBack: true,
        backLabel: '返回大厅',
        onBack: noop,
        hasActiveMatch: true,
        onResumeActiveMatch: noop,
        muted: true,
        onOpenSettings: noop,
        onToggleMute: noop,
      }),
    );
    expect(topBarSub).toContain('topbar-back-pill');
    expect(topBarSub).toContain('topbar-page-title');
    expect(topBarSub).toContain('回到赛场');

    // 2. 双解说员实时滚动播报引擎（commentaryEngine.ts）覆盖开场、甜点/绝技/弹反、多拍、得分、赛点与起立欢呼获胜
    expect(COMMENTATORS.left.name).toBe('团子主播');
    expect(COMMENTATORS.left.avatarUrl).toBe('/textures/qstyle/commentator_left.png');
    expect(COMMENTATORS.right.name).toBe('糯米分析官');
    expect(COMMENTATORS.right.avatarUrl).toBe('/textures/qstyle/commentator_right.png');

    const basePlaySnap = makeBaseSnapshot({
      shotsAttempted: 0,
      rallyCount: 0,
      playerSurge: 40,
      aiSurge: 50,
      aiOverdriveArmed: false,
      match: {
        ...makeBaseSnapshot().match,
        phase: 'serve_ready',
        playerScore: 0,
        aiScore: 0,
        matchWinner: null,
        lastPointWinner: null,
        lastPointReason: null,
      },
    });
    let feedState = createInitialCommentaryState(basePlaySnap);
    expect(feedState.leftFeed.length).toBeGreaterThanOrEqual(1);
    expect(feedState.rightFeed.length).toBeGreaterThanOrEqual(1);
    const initialNextId = feedState.nextId;

    // 推进至发球待命 + 破界绝技挥拍 + 8 拍拉锯 + 对手绝技上膛预警
    feedState = advanceCommentaryState(feedState, {
      ...basePlaySnap,
      shotsAttempted: 1,
      rallyCount: 8,
      aiOverdriveArmed: true,
      lastFeedback: {
        timing: 'PERFECT',
        shotType: 'overdrive',
        speedMps: 27,
        isScramble: false,
        sweetSpotHit: true,
        chargeRatio: 0.64,
        landingLabel: '有效深区',
        landingKind: 'good',
      },
      match: {
        ...basePlaySnap.match,
        phase: 'in_play',
        twoBounceStage: 'open_volley',
      },
    });
    expect(feedState.nextId).toBeGreaterThan(initialNextId);
    expect(feedState.leftFeed.some((e) => e.tag === '绝技' || e.tag === '拉锯')).toBe(true);
    expect(feedState.rightFeed.some((e) => e.tag === '预警')).toBe(true);

    // 推进至玩家单球得分（厨房区犯规对手丢分 / 玩家得分）与整局获胜
    feedState = advanceCommentaryState(feedState, {
      ...basePlaySnap,
      shotsAttempted: 2,
      match: {
        ...basePlaySnap.match,
        phase: 'point_over',
        playerScore: 10,
        aiScore: 8,
        lastPointWinner: 'player',
        lastPointReason: '甜点斜线制胜',
      },
    });
    expect(feedState.leftFeed.some((e) => e.tag === '得分')).toBe(true);

    feedState = advanceCommentaryState(feedState, {
      ...basePlaySnap,
      shotsAttempted: 3,
      match: {
        ...basePlaySnap.match,
        phase: 'match_over',
        playerScore: 11,
        aiScore: 8,
        matchWinner: 'player',
      },
    });
    expect(feedState.leftFeed.some((e) => e.tone === 'victory' && e.text.includes('起立欢呼'))).toBe(true);
    expect(feedState.rightFeed.some((e) => e.tone === 'victory')).toBe(true);
    // 队列长度严格限幅防止无限膨胀
    expect(feedState.leftFeed.length).toBeLessThanOrEqual(4);
    expect(feedState.rightFeed.length).toBeLessThanOrEqual(4);

    // 3. 验证零挥拍边界 (shotsAttempted = 0) 下技术战报不出现 NaN，以及开关隐藏态返回空串
    const zeroShotSnap = makeBaseSnapshot({
      shotsAttempted: 0,
      shotsInCourt: 0,
      stats: {
        maxBallSpeedKmh: 0,
        winnersByShot: {
          drive: 0,
          dink: 0,
          lob: 0,
          smash: 0,
          serve: 0,
          curve: 0,
          overdrive: 0,
        },
        playerUnforcedErrors: 0,
        aiErrors: 0,
        currentStreak: 0,
        landingMarks: [],
      },
    });
    const zeroReportHtml = renderToStaticMarkup(
      React.createElement(MatchReportView, { snapshot: zeroShotSnap }),
    );
    expect(zeroReportHtml).toContain('0%');
    expect(zeroReportHtml).not.toContain('NaN');

    expect(
      renderToStaticMarkup(
        React.createElement(SettingsModal, {
          open: false,
          muted: false,
          cameraLabel: '竞技高位视角',
          settings: loadUserSettings(),
          labOptions: {
            showTrajectories: false,
            showLandingGuide: true,
            showReachRing: false,
          },
          onUpdateSettings: noop,
          onUpdateLabOptions: noop,
          onToggleMute: noop,
          onCycleCamera: noop,
          onOpenLabDrawer: noop,
          onResetCareerData: noop,
          onClose: noop,
        }),
      ),
    ).toBe('');

    expect(
      renderToStaticMarkup(
        React.createElement(PhysicsLabDrawer, {
          open: false,
          snapshot: zeroShotSnap,
          physicsConfig: DEFAULT_PHYSICS_CONFIG,
          chargeConfig: DEFAULT_CHARGE_CONFIG,
          labOptions: {
            showTrajectories: true,
            showLandingGuide: true,
            showReachRing: true,
          },
          modelNames: {
            player: '默认',
            playerPaddle: '默认',
            ai: '默认',
            aiPaddle: '默认',
            umpire: '默认',
            chair: '默认',
            machine: '默认',
            bench: '默认',
            parasol: '默认',
            tree: '默认',
          },
          customModelScale: 1,
          hoverFlags: { player: false, ai: false },
          onToggleHover: noop,
          onChangeModelScale: noop,
          onUploadModel: async () => {},
          onRotateModel: noop,
          onResetModels: noop,
          onUpdatePhysics: noop,
          onUpdateCharge: noop,
          onUpdateLabOptions: noop,
          onReset: noop,
          onClose: noop,
        }),
      ),
    ).toBe('');

    // 4. 验证训练馆 HUD、平分决胜播报、物理实验室打开态及大师杯领奖台结算分支
    const trainingSnap = makeBaseSnapshot({
      gameMode: 'training',
      paused: false,
    });
    const trainingHudHtml = renderToStaticMarkup(
      React.createElement(HudOverlay, {
        visible: true,
        snapshot: trainingSnap,
        settlementOutcome: null,
        toastAchievements: [],
        showAnnouncementCallouts: true,
        labOpen: true,
        statsOpen: false,
        onReturnToMainHub: noop,
        onReturnToCampaignOrHub: noop,
        onOpenSettings: noop,
        onToggleStats: noop,
        onCycleArena: noop,
        onSelectDifficulty: noop,
        onSelectFeedMode: noop,
        onManualFeed: noop,
        onServeReady: noop,
        onRestartMatch: noop,
        onAdvanceTournament: noop,
        onStartTrialMission: noop,
        onCycleCamera: noop,
        onToggleLab: noop,
        onToggleMute: noop,
        onResume: noop,
        onTogglePause: noop,
      }),
    );
    expect(trainingHudHtml).toContain('训练打卡单 (0/5)');
    expect(trainingHudHtml).toContain('hud-commentary-subbar');
    expect(trainingHudHtml).toContain('shift-for-lab');

    const deuceSnap = makeBaseSnapshot({
      paused: false,
      match: {
        ...makeBaseSnapshot().match,
        phase: 'in_play',
        playerScore: 10,
        aiScore: 10,
        matchWinner: null,
      },
    });
    const deuceHudHtml = renderToStaticMarkup(
      React.createElement(HudOverlay, {
        visible: true,
        snapshot: deuceSnap,
        settlementOutcome: null,
        toastAchievements: [],
        showAnnouncementCallouts: true,
        labOpen: false,
        statsOpen: false,
        onReturnToMainHub: noop,
        onReturnToCampaignOrHub: noop,
        onOpenSettings: noop,
        onToggleStats: noop,
        onCycleArena: noop,
        onSelectDifficulty: noop,
        onSelectFeedMode: noop,
        onManualFeed: noop,
        onServeReady: noop,
        onRestartMatch: noop,
        onAdvanceTournament: noop,
        onStartTrialMission: noop,
        onCycleCamera: noop,
        onToggleLab: noop,
        onToggleMute: noop,
        onResume: noop,
        onTogglePause: noop,
      }),
    );
    expect(deuceHudHtml).toContain('平分决胜');
    expect(deuceHudHtml).not.toContain('DEUCE');

    const labOpenHtml = renderToStaticMarkup(
      React.createElement(PhysicsLabDrawer, {
        open: true,
        snapshot: makeBaseSnapshot(),
        physicsConfig: DEFAULT_PHYSICS_CONFIG,
        chargeConfig: DEFAULT_CHARGE_CONFIG,
        labOptions: {
          showTrajectories: true,
          showLandingGuide: true,
          showReachRing: true,
        },
        modelNames: {
          player: '默认',
          playerPaddle: '默认',
          ai: '默认',
          aiPaddle: '默认',
          umpire: '默认',
          chair: '默认',
          machine: '默认',
          bench: '默认',
          parasol: '默认',
          tree: '默认',
        },
        customModelScale: 1,
        hoverFlags: { player: false, ai: false },
        onToggleHover: noop,
        onChangeModelScale: noop,
        onUploadModel: async () => {},
        onRotateModel: noop,
        onResetModels: noop,
        onUpdatePhysics: noop,
        onUpdateCharge: noop,
        onUpdateLabOptions: noop,
        onReset: noop,
        onClose: noop,
      }),
    );
    expect(labOpenHtml).toContain('3D 模型装入 (10)');
    expect(labOpenHtml).toContain('气动物理与辅助线');

    const podiumSnap = makeBaseSnapshot({
      gameMode: 'tournament',
      campaignKind: 'masters',
      tournament: {
        active: true,
        campaignKind: 'masters',
        currentRound: 3,
        championWon: true,
        eliminated: false,
        rounds: GRAND_PRIX_TEMPLATE.map((r) => ({ ...r, completed: true })),
      },
    });
    const podiumHtml = renderToStaticMarkup(
      React.createElement(PostMatchCeremony, {
        snapshot: podiumSnap,
        outcome: settleMatchCareer(career, podiumSnap),
        onRestartMatch: noop,
        onAdvanceTournament: noop,
        onStartNextTrial: noop,
        onReturnToCampaignOrHub: noop,
      }),
    );
    expect(podiumHtml).toContain('podium-view');
    expect(podiumHtml).toContain('champion-glow');
    expect(podiumHtml).toContain('pcc-hero-img');
    expect(podiumHtml).toContain('开启新一届大师杯');
  });

  it('大师杯 3D 领奖台特写机位切换精确归位，且多成就解锁吐司具备叠放上限与完赛防遮挡保护', () => {
    const cam = new CameraController(16 / 9);
    const matchPos = cam.camera.position.clone();
    const matchFov = cam.camera.fov;

    cam.setShowcaseMode('podium');
    cam.update(0.25);
    expect(cam.getShowcaseMode()).toBe('podium');
    expect(cam.camera.fov).toBe(40);
    expect(cam.camera.position.distanceTo(matchPos)).toBeGreaterThan(2.0);

    cam.setShowcaseMode('off');
    expect(cam.camera.fov).toBe(matchFov);
    expect(cam.camera.position.distanceTo(matchPos)).toBeLessThan(1e-6);

    const noop = (): void => {};
    const career = createDefaultCareerProfile();
    const settled = settleMatchCareer(career, makeBaseSnapshot());
    const fiveMedals = ACHIEVEMENT_DEFS.slice(0, 5);

    // 对局进行中触发多项成就：最多叠放 2 张详情吐司 + 折叠计数条
    const inPlaySnap = makeBaseSnapshot({
      paused: false,
      match: {
        ...makeBaseSnapshot().match,
        phase: 'in_play',
        playerScore: 8,
        aiScore: 4,
        matchWinner: null,
      },
    });
    const inPlayHud = renderToStaticMarkup(
      React.createElement(HudOverlay, {
        visible: true,
        snapshot: inPlaySnap,
        settlementOutcome: null,
        toastAchievements: fiveMedals,
        showAnnouncementCallouts: true,
        labOpen: false,
        statsOpen: false,
        onReturnToMainHub: noop,
        onReturnToCampaignOrHub: noop,
        onOpenSettings: noop,
        onToggleStats: noop,
        onCycleArena: noop,
        onSelectDifficulty: noop,
        onSelectFeedMode: noop,
        onManualFeed: noop,
        onServeReady: noop,
        onRestartMatch: noop,
        onAdvanceTournament: noop,
        onStartTrialMission: noop,
        onCycleCamera: noop,
        onToggleLab: noop,
        onToggleMute: noop,
        onResume: noop,
        onTogglePause: noop,
      }),
    );
    expect(inPlayHud).toContain('pop-medal-toast-more');
    expect(inPlayHud).toContain('另有 3 枚新勋章已收入图鉴执照');

    // 完赛结算盛典已呈现全量成就清单时，自动收起右上悬浮吐司栈避免遮挡结算按钮
    const matchOverHud = renderToStaticMarkup(
      React.createElement(HudOverlay, {
        visible: true,
        snapshot: makeBaseSnapshot(),
        settlementOutcome: settled,
        toastAchievements: fiveMedals,
        showAnnouncementCallouts: true,
        labOpen: false,
        statsOpen: false,
        onReturnToMainHub: noop,
        onReturnToCampaignOrHub: noop,
        onOpenSettings: noop,
        onToggleStats: noop,
        onCycleArena: noop,
        onSelectDifficulty: noop,
        onSelectFeedMode: noop,
        onManualFeed: noop,
        onServeReady: noop,
        onRestartMatch: noop,
        onAdvanceTournament: noop,
        onStartTrialMission: noop,
        onCycleCamera: noop,
        onToggleLab: noop,
        onToggleMute: noop,
        onResume: noop,
        onTogglePause: noop,
      }),
    );
    expect(matchOverHud).toContain('pop-ceremony-card');
    expect(matchOverHud).not.toContain('pop-toast-stack');
  });

  it('全套 39 张高饱和 3D 盲盒 PNG 贴图注册完备（含 4 场馆与 6 转播/面板底纹）且无 DOM 下 3D 贴图安全降级', () => {
    const coreQstyleUrls = [
      UI_TEXTURES.titleEmblem,
      UI_TEXTURES.vsBadge,
      UI_TEXTURES.pedestalCute,
      UI_TEXTURES.modeMasters,
      UI_TEXTURES.modeWorldTour,
      UI_TEXTURES.modeTraining,
      UI_TEXTURES.modeCodex,
      UI_TEXTURES.commentatorLeft,
      UI_TEXTURES.commentatorRight,
      UI_TEXTURES.arenaSunshine,
      UI_TEXTURES.arenaBamboo,
      UI_TEXTURES.arenaCrimson,
      UI_TEXTURES.arenaCyber,
      UI_TEXTURES.texScoreboardBg,
      UI_TEXTURES.texCommentaryBg,
      UI_TEXTURES.texPanelMasters,
      UI_TEXTURES.texPanelTour,
      UI_TEXTURES.texPanelTraining,
      UI_TEXTURES.texPanelCodex,
    ];
    expect(new Set(coreQstyleUrls).size).toBe(19);
    for (const relUrl of coreQstyleUrls) {
      expect(relUrl.startsWith('/textures/qstyle/')).toBe(true);
      expect(relUrl.endsWith('.png')).toBe(true);
    }

    // 核验全部 39 张（19 UI/场馆/底纹 + 10 角色 + 10 球拍）贴图注册路径无重名、全落于 /textures/qstyle/*.png
    const all39RelUrls = [
      ...coreQstyleUrls,
      ...CHARACTER_IDS.map((cid) => CHARACTER_ROSTER[cid].portraitUrl),
      ...CORE_PADDLE_IDS.map((pid) => CORE_PADDLES[pid].portraitUrl),
    ];
    expect(all39RelUrls).toHaveLength(39);
    expect(new Set(all39RelUrls).size).toBe(39);
    for (const relUrl of all39RelUrls) {
      expect(relUrl.startsWith('/textures/qstyle/')).toBe(true);
      expect(relUrl.endsWith('.png')).toBe(true);
    }

    expect(getArenaBannerUrl('sunshine_coast')).toBe('/textures/qstyle/arena_sunshine.png');
    expect(getArenaBannerUrl('bamboo_courtyard')).toBe('/textures/qstyle/arena_bamboo.png');
    expect(getArenaBannerUrl('crimson_arena')).toBe('/textures/qstyle/arena_crimson.png');
    expect(getArenaBannerUrl('cyber_rooftop')).toBe('/textures/qstyle/arena_cyber.png');
    expect(getMedalEmblemUrl('legendary')).toContain('emblem_medal_legendary.png');
    expect(getMedalEmblemUrl('epic')).toContain('emblem_medal_epic.png');
    expect(getMedalEmblemUrl('rare')).toContain('emblem_medal_rare.png');
    expect(() => preloadUiTextures()).not.toThrow();

    // 验证无 DOM Node 测试环境下 3D 球场 PBR/天穹贴图生成器安全优雅降级
    const headlessBundle = getArenaTextureBundle('sunshine_coast');
    expect(headlessBundle).toBeNull();
  });
});
