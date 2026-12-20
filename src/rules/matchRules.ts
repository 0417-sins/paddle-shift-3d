import {
  COURT_HALF_LENGTH,
  COURT_HALF_WIDTH,
  FOOT_RADIUS,
  LINE_WIDTH,
  NVZ_DEPTH,
  getServePositions,
} from '../config/courtConfig';
import {
  BallState,
  MatchPhase,
  MatchSnapshot,
  PhysicsEvent,
  PlayerState,
  ScoringMode,
  Side,
  TwoBounceStage,
  Vec3,
} from '../types/gameTypes';

export interface SettledRallyOutcome {
  winner: Side;
  faultBy: Side | null;
  scoredPoint: boolean;
  rawReason: string;
}

const WIN_SCORE = 11;
const MIN_LEAD = 2;
const NVZ_MOMENTUM_WINDOW_SEC = 0.75;

/**
 * 匹克球官方单打规则状态机（独立于渲染层与 Three.js）
 * 覆盖：11分领先2分传统发球方得分制、偶右奇左站位、对角发球与 Kitchen 线判罚、
 * 合法擦网发球继续、两次落地规则、Kitchen 非截击区及惯性踩线判罚、每回合仅结算一次。
 */
export class MatchRules {
  public playerScore = 0;
  public aiScore = 0;
  public server: Side = 'player';
  public scoringMode: ScoringMode = 'sideout';
  public phase: MatchPhase = 'pre_serve';
  public shotNumberInRally = 0;
  public expectedServerSignX: 1 | -1 = 1;
  public expectedServeTargetSignX: 1 | -1 = -1;
  public serviceSideLabel: '右侧偶数区' | '左侧奇数区' = '右侧偶数区';

  public rallySettled = false;
  public pointOverTimer = 0;
  public lastPointReason: string | null = null;
  public lastPointWinner: Side | null = null;
  public lastOutcome: SettledRallyOutcome | null = null;
  public matchWinner: Side | null = null;
  public ralliesPlayed = 0;

  private netFaultHitter: Side | null = null;
  private firstBounceValidated = false;
  private nvzMomentumActive: Record<Side, boolean> = { player: false, ai: false };
  private nvzAirborneOrMoving: Record<Side, boolean> = { player: false, ai: false };
  private nvzMomentumTimer: Record<Side, number> = { player: 0, ai: 0 };
  private lastGroundedInKitchen: Record<Side, boolean> = { player: false, ai: false };
  private pendingDeadBallOutcome: {
    winner: Side;
    reason: string;
    faultBy: Side | null;
  } | null = null;

  constructor(initialServer: Side = 'player', scoringMode: ScoringMode = 'sideout') {
    this.scoringMode = scoringMode;
    this.resetMatch(initialServer);
  }

  public setScoringMode(mode: ScoringMode): void {
    this.scoringMode = mode;
    this.resetMatch('player');
  }

  public resetMatch(initialServer: Side = 'player'): void {
    this.playerScore = 0;
    this.aiScore = 0;
    this.server = initialServer;
    this.lastPointReason = null;
    this.lastPointWinner = null;
    this.lastOutcome = null;
    this.matchWinner = null;
    this.ralliesPlayed = 0;
    this.prepareNextPoint();
  }

  /** 为下一分初始化发球方位与状态 */
  public prepareNextPoint(): void {
    const serverScore = this.server === 'player' ? this.playerScore : this.aiScore;
    const placement = getServePositions(this.server, serverScore);
    this.expectedServerSignX = placement.serverSideSignX;
    this.expectedServeTargetSignX = placement.targetBoxSignX;
    this.serviceSideLabel = placement.sideLabel;

    this.phase = this.server === 'player' ? 'serve_ready' : 'pre_serve';
    this.shotNumberInRally = 0;
    this.rallySettled = false;
    this.pointOverTimer = 0;
    this.netFaultHitter = null;
    this.firstBounceValidated = false;
    this.pendingDeadBallOutcome = null;
    this.nvzMomentumActive = { player: false, ai: false };
    this.nvzAirborneOrMoving = { player: false, ai: false };
    this.nvzMomentumTimer = { player: 0, ai: 0 };
    this.lastGroundedInKitchen = { player: false, ai: false };
  }

  public getTwoBounceStage(): TwoBounceStage {
    if (this.shotNumberInRally <= 1) return 'await_serve_bounce';
    if (this.shotNumberInRally === 2) return 'await_return_bounce';
    return 'open_volley';
  }

  /** 联机客队同步房主权威规则快照 */
  public applySyncedSnapshot(snap: MatchSnapshot): void {
    this.scoringMode = snap.scoringMode;
    this.playerScore = snap.playerScore;
    this.aiScore = snap.aiScore;
    this.server = snap.server;
    this.serviceSideLabel =
      snap.serviceSideLabel === '左侧奇数区' ? '左侧奇数区' : '右侧偶数区';
    this.phase = snap.phase;
    this.lastPointReason = snap.lastPointReason;
    this.lastPointWinner = snap.lastPointWinner;
    this.matchWinner = snap.matchWinner;
    this.ralliesPlayed = snap.ralliesPlayed;
    this.shotNumberInRally =
      snap.twoBounceStage === 'await_serve_bounce'
        ? snap.phase === 'in_play'
          ? 1
          : 0
        : snap.twoBounceStage === 'await_return_bounce'
          ? 2
          : 3;
    const serverScore = this.server === 'player' ? this.playerScore : this.aiScore;
    const placement = getServePositions(this.server, serverScore);
    this.expectedServerSignX = placement.serverSideSignX;
    this.expectedServeTargetSignX = placement.targetBoxSignX;
  }

  public getSnapshot(): MatchSnapshot {
    return {
      scoringMode: this.scoringMode,
      playerScore: this.playerScore,
      aiScore: this.aiScore,
      server: this.server,
      serviceSideLabel: this.serviceSideLabel,
      phase: this.phase,
      twoBounceStage: this.getTwoBounceStage(),
      lastPointReason: this.lastPointReason,
      lastPointWinner: this.lastPointWinner,
      matchWinner: this.matchWinner,
      ralliesPlayed: this.ralliesPlayed,
    };
  }

  /** 检查脚底圆范围是否触及己方 Kitchen 非截击区或 Kitchen 边线 */
  public static isTouchingKitchen(pos: Vec3, side: Side): boolean {
    const halfLine = LINE_WIDTH * 0.5;
    const nvzOuter = NVZ_DEPTH + halfLine + FOOT_RADIUS;
    const sideOuter = COURT_HALF_WIDTH + halfLine + FOOT_RADIUS;
    if (Math.abs(pos.x) > sideOuter) return false;

    if (side === 'player') {
      return pos.z >= -FOOT_RADIUS && pos.z <= nvzOuter;
    }
    return pos.z <= FOOT_RADIUS && pos.z >= -nvzOuter;
  }

  /** 校验发球首次落点是否满足对角发球区与非截击区要求（发球压 Kitchen 线判失误） */
  public static isLegalServeBounce(
    pos: Vec3,
    receiver: Side,
    targetSignX: 1 | -1,
  ): { ok: boolean; reason?: string } {
    const halfLine = LINE_WIDTH * 0.5;
    const onReceiverSide = receiver === 'ai' ? pos.z < 0 : pos.z > 0;
    if (!onReceiverSide) {
      return { ok: false, reason: '发球未过网' };
    }

    // 发球落入非截击厨房区或压非截击厨房线均判失误
    if (Math.abs(pos.z) <= NVZ_DEPTH + halfLine) {
      return { ok: false, reason: '发球失误：落入或压非截击厨房线' };
    }

    if (
      Math.abs(pos.z) > COURT_HALF_LENGTH + halfLine ||
      Math.abs(pos.x) > COURT_HALF_WIDTH + halfLine
    ) {
      return { ok: false, reason: '发球出界' };
    }

    // 发球中线压线算界内
    const inTargetHalf =
      targetSignX > 0 ? pos.x >= -halfLine : pos.x <= halfLine;
    if (!inTargetHalf) {
      return { ok: false, reason: '发球未落入对角发球区' };
    }

    return { ok: true };
  }

  /**
   * 击球接触瞬间校验（发球站位、两次落地规则、Kitchen 截击与惯性开启）
   */
  public onShotHit(
    hitter: Side,
    actorPos: Vec3,
    actorVel: Vec3,
    ballBeforeHit: BallState,
    isServe: boolean,
  ): boolean {
    if (
      this.rallySettled ||
      this.pendingDeadBallOutcome !== null ||
      this.phase === 'match_over'
    ) {
      return false;
    }
    const opponent: Side = hitter === 'player' ? 'ai' : 'player';

    // 注意（USA Pickleball 规则 11.A.2）：对方回球不清除前一名截击者的厨房区惯性监测，直至其落地站稳！
    this.netFaultHitter = null;
    this.firstBounceValidated = false;

    if (isServe || this.shotNumberInRally === 0) {
      // 发球站位校验：须在底线外且位于对应偶右/奇左半区
      const behindBaseline = Math.abs(actorPos.z) >= COURT_HALF_LENGTH - 0.02;
      const onCorrectHalf =
        this.expectedServerSignX > 0 ? actorPos.x >= -0.05 : actorPos.x <= 0.05;
      if (!behindBaseline || !onCorrectHalf) {
        this.settleRally(opponent, '发球站位违规（踩底线或错区）', hitter);
        return false;
      }
      this.phase = 'in_play';
      this.shotNumberInRally = 1;
      return true;
    }

    const isVolley = ballBeforeHit.bounceCountOnSide === 0;

    // 两次落地规则校验：第 1 拍接发、第 2 拍第三跳均不得凌空截击
    if (this.shotNumberInRally === 1 && isVolley) {
      this.resolveOrDeferRally(opponent, '违反两次落地规则：接发须等球落地', hitter);
      return false;
    }
    if (this.shotNumberInRally === 2 && isVolley) {
      this.resolveOrDeferRally(opponent, '违反两次落地规则：发球方回球须等落地', hitter);
      return false;
    }

    // 第 3 拍及以后若凌空截击：区分地面踩入非截击厨房区与区外起跳空中截击（区外起跳合法，但落地踩入判惯性犯规）
    if (actorPos.y <= 0.04) {
      this.lastGroundedInKitchen[hitter] = MatchRules.isTouchingKitchen(actorPos, hitter);
    }
    if (isVolley) {
      const groundedNow = actorPos.y <= 0.04;
      const illegalTakeoffOrStand = groundedNow
        ? MatchRules.isTouchingKitchen(actorPos, hitter)
        : this.lastGroundedInKitchen[hitter];
      if (illegalTakeoffOrStand) {
        this.settleRally(opponent, '非截击厨房区违规截击', hitter);
        return false;
      }
      this.nvzMomentumActive[hitter] = true;
      this.nvzAirborneOrMoving[hitter] =
        !groundedNow ||
        Math.hypot(actorVel.x, actorVel.z) >= 0.15 ||
        Math.abs(actorVel.y) >= 0.1;
      this.nvzMomentumTimer[hitter] = NVZ_MOMENTUM_WINDOW_SEC;
    }

    this.shotNumberInRally += 1;
    return true;
  }

  /**
   * 若获胜方正处于凌空截击滞空或滑行惯性未消状态（USA Pickleball 11.A.2），
   * 先暂挂死球胜负，待其落地恢复控制未踩厨房区后再正式提交唯一一次计分；若惯性踩入厨房区则改判犯规！
   */
  private resolveOrDeferRally(
    winner: Side,
    reason: string,
    faultBy: Side | null = null,
  ): void {
    if (this.rallySettled || this.phase === 'match_over') return;
    if (this.pendingDeadBallOutcome !== null) return;
    if (this.nvzMomentumActive[winner] && this.nvzAirborneOrMoving[winner]) {
      this.pendingDeadBallOutcome = { winner, reason, faultBy };
      return;
    }
    this.settleRally(winner, reason, faultBy);
  }

  /**
   * 物理离散事件驱动（球网碰撞、首跳合法性判定、合法首跳后二次落地及回旋越网判分）
   */
  public onPhysicsEvent(ev: PhysicsEvent, ball: BallState): void {
    if (
      this.rallySettled ||
      this.pendingDeadBallOutcome !== null ||
      this.phase !== 'in_play'
    ) {
      return;
    }
    if (ball.lastHitBy !== 'player' && ball.lastHitBy !== 'ai') return;

    const hitter: Side = ball.lastHitBy;
    const receiver: Side = hitter === 'player' ? 'ai' : 'player';

    if (ev.type === 'NetContact') {
      // 合法擦网发球（isTapeClip: true）继续比赛；撞击网面主体记录待落本侧或停球判负
      if (!ev.isTapeClip) {
        this.netFaultHitter = hitter;
      }
      return;
    }

    if (ev.type === 'BallBounce') {
      const landedOnHitterSide =
        (hitter === 'player' && ev.pos.z >= 0) ||
        (hitter === 'ai' && ev.pos.z <= 0);

      // 阶段一：当前击球尚未完成有效过网首跳
      if (!this.firstBounceValidated && ball.bounceCountOnSide <= 1) {
        if (landedOnHitterSide) {
          const who = hitter === 'player' ? '玩家' : 'AI';
          this.resolveOrDeferRally(
            receiver,
            this.netFaultHitter === hitter
              ? `${who}击球下网未过网`
              : `${who}击球落在本侧半场`,
            hitter,
          );
          return;
        }

        if (this.shotNumberInRally === 1) {
          const check = MatchRules.isLegalServeBounce(
            ev.pos,
            receiver,
            this.expectedServeTargetSignX,
          );
          if (!check.ok) {
            this.resolveOrDeferRally(receiver, check.reason ?? '发球失误', hitter);
          } else {
            this.firstBounceValidated = true;
          }
          return;
        }

        if (ev.courtZone === 'out') {
          const who = hitter === 'player' ? '玩家' : 'AI';
          this.resolveOrDeferRally(receiver, `${who}击球出界`, hitter);
        } else {
          this.firstBounceValidated = true;
        }
        return;
      }

      // 阶段二（USA Pickleball 13.I.2.b）：已完成合法过网首跳且接球方未触球，此后无论在对方场内、界外还是强下旋回旋越网落回本方半场二次触地，均判击球方得分！
      if (this.firstBounceValidated || ball.bounceCountOnSide >= 2) {
        this.resolveOrDeferRally(
          hitter,
          landedOnHitterSide
            ? '合法首跳后回旋过网得分'
            : hitter === 'ai'
              ? '玩家未救起（本方二次落地）'
              : '对方未救起（二次落地得分）',
        );
      }
    }
  }

  /**
   * 固定步长巡检：截击后持续追踪惯性至恢复控制（含对手已回球与球已死球两种情形）、死球兜底及回合倒计时
   */
  public tickStep(
    dt: number,
    player: PlayerState,
    ai: PlayerState,
    ball: BallState,
  ): 'none' | 'start_next_point' {
    if (this.phase === 'point_over') {
      this.pointOverTimer -= dt;
      if (this.pointOverTimer <= 0) {
        this.prepareNextPoint();
        return 'start_next_point';
      }
      return 'none';
    }

    if (this.phase !== 'in_play' || this.rallySettled) {
      return 'none';
    }

    // 1. 更新接地状态并持续监控双方截击后的运动/落地惯性是否踩入非截击厨房区
    const actors: Array<{ side: Side; state: PlayerState }> = [
      { side: 'player', state: player },
      { side: 'ai', state: ai },
    ];
    for (const { side, state } of actors) {
      const grounded = state.pos.y <= 0.04;
      const speed = Math.hypot(state.vel.x, state.vel.z);
      if (grounded) {
        this.lastGroundedInKitchen[side] = MatchRules.isTouchingKitchen(state.pos, side);
      }
      if (!this.nvzMomentumActive[side]) continue;

      this.nvzAirborneOrMoving[side] = !grounded || speed >= 0.18;
      if (!grounded) {
        // 仍在空中滞空：保持惯性窗口直到落地后再检验双脚落点
        this.nvzMomentumTimer[side] = Math.max(this.nvzMomentumTimer[side], 0.35);
        continue;
      }
      if (MatchRules.isTouchingKitchen(state.pos, side)) {
        const opp: Side = side === 'player' ? 'ai' : 'player';
        this.pendingDeadBallOutcome = null;
        this.nvzMomentumActive[side] = false;
        this.nvzAirborneOrMoving[side] = false;
        this.settleRally(opp, '截击惯性踩入非截击厨房区犯规', side);
        return 'none';
      }
      this.nvzMomentumTimer[side] -= dt;
      if (
        this.nvzMomentumTimer[side] <= 0 ||
        (speed < 0.18 && state.phase === 'idle')
      ) {
        this.nvzMomentumActive[side] = false;
        this.nvzAirborneOrMoving[side] = false;
        this.nvzMomentumTimer[side] = 0;
        if (
          this.pendingDeadBallOutcome &&
          this.pendingDeadBallOutcome.winner === side
        ) {
          const pending = this.pendingDeadBallOutcome;
          this.pendingDeadBallOutcome = null;
          this.settleRally(pending.winner, pending.reason, pending.faultBy);
          return 'none';
        }
      }
    }

    if (this.pendingDeadBallOutcome !== null) {
      return 'none';
    }

    // 2. 处理撞网停球或飞出场外过远的死球兜底结算
    if (ball.lastHitBy === 'player' || ball.lastHitBy === 'ai') {
      const hitter: Side = ball.lastHitBy;
      const receiver: Side = hitter === 'player' ? 'ai' : 'player';
      const farOut = Math.abs(ball.pos.z) > 12.5 || Math.abs(ball.pos.x) > 9.5;
      if (ball.resting || farOut) {
        if (this.firstBounceValidated || ball.bounceCountOnSide >= 1) {
          this.resolveOrDeferRally(hitter, '死球得分', null);
        } else {
          this.resolveOrDeferRally(
            receiver,
            this.netFaultHitter === hitter ? '击球下网未过网' : '击球出界',
            hitter,
          );
        }
      }
    }

    return 'none';
  }

  /**
   * 回合统一结算入口（严格防重复结算：每回合仅执行一次）
   */
  public settleRally(
    rallyWinner: Side,
    reason: string,
    faultBy: Side | null = null,
  ): void {
    if (this.rallySettled || this.phase === 'match_over') return;
    this.rallySettled = true;
    this.ralliesPlayed += 1;
    this.lastPointWinner = rallyWinner;
    const scoredPoint =
      this.scoringMode === 'rally' || rallyWinner === this.server;
    this.lastOutcome = {
      winner: rallyWinner,
      faultBy,
      scoredPoint,
      rawReason: reason,
    };

    const winnerName = rallyWinner === 'player' ? '玩家' : 'AI';

    if (this.scoringMode === 'rally') {
      // 每球得分制：赢下该回合即直接得分并获得发球权
      if (rallyWinner === 'player') {
        this.playerScore += 1;
      } else {
        this.aiScore += 1;
      }
      this.server = rallyWinner;
      this.lastPointReason = `${winnerName}得分（${reason}）`;

      const winCandidate =
        rallyWinner === 'player' ? this.playerScore : this.aiScore;
      const otherScore =
        rallyWinner === 'player' ? this.aiScore : this.playerScore;
      if (winCandidate >= WIN_SCORE && winCandidate - otherScore >= MIN_LEAD) {
        this.matchWinner = rallyWinner;
        this.phase = 'match_over';
        return;
      }
    } else if (rallyWinner === this.server) {
      // 传统发球方得分制：只有发球方赢球才加分
      if (this.server === 'player') {
        this.playerScore += 1;
      } else {
        this.aiScore += 1;
      }
      this.lastPointReason = `${winnerName}得分（${reason}）`;

      const winCandidate =
        this.server === 'player' ? this.playerScore : this.aiScore;
      const otherScore =
        this.server === 'player' ? this.aiScore : this.playerScore;
      if (winCandidate >= WIN_SCORE && winCandidate - otherScore >= MIN_LEAD) {
        this.matchWinner = this.server;
        this.phase = 'match_over';
        return;
      }
    } else {
      // 传统发球方得分制：接发方赢得回合只获得发球权，不直接加分
      this.server = rallyWinner;
      this.lastPointReason = `${winnerName}赢回发球权（${reason}）`;
    }

    this.phase = 'point_over';
    this.pointOverTimer = 1.35;
  }
}
