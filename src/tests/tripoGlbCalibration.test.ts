import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  applySafePaddleVisualScale,
  buildNormalizedBallAsset,
  buildNormalizedCharacterAsset,
  buildNormalizedPaddleAsset,
  buildNormalizedPropAsset,
  extractInstancedModelParts,
  parseGlbBuffer,
} from '../render/gltfModelAdapter';
import { CourtRenderer } from '../render/courtRenderer';
import { PlayerRenderer } from '../render/playerRenderer';
import { BallRenderer } from '../render/ballRenderer';
import { CHARACTER_ROSTER, CORE_PADDLES } from '../config/rosterConfig';
import { resolveHandSideForBall } from '../player/playerController';
import {
  applyTennisPoseToAsset,
  buildMatchTennisPoseTarget,
  buildShowcaseTennisPoseTarget,
  createTennisRigSolverState,
} from '../render/tennisPoseSolver';
import { PlayerState } from '../types/gameTypes';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

interface NodeFsLike {
  existsSync(p: string): boolean;
  readFileSync(p: string): Uint8Array;
  readFileSync(p: string, enc: 'utf-8'): string;
}

interface NodePathLike {
  resolve(...segs: string[]): string;
  join(...segs: string[]): string;
}

if (typeof globalThis.self === 'undefined') {
  (globalThis as unknown as Record<string, unknown>).self = globalThis;
}
if (typeof globalThis.createImageBitmap === 'undefined') {
  (globalThis as unknown as Record<string, unknown>).createImageBitmap = async () => ({
    width: 1,
    height: 1,
    close() {},
  });
}

async function getNodeTools(): Promise<{
  fs: NodeFsLike;
  path: NodePathLike;
  modelsDir: string;
}> {
  const fsModName = 'node:fs';
  const pathModName = 'node:path';
  const fs = (await import(/* @vite-ignore */ fsModName)) as NodeFsLike;
  const path = (await import(/* @vite-ignore */ pathModName)) as NodePathLike;
  const proc = (globalThis as unknown as { process: { cwd: () => string } }).process;
  return {
    fs,
    path,
    modelsDir: path.resolve(proc.cwd(), 'public/models'),
  };
}

async function loadLocalGlb(fileName: string) {
  await MeshoptDecoder.ready;
  const { fs, path, modelsDir } = await getNodeTools();
  const fullPath = path.join(modelsDir, fileName);
  expect(fs.existsSync(fullPath), `${fileName} 应存在于 public/models`).toBe(true);
  const bytes = fs.readFileSync(fullPath);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(dv.getUint32(0, true), `${fileName} 应具备合法 glTF 魔数`).toBe(0x46546c67);
  const copied = new Uint8Array(bytes.byteLength);
  copied.set(bytes);
  return parseGlbBuffer(copied.buffer);
}

function makePlayerState(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    pos: { x: 0, y: 0, z: 5.2 },
    vel: { x: 0, y: 0, z: 0 },
    facingDir: { x: 0, y: 0, z: -1 },
    aimDir: { x: 0, y: 0, z: -1 },
    stamina: 100,
    isSprinting: false,
    phase: 'idle',
    phaseElapsed: 0,
    chargeButton: null,
    chargeTime: 0,
    chargeRatio: 0,
    lockedAim: { x: 0, y: 0, z: -1 },
    lockedChargeRatio: 0,
    lockedShotButton: 'left',
    lockedIsServe: false,
    hasHitInCurrentSwing: false,
    isScrambleSwing: false,
    handSide: 'forehand',
    activeShotType: 'drive',
    overdriveArmed: false,
    flowActive: false,
    stabilityGuard: 3,
    footworkStability: 1,
    lockedFootworkStability: 1,
    lockedInSweetSpot: false,
    emoteKind: null,
    ...overrides,
  };
}

describe('Tripo Studio 38 枚全量真实 GLB 资产解析、三维校准与骨骼跑跳持拍校验', () => {
  it('全部 10 位角色（6 位主角 + 4 位悬浮机甲 BOSS）均具备骨骼驱动、真实掌心持拍与动态跑跳/浮空挥拍', async () => {
    for (const ch of Object.values(CHARACTER_ROSTER)) {
      const gltf = await loadLocalGlb(ch.glbFileName);
      const targetH = ch.isHover ? 1.06 : 1.28;
      const asset = buildNormalizedCharacterAsset(
        gltf,
        targetH,
        ch.isHover ? 'hover_mecha' : 'humanoid',
      );
      asset.wrapper.updateMatrixWorld(true);
      const box = new THREE.Box3().expandByObject(asset.wrapper, true);
      const size = new THREE.Vector3();
      box.getSize(size);
      expect(size.y, `${ch.glbFileName} 身高`).toBeCloseTo(targetH, 2);
      expect(box.min.y, `${ch.glbFileName} 脚底贴地`).toBeCloseTo(0, 2);
      expect(
        size.x,
        `${ch.glbFileName} 校准后肩宽应 ≥ 前后厚度*0.92`,
      ).toBeGreaterThanOrEqual(size.z * 0.92);

      // 全部 10 位角色（含 4 台大师杯机器 BOSS）均具备头、胸、双臂与掌心握拍节点
      expect(asset.bones.spine, `${ch.glbFileName} spine`).toBeTruthy();
      expect(asset.bones.head, `${ch.glbFileName} head`).toBeTruthy();
      expect(asset.bones.rightArm, `${ch.glbFileName} rightArm`).toBeTruthy();
      expect(asset.bones.rightForearm, `${ch.glbFileName} rightForearm`).toBeTruthy();
      expect(asset.bones.rightHand, `${ch.glbFileName} rightHand`).toBeTruthy();
      expect(asset.bones.leftArm, `${ch.glbFileName} leftArm`).toBeTruthy();
      expect(asset.rightHandSocket, `${ch.glbFileName} rightHandSocket`).toBeTruthy();

      const bindHandPos = asset.rightHandSocket!.getWorldPosition(new THREE.Vector3());

      const scene = new THREE.Scene();
      const pr = new PlayerRenderer(scene, ch.isHover ? 'ai' : 'player');
      pr.setCustomCharacterAsset(asset);
      pr.setHoverMode(ch.isHover);

      // 1) 待机举拍：右手持拍挂点相对静态下垂显著前伸(-Z)并抬升(+Y)
      for (let i = 0; i < 12; i += 1) {
        pr.sync(makePlayerState({ phase: 'idle' }), false, 0.05);
      }
      pr.getRootGroup().updateMatrixWorld(true);
      const readyHandPos = asset.rightHandSocket!.getWorldPosition(new THREE.Vector3());
      const readyLocalZ = readyHandPos.z - 5.2;
      expect(
        readyLocalZ,
        `${ch.glbFileName} 持拍待机右手应前伸至身前(-Z)`,
      ).toBeLessThan(bindHandPos.z - 0.05);
      expect(
        readyHandPos.y,
        `${ch.glbFileName} 持拍待机右手应明显抬高`,
      ).toBeGreaterThan(bindHandPos.y + 0.04);

      // 2) 正手蓄力 → 爆发挥拍 & 反手蓄力 → 爆发挥拍：正反手引拍落点清晰分列身体左右两侧，挥拍产生流畅网球级大幅扫击
      for (let i = 0; i < 10; i += 1) {
        pr.sync(
          makePlayerState({
            phase: 'charging',
            chargeRatio: 0.9,
            handSide: 'forehand',
          }),
          false,
          0.04,
        );
      }
      pr.getRootGroup().updateMatrixWorld(true);
      const fhChargeHandPos = asset.rightHandSocket!.getWorldPosition(new THREE.Vector3());

      for (let i = 0; i < 10; i += 1) {
        pr.sync(
          makePlayerState({
            phase: 'active',
            phaseElapsed: 0.14,
            activeShotType: 'drive',
            handSide: 'forehand',
          }),
          false,
          0.03,
        );
      }
      pr.getRootGroup().updateMatrixWorld(true);
      const fhSwingHandPos = asset.rightHandSocket!.getWorldPosition(new THREE.Vector3());
      expect(
        fhChargeHandPos.distanceTo(fhSwingHandPos),
        `${ch.glbFileName} 正手蓄力到挥拍右手应产生明显扫击幅度`,
      ).toBeGreaterThan(0.18);

      for (let i = 0; i < 10; i += 1) {
        pr.sync(
          makePlayerState({
            phase: 'charging',
            chargeRatio: 0.9,
            handSide: 'backhand',
          }),
          false,
          0.04,
        );
      }
      pr.getRootGroup().updateMatrixWorld(true);
      const bhChargeHandPos = asset.rightHandSocket!.getWorldPosition(new THREE.Vector3());
      expect(
        fhChargeHandPos.x - bhChargeHandPos.x,
        `${ch.glbFileName} 正手引拍应在右侧(+X)、反手引拍应在左侧(-X)`,
      ).toBeGreaterThan(0.16);

      for (let i = 0; i < 10; i += 1) {
        pr.sync(
          makePlayerState({
            phase: 'active',
            phaseElapsed: 0.14,
            activeShotType: 'drive',
            handSide: 'backhand',
          }),
          false,
          0.03,
        );
      }
      pr.getRootGroup().updateMatrixWorld(true);
      const bhSwingHandPos = asset.rightHandSocket!.getWorldPosition(new THREE.Vector3());
      expect(
        bhChargeHandPos.distanceTo(bhSwingHandPos),
        `${ch.glbFileName} 反手蓄力到挥拍右手应产生明显向外展臂扫击`,
      ).toBeGreaterThan(0.18);

      if (!ch.isHover) {
        // 6 位主角：冲刺奔跑时双腿交替大幅摆动
        expect(asset.bones.leftLeg, `${ch.glbFileName} leftLeg`).toBeTruthy();
        expect(asset.bones.rightLeg, `${ch.glbFileName} rightLeg`).toBeTruthy();
        let maxLegStrideDiff = 0;
        for (let i = 0; i < 20; i += 1) {
          pr.sync(
            makePlayerState({
              vel: { x: 0, y: 0, z: -4.6 },
              isSprinting: true,
            }),
            false,
            0.03,
          );
          pr.getRootGroup().updateMatrixWorld(true);
          const lp = asset.bones.leftLowerLeg!.getWorldPosition(new THREE.Vector3());
          const rp = asset.bones.rightLowerLeg!.getWorldPosition(new THREE.Vector3());
          maxLegStrideDiff = Math.max(maxLegStrideDiff, Math.abs(lp.z - rp.z));
        }
        expect(
          maxLegStrideDiff,
          `${ch.glbFileName} 奔跑时左右小腿应产生明显前后摆幅`,
        ).toBeGreaterThan(0.06);
      } else {
        // 4 台悬浮机甲：标记为悬浮机甲骨架，高速横移时整机具备浮空高度与动态侧倾
        expect(asset.isHoverMechaRig, `${ch.glbFileName} isHoverMechaRig`).toBe(true);
        for (let i = 0; i < 10; i += 1) {
          pr.sync(
            makePlayerState({
              vel: { x: 4.2, y: 0, z: -1.5 },
              isSprinting: true,
            }),
            false,
            0.04,
          );
        }
        pr.getRootGroup().updateMatrixWorld(true);
        const hoverY = asset.wrapper.getWorldPosition(new THREE.Vector3()).y;
        expect(hoverY, `${ch.glbFileName} 应保持稳定悬浮高度`).toBeGreaterThan(0.14);
      }

      // 3) 腾空跳跃：全员支持离地跃起
      pr.sync(
        makePlayerState({
          pos: { x: 0, y: 0.78, z: 5.2 },
          vel: { x: 0, y: 1.8, z: -2.0 },
        }),
        false,
        0.04,
      );
      pr.getRootGroup().updateMatrixWorld(true);
      const jumpHandPos = asset.rightHandSocket!.getWorldPosition(new THREE.Vector3());
      expect(
        jumpHandPos.y,
        `${ch.glbFileName} 跳跃时整体模型应同步离地抬升`,
      ).toBeGreaterThan(readyHandPos.y + 0.5);
    }
  });

  it('全部 10 把本命球拍经 3D PCA 主轴扶正后直立于 Y 轴、拍面宽沿 X、拍面法向沿 Z', async () => {
    for (const pad of Object.values(CORE_PADDLES)) {
      const gltf = await loadLocalGlb(pad.glbFileName);
      const group = buildNormalizedPaddleAsset(gltf, 0.4);
      group.updateMatrixWorld(true);
      const box = new THREE.Box3().expandByObject(group, true);
      const size = new THREE.Vector3();
      box.getSize(size);
      expect(size.y, `${pad.glbFileName} 扶正后高度应为主长轴 0.40m`).toBeCloseTo(
        0.4,
        2,
      );
      expect(size.x, `${pad.glbFileName} 拍面宽度下界`).toBeGreaterThan(0.16);
      expect(size.x, `${pad.glbFileName} 拍面宽度上界`).toBeLessThan(0.24);
      expect(size.z, `${pad.glbFileName} 拍面厚度应远薄于宽度`).toBeLessThan(0.07);

      // 校验握柄轴心已居中于 (X=0, Z=0) 且握径平滑收细至真实人体工学尺度
      let hMinX = Infinity;
      let hMaxX = -Infinity;
      let hMinZ = Infinity;
      let hMaxZ = -Infinity;
      const vTmp = new THREE.Vector3();
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        const pos = mesh.geometry.getAttribute('position');
        if (!pos) return;
        for (let i = 0; i < pos.count; i += 1) {
          vTmp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
          if (vTmp.y >= -0.172 && vTmp.y <= -0.096) {
            if (vTmp.x < hMinX) hMinX = vTmp.x;
            if (vTmp.x > hMaxX) hMaxX = vTmp.x;
            if (vTmp.z < hMinZ) hMinZ = vTmp.z;
            if (vTmp.z > hMaxZ) hMaxZ = vTmp.z;
          }
        }
      });
      expect(
        Math.abs((hMinX + hMaxX) * 0.5),
        `${pad.glbFileName} 握柄 X 轴心应对齐 0`,
      ).toBeLessThan(0.0025);
      expect(
        Math.abs((hMinZ + hMaxZ) * 0.5),
        `${pad.glbFileName} 握柄 Z 轴心应对齐 0`,
      ).toBeLessThan(0.0025);
      expect(
        (hMaxX - hMinX) * 0.5,
        `${pad.glbFileName} 握柄半宽应 ≤ 15.5mm`,
      ).toBeLessThanOrEqual(0.0155);
      expect(
        (hMaxZ - hMinZ) * 0.5,
        `${pad.glbFileName} 握柄半厚应 ≤ 15.5mm`,
      ).toBeLessThanOrEqual(0.0155);
    }
  });

  it('全部 10 位角色持握专属球拍时真实蒙皮手部顶点零深穿模且手指/拇指紧贴握柄（展示台+正反手实测）', async () => {
    for (const ch of Object.values(CHARACTER_ROSTER)) {
      const padProf = CORE_PADDLES[ch.signaturePaddleId];
      const [cGltf, pGltf] = await Promise.all([
        loadLocalGlb(ch.glbFileName),
        loadLocalGlb(padProf.glbFileName),
      ]);
      const asset = buildNormalizedCharacterAsset(
        cGltf,
        ch.isHover ? 1.12 : 1.3,
        ch.isHover ? 'hover_mecha' : 'humanoid',
      );
      const paddleGroup = buildNormalizedPaddleAsset(pGltf, 0.42);
      paddleGroup.updateMatrixWorld(true);

      // 采集该把球拍在握柄挂点坐标系（y_sock = y_pad + 0.132）下各高度切片的实际外半径
      const sliceRadiusMm = new Map<number, number>();
      const vTmp = new THREE.Vector3();
      paddleGroup.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        const pos = mesh.geometry.getAttribute('position');
        if (!pos) return;
        for (let i = 0; i < pos.count; i += 1) {
          vTmp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
          const sy = vTmp.y + 0.132;
          if (sy < -0.08 || sy > 0.08) continue;
          const bin = Math.round(sy * 100);
          const rMm = Math.hypot(vTmp.x, vTmp.z) * 1000;
          sliceRadiusMm.set(bin, Math.max(sliceRadiusMm.get(bin) ?? 0, rMm));
        }
      });
      const shaftRadiusMm = sliceRadiusMm.get(0) ?? 13.5;

      const mount = new THREE.Group();
      asset.rightHandSocket!.add(mount);

      let skMesh: THREE.SkinnedMesh | null = null;
      asset.wrapper.traverse((o) => {
        const sk = o as THREE.SkinnedMesh;
        if (sk.isSkinnedMesh && !skMesh) skMesh = sk;
      });
      expect(skMesh, `${ch.id} 应包含蒙皮网格`).toBeTruthy();
      const sk = skMesh!;

      const rh = asset.bones.rightHand!;
      const rhBones = new Set<THREE.Object3D>();
      rh.traverse((b) => {
        if ((b as THREE.Bone).isBone || b.type === 'Bone') rhBones.add(b);
      });
      if (ch.isHover && rh.parent) rhBones.add(rh.parent);

      const rhIndices = new Set<number>();
      sk.skeleton.bones.forEach((b, idx) => {
        if (rhBones.has(b)) rhIndices.add(idx);
      });

      const posAttr = sk.geometry.getAttribute('position');
      const si = sk.geometry.getAttribute('skinIndex');
      const sw = sk.geometry.getAttribute('skinWeight');

      const testPoses = [
        { name: '展示台', target: buildShowcaseTennisPoseTarget(0, null, ch.isHover) },
        {
          name: '正手击球',
          target: buildMatchTennisPoseTarget(
            makePlayerState({
              phase: 'active',
              phaseElapsed: 0.12,
              handSide: 'forehand',
            }),
            false,
            0,
            0,
            ch.isHover,
          ),
        },
        {
          name: '反手击球',
          target: buildMatchTennisPoseTarget(
            makePlayerState({
              phase: 'active',
              phaseElapsed: 0.12,
              handSide: 'backhand',
            }),
            false,
            0,
            0,
            ch.isHover,
          ),
        },
      ];

      for (const poseCase of testPoses) {
        const solver = createTennisRigSolverState();
        applyTennisPoseToAsset(asset, poseCase.target, solver, 0.016, mount, true);
        asset.wrapper.updateMatrixWorld(true);
        sk.skeleton.update();

        const invSock = asset.rightHandSocket!.matrixWorld.clone().invert();
        let shaftDeepPenVerts = 0;
        let fullDeepPenVerts = 0;
        let maxPenMm = 0;
        let minFingerClearMm = Infinity;
        let minThumbClearMm = Infinity;
        let maxThumbZMm = -Infinity;

        for (let i = 0; i < posAttr.count; i += 1) {
          let w = 0;
          let domIdx = -1;
          let domW = 0;
          for (let k = 0; k < 4; k += 1) {
            const bi = si.getComponent(i, k);
            const bw = sw.getComponent(i, k);
            if (rhIndices.has(bi)) w += bw;
            if (bw > domW) {
              domW = bw;
              domIdx = bi;
            }
          }
          if (w < 0.4) continue;
          vTmp.fromBufferAttribute(posAttr, i);
          sk.applyBoneTransform(i, vTmp);
          vTmp.applyMatrix4(sk.matrixWorld).applyMatrix4(invSock).multiplyScalar(1000);

          if (vTmp.y < -70 || vTmp.y > 60) continue;
          const padR = sliceRadiusMm.get(Math.round(vTmp.y / 10)) ?? shaftRadiusMm;
          const rMm = Math.hypot(vTmp.x, vTmp.z);
          const penMm = padR - rMm;
          if (penMm > maxPenMm) maxPenMm = penMm;
          if (penMm > 2.0) fullDeepPenVerts += 1;
          if (vTmp.y >= -45 && vTmp.y <= 38 && penMm > 2.0) {
            shaftDeepPenVerts += 1;
          }

          const bName = sk.skeleton.bones[domIdx]?.name ?? '';
          if (/index|mid|ring/i.test(bName) && /[23]$/.test(bName)) {
            minFingerClearMm = Math.min(minFingerClearMm, rMm - padR);
          }
          if (/thumb[23]$/i.test(bName)) {
            minThumbClearMm = Math.min(minThumbClearMm, rMm - padR);
            maxThumbZMm = Math.max(maxThumbZMm, vTmp.z);
          }
        }

        expect(
          shaftDeepPenVerts,
          `${ch.id} (${poseCase.name}) 握柄直段不应出现 >2mm 深穿模顶点`,
        ).toBe(0);
        expect(
          fullDeepPenVerts,
          `${ch.id} (${poseCase.name}) 全握柄区深穿模顶点应极少`,
        ).toBeLessThanOrEqual(4);
        expect(
          maxPenMm,
          `${ch.id} (${poseCase.name}) 最大穿入深度应控制在 4.5mm 以内`,
        ).toBeLessThan(4.5);

        if (!ch.isHover) {
          expect(
            minFingerClearMm,
            `${ch.id} (${poseCase.name}) 四指应紧贴握柄不悬空`,
          ).toBeLessThan(5.0);
          expect(
            minThumbClearMm,
            `${ch.id} (${poseCase.name}) 拇指应贴靠握柄正面不脱节`,
          ).toBeLessThan(10.0);
          expect(
            maxThumbZMm,
            `${ch.id} (${poseCase.name}) 拇指应跨压于握柄正面(+Z)而非反折手背`,
          ).toBeGreaterThan(shaftRadiusMm * 0.8);
        }
      }
    }
  });

  it('比赛实景缩放(1.15x/1.32x)、削球/轻吊与全身动作零穿模，且悬浮机甲手腕真绑权、裙翼隔离与贴掌持拍', async () => {
    const rayDirs = [
      new THREE.Vector3(0.913, 0.271, 0.305).normalize(),
      new THREE.Vector3(-0.312, 0.897, -0.313).normalize(),
      new THREE.Vector3(0.241, -0.351, -0.905).normalize(),
    ];
    const raycaster = new THREE.Raycaster();
    const dsMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

    const isInsidePaddle = (
      pt: THREE.Vector3,
      meshes: THREE.Mesh[],
      box: THREE.Box3,
    ): boolean => {
      if (!box.containsPoint(pt)) return false;
      let votes = 0;
      for (const dir of rayDirs) {
        raycaster.set(pt, dir);
        const hits = raycaster.intersectObjects(meshes, false);
        let cnt = 0;
        let last = -1;
        for (const h of hits) {
          if (h.distance - last > 2e-4) {
            cnt += 1;
            last = h.distance;
          }
        }
        if (cnt % 2 === 1) votes += 1;
      }
      return votes >= 2;
    };

    // 1) 验证 applySafePaddleVisualScale(1.32) 严格锁定握柄几何零偏移/零增粗，仅平滑放大拍面
    const momoPadGltf = await loadLocalGlb(CORE_PADDLES.cream_bubble.glbFileName);
    const padCheck = buildNormalizedPaddleAsset(momoPadGltf, 0.4);
    const measureHandleAndBlade = (grp: THREE.Group) => {
      grp.updateMatrixWorld(true);
      let handleMaxX = 0;
      let handleMinY = Infinity;
      let bladeMaxX = 0;
      let bladeMaxY = -Infinity;
      const v = new THREE.Vector3();
      grp.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.geometry) return;
        const pos = m.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i += 1) {
          v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
          if (v.y <= -0.095) {
            handleMaxX = Math.max(handleMaxX, Math.abs(v.x));
            handleMinY = Math.min(handleMinY, v.y);
          } else if (v.y >= 0.02) {
            bladeMaxX = Math.max(bladeMaxX, Math.abs(v.x));
            bladeMaxY = Math.max(bladeMaxY, v.y);
          }
        }
      });
      return { handleMaxX, handleMinY, bladeMaxX, bladeMaxY };
    };
    const baseMetrics = measureHandleAndBlade(padCheck);
    applySafePaddleVisualScale(padCheck, 1.32);
    const scaledMetrics = measureHandleAndBlade(padCheck);
    expect(scaledMetrics.handleMaxX, '1.32x 放大后握柄半径必须绝对不变').toBeCloseTo(
      baseMetrics.handleMaxX,
      5,
    );
    expect(scaledMetrics.handleMinY, '1.32x 放大后底盖位置不得下移').toBeCloseTo(
      baseMetrics.handleMinY,
      5,
    );
    expect(scaledMetrics.bladeMaxX, '1.32x 放大后拍面宽度应按倍率扩大').toBeGreaterThan(
      baseMetrics.bladeMaxX * 1.25,
    );
    expect(scaledMetrics.bladeMaxY, '1.32x 放大后拍面应向上延展').toBeGreaterThan(
      baseMetrics.bladeMaxY + 0.06,
    );
    applySafePaddleVisualScale(padCheck, 1.0);
    const restoredMetrics = measureHandleAndBlade(padCheck);
    expect(restoredMetrics.bladeMaxX, '还原 1.0x 后拍面应精确复原').toBeCloseTo(
      baseMetrics.bladeMaxX,
      5,
    );

    // 2) 全 10 角色实景 PlayerRenderer 回归：覆盖简单(1.32x)/普通(1.15x)/削球/轻吊/反手蓄力/正手挥拍/鱼跃/胜利全身零穿模
    const matchCases: Array<{
      name: string;
      state: Partial<PlayerState>;
      scale: number;
    }> = [
      { name: '待机(简单1.32x)', state: { phase: 'idle' }, scale: 1.32 },
      {
        name: '正手弧旋削球(1.32x)',
        state: {
          phase: 'active',
          phaseElapsed: 0.1,
          activeShotType: 'curve',
          handSide: 'forehand',
        },
        scale: 1.32,
      },
      {
        name: '正手网前轻吊(1.15x)',
        state: {
          phase: 'active',
          phaseElapsed: 0.1,
          activeShotType: 'dink',
          handSide: 'forehand',
        },
        scale: 1.15,
      },
      {
        name: '反手蓄力(1.15x)',
        state: { phase: 'charging', chargeRatio: 0.9, handSide: 'backhand' },
        scale: 1.15,
      },
      {
        name: '正手击球(1.15x)',
        state: {
          phase: 'active',
          phaseElapsed: 0.14,
          activeShotType: 'drive',
          handSide: 'forehand',
        },
        scale: 1.15,
      },
      {
        name: '鱼跃扑救(1.15x)',
        state: { phase: 'diving', phaseElapsed: 0.1 },
        scale: 1.15,
      },
      {
        name: '胜利欢呼(1.15x)',
        state: { phase: 'idle', emoteKind: 'win' },
        scale: 1.15,
      },
    ];

    for (const ch of Object.values(CHARACTER_ROSTER)) {
      const padProf = CORE_PADDLES[ch.signaturePaddleId];
      const [cGltf, pGltf] = await Promise.all([
        loadLocalGlb(ch.glbFileName),
        loadLocalGlb(padProf.glbFileName),
      ]);
      const scene = new THREE.Scene();
      const pr = new PlayerRenderer(scene, ch.isHover ? 'ai' : 'player');
      const asset = buildNormalizedCharacterAsset(
        cGltf,
        ch.isHover ? 1.06 : 1.28,
        ch.isHover ? 'hover_mecha' : 'humanoid',
      );
      const padGrp = buildNormalizedPaddleAsset(pGltf, 0.4);

      if (ch.isHover) {
        // 验证 4 台悬浮机甲 MechaRightHand 具备真实蒙皮权重，且星冕·薇拉右手位于真实手臂高度而非低垂裙翼
        let skMesh: THREE.SkinnedMesh | null = null;
        asset.wrapper.traverse((o) => {
          const sk = o as THREE.SkinnedMesh;
          if (sk.isSkinnedMesh && !skMesh) skMesh = sk;
        });
        const sk = skMesh!;
        const rhIdx = sk.skeleton.bones.indexOf(asset.bones.rightHand as THREE.Bone);
        const si = sk.geometry.getAttribute('skinIndex');
        const sw = sk.geometry.getAttribute('skinWeight');
        let weightedVerts = 0;
        for (let i = 0; i < si.count; i += 1) {
          for (let k = 0; k < 4; k += 1) {
            if (si.getComponent(i, k) === rhIdx && sw.getComponent(i, k) >= 0.45) {
              weightedVerts += 1;
              break;
            }
          }
        }
        expect(
          weightedVerts,
          `${ch.id} MechaRightHand 必须绑定真实机械手掌蒙皮顶点`,
        ).toBeGreaterThan(20);

        // 验证 13 骨机甲右手具备完整三节四指 + 两节大拇指独立指骨，且已真实卷曲成闭拳（中节+总弯角达标）
        const boneNames = sk.skeleton.bones.map((b) => b.name);
        for (const reqBone of [
          'MechaRightFingers1',
          'MechaRightFingers2',
          'MechaRightFingers3',
          'MechaRightThumb1',
          'MechaRightThumb2',
        ]) {
          expect(
            boneNames,
            `${ch.id} 必须包含独立机械指骨 ${reqBone}`,
          ).toContain(reqBone);
        }
        const f1Bone = sk.skeleton.bones.find((b) => b.name === 'MechaRightFingers1')!;
        const f2Bone = sk.skeleton.bones.find((b) => b.name === 'MechaRightFingers2')!;
        const f3Bone = sk.skeleton.bones.find((b) => b.name === 'MechaRightFingers3')!;
        const qDeg = (q: THREE.Quaternion) =>
          (2 * Math.acos(Math.min(1, Math.max(-1, Math.abs(q.w)))) * 180) / Math.PI;
        const f2Deg = qDeg(f2Bone.quaternion);
        const totalFingerCurlDeg =
          qDeg(f1Bone.quaternion) + f2Deg + qDeg(f3Bone.quaternion);
        expect(
          f2Deg,
          `${ch.id} 四指中节 MechaRightFingers2 必须有效包绕握柄正面（>= 12°）`,
        ).toBeGreaterThanOrEqual(12);
        expect(
          totalFingerCurlDeg,
          `${ch.id} 四指三节累计卷曲角度必须形成真实闭拳（>= 75°）`,
        ).toBeGreaterThanOrEqual(75);

        // 验证展示台站姿下球拍竖直亮拍（paddleAxis.y > 0.72），彻底杜绝手腕被清零或横贴腹部
        const showcaseRoot = new THREE.Group();
        showcaseRoot.add(asset.wrapper);
        const showcaseMount = new THREE.Group();
        asset.rightHandSocket!.add(showcaseMount);
        const showcaseState = createTennisRigSolverState();
        applyTennisPoseToAsset(
          asset,
          buildShowcaseTennisPoseTarget(0, null, true),
          showcaseState,
          0.05,
          showcaseMount,
          true,
        );
        showcaseRoot.updateMatrixWorld(true);
        const padAxisW = new THREE.Vector3(0, 1, 0).applyQuaternion(
          asset.rightHandSocket!.getWorldQuaternion(new THREE.Quaternion()),
        );
        expect(
          padAxisW.y,
          `${ch.id} 展示台持拍球拍必须昂扬竖直（paddleAxis.y > 0.72）`,
        ).toBeGreaterThan(0.72);
        asset.rightHandSocket!.remove(showcaseMount);
        showcaseRoot.remove(asset.wrapper);

        asset.wrapper.updateMatrixWorld(true);
        const rhPos = asset.bones.rightHand!.getWorldPosition(new THREE.Vector3());
        if (ch.id === 'bot_dudu') {
          expect(
            rhPos.y,
            '星冕·薇拉右手腕骨必须定位在手臂区域(y>0.28m)而非低垂裙翼',
          ).toBeGreaterThan(0.28);
        }
      }

      pr.setCustomCharacterAsset(asset);
      pr.setCustomPaddleGroup(padGrp);
      pr.setHoverMode(ch.isHover);

      const vTmp = new THREE.Vector3();
      const mat = new THREE.Matrix4();
      for (const tc of matchCases) {
        for (let step = 0; step < 10; step += 1) {
          pr.sync(makePlayerState(tc.state), false, 0.04, 1.28, tc.scale, false);
        }
        pr.getRootGroup().updateMatrixWorld(true);
        const invSock = asset.rightHandSocket!.matrixWorld.clone().invert();

        const padMeshes: THREE.Mesh[] = [];
        const padBox = new THREE.Box3();
        padGrp.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || !m.geometry) return;
          mat.multiplyMatrices(invSock, m.matrixWorld);
          const geo = m.geometry.clone();
          geo.applyMatrix4(mat);
          geo.computeBoundingBox();
          if (geo.boundingBox) padBox.union(geo.boundingBox);
          const cm = new THREE.Mesh(geo, dsMat);
          cm.updateMatrixWorld(true);
          padMeshes.push(cm);
        });

        let bodyHits = 0;
        let hoverMinGapMm = Infinity;
        const rh = asset.bones.rightHand!;
        asset.wrapper.traverse((o) => {
          const sk = o as THREE.SkinnedMesh;
          if (!sk.isSkinnedMesh || !sk.skeleton) return;
          sk.skeleton.update();
          const pos = sk.geometry.getAttribute('position');
          const si = sk.geometry.getAttribute('skinIndex');
          const sw = sk.geometry.getAttribute('skinWeight');
          const rhIdx = sk.skeleton.bones.indexOf(rh as THREE.Bone);
          const rightHandBoneIndices = new Set<number>([rhIdx]);
          for (let bi = 0; bi < sk.skeleton.bones.length; bi += 1) {
            if (/mecharight(hand|fingers|thumb)/i.test(sk.skeleton.bones[bi].name)) {
              rightHandBoneIndices.add(bi);
            }
          }
          for (let i = 0; i < pos.count; i += 4) {
            vTmp.fromBufferAttribute(pos, i);
            sk.applyBoneTransform(i, vTmp);
            vTmp.applyMatrix4(sk.matrixWorld).applyMatrix4(invSock);
            if (ch.isHover && tc.name === '待机(简单1.32x)' && vTmp.y >= -0.075 && vTmp.y <= 0.055) {
              let wRh = 0;
              for (let k = 0; k < 4; k += 1) {
                if (rightHandBoneIndices.has(si.getComponent(i, k))) {
                  wRh += sw.getComponent(i, k);
                }
              }
              if (wRh >= 0.45) {
                const gapMm = (Math.hypot(vTmp.x, vTmp.z) - 0.0125) * 1000;
                if (gapMm < hoverMinGapMm) hoverMinGapMm = gapMm;
              }
            }
            if (isInsidePaddle(vTmp, padMeshes, padBox)) {
              bodyHits += 1;
            }
          }
        });

        expect(
          bodyHits,
          `${ch.id} [${tc.name}] 全身(手/臂/头/躯干)不应穿入球拍`,
        ).toBe(0);
        if (ch.isHover && tc.name === '待机(简单1.32x)') {
          expect(
            hoverMinGapMm,
            `${ch.id} 机械手掌与卷曲手指应紧贴握柄持握（< 5mm）而非悬空脱节`,
          ).toBeLessThan(5);
        }
      }
    }
  }, 60000);

  it('manifest.json 全部 18 个观众、道具、地标与匹克球 GLB 100% 齐备且挂载无误', async () => {
    const { fs, path, modelsDir } = await getNodeTools();
    const manifestPath = path.join(modelsDir, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as Record<
      string,
      string
    >;

    const scene = new THREE.Scene();
    const court = new CourtRenderer(scene);
    const ball = new BallRenderer(scene);

    // 3 款 3D 观众变体挂载至 168 席位，正面朝 +Z
    for (const [idx, key] of [
      [0, 'spectatorA'],
      [1, 'spectatorB'],
      [2, 'spectatorC'],
    ] as const) {
      const file = manifest[key];
      expect(file).toBeTruthy();
      const gltf = await loadLocalGlb(file);
      const parts = extractInstancedModelParts(gltf, 0.95);
      parts[0].geometry.computeBoundingBox();
      const b = parts[0].geometry.boundingBox!;
      const sz = new THREE.Vector3();
      b.getSize(sz);
      expect(b.min.y, `${file} 脚底贴地`).toBeCloseTo(0, 2);
      expect(sz.y, `${file} 归一化身高`).toBeCloseTo(0.95, 2);
      expect(sz.x, `${file} 朝向 +Z 后肩宽(X)应大于厚度(Z)`).toBeGreaterThan(
        sz.z * 1.3,
      );
      court.setCustomSpectatorVariant(idx, gltf);
    }
    expect(court.hasCustomSpectators()).toBe(true);

    // 全部 8 大场馆扩展地标（含补齐的 palm / lantern / torch / neonRing）
    for (const [slot, targetH, expectWideX] of [
      ['billboard', 0.85, true],
      ['scoreboard', 3.6, true],
      ['podium', 0.68, true],
      ['trophy', 0.95, true],
      ['neonRing', 1.9, true],
      ['palm', 3.4, false],
      ['lantern', 2.4, false],
      ['torch', 2.8, false],
    ] as const) {
      const file = manifest[slot];
      expect(file, `manifest.${slot} 应已配置`).toBeTruthy();
      const gltf = await loadLocalGlb(file);
      const prop = buildNormalizedPropAsset(gltf, targetH);
      prop.updateMatrixWorld(true);
      const box = new THREE.Box3().expandByObject(prop, true);
      const sz = new THREE.Vector3();
      box.getSize(sz);
      expect(box.min.y, `${file} 底部贴地`).toBeCloseTo(0, 2);
      expect(sz.y, `${file} 高度`).toBeCloseTo(targetH, 2);
      if (expectWideX) {
        expect(sz.x, `${file} 校准后宽度(X)应大于厚度(Z)`).toBeGreaterThan(
          sz.z * 1.3,
        );
      }
      court.setCustomArenaExtraProp(slot, prop);
      expect(court.hasCustomArenaExtraProp(slot)).toBe(true);
    }

    // 校验正反手球位判定：球在身体右侧必为正手，球在身体左侧必为反手（玩家与 AI 双向校验）
    const pSouth = makePlayerState({ pos: { x: 0.2, y: 0, z: 5 }, facingDir: { x: 0, y: 0, z: -1 } });
    expect(resolveHandSideForBall(pSouth, { x: 0.55, y: 0.8, z: 4 })).toBe('forehand');
    expect(resolveHandSideForBall(pSouth, { x: 0.17, y: 0.8, z: 4 })).toBe('backhand');
    const pNorth = makePlayerState({ pos: { x: 0.2, y: 0, z: -5 }, facingDir: { x: 0, y: 0, z: 1 } });
    expect(resolveHandSideForBall(pNorth, { x: -0.15, y: 0.8, z: -4 })).toBe('forehand');
    expect(resolveHandSideForBall(pNorth, { x: 0.25, y: 0.8, z: -4 })).toBe('backhand');

    // 全部 6 个经典场地道具（含 2.15m 遮阳高脚裁判椅、-113.5° 摆正的场边休息椅与坐姿骨骼裁判员）
    for (const [slot, targetH, yawOverride] of [
      ['chair', 2.15, undefined],
      ['machine', 0.98, undefined],
      ['bench', 0.85, (-113.5 * Math.PI) / 180],
      ['parasol', 2.45, undefined],
      ['tree', 2.65, undefined],
    ] as const) {
      const file = manifest[slot];
      expect(file).toBeTruthy();
      const gltf = await loadLocalGlb(file);
      const prop = buildNormalizedPropAsset(gltf, targetH, yawOverride);
      prop.updateMatrixWorld(true);
      const box = new THREE.Box3().expandByObject(prop, true);
      const sz = new THREE.Vector3();
      box.getSize(sz);
      expect(box.min.y, `${file} 底部贴地`).toBeCloseTo(0, 2);
      expect(sz.y, `${file} 高度`).toBeCloseTo(targetH, 2);
      if (slot === 'bench') {
        expect(sz.z, '场边休息椅摆正后应沿边线纵向拉长、无斜角偏转').toBeGreaterThan(sz.x * 2.0);
      }
      court.setCustomSceneProp(slot, prop);
    }

    // 裁判员骨骼端坐于裁判椅上：头顶位于 1.97m 遮阳棚下方，且好球判罚时右臂高举、头部追球
    const umpireGltf = await loadLocalGlb(manifest.umpire);
    const umpireAsset = buildNormalizedCharacterAsset(umpireGltf, 0.92, 'humanoid');
    expect(umpireAsset.bones.head).toBeTruthy();
    expect(umpireAsset.bones.rightArm).toBeTruthy();
    expect(umpireAsset.bones.leftLeg).toBeTruthy();
    court.setCustomUmpireAsset(umpireAsset);
    court.update(0.1, 0, { x: 0, y: 1.0, z: -4.5 });
    scene.updateMatrixWorld(true);
    const idleArmY = umpireAsset.bones.rightHand!.getWorldPosition(new THREE.Vector3()).y;
    const headY = umpireAsset.bones.head!.getWorldPosition(new THREE.Vector3()).y;
    expect(headY, '裁判端坐后头部应位于椅面之上、遮阳棚之下').toBeGreaterThan(1.35);
    expect(headY, '裁判端坐后头顶不应穿透高脚椅遮阳棚').toBeLessThan(1.92);

    court.triggerRefereeCall('good');
    for (let i = 0; i < 12; i += 1) {
      court.update(0.05, 0, { x: 0, y: 1.0, z: 4.5 });
    }
    scene.updateMatrixWorld(true);
    const callArmY = umpireAsset.bones.rightHand!.getWorldPosition(new THREE.Vector3()).y;
    expect(callArmY, '好球判罚时裁判右臂应高举').toBeGreaterThan(idleArmY + 0.12);

    // 专属 3D 匹克球模型挂载
    const ballFile = manifest.pickleball;
    expect(ballFile).toBeTruthy();
    const gltfBall = await loadLocalGlb(ballFile);
    const ballGroup = buildNormalizedBallAsset(gltfBall, 0.099);
    ballGroup.updateMatrixWorld(true);
    const ballBox = new THREE.Box3().expandByObject(ballGroup, true);
    const ballSize = new THREE.Vector3();
    ballBox.getSize(ballSize);
    expect(Math.max(ballSize.x, ballSize.y, ballSize.z)).toBeCloseTo(0.099, 3);
    ball.setCustomBallGroup(ballGroup);
  });
});
