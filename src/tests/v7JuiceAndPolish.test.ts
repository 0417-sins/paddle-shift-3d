import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

async function loadNodeFsPath(): Promise<{
  fs: { existsSync(p: string): boolean; statSync(p: string): { size: number } };
  path: { resolve(...segs: string[]): string; join(...segs: string[]): string };
  cwd: string;
}> {
  const fsSpec = ['node', 'fs'].join(':');
  const pathSpec = ['node', 'path'].join(':');
  const fsMod = (await import(/* @vite-ignore */ fsSpec)) as unknown as {
    existsSync(p: string): boolean;
    statSync(p: string): { size: number };
  };
  const pathMod = (await import(/* @vite-ignore */ pathSpec)) as unknown as {
    resolve(...segs: string[]): string;
    join(...segs: string[]): string;
  };
  const proc = (globalThis as unknown as { process?: { cwd(): string } }).process;
  return { fs: fsMod, path: pathMod, cwd: proc?.cwd() ?? '.' };
}
import { AiController } from '../ai/aiController';
import { SoundEngine } from '../audio/soundEngine';
import { getDifficultyProfile } from '../config/difficultyConfig';
import { DEFAULT_PHYSICS_CONFIG } from '../config/physicsConfig';
import { createIdleBallState } from '../physics/ballPhysics';
import {
  createInitialAiState,
  createInitialPlayerState,
} from '../player/playerController';
import { CameraController } from '../render/cameraController';
import { EffectsRenderer, getShotTrailStyle } from '../render/effectsRenderer';
import {
  TUNNEL_RUN_CADENCE,
  buildTunnelRunPoseTarget,
} from '../render/tennisPoseSolver';
import { computeShotLaunch, isSmashEligible } from '../shot/shotSystem';
import { HudSnapshot } from '../types/gameTypes';
import { HudOverlay } from '../ui/HudOverlay';
import { MainHub } from '../ui/MainHub';
import { MatchReportView } from '../ui/PostMatchCeremony';
import { TitleScreen } from '../ui/TitleScreen';
import { VsLoadingSplash } from '../ui/VsLoadingSplash';

function makeHudSnapshot(overrides: Partial<HudSnapshot> = {}): HudSnapshot {
  return {
    gameMode: 'tournament',
    campaignKind: 'masters',
    ruleVariant: 'surge',
    difficulty: 'normal',
    arenaTheme: 'sunshine_coast',
    dynamicCourtEnabled: true,
    playerCharId: 'momo',
    playerPaddleId: 'cream_bubble',
    aiCharId: 'bot_bobo',
    aiPaddleId: 'cloud_core',
    paused: false,
    pauseReason: null,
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
    aiSurge: 20,
    aiOverdriveArmed: false,
    aiGuard: 3,
    windSpeedX: 0,
    rallyCount: 7,
    bestRally: 9,
    shotsAttempted: 16,
    shotsInCourt: 14,
    ballSpeedMps: 19,
    ballHeightM: 1.1,
    ballSpinRad: 12,
    fps: 60,
    physicsStepMs: 1.2,
    lastFeedback: null,
    statusBanner: '测试对局',
    isMatchPoint: true,
    cinematic: {
      kind: 'ultimate',
      actorName: '糯米团',
      skillName: '冰霜滑滑球',
      accentHex: '#00C8FF',
    },
    match: {
      scoringMode: 'rally',
      playerScore: 10,
      aiScore: 8,
      server: 'player',
      serviceSideLabel: '右侧偶数区',
      phase: 'in_play',
      twoBounceStage: 'open_volley',
      lastPointReason: null,
      lastPointWinner: null,
      matchWinner: null,
      ralliesPlayed: 18,
    },
    stats: {
      maxBallSpeedKmh: 94,
      winnersByShot: {
        drive: 3,
        dink: 1,
        lob: 1,
        smash: 2,
        serve: 1,
        curve: 1,
        overdrive: 2,
      },
      playerUnforcedErrors: 2,
      aiErrors: 4,
      currentStreak: 3,
      landingMarks: [],
    },
    tournament: {
      active: true,
      campaignKind: 'masters',
      currentRound: 0,
      championWon: false,
      eliminated: false,
      rounds: [],
    },
    trial: null,
    ...overrides,
  };
}

describe('V7 全面优化：轻量化资源、电影运镜、特效声景与商业级界面回归', () => {
  it('双字重精简圆体 WOFF 与二级界面四大模式贴图均已完成大幅瘦身', async () => {
    const { fs, path, cwd } = await loadNodeFsPath();
    const pub = path.resolve(cwd, 'public');
    const medFont = path.join(pub, 'fonts', 'GameRound-Medium.woff');
    const heavyFont = path.join(pub, 'fonts', 'GameRound-Heavy.woff');
    expect(fs.existsSync(medFont)).toBe(true);
    expect(fs.existsSync(heavyFont)).toBe(true);
    expect(fs.statSync(medFont).size).toBeLessThan(650 * 1024);
    expect(fs.statSync(heavyFont).size).toBeLessThan(650 * 1024);

    for (const file of [
      'mode_masters.png',
      'mode_world_tour.png',
      'mode_training.png',
      'mode_codex.png',
    ]) {
      const p = path.join(pub, 'textures', 'qstyle', file);
      expect(fs.existsSync(p)).toBe(true);
      expect(fs.statSync(p).size).toBeLessThan(200 * 1024);
    }
  });

  it('电影级运镜（入场/大招特写/得分庆祝）与冲击缩放结束后精确回正且零朝向漂移', () => {
    const cam = new CameraController(16 / 9);
    const basePos = cam.camera.position.clone();
    const baseFov = cam.camera.fov;
    const baseBasis = cam.getBasisXZ();

    // 1. 大招拉近特写运镜
    cam.triggerUltimateCutIn({ x: 0.5, y: 0, z: 5.5 }, true, 0.8);
    expect(cam.isCinematicActive()).toBe(true);
    expect(cam.getCinematicKind()).toBe('ultimate');
    cam.update(0.35);
    expect(cam.camera.fov).toBeLessThan(baseFov);
    // 水平基向量在演出期间仍严格锁定基准，绝不漂移
    expect(cam.getBasisXZ().forwardXZ.z).toBeCloseTo(baseBasis.forwardXZ.z, 5);
    cam.update(0.6);
    expect(cam.isCinematicActive()).toBe(false);
    expect(cam.camera.position.distanceTo(basePos)).toBeLessThan(1e-5);
    expect(cam.camera.fov).toBeCloseTo(baseFov, 5);

    // 2. 赛前入场可随时一键跳过并精确回正
    cam.triggerMatchIntro({ x: 0, y: 0, z: 6 }, { x: 0, y: 0, z: -6 }, 2.0);
    cam.update(0.4);
    cam.cancelCinematic();
    expect(cam.isCinematicActive()).toBe(false);
    expect(cam.camera.position.distanceTo(basePos)).toBeLessThan(1e-5);

    // 3. 冲击缩放微倾结束后精确回正
    cam.triggerPunch(3.5, 0.025, 0.25);
    cam.update(0.08);
    expect(cam.camera.fov).toBeLessThan(baseFov);
    cam.update(0.3);
    expect(cam.camera.fov).toBeCloseTo(baseFov, 5);
    expect(cam.camera.up.y).toBeCloseTo(1, 5);
  });

  it('3D 特效渲染器（空气冲击波/大招光柱/庆典礼花）与四馆动态配乐安全无报错', () => {
    const scene = new THREE.Scene();
    const fx = new EffectsRenderer(scene);
    fx.setTrailStyle('#FF2E93', 0.34);
    fx.pushBallPos({ x: 0, y: 1, z: 3 }, true);
    fx.pushBallPos({ x: 0.2, y: 1.2, z: 2.2 }, true);
    fx.spawnHitBurst({ x: 0, y: 1, z: 3 }, '#FF7B24', 1.8);
    fx.triggerUltimateAura({ x: 0, y: 0, z: 5 }, '#00C8FF', 0.9);
    fx.spawnCelebrationFireworks({ x: 0, y: 0, z: 5 }, true);
    for (let i = 0; i < 15; i += 1) {
      fx.update(0.1);
    }

    const sound = new SoundEngine();
    for (const arena of [
      'sunshine_coast',
      'bamboo_courtyard',
      'crimson_arena',
      'cyber_rooftop',
    ] as const) {
      sound.setMatchBgmState(true, arena, false);
      sound.setMatchBgmState(true, arena, true);
    }
    sound.playUltimateCutIn();
    sound.playShoeSqueak();
    sound.playCrowdCheer(true);
    sound.dispose();
  });

  it('V7 雕塑主封面、四大模式大厅、大招特写与赛点 HUD 及高光评级渲染完整', () => {
    const titleHtml = renderToStaticMarkup(
      React.createElement(TitleScreen, {
        muted: false,
        onStartGame: () => {},
        onOpenSettings: () => {},
        onToggleMute: () => {},
      }),
    );
    expect(titleHtml).toContain('破界匹克球');
    expect(titleHtml).toContain('开始游戏');
    expect(titleHtml).toContain('title-v7-svg-lockup');

    const hubHtml = renderToStaticMarkup(
      React.createElement(MainHub, {
        muted: false,
        hasActiveMatch: false,
        onResumeActiveMatch: () => {},
        onOpenMasters: () => {},
        onOpenWorldTour: () => {},
        onOpenTrainingHub: () => {},
        onOpenCodex: () => {},
        onOpenSettings: () => {},
        onToggleMute: () => {},
      }),
    );
    expect(hubHtml).toContain('hmc-v7-pill');
    expect(hubHtml).toContain('破界大师杯');
    expect(hubHtml).toContain('世界巡回赛');

    const snap = makeHudSnapshot();
    const hudHtml = renderToStaticMarkup(
      React.createElement(HudOverlay, {
        visible: true,
        snapshot: snap,
        settlementOutcome: null,
        toastAchievements: [],
        showAnnouncementCallouts: true,
        labOpen: false,
        statsOpen: false,
        onReturnToMainHub: () => {},
        onReturnToCampaignOrHub: () => {},
        onOpenSettings: () => {},
        onToggleStats: () => {},
        onCycleArena: () => {},
        onSelectDifficulty: () => {},
        onSelectFeedMode: () => {},
        onManualFeed: () => {},
        onServeReady: () => {},
        onRestartMatch: () => {},
        onAdvanceTournament: () => {},
        onStartTrialMission: () => {},
        onCycleCamera: () => {},
        onToggleLab: () => {},
        onToggleMute: () => {},
        onResume: () => {},
        onTogglePause: () => {},
        onSkipCinematic: () => {},
      }),
    );
    expect(hudHtml).toContain('赛点决胜分');
    expect(hudHtml).toContain('7 连拍火热对攻');
    expect(hudHtml).toContain('hud-ult-cutin');
    expect(hudHtml).toContain('冰霜滑滑球');

    const reportHtml = renderToStaticMarkup(
      React.createElement(MatchReportView, { snapshot: snap }),
    );
    expect(reportHtml).toContain('本场高光表现评级');
    expect(reportHtml).toContain('pop-grade-badge');
  });

  it('V8 球速提升、蓄力力度速度差、放宽扣杀与全难度主动扣杀及 3D 球员通道渲染校验', () => {
    const easy = getDifficultyProfile('easy');
    const normal = getDifficultyProfile('normal');
    const hard = getDifficultyProfile('hard');
    expect(easy.ballTimeScale).toBeGreaterThanOrEqual(0.75);
    expect(normal.ballTimeScale).toBeGreaterThanOrEqual(1.0);
    expect(hard.ballTimeScale).toBeGreaterThanOrEqual(1.0);
    expect(easy.aiAllowSmash).toBe(true);
    expect(normal.aiAllowSmash).toBe(true);
    expect(hard.aiAllowSmash).toBe(true);
    expect(easy.aiAllowedShots).toContain('overdrive');
    expect(normal.aiAllowedShots).toContain('overdrive');
    expect(hard.aiAllowedShots).toContain('overdrive');

    // 三级球形立体拖尾校验：普通击球轻盈短尾 -> 重击饱满大尾 -> 绝技超巨星环流光
    const serveTrail = getShotTrailStyle('serve', 'GOOD', 'green', 15);
    const dinkTrail = getShotTrailStyle('dink', 'GOOD', 'green', 8);
    const driveNormalTrail = getShotTrailStyle('drive', 'GOOD', 'green', 15);
    const driveHeavyTrail = getShotTrailStyle('drive', 'PERFECT', 'green', 20);
    const smashTrail = getShotTrailStyle('smash', 'GOOD', 'green', 23);
    const curveTrail = getShotTrailStyle('curve', 'GOOD', 'green', 17);
    const ultTrail = getShotTrailStyle('overdrive', 'GOOD', 'green', 25);

    expect(serveTrail.enabled).toBe(true);
    expect(serveTrail.tier).toBe('subtle');
    expect(dinkTrail.enabled).toBe(true);
    expect(dinkTrail.tier).toBe('subtle');
    expect(driveNormalTrail.enabled).toBe(true);
    expect(driveNormalTrail.tier).toBe('subtle');
    expect(driveHeavyTrail.tier).toBe('heavy');
    expect(smashTrail.tier).toBe('heavy');
    expect(curveTrail.tier).toBe('heavy');
    expect(ultTrail.tier).toBe('ultimate');
    expect(smashTrail.width).toBeGreaterThan(driveNormalTrail.width * 1.8);
    expect(ultTrail.width).toBeGreaterThan(smashTrail.width * 1.35);
    expect(ultTrail.maxPoints).toBeGreaterThan(smashTrail.maxPoints);
    expect(smashTrail.maxPoints).toBeGreaterThan(driveNormalTrail.maxPoints);

    // 机器人 / 对手面对高来球主动起跳扣杀校验（含第一站简单档机器人）
    const aiCtrl = new AiController();
    const aiBot = createInitialAiState();
    aiBot.pos = { x: 0.2, y: 0, z: -3.5 };
    const oppPlayer = createInitialPlayerState();
    const highBallToBot = {
      ...createIdleBallState(),
      pos: { x: 0.15, y: 1.55, z: -2.05 },
      vel: { x: 0.05, y: 1.8, z: -6.2 },
      active: true,
      resting: false,
      lastHitBy: 'player' as const,
      bounceCountOnSide: 0,
    };
    let aiTriggeredJump = false;
    for (let step = 0; step < 30; step += 1) {
      const cmd = aiCtrl.computeInput(
        aiBot,
        oppPlayer,
        highBallToBot,
        easy,
        DEFAULT_PHYSICS_CONFIG,
        undefined,
        0.02,
        {
          phase: 'in_play',
          server: 'player',
          aiScore: 0,
          shotNumberInRally: 4,
          playerShotSeq: 7,
        },
      );
      if (cmd.stepInput.jump) {
        aiTriggeredJump = true;
        break;
      }
      highBallToBot.pos.z += highBallToBot.vel.z * 0.02 * easy.ballTimeScale;
      highBallToBot.pos.y += highBallToBot.vel.y * 0.02 * easy.ballTimeScale;
      highBallToBot.vel.y -= DEFAULT_PHYSICS_CONFIG.gravity * 0.02 * easy.ballTimeScale;
    }
    expect(aiTriggeredJump).toBe(true);

    // 通道入场跑步姿态生物力学校验：全周期保持 ~90°~105° 真人屈肘与自然放松握拍腕角
    for (const frac of [0, 0.25, 0.5, 0.75]) {
      const t = (frac * Math.PI * 2) / TUNNEL_RUN_CADENCE;
      const runPose = buildTunnelRunPoseTarget(t, false);
      const rUp = new THREE.Vector3(...runPose.rightUpperDir).normalize();
      const rFore = new THREE.Vector3(...runPose.rightForeDir).normalize();
      const pAxis = new THREE.Vector3(...runPose.paddleAxis).normalize();
      // 上臂与前臂夹角点积在 [-0.15, 0.35] 之间（对应约 70°~100° 自然屈肘，绝非僵直僵尸臂）
      expect(rUp.dot(rFore)).toBeGreaterThan(-0.15);
      expect(rUp.dot(rFore)).toBeLessThan(0.35);
      // 球拍轴与前臂保持自然放松握手夹角（约 35°~60°，绝不别扭折腕）
      expect(rFore.dot(pAxis)).toBeGreaterThan(0.45);
      expect(rFore.dot(pAxis)).toBeLessThan(0.84);
    }

    // 轻拍 vs 满蓄力：即使开启简单模式绿圈辅助，重抽球速也须显著高于轻拍控球（> 1.65x）
    const p = createInitialPlayerState();
    p.pos = { x: 0, y: 0, z: 4.5 };
    p.lockedAim = { x: 0, y: 0, z: -1 };
    p.lockedShotButton = 'left';
    p.lockedIsServe = false;
    const midBall = {
      ...createIdleBallState(),
      pos: { x: 0.25, y: 0.9, z: 4.35 },
      active: true,
      resting: false,
    };
    const easyReach = {
      standardReachRadius: easy.standardReachRadius,
      scrambleReachRadius: easy.scrambleReachRadius,
      redReachRadius: easy.redReachRadius,
      maxContactY: easy.maxContactY,
      activeWindowScale: easy.activeWindowScale,
      playerGreenAssist: easy.playerGreenAssist,
    };
    p.lockedChargeRatio = 0.08;
    const lightDrive = computeShotLaunch({
      player: p,
      ball: midBall,
      contactPos: midBall.pos,
      timing: 'GOOD',
      isScramble: false,
      reachProfile: easyReach,
    });
    p.lockedChargeRatio = 0.92;
    const heavyDrive = computeShotLaunch({
      player: p,
      ball: midBall,
      contactPos: midBall.pos,
      timing: 'PERFECT',
      isScramble: false,
      reachProfile: easyReach,
    });
    expect(heavyDrive.speed).toBeGreaterThan(lightDrive.speed * 1.65);

    // 中高球与起跳空中球均可稳定触发扣杀
    p.pos = { x: 0, y: 0, z: 3.4 };
    const midHighBall = {
      ...createIdleBallState(),
      pos: { x: 0.2, y: 1.24, z: 3.25 },
      active: true,
      resting: false,
    };
    expect(isSmashEligible(midHighBall, p)).toBe(true);
    p.pos.y = 0.25;
    const airBall = {
      ...createIdleBallState(),
      pos: { x: 0.2, y: 1.05, z: 3.25 },
      active: true,
      resting: false,
    };
    expect(isSmashEligible(airBall, p)).toBe(true);

    // 挥拍三维月牙斩击光弧与三层拖尾无报错运行
    const scene = new THREE.Scene();
    const fx = new EffectsRenderer(scene);
    fx.setTrailStyle('#FF7B1C', 0.38);
    fx.spawnSwingSlash({ x: 0, y: 1.1, z: 3.2 }, '#FF7B1C', true, 1.4, true);
    for (let i = 0; i < 6; i++) {
      fx.pushBallPos({ x: 0, y: 1.1 + i * 0.05, z: 3.2 - i * 0.4 }, true);
      fx.update(0.05);
    }

    // 赛前 3D 球员通道进场组件静态渲染无报错
    const tunnelHtml = renderToStaticMarkup(
      React.createElement(VsLoadingSplash, {
        context: {
          stageHeading: '破界大师杯 · 第一站',
          playerCharId: 'momo',
          aiCharId: 'bot_bobo',
          arenaId: 'sunshine_coast',
          difficulty: 'easy',
          ruleVariant: 'surge',
          dynamicCourtEnabled: true,
        },
        onFinish: () => {},
      }),
    );
    expect(tunnelHtml).toContain('is-tunnel-walkout');
    expect(tunnelHtml).toContain('球员通道进场中');
    expect(tunnelHtml).toContain('糯米团');
    expect(tunnelHtml).toContain('零号·白星');
  });
});
