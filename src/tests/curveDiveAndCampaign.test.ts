import { describe, expect, it } from 'vitest';
import { ARENA_THEME_IDS, ARENA_THEMES } from '../config/arenaConfig';
import { DEFAULT_PHYSICS_CONFIG } from '../config/physicsConfig';
import {
  CHARACTER_ROSTER,
  MASTERS_ROBOT_IDS,
  PLAYABLE_CHARACTER_IDS,
  isPlayableCharacter,
} from '../config/rosterConfig';
import { BallState } from '../types/gameTypes';
import {
  GRAND_PRIX_TEMPLATE,
  TRIAL_MISSIONS,
  TournamentManager,
  TrialsManager,
  WORLD_TOUR_TEMPLATE,
} from '../modes/campaignModes';
import {
  createIdleBallState,
  predictTrajectory,
  stepBall,
} from '../physics/ballPhysics';
import {
  DEFAULT_CAMERA_BASIS,
  createInitialPlayerState,
  updatePlayer,
} from '../player/playerController';
import { computeShotLaunch, evaluateSwingContact } from '../shot/shotSystem';

describe('V2.0 香蕉侧旋球、鱼跃飞扑、动态赛场物理与单机生涯模式', () => {
  it('高速香蕉侧旋球（Curve Slice）具备明显外拉内拐的横向马格努斯弧线并合法过网入界', () => {
    const player = createInitialPlayerState();
    player.pos = { x: 1.2, y: 0, z: 5.6 };
    player.lockedShotButton = 'curve';
    player.lockedChargeRatio = 0.58;
    player.lockedAim = { x: -0.16, y: 0, z: -0.987 };

    const ball = {
      ...createIdleBallState(),
      active: true,
      resting: false,
      pos: { x: 1.2, y: 0.92, z: 5.4 },
    };

    const launch = computeShotLaunch({
      player,
      ball,
      contactPos: ball.pos,
      timing: 'PERFECT',
      isScramble: false,
    });

    expect(launch.resolvedShotType).toBe('curve');
    expect(Math.abs(launch.spin.y)).toBeGreaterThan(45);

    const curvedBall = {
      ...ball,
      vel: launch.vel,
      spin: launch.spin,
      lastHitBy: 'player' as const,
    };
    const pred = predictTrajectory(curvedBall, DEFAULT_PHYSICS_CONFIG, 3.0, 2);
    expect(pred.hitNet).toBe(false);
    expect(pred.firstBounce).not.toBeNull();
    expect(pred.firstBounce?.zone).toBe('in_opponent');

    // 验证飞行途中横向速度在马格努斯侧旋作用下发生明显弯折
    const initialVx = launch.vel.x;
    let sim: BallState = curvedBall;
    for (let i = 0; i < 65; i++) {
      sim = stepBall(sim, DEFAULT_PHYSICS_CONFIG.fixedDt, DEFAULT_PHYSICS_CONFIG).next;
    }
    expect(Math.abs(sim.vel.x - initialVx)).toBeGreaterThan(1.4);
  });

  it('星穹沉坠场（星砂重力拍）过网急坠低弹跳，以及竹林流风与赛博超频加速环物理生效', () => {
    // 1. 星砂重力拍过网后低弹跳死球
    const sinkerBall = {
      ...createIdleBallState(),
      active: true,
      resting: false,
      lastHitBy: 'player' as const,
      overdrivePaddle: 'star_clock' as const,
      pos: { x: 0, y: 0.4, z: -3.2 },
      vel: { x: 0, y: -5.5, z: -11.0 },
      spin: { x: -30, y: 0, z: 0 },
    };
    let sim: BallState = sinkerBall;
    let bouncedVy = 0;
    for (let i = 0; i < 40; i++) {
      const res = stepBall(sim, DEFAULT_PHYSICS_CONFIG.fixedDt, DEFAULT_PHYSICS_CONFIG);
      sim = res.next;
      if (res.events.some((e) => e.type === 'BallBounce')) {
        bouncedVy = sim.vel.y;
        break;
      }
    }
    expect(bouncedVy).toBeGreaterThan(0);
    expect(bouncedVy).toBeLessThan(2.2);

    // 2. 赛博天台球网高空超频加速环（PortalBoost）触发球速飙升
    const ringBall = {
      ...createIdleBallState(),
      active: true,
      resting: false,
      lastHitBy: 'player' as const,
      pos: { x: 0.1, y: 1.5, z: 0.12 },
      vel: { x: 0, y: 0.5, z: -15.0 },
    };
    const portalRes = stepBall(
      ringBall,
      DEFAULT_PHYSICS_CONFIG.fixedDt * 2,
      DEFAULT_PHYSICS_CONFIG,
      {
        windAccelX: 2.0,
        portalRing: { x: 0, y: 1.55, radius: 0.68 },
      },
    );
    expect(portalRes.events.some((e) => e.type === 'PortalBoost')).toBe(true);
    expect(Math.abs(portalRes.next.vel.z)).toBeGreaterThan(18.5);
    expect(portalRes.next.vel.x).toBeGreaterThan(0);
  });

  it('鱼跃飞扑救球（Trick Dive）可延长 1.15m 极限触球半径并回出高弧度过渡救险球', () => {
    const p = createInitialPlayerState();
    p.pos = { x: 0, y: 0, z: 5.0 };
    const farBall = {
      ...createIdleBallState(),
      active: true,
      resting: false,
      lastHitBy: 'ai' as const,
      pos: { x: 2.15, y: 0.45, z: 5.0 },
    };

    // 移动中触发飞扑
    updatePlayer(
      p,
      {
        moveX: 1,
        moveZ: 0,
        sprint: true,
        leftDown: false,
        rightDown: false,
        justPressedLeft: false,
        justPressedRight: false,
        dive: true,
        aimDir: { x: 0, y: 0, z: -1 },
      },
      DEFAULT_CAMERA_BASIS,
      farBall,
      1 / 120,
    );
    expect(p.phase).toBe('diving');
    expect(p.vel.x).toBeGreaterThan(8.5);

    const contact = evaluateSwingContact(p, farBall, farBall.pos);
    expect(contact.hit).toBe(true);
    expect(contact.isTrickDive).toBe(true);

    const saveShot = computeShotLaunch({
      player: p,
      ball: farBall,
      contactPos: contact.contactPos,
      timing: contact.timing,
      isScramble: true,
      isTrickDive: true,
    });
    expect(saveShot.vel.y).toBeGreaterThan(5.5);
    expect(saveShot.vel.z).toBeLessThan(-9.0);
  });

  it('破界大师杯 4 轮全机器 BOSS 晋级、世界巡回赛 4 站无机器人避镜像与试炼 5 关全非机器人准确无误', () => {
    // 1. 破界大师杯：全部 4 轮均为专属科幻悬浮机甲 BOSS（bot_bobo -> bot_papa -> bot_dudu -> bot_kaka）且横跨全部 4 座独立体育馆无重复
    expect(ARENA_THEME_IDS).toEqual([
      'sunshine_coast',
      'bamboo_courtyard',
      'crimson_arena',
      'cyber_rooftop',
    ]);
    expect(ARENA_THEMES.crimson_arena.name).toBe('炽阳红土大满贯馆');
    expect(GRAND_PRIX_TEMPLATE.map((r) => r.opponentCharId)).toEqual(MASTERS_ROBOT_IDS);
    expect(GRAND_PRIX_TEMPLATE.map((r) => r.arenaId)).toEqual(ARENA_THEME_IDS);
    for (const r of GRAND_PRIX_TEMPLATE) {
      expect(CHARACTER_ROSTER[r.opponentCharId].isRobot).toBe(true);
      expect(CHARACTER_ROSTER[r.opponentCharId].mastersBossOnly).toBe(true);
    }

    const tour = new TournamentManager();
    const r1 = tour.startTournament('masters', 'momo');
    expect(tour.getCampaignKind()).toBe('masters');
    expect(r1.roundIndex).toBe(0);
    expect(r1.opponentCharId).toBe('bot_bobo');
    expect(r1.arenaId).toBe('sunshine_coast');

    expect(tour.onMatchFinished(true)).toBe('next_round');
    const r2 = tour.advanceToNextRound();
    expect(r2.opponentCharId).toBe('bot_papa');
    expect(r2.arenaId).toBe('bamboo_courtyard');
    expect(tour.onMatchFinished(true)).toBe('next_round');
    const r3 = tour.advanceToNextRound();
    expect(r3.opponentCharId).toBe('bot_dudu');
    expect(r3.arenaId).toBe('crimson_arena');
    expect(tour.onMatchFinished(true)).toBe('next_round');
    const r4 = tour.advanceToNextRound();
    expect(r4.opponentCharId).toBe('bot_kaka');
    expect(r4.arenaId).toBe('cyber_rooftop');
    expect(tour.onMatchFinished(true)).toBe('champion');
    expect(tour.getSnapshot().championWon).toBe(true);

    // 2. 世界巡回赛：4 站纯非机器人全明星，横跨全部 4 座体育馆无重复，且针对任意 6 位玩家角色均自动避开镜像
    expect(WORLD_TOUR_TEMPLATE).toHaveLength(4);
    expect(WORLD_TOUR_TEMPLATE.map((r) => r.arenaId)).toEqual(ARENA_THEME_IDS);
    for (const playerCid of PLAYABLE_CHARACTER_IDS) {
      const wt = new TournamentManager();
      wt.startTournament('world_tour', playerCid);
      expect(wt.getCampaignKind()).toBe('world_tour');
      const snap = wt.getSnapshot();
      expect(snap.campaignKind).toBe('world_tour');
      expect(snap.rounds).toHaveLength(4);

      const oppIds = snap.rounds.map((r) => r.opponentCharId);
      expect(new Set(oppIds).size).toBe(4);
      for (const oppId of oppIds) {
        expect(oppId).not.toBe(playerCid);
        expect(isPlayableCharacter(oppId)).toBe(true);
        expect(CHARACTER_ROSTER[oppId].isRobot).toBe(false);
      }
    }

    // 3. 试炼塔 5 关：全部对手均为非机器人全明星，且目标统计精准
    expect(TRIAL_MISSIONS).toHaveLength(5);
    for (const tm of TRIAL_MISSIONS) {
      expect(isPlayableCharacter(tm.opponentCharId)).toBe(true);
      expect(CHARACTER_ROSTER[tm.opponentCharId].isRobot).toBe(false);
    }

    const trials = new TrialsManager();
    trials.startMission(1);
    trials.recordEvent({ shotType: 'curve', inCourt: true });
    trials.recordEvent({ shotType: 'curve', inCourt: true });
    expect(trials.getSnapshot().completed).toBe(false);
    trials.recordEvent({ shotType: 'curve', inCourt: true });
    expect(trials.getSnapshot().completed).toBe(true);
  });
});
