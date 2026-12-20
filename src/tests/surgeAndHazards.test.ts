import { describe, expect, it } from 'vitest';
import { DEFAULT_PHYSICS_CONFIG } from '../config/physicsConfig';
import {
  CHARACTER_IDS,
  CHARACTER_ROSTER,
  CORE_PADDLES,
  CORE_PADDLE_IDS,
  DEFAULT_PLAYER_CHAR_ID,
  MASTERS_ROBOT_IDS,
  PLAYABLE_CHARACTER_IDS,
  isPlayableCharacter,
  normalizeLegacyCharacterId,
} from '../config/rosterConfig';
import { createIdleBallState, predictTrajectory } from '../physics/ballPhysics';
import { computeShotLaunch } from '../shot/shotSystem';
import {
  createInitialAiState,
  createInitialPlayerState,
} from '../player/playerController';
import {
  FLOW_TIME_SCALE,
  SURGE_MAX,
  checkHoloCloneIntercept,
  evaluateStabilityGuardOnHit,
  gainSurge,
  maybeCreateBreakBeacon,
  tickHazardsAndAffectActors,
  triggerOverdriveOnBounce,
  triggerOverdriveOnLaunch,
  tryArmOverdrive,
  updateFlowShift,
} from '../surge/surgeSystem';
import { CourtHazardZone } from '../types/gameTypes';

describe('V2.0 超频聚能、心流感知、定力弹反与十把共鸣球拍机关', () => {
  it('10 位全新 Q 版角色（6 全明星 + 4 大师杯机器 BOSS）与 10 把本命拍配置完整，彻底移除瑶音且机器 BOSS 不可自选', () => {
    expect(CHARACTER_IDS).toHaveLength(10);
    expect(PLAYABLE_CHARACTER_IDS).toHaveLength(6);
    expect(MASTERS_ROBOT_IDS).toHaveLength(4);
    expect(CORE_PADDLE_IDS).toHaveLength(10);
    expect(MASTERS_ROBOT_IDS).toEqual([
      'bot_bobo',
      'bot_papa',
      'bot_dudu',
      'bot_kaka',
    ]);
    expect(MASTERS_ROBOT_IDS.map((id) => CHARACTER_ROSTER[id].name)).toEqual([
      '零号·白星',
      '翠影·疾风号',
      '星冕·薇拉',
      '曜星·V型',
    ]);
    expect(
      MASTERS_ROBOT_IDS.map((id) => CORE_PADDLES[CHARACTER_ROSTER[id].signaturePaddleId].name),
    ).toEqual(['星环磁芯拍', '翠刃疾风拍', '星冕星盘拍', '曜星矢量拍']);

    // 彻底移除旧角色瑶音与 forest_antler
    expect(CHARACTER_IDS as string[]).not.toContain('yao_yin');
    expect(CORE_PADDLE_IDS as string[]).not.toContain('forest_antler');
    for (const cid of CHARACTER_IDS) {
      const c = CHARACTER_ROSTER[cid];
      expect(c.name).not.toContain('瑶');
      expect(c.bio).not.toContain('瑶');
      expect(c.portraitUrl).toMatch(/^\/textures\/qstyle\/char_.*\.png$/);
      const pad = CORE_PADDLES[c.signaturePaddleId];
      expect(pad).toBeDefined();
      expect(pad.portraitUrl).toMatch(/^\/textures\/qstyle\/paddle_.*\.png$/);
      expect(c.speedMult).toBeGreaterThanOrEqual(0.92);
      expect(c.speedMult).toBeLessThanOrEqual(1.15);
      expect(c.powerMult).toBeGreaterThanOrEqual(0.92);
      expect(c.powerMult).toBeLessThanOrEqual(1.15);
      expect(c.spinMult).toBeGreaterThanOrEqual(0.92);
      expect(c.spinMult).toBeLessThanOrEqual(1.15);
    }

    for (const cid of PLAYABLE_CHARACTER_IDS) {
      expect(CHARACTER_ROSTER[cid].isRobot).toBe(false);
      expect(CHARACTER_ROSTER[cid].mastersBossOnly).toBe(false);
      expect(isPlayableCharacter(cid)).toBe(true);
    }
    for (const botId of MASTERS_ROBOT_IDS) {
      expect(CHARACTER_ROSTER[botId].isRobot).toBe(true);
      expect(CHARACTER_ROSTER[botId].mastersBossOnly).toBe(true);
      expect(isPlayableCharacter(botId)).toBe(false);
      expect(normalizeLegacyCharacterId(botId, true)).toBe(DEFAULT_PLAYER_CHAR_ID);
    }
    expect(normalizeLegacyCharacterId('yao_yin', true)).toBe('momo');
    expect(normalizeLegacyCharacterId('lin_yin', true)).toBe('momo');
  });

  it('聚能槽充能、心流感知慢放消耗与满能量 F 键上膛逻辑严密', () => {
    const p = createInitialPlayerState();
    expect(FLOW_TIME_SCALE).toBeCloseTo(0.38, 2);

    // 能量不足 10 时无法开启心流，也无法上膛绝技
    gainSurge(p, 6);
    expect(updateFlowShift(p, true, 0.1, true)).toBe(false);
    expect(tryArmOverdrive(p, true)).toBe(false);

    // 充能至 50 后按住 E 可稳定进入心流并按秒消耗聚能
    gainSurge(p, 44);
    expect(p.surgeEnergy).toBe(50);
    expect(updateFlowShift(p, true, 0.5, true)).toBe(true);
    expect(p.flowActive).toBe(true);
    expect(p.surgeEnergy).toBeLessThan(50);

    // 充能至 100 后可成功激活破界超频绝技上膛（标准模式 classic 下禁止激活）
    gainSurge(p, 100);
    expect(p.surgeEnergy).toBe(SURGE_MAX);
    expect(tryArmOverdrive(p, false)).toBe(false);
    expect(tryArmOverdrive(p, true)).toBe(true);
    expect(p.overdriveArmed).toBe(true);
    expect(p.flowActive).toBe(false);
  });

  it('定力护盾与卸力弹反：绿区完美时机无伤反充能，仓促硬接爆米花烈焰重炮扣2格并破防失衡', () => {
    const defender = createInitialPlayerState();
    const powerBall = {
      ...createIdleBallState(),
      active: true,
      resting: false,
      powerStrike: true,
      overdrivePaddle: 'flame_pop' as const,
    };

    // 1. 开启心流下 GOOD 时机也可触发完美卸力弹反
    defender.flowActive = true;
    defender.surgeEnergy = 20;
    const parryRes = evaluateStabilityGuardOnHit(defender, powerBall, 'GOOD', true);
    expect(parryRes.isParry).toBe(true);
    expect(parryRes.guardDamage).toBe(0);
    expect(defender.stabilityGuard).toBe(3);
    expect(defender.surgeEnergy).toBe(38);

    // 2. 未开心流且 LATE 仓促硬接爆米花烈焰球：直接扣 2 格护盾（剩余 1 格）
    defender.flowActive = false;
    const hit1 = evaluateStabilityGuardOnHit(defender, powerBall, 'LATE', true);
    expect(hit1.isParry).toBe(false);
    expect(hit1.guardDamage).toBe(2);
    expect(hit1.guardBroken).toBe(false);
    expect(defender.stabilityGuard).toBe(1);

    // 3. 再次仓促硬接：护盾归零触发破防失衡（stagger）
    const hit2 = evaluateStabilityGuardOnHit(defender, powerBall, 'EARLY', true);
    expect(hit2.guardBroken).toBe(true);
    expect(defender.stabilityGuard).toBe(0);
    expect(defender.phase).toBe('stagger');
  });

  it('共鸣核心拍发射与落点机关：泡泡幻影、全息分身、冰面打滑、火圈减速、泡泡浪涌推斥与起跳躲震波', () => {
    const p = createInitialPlayerState();
    p.stabilityGuard = 2;
    const ai = createInitialAiState();
    const ball = { ...createIdleBallState(), active: true, resting: false };
    const hazards: CourtHazardZone[] = [];
    let nextId = 1;

    // 1. 蜜桃双星拍生成双生泡泡影偏移，云朵磁浮拍部署全息协防分身
    nextId = triggerOverdriveOnLaunch('peach_prism', 'player', p, ball, hazards, nextId);
    expect(ball.mirageOffset).not.toBeNull();
    nextId = triggerOverdriveOnLaunch('cloud_core', 'player', p, ball, hazards, nextId);
    const clone = hazards.find((h) => h.kind === 'holo_clone')!;
    expect(clone).toBeDefined();

    // 全息分身遵守两跳规则：第 2 拍未落地不抢截；第 3 拍以后进入半径自动拦截
    const incoming = {
      ...ball,
      lastHitBy: 'ai' as const,
      pos: { x: clone.pos.x + 0.3, y: 1.0, z: clone.pos.z },
      bounceCountOnSide: 0,
    };
    expect(checkHoloCloneIntercept(hazards, incoming, 2)).toBeNull();
    expect(checkHoloCloneIntercept(hazards, incoming, 3)).not.toBeNull();

    // 2. 奶油气泡拍落点生成冰面、爆米花烈焰拍落点生成减速火圈、泡泡喷射拍产生浪涌推斥
    nextId = triggerOverdriveOnBounce(
      'cream_bubble',
      'player',
      { x: 0, y: 0, z: -4.5 },
      ai,
      hazards,
      nextId,
    ).nextId;
    ai.pos = { x: 0, y: 0, z: -4.5 };
    const mods = tickHazardsAndAffectActors(hazards, p, ai, 0.1);
    expect(mods.aiMod.onIce).toBe(true);

    nextId = triggerOverdriveOnBounce(
      'flame_pop',
      'player',
      { x: 0.2, y: 0, z: -4.4 },
      ai,
      hazards,
      nextId,
    ).nextId;
    const blazeMods = tickHazardsAndAffectActors(hazards, p, ai, 0.1);
    expect(blazeMods.aiMod.speedMult).toBeLessThan(0.8);

    ai.vel.x = 0;
    ai.pos = { x: 0.6, y: 0, z: -4.0 };
    nextId = triggerOverdriveOnBounce(
      'bubble_jet',
      'player',
      { x: 0, y: 0, z: -4.0 },
      ai,
      hazards,
      nextId,
    ).nextId;
    expect(ai.vel.x).toBeGreaterThan(4.0);

    // 3. 王者重锤拍咚咚震地波：地面对手被震晕，起跳滞空（y > 0.08）可完美免疫！
    ai.pos = { x: 0.5, y: 0, z: -4.2 };
    const stunGround = triggerOverdriveOnBounce(
      'crown_hammer',
      'player',
      { x: 0.4, y: 0, z: -4.2 },
      ai,
      hazards,
      nextId,
    );
    expect(stunGround.stunnedOpponent).toBe(true);
    expect(ai.phase).toBe('stagger');

    ai.phase = 'idle';
    ai.pos = { x: 0.5, y: 0.35, z: -4.2 };
    const dodgeAir = triggerOverdriveOnBounce(
      'crown_hammer',
      'player',
      { x: 0.4, y: 0, z: -4.2 },
      ai,
      hazards,
      stunGround.nextId,
    );
    expect(dodgeAir.stunnedOpponent).toBe(false);
    expect(ai.phase).toBe('idle');

    // 4. 破绽强攻信标生成于合法非禁区范围
    const beacon = maybeCreateBreakBeacon(
      'player',
      { x: 1.1, y: 0, z: 3.8 },
      true,
      true,
    );
    expect(beacon).not.toBeNull();
  });

  it('10 把本命拍破界绝技在近网、中场与底线三个标准站位均稳定过网且首跳落入对方合法深区', () => {
    const depths = [2.3, 3.8, 6.5];
    for (const cid of CHARACTER_IDS) {
      const charProf = CHARACTER_ROSTER[cid];
      const paddleId = charProf.signaturePaddleId;
      for (const zPos of depths) {
        const p = createInitialPlayerState();
        p.pos = { x: 0, y: 0, z: zPos };
        p.lockedAim = { x: 0, y: 0, z: -1 };
        p.lockedChargeRatio = 0.72;
        p.lockedFootworkStability = 1.0;
        p.lockedInSweetSpot = true;
        p.lockedShotButton = 'left';
        p.overdriveArmed = true;

        const contactPos = { x: 0, y: 0.95, z: zPos };
        const incoming = {
          ...createIdleBallState(),
          pos: contactPos,
          active: true,
          resting: false,
        };
        const launch = computeShotLaunch({
          player: p,
          ball: incoming,
          contactPos,
          timing: 'PERFECT',
          isScramble: false,
          overdrivePaddleId: paddleId,
          charPowerMult: charProf.powerMult,
          charSpinMult: charProf.spinMult,
          randomJitter: 0,
        });
        expect(launch.resolvedShotType).toBe('overdrive');

        const pred = predictTrajectory(
          {
            pos: contactPos,
            vel: launch.vel,
            spin: launch.spin,
            active: true,
            resting: false,
            lastHitBy: 'player',
            bounceCountOnSide: 0,
            overdrivePaddle: paddleId,
            powerStrike: true,
          },
          DEFAULT_PHYSICS_CONFIG,
          2.6,
          1,
          0.55,
          DEFAULT_PHYSICS_CONFIG.fixedDt,
        );

        expect(
          pred.hitNet,
          `${paddleId} at z=${zPos} hit net`,
        ).toBe(false);
        expect(
          pred.firstBounce,
          `${paddleId} at z=${zPos} missing bounce`,
        ).not.toBeNull();
        expect(
          pred.firstBounce!.zone,
          `${paddleId} at z=${zPos} landed ${pred.firstBounce!.zone} (${pred.firstBounce!.pos.x.toFixed(2)}, ${pred.firstBounce!.pos.z.toFixed(2)})`,
        ).toBe('in_opponent');
      }
    }
  });
});
