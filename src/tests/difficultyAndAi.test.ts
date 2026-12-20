import { describe, expect, it } from 'vitest';
import { AiController } from '../ai/aiController';
import { AI_BOUNDS } from '../config/courtConfig';
import { getDifficultyProfile } from '../config/difficultyConfig';
import { DEFAULT_PHYSICS_CONFIG } from '../config/physicsConfig';
import { DEFAULT_CHARGE_CONFIG, SWING_TIMING } from '../config/shotConfig';
import { createIdleBallState, predictTrajectory, stepBall } from '../physics/ballPhysics';
import {
  DEFAULT_CAMERA_BASIS,
  createInitialAiState,
  createInitialPlayerState,
  updatePlayer,
} from '../player/playerController';
import { MatchRules } from '../rules/matchRules';
import {
  computeShotLaunch,
  evaluateSwingContact,
} from '../shot/shotSystem';
import { BallState } from '../types/gameTypes';

describe('难度调节（降速+大拍面）与公平 AI 对手', () => {
  it('简单难度显著降低球体实时飞行速度但保持物理落点不变，且增大拍面接触半径但不远程吸球', () => {
    const easy = getDifficultyProfile('easy');
    const hard = getDifficultyProfile('hard');

    expect(easy.ballTimeScale).toBeLessThan(hard.ballTimeScale);
    expect(easy.standardReachRadius).toBeGreaterThan(hard.standardReachRadius);

    // 1. 同一初速度在简单与困难模式下按各自 ballTimeScale 步进：相同物理时间后落点一致，但简单耗时更长
    const launchBall: BallState = {
      ...createIdleBallState(),
      pos: { x: 0, y: 1.0, z: -5.5 },
      vel: { x: 0, y: 4.8, z: 14.0 },
      spin: { x: 16, y: 0, z: 0 },
      active: true,
      resting: false,
    };

    const simulateUntilBounce = (timeScale: number) => {
      let b = launchBall;
      let wallTime = 0;
      const dt = DEFAULT_PHYSICS_CONFIG.fixedDt;
      for (let i = 0; i < 600; i++) {
        const res = stepBall(b, dt * timeScale, DEFAULT_PHYSICS_CONFIG);
        b = res.next;
        wallTime += dt;
        const bounce = res.events.find((e) => e.type === 'BallBounce');
        if (bounce && bounce.type === 'BallBounce') {
          return { wallTime, pos: bounce.pos };
        }
      }
      return null;
    };

    const resEasy = simulateUntilBounce(easy.ballTimeScale);
    const resHard = simulateUntilBounce(hard.ballTimeScale);
    expect(resEasy).not.toBeNull();
    expect(resHard).not.toBeNull();
    expect(resEasy!.wallTime).toBeGreaterThan(resHard!.wallTime * 1.3);
    expect(Math.abs(resEasy!.pos.z - resHard!.pos.z)).toBeLessThan(0.08);

    // 2. 偏离拍甜点 1.45m：困难模式超出标准拍距进入黄圈救球，简单模式仍在绿圈标准击球；
    //    偏离拍甜点 2.45m：困难模式超出红圈直接 MISS，简单模式仍属红圈勉强碰球；3.5m 远球在简单模式仍旧 MISS
    const player = createInitialPlayerState();
    player.phase = 'active';
    player.phaseElapsed = SWING_TIMING.activeDuration * 0.45;
    const strikeCenterX = player.pos.x + 0.28;

    const midOffBall: BallState = {
      ...createIdleBallState(),
      pos: { x: strikeCenterX + 1.45, y: 0.95, z: player.pos.z - 0.16 },
      active: true,
      resting: false,
    };
    const wideRedBall: BallState = {
      ...createIdleBallState(),
      pos: { x: strikeCenterX + 2.45, y: 0.95, z: player.pos.z - 0.16 },
      active: true,
      resting: false,
    };
    const farBall: BallState = {
      ...createIdleBallState(),
      pos: { x: strikeCenterX + 3.5, y: 0.95, z: player.pos.z - 0.16 },
      active: true,
      resting: false,
    };

    const hardMid = evaluateSwingContact(player, midOffBall, midOffBall.pos, hard);
    const easyMid = evaluateSwingContact(player, midOffBall, midOffBall.pos, easy);
    expect(hardMid.isScramble).toBe(true);
    expect(hardMid.contactZone).toBe('yellow');
    expect(easyMid.hit).toBe(true);
    expect(easyMid.isScramble).toBe(false);
    expect(easyMid.contactZone).toBe('green');

    expect(evaluateSwingContact(player, wideRedBall, wideRedBall.pos, hard).hit).toBe(false);
    const easyRed = evaluateSwingContact(player, wideRedBall, wideRedBall.pos, easy);
    expect(easyRed.hit).toBe(true);
    expect(easyRed.contactZone).toBe('red');
    expect(evaluateSwingContact(player, farBall, farBall.pos, easy).hit).toBe(false);
  });

  it('AI 能在 Z<0 半场合法发球过网进入对角有效区，且困难档反应更快并合法回击', () => {
    const easy = getDifficultyProfile('easy');
    const hard = getDifficultyProfile('hard');
    expect(hard.aiReactionDelaySec).toBeLessThan(easy.aiReactionDelaySec);
    expect(hard.aiMaxCharge).toBeGreaterThan(easy.aiMaxCharge);

    const ai = createInitialAiState();
    ai.pos = { x: -1.52, y: 0, z: -6.98 };
    const player = createInitialPlayerState();
    const aiCtrl = new AiController();
    const rules = new MatchRules('ai');

    let ball: BallState = {
      ...createIdleBallState(),
      pos: { x: ai.pos.x - 0.28, y: 0.88, z: ai.pos.z + 0.16 },
      active: true,
      resting: false,
    };

    let aiServed = false;
    let firstBounceZ: number | null = null;
    const dt = DEFAULT_PHYSICS_CONFIG.fixedDt;

    for (let step = 0; step < 500; step++) {
      const cmd = aiCtrl.computeInput(
        ai,
        player,
        ball,
        hard,
        DEFAULT_PHYSICS_CONFIG,
        DEFAULT_CHARGE_CONFIG,
        dt,
        {
          phase: rules.phase,
          server: rules.server,
          aiScore: rules.aiScore,
          shotNumberInRally: rules.shotNumberInRally,
          playerShotSeq: 0,
        },
      );
      if (cmd.shouldEnterServeReady) {
        ai.phase = 'serve_ready';
        rules.phase = 'serve_ready';
      }

      updatePlayer(
        ai,
        cmd.stepInput,
        DEFAULT_CAMERA_BASIS,
        ball,
        dt,
        DEFAULT_CHARGE_CONFIG,
        { bounds: AI_BOUNDS, maxWalkSpeed: hard.aiMaxWalkSpeed },
      );

      if (
        !aiServed &&
        (ai.phase === 'serve_ready' || (ai.lockedIsServe && ai.phase === 'charging'))
      ) {
        ball.pos = { x: ai.pos.x - 0.28, y: 0.88, z: ai.pos.z + 0.16 };
        continue;
      }

      const prevPos = { ...ball.pos };
      const stepRes = stepBall(ball, dt, DEFAULT_PHYSICS_CONFIG);
      ball = stepRes.next;

      for (const ev of stepRes.events) {
        rules.onPhysicsEvent(ev, ball);
        if (ev.type === 'BallBounce' && firstBounceZ === null && aiServed) {
          firstBounceZ = ev.pos.z;
        }
      }

      if (!aiServed && ai.phase === 'active' && !ai.hasHitInCurrentSwing) {
        const contact = evaluateSwingContact(ai, ball, prevPos);
        expect(contact.hit).toBe(true);
        ai.hasHitInCurrentSwing = true;
        const ok = rules.onShotHit('ai', ai.pos, ai.vel, ball, true);
        expect(ok).toBe(true);
        const launch = computeShotLaunch({
          player: ai,
          ball,
          contactPos: contact.contactPos,
          timing: contact.timing,
          isScramble: false,
        });
        expect(launch.resolvedShotType).toBe('serve');
        ball = {
          pos: contact.contactPos,
          vel: launch.vel,
          spin: launch.spin,
          active: true,
          resting: false,
          lastHitBy: 'ai',
          bounceCountOnSide: 0,
        };
        aiServed = true;
      }

      if (firstBounceZ !== null) break;
    }

    expect(aiServed).toBe(true);
    expect(firstBounceZ).not.toBeNull();
    // 落点须越过玩家侧 Kitchen (> 2.1336m) 且在底线内 (< 6.7056m)，且规则未判失误
    expect(firstBounceZ!).toBeGreaterThan(2.15);
    expect(firstBounceZ!).toBeLessThan(6.72);
    expect(rules.rallySettled).toBe(false);
    expect(ai.pos.z).toBeLessThanOrEqual(AI_BOUNDS.maxZ);
  });

  it('玩家发球后 AI 在简单/普通/困难三档均能移动接发并合法回球过网（不卡死、不提前挥空）', () => {
    for (const level of ['easy', 'normal', 'hard'] as const) {
      const profile = getDifficultyProfile(level);
      const player = createInitialPlayerState();
      player.pos = { x: 1.52, y: 0, z: 6.98 };
      player.lockedAim = { x: -0.25, y: 0, z: -0.97 };
      player.lockedChargeRatio = 0.56;
      player.lockedShotButton = 'left';
      player.lockedIsServe = true;

      const ai = createInitialAiState();
      ai.pos = { x: -1.52, y: 0, z: -6.55 };
      const aiCtrl = new AiController();
      const rules = new MatchRules('player');

      const servePos = { x: 1.8, y: 0.88, z: 6.82 };
      const serveInit = computeShotLaunch({
        player,
        ball: { ...createIdleBallState(), pos: servePos, active: true, resting: false },
        contactPos: servePos,
        timing: 'PERFECT',
        isScramble: false,
      });

      let ball: BallState = {
        pos: servePos,
        vel: serveInit.vel,
        spin: serveInit.spin,
        active: true,
        resting: false,
        lastHitBy: 'player',
        bounceCountOnSide: 0,
      };
      expect(rules.onShotHit('player', player.pos, player.vel, ball, true)).toBe(true);

      let aiHitDebug = '';
      let aiReturned = false;
      let aiReturnBouncedOnPlayerSide = false;
      const dt = DEFAULT_PHYSICS_CONFIG.fixedDt;

      for (let step = 0; step < 900; step++) {
        const cmd = aiCtrl.computeInput(
          ai,
          player,
          ball,
          profile,
          DEFAULT_PHYSICS_CONFIG,
          DEFAULT_CHARGE_CONFIG,
          dt,
          {
            phase: rules.phase,
            server: rules.server,
            aiScore: rules.aiScore,
            shotNumberInRally: rules.shotNumberInRally,
            playerShotSeq: 1,
          },
        );
        updatePlayer(
          ai,
          cmd.stepInput,
          DEFAULT_CAMERA_BASIS,
          ball,
          dt,
          DEFAULT_CHARGE_CONFIG,
          {
            bounds: AI_BOUNDS,
            activeWindowScale: profile.activeWindowScale,
            maxWalkSpeed: profile.aiMaxWalkSpeed,
          },
        );

        const prevPos = { ...ball.pos };
        const stepRes = stepBall(ball, dt * profile.ballTimeScale, DEFAULT_PHYSICS_CONFIG);
        ball = stepRes.next;

        for (const ev of stepRes.events) {
          rules.onPhysicsEvent(ev, ball);
          if (ev.type === 'BallBounce' && aiReturned && ev.pos.z > 0) {
            aiReturnBouncedOnPlayerSide = true;
          }
        }

        if (!aiReturned && ai.phase === 'active' && !ai.hasHitInCurrentSwing) {
          const contact = evaluateSwingContact(ai, ball, prevPos);
          if (contact.hit) {
            ai.hasHitInCurrentSwing = true;
            const legal = rules.onShotHit('ai', ai.pos, ai.vel, ball, false);
            expect(legal).toBe(true);
            const launch = computeShotLaunch({
              player: ai,
              ball,
              contactPos: contact.contactPos,
              timing: contact.timing,
              isScramble: contact.isScramble,
            });
            aiHitDebug = `type=${launch.resolvedShotType} charge=${ai.lockedChargeRatio.toFixed(2)} speed=${launch.speed.toFixed(1)} pos=(${contact.contactPos.x.toFixed(2)},${contact.contactPos.y.toFixed(2)},${contact.contactPos.z.toFixed(2)}) vel=(${launch.vel.x.toFixed(1)},${launch.vel.y.toFixed(1)},${launch.vel.z.toFixed(1)}) timing=${contact.timing} scramble=${contact.isScramble}`;
            ball = {
              pos: contact.contactPos,
              vel: launch.vel,
              spin: launch.spin,
              active: true,
              resting: false,
              lastHitBy: 'ai',
              bounceCountOnSide: 0,
            };
            aiReturned = true;
          }
        }

        if (aiReturnBouncedOnPlayerSide) break;
      }

      expect(aiReturned, `${level} AI 未能击中玩家发球`).toBe(true);
      expect(aiReturnBouncedOnPlayerSide, `${level} AI 回球未过网落回玩家半场 (${aiHitDebug}, reason=${rules.lastPointReason})`).toBe(true);
      expect(rules.rallySettled, `${level} 回合意外结算: ${rules.lastPointReason} (${aiHitDebug})`).toBe(false);
    }
  });

  it('连续多拍对打闭环：玩家发球 -> AI 回球 -> 玩家再打 -> AI 再次合法回球', () => {
    const profile = getDifficultyProfile('normal');
    const player = createInitialPlayerState();
    player.pos = { x: 1.52, y: 0, z: 6.98 };
    player.lockedAim = { x: -0.25, y: 0, z: -0.97 };
    player.lockedChargeRatio = 0.55;
    player.lockedShotButton = 'left';
    player.lockedIsServe = true;

    const ai = createInitialAiState();
    ai.pos = { x: -1.52, y: 0, z: -6.55 };
    const aiCtrl = new AiController();
    const rules = new MatchRules('player');

    const servePos = { x: 1.8, y: 0.88, z: 6.82 };
    const serveInit = computeShotLaunch({
      player,
      ball: { ...createIdleBallState(), pos: servePos, active: true, resting: false },
      contactPos: servePos,
      timing: 'PERFECT',
      isScramble: false,
    });

    let ball: BallState = {
      pos: servePos,
      vel: serveInit.vel,
      spin: serveInit.spin,
      active: true,
      resting: false,
      lastHitBy: 'player',
      bounceCountOnSide: 0,
    };
    let playerShotSeq = 1;
    rules.onShotHit('player', player.pos, player.vel, ball, true);

    let aiHits = 0;
    let playerSecondHitDone = false;
    const dt = DEFAULT_PHYSICS_CONFIG.fixedDt;

    for (let step = 0; step < 1600; step++) {
      const cmd = aiCtrl.computeInput(
        ai,
        player,
        ball,
        profile,
        DEFAULT_PHYSICS_CONFIG,
        DEFAULT_CHARGE_CONFIG,
        dt,
        {
          phase: rules.phase,
          server: rules.server,
          aiScore: rules.aiScore,
          shotNumberInRally: rules.shotNumberInRally,
          playerShotSeq,
        },
      );
      updatePlayer(
        ai,
        cmd.stepInput,
        DEFAULT_CAMERA_BASIS,
        ball,
        dt,
        DEFAULT_CHARGE_CONFIG,
        {
          bounds: AI_BOUNDS,
          activeWindowScale: profile.activeWindowScale,
          maxWalkSpeed: profile.aiMaxWalkSpeed,
        },
      );

      const prevPos = { ...ball.pos };
      const stepRes = stepBall(ball, dt * profile.ballTimeScale, DEFAULT_PHYSICS_CONFIG);
      ball = stepRes.next;

      for (const ev of stepRes.events) {
        rules.onPhysicsEvent(ev, ball);
      }

      // 模拟玩家在球落地弹起后打出第 3 拍回球给 AI
      if (
        !playerSecondHitDone &&
        ball.lastHitBy === 'ai' &&
        ball.bounceCountOnSide === 1 &&
        ball.pos.z > 1.0 &&
        ball.pos.y >= 0.36 &&
        ball.vel.y <= 0
      ) {
        player.pos = { x: ball.pos.x - 0.25, y: 0, z: ball.pos.z + 0.16 };
        player.lockedAim = { x: -ball.pos.x * 0.08, y: 0, z: -0.995 };
        player.lockedChargeRatio = ball.pos.z < 4.5 ? 0.4 : 0.48;
        player.lockedShotButton = 'left';
        player.lockedIsServe = false;
        expect(rules.onShotHit('player', player.pos, player.vel, ball, false)).toBe(true);
        const pLaunch = computeShotLaunch({
          player,
          ball,
          contactPos: ball.pos,
          timing: 'PERFECT',
          isScramble: false,
        });
        ball = {
          pos: { ...ball.pos },
          vel: pLaunch.vel,
          spin: pLaunch.spin,
          active: true,
          resting: false,
          lastHitBy: 'player',
          bounceCountOnSide: 0,
        };
        playerShotSeq += 1;
        playerSecondHitDone = true;
      }

      if (!rules.rallySettled && ai.phase === 'active' && !ai.hasHitInCurrentSwing) {
        const contact = evaluateSwingContact(ai, ball, prevPos);
        if (contact.hit) {
          ai.hasHitInCurrentSwing = true;
          const ok = rules.onShotHit('ai', ai.pos, ai.vel, ball, false);
          expect(ok, `AI 击球犯规: ${rules.lastPointReason}, aiPosZ=${ai.pos.z.toFixed(2)}, bounce=${ball.bounceCountOnSide}`).toBe(true);
          const launch = computeShotLaunch({
            player: ai,
            ball,
            contactPos: contact.contactPos,
            timing: contact.timing,
            isScramble: contact.isScramble,
          });
          ball = {
            pos: contact.contactPos,
            vel: launch.vel,
            spin: launch.spin,
            active: true,
            resting: false,
            lastHitBy: 'ai',
            bounceCountOnSide: 0,
          };
          aiHits += 1;
          if (aiHits >= 2) break;
        }
      }
    }

    expect(playerSecondHitDone, `玩家第3拍未触发，状态=${rules.lastPointReason}, 球位置z=${ball.pos.z.toFixed(2)}, y=${ball.pos.y.toFixed(2)}, bounce=${ball.bounceCountOnSide}, hitBy=${ball.lastHitBy}`).toBe(true);
    expect(aiHits, `aiHits=${aiHits}, reason=${rules.lastPointReason}, ballPos=(${ball.pos.x.toFixed(2)},${ball.pos.y.toFixed(2)},${ball.pos.z.toFixed(2)})`).toBe(2);
    expect(rules.shotNumberInRally).toBeGreaterThanOrEqual(4);
    expect(rules.rallySettled).toBe(false);
  });

  it('玩家发球入有效区后站立不动漏接 AI 回球，三档难度下均判 AI 得分而非玩家得分', () => {
    for (const level of ['easy', 'normal', 'hard'] as const) {
      for (const serveCharge of [0.35, 0.52, 0.68]) {
        const profile = getDifficultyProfile(level);
        const player = createInitialPlayerState();
        player.pos = { x: 1.52, y: 0, z: 6.98 };
        player.lockedAim = { x: -0.25, y: 0, z: -0.97 };
        player.lockedChargeRatio = serveCharge;
        player.lockedShotButton = 'left';
        player.lockedIsServe = true;

        const ai = createInitialAiState();
        ai.pos = { x: -1.52, y: 0, z: -6.55 };
        const aiCtrl = new AiController();
        const rules = new MatchRules('player', 'rally');

        const servePos = { x: 1.8, y: 0.88, z: 6.82 };
        const serveInit = computeShotLaunch({
          player,
          ball: { ...createIdleBallState(), pos: servePos, active: true, resting: false },
          contactPos: servePos,
          timing: 'PERFECT',
          isScramble: false,
        });

        let ball: BallState = {
          pos: servePos,
          vel: serveInit.vel,
          spin: serveInit.spin,
          active: true,
          resting: false,
          lastHitBy: 'player',
          bounceCountOnSide: 0,
        };
        expect(rules.onShotHit('player', player.pos, player.vel, ball, true)).toBe(true);

        let aiReturned = false;
        let aiDebug = '';
        let aiBouncePos: { x: number; z: number } | null = null;
        const dt = DEFAULT_PHYSICS_CONFIG.fixedDt;

        for (let step = 0; step < 1800; step++) {
          const cmd = aiCtrl.computeInput(
            ai,
            player,
            ball,
            profile,
            DEFAULT_PHYSICS_CONFIG,
            DEFAULT_CHARGE_CONFIG,
            dt,
            {
              phase: rules.phase,
              server: rules.server,
              aiScore: rules.aiScore,
              shotNumberInRally: rules.shotNumberInRally,
              playerShotSeq: 1,
            },
          );
          updatePlayer(
            ai,
            cmd.stepInput,
            DEFAULT_CAMERA_BASIS,
            ball,
            dt,
            DEFAULT_CHARGE_CONFIG,
            {
              bounds: AI_BOUNDS,
              activeWindowScale: profile.activeWindowScale,
              maxWalkSpeed: profile.aiMaxWalkSpeed,
            },
          );

          const prevPos = { ...ball.pos };
          const stepRes = stepBall(ball, dt * profile.ballTimeScale, DEFAULT_PHYSICS_CONFIG);
          ball = stepRes.next;

          for (const ev of stepRes.events) {
            rules.onPhysicsEvent(ev, ball);
            if (ev.type === 'BallBounce' && aiReturned && aiBouncePos === null) {
              aiBouncePos = { x: ev.pos.x, z: ev.pos.z };
            }
          }

          if (!rules.rallySettled && !aiReturned && ai.phase === 'active' && !ai.hasHitInCurrentSwing) {
            const contact = evaluateSwingContact(ai, ball, prevPos);
            if (contact.hit) {
              ai.hasHitInCurrentSwing = true;
              expect(rules.onShotHit('ai', ai.pos, ai.vel, ball, false)).toBe(true);
              const launch = computeShotLaunch({
                player: ai,
                ball,
                contactPos: contact.contactPos,
                timing: contact.timing,
                isScramble: contact.isScramble,
              });
              aiDebug = `type=${launch.resolvedShotType} chg=${ai.lockedChargeRatio.toFixed(2)} spd=${launch.speed.toFixed(1)} pos=(${contact.contactPos.x.toFixed(2)},${contact.contactPos.y.toFixed(2)},${contact.contactPos.z.toFixed(2)}) vel=(${launch.vel.x.toFixed(1)},${launch.vel.y.toFixed(1)},${launch.vel.z.toFixed(1)}) t=${contact.timing} scr=${contact.isScramble}`;
              ball = {
                pos: contact.contactPos,
                vel: launch.vel,
                spin: launch.spin,
                active: true,
                resting: false,
                lastHitBy: 'ai',
                bounceCountOnSide: 0,
              };
              aiReturned = true;
            }
          }

          rules.tickStep(dt, player, ai, ball);
          if (rules.rallySettled) break;
        }

        expect(aiReturned, `${level} charge=${serveCharge} AI 未击球`).toBe(true);
        expect(aiBouncePos, `${level} charge=${serveCharge} AI 回球未落地`).not.toBeNull();
        expect(
          aiBouncePos!.z,
          `${level} charge=${serveCharge} AI 回球出界/未过网 z=${aiBouncePos?.z.toFixed(2)} [${aiDebug}]`,
        ).toBeGreaterThan(0.2);
        expect(
          aiBouncePos!.z,
          `${level} charge=${serveCharge} AI 回球飞出底线 z=${aiBouncePos?.z.toFixed(2)} [${aiDebug}]`,
        ).toBeLessThanOrEqual(6.72);
        expect(
          rules.lastPointWinner,
          `${level} charge=${serveCharge} 漏接后胜者应为 ai，实际=${rules.lastPointWinner} (${rules.lastPointReason})`,
        ).toBe('ai');
        expect(rules.aiScore).toBe(1);
        expect(rules.playerScore).toBe(0);
      }
    }
  });

  it('普通与困难共享相同正常球速及放大拍面且隐藏三圈，仅以 AI 反应速度与回球质量区分', () => {
    const easy = getDifficultyProfile('easy');
    const normal = getDifficultyProfile('normal');
    const hard = getDifficultyProfile('hard');

    // 普通与困难保持完全一致的正常球速与玩家接触拍面
    expect(normal.ballTimeScale).toBe(hard.ballTimeScale);
    expect(easy.ballTimeScale).toBeLessThan(normal.ballTimeScale);
    expect(normal.standardReachRadius).toBe(hard.standardReachRadius);
    expect(normal.scrambleReachRadius).toBe(hard.scrambleReachRadius);
    expect(normal.redReachRadius).toBe(hard.redReachRadius);
    expect(easy.standardReachRadius).toBeGreaterThan(normal.standardReachRadius);

    // 三色落点范围圈仅在简单模式显示
    expect(easy.showZoneRings).toBe(true);
    expect(normal.showZoneRings).toBe(false);
    expect(hard.showZoneRings).toBe(false);

    // 困难模式比普通模式反应更快、移速更高、回球落点更精准且具备冲刺追球，普通与困难均具备主动扣杀能力
    expect(hard.aiReactionDelaySec).toBeLessThan(normal.aiReactionDelaySec);
    expect(hard.aiMaxWalkSpeed).toBeGreaterThan(normal.aiMaxWalkSpeed);
    expect(hard.aiPredictionNoiseM).toBeLessThan(normal.aiPredictionNoiseM);
    expect(hard.aiCornerAggression).toBeGreaterThan(normal.aiCornerAggression);
    expect(hard.aiNetDinkProb).toBeGreaterThan(normal.aiNetDinkProb);
    expect(hard.aiAllowSprint).toBe(true);
    expect(normal.aiAllowSprint).toBe(false);
    expect(hard.aiAllowSmash).toBe(true);
    expect(normal.aiAllowSmash).toBe(true);
  });

  it('轨迹预测提供建议接球点，挥拍按实际距离区分绿、黄、红与挥空', () => {
    const easy = getDifficultyProfile('easy');
    const easyReach = {
      standardReachRadius: easy.standardReachRadius,
      scrambleReachRadius: easy.scrambleReachRadius,
      redReachRadius: easy.redReachRadius,
      maxContactY: easy.maxContactY,
      activeWindowScale: easy.activeWindowScale,
      playerGreenAssist: easy.playerGreenAssist,
    };

    // 1. 轨迹预测会给出落地后进入合适高度窗口的 idealReturnPos
    const incoming: BallState = {
      ...createIdleBallState(),
      pos: { x: 0.2, y: 1.0, z: -5.0 },
      vel: { x: -0.2, y: 4.4, z: 12.6 },
      spin: { x: 10, y: 0, z: 0 },
      active: true,
      resting: false,
      lastHitBy: 'ai',
    };
    const pred = predictTrajectory(incoming, DEFAULT_PHYSICS_CONFIG, 3.2, 3);
    expect(pred.firstBounce).not.toBeNull();
    expect(pred.idealReturnPos).not.toBeNull();
    expect(pred.idealReturnPos!.z).toBeGreaterThanOrEqual(pred.firstBounce!.pos.z);

    // 2. 四档横向距离分别对应 green / yellow / red / miss
    const player = createInitialPlayerState();
    player.pos = { x: 0, y: 0, z: 5.5 };
    player.phase = 'active';
    player.phaseElapsed = SWING_TIMING.activeDuration * easy.activeWindowScale * 0.45;
    player.lockedAim = { x: 0, y: 0, z: -1 };
    player.lockedShotButton = 'left';
    player.lockedIsServe = false;
    player.lockedChargeRatio = 0.45;
    const strikeX = player.pos.x + 0.28;
    const strikeZ = player.pos.z - 0.16;

    const makeBallAtOffset = (dx: number): BallState => ({
      ...createIdleBallState(),
      pos: { x: strikeX + dx, y: 0.95, z: strikeZ },
      active: true,
      resting: false,
      lastHitBy: 'ai',
      bounceCountOnSide: 1,
    });

    const cGreen = evaluateSwingContact(player, makeBallAtOffset(0.4), makeBallAtOffset(0.4).pos, easyReach);
    const cYellow = evaluateSwingContact(player, makeBallAtOffset(1.75), makeBallAtOffset(1.75).pos, easyReach);
    const cRed = evaluateSwingContact(player, makeBallAtOffset(2.4), makeBallAtOffset(2.4).pos, easyReach);
    const cMiss = evaluateSwingContact(player, makeBallAtOffset(3.0), makeBallAtOffset(3.0).pos, easyReach);

    expect(cGreen.hit).toBe(true);
    expect(cGreen.contactZone).toBe('green');
    expect(cGreen.isScramble).toBe(false);

    expect(cYellow.hit).toBe(true);
    expect(cYellow.contactZone).toBe('yellow');
    expect(cYellow.isScramble).toBe(true);

    expect(cRed.hit).toBe(true);
    expect(cRed.contactZone).toBe('red');

    expect(cMiss.hit).toBe(false);
    expect(cMiss.contactZone).toBe('miss');

    // 3. 绿圈击球可在对方有效区内合法弹跳
    const greenLaunch = computeShotLaunch({
      player,
      ball: makeBallAtOffset(0.4),
      contactPos: cGreen.contactPos,
      timing: cGreen.timing,
      isScramble: cGreen.isScramble,
      reachProfile: easyReach,
    });
    const greenTraj = predictTrajectory(
      {
        pos: cGreen.contactPos,
        vel: greenLaunch.vel,
        spin: greenLaunch.spin,
        active: true,
        resting: false,
        lastHitBy: 'player',
        bounceCountOnSide: 0,
      },
      DEFAULT_PHYSICS_CONFIG,
      3.5,
      3,
    );
    expect(greenTraj.hitNet).toBe(false);
    expect(greenTraj.firstBounce).not.toBeNull();
    expect(greenTraj.firstBounce!.pos.z).toBeLessThan(0);
    expect(greenTraj.firstBounce!.pos.z).toBeGreaterThanOrEqual(-6.705);
  });

  it('脚踩地面红圈原地等球过身也严格判为红圈，且全站位/高度/蓄力红圈穷举均无法有效得分', () => {
    const easy = getDifficultyProfile('easy');
    const easyReach = {
      standardReachRadius: easy.standardReachRadius,
      scrambleReachRadius: easy.scrambleReachRadius,
      redReachRadius: easy.redReachRadius,
      maxContactY: easy.maxContactY,
      activeWindowScale: easy.activeWindowScale,
      playerGreenAssist: easy.playerGreenAssist,
    };

    // 1. 玩家脚踩在地面红圈内（距 zoneAnchor 2.4m），即使球滑行到身边 0.25m 处挥拍，仍严格判红圈
    const waitPlayer = createInitialPlayerState();
    waitPlayer.pos = { x: 0, y: 0, z: 5.5 };
    waitPlayer.phase = 'active';
    waitPlayer.phaseElapsed = SWING_TIMING.activeDuration * easy.activeWindowScale * 0.45;
    waitPlayer.lockedIsServe = false;
    const zoneAnchor = { x: 0, y: 0.78, z: 3.1 }; // anchorFootDist = 2.4m (in Red)
    const ballPassingPlayer: BallState = {
      ...createIdleBallState(),
      pos: { x: 0.2, y: 0.9, z: 5.35 },
      active: true,
      resting: false,
      lastHitBy: 'ai',
      bounceCountOnSide: 1,
    };
    const standingRed = evaluateSwingContact(
      waitPlayer,
      ballPassingPlayer,
      ballPassingPlayer.pos,
      easyReach,
      zoneAnchor,
    );
    expect(standingRed.hit).toBe(true);
    expect(standingRed.contactZone).toBe('red');

    // 2. 穷举各站位、横向边界、触球高度、左右键与轻/中/高蓄力：红圈击球绝不能合法落入对方有效区
    const zList = [0.6, 2.3, 5.5, 6.8];
    const xList = [-2.7, 0, 2.7];
    const yList = [0.2, 0.95, 1.8];
    const buttons: Array<'left' | 'right'> = ['left', 'right'];
    const charges = [0.25, 0.5, 0.85];

    for (const pz of zList) {
      for (const px of xList) {
        for (const py of yList) {
          for (const btn of buttons) {
            for (const ch of charges) {
              const pRed = createInitialPlayerState();
              pRed.pos = { x: px, y: 0, z: pz };
              pRed.phase = 'active';
              pRed.phaseElapsed = SWING_TIMING.activeDuration * 0.45;
              pRed.lockedAim = { x: -px * 0.2, y: 0, z: -1 };
              pRed.lockedShotButton = btn;
              pRed.lockedIsServe = false;
              pRed.lockedChargeRatio = ch;

              const redBall: BallState = {
                ...createIdleBallState(),
                pos: { x: px + 0.28 + 2.4, y: py, z: pz - 0.16 },
                active: true,
                resting: false,
                lastHitBy: 'ai',
                bounceCountOnSide: 1,
              };
              const contact = evaluateSwingContact(pRed, redBall, redBall.pos, easyReach);
              expect(contact.hit).toBe(true);
              expect(contact.contactZone).toBe('red');

              const launch = computeShotLaunch({
                player: pRed,
                ball: redBall,
                contactPos: contact.contactPos,
                timing: contact.timing,
                isScramble: contact.isScramble,
                contactZone: 'red',
                reachProfile: easyReach,
              });
              const traj = predictTrajectory(
                {
                  pos: contact.contactPos,
                  vel: launch.vel,
                  spin: launch.spin,
                  active: true,
                  resting: false,
                  lastHitBy: 'player',
                  bounceCountOnSide: 0,
                },
                DEFAULT_PHYSICS_CONFIG,
                4.5,
                1,
              );

              const landedValidOpponent =
                !traj.hitNet &&
                traj.firstBounce !== null &&
                traj.firstBounce.pos.z < 0 &&
                traj.firstBounce.zone !== 'out';
              expect(
                landedValidOpponent,
                `红圈漏网入界 px=${px} pz=${pz} py=${py} btn=${btn} ch=${ch} hitNet=${traj.hitNet} bounce=${JSON.stringify(traj.firstBounce)}`,
              ).toBe(false);
            }
          }
        }
      }
    }
  });
});
