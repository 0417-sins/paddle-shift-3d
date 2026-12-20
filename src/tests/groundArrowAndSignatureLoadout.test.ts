import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CHARGE_CONFIG, SWING_TIMING } from '../config/shotConfig';
import {
  CHARACTER_IDS,
  CHARACTER_ROSTER,
  CORE_PADDLE_IDS,
  MASTERS_ROBOT_IDS,
  PLAYABLE_CHARACTER_IDS,
  getSignaturePaddleProfile,
} from '../config/rosterConfig';
import {
  GRAND_PRIX_TEMPLATE,
  TRIAL_MISSIONS,
  TournamentManager,
  WORLD_TOUR_TEMPLATE,
  buildWorldTourRounds,
} from '../modes/campaignModes';
import { createIdleBallState } from '../physics/ballPhysics';
import {
  DEFAULT_CAMERA_BASIS,
  createInitialPlayerState,
  updatePlayer,
} from '../player/playerController';
import { BallRenderer } from '../render/ballRenderer';
import { CourtRenderer } from '../render/courtRenderer';
import {
  ArenaExtraPropSlot,
  buildNormalizedBallAsset,
  buildNormalizedPropAsset,
  extractInstancedModelParts,
} from '../render/gltfModelAdapter';
import {
  PlayerRenderer,
  computeGroundArrowMetrics,
} from '../render/playerRenderer';
import { computeShotLaunch, evaluateSwingContact } from '../shot/shotSystem';
import { BallState } from '../types/gameTypes';
import { removeConnectedWhiteBackdrop } from '../ui/cutoutImage';

describe('地面一体式蓄力甜点瞄准箭头、甜点力学闭环、专属球拍绑定与两阶段立绘抠图', () => {
  it('已彻底移除头顶悬浮时机条，地面箭头前移避开躯干遮挡且所有子网格严格贴地', () => {
    const scene = new THREE.Scene();
    const playerRenderer = new PlayerRenderer(scene, 'player');
    const aiRenderer = new PlayerRenderer(scene, 'ai');

    const p = createInitialPlayerState();
    p.phase = 'charging';
    p.chargeButton = 'left';
    p.chargeRatio = 0.62;
    p.footworkStability = 1.0;
    p.pos.y = 0.35; // 即使起跳腾空，也不应出现任何头顶 > 1.0m 的悬浮条

    playerRenderer.sync(p, false, 1 / 60);
    aiRenderer.sync(p, false, 1 / 60);

    const root = playerRenderer.getRootGroup();
    for (const child of root.children) {
      expect(child.position.y).toBeLessThan(1.0);
    }

    const metrics = computeGroundArrowMetrics(p);
    // 轨道起点前移 >= 0.62m，避免高位俯视镜头下被角色头部/肩膀遮挡游标
    expect(metrics.railStartOffset).toBeGreaterThanOrEqual(0.62);

    const arrowGroup = playerRenderer.getAimArrowGroup();
    expect(arrowGroup).toBeDefined();
    expect(arrowGroup.name).toBe('groundAimArrowGroup');
    expect(arrowGroup.visible).toBe(true);
    // 已彻底重构为单 Mesh 一体化流畅光绘能量箭头（彻底告别多块拼接塑料感）
    expect(arrowGroup.children).toHaveLength(1);
    const arrowMesh = playerRenderer.getAimArrowMesh();
    expect(arrowMesh.position.y).toBeGreaterThanOrEqual(0.01);
    expect(arrowMesh.position.y).toBeLessThanOrEqual(0.03);

    const aiArrowGroup = aiRenderer.getAimArrowGroup();
    expect(aiArrowGroup.visible).toBe(false);
  });

  it('地面箭头步法稳态绿区动态伸缩、游标推进、球种变色与超界钳制精准生效', () => {
    const p = createInitialPlayerState();

    // 1. 站稳蓄力（stability = 1.0） vs 急跑失位（stability = 0.4）绿区长度显著不同
    p.phase = 'charging';
    p.chargeButton = 'left';
    p.chargeRatio = 0.62;
    p.footworkStability = 1.0;
    const steady = computeGroundArrowMetrics(p);
    expect(steady.inSweetSpot).toBe(true);
    expect(steady.arrowColor).toBe('#22C55E');

    p.footworkStability = 0.4;
    const rushed = computeGroundArrowMetrics(p);
    expect(steady.sweetLengthM).toBeGreaterThan(rushed.sweetLengthM * 2);

    p.chargeRatio = 0.45;
    p.footworkStability = 1.0;
    expect(computeGroundArrowMetrics(p).inSweetSpot).toBe(true);
    p.footworkStability = 0.4;
    expect(computeGroundArrowMetrics(p).inSweetSpot).toBe(false);

    // 2. 游标随蓄力从起点单调向前推进（-Z 方向），且对越界输入安全钳制
    p.chargeRatio = -0.3;
    const clampedLow = computeGroundArrowMetrics(p);
    expect(clampedLow.progressRatio).toBe(0);
    expect(clampedLow.cursorZ).toBeCloseTo(-clampedLow.railStartOffset, 4);

    p.chargeRatio = 1.4;
    const clampedHigh = computeGroundArrowMetrics(p);
    expect(clampedHigh.progressRatio).toBe(1);
    expect(clampedHigh.cursorZ).toBeCloseTo(
      -(clampedHigh.railStartOffset + clampedHigh.railLength),
      4,
    );
    expect(clampedHigh.arrowColor).toBe('#EF4444'); // >92% 过蓄红色警示

    // 3. 右键蓄力显示 75% 高吊分界线，越过 75% 由放短青色切换为高吊紫色
    p.chargeButton = 'right';
    p.chargeRatio = 0.4;
    const dinkArrow = computeGroundArrowMetrics(p);
    expect(dinkArrow.showLobThreshold).toBe(true);
    expect(dinkArrow.arrowColor).toBe('#14B8A6');

    p.chargeRatio = 0.8;
    const lobArrow = computeGroundArrowMetrics(p);
    expect(lobArrow.showLobThreshold).toBe(true);
    expect(lobArrow.arrowColor).toBe('#A855F7');

    // 4. 香蕉侧旋与超频绝技颜色优先级及 windup 锁定游标位置
    p.chargeButton = 'curve';
    expect(computeGroundArrowMetrics(p).arrowColor).toBe('#06B6D4');

    p.overdriveArmed = true;
    expect(computeGroundArrowMetrics(p).arrowColor).toBe('#EC4899');

    p.overdriveArmed = false;
    p.phase = 'windup';
    p.chargeRatio = 0;
    p.lockedChargeRatio = 0.64;
    const windupMetrics = computeGroundArrowMetrics(p);
    expect(windupMetrics.progressRatio).toBeCloseTo(0.64, 4);
  });

  it('地面箭头甜点绿区与红色过蓄区真实耦合至挥拍时机窗口与出球精准度', () => {
    const idleBall = createIdleBallState();
    const pSweet = createInitialPlayerState();
    const dt = 1 / 120;

    // 模拟玩家站稳按住左键蓄力至约 0.62（甜点绿区中心）后松手
    const holdSteps = Math.round(0.62 * DEFAULT_CHARGE_CONFIG.maxChargeTime * 120);
    for (let i = 0; i < holdSteps; i++) {
      updatePlayer(
        pSweet,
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
    // 松手触发锁定
    updatePlayer(
      pSweet,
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
    expect(pSweet.phase).toBe('windup');
    expect(pSweet.lockedInSweetSpot).toBe(true);

    // 在临界接触时刻（activeProgress = 0.745，delta = 0.295）检验 PERFECT 窗口拓宽效应
    pSweet.phase = 'active';
    pSweet.phaseElapsed = SWING_TIMING.activeDuration * 0.745;

    const pEarlyRelease = createInitialPlayerState();
    pEarlyRelease.phase = 'active';
    pEarlyRelease.phaseElapsed = SWING_TIMING.activeDuration * 0.745;
    pEarlyRelease.lockedChargeRatio = 0.25;
    pEarlyRelease.lockedInSweetSpot = false;

    const pOvercharged = createInitialPlayerState();
    pOvercharged.phase = 'active';
    pOvercharged.phaseElapsed = SWING_TIMING.activeDuration * 0.745;
    pOvercharged.lockedChargeRatio = 0.98;
    pOvercharged.lockedInSweetSpot = false;

    const incomingBall: BallState = {
      ...createIdleBallState(),
      pos: { x: pSweet.pos.x + 0.24, y: 0.95, z: pSweet.pos.z - 0.16 },
      active: true,
      resting: false,
    };

    const sweetContact = evaluateSwingContact(pSweet, incomingBall, incomingBall.pos);
    const nonSweetContact = evaluateSwingContact(
      pEarlyRelease,
      incomingBall,
      incomingBall.pos,
    );
    const overContact = evaluateSwingContact(
      pOvercharged,
      incomingBall,
      incomingBall.pos,
    );

    expect(sweetContact.timing).toBe('PERFECT');
    expect(nonSweetContact.timing).toBe('GOOD');
    expect(overContact.timing).toBe('GOOD');

    // 在相同随机扰动因子 (randomJitter = 1) 下，绿区甜点横向偏差 < 常规蓄力 < 红色过蓄区
    const sweetLaunch = computeShotLaunch({
      player: pSweet,
      ball: incomingBall,
      contactPos: incomingBall.pos,
      timing: 'GOOD',
      isScramble: false,
      randomJitter: 1,
    });
    const normalLaunch = computeShotLaunch({
      player: pEarlyRelease,
      ball: incomingBall,
      contactPos: incomingBall.pos,
      timing: 'GOOD',
      isScramble: false,
      randomJitter: 1,
    });
    const overLaunch = computeShotLaunch({
      player: pOvercharged,
      ball: incomingBall,
      contactPos: incomingBall.pos,
      timing: 'GOOD',
      isScramble: false,
      randomJitter: 1,
    });

    const sweetAngleErr = Math.abs(Math.atan2(sweetLaunch.vel.x, -sweetLaunch.vel.z));
    const normalAngleErr = Math.abs(Math.atan2(normalLaunch.vel.x, -normalLaunch.vel.z));
    const overAngleErr = Math.abs(Math.atan2(overLaunch.vel.x, -overLaunch.vel.z));

    expect(sweetAngleErr).toBeLessThan(normalAngleErr * 0.7);
    expect(overAngleErr).toBeGreaterThan(normalAngleErr * 1.3);
  });

  it('10 位角色与各自专属本命球拍严格一一双向绑定，大师杯/世界巡回赛/试炼塔配置与 3D 造型/观众欢呼一致', () => {
    const mappedPaddles = new Set<string>();
    const scene = new THREE.Scene();
    const renderer = new PlayerRenderer(scene, 'player');
    const seenVisors = new Set<string>();

    for (const cid of CHARACTER_IDS) {
      const charProf = CHARACTER_ROSTER[cid];
      const sigPad = getSignaturePaddleProfile(cid);
      expect(sigPad.id).toBe(charProf.signaturePaddleId);
      expect(sigPad.ownerId).toBe(cid);
      mappedPaddles.add(sigPad.id);

      renderer.applyCharacterVisuals(charProf, sigPad);
      expect(renderer.getActiveVisorStyle()).toBe(charProf.palette.visorStyle);
      seenVisors.add(renderer.getActiveVisorStyle());
    }
    expect(mappedPaddles.size).toBe(CORE_PADDLE_IDS.length);
    expect(seenVisors.size).toBe(10);

    // 验证 3D 角色材质严格保持高级顺滑丝缎盲盒质感（无油腻低质塑料反光）
    renderer.getRootGroup().traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
        expect(obj.material.roughness).toBeGreaterThanOrEqual(0.42);
        expect(obj.material.metalness).toBeLessThanOrEqual(0.25);
      }
    });

    for (const gp of GRAND_PRIX_TEMPLATE) {
      expect(gp.opponentPaddleId).toBe(
        CHARACTER_ROSTER[gp.opponentCharId].signaturePaddleId,
      );
      expect(MASTERS_ROBOT_IDS).toContain(gp.opponentCharId);
    }
    for (const wt of WORLD_TOUR_TEMPLATE) {
      expect(wt.opponentPaddleId).toBe(
        CHARACTER_ROSTER[wt.opponentCharId].signaturePaddleId,
      );
      expect(PLAYABLE_CHARACTER_IDS).toContain(wt.opponentCharId);
    }

    const tour = new TournamentManager();
    tour.startTournament('masters', 'momo');
    for (const r of tour.getSnapshot().rounds) {
      expect(r.opponentPaddleId).toBe(
        CHARACTER_ROSTER[r.opponentCharId].signaturePaddleId,
      );
    }
    for (const r of buildWorldTourRounds('baobao')) {
      expect(r.opponentCharId).not.toBe('baobao');
      expect(r.opponentPaddleId).toBe(
        CHARACTER_ROSTER[r.opponentCharId].signaturePaddleId,
      );
    }
    for (const tm of TRIAL_MISSIONS) {
      expect(tm.opponentPaddleId).toBe(
        CHARACTER_ROSTER[tm.opponentCharId].signaturePaddleId,
      );
      expect(PLAYABLE_CHARACTER_IDS).toContain(tm.opponentCharId);
    }
  });

  it('CourtRenderer 360° 围合体育馆与 140+ 名呆萌观众席支持获胜起立欢呼抬升与庆典礼花', () => {
    const scene = new THREE.Scene();
    const court = new CourtRenderer(scene);
    const spectatorCount = court.getSpectatorCount();
    expect(spectatorCount).toBeGreaterThanOrEqual(140);
    expect(court.getCrowdState()).toBe('idle');

    // 找到观众头/身 InstancedMesh（count === spectatorCount）与礼花 InstancedMesh（count === 120）
    const instancedMeshes: THREE.InstancedMesh[] = [];
    scene.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        instancedMeshes.push(obj);
      }
    });
    const crowdMesh = instancedMeshes.find((m) => m.count === spectatorCount);
    const confettiMesh = instancedMeshes.find((m) => m.count === 120);
    expect(crowdMesh).toBeDefined();
    expect(confettiMesh).toBeDefined();

    const avgInstanceY = (mesh: THREE.InstancedMesh): number => {
      const mat = new THREE.Matrix4();
      const pos = new THREE.Vector3();
      let sumY = 0;
      for (let i = 0; i < mesh.count; i += 1) {
        mesh.getMatrixAt(i, mat);
        pos.setFromMatrixPosition(mat);
        sumY += pos.y;
      }
      return sumY / mesh.count;
    };

    // 1. 常规落座态：礼花关闭，记录观众基准高度
    court.update(0.05, 0, { x: 0, y: 1, z: 0 });
    expect(confettiMesh!.visible).toBe(false);
    const idleAvgY = avgInstanceY(crowdMesh!);

    // 2. 单球得分欢呼态切换正常
    court.setCrowdState('point_cheer');
    expect(court.getCrowdState()).toBe('point_cheer');
    court.update(0.1, 0, { x: 0.5, y: 0.8, z: -2 });
    expect(confettiMesh!.visible).toBe(false);

    // 3. 整局获胜态：观众集体起立抬升（> +0.25m）并激活 120 片马卡龙庆典礼花！
    court.setCrowdState('victory_cheer');
    expect(court.getCrowdState()).toBe('victory_cheer');
    for (let i = 0; i < 16; i += 1) {
      court.update(0.08, 0, { x: 0, y: 1.2, z: 0 });
    }
    expect(confettiMesh!.visible).toBe(true);
    const victoryAvgY = avgInstanceY(crowdMesh!);
    expect(victoryAvgY - idleAvgY).toBeGreaterThan(0.25);

    // 4. 四大主题体育馆（含新增炽阳红土大满贯馆 crimson_arena）无异常平滑换肤
    court.setArenaTheme('bamboo_courtyard');
    expect(court.getArenaTheme()).toBe('bamboo_courtyard');
    court.setArenaTheme('crimson_arena');
    expect(court.getArenaTheme()).toBe('crimson_arena');
    court.setArenaTheme('cyber_rooftop');
    expect(court.getArenaTheme()).toBe('cyber_rooftop');
    court.setArenaTheme('sunshine_coast');
    expect(court.getArenaTheme()).toBe('sunshine_coast');
  });

  it('两阶段影棚去白底抠图：既能打通高分辨率闭合拍喉白孔，又完整保留 3D 白色服饰高光并具备异常熔断', () => {
    // 1. 小尺寸合成图：外部白底剥离，轮廓内白色服装完整保留
    const w = 12;
    const h = 12;
    const buf = new Uint8ClampedArray(w * h * 4).fill(255);
    for (let y = 3; y <= 8; y++) {
      for (let x = 3; x <= 8; x++) {
        if (x === 3 || x === 8 || y === 3 || y === 8) {
          const idx = (y * w + x) * 4;
          buf[idx] = 30;
          buf[idx + 1] = 64;
          buf[idx + 2] = 175;
          buf[idx + 3] = 255;
        }
      }
    }
    const res = removeConnectedWhiteBackdrop(buf, w, h);
    expect(res.applied).toBe(true);
    expect(buf[3]).toBe(0);
    expect(buf[(5 * w + 5) * 4 + 3]).toBe(255);

    // 2. 高分辨率图像（80x80 >= 4096px）：同时包含一个“闭合拍喉纯白背景孔”与一块“带柔和灰白漫反射阴影的 3D 白衣”
    const hw = 80;
    const hh = 80;
    const hBuf = new Uint8ClampedArray(hw * hh * 4);
    for (let i = 0; i < hw * hh; i++) {
      hBuf[i * 4] = 254;
      hBuf[i * 4 + 1] = 254;
      hBuf[i * 4 + 2] = 254;
      hBuf[i * 4 + 3] = 255;
    }

    // 填充主体深蓝前景区域 [16..64, 16..64]
    for (let y = 16; y <= 64; y++) {
      for (let x = 16; x <= 64; x++) {
        const o = (y * hw + x) * 4;
        hBuf[o] = 28;
        hBuf[o + 1] = 72;
        hBuf[o + 2] = 190;
        hBuf[o + 3] = 255;
      }
    }

    // A. 在下半部 [46..56, 35..45] 挖出闭合拍喉影棚纯白孔 (11x11 = 121px, RGB=254, 被深蓝拍框直接包围)
    for (let y = 46; y <= 56; y++) {
      for (let x = 35; x <= 45; x++) {
        const o = (y * hw + x) * 4;
        hBuf[o] = 254;
        hBuf[o + 1] = 254;
        hBuf[o + 2] = 254;
      }
    }

    // B. 在上半部 [22..36, 28..52] 绘制带立体灰白漫反射过渡（外圈 216 -> 中心高光 238）的 3D 白色球衣
    for (let y = 22; y <= 36; y++) {
      for (let x = 28; x <= 52; x++) {
        const isCoreHighlight = y >= 25 && y <= 33 && x >= 32 && x <= 48;
        const val = isCoreHighlight ? 238 : 216;
        const o = (y * hw + x) * 4;
        hBuf[o] = val;
        hBuf[o + 1] = val;
        hBuf[o + 2] = val + 1;
      }
    }

    const hRes = removeConnectedWhiteBackdrop(hBuf, hw, hh);
    expect(hRes.applied).toBe(true);
    // 外部影棚白底 -> 透明
    expect(hBuf[(2 * hw + 2) * 4 + 3]).toBe(0);
    // 闭合拍喉纯白背景孔中心 (51, 40) -> 被精准穿透镂空为透明！
    expect(hBuf[(51 * hw + 40) * 4 + 3]).toBe(0);
    // 3D 白色球衣高光中心 (29, 40) -> 100% 保留不透明！
    expect(hBuf[(29 * hw + 40) * 4 + 3]).toBe(255);

    // 3. 边界安全熔断：空数据与全暗色非白底图
    expect(
      removeConnectedWhiteBackdrop(new Uint8ClampedArray(0), 0, 0).applied,
    ).toBe(false);
    const darkBuf = new Uint8ClampedArray(w * h * 4).fill(40);
    expect(removeConnectedWhiteBackdrop(darkBuf, w, h).applied).toBe(false);

    // 4. 上半身紧邻影棚白底的冰银浅色发丝高光（RGB 228/233/238）不被误蚀
    const sw = 40;
    const sh = 40;
    const sBuf = new Uint8ClampedArray(sw * sh * 4);
    for (let i = 0; i < sw * sh; i++) {
      sBuf[i * 4] = 254;
      sBuf[i * 4 + 1] = 254;
      sBuf[i * 4 + 2] = 254;
      sBuf[i * 4 + 3] = 255;
    }
    for (let y = 8; y <= 24; y++) {
      for (let x = 10; x <= 28; x++) {
        const o = (y * sw + x) * 4;
        sBuf[o] = 228;
        sBuf[o + 1] = 233;
        sBuf[o + 2] = 238;
        sBuf[o + 3] = 255;
      }
    }
    const sRes = removeConnectedWhiteBackdrop(sBuf, sw, sh);
    expect(sRes.applied).toBe(true);
    expect(sBuf[3]).toBe(0);
    expect(sBuf[(14 * sw + 18) * 4 + 3]).toBe(255);

    // 5. 兼容 Q 版暖米白绘本背景（#FFFBF3 = RGB 255/251/243, chroma = 12）泛洪抠图
    const cw = 20;
    const ch = 20;
    const creamBuf = new Uint8ClampedArray(cw * ch * 4);
    for (let i = 0; i < cw * ch; i += 1) {
      creamBuf[i * 4] = 255;
      creamBuf[i * 4 + 1] = 251;
      creamBuf[i * 4 + 2] = 243;
      creamBuf[i * 4 + 3] = 255;
    }
    for (let y = 5; y <= 14; y += 1) {
      for (let x = 5; x <= 14; x += 1) {
        const o = (y * cw + x) * 4;
        creamBuf[o] = 232;
        creamBuf[o + 1] = 116;
        creamBuf[o + 2] = 91;
        creamBuf[o + 3] = 255;
      }
    }
    const creamRes = removeConnectedWhiteBackdrop(creamBuf, cw, ch);
    expect(creamRes.applied).toBe(true);
    expect(creamBuf[3]).toBe(0);
    expect(creamBuf[(10 * cw + 10) * 4 + 3]).toBe(255);

    // 6. 已带真透明通道的 32-bit RGBA PNG（四角 alpha = 0）零损耗直通透传，绝不误蚀内部奶白身体
    const rgbaBuf = new Uint8ClampedArray(cw * ch * 4);
    for (let y = 5; y <= 14; y += 1) {
      for (let x = 5; x <= 14; x += 1) {
        const o = (y * cw + x) * 4;
        rgbaBuf[o] = 255;
        rgbaBuf[o + 1] = 251;
        rgbaBuf[o + 2] = 243;
        rgbaBuf[o + 3] = 255;
      }
    }
    const rgbaRes = removeConnectedWhiteBackdrop(rgbaBuf, cw, ch);
    expect(rgbaRes.applied).toBe(false);
    expect(rgbaBuf[(10 * cw + 10) * 4 + 3]).toBe(255);
  });

  it('新增 12 个 Tripo 3D 高级模型槽位（3 变体实例化观众 + 8 场馆地标道具 + 专属匹克球）挂载、起立欢呼与回退全通过', () => {
    const makeFakeGltf = (w: number, h: number, d: number, colorHex: string): GLTF => {
      const root = new THREE.Group();
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color: colorHex }),
      );
      mesh.position.set(0.3, h * 0.5 + 0.2, -0.15);
      root.add(mesh);
      return { scene: root } as unknown as GLTF;
    };

    // 1. 验证 buildNormalizedBallAsset 中心归零 + 直径缩放，以及 extractInstancedModelParts 脚底对齐 y=0
    const normBall = buildNormalizedBallAsset(makeFakeGltf(2, 2, 2, '#C4FF0E'), 0.099);
    const ballBox = new THREE.Box3().setFromObject(normBall);
    const ballSize = new THREE.Vector3();
    const ballCenter = new THREE.Vector3();
    ballBox.getSize(ballSize);
    ballBox.getCenter(ballCenter);
    expect(Math.max(ballSize.x, ballSize.y, ballSize.z)).toBeCloseTo(0.099, 3);
    expect(ballCenter.length()).toBeLessThan(0.005);

    const specParts = extractInstancedModelParts(makeFakeGltf(0.8, 2.0, 0.8, '#0066FF'), 0.95);
    expect(specParts.length).toBeGreaterThanOrEqual(1);
    specParts[0].geometry.computeBoundingBox();
    const partBox = specParts[0].geometry.boundingBox!;
    expect(partBox.min.y).toBeCloseTo(0, 2);
    expect(partBox.max.y - partBox.min.y).toBeCloseTo(0.95, 2);

    // 2. 验证 CourtRenderer.setCustomSpectatorVariant (0/1/2) 均匀覆盖 168 席位 + victory_cheer 站立欢呼抬升 + 置空回退
    const scene = new THREE.Scene();
    const court = new CourtRenderer(scene);
    const totalSeats = court.getSpectatorCount();
    expect(totalSeats).toBeGreaterThanOrEqual(140);
    expect(court.hasCustomSpectators()).toBe(false);

    court.setCustomSpectatorVariant(0, makeFakeGltf(0.5, 1.2, 0.5, '#0066FF'));
    court.setCustomSpectatorVariant(1, makeFakeGltf(0.5, 1.2, 0.5, '#FF2E54'));
    court.setCustomSpectatorVariant(2, makeFakeGltf(0.5, 1.2, 0.5, '#FFBE00'));
    expect(court.hasCustomSpectators()).toBe(true);

    const collectVisibleCustomSpectatorMeshes = (): THREE.InstancedMesh[] => {
      const list: THREE.InstancedMesh[] = [];
      scene.traverse((obj) => {
        if (
          obj instanceof THREE.InstancedMesh &&
          obj.visible &&
          obj.count > 0 &&
          obj.count < totalSeats &&
          obj.count !== 120
        ) {
          list.push(obj);
        }
      });
      return list;
    };

    court.setCrowdState('idle');
    court.update(0.05, 0, { x: 0, y: 1, z: 0 });
    const customMeshes = collectVisibleCustomSpectatorMeshes();
    expect(customMeshes.length).toBe(3);
    expect(customMeshes.reduce((sum, m) => sum + m.count, 0)).toBe(totalSeats);

    const avgCustomY = (meshes: THREE.InstancedMesh[]): number => {
      const mat = new THREE.Matrix4();
      const pos = new THREE.Vector3();
      let sum = 0;
      let n = 0;
      for (const m of meshes) {
        for (let i = 0; i < m.count; i += 1) {
          m.getMatrixAt(i, mat);
          pos.setFromMatrixPosition(mat);
          sum += pos.y;
          n += 1;
        }
      }
      return sum / Math.max(1, n);
    };

    const idleCustomY = avgCustomY(customMeshes);
    court.setCrowdState('victory_cheer');
    for (let i = 0; i < 16; i += 1) {
      court.update(0.08, 0, { x: 0, y: 1.2, z: 0 });
    }
    const victoryCustomY = avgCustomY(customMeshes);
    expect(victoryCustomY - idleCustomY).toBeGreaterThan(0.25);

    // 置空全部 3 变体后恢复内置程序化观众
    court.setCustomSpectatorVariant(0, null);
    court.setCustomSpectatorVariant(1, null);
    court.setCustomSpectatorVariant(2, null);
    expect(court.hasCustomSpectators()).toBe(false);

    // 3. 验证 CourtRenderer.setCustomArenaExtraProp 全部 8 个地标道具槽位挂载、四场馆驱动与完整回退
    const extraSlots: Array<{ slot: ArenaExtraPropSlot; height: number }> = [
      { slot: 'billboard', height: 0.85 },
      { slot: 'trophy', height: 0.95 },
      { slot: 'podium', height: 0.92 },
      { slot: 'scoreboard', height: 3.6 },
      { slot: 'lantern', height: 2.4 },
      { slot: 'palm', height: 3.4 },
      { slot: 'torch', height: 2.8 },
      { slot: 'neonRing', height: 1.9 },
    ];
    for (const { slot, height } of extraSlots) {
      expect(court.hasCustomArenaExtraProp(slot)).toBe(false);
      const proto = buildNormalizedPropAsset(makeFakeGltf(1, 2, 1, '#00D1FF'), height);
      court.setCustomArenaExtraProp(slot, proto);
      expect(court.hasCustomArenaExtraProp(slot), `slot ${slot} mounted`).toBe(true);
    }

    for (const theme of [
      'sunshine_coast',
      'bamboo_courtyard',
      'crimson_arena',
      'cyber_rooftop',
    ] as const) {
      court.setArenaTheme(theme);
      expect(() => court.update(0.05, 1.5, { x: 0, y: 1.5, z: 0 })).not.toThrow();
    }

    // 单槽置空与 resetCustomSceneProps 一键清理回退
    court.setCustomArenaExtraProp('billboard', null);
    expect(court.hasCustomArenaExtraProp('billboard')).toBe(false);
    court.resetCustomSceneProps();
    for (const { slot } of extraSlots) {
      expect(court.hasCustomArenaExtraProp(slot), `slot ${slot} reset`).toBe(false);
    }

    // 4. 验证 BallRenderer.setCustomBallGroup 挂载同步位姿旋转与置空回退
    const ballRenderer = new BallRenderer(scene);
    expect(ballRenderer.hasCustomBallAsset()).toBe(false);
    ballRenderer.setCustomBallGroup(normBall);
    expect(ballRenderer.hasCustomBallAsset()).toBe(true);

    const activeBall: BallState = {
      ...createIdleBallState(),
      active: true,
      resting: false,
      pos: { x: 0.8, y: 1.35, z: -2.2 },
      vel: { x: 1.2, y: 2.0, z: -12.5 },
      spin: { x: 45, y: 20, z: 10 },
    };
    const slotObj = ballRenderer.getCustomBallSlot();
    const rotBefore = slotObj.rotation.x + slotObj.rotation.y + slotObj.rotation.z;
    ballRenderer.sync(
      activeBall,
      activeBall.pos,
      null,
      [],
      { showTrajectories: false, showLandingGuide: false, showReachRing: false },
      1 / 60,
    );
    expect(slotObj.visible).toBe(true);
    expect(slotObj.position.x).toBeCloseTo(0.8, 3);
    expect(slotObj.position.y).toBeCloseTo(1.35, 3);
    expect(slotObj.position.z).toBeCloseTo(-2.2, 3);
    const rotAfter = slotObj.rotation.x + slotObj.rotation.y + slotObj.rotation.z;
    expect(Math.abs(rotAfter - rotBefore)).toBeGreaterThan(0.01);

    ballRenderer.setCustomBallGroup(null);
    expect(ballRenderer.hasCustomBallAsset()).toBe(false);
    ballRenderer.sync(
      activeBall,
      activeBall.pos,
      null,
      [],
      { showTrajectories: false, showLandingGuide: false, showReachRing: false },
      1 / 60,
    );
    expect(slotObj.visible).toBe(false);
  });
});
