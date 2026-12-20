import { describe, expect, it } from 'vitest';
import {
  NVZ_DEPTH,
  getServePositions,
} from '../config/courtConfig';
import { createIdleBallState } from '../physics/ballPhysics';
import {
  createInitialAiState,
  createInitialPlayerState,
} from '../player/playerController';
import { MatchRules } from '../rules/matchRules';
import { BallState } from '../types/gameTypes';

describe('匹克球官方单打规则状态机', () => {
  it('偶右奇左发球站位与对角发球区校验（含压 Kitchen 线与擦网继续）', () => {
    const pEven = getServePositions('player', 0);
    expect(pEven.serverSideSignX).toBe(1);
    expect(pEven.targetBoxSignX).toBe(-1);
    expect(pEven.sideLabel).toBe('右侧偶数区');

    const pOdd = getServePositions('player', 3);
    expect(pOdd.serverSideSignX).toBe(-1);
    expect(pOdd.targetBoxSignX).toBe(1);
    expect(pOdd.sideLabel).toBe('左侧奇数区');

    const aiEven = getServePositions('ai', 2);
    expect(aiEven.serverSideSignX).toBe(-1);
    expect(aiEven.targetBoxSignX).toBe(1);

    // 合法对角发球
    expect(
      MatchRules.isLegalServeBounce({ x: -1.4, y: 0.037, z: -4.2 }, 'ai', -1).ok,
    ).toBe(true);
    // 发球错区
    expect(
      MatchRules.isLegalServeBounce({ x: 1.4, y: 0.037, z: -4.2 }, 'ai', -1).ok,
    ).toBe(false);
    // 发球落入或压 Kitchen 线均判失误
    expect(
      MatchRules.isLegalServeBounce({ x: -1.4, y: 0.037, z: -NVZ_DEPTH }, 'ai', -1).ok,
    ).toBe(false);

    // 合法擦网发球（isTapeClip: true）后落入对角有效区，比赛继续
    const rules = new MatchRules('player');
    const ball: BallState = {
      ...createIdleBallState(),
      lastHitBy: 'player',
      active: true,
      resting: false,
      bounceCountOnSide: 0,
    };
    const serveOk = rules.onShotHit(
      'player',
      { x: 1.52, y: 0, z: 6.98 },
      { x: 0, y: 0, z: 0 },
      ball,
      true,
    );
    expect(serveOk).toBe(true);

    rules.onPhysicsEvent(
      { type: 'NetContact', pos: { x: 0, y: 0.88, z: 0 }, speed: 14, isTapeClip: true },
      ball,
    );
    expect(rules.rallySettled).toBe(false);

    ball.bounceCountOnSide = 1;
    rules.onPhysicsEvent(
      {
        type: 'BallBounce',
        pos: { x: -1.4, y: 0.037, z: -4.1 },
        speed: 10,
        courtZone: 'in_opponent',
      },
      ball,
    );
    expect(rules.rallySettled).toBe(false);
    expect(rules.phase).toBe('in_play');
  });

  it('严格执行两次落地规则：第 1、2 拍未落地截击直接判负，第 3 拍起允许合法截击', () => {
    const rules = new MatchRules('player');
    const ball: BallState = {
      ...createIdleBallState(),
      lastHitBy: 'player',
      active: true,
      resting: false,
      bounceCountOnSide: 0,
    };

    // 玩家发球
    expect(
      rules.onShotHit('player', { x: 1.5, y: 0, z: 7.0 }, { x: 0, y: 0, z: 0 }, ball, true),
    ).toBe(true);

    // AI 接发未等落地直接凌空截击 -> 违规判玩家得分
    const aiVolleyServe = rules.onShotHit(
      'ai',
      { x: -1.4, y: 0, z: -3.2 },
      { x: 0, y: 0, z: 0 },
      { ...ball, bounceCountOnSide: 0 },
      false,
    );
    expect(aiVolleyServe).toBe(false);
    expect(rules.rallySettled).toBe(true);
    expect(rules.playerScore).toBe(1);

    // 新一分：合法接发落地 + 第 3 拍落地后，第 4 拍允许在非 Kitchen 区合法截击
    rules.prepareNextPoint();
    expect(
      rules.onShotHit('player', { x: -1.5, y: 0, z: 7.0 }, { x: 0, y: 0, z: 0 }, ball, true),
    ).toBe(true);
    expect(
      rules.onShotHit(
        'ai',
        { x: 1.4, y: 0, z: -4.2 },
        { x: 0, y: 0, z: 0 },
        { ...ball, bounceCountOnSide: 1 },
        false,
      ),
    ).toBe(true);
    expect(
      rules.onShotHit(
        'player',
        { x: 0.4, y: 0, z: 3.8 },
        { x: 0, y: 0, z: 0 },
        { ...ball, bounceCountOnSide: 1 },
        false,
      ),
    ).toBe(true);
    // 第 4 拍在非 Kitchen 区截击（bounceCountOnSide=0）应当合法
    expect(
      rules.onShotHit(
        'ai',
        { x: 0.2, y: 0, z: -2.65 },
        { x: 0, y: 0, z: 0 },
        { ...ball, bounceCountOnSide: 0 },
        false,
      ),
    ).toBe(true);
    expect(rules.rallySettled).toBe(false);
  });

  it('Kitchen 非截击区规则：落地球可打，直接截击或截击后惯性踩线均判犯规', () => {
    const rules = new MatchRules('player');
    const ball: BallState = {
      ...createIdleBallState(),
      active: true,
      resting: false,
      bounceCountOnSide: 1,
    };

    // 推演到第 3 拍之后开放截击阶段
    rules.onShotHit('player', { x: 1.5, y: 0, z: 7.0 }, { x: 0, y: 0, z: 0 }, ball, true);
    rules.onShotHit('ai', { x: -1.5, y: 0, z: -4.5 }, { x: 0, y: 0, z: 0 }, ball, false);
    rules.onShotHit('player', { x: 0, y: 0, z: 3.5 }, { x: 0, y: 0, z: 0 }, ball, false);

    // 1. Kitchen 内击打已落地球（bounceCountOnSide=1）完全合法
    expect(
      rules.onShotHit(
        'ai',
        { x: 0, y: 0, z: -1.5 },
        { x: 0, y: 0, z: 0 },
        { ...ball, bounceCountOnSide: 1 },
        false,
      ),
    ).toBe(true);
    expect(rules.rallySettled).toBe(false);

    // 2. 玩家在 Kitchen 线上直接凌空截击（bounceCountOnSide=0）-> 立即犯规
    expect(
      rules.onShotHit(
        'player',
        { x: 0, y: 0, z: NVZ_DEPTH },
        { x: 0, y: 0, z: 0 },
        { ...ball, bounceCountOnSide: 0 },
        false,
      ),
    ).toBe(false);
    expect(rules.rallySettled).toBe(true);
    expect(rules.lastPointWinner).toBe('ai');

    // 3. 截击瞬间站在 Kitchen 外合法，但后续惯性滑入 Kitchen -> 判犯规
    const rules2 = new MatchRules('player');
    rules2.onShotHit('player', { x: 1.5, y: 0, z: 7.0 }, { x: 0, y: 0, z: 0 }, ball, true);
    rules2.onShotHit('ai', { x: -1.5, y: 0, z: -4.5 }, { x: 0, y: 0, z: 0 }, ball, false);
    rules2.onShotHit('player', { x: 0, y: 0, z: 3.5 }, { x: 0, y: 0, z: 0 }, ball, false);
    // 玩家在 z = 2.60 处合法截击
    expect(
      rules2.onShotHit(
        'player',
        { x: 0, y: 0, z: 2.6 },
        { x: 0, y: 0, z: -2.0 },
        { ...ball, bounceCountOnSide: 0 },
        false,
      ),
    ).toBe(true);
    expect(rules2.rallySettled).toBe(false);

    const pState = createInitialPlayerState();
    pState.pos = { x: 0, y: 0, z: 1.9 }; // 惯性踩入 Kitchen
    pState.vel = { x: 0, y: 0, z: -1.5 };
    const aiState = createInitialAiState();
    rules2.tickStep(1 / 60, pState, aiState, { ...ball, lastHitBy: 'player' });
    expect(rules2.rallySettled).toBe(true);
    expect(rules2.lastPointWinner).toBe('ai');
  });

  it('发球方得分制、11分领先2分获胜与单回合防重复结算', () => {
    const rules = new MatchRules('player');

    // 接发方 AI 赢球：只换发球权，比分仍 0:0
    rules.settleRally('ai', '出界');
    expect(rules.playerScore).toBe(0);
    expect(rules.aiScore).toBe(0);
    expect(rules.server).toBe('ai');

    // 同回合再次调用 settleRally 不得重复结算
    rules.settleRally('ai', '重复事件');
    expect(rules.aiScore).toBe(0);

    // 模拟 10:10 平局，需领先 2 分才能结束
    rules.prepareNextPoint();
    rules.server = 'player';
    rules.playerScore = 10;
    rules.aiScore = 10;
    rules.settleRally('player', '得分');
    expect(rules.playerScore).toBe(11);
    expect(rules.phase).toBe('point_over');
    expect(rules.matchWinner).toBeNull();

    rules.prepareNextPoint();
    rules.settleRally('player', '再得一分');
    expect(rules.playerScore).toBe(12);
    expect(rules.phase).toBe('match_over');
    expect(rules.matchWinner).toBe('player');
  });

  it('每球得分制下无论谁发球，玩家赢下回合即直接给玩家加分且不误判给 AI', () => {
    const rules = new MatchRules('ai', 'rally');
    expect(rules.scoringMode).toBe('rally');

    const ball: BallState = {
      ...createIdleBallState(),
      lastHitBy: 'ai',
      active: true,
      resting: false,
      bounceCountOnSide: 0,
    };

    // AI 发球失误（落入玩家 Kitchen）-> 即使当前是 AI 发球，玩家也直接得分 1:0
    expect(
      rules.onShotHit('ai', { x: -1.5, y: 0, z: -7.0 }, { x: 0, y: 0, z: 0 }, ball, true),
    ).toBe(true);
    ball.bounceCountOnSide = 1;
    rules.onPhysicsEvent(
      {
        type: 'BallBounce',
        pos: { x: 1.2, y: 0.037, z: 1.5 },
        speed: 10,
        courtZone: 'kitchen_player',
      },
      ball,
    );
    expect(rules.rallySettled).toBe(true);
    expect(rules.lastPointWinner).toBe('player');
    expect(rules.playerScore).toBe(1);
    expect(rules.aiScore).toBe(0);
    expect(rules.server).toBe('player');
  });

  it('球在 AI 侧近网二次落地时，即使玩家曾合法截击过，也不误用球落点坐标判玩家 Kitchen 踩线', () => {
    const rules = new MatchRules('player', 'rally');
    const ball: BallState = {
      ...createIdleBallState(),
      active: true,
      resting: false,
      bounceCountOnSide: 1,
    };

    // 推演到第 3 拍之后，玩家站在 z=2.8（Kitchen 外）合法截击
    rules.onShotHit('player', { x: 1.5, y: 0, z: 7.0 }, { x: 0, y: 0, z: 0 }, ball, true);
    rules.onShotHit('ai', { x: -1.5, y: 0, z: -4.5 }, { x: 0, y: 0, z: 0 }, ball, false);
    rules.onShotHit('player', { x: 0, y: 0, z: 3.5 }, { x: 0, y: 0, z: 0 }, ball, false);
    rules.onShotHit('ai', { x: 0, y: 0, z: -3.5 }, { x: 0, y: 0, z: 0 }, ball, false);
    expect(
      rules.onShotHit(
        'player',
        { x: 0, y: 0, z: 2.8 },
        { x: 0, y: 0, z: 0 },
        { ...ball, bounceCountOnSide: 0 },
        false,
      ),
    ).toBe(true);

    // 球过网后在 AI 侧 z=-0.08 连续落地两次 -> 必须判玩家得分，而不是 AI 得分
    const pBall: BallState = {
      ...ball,
      lastHitBy: 'player',
      bounceCountOnSide: 1,
    };
    rules.onPhysicsEvent(
      {
        type: 'BallBounce',
        pos: { x: 0.2, y: 0.037, z: -0.08 },
        speed: 6,
        courtZone: 'kitchen_opponent',
      },
      pBall,
    );
    pBall.bounceCountOnSide = 2;
    rules.onPhysicsEvent(
      {
        type: 'BallBounce',
        pos: { x: 0.2, y: 0.037, z: -0.1 },
        speed: 4,
        courtZone: 'kitchen_opponent',
      },
      pBall,
    );

    expect(rules.rallySettled).toBe(true);
    expect(rules.lastPointWinner).toBe('player');
    expect(rules.playerScore).toBe(1);
    expect(rules.aiScore).toBe(0);
  });

  it('Kitchen 外起跳凌空跃入禁区上空截击合法，但落地踩入 Kitchen 判惯性犯规；Kitchen 内起跳直接判犯规', () => {
    const rules = new MatchRules('player', 'rally');
    const ball: BallState = {
      ...createIdleBallState(),
      active: true,
      resting: false,
      bounceCountOnSide: 1,
    };

    // 推演到第 3 拍之后开放截击阶段
    rules.onShotHit('player', { x: 1.5, y: 0, z: 7.0 }, { x: 0, y: 0, z: 0 }, ball, true);
    rules.onShotHit('ai', { x: -1.5, y: 0, z: -4.5 }, { x: 0, y: 0, z: 0 }, ball, false);
    rules.onShotHit('player', { x: 0, y: 0, z: 3.5 }, { x: 0, y: 0, z: 0 }, ball, false);
    rules.onShotHit('ai', { x: 0, y: 0, z: -3.5 }, { x: 0, y: 0, z: 0 }, ball, false);

    const pState = createInitialPlayerState();
    const aiState = createInitialAiState();

    // 1. 玩家在 Kitchen 外 (z = 2.45, y = 0) 踏地后起跳，空中飘入 z = 1.95, y = 0.85 处凌空扣杀：触球合法
    pState.pos = { x: 0, y: 0, z: 2.45 };
    rules.tickStep(1 / 120, pState, aiState, { ...ball, lastHitBy: 'ai' });

    pState.pos = { x: 0, y: 0.85, z: 1.95 };
    expect(
      rules.onShotHit(
        'player',
        pState.pos,
        { x: 0, y: 1.2, z: -1.0 },
        { ...ball, bounceCountOnSide: 0 },
        false,
      ),
    ).toBe(true);
    expect(rules.rallySettled).toBe(false);

    // 滞空期间即使水平投影在 Kitchen 内也不提前判犯规
    rules.tickStep(0.15, pState, aiState, { ...ball, lastHitBy: 'player' });
    expect(rules.rallySettled).toBe(false);

    // 若落地踩在 Kitchen 内 (z = 1.92, y = 0) -> 立刻判截击惯性踩入 Kitchen 犯规
    pState.pos = { x: 0, y: 0, z: 1.92 };
    rules.tickStep(1 / 120, pState, aiState, { ...ball, lastHitBy: 'player' });
    expect(rules.rallySettled).toBe(true);
    expect(rules.lastPointWinner).toBe('ai');

    // 2. 若起跳前双脚已在 Kitchen 内 (z = 1.98, y = 0)，即使跳到空中击球也立即判犯规
    rules.prepareNextPoint();
    const aiServePos = getServePositions('ai', rules.aiScore).serverPos;
    expect(rules.onShotHit('ai', aiServePos, { x: 0, y: 0, z: 0 }, ball, true)).toBe(true);
    expect(rules.onShotHit('player', { x: -1.5, y: 0, z: 4.5 }, { x: 0, y: 0, z: 0 }, ball, false)).toBe(true);
    expect(rules.onShotHit('ai', { x: 0, y: 0, z: -3.5 }, { x: 0, y: 0, z: 0 }, ball, false)).toBe(true);

    pState.pos = { x: 0, y: 0, z: 1.98 };
    rules.tickStep(1 / 120, pState, aiState, { ...ball, lastHitBy: 'ai' });
    pState.pos = { x: 0, y: 0.75, z: 1.98 };
    expect(
      rules.onShotHit(
        'player',
        pState.pos,
        { x: 0, y: 1.0, z: 0 },
        { ...ball, bounceCountOnSide: 0 },
        false,
      ),
    ).toBe(false);
    expect(rules.rallySettled).toBe(true);
    expect(rules.lastPointWinner).toBe('ai');
  });
});
