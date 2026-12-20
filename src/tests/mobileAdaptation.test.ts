import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  createDefaultUserSettings,
  loadUserSettings,
} from '../career/careerSystem';
import { COURT_HALF_LENGTH, COURT_HALF_WIDTH } from '../config/courtConfig';
import { getSignaturePaddleProfile } from '../config/rosterConfig';
import { computeMobileTouchAimDirection } from '../input/inputManager';
import {
  CameraController,
  computeResponsiveFraming,
} from '../render/cameraController';
import { HudSnapshot } from '../types/gameTypes';
import { HudOverlay } from '../ui/HudOverlay';
import { MobileTouchControls } from '../ui/MobileTouchControls';
import { SettingsModal } from '../ui/SettingsModal';
import {
  evaluateMobileViewport,
  resolveTouchControlsActive,
} from '../utils/mobileDetect';

function createSampleSnapshot(
  overrides: Partial<HudSnapshot> = {},
): HudSnapshot {
  return {
    gameMode: 'tournament',
    ruleVariant: 'surge',
    difficulty: 'normal',
    arenaTheme: 'sunshine_coast',
    dynamicCourtEnabled: true,
    playerCharId: 'momo',
    playerPaddleId: 'cream_bubble',
    aiCharId: 'bot_bobo',
    aiPaddleId: getSignaturePaddleProfile('bot_bobo').id,
    paused: false,
    pauseReason: null,
    muted: false,
    feedMode: 'drive',
    cameraLabel: '竞技高位视角',
    phase: 'idle',
    chargeButton: null,
    chargeRatio: 0,
    footworkStability: 1,
    stamina: 92,
    isSprinting: false,
    smashReady: false,
    beaconActive: false,
    playerSurge: 65,
    playerFlowActive: false,
    playerOverdriveArmed: false,
    playerGuard: 3,
    aiSurge: 30,
    aiOverdriveArmed: false,
    aiGuard: 3,
    windSpeedX: 0,
    rallyCount: 2,
    bestRally: 4,
    shotsAttempted: 3,
    shotsInCourt: 3,
    ballSpeedMps: 14,
    ballHeightM: 1.1,
    ballSpinRad: 12,
    fps: 60,
    physicsStepMs: 1.1,
    lastFeedback: null,
    statusBanner: '比赛进行中',
    match: {
      scoringMode: 'rally',
      playerScore: 4,
      aiScore: 3,
      server: 'player',
      serviceSideLabel: '右侧偶数区',
      phase: 'in_play',
      twoBounceStage: 'open_volley',
      lastPointReason: null,
      lastPointWinner: null,
      matchWinner: null,
      ralliesPlayed: 7,
    },
    stats: {
      maxBallSpeedKmh: 76,
      winnersByShot: {
        drive: 1,
        dink: 1,
        lob: 0,
        smash: 1,
        serve: 0,
        curve: 1,
        overdrive: 0,
      },
      playerUnforcedErrors: 1,
      aiErrors: 2,
      currentStreak: 2,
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

describe('移动端手机版全面适配测试套件', () => {
  it('evaluateMobileViewport 与 resolveTouchControlsActive 精准区分竖屏/横屏手机、桌面与手动开关', () => {
    const portraitPhone = evaluateMobileViewport(390, 844, true);
    expect(portraitPhone.isPortrait).toBe(true);
    expect(portraitPhone.isMobileLayout).toBe(true);
    expect(portraitPhone.isMobileLandscape).toBe(false);
    expect(resolveTouchControlsActive('auto', portraitPhone)).toBe(true);
    expect(resolveTouchControlsActive('off', portraitPhone)).toBe(false);

    const landscapePhone = evaluateMobileViewport(844, 390, true);
    expect(landscapePhone.isPortrait).toBe(false);
    expect(landscapePhone.isMobileLandscape).toBe(true);
    expect(landscapePhone.isMobileLayout).toBe(true);
    expect(resolveTouchControlsActive('auto', landscapePhone)).toBe(true);

    const wideLandscapePhone = evaluateMobileViewport(915, 412, true);
    expect(wideLandscapePhone.isMobileLandscape).toBe(true);
    expect(wideLandscapePhone.isMobileLayout).toBe(true);

    const desktop = evaluateMobileViewport(1280, 720, false);
    expect(desktop.isMobileLayout).toBe(false);
    expect(desktop.isMobileLandscape).toBe(false);
    expect(resolveTouchControlsActive('auto', desktop)).toBe(false);
    expect(resolveTouchControlsActive('on', desktop)).toBe(true);
  });

  it('CameraController 在桌面比例零变动，在竖屏/横屏手机上完整覆盖双边线与前后底线且保持基向量不变', () => {
    // 桌面 16:9 与 4:3 零变动
    for (const desktopAspect of [16 / 9, 16 / 10, 4 / 3]) {
      const f = computeResponsiveFraming(desktopAspect, 48);
      expect(f.fov).toBe(48);
      expect(f.distanceScale).toBe(1);
      expect(f.showcaseFovBoost).toBe(0);
    }

    // 竖屏手机 (390×844 / 375×667 / 360×800) 与横屏手机 (844×390 / 915×412)
    const mobileAspects = [390 / 844, 375 / 667, 360 / 800, 844 / 390, 915 / 412];
    for (const aspect of mobileAspects) {
      const camCtrl = new CameraController(aspect);
      const cam = camCtrl.camera;
      cam.updateMatrixWorld(true);

      const basis = camCtrl.getBasisXZ();
      expect(basis.forwardXZ.x).toBeCloseTo(0, 5);
      expect(basis.forwardXZ.z).toBeCloseTo(-1, 5);
      expect(basis.rightXZ.x).toBeCloseTo(1, 5);

      const criticalCourtPoints = [
        new THREE.Vector3(-COURT_HALF_WIDTH, 0.02, COURT_HALF_LENGTH),
        new THREE.Vector3(COURT_HALF_WIDTH, 0.02, COURT_HALF_LENGTH),
        new THREE.Vector3(-3.9, 0.02, COURT_HALF_LENGTH),
        new THREE.Vector3(3.9, 0.02, COURT_HALF_LENGTH),
        new THREE.Vector3(0, 0.02, 8.8),
        new THREE.Vector3(-COURT_HALF_WIDTH, 0.02, -COURT_HALF_LENGTH),
        new THREE.Vector3(COURT_HALF_WIDTH, 0.02, -COURT_HALF_LENGTH),
      ];
      for (const pt of criticalCourtPoints) {
        const ndc = pt.clone().project(cam);
        expect(Math.abs(ndc.x)).toBeLessThanOrEqual(0.98);
        expect(Math.abs(ndc.y)).toBeLessThanOrEqual(0.98);
      }
    }

    // 动态旋转屏幕 resize 时自动切换 FOV 与距离
    const rotCam = new CameraController(390 / 844);
    expect(rotCam.camera.fov).toBeGreaterThan(58);
    rotCam.resize(844 / 390);
    expect(rotCam.camera.fov).toBeCloseTo(48, 3);
  });

  it('computeMobileTouchAimDirection 支持发球自动瞄准对角区、拇指滑动精细瞄准与联机北侧视角镜像', () => {
    const southForward = { x: 0, y: 0, z: -1 };
    const southRight = { x: 1, y: 0, z: 0 };

    // 1. 南侧发球（右侧偶数区 -> 瞄向对手左侧 x < 0）
    const serveAim = computeMobileTouchAimDirection({
      actorPos: { x: 1.5, y: 0, z: 7.2 },
      cameraForwardXZ: southForward,
      cameraRightXZ: southRight,
      virtualAimActive: false,
      virtualAimX: 0,
      virtualAimForward: 1,
      moveX: 0,
      isServe: true,
      serveTargetSignX: -1,
      isNorthSide: false,
    });
    expect(serveAim.x).toBeLessThan(-0.15);
    expect(serveAim.z).toBeLessThan(-0.8);

    // 2. 拇指向右大幅拖动瞄准，仍受最大前向夹角保护绝不反向击球
    const draggedAim = computeMobileTouchAimDirection({
      actorPos: { x: 0, y: 0, z: 5.0 },
      cameraForwardXZ: southForward,
      cameraRightXZ: southRight,
      virtualAimActive: true,
      virtualAimX: 1.2,
      virtualAimForward: 0.32,
      moveX: 0,
      isServe: false,
      serveTargetSignX: -1,
      isNorthSide: false,
    });
    expect(draggedAim.x).toBeGreaterThan(0.75);
    expect(draggedAim.z).toBeLessThan(-0.35);

    // 3. 联机客队北侧镜像视角（面朝 +Z，右向 -X）发球自动对准对角区
    const northServeAim = computeMobileTouchAimDirection({
      actorPos: { x: -1.5, y: 0, z: -7.2 },
      cameraForwardXZ: { x: 0, y: 0, z: 1 },
      cameraRightXZ: { x: -1, y: 0, z: 0 },
      virtualAimActive: false,
      virtualAimX: 0,
      virtualAimForward: 1,
      moveX: 0,
      isServe: true,
      serveTargetSignX: 1,
      isNorthSide: true,
    });
    expect(northServeAim.x).toBeGreaterThan(0.15);
    expect(northServeAim.z).toBeGreaterThan(0.8);
  });

  it('MobileTouchControls、HudOverlay 触控模式与 SettingsModal 完整渲染所有移动端交互元素', () => {
    const noop = () => {};
    const surgeChargingSnap = createSampleSnapshot({
      ruleVariant: 'surge',
      phase: 'charging',
      chargeButton: 'left',
      chargeRatio: 0.62,
      playerSurge: 100,
    });
    const padHtml = renderToStaticMarkup(
      React.createElement(MobileTouchControls, {
        visible: true,
        snapshot: surgeChargingSnap,
        isLandscape: false,
        onVirtualMove: noop,
        onVirtualButton: noop,
        onVirtualAction: noop,
        onVirtualAim: noop,
        onClearVirtualAim: noop,
        onClearAll: noop,
      }),
    );
    expect(padHtml).toContain('抽扣');
    expect(padHtml).toContain('绿区松手!');
    expect(padHtml).toContain('短/吊');
    expect(padHtml).toContain('侧旋');
    expect(padHtml).toContain('起跳');
    expect(padHtml).toContain('飞扑');
    expect(padHtml).toContain('心流');
    expect(padHtml).toContain('绝技');
    expect(padHtml).toContain('收拍');

    // 世界巡回赛经典模式自动隐藏心流与绝技
    const classicSnap = createSampleSnapshot({
      gameMode: 'world_tour',
      ruleVariant: 'classic',
      phase: 'serve_ready',
      match: {
        ...createSampleSnapshot().match,
        phase: 'serve_ready',
      },
    });
    const classicPadHtml = renderToStaticMarkup(
      React.createElement(MobileTouchControls, {
        visible: true,
        snapshot: classicSnap,
        isLandscape: true,
        onVirtualMove: noop,
        onVirtualButton: noop,
        onVirtualAction: noop,
        onVirtualAim: noop,
        onClearVirtualAim: noop,
        onClearAll: noop,
      }),
    );
    expect(classicPadHtml).toContain('发球');
    expect(classicPadHtml).toContain('is-landscape');
    expect(classicPadHtml).not.toContain('心流');
    expect(classicPadHtml).not.toContain('绝技');

    // HudOverlay 启用触控模式时切换为手机引导并隐藏桌面右下角与左下角旧面板
    const hudHtml = renderToStaticMarkup(
      React.createElement(HudOverlay, {
        visible: true,
        snapshot: createSampleSnapshot(),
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
        touchControlsActive: true,
        isMobileLandscape: false,
        onVirtualMove: noop,
        onVirtualButton: noop,
        onVirtualAction: noop,
        onVirtualAim: noop,
        onClearVirtualAim: noop,
        onClearVirtualInputs: noop,
      }),
    );
    expect(hudHtml).toContain('has-touch-controls');
    expect(hudHtml).toContain('左摇杆跑位');
    expect(hudHtml).toContain('按住抽扣拖动瞄准');
    expect(hudHtml).toContain('mobile-touch-controls');
    expect(hudHtml).not.toContain('pop-reactor-hud');

    // 系统设置包含触控手柄模式开关与手机双拇指说明
    const settingsDefaults = createDefaultUserSettings();
    expect(settingsDefaults.touchControlsMode).toBe('auto');
    expect(loadUserSettings().touchControlsMode).toBe('auto');

    const settingsHtml = renderToStaticMarkup(
      React.createElement(SettingsModal, {
        open: true,
        muted: false,
        cameraLabel: '竞技高位视角',
        settings: settingsDefaults,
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
    expect(settingsHtml).toContain('手机触控虚拟手柄');
    expect(settingsHtml).toContain('自动');
    expect(settingsHtml).toContain('常显');
  });
});
