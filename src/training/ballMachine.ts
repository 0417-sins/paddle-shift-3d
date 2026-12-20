import { SERVE_POS_RIGHT } from '../config/courtConfig';
import { PhysicsConfig } from '../config/physicsConfig';
import { predictTrajectory } from '../physics/ballPhysics';
import { cloneV3 } from '../physics/vec3';
import {
  BallState,
  CourtZone,
  FeedMode,
  PlayerState,
  Vec3,
} from '../types/gameTypes';

export interface FeedResult {
  ball: BallState;
  feedKind: Exclude<FeedMode, 'mixed'>;
}

/**
 * 发球机：负责根据当前训练模式生成具备真实初速度与旋转的来球，
 * 并跟踪回合连击、发球准备状态与自动续发间隔。
 */
export class BallMachine {
  private feedMode: FeedMode = 'drive';
  private nextFeedTimer = 0.6;
  private mixedIndex = 0;
  private readonly machineOrigin: Vec3 = { x: 0, y: 1.05, z: -6.0 };

  public getFeedMode(): FeedMode {
    return this.feedMode;
  }

  public setFeedMode(mode: FeedMode): void {
    this.feedMode = mode;
  }

  public scheduleNextFeed(delaySec = 1.0): void {
    this.nextFeedTimer = delaySec;
  }

  /**
   * 推进等待计时器；到达时返回 true 表示需要发射下一颗训练球
   */
  public tickAutoFeed(dt: number, ball: BallState, player: PlayerState): boolean {
    if (player.phase === 'serve_ready' || player.lockedIsServe) {
      return false;
    }

    const shouldCountdown =
      !ball.active ||
      ball.resting ||
      (ball.lastHitBy === 'machine' && ball.bounceCountOnSide >= 2) ||
      (ball.lastHitBy === 'player' && ball.bounceCountOnSide >= 1);

    if (!shouldCountdown) {
      return false;
    }

    this.nextFeedTimer -= dt;
    if (this.nextFeedTimer <= 0) {
      this.nextFeedTimer = 1.1;
      return true;
    }
    return false;
  }

  /**
   * 生成一颗真实物理参数的新喂球（绝不锁定落点，只给初速度与旋转）
   */
  public createFeedBall(cfg: PhysicsConfig): FeedResult {
    let kind: Exclude<FeedMode, 'mixed'>;
    if (this.feedMode === 'mixed') {
      const order: Exclude<FeedMode, 'mixed'>[] = [
        'drive',
        'dink',
        'lob',
        'heavy',
      ];
      kind = order[this.mixedIndex % order.length];
      this.mixedIndex += 1;
    } else {
      kind = this.feedMode;
    }

    const originX = (Math.random() - 0.5) * 2.0;
    const targetX =
      kind === 'heavy'
        ? (Math.random() - 0.5) * 2.2
        : (Math.random() - 0.5) * 3.4;
    const origin: Vec3 = {
      x: originX,
      y: kind === 'dink' ? 0.92 : kind === 'heavy' ? 1.12 : 1.05,
      z: this.machineOrigin.z,
    };

    const dx = targetX - origin.x;
    let dz: number;
    let speed: number;
    let elevDeg: number;
    let spinRate: number;

    if (kind === 'dink') {
      origin.z = -3.4;
      dz = 5.4;
      speed = 7.4 + Math.random() * 0.9;
      elevDeg = 28.0 + Math.random() * 3.0;
      spinRate = -6;
    } else if (kind === 'lob') {
      dz = 9.0;
      speed = 11.4 + Math.random() * 0.8;
      elevDeg = 46.0 + Math.random() * 4.0;
      spinRate = 4;
    } else if (kind === 'heavy') {
      // 可重复重炮喂球（携带 powerStrike 破防标记），专供练习 E 键心流凝时与完美卸力弹反
      dz = 10.8;
      speed = 18.2 + Math.random() * 1.4;
      elevDeg = 10.6 + Math.random() * 1.2;
      spinRate = 64;
    } else {
      dz = 10.6;
      speed = 14.5 + Math.random() * 2.4;
      elevDeg = 14.5 + Math.random() * 2.0;
      spinRate = 18;
    }

    const horizLen = Math.hypot(dx, dz);
    const dirX = dx / horizLen;
    const dirZ = dz / horizLen;
    const elevRad = (elevDeg * Math.PI) / 180;
    const horizSpeed = speed * Math.cos(elevRad);
    const vy = speed * Math.sin(elevRad);

    // 面向 +Z 飞行时，上旋绕 +X 轴旋转，使得 cross(spin, vel) 产生向下力
    const spin: Vec3 = {
      x: dirZ * spinRate,
      y: 0,
      z: -dirX * spinRate,
    };

    const ball: BallState = {
      pos: origin,
      vel: {
        x: dirX * horizSpeed,
        y: vy,
        z: dirZ * horizSpeed,
      },
      spin,
      active: true,
      resting: false,
      lastHitBy: 'machine',
      bounceCountOnSide: 0,
      powerStrike: kind === 'heavy',
      overdrivePaddle: kind === 'heavy' ? 'flame_pop' : null,
    };

    const check = predictTrajectory(ball, cfg, 2.2, 6);
    if (check.hitNet) {
      ball.vel.y += 1.1;
    }

    return { ball, feedKind: kind };
  }

  /**
   * 准备手动发球：将球悬浮置于玩家右手发球位旁，等待左键蓄力挥拍
   */
  public preparePlayerServe(player: PlayerState): BallState {
    player.pos = cloneV3(SERVE_POS_RIGHT);
    player.vel = { x: 0, y: 0, z: 0 };
    player.phase = 'serve_ready';
    player.phaseElapsed = 0;
    player.chargeTime = 0;
    player.chargeRatio = 0;
    player.handSide = 'forehand';

    return {
      pos: {
        x: player.pos.x + 0.3,
        y: 0.88,
        z: player.pos.z - 0.16,
      },
      vel: { x: 0, y: 0, z: 0 },
      spin: { x: 0, y: 0, z: 0 },
      active: true,
      resting: false,
      lastHitBy: 'machine',
      bounceCountOnSide: 1,
    };
  }
}

/** 将落点分区转化为人类可读标签 */
export function formatLandingLabel(
  zone: CourtZone,
  isServe: boolean,
): { label: string; kind: 'good' | 'kitchen' | 'fault' } {
  if (zone === 'in_opponent') {
    return {
      label: isServe ? '好球！发球入区' : '界内有效回球',
      kind: 'good',
    };
  }
  if (zone === 'kitchen_opponent') {
    if (isServe) {
      return { label: '发球失误：落入非截击厨房区', kind: 'fault' };
    }
    return { label: '落入对方非截击厨房区（有效）', kind: 'kitchen' };
  }
  if (zone === 'out') {
    return { label: '击球出界', kind: 'fault' };
  }
  return { label: '未过网区域', kind: 'fault' };
}
