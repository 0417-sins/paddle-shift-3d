import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PHYSICS_CONFIG,
  clonePhysicsConfig,
} from '../config/physicsConfig';
import {
  createIdleBallState,
  predictTrajectory,
  stepBall,
} from '../physics/ballPhysics';
import { BallState } from '../types/gameTypes';

function runForDuration(
  initial: BallState,
  totalTime: number,
  outerDt: number,
): BallState {
  const cfg = clonePhysicsConfig(DEFAULT_PHYSICS_CONFIG);
  let state = initial;
  let acc = 0;
  let elapsed = 0;
  while (elapsed < totalTime - 1e-12) {
    const dt = Math.min(outerDt, totalTime - elapsed);
    elapsed += dt;
    acc += dt;
    while (acc >= cfg.fixedDt - 1e-12) {
      state = stepBall(state, cfg.fixedDt, cfg).next;
      acc -= cfg.fixedDt;
    }
  }
  return state;
}

describe('确定性球体物理内核', () => {
  it('二次方空气阻力显著降低水平飞行速度', () => {
    const cfgDrag = clonePhysicsConfig(DEFAULT_PHYSICS_CONFIG);
    const cfgVacuum = clonePhysicsConfig(DEFAULT_PHYSICS_CONFIG);
    cfgVacuum.dragCoefficient = 0;

    const initial: BallState = {
      ...createIdleBallState(),
      pos: { x: 0, y: 1.5, z: 5.0 },
      vel: { x: 0, y: 4.0, z: -20.0 },
      spin: { x: 0, y: 0, z: 0 },
      active: true,
      resting: false,
    };

    let sDrag = initial;
    let sVac = initial;
    for (let i = 0; i < 60; i++) {
      sDrag = stepBall(sDrag, cfgDrag.fixedDt, cfgDrag).next;
      sVac = stepBall(sVac, cfgVacuum.fixedDt, cfgVacuum).next;
    }

    expect(Math.abs(sDrag.vel.z)).toBeLessThan(Math.abs(sVac.vel.z));
    expect(sDrag.pos.z).toBeGreaterThan(sVac.pos.z);
  });

  it('上旋马格努斯力使球比平击/下旋下坠更快且落点更近', () => {
    const cfg = clonePhysicsConfig(DEFAULT_PHYSICS_CONFIG);
    const base: BallState = {
      ...createIdleBallState(),
      pos: { x: 0, y: 1.2, z: 5.5 },
      vel: { x: 0, y: 4.5, z: -15.5 },
      active: true,
      resting: false,
    };

    const topspin = predictTrajectory(
      { ...base, spin: { x: -32, y: 0, z: 0 } },
      cfg,
      2.5,
      1,
    );
    const flat = predictTrajectory(
      { ...base, spin: { x: 0, y: 0, z: 0 } },
      cfg,
      2.5,
      1,
    );
    const backspin = predictTrajectory(
      { ...base, spin: { x: 32, y: 0, z: 0 } },
      cfg,
      2.5,
      1,
    );

    expect(topspin.firstBounce).not.toBeNull();
    expect(flat.firstBounce).not.toBeNull();
    expect(backspin.firstBounce).not.toBeNull();

    // 球向 -Z 飞行：上旋更快下坠，因此首次弹跳 z 坐标更靠近球网（更大的 z 值），飞行时间更短
    expect(topspin.firstBounce!.pos.z).toBeGreaterThan(flat.firstBounce!.pos.z);
    expect(flat.firstBounce!.pos.z).toBeGreaterThan(backspin.firstBounce!.pos.z);
    expect(topspin.firstBounce!.time).toBeLessThan(backspin.firstBounce!.time);
  });

  it('高速球连续碰撞检测（CCD）不穿透地面与球网，且单次落地不重复施加冲量', () => {
    const cfg = clonePhysicsConfig(DEFAULT_PHYSICS_CONFIG);

    // 1. 高速垂直砸地测试（40 m/s）
    let groundBall: BallState = {
      ...createIdleBallState(),
      pos: { x: 0, y: 0.4, z: 3.0 },
      vel: { x: 0, y: -40, z: 0 },
      active: true,
      resting: false,
    };
    let bounceEvents = 0;
    for (let i = 0; i < 12; i++) {
      const res = stepBall(groundBall, cfg.fixedDt, cfg);
      groundBall = res.next;
      bounceEvents += res.events.filter((e) => e.type === 'BallBounce').length;
      expect(groundBall.pos.y).toBeGreaterThanOrEqual(cfg.ballRadius - 1e-9);
    }
    expect(bounceEvents).toBe(1);
    expect(groundBall.vel.y).toBeGreaterThan(0);

    // 2. 高速平射撞网测试（40 m/s，高度 0.45m < 网高 0.8636m）
    let netBall: BallState = {
      ...createIdleBallState(),
      pos: { x: 0, y: 0.45, z: 0.25 },
      vel: { x: 0, y: 0, z: -40 },
      active: true,
      resting: false,
    };
    let netEvents = 0;
    for (let i = 0; i < 10; i++) {
      const res = stepBall(netBall, cfg.fixedDt, cfg);
      netBall = res.next;
      netEvents += res.events.filter((e) => e.type === 'NetContact').length;
      expect(netBall.pos.z).toBeGreaterThan(0);
    }
    expect(netEvents).toBe(1);
    expect(netBall.vel.z).toBeGreaterThan(0);
  });

  it('渲染帧率变化（30fps / 60fps / 144fps）不影响固定步长物理结果', () => {
    const initial: BallState = {
      ...createIdleBallState(),
      pos: { x: -0.6, y: 1.1, z: 5.8 },
      vel: { x: 1.8, y: 5.4, z: -14.2 },
      spin: { x: -20, y: 0, z: 0 },
      active: true,
      resting: false,
    };

    const s30 = runForDuration(initial, 1.5, 1 / 30);
    const s60 = runForDuration(initial, 1.5, 1 / 60);
    const s144 = runForDuration(initial, 1.5, 1 / 144);

    expect(Math.abs(s30.pos.x - s60.pos.x)).toBeLessThan(1e-9);
    expect(Math.abs(s30.pos.y - s60.pos.y)).toBeLessThan(1e-9);
    expect(Math.abs(s30.pos.z - s60.pos.z)).toBeLessThan(1e-9);
    expect(Math.abs(s60.pos.z - s144.pos.z)).toBeLessThan(1e-9);
    expect(Math.abs(s60.vel.y - s144.vel.y)).toBeLessThan(1e-9);
  });

  it('predictTrajectory 与实战 stepBall 首次落点严格一致（零误差）', () => {
    const cfg = clonePhysicsConfig(DEFAULT_PHYSICS_CONFIG);
    const initial: BallState = {
      ...createIdleBallState(),
      pos: { x: 0.4, y: 1.0, z: 4.5 },
      vel: { x: -1.1, y: 5.2, z: -13.0 },
      spin: { x: -18, y: 0, z: 0 },
      active: true,
      resting: false,
    };

    const prediction = predictTrajectory(initial, cfg, 3.0, 1);
    expect(prediction.firstBounce).not.toBeNull();

    let sim = initial;
    let liveBouncePos: { x: number; y: number; z: number } | null = null;
    for (let i = 0; i < 360; i++) {
      const res = stepBall(sim, cfg.fixedDt, cfg);
      sim = res.next;
      const ev = res.events.find((e) => e.type === 'BallBounce');
      if (ev && ev.type === 'BallBounce') {
        liveBouncePos = ev.pos;
        break;
      }
    }

    expect(liveBouncePos).not.toBeNull();
    expect(Math.abs(prediction.firstBounce!.pos.x - liveBouncePos!.x)).toBeLessThan(1e-6);
    expect(Math.abs(prediction.firstBounce!.pos.z - liveBouncePos!.z)).toBeLessThan(1e-6);
  });
});
