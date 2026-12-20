import { describe, expect, it } from 'vitest';
import { DEFAULT_PHYSICS_CONFIG } from '../config/physicsConfig';
import { DEFAULT_CHARGE_CONFIG, SWING_TIMING } from '../config/shotConfig';
import { computeAimDirection } from '../input/inputManager';
import { createIdleBallState, predictTrajectory, stepBall } from '../physics/ballPhysics';
import {
  DEFAULT_CAMERA_BASIS,
  createInitialPlayerState,
  updatePlayer,
} from '../player/playerController';
import {
  computeShotLaunch,
  evaluateSwingContact,
  isSmashEligible,
} from '../shot/shotSystem';
import { BallState } from '../types/gameTypes';

describe('键鼠输入、蓄力、接触与六种核心校验', () => {
  it('WASD 斜向移动归一化，速度与正向移动一致', () => {
    const idleBall = createIdleBallState();
    const cardinalPlayer = createInitialPlayerState();
    const diagPlayer = createInitialPlayerState();

    for (let i = 0; i < 60; i++) {
      updatePlayer(
        cardinalPlayer,
        {
          moveX: 0,
          moveZ: 1,
          sprint: false,
          leftDown: false,
          rightDown: false,
          justPressedLeft: false,
          justPressedRight: false,
          aimDir: { x: 0, y: 0, z: -1 },
        },
        DEFAULT_CAMERA_BASIS,
        idleBall,
        1 / 120,
      );
      updatePlayer(
        diagPlayer,
        {
          moveX: 1,
          moveZ: 1,
          sprint: false,
          leftDown: false,
          rightDown: false,
          justPressedLeft: false,
          justPressedRight: false,
          aimDir: { x: 0, y: 0, z: -1 },
        },
        DEFAULT_CAMERA_BASIS,
        idleBall,
        1 / 120,
      );
    }

    const speedCard = Math.hypot(cardinalPlayer.vel.x, cardinalPlayer.vel.z);
    const speedDiag = Math.hypot(diagPlayer.vel.x, diagPlayer.vel.z);
    expect(Math.abs(speedCard - speedDiag)).toBeLessThan(1e-5);
  });

  it('同一射线方向上鼠标投影点远近（2m/5m/15m）不改变击球方向与初速度', () => {
    const origin = { x: 0.4, y: 0, z: 5.5 };
    const fallback = { x: 0, y: 0, z: -1 };
    const dirSlopeX = 0.3;
    const dirSlopeZ = -0.95;

    const aim2 = computeAimDirection(
      origin,
      { x: origin.x + dirSlopeX * 2, y: 0, z: origin.z + dirSlopeZ * 2 },
      fallback,
    );
    const aim5 = computeAimDirection(
      origin,
      { x: origin.x + dirSlopeX * 5, y: 0, z: origin.z + dirSlopeZ * 5 },
      fallback,
    );
    const aim15 = computeAimDirection(
      origin,
      { x: origin.x + dirSlopeX * 15, y: 0, z: origin.z + dirSlopeZ * 15 },
      fallback,
    );

    expect(Math.abs(aim2.x - aim5.x)).toBeLessThan(1e-9);
    expect(Math.abs(aim5.z - aim15.z)).toBeLessThan(1e-9);

    const ball: BallState = {
      ...createIdleBallState(),
      pos: { x: 0.6, y: 0.9, z: 5.3 },
      active: true,
      resting: false,
    };

    const pShort = createInitialPlayerState();
    pShort.lockedAim = aim2;
    pShort.lockedChargeRatio = 0.55;
    pShort.lockedShotButton = 'left';

    const pFar = createInitialPlayerState();
    pFar.lockedAim = aim15;
    pFar.lockedChargeRatio = 0.55;
    pFar.lockedShotButton = 'left';

    const launchShort = computeShotLaunch({
      player: pShort,
      ball,
      contactPos: ball.pos,
      timing: 'PERFECT',
      isScramble: false,
    });
    const launchFar = computeShotLaunch({
      player: pFar,
      ball,
      contactPos: ball.pos,
      timing: 'PERFECT',
      isScramble: false,
    });

    expect(Math.abs(launchShort.speed - launchFar.speed)).toBeLessThan(1e-9);
    expect(Math.abs(launchShort.vel.z - launchFar.vel.z)).toBeLessThan(1e-9);
  });

  it('蓄力单调递增且满蓄力（0.65s）保持在 1.0，不循环归零也不自动挥拍', () => {
    const ball = createIdleBallState();
    const player = createInitialPlayerState();

    const ratios: number[] = [];
    for (let step = 0; step < 120; step++) {
      updatePlayer(
        player,
        {
          moveX: 0,
          moveZ: 0,
          sprint: false,
          leftDown: true,
          rightDown: false,
          justPressedLeft: step === 0,
          justPressedRight: false,
          aimDir: { x: 0, y: 0, z: -1 },
        },
        DEFAULT_CAMERA_BASIS,
        ball,
        1 / 120,
        DEFAULT_CHARGE_CONFIG,
      );
      ratios.push(player.chargeRatio);
    }

    expect(ratios[20]).toBeGreaterThan(ratios[5]);
    expect(ratios[50]).toBeGreaterThan(ratios[20]);
    expect(player.chargeRatio).toBe(1);
    expect(player.phase).toBe('charging');
  });

  it('球超出有效接触范围时挥空（MISS），且不会修改球速', () => {
    const player = createInitialPlayerState();
    player.phase = 'active';
    player.phaseElapsed = SWING_TIMING.activeDuration * 0.45;

    const farBall: BallState = {
      ...createIdleBallState(),
      pos: { x: 0.2, y: 1.0, z: 2.0 }, // 距离底线玩家超过 4 米
      vel: { x: 0, y: -1, z: 12 },
      active: true,
      resting: false,
    };

    const contact = evaluateSwingContact(player, farBall, farBall.pos);
    expect(contact.hit).toBe(false);
    expect(contact.timing).toBe('MISS');
    expect(farBall.vel.z).toBe(12);
  });

  it('单次挥拍在 active 窗口连续多帧检测最多只触发一次有效击球', () => {
    const player = createInitialPlayerState();
    player.phase = 'active';
    player.phaseElapsed = SWING_TIMING.activeDuration * 0.45;
    player.hasHitInCurrentSwing = false;

    const ball: BallState = {
      ...createIdleBallState(),
      pos: { x: player.pos.x + 0.25, y: 0.95, z: player.pos.z - 0.15 },
      active: true,
      resting: false,
    };

    let hits = 0;
    for (let f = 0; f < 10; f++) {
      const res = evaluateSwingContact(player, ball, ball.pos);
      if (res.hit) {
        hits += 1;
        player.hasHitInCurrentSwing = true;
      }
    }
    expect(hits).toBe(1);
  });

  it.each([
    { name: '低球轻碰', z: 2.3, y: 0.65, charge: 0.3, hitNet: true, zone: 'kitchen_player' },
    { name: '低球强挥', z: 2.3, y: 0.65, charge: 0.85, hitNet: false, zone: 'out' },
    { name: '贴网高球轻碰仍下网', z: 0.6, y: 1.3, charge: 0.32, hitNet: true, zone: 'kitchen_player' },
  ])('红圈接触后的实际球路：$name', ({ z, y, charge, hitNet, zone }) => {
    const player = createInitialPlayerState();
    player.lockedAim = { x: 0, y: 0, z: -1 };
    player.lockedChargeRatio = charge;
    const ball: BallState = {
      ...createIdleBallState(),
      pos: { x: 0, y, z },
      active: true,
      resting: false,
    };
    for (const button of ['left', 'right'] as const) {
      player.lockedShotButton = button;
      const { vel, spin } = computeShotLaunch({
        player, ball, contactPos: ball.pos, timing: 'LATE', isScramble: true, contactZone: 'red',
      });
      const trajectory = predictTrajectory({ ...ball, vel, spin }, DEFAULT_PHYSICS_CONFIG);
      expect(trajectory.hitNet).toBe(hitNet);
      expect(trajectory.firstBounce?.zone).toBe(zone);
    }
  });

  it.each([
    { name: '贴网低球', z: 0.42, y: 0.2, charge: 0.3, aimX: 0, isScramble: false },
    { name: '前场斜线', z: 1.15, y: 0.6, charge: 0.55, aimX: 0.17, isScramble: false },
    { name: '黄圈救球', z: 2.85, y: 0.3, charge: 0.55, aimX: 0.26, isScramble: true },
  ])('右键挑球在$name时能抬高弧线并落进对面非截击区', ({
    z, y, charge, aimX, isScramble,
  }) => {
    const player = createInitialPlayerState();
    player.lockedShotButton = 'right';
    player.lockedAim = { x: aimX, y: 0, z: -Math.sqrt(1 - aimX * aimX) };
    player.lockedChargeRatio = charge;
    const ball: BallState = {
      ...createIdleBallState(),
      pos: { x: 0, y, z },
      active: true,
      resting: false,
    };
    const { vel, spin, resolvedShotType } = computeShotLaunch({
      player, ball, contactPos: ball.pos, timing: 'GOOD', isScramble,
    });
    const trajectory = predictTrajectory({ ...ball, vel, spin }, DEFAULT_PHYSICS_CONFIG);
    const bounce = trajectory.firstBounce;
    const apex = Math.max(...trajectory.points
      .filter((point) => bounce && point.time < bounce.time)
      .map((point) => point.pos.y));

    expect(resolvedShotType).toBe('dink');
    expect(trajectory.hitNet).toBe(false);
    expect(bounce?.zone).toBe('kitchen_opponent');
    expect(apex).toBeGreaterThan(1.35);
  });

  it('挑球保留鼠标方向和蓄力带来的落点差异', () => {
    const player = createInitialPlayerState();
    player.lockedShotButton = 'right';
    const ball: BallState = {
      ...createIdleBallState(),
      pos: { x: 0, y: 0.65, z: 2.6 },
      active: true,
      resting: false,
    };
    const launch = (charge: number, aimX: number) => {
      player.lockedAim = { x: aimX, y: 0, z: -Math.sqrt(1 - aimX * aimX) };
      player.lockedChargeRatio = charge;
      return computeShotLaunch({
        player, ball, contactPos: ball.pos, timing: 'GOOD', isScramble: false,
      });
    };
    const short = launch(0.2, 0);
    const deep = launch(0.6, 0);
    const angled = launch(0.6, 0.37);
    const shortBounce = predictTrajectory({ ...ball, ...short }, DEFAULT_PHYSICS_CONFIG).firstBounce;
    const deepBounce = predictTrajectory({ ...ball, ...deep }, DEFAULT_PHYSICS_CONFIG).firstBounce;
    const angledBounce = predictTrajectory({ ...ball, ...angled }, DEFAULT_PHYSICS_CONFIG).firstBounce;

    expect(shortBounce?.zone).toBe('kitchen_opponent');
    expect(deepBounce?.zone).toBe('kitchen_opponent');
    expect(angledBounce?.zone).toBe('kitchen_opponent');
    expect(deepBounce!.pos.z).toBeLessThan(shortBounce!.pos.z - 0.35);
    expect(angledBounce!.pos.x).toBeGreaterThan(deepBounce!.pos.x + 1);
    expect(angled.speed).toBeCloseTo(deep.speed, 8);
  });

  it('Drive / Dink / Smash / Serve 具有明显轨迹差异，且低球不会误触发扣杀', () => {
    const player = createInitialPlayerState();
    player.pos = { x: 0, y: 0, z: 3.0 };
    player.lockedAim = { x: 0, y: 0, z: -1 };
    player.lockedChargeRatio = 0.55;

    const lowBall: BallState = {
      ...createIdleBallState(),
      pos: { x: 0.25, y: 0.8, z: 2.85 },
      active: true,
      resting: false,
    };
    const highBall: BallState = {
      ...createIdleBallState(),
      pos: { x: 0.25, y: 1.85, z: 2.85 },
      active: true,
      resting: false,
    };

    expect(isSmashEligible(lowBall, player)).toBe(false);
    expect(isSmashEligible(highBall, player)).toBe(true);

    // Drive
    player.lockedShotButton = 'left';
    player.lockedIsServe = false;
    const driveLaunch = computeShotLaunch({
      player,
      ball: lowBall,
      contactPos: lowBall.pos,
      timing: 'PERFECT',
      isScramble: false,
    });
    expect(driveLaunch.resolvedShotType).toBe('drive');

    // Smash
    const smashLaunch = computeShotLaunch({
      player,
      ball: highBall,
      contactPos: highBall.pos,
      timing: 'PERFECT',
      isScramble: false,
    });
    expect(smashLaunch.resolvedShotType).toBe('smash');
    expect(smashLaunch.vel.y).toBeLessThan(0);

    // Dink
    player.lockedShotButton = 'right';
    const dinkLaunch = computeShotLaunch({
      player,
      ball: lowBall,
      contactPos: lowBall.pos,
      timing: 'PERFECT',
      isScramble: false,
    });
    expect(dinkLaunch.resolvedShotType).toBe('dink');
    expect(dinkLaunch.speed).toBeLessThan(driveLaunch.speed);

    // Serve
    player.pos = { x: 1.5, y: 0, z: 6.95 };
    player.lockedShotButton = 'left';
    player.lockedIsServe = true;
    const servePos = { x: 1.8, y: 0.88, z: 6.79 };
    const serveLaunch = computeShotLaunch({
      player,
      ball: { ...lowBall, pos: servePos },
      contactPos: servePos,
      timing: 'PERFECT',
      isScramble: false,
    });
    expect(serveLaunch.resolvedShotType).toBe('serve');

    // 校验 55% 蓄力抽球与轻吊能形成截然不同的物理落点
    const drivePred = predictTrajectory(
      { ...lowBall, vel: driveLaunch.vel, spin: driveLaunch.spin },
      DEFAULT_PHYSICS_CONFIG,
    );
    const dinkPred = predictTrajectory(
      { ...lowBall, vel: dinkLaunch.vel, spin: dinkLaunch.spin },
      DEFAULT_PHYSICS_CONFIG,
    );
    expect(drivePred.firstBounce).not.toBeNull();
    expect(dinkPred.firstBounce).not.toBeNull();
    expect(drivePred.firstBounce!.pos.z).toBeLessThan(dinkPred.firstBounce!.pos.z);
  });

  it('右键短/中蓄力（下旋放短 Drop）高弧进对方非截击区且落地急刹减速', () => {
    const positionsZ = [2.3, 3.8, 6.2];
    const charges = [0.2, 0.45, 0.68];

    for (const pz of positionsZ) {
      for (const ch of charges) {
        const player = createInitialPlayerState();
        player.pos = { x: 0, y: 0, z: pz };
        player.lockedAim = { x: 0, y: 0, z: -1 };
        player.lockedChargeRatio = ch;
        player.lockedIsServe = false;

        const ball: BallState = {
          ...createIdleBallState(),
          pos: { x: 0.28, y: 0.9, z: pz - 0.16 },
          active: true,
          resting: false,
          lastHitBy: 'ai',
          bounceCountOnSide: 1,
        };

        player.lockedShotButton = 'right';
        const dinkLaunch = computeShotLaunch({
          player,
          ball,
          contactPos: ball.pos,
          timing: 'GOOD',
          isScramble: false,
          contactZone: 'green',
        });
        expect(dinkLaunch.resolvedShotType).toBe('dink');

        player.lockedShotButton = 'left';
        const driveLaunch = computeShotLaunch({
          player,
          ball,
          contactPos: ball.pos,
          timing: 'GOOD',
          isScramble: false,
          contactZone: 'green',
        });

        const dinkPred = predictTrajectory(
          { ...ball, vel: dinkLaunch.vel, spin: dinkLaunch.spin, lastHitBy: 'player', bounceCountOnSide: 0 },
          DEFAULT_PHYSICS_CONFIG,
          3.5,
          1,
        );
        const drivePred = predictTrajectory(
          { ...ball, vel: driveLaunch.vel, spin: driveLaunch.spin, lastHitBy: 'player', bounceCountOnSide: 0 },
          DEFAULT_PHYSICS_CONFIG,
          3.5,
          1,
        );

        const dinkMaxY = Math.max(...dinkPred.points.map((p) => p.pos.y));
        const driveMaxY = Math.max(...drivePred.points.map((p) => p.pos.y));

        expect(dinkMaxY, `z=${pz} ch=${ch} 放短弧线最高点应>=1.75m`).toBeGreaterThanOrEqual(1.75);
        expect(dinkMaxY, `z=${pz} ch=${ch} 放短弧线应显著高于平抽`).toBeGreaterThan(driveMaxY + 0.25);
        expect(dinkPred.hitNet, `z=${pz} ch=${ch} 放短不应下网`).toBe(false);
        expect(dinkPred.firstBounce, `z=${pz} ch=${ch} 放短应有落点`).not.toBeNull();
        expect(
          dinkPred.firstBounce!.zone,
          `z=${pz} ch=${ch} 应落入 kitchen_opponent，实际 z=${dinkPred.firstBounce!.pos.z.toFixed(2)}`,
        ).toBe('kitchen_opponent');

        // 校验强下旋落地刹停减弹效果：首次弹跳后水平速度应显著低于落地前
        let simBall: BallState = {
          ...ball,
          vel: dinkLaunch.vel,
          spin: dinkLaunch.spin,
          lastHitBy: 'player',
          bounceCountOnSide: 0,
        };
        let preBounceHoriz = 0;
        let postBounceHoriz = 0;
        for (let step = 0; step < 360; step++) {
          const prevHoriz = Math.hypot(simBall.vel.x, simBall.vel.z);
          const res = stepBall(simBall, DEFAULT_PHYSICS_CONFIG.fixedDt, DEFAULT_PHYSICS_CONFIG);
          simBall = res.next;
          if (res.events.some((e) => e.type === 'BallBounce')) {
            preBounceHoriz = prevHoriz;
            postBounceHoriz = Math.hypot(simBall.vel.x, simBall.vel.z);
            break;
          }
        }
        expect(preBounceHoriz).toBeGreaterThan(1.5);
        expect(
          postBounceHoriz,
          `z=${pz} ch=${ch} 强下旋落地应急刹减速 pre=${preBounceHoriz.toFixed(2)} post=${postBounceHoriz.toFixed(2)}`,
        ).toBeLessThan(preBounceHoriz * 0.55);
      }
    }
  });

  it('右键长按蓄力 >= 75%（越顶高吊 Lob）超高弧线越过网前对手头顶并落入后场有效区', () => {
    const positionsZ = [2.3, 3.8, 6.2];
    const charges = [0.78, 0.9, 1.0];

    for (const pz of positionsZ) {
      for (const ch of charges) {
        const player = createInitialPlayerState();
        player.pos = { x: 0, y: 0, z: pz };
        player.lockedAim = { x: 0, y: 0, z: -1 };
        player.lockedChargeRatio = ch;
        player.lockedShotButton = 'right';
        player.lockedIsServe = false;

        const ball: BallState = {
          ...createIdleBallState(),
          pos: { x: 0.28, y: 0.9, z: pz - 0.16 },
          active: true,
          resting: false,
          lastHitBy: 'ai',
          bounceCountOnSide: 1,
        };

        const lobLaunch = computeShotLaunch({
          player,
          ball,
          contactPos: ball.pos,
          timing: 'GOOD',
          isScramble: false,
          contactZone: 'green',
        });
        expect(lobLaunch.resolvedShotType).toBe('lob');

        const pred = predictTrajectory(
          { ...ball, vel: lobLaunch.vel, spin: lobLaunch.spin, lastHitBy: 'player', bounceCountOnSide: 0 },
          DEFAULT_PHYSICS_CONFIG,
          4.0,
          1,
        );

        expect(pred.hitNet, `z=${pz} ch=${ch} 高吊不应下网`).toBe(false);
        expect(pred.firstBounce, `z=${pz} ch=${ch} 高吊应有落点`).not.toBeNull();
        expect(pred.firstBounce!.zone).toBe('in_opponent');
        expect(pred.firstBounce!.pos.z).toBeGreaterThanOrEqual(-6.65);
        expect(pred.firstBounce!.pos.z).toBeLessThanOrEqual(-3.8);

        // 经过对方网前（z ≈ -2.3m）时高度必须 > 2.7m，确保压网对手够不到
        let heightAtOpponentNet = 0;
        let minNetZDiff = Infinity;
        for (const pt of pred.points) {
          if (pred.firstBounce && pt.time > pred.firstBounce.time) break;
          const diff = Math.abs(pt.pos.z - (-2.3));
          if (diff < minNetZDiff) {
            minNetZDiff = diff;
            heightAtOpponentNet = pt.pos.y;
          }
        }
        expect(
          heightAtOpponentNet,
          `z=${pz} ch=${ch} 越顶高吊经过对方网前 z=-2.3m 高度应>2.7m，实际=${heightAtOpponentNet.toFixed(2)}`,
        ).toBeGreaterThan(2.7);
      }
    }
  });

  it('右键长按蓄满后仍能移动且松开完整挥拍收招不卡死，按取消蓄力键可中断并归零', () => {
    const ball = createIdleBallState();
    const dt = 1 / 120;

    // 1. 右键长按蓄满 100% 期间仍可按移动键跑位，松开后完整走完 windup -> active -> recovery -> idle
    const pRight = createInitialPlayerState();
    const startZ = pRight.pos.z;
    for (let i = 0; i < 120; i++) {
      updatePlayer(
        pRight,
        {
          moveX: 0,
          moveZ: 1,
          sprint: false,
          leftDown: false,
          rightDown: true,
          justPressedLeft: false,
          justPressedRight: i === 0,
          aimDir: { x: 0, y: 0, z: -1 },
        },
        DEFAULT_CAMERA_BASIS,
        ball,
        dt,
        DEFAULT_CHARGE_CONFIG,
      );
    }
    expect(pRight.phase).toBe('charging');
    expect(pRight.chargeRatio).toBe(1);
    expect(pRight.pos.z).toBeLessThan(startZ - 1.5);

    const seenPhases = new Set<string>();
    for (let i = 0; i < 120; i++) {
      updatePlayer(
        pRight,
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
        ball,
        dt,
        DEFAULT_CHARGE_CONFIG,
      );
      seenPhases.add(pRight.phase);
      if (pRight.phase === 'idle') break;
    }
    expect(seenPhases.has('windup')).toBe(true);
    expect(seenPhases.has('active')).toBe(true);
    expect(seenPhases.has('recovery')).toBe(true);
    expect(pRight.phase).toBe('idle');
    expect(pRight.chargeRatio).toBe(0);
    expect(pRight.lockedShotButton).toBe('right');

    // 2. 右键满蓄力时按取消蓄力（Q 键）：立刻归零退回 idle，不进入挥拍
    const pCancel = createInitialPlayerState();
    for (let i = 0; i < 90; i++) {
      updatePlayer(
        pCancel,
        {
          moveX: 0,
          moveZ: 0,
          sprint: false,
          leftDown: false,
          rightDown: true,
          justPressedLeft: false,
          justPressedRight: i === 0,
          aimDir: { x: 0, y: 0, z: -1 },
        },
        DEFAULT_CAMERA_BASIS,
        ball,
        dt,
        DEFAULT_CHARGE_CONFIG,
      );
    }
    expect(pCancel.phase).toBe('charging');
    expect(pCancel.chargeRatio).toBe(1);

    updatePlayer(
      pCancel,
      {
        moveX: 0,
        moveZ: 0,
        sprint: false,
        leftDown: false,
        rightDown: false,
        justPressedLeft: false,
        justPressedRight: false,
        cancelCharge: true,
        aimDir: { x: 0, y: 0, z: -1 },
      },
      DEFAULT_CAMERA_BASIS,
      ball,
      dt,
      DEFAULT_CHARGE_CONFIG,
    );
    expect(pCancel.phase).toBe('idle');
    expect(pCancel.chargeRatio).toBe(0);
    expect(pCancel.chargeButton).toBeNull();

    // 3. 发球准备蓄力途中按取消蓄力：平滑退回 serve_ready，不误发球
    const pServeCancel = createInitialPlayerState();
    pServeCancel.phase = 'serve_ready';
    for (let i = 0; i < 40; i++) {
      updatePlayer(
        pServeCancel,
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
        ball,
        dt,
        DEFAULT_CHARGE_CONFIG,
      );
    }
    expect(pServeCancel.phase).toBe('charging');
    expect(pServeCancel.lockedIsServe).toBe(true);

    updatePlayer(
      pServeCancel,
      {
        moveX: 0,
        moveZ: 0,
        sprint: false,
        leftDown: false,
        rightDown: false,
        justPressedLeft: false,
        justPressedRight: false,
        cancelCharge: true,
        aimDir: { x: 0, y: 0, z: -1 },
      },
      DEFAULT_CAMERA_BASIS,
      ball,
      dt,
      DEFAULT_CHARGE_CONFIG,
    );
    expect(pServeCancel.phase).toBe('serve_ready');
    expect(pServeCancel.chargeRatio).toBe(0);
    expect(pServeCancel.chargeButton).toBeNull();
  });

  it('空格跳跃可离地、禁止二段跳与发球态起跳，且起跳可截击 3.2m 高空吊球并暴力扣杀过网', () => {
    const ball = createIdleBallState();
    const dt = 1 / 120;

    // 1. 跳跃峰值高度 > 0.9m、空中再按 jump 不触发二段跳、落地精确归零
    const jumper = createInitialPlayerState();
    let maxY = 0;
    for (let i = 0; i < 120; i++) {
      updatePlayer(
        jumper,
        {
          moveX: 0,
          moveZ: 0,
          sprint: false,
          leftDown: false,
          rightDown: false,
          justPressedLeft: false,
          justPressedRight: false,
          jump: i === 0 || i === 25,
          aimDir: { x: 0, y: 0, z: -1 },
        },
        DEFAULT_CAMERA_BASIS,
        ball,
        dt,
        DEFAULT_CHARGE_CONFIG,
      );
      if (jumper.pos.y > maxY) maxY = jumper.pos.y;
    }
    expect(maxY).toBeGreaterThan(0.9);
    expect(maxY).toBeLessThan(1.3);
    expect(jumper.pos.y).toBe(0);
    expect(jumper.vel.y).toBe(0);

    // 2. 发球准备状态按跳禁止离地
    const server = createInitialPlayerState();
    server.phase = 'serve_ready';
    updatePlayer(
      server,
      {
        moveX: 0,
        moveZ: 0,
        sprint: false,
        leftDown: false,
        rightDown: false,
        justPressedLeft: false,
        justPressedRight: false,
        jump: true,
        aimDir: { x: 0, y: 0, z: -1 },
      },
      DEFAULT_CAMERA_BASIS,
      ball,
      dt,
      DEFAULT_CHARGE_CONFIG,
    );
    expect(server.pos.y).toBe(0);

    // 3. 3.2m 高空吊球：地面挥拍无法接触（MISS），起跳至 y=0.95m 后可精准命中并触发扣杀过网入界
    const highLobBall: BallState = {
      ...createIdleBallState(),
      pos: { x: 0.28, y: 3.2, z: 3.44 },
      active: true,
      resting: false,
      lastHitBy: 'ai',
      bounceCountOnSide: 0,
    };

    const groundedPlayer = createInitialPlayerState();
    groundedPlayer.pos = { x: 0, y: 0, z: 3.6 };
    groundedPlayer.phase = 'active';
    groundedPlayer.phaseElapsed = SWING_TIMING.activeDuration * 0.45;
    groundedPlayer.lockedAim = { x: 0, y: 0, z: -1 };
    groundedPlayer.lockedShotButton = 'left';
    groundedPlayer.lockedChargeRatio = 0.65;
    expect(evaluateSwingContact(groundedPlayer, highLobBall, highLobBall.pos).hit).toBe(false);

    const airbornePlayer = createInitialPlayerState();
    airbornePlayer.pos = { x: 0, y: 0.95, z: 3.6 };
    airbornePlayer.phase = 'active';
    airbornePlayer.phaseElapsed = SWING_TIMING.activeDuration * 0.45;
    airbornePlayer.lockedAim = { x: 0, y: 0, z: -1 };
    airbornePlayer.lockedShotButton = 'left';
    airbornePlayer.lockedChargeRatio = 0.65;
    const airContact = evaluateSwingContact(airbornePlayer, highLobBall, highLobBall.pos);
    expect(airContact.hit).toBe(true);
    expect(isSmashEligible(highLobBall, airbornePlayer)).toBe(true);

    const airSmash = computeShotLaunch({
      player: airbornePlayer,
      ball: highLobBall,
      contactPos: airContact.contactPos,
      timing: airContact.timing,
      isScramble: airContact.isScramble,
      contactZone: airContact.contactZone,
    });
    expect(airSmash.resolvedShotType).toBe('smash');
    expect(airSmash.vel.y).toBeLessThan(0);

    const pred = predictTrajectory(
      { ...highLobBall, pos: airContact.contactPos, vel: airSmash.vel, spin: airSmash.spin, lastHitBy: 'player', bounceCountOnSide: 0 },
      DEFAULT_PHYSICS_CONFIG,
      3.0,
      1,
    );
    expect(pred.hitNet).toBe(false);
    expect(pred.firstBounce).not.toBeNull();
    expect(pred.firstBounce!.pos.z).toBeLessThan(0);
    expect(pred.firstBounce!.zone).not.toBe('out');
  });

  it('全场地各深度/蓄力/时机下的扣杀与空中黄圈扣杀均能过网落入对方有效区', () => {
    const zDepths = [2.3, 3.5, 4.8, 5.8];
    const heightPairs: Array<[number, number]> = [
      [0, 1.5],
      [0, 1.95],
      [0.6, 2.25],
      [1.05, 3.0],
    ];
    const charges = [0.15, 0.5, 0.95];
    const timings: Array<'LATE' | 'GOOD' | 'PERFECT'> = ['LATE', 'GOOD', 'PERFECT'];

    for (const pz of zDepths) {
      for (const [py, cy] of heightPairs) {
        for (const ch of charges) {
          for (const tm of timings) {
            const p = createInitialPlayerState();
            p.pos = { x: 0, y: py, z: pz };
            p.lockedAim = { x: 0, y: 0, z: -1 };
            p.lockedShotButton = 'left';
            p.lockedIsServe = false;
            p.lockedChargeRatio = ch;

            const ball: BallState = {
              ...createIdleBallState(),
              pos: { x: 0.28, y: cy, z: pz - 0.16 },
              active: true,
              resting: false,
              lastHitBy: 'ai',
              bounceCountOnSide: 0,
            };

            const launch = computeShotLaunch({
              player: p,
              ball,
              contactPos: ball.pos,
              timing: tm,
              isScramble: py >= 0.12 && tm === 'LATE',
              contactZone: py >= 0.12 && tm === 'LATE' ? 'yellow' : 'green',
            });
            expect(launch.resolvedShotType, `pz=${pz} py=${py} cy=${cy} ch=${ch} tm=${tm}`).toBe('smash');

            const pred = predictTrajectory(
              { ...ball, vel: launch.vel, spin: launch.spin, lastHitBy: 'player', bounceCountOnSide: 0 },
              DEFAULT_PHYSICS_CONFIG,
              3.0,
              1,
            );
            expect(pred.hitNet, `扣杀下网 pz=${pz} py=${py} cy=${cy} ch=${ch} tm=${tm}`).toBe(false);
            expect(pred.firstBounce, `扣杀无落点 pz=${pz} py=${py} cy=${cy}`).not.toBeNull();
            expect(pred.firstBounce!.pos.z).toBeLessThan(0);
            expect(pred.firstBounce!.zone, `扣杀出界 pz=${pz} py=${py} cy=${cy} ch=${ch} tm=${tm}`).not.toBe('out');
          }
        }
      }
    }
  });

  it('收拍尾段 0.10s 输入缓冲：提前点击并在回到 idle 瞬间无缝衔接蓄力', () => {
    const player = createInitialPlayerState();
    const ball = createIdleBallState();
    const dt = 1 / 120;

    // 模拟处于 recovery 最后 0.05s 时玩家提前点按右键并松开或保持
    player.phase = 'recovery';
    player.phaseElapsed = SWING_TIMING.recoveryDuration - 0.05;

    updatePlayer(
      player,
      {
        moveX: 0,
        moveZ: 0,
        sprint: false,
        leftDown: false,
        rightDown: false,
        justPressedLeft: false,
        justPressedRight: true,
        aimDir: { x: 0, y: 0, z: -1 },
      },
      DEFAULT_CAMERA_BASIS,
      ball,
      dt,
      DEFAULT_CHARGE_CONFIG,
    );
    expect(player.bufferedButton).toBe('right');
    expect(player.phase).toBe('recovery');

    // 推进剩余收拍时间后，因处于 0.10s 缓冲期内，自动无缝切入右键 charging
    for (let i = 0; i < 8; i++) {
      updatePlayer(
        player,
        {
          moveX: 0,
          moveZ: 0,
          sprint: false,
          leftDown: false,
          rightDown: true,
          justPressedLeft: false,
          justPressedRight: false,
          aimDir: { x: 0, y: 0, z: -1 },
        },
        DEFAULT_CAMERA_BASIS,
        ball,
        dt,
        DEFAULT_CHARGE_CONFIG,
      );
    }
    expect(player.phase).toBe('charging');
    expect(player.chargeButton).toBe('right');
    expect(player.bufferedButton).toBeNull();
  });
});
