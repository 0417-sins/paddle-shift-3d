import { AI_BOUNDS, getServePositions } from '../config/courtConfig';
import { DifficultyProfile } from '../config/difficultyConfig';
import { PhysicsConfig } from '../config/physicsConfig';
import {
  ChargeConfig,
  DEFAULT_CHARGE_CONFIG,
  SWING_TIMING,
} from '../config/shotConfig';
import {
  StepEnvironment,
  TrajectoryPrediction,
  predictTrajectory,
} from '../physics/ballPhysics';
import { normalizeXZ } from '../physics/vec3';
import { PlayerStepInput } from '../player/playerController';
import {
  DEFAULT_REACH_PROFILE,
  isSmashEligible,
} from '../shot/shotSystem';
import {
  BallState,
  PlayerState,
  ShotButton,
  Vec3,
} from '../types/gameTypes';

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

interface PlannedShot {
  moveTarget: Vec3;
  strikeTarget: Vec3;
  wallEtaSec: number;
  button: ShotButton;
  targetChargeRatio: number;
  aimDir: Vec3;
  /** 是否规划为主动起跳凌空扣杀 */
  wantJumpSmash: boolean;
}

/**
 * 公平战术 AI 对手：
 * 与玩家共用同一套物理步进、球拍接触范围、蓄力挥拍状态机与规则限制，
 * 绝不瞬移、不锁落点、不作弊修改飞行中的球。
 */
export class AiController {
  private reactionTimer = 0;
  private serveWaitTimer = 0.75;
  private lastHandledPlayerShotSeq = -1;
  private refinedPostBounce = false;
  private currentPlan: PlannedShot | null = null;
  private gaveUpOnShotSeq = -1;
  private lastEnvSignature = '';
  private lastPlannedBallSpeed = 0;
  private serveTargetCharge = 0.54;
  private serveAimDir: Vec3 = { x: 0.25, y: 0, z: 0.96 };

  public resetPoint(): void {
    this.reactionTimer = 0;
    this.serveWaitTimer = 0.75;
    this.lastHandledPlayerShotSeq = -1;
    this.refinedPostBounce = false;
    this.currentPlan = null;
    this.gaveUpOnShotSeq = -1;
    this.lastEnvSignature = '';
    this.lastPlannedBallSpeed = 0;
  }

  private buildEnvSignature(ball: BallState, env: StepEnvironment): string {
    const windBucket = Math.round((env.windAccelX ?? 0) * 2);
    const portalFlag = env.portalRing ? 1 : 0;
    return `${windBucket}:${portalFlag}:${ball.bounceCountOnSide}`;
  }

  /** 生成 AI 本步的虚拟键盘与鼠标输入（交由统一 updatePlayer 执行） */
  public computeInput(
    ai: PlayerState,
    opponent: PlayerState,
    ball: BallState,
    profile: DifficultyProfile,
    physicsCfg: PhysicsConfig,
    chargeCfg: ChargeConfig = DEFAULT_CHARGE_CONFIG,
    dt: number,
    matchState: {
      phase: string;
      server: 'player' | 'ai';
      aiScore: number;
      shotNumberInRally: number;
      playerShotSeq: number;
    },
    env: StepEnvironment = {},
  ): {
    stepInput: PlayerStepInput;
    shouldEnterServeReady: boolean;
    shouldArmOverdrive?: boolean;
    flowDown?: boolean;
  } {
    // 1. AI 发球流程
    if (matchState.server === 'ai' && matchState.phase === 'pre_serve') {
      this.serveWaitTimer -= dt;
      if (this.serveWaitTimer <= 0) {
        const placement = getServePositions('ai', matchState.aiScore);
        const targetX =
          placement.targetBoxSignX *
          (1.38 + (Math.random() - 0.5) * profile.aiPredictionNoiseM);
        const targetZ = 4.45;
        this.serveAimDir = normalizeXZ(
          {
            x: targetX - ai.pos.x,
            y: 0,
            z: targetZ - ai.pos.z,
          },
          { x: 0, y: 0, z: 1 },
        );
        this.serveTargetCharge = clamp(
          (profile.aiMinCharge + profile.aiMaxCharge) * 0.5 + 0.08,
          0.46,
          0.62,
        );
        return {
          shouldEnterServeReady: true,
          stepInput: this.idleInput(this.serveAimDir),
        };
      }
      return {
        shouldEnterServeReady: false,
        stepInput: this.idleInput({ x: 0, y: 0, z: 1 }),
      };
    }

    if (ai.phase === 'serve_ready' || (ai.lockedIsServe && ai.phase === 'charging')) {
      const holdLeft =
        ai.phase === 'serve_ready' || ai.chargeRatio < this.serveTargetCharge;
      return {
        shouldEnterServeReady: false,
        stepInput: {
          moveX: 0,
          moveZ: 0,
          sprint: false,
          leftDown: holdLeft,
          rightDown: false,
          justPressedLeft: ai.phase === 'serve_ready',
          justPressedRight: false,
          aimDir: this.serveAimDir,
        },
      };
    }

    // 2. 非玩家来球状态：平滑回位并释放击球键
    if (!ball.active || ball.resting || ball.lastHitBy !== 'player') {
      this.currentPlan = null;
      this.refinedPostBounce = false;
      this.gaveUpOnShotSeq = -1;

      const homeX = clamp(ball.pos.x * 0.22, -0.85, 0.85);
      const homeZ =
        matchState.shotNumberInRally <= 2 ? -6.3 : profile.aiHomePostBounceZ;
      const move = this.steerToward(ai, { x: homeX, y: 0, z: homeZ }, false);
      return {
        shouldEnterServeReady: false,
        stepInput: {
          ...move,
          leftDown: false,
          rightDown: false,
          justPressedLeft: false,
          justPressedRight: false,
          aimDir: { x: 0, y: 0, z: 1 },
        },
      };
    }

    // 3. 仅在玩家击出新一拍时触发一次反应延迟（绝不因空气阻力改变 vel 而每帧重置）
    if (matchState.playerShotSeq !== this.lastHandledPlayerShotSeq) {
      this.lastHandledPlayerShotSeq = matchState.playerShotSeq;
      let surprisePause = 0;
      if (matchState.shotNumberInRally >= 2) {
        const isBackspinDrop = Math.abs(ball.spin.x) > 18 && ball.spin.x > 0 && ai.pos.z < -4.2;
        const isHighLob =
          ball.vel.y > 7.5 && Math.hypot(ball.vel.x, ball.vel.z) < 10.5 && ai.pos.z > -3.5;
        if (isBackspinDrop || isHighLob) {
          surprisePause =
            profile.id === 'easy' ? 0.14 : profile.id === 'normal' ? 0.1 : 0.04;
        }
      }
      this.reactionTimer = profile.aiReactionDelaySec + surprisePause;
      this.currentPlan = null;
      this.refinedPostBounce = false;
      this.gaveUpOnShotSeq = -1;
    }

    if (this.reactionTimer > 0) {
      this.reactionTimer -= dt;
      return {
        shouldEnterServeReady: false,
        stepInput: this.idleInput({ x: 0, y: 0, z: 1 }),
      };
    }

    const curSpeed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
    const envSig = this.buildEnvSignature(ball, env);
    // 若球穿过赛博加速环速度突变或场地风向桶变化，立即失效旧放弃/旧轨迹决策
    const portalSpeedJump =
      this.lastPlannedBallSpeed > 0 && curSpeed > this.lastPlannedBallSpeed * 1.1;
    const envChanged = envSig !== this.lastEnvSignature || portalSpeedJump;
    if (envChanged && this.gaveUpOnShotSeq === matchState.playerShotSeq) {
      this.gaveUpOnShotSeq = -1;
    }

    // 复用当前拍的出界放弃决策，避免每帧重复跑 500 步轨迹积分
    if (this.gaveUpOnShotSeq === matchState.playerShotSeq) {
      return {
        shouldEnterServeReady: false,
        stepInput: this.idleInput({ x: 0, y: 0, z: 1 }),
      };
    }

    // 反应延迟结束后从当前真实球状态与实时动态场地参数规划拦截点；首次落地或加速环变速后再精修一次
    if (!this.currentPlan || portalSpeedJump) {
      this.lastEnvSignature = envSig;
      this.lastPlannedBallSpeed = curSpeed;
      this.currentPlan = this.planIntercept(
        ai,
        opponent,
        ball,
        profile,
        physicsCfg,
        matchState.shotNumberInRally,
        profile.aiPredictionNoiseM,
        env,
      );
      if (!this.currentPlan) {
        this.gaveUpOnShotSeq = matchState.playerShotSeq;
      }
    } else if (ball.bounceCountOnSide >= 1 && !this.refinedPostBounce) {
      this.refinedPostBounce = true;
      this.lastEnvSignature = envSig;
      this.lastPlannedBallSpeed = curSpeed;
      const refined = this.planIntercept(
        ai,
        opponent,
        ball,
        profile,
        physicsCfg,
        matchState.shotNumberInRally,
        profile.aiPredictionNoiseM * 0.4,
        env,
      );
      if (refined) {
        this.currentPlan = refined;
      }
    }

    if (!this.currentPlan) {
      return {
        shouldEnterServeReady: false,
        stepInput: this.idleInput({ x: 0, y: 0, z: 1 }),
      };
    }

    const plan = this.currentPlan;
    plan.wallEtaSec = Math.max(0, plan.wallEtaSec - dt);

    const distToMoveTarget = Math.hypot(
      plan.moveTarget.x - ai.pos.x,
      plan.moveTarget.z - ai.pos.z,
    );
    const shouldSprint = profile.aiAllowSprint && distToMoveTarget > 1.5;
    const move = this.steerToward(ai, plan.moveTarget, shouldSprint);

    // 动态扣杀升级判断（全难度机器人均能抓住高球或腾空瞬间果断切换左键重扣，告别呆板对手！）
    const canSmash =
      profile.aiAllowSmash && profile.aiAllowedShots.includes('smash');
    let activeButton = plan.button;
    if (canSmash && (isSmashEligible(ball, ai) || (ai.pos.y >= 0.12 && ball.pos.y >= 0.96))) {
      activeButton = 'left';
    }

    const activeDur = SWING_TIMING.activeDuration * profile.activeWindowScale;
    const swingLeadSec = SWING_TIMING.windupDuration + Math.min(0.05, activeDur * 0.25);
    const chargeWindowSec = plan.targetChargeRatio * chargeCfg.maxChargeTime;

    // 精确对齐球拍甜点中心（AI 面向 +Z：正手在 -X，反手在 +X）
    const sideOffset = ai.handSide === 'forehand' ? -0.28 : 0.28;
    const strikeCenterX = ai.pos.x + sideOffset;
    const strikeCenterZ = ai.pos.z + 0.16;
    const horizDist = Math.hypot(ball.pos.x - strikeCenterX, ball.pos.z - strikeCenterZ);

    const ballHorizSpeedWall = Math.hypot(ball.vel.x, ball.vel.z) * profile.ballTimeScale;
    const directEta =
      ballHorizSpeedWall > 0.5 ? horizDist / ballHorizSpeedWall : plan.wallEtaSec;
    const effectiveEta =
      ball.bounceCountOnSide >= 1
        ? Math.min(plan.wallEtaSec, directEta)
        : plan.wallEtaSec;

    const mustWaitBounce =
      matchState.shotNumberInRally <= 2 && ball.bounceCountOnSide === 0;

    let leftDown = false;
    let rightDown = false;
    let curveDown = false;
    let justPressedLeft = false;
    let justPressedRight = false;
    let justPressedCurve = false;

    if (ai.phase === 'idle' || ai.phase === 'sliding') {
      const closeEnoughToStartCharge =
        horizDist <= DEFAULT_REACH_PROFILE.standardReachRadius + 0.55;
      const readyToCharge =
        closeEnoughToStartCharge &&
        effectiveEta <= chargeWindowSec + swingLeadSec + 0.04 &&
        (!mustWaitBounce || ball.bounceCountOnSide >= 1 || effectiveEta <= chargeWindowSec + swingLeadSec);
      if (readyToCharge) {
        if (activeButton === 'curve') {
          curveDown = true;
          justPressedCurve = true;
        } else if (activeButton === 'left') {
          leftDown = true;
          justPressedLeft = true;
        } else {
          rightDown = true;
          justPressedRight = true;
        }
      }
    } else if (ai.phase === 'charging') {
      const isLobPlan =
        ai.chargeButton === 'right' && plan.targetChargeRatio >= 0.75;
      const minPlayableCharge = isLobPlan
        ? 0.76
        : strikeCenterZ < -7.2
          ? 0.6
          : strikeCenterZ < -5.8
            ? 0.48
            : strikeCenterZ < -5.0
              ? 0.42
              : strikeCenterZ < -4.2
                ? 0.28
                : 0.16;
      const hasEnoughCharge = ai.chargeRatio >= Math.min(minPlayableCharge, plan.targetChargeRatio);
      const inStandardZone = horizDist <= DEFAULT_REACH_PROFILE.standardReachRadius * 0.95;
      const inSweetSpotZone = horizDist <= 0.75 || effectiveEta <= swingLeadSec;
      const capLimit = isLobPlan ? 0.94 : 0.76;
      const overchargeCap = ai.chargeRatio >= Math.min(capLimit, plan.targetChargeRatio + 0.14);
      const inScrambleZone = horizDist <= DEFAULT_REACH_PROFILE.scrambleReachRadius * 0.95;
      const ballDroppingDead =
        !mustWaitBounce &&
        ball.bounceCountOnSide >= 1 &&
        ball.pos.y < 0.26 &&
        ball.vel.y < 0 &&
        inScrambleZone &&
        hasEnoughCharge;

      const releaseNow =
        !mustWaitBounce &&
        ((ai.chargeRatio >= plan.targetChargeRatio && inStandardZone && (inSweetSpotZone || overchargeCap)) ||
          (effectiveEta <= swingLeadSec && inStandardZone && hasEnoughCharge) ||
          ballDroppingDead);
      if (!releaseNow) {
        leftDown = ai.chargeButton === 'left';
        rightDown = ai.chargeButton === 'right';
        curveDown = ai.chargeButton === 'curve';
      }
    }

    // 全难度 AI / 机器人面对中高来球或高弹跳球均会主动起跳腾空扣杀（严格保持在 Kitchen 线外 z <= -2.35 起跳防犯规）
    const aiJumpMinBallY =
      profile.id === 'hard' ? 1.12 : profile.id === 'normal' ? 1.16 : 1.22;
    const isHighSmashBall =
      plan.wantJumpSmash ||
      ball.pos.y >= aiJumpMinBallY ||
      (ball.pos.y >= 1.02 && ball.vel.y > 1.2);
    const shouldAiJump =
      canSmash &&
      !mustWaitBounce &&
      ai.pos.y <= 0.01 &&
      ai.pos.z <= -2.35 &&
      ball.pos.z < -0.25 &&
      ball.pos.z > -7.2 &&
      isHighSmashBall &&
      ball.pos.y >= 0.98 &&
      ball.pos.y <= 3.45 &&
      horizDist <= 2.15 &&
      effectiveEta <= 0.48;

    // 正在规划跳扣且即将起跳时：先保留蓄力腾空，升空后再于空中瞬间挥拍暴扣！
    if (ai.phase === 'charging' && shouldAiJump && effectiveEta > 0.12) {
      leftDown = true;
      rightDown = false;
      curveDown = false;
    }

    // 困难档 AI 面对远角即将漏过的险球可鱼跃飞扑救球
    const shouldAiDive =
      profile.id === 'hard' &&
      !mustWaitBounce &&
      !shouldAiJump &&
      ai.phase === 'idle' &&
      ai.pos.y <= 0.01 &&
      ball.pos.z < -0.6 &&
      ball.pos.y <= 1.5 &&
      horizDist > DEFAULT_REACH_PROFILE.scrambleReachRadius * 0.96 &&
      horizDist <= DEFAULT_REACH_PROFILE.scrambleReachRadius + 1.05 &&
      effectiveEta <= 0.2;

    const shouldArmOverdrive =
      profile.aiAllowedShots.includes('overdrive') &&
      (ai.surgeEnergy ?? 0) >= 100 &&
      !ai.overdriveArmed &&
      matchState.shotNumberInRally >= 1;

    const shouldFlowParry =
      profile.id === 'hard' &&
      Boolean(ball.powerStrike) &&
      effectiveEta <= 0.34 &&
      (ai.surgeEnergy ?? 0) >= 14;

    return {
      shouldEnterServeReady: false,
      shouldArmOverdrive,
      flowDown: shouldFlowParry,
      stepInput: {
        ...move,
        leftDown,
        rightDown,
        curveDown,
        justPressedLeft,
        justPressedRight,
        justPressedCurve,
        jump: shouldAiJump,
        dive: shouldAiDive,
        aimDir: plan.aimDir,
      },
    };
  }

  private planIntercept(
    ai: PlayerState,
    opponent: PlayerState,
    ball: BallState,
    profile: DifficultyProfile,
    physicsCfg: PhysicsConfig,
    shotNumberInRally: number,
    noiseScale: number,
    env: StepEnvironment = {},
  ): PlannedShot | null {
    // 传入缩放后的 stepDt 与实时动态赛场环境参数（横风 / 赛博加速环），使得预测与实机完全一致
    const scaledStepDt = physicsCfg.fixedDt * Math.max(0.25, profile.ballTimeScale);
    const pred: TrajectoryPrediction = predictTrajectory(
      ball,
      physicsCfg,
      4.5,
      2,
      0.95,
      scaledStepDt,
      env,
    );

    const mustBounce = shotNumberInRally <= 2;
    const firstBounce = pred.firstBounce;

    // 困难与普通 AI 会判断明显出界球并放弃追击，避免帮对手救出界球
    if (
      firstBounce &&
      firstBounce.zone === 'out' &&
      profile.id !== 'easy' &&
      (Math.abs(firstBounce.pos.x) > 3.35 || Math.abs(firstBounce.pos.z) > 7.05)
    ) {
      return null;
    }

    let chosenPoint: Vec3 | null = null;
    let chosenWallTime = 0.9;
    let isVolleyPlan = false;

    // 1. 第 3 拍及以后：优先抢点空中高球起跳扣杀或前场截击（严格保持在 Kitchen 线外 z <= -2.46）
    const allowAirSmashIntercept =
      profile.aiAllowSmash && profile.aiAllowedShots.includes('smash');
    let isHighBounceSmashPlan = false;
    if (!mustBounce && (ai.pos.z > -4.8 || allowAirSmashIntercept)) {
      let fallbackVolley: { pos: Vec3; time: number } | null = null;
      for (const pt of pred.points) {
        if (firstBounce && pt.time >= firstBounce.time) break;
        const isHighSmashVolley =
          allowAirSmashIntercept &&
          pt.pos.z <= -2.44 &&
          pt.pos.z >= -6.4 &&
          pt.pos.y >= 1.15 &&
          pt.pos.y <= 3.15;
        const isNetVolley =
          ai.pos.z > -3.8 &&
          pt.pos.z <= -2.48 &&
          pt.pos.z >= -3.65 &&
          pt.pos.y >= 0.45 &&
          pt.pos.y <= 2.05;
        if (isHighSmashVolley || isNetVolley) {
          const candidate = {
            x: pt.pos.x,
            y: pt.pos.y,
            z: Math.min(-2.48, pt.pos.z),
          };
          if (!fallbackVolley) {
            fallbackVolley = { pos: candidate, time: pt.time };
          }
          // 优先挑选留足至少 0.14s 提前量且 AI 可跑抵起跳扣杀的未来拦截点，避免锁定 time=0 的滞后点
          const distFromAi = Math.hypot(candidate.x - ai.pos.x, candidate.z - ai.pos.z);
          const reachable = distFromAi <= profile.aiMaxWalkSpeed * pt.time + 1.15;
          if (pt.time >= 0.14 && reachable) {
            chosenPoint = candidate;
            chosenWallTime = pt.time;
            isVolleyPlan = true;
            break;
          }
        }
      }
      if (!chosenPoint && fallbackVolley) {
        chosenPoint = fallbackVolley.pos;
        chosenWallTime = fallbackVolley.time;
        isVolleyPlan = true;
      }
    }

    // 2. 落地后击球：若对手球弹起较高(>1.22m)，主动锁定最高点准备起跳扣杀；否则挑选舒适高度(0.82m)
    if (!chosenPoint) {
      const startTime =
        ball.bounceCountOnSide >= 1
          ? 0.16
          : firstBounce && firstBounce.pos.z < -0.15
            ? firstBounce.time + 0.18
            : -1;

      if (startTime >= 0) {
        if (allowAirSmashIntercept && !mustBounce) {
          let peakHighY = 1.22;
          for (const pt of pred.points) {
            if (pt.time < startTime) continue;
            if (pt.pos.z > -2.44 || pt.pos.z < -6.7) continue;
            if (pt.pos.y > peakHighY && pt.pos.y <= 2.75) {
              peakHighY = pt.pos.y;
              chosenPoint = { x: pt.pos.x, y: pt.pos.y, z: pt.pos.z };
              chosenWallTime = pt.time;
              isHighBounceSmashPlan = true;
            }
          }
        }
        if (!chosenPoint) {
          let bestScore = Infinity;
          for (const pt of pred.points) {
            if (pt.time < startTime) continue;
            if (pt.pos.z >= -0.35 || pt.pos.z < AI_BOUNDS.minZ) continue;
            if (pt.pos.y < 0.35 || pt.pos.y > 1.55) continue;
            const heightDiff = Math.abs(pt.pos.y - 0.82);
            if (heightDiff < bestScore) {
              bestScore = heightDiff;
              chosenPoint = { x: pt.pos.x, y: pt.pos.y, z: pt.pos.z };
              chosenWallTime = pt.time;
            }
          }
        }
      }
    }

    // 3. 若首次落地较深或未能匹配最佳高度，以弹跳点后方为兜底
    if (!chosenPoint && firstBounce && firstBounce.pos.z < -0.15) {
      chosenPoint = {
        x: firstBounce.pos.x,
        y: 0.65,
        z: clamp(firstBounce.pos.z - 0.4, AI_BOUNDS.minZ + 0.25, -0.5),
      };
      chosenWallTime = firstBounce.time + 0.22;
    }

    if (!chosenPoint) {
      const last = pred.points[pred.points.length - 1];
      if (!last) return null;
      chosenPoint = { x: last.pos.x, y: last.pos.y, z: last.pos.z };
      chosenWallTime = last.time;
    }

    const strikeTarget: Vec3 = {
      x: clamp(
        chosenPoint.x + (Math.random() - 0.5) * 2 * noiseScale,
        AI_BOUNDS.minX + 0.25,
        AI_BOUNDS.maxX - 0.25,
      ),
      y: chosenPoint.y,
      z: clamp(
        chosenPoint.z + (Math.random() - 0.5) * noiseScale,
        AI_BOUNDS.minZ + 0.25,
        AI_BOUNDS.maxZ - 0.1,
      ),
    };

    // 将 AI 身体站位偏移至球拍甜点正好对准 strikeTarget 的位置；截击计划绝不踩入 Kitchen
    const expectedSideOffset = strikeTarget.x <= ai.pos.x + 0.08 ? -0.24 : 0.24;
    const maxSafeZ = isVolleyPlan ? -2.48 : AI_BOUNDS.maxZ;
    const moveTarget: Vec3 = {
      x: clamp(strikeTarget.x - expectedSideOffset, AI_BOUNDS.minX, AI_BOUNDS.maxX),
      y: 0,
      z: clamp(strikeTarget.z - 0.16, AI_BOUNDS.minZ, maxSafeZ),
    };

    // 严格读取难度配置中的允许球种集合与蓄力区间，并主动穿插防守高球给玩家创造爽快扣杀机会！
    const allowed = profile.aiAllowedShots;
    const isCloseToKitchen = strikeTarget.z > -2.9;
    const isVolleySmashTarget =
      allowAirSmashIntercept &&
      ((isVolleyPlan && strikeTarget.y >= 1.15) || isHighBounceSmashPlan);
    const wantJumpSmash =
      allowAirSmashIntercept &&
      !mustBounce &&
      strikeTarget.z <= -2.35 &&
      (isVolleySmashTarget || strikeTarget.y >= 1.18);

    // 1) 战术压制高吊 + 2) 被压制或拉锯中自然回出高弧度过渡球，方便玩家上步/起跳扣杀！
    const incomingBallSpd = Math.hypot(ball.vel.x, ball.vel.z);
    const highFeedProb = !allowed.includes('lob')
      ? 0
      : profile.id === 'easy'
        ? 0.34
        : profile.id === 'normal'
          ? 0.28
          : 0.18;
    const canFeedHighBall =
      !isVolleySmashTarget &&
      shotNumberInRally >= 2 &&
      strikeTarget.z <= -2.2 &&
      chosenWallTime >= 0.56 &&
      highFeedProb > 0 &&
      (opponent.pos.z < 3.4 || incomingBallSpd >= 12.5 || Math.abs(strikeTarget.x) > 1.35 || shotNumberInRally % 3 === 0);
    const useLob = canFeedHighBall && Math.random() < highFeedProb;
    const useDink =
      !isVolleySmashTarget &&
      !useLob &&
      allowed.includes('dink') &&
      isCloseToKitchen &&
      Math.random() < profile.aiNetDinkProb;
    const curveProb = !allowed.includes('curve')
      ? 0
      : profile.id === 'hard'
        ? 0.26
        : profile.id === 'normal'
          ? 0.16
          : 0;
    const useCurve =
      !isVolleySmashTarget &&
      !useLob &&
      !useDink &&
      shotNumberInRally >= 3 &&
      strikeTarget.z <= -3.2 &&
      Math.random() < curveProb;
    const button: ShotButton = isVolleySmashTarget
      ? 'left'
      : useDink || useLob
        ? 'right'
        : useCurve
          ? 'curve'
          : 'left';

    const windCompX = -(env.windAccelX ?? 0) * 0.18;
    const openSideX = opponent.pos.x >= 0 ? -1.75 : 1.75;
    const centerBiasX = (Math.random() - 0.5) * 1.2;
    const targetX = clamp(
      centerBiasX * (1 - profile.aiCornerAggression) +
        openSideX * profile.aiCornerAggression +
        windCompX,
      -2.05,
      2.05,
    );
    // 高球回向玩家中前/中场可扣区（z=3.6~4.6），让玩家能酣畅起跳暴扣！
    const targetZ = useLob ? 4.25 : useDink ? 1.55 : 4.2;

    const aimDir = normalizeXZ(
      {
        x: targetX - strikeTarget.x,
        y: 0,
        z: targetZ - strikeTarget.z,
      },
      { x: 0, y: 0, z: 1 },
    );

    // 根据实际飞行距离与难度配置的 [aiMinCharge, aiMaxCharge] 区间协同决定蓄力比例
    const flightDist = Math.hypot(
      targetX - strikeTarget.x,
      targetZ - strikeTarget.z,
    );
    let targetChargeRatio: number;
    if (useLob) {
      targetChargeRatio = clamp(
        0.78 + (flightDist - 7.8) * 0.045 + (Math.random() - 0.5) * 0.03,
        0.78,
        0.9,
      );
    } else if (useDink) {
      targetChargeRatio = clamp(
        profile.aiMinCharge + 0.12 + Math.random() * 0.12,
        0.38,
        0.62,
      );
    } else {
      const distRatio = clamp((flightDist - 4.6) / 8.2, 0, 1);
      const profileCharge =
        profile.aiMinCharge +
        (profile.aiMaxCharge - profile.aiMinCharge) * distRatio;
      const minOverNetCharge =
        strikeTarget.z < -7.0 ? 0.56 : strikeTarget.z < -5.8 ? 0.46 : 0.22;
      targetChargeRatio = clamp(
        Math.max(minOverNetCharge, profileCharge) + (Math.random() - 0.5) * 0.03,
        Math.min(minOverNetCharge, profile.aiMinCharge),
        Math.max(minOverNetCharge + 0.04, profile.aiMaxCharge),
      );
    }

    return {
      moveTarget,
      strikeTarget,
      wallEtaSec: chosenWallTime,
      button,
      targetChargeRatio,
      aimDir,
      wantJumpSmash,
    };
  }

  private steerToward(
    ai: PlayerState,
    target: Vec3,
    sprint: boolean,
  ): { moveX: number; moveZ: number; sprint: boolean } {
    const dx = target.x - ai.pos.x;
    const dz = target.z - ai.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.1) {
      return { moveX: 0, moveZ: 0, sprint: false };
    }
    return {
      moveX: clamp(dx / dist, -1, 1),
      moveZ: clamp(-dz / dist, -1, 1),
      sprint,
    };
  }

  private idleInput(aimDir: Vec3): PlayerStepInput {
    return {
      moveX: 0,
      moveZ: 0,
      sprint: false,
      leftDown: false,
      rightDown: false,
      justPressedLeft: false,
      justPressedRight: false,
      aimDir,
    };
  }
}
