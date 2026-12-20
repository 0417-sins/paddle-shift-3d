import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applySetupDraftToSnapshot, SetupDraftState } from '../App';
import { loadCareerProfile } from '../career/careerSystem';
import { COURT_HALF_LENGTH } from '../config/courtConfig';
import { DEFAULT_PHYSICS_CONFIG } from '../config/physicsConfig';
import {
  DEFAULT_PLAYER_CHAR_ID,
  MASTERS_ROBOT_IDS,
  PLAYABLE_CHARACTER_IDS,
} from '../config/rosterConfig';
import { DEFAULT_CHARGE_CONFIG } from '../config/shotConfig';
import { GameEngine } from '../core/gameEngine';
import { InputSnapshot, StepInputBuffer } from '../input/inputManager';
import { TrialsManager } from '../modes/campaignModes';
import { createIdleBallState, stepBall } from '../physics/ballPhysics';
import {
  DEFAULT_CAMERA_BASIS,
  createInitialAiState,
  createInitialPlayerState,
  updatePlayer,
} from '../player/playerController';
import { CameraController } from '../render/cameraController';
import {
  classifyMaterialSurface,
  validateRenderableHierarchy,
} from '../render/gltfModelAdapter';
import {
  computeGroundArrowMetrics,
  getGroundArrowDisplayAim,
} from '../render/playerRenderer';
import { MatchRules } from '../rules/matchRules';
import { BallState, HudSnapshot } from '../types/gameTypes';

function makeEmptyInput(overrides: Partial<InputSnapshot> = {}): InputSnapshot {
  return {
    moveX: 0,
    moveZ: 0,
    sprint: false,
    leftDown: false,
    rightDown: false,
    curveDown: false,
    flowDown: false,
    justPressedLeft: false,
    justPressedRight: false,
    justPressedCurve: false,
    justPressedJump: false,
    justPressedDive: false,
    justPressedOverdrive: false,
    justPressedServe: false,
    justPressedFeed: false,
    justPressedCamera: false,
    justPressedLab: false,
    justPressedMute: false,
    justPressedPause: false,
    justPressedCancelCharge: false,
    pointerNdcX: 0,
    pointerNdcY: 0,
    hasPointerMoved: false,
    ...overrides,
  };
}

describe('Codex 专项回归套件：固定步输入缓冲、低速触地与回旋球、厨房区惯性、备战草稿隔离与试炼四去重', () => {
  it('StepInputBuffer 在 60 / 120 / 144 / 240Hz 及击球停顿帧下确保离散按键边沿不漏不重（单次触发=单次消费）', () => {
    const fixedDt = 1 / 120;
    const refreshRates = [60, 120, 144, 240];

    for (const hz of refreshRates) {
      const buf = new StepInputBuffer();
      let accumulator = 0;
      let hitStopTimer = 0;
      const frameDt = 1 / hz;

      let jumpConsumed = 0;
      let diveConsumed = 0;
      let overdriveConsumed = 0;
      let cancelConsumed = 0;
      let curveConsumed = 0;

      const totalFrames = Math.ceil(hz * 1.0);
      for (let f = 0; f < totalFrames; f += 1) {
        const t = f * frameDt;
        // 在不同时刻分别注入一次单帧脉冲，并在 t≈0.40s 开启一段 0.068s 击球停顿
        if (Math.abs(t - 0.4) < frameDt * 0.5) {
          hitStopTimer = 0.068;
        }
        const raw = makeEmptyInput({
          justPressedJump: f === Math.floor(hz * 0.12),
          justPressedDive: f === Math.floor(hz * 0.25),
          justPressedOverdrive: f === Math.floor(hz * 0.42), // 恰处于 hitStop 冻结期内按下！
          justPressedCancelCharge: f === Math.floor(hz * 0.64),
          justPressedCurve: f === Math.floor(hz * 0.78),
        });

        buf.ingestFrame(raw);

        if (hitStopTimer > 0) {
          hitStopTimer = Math.max(0, hitStopTimer - frameDt);
          continue;
        }

        accumulator += frameDt;
        while (accumulator >= fixedDt) {
          const stepIn = buf.consumeForStep();
          if (stepIn.justPressedJump) jumpConsumed += 1;
          if (stepIn.justPressedDive) diveConsumed += 1;
          if (stepIn.justPressedOverdrive) overdriveConsumed += 1;
          if (stepIn.justPressedCancelCharge) cancelConsumed += 1;
          if (stepIn.justPressedCurve) curveConsumed += 1;
          accumulator -= fixedDt;
        }
      }

      expect(jumpConsumed, `jump @ ${hz}Hz`).toBe(1);
      expect(diveConsumed, `dive @ ${hz}Hz`).toBe(1);
      expect(overdriveConsumed, `overdrive during hitStop @ ${hz}Hz`).toBe(1);
      expect(cancelConsumed, `cancel @ ${hz}Hz`).toBe(1);
      expect(curveConsumed, `curve @ ${hz}Hz`).toBe(1);
    }
  });

  it('低速首次触地（|vy| < restBounceThreshold）准确发出单次落地事件，且合法首跳后强下旋回旋越网判击球方得分', () => {
    const cfg = DEFAULT_PHYSICS_CONFIG;
    // 1. 低速慢球首次擦地：|vy| = 0.14 < restBounceThreshold (0.28)
    let slowBall: BallState = {
      ...createIdleBallState(),
      active: true,
      resting: false,
      lastHitBy: 'player',
      bounceCountOnSide: 0,
      pos: { x: -1.1, y: cfg.ballRadius + 0.0005, z: -3.5 },
      vel: { x: 0, y: -0.14, z: -3.2 },
    };

    const firstStep = stepBall(slowBall, cfg.fixedDt, cfg);
    slowBall = firstStep.next;
    expect(firstStep.events.filter((e) => e.type === 'BallBounce')).toHaveLength(1);
    expect(slowBall.bounceCountOnSide).toBe(1);

    // 紧随其后的地面贴地滑滚帧不再重复发出 BallBounce
    const rollStep = stepBall(slowBall, cfg.fixedDt, cfg);
    expect(rollStep.events.filter((e) => e.type === 'BallBounce')).toHaveLength(0);
    expect(rollStep.next.bounceCountOnSide).toBe(1);

    // 2. 合法首跳后强下旋回旋越网（USA Pickleball 13.I.2.b）：对方未触球即落回本方半场 -> 击球方玩家得分！
    const rules = new MatchRules('player', 'rally');
    const rallyBall: BallState = {
      ...createIdleBallState(),
      active: true,
      resting: false,
      lastHitBy: 'player',
      bounceCountOnSide: 1,
    };
    rules.onShotHit('player', { x: 1.5, y: 0, z: 7.0 }, { x: 0, y: 0, z: 0 }, rallyBall, true);
    rules.onShotHit('ai', { x: -1.4, y: 0, z: -4.6 }, { x: 0, y: 0, z: 0 }, rallyBall, false);
    rules.onShotHit('player', { x: 0.2, y: 0, z: 3.4 }, { x: 0, y: 0, z: 0 }, rallyBall, false);

    // 玩家强下旋放短：第 1 跳合法落在 AI 厨房区 z = -1.1m
    rallyBall.lastHitBy = 'player';
    rallyBall.bounceCountOnSide = 1;
    rules.onPhysicsEvent(
      {
        type: 'BallBounce',
        pos: { x: 0.2, y: cfg.ballRadius, z: -1.1 },
        speed: 4.5,
        courtZone: 'kitchen_opponent',
      },
      rallyBall,
    );
    expect(rules.rallySettled).toBe(false);

    // AI 未触球，球带强烈下旋回跳过网落在玩家侧 z = +0.35m（此时跨侧后 bounceCountOnSide 被重置为 1）
    rallyBall.bounceCountOnSide = 1;
    rules.onPhysicsEvent(
      {
        type: 'BallBounce',
        pos: { x: 0.2, y: cfg.ballRadius, z: 0.35 },
        speed: 2.8,
        courtZone: 'kitchen_player',
      },
      rallyBall,
    );
    expect(rules.rallySettled).toBe(true);
    expect(rules.lastPointWinner).toBe('player');
    expect(rules.playerScore).toBe(1);
    expect(rules.aiScore).toBe(0);
    expect(rules.lastOutcome?.faultBy).toBeNull();
  });

  it('非截击厨房区惯性（USA Pickleball 11.A.2）：覆盖对手已回球与球已死球两种情形，且每分仅结算一次', () => {
    const baseBall: BallState = {
      ...createIdleBallState(),
      active: true,
      resting: false,
      bounceCountOnSide: 1,
    };

    // 情形 A：玩家区外起跳空中截击 -> 对手立刻挡回一拍 -> 玩家随后落地踩入厨房区 => 仍判玩家厨房区惯性犯规！
    const rulesAfterReturn = new MatchRules('player', 'rally');
    rulesAfterReturn.onShotHit('player', { x: 1.5, y: 0, z: 7.0 }, { x: 0, y: 0, z: 0 }, baseBall, true);
    rulesAfterReturn.onShotHit('ai', { x: -1.4, y: 0, z: -4.5 }, { x: 0, y: 0, z: 0 }, baseBall, false);
    rulesAfterReturn.onShotHit('player', { x: 0, y: 0, z: 3.6 }, { x: 0, y: 0, z: 0 }, baseBall, false);
    rulesAfterReturn.onShotHit('ai', { x: 0, y: 0, z: -3.4 }, { x: 0, y: 0, z: 0 }, baseBall, false);

    const p = createInitialPlayerState();
    const ai = createInitialAiState();
    p.pos = { x: 0, y: 0, z: 2.48 };
    rulesAfterReturn.tickStep(1 / 120, p, ai, { ...baseBall, lastHitBy: 'ai' });

    // 玩家跃起在空中截击
    p.pos = { x: 0, y: 0.65, z: 2.05 };
    p.vel = { x: 0, y: 0.8, z: -1.6 };
    expect(
      rulesAfterReturn.onShotHit('player', p.pos, p.vel, { ...baseBall, bounceCountOnSide: 0 }, false),
    ).toBe(true);

    // AI 在玩家尚未落地前已快速截击回球
    expect(
      rulesAfterReturn.onShotHit('ai', { x: 0, y: 0, z: -2.6 }, { x: 0, y: 0, z: 0 }, { ...baseBall, bounceCountOnSide: 0 }, false),
    ).toBe(true);
    expect(rulesAfterReturn.rallySettled).toBe(false);

    // 玩家落地踩入厨房区 (z = 1.92m) -> 惯性未因对手回球而取消，准确判 AI 得分！
    p.pos = { x: 0, y: 0, z: 1.92 };
    p.vel = { x: 0, y: 0, z: -0.9 };
    rulesAfterReturn.tickStep(1 / 120, p, ai, { ...baseBall, lastHitBy: 'ai' });
    expect(rulesAfterReturn.rallySettled).toBe(true);
    expect(rulesAfterReturn.lastPointWinner).toBe('ai');
    expect(rulesAfterReturn.lastOutcome?.faultBy).toBe('player');
    expect(rulesAfterReturn.ralliesPlayed).toBe(1);

    // 情形 B：玩家跃起截击重扣，球在对方半场二次落地死球时玩家仍在空中，随后落地踩入厨房区 => 改判犯规且只提交一次比分！
    const rulesAfterDeadBall = new MatchRules('player', 'rally');
    rulesAfterDeadBall.onShotHit('player', { x: 1.5, y: 0, z: 7.0 }, { x: 0, y: 0, z: 0 }, baseBall, true);
    rulesAfterDeadBall.onShotHit('ai', { x: -1.4, y: 0, z: -4.5 }, { x: 0, y: 0, z: 0 }, baseBall, false);
    rulesAfterDeadBall.onShotHit('player', { x: 0, y: 0, z: 3.6 }, { x: 0, y: 0, z: 0 }, baseBall, false);
    rulesAfterDeadBall.onShotHit('ai', { x: 0, y: 0, z: -3.4 }, { x: 0, y: 0, z: 0 }, baseBall, false);

    p.pos = { x: 0, y: 0, z: 2.46 };
    p.vel = { x: 0, y: 0, z: 0 };
    rulesAfterDeadBall.tickStep(1 / 120, p, ai, { ...baseBall, lastHitBy: 'ai' });

    p.pos = { x: 0, y: 0.72, z: 2.08 };
    p.vel = { x: 0, y: 0.4, z: -1.8 };
    expect(
      rulesAfterDeadBall.onShotHit('player', p.pos, p.vel, { ...baseBall, bounceCountOnSide: 0 }, false),
    ).toBe(true);

    // 球已在 AI 侧连续两跳成为死球，但玩家仍在滞空（暂挂胜负，不提前加分）
    const smashBall: BallState = { ...baseBall, lastHitBy: 'player', bounceCountOnSide: 1 };
    rulesAfterDeadBall.onPhysicsEvent(
      { type: 'BallBounce', pos: { x: 0, y: 0.037, z: -3.2 }, speed: 18, courtZone: 'in_opponent' },
      smashBall,
    );
    smashBall.bounceCountOnSide = 2;
    rulesAfterDeadBall.onPhysicsEvent(
      { type: 'BallBounce', pos: { x: 0, y: 0.037, z: -5.1 }, speed: 11, courtZone: 'in_opponent' },
      smashBall,
    );
    expect(rulesAfterDeadBall.rallySettled).toBe(false);
    expect(rulesAfterDeadBall.playerScore).toBe(0);

    // 玩家落地踩进厨房区 -> 暂挂死球改判 AI 得分，且全流程仅结算 1 次！
    p.pos = { x: 0, y: 0, z: 1.88 };
    p.vel = { x: 0, y: 0, z: -0.5 };
    rulesAfterDeadBall.tickStep(1 / 120, p, ai, smashBall);
    expect(rulesAfterDeadBall.rallySettled).toBe(true);
    expect(rulesAfterDeadBall.lastPointWinner).toBe('ai');
    expect(rulesAfterDeadBall.playerScore).toBe(0);
    expect(rulesAfterDeadBall.aiScore).toBe(1);
    expect(rulesAfterDeadBall.ralliesPlayed).toBe(1);
  });

  it('赛博加速环单次过网仅触发一次 PortalBoost，且试炼四严格按击球序号去重并同时校验两次绝技与三分', () => {
    // 1. 赛博加速环：低速、高速、擦边与反向穿越均只触发 1 次 PortalBoost
    const ring = { x: 0, y: 1.55, radius: 0.68 };
    const cases: Array<{ z0: number; vz: number; x: number }> = [
      { z0: 0.25, vz: -6.5, x: 0.05 }, // 低速过网
      { z0: 0.35, vz: -22.0, x: -0.1 }, // 高速过网
      { z0: 0.2, vz: -12.0, x: 0.61 }, // 擦边过环
      { z0: -0.25, vz: 13.5, x: 0.0 }, // AI 反向过环
    ];
    for (const c of cases) {
      let b: BallState = {
        ...createIdleBallState(),
        active: true,
        resting: false,
        lastHitBy: c.vz < 0 ? 'player' : 'ai',
        pos: { x: c.x, y: 1.56, z: c.z0 },
        vel: { x: 0, y: 0.2, z: c.vz },
      };
      let boostCount = 0;
      for (let step = 0; step < 20; step += 1) {
        const res = stepBall(b, 1 / 240, DEFAULT_PHYSICS_CONFIG, { portalRing: ring });
        b = res.next;
        boostCount += res.events.filter((e) => e.type === 'PortalBoost').length;
      }
      expect(boostCount).toBe(1);
    }

    // 2. 试炼四：同一击球序号的出拍+落地事件不双计；两次绝技但不足 3 分不过关；两项均满足才通关
    const trials = new TrialsManager();
    trials.startMission(4);

    // 同一拍 (shotSeq = 1) 发射事件 + 界内落地事件 -> 只计 1 次绝技
    trials.recordEvent({ shotType: 'overdrive', shotSeq: 1, playerScore: 0, aiScore: 0 });
    trials.recordEvent({ shotType: 'overdrive', shotSeq: 1, inCourt: true, playerScore: 0, aiScore: 0 });
    expect(trials.getSnapshot().progress).toBe(1);
    expect(trials.getSnapshot().completed).toBe(false);

    // 第二拍绝技 (shotSeq = 2)，但比分仍为 2 分 (< 3 分) -> 仍未完成！
    trials.recordEvent({ shotType: 'overdrive', shotSeq: 2, playerScore: 2, aiScore: 1 });
    expect(trials.getSnapshot().progress).toBe(2);
    expect(trials.getSnapshot().completed).toBe(false);

    // 拿下第 3 分 -> 两项条件均满足，正式通关！
    trials.recordEvent({ playerScore: 3, aiScore: 1 });
    expect(trials.getSnapshot().completed).toBe(true);
  });

  it('地面箭头在松手抬拍阶段严格锁定方向、步法稳态与甜点状态，且默认机位完整覆盖底线后站位至远端底线', () => {
    const p = createInitialPlayerState();
    const idleBall = createIdleBallState();
    const dt = 1 / 120;

    // 站稳蓄力至甜点中心 (0.62)
    const holdSteps = Math.round(0.62 * DEFAULT_CHARGE_CONFIG.maxChargeTime * 120);
    for (let i = 0; i < holdSteps; i += 1) {
      updatePlayer(
        p,
        {
          moveX: 0,
          moveZ: 0,
          sprint: false,
          leftDown: true,
          rightDown: false,
          justPressedLeft: i === 0,
          justPressedRight: false,
          aimDir: { x: 0, y: 0, z: -1 },
        },
        DEFAULT_CAMERA_BASIS,
        idleBall,
        dt,
        DEFAULT_CHARGE_CONFIG,
      );
    }
    // 松手锁定
    updatePlayer(
      p,
      {
        moveX: 0,
        moveZ: 0,
        sprint: false,
        leftDown: false,
        rightDown: false,
        justPressedLeft: false,
        justPressedRight: false,
        aimDir: { x: 0, y: 0, z: -1 },
      },
      DEFAULT_CAMERA_BASIS,
      idleBall,
      dt,
      DEFAULT_CHARGE_CONFIG,
    );
    expect(p.phase).toBe('windup');
    expect(p.lockedInSweetSpot).toBe(true);

    // 抬拍期间玩家突然冲刺并大幅甩动鼠标瞄准方向 -> 地面箭头仍须展示松手锁定的方向与甜点绿区结果！
    p.footworkStability = 0.4;
    p.aimDir = { x: 0.8, y: 0, z: -0.6 };
    const displayAim = getGroundArrowDisplayAim(p);
    expect(displayAim.x).toBeCloseTo(0, 5);
    expect(displayAim.z).toBeCloseTo(-1, 5);
    const lockedMetrics = computeGroundArrowMetrics(p);
    expect(lockedMetrics.inSweetSpot).toBe(true);
    expect(lockedMetrics.stability).toBeCloseTo(1.0, 4);

    // 默认机位在 1280×720、1024×640 与 640×480 下均完整覆盖底线后站位 (z = 8.8m)、箭头全长与远端底线
    for (const aspect of [1280 / 720, 1024 / 640, 640 / 480]) {
      const camCtrl = new CameraController(aspect);
      const cam = camCtrl.camera;
      cam.updateMatrixWorld(true);

      const keyWorldPoints = [
        new THREE.Vector3(0, 0.02, 8.8), // 底线后合法接发/退防站位脚底
        new THREE.Vector3(2.2, 0.02, 8.8), // 底线后侧向拉满蓄力箭头尖端
        new THREE.Vector3(0, 0.02, -COURT_HALF_LENGTH), // 对手远端底线中点
      ];
      for (const pt of keyWorldPoints) {
        const ndc = pt.clone().project(cam);
        expect(Math.abs(ndc.x)).toBeLessThanOrEqual(0.98);
        expect(Math.abs(ndc.y)).toBeLessThanOrEqual(0.98);
      }
    }
  });

  it('备战草稿隔离不改写挂起中的 3:2 比赛、机器 BOSS 严禁玩家自选、旧存档平滑迁移且三层模型材质校验可靠', () => {
    // 1. 挂起一局 3:2 发球得分制对局，浏览修改草稿后原快照依然完整保留 3:2 与原阵容
    const suspendedMatch = {
      playerCharId: 'momo',
      playerPaddleId: 'cream_bubble',
      aiCharId: 'huohuo',
      aiPaddleId: 'flame_pop',
      arenaTheme: 'sunshine_coast',
      ruleVariant: 'surge',
      dynamicCourtEnabled: true,
      difficulty: 'normal',
      feedMode: 'drive',
      match: {
        scoringMode: 'sideout',
        playerScore: 3,
        aiScore: 2,
        server: 'player',
        serviceSideLabel: '左侧奇数区',
        phase: 'in_play',
        twoBounceStage: 'open_volley',
        lastPointReason: null,
        lastPointWinner: null,
        matchWinner: null,
        ralliesPlayed: 8,
      },
    } as unknown as HudSnapshot;

    const draft: SetupDraftState = {
      playerCharId: 'keke',
      aiCharId: 'bot_dudu',
      arenaTheme: 'cyber_rooftop',
      dynamicCourtEnabled: false,
      difficulty: 'hard',
      scoringMode: 'sideout',
      feedMode: 'heavy',
    };
    const preview = applySetupDraftToSnapshot(suspendedMatch, draft, {
      mode: 'world_tour',
      ruleVariant: 'classic',
    });

    expect(preview.playerCharId).toBe('keke');
    expect(preview.playerPaddleId).toBe('berry_spark');
    expect(preview.arenaTheme).toBe('cyber_rooftop');
    // 原挂起对局比分、角色与回合状态毫发无损
    expect(suspendedMatch.match.playerScore).toBe(3);
    expect(suspendedMatch.match.aiScore).toBe(2);
    expect(suspendedMatch.playerCharId).toBe('momo');
    expect(suspendedMatch.arenaTheme).toBe('sunshine_coast');

    // 1b. 强约束校验：任何大师杯专属机器 BOSS（4 台）传入备战草稿或 GameEngine.setPlayerCharacter 均被拦截回退至 'momo'
    for (const botId of MASTERS_ROBOT_IDS) {
      const blockedPreview = applySetupDraftToSnapshot(
        suspendedMatch,
        { ...draft, playerCharId: botId },
        { mode: 'tournament', ruleVariant: 'surge' },
      );
      expect(blockedPreview.playerCharId).toBe(DEFAULT_PLAYER_CHAR_ID);
      expect(blockedPreview.playerPaddleId).toBe('cream_bubble');

      let capturedCharId = '';
      const fakeEngine = {
        setLoadout: (_side: string, cid: string) => {
          capturedCharId = cid;
        },
      };
      GameEngine.prototype.setPlayerCharacter.call(fakeEngine, botId);
      expect(capturedCharId).toBe(DEFAULT_PLAYER_CHAR_ID);
    }
    for (const heroId of PLAYABLE_CHARACTER_IDS) {
      let capturedCharId = '';
      const fakeEngine = {
        setLoadout: (_side: string, cid: string) => {
          capturedCharId = cid;
        },
      };
      GameEngine.prototype.setPlayerCharacter.call(fakeEngine, heroId);
      expect(capturedCharId).toBe(heroId);
    }

    // 2. 模拟旧版本 localStorage 中混入历史角色 ID（yao_yin / lin_yin / chi_yan）与空记录，loadCareerProfile 平滑迁移零崩溃
    const origWindow = (globalThis as unknown as { window?: unknown }).window;
    (globalThis as unknown as { window: unknown }).window = {
      localStorage: {
        getItem: () =>
          JSON.stringify({
            totalXp: 520,
            avatarCharId: 'yao_yin',
            recentMatches: [
              null,
              { id: 'bad_1', playerCharId: 'invalid_hero' },
              {
                id: 'ok_1',
                timestamp: 1000,
                mode: 'match',
                ruleVariant: 'surge',
                arena: 'sunshine_coast',
                playerCharId: 'lin_yin',
                aiCharId: 'chi_yan',
                playerScore: 11,
                aiScore: 7,
                won: true,
                grade: 'S',
                xpEarned: 160,
              },
            ],
          }),
      },
    };
    try {
      const loaded = loadCareerProfile();
      expect(loaded.avatarCharId).toBe('momo');
      expect(loaded.recentMatches).toHaveLength(1);
      expect(loaded.recentMatches[0].id).toBe('ok_1');
      expect(loaded.recentMatches[0].playerCharId).toBe('momo');
      expect(loaded.recentMatches[0].aiCharId).toBe('huohuo');
    } finally {
      (globalThis as unknown as { window?: unknown }).window = origWindow;
    }

    // 3. GLB 空网格拒绝与三层材质分类校验
    expect(validateRenderableHierarchy(new THREE.Group())).toBe(false);
    const validGroup = new THREE.Group();
    validGroup.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
    expect(validateRenderableHierarchy(validGroup)).toBe(true);

    expect(classifyMaterialSurface('handle_grip', 'rubber_wrap', 'metallic_paddle')).toBe(
      'soft_grip',
    );
    expect(classifyMaterialSurface('paddle_rim', 'alloy_frame', 'shell')).toBe(
      'metallic_paddle',
    );
    expect(classifyMaterialSurface('figurine_torso', 'pearl_coat', 'shell')).toBe(
      'shell',
    );
  });
});
