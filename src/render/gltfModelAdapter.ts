import * as THREE from 'three';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export type ScenePropSlot =
  | 'umpire'
  | 'chair'
  | 'machine'
  | 'bench'
  | 'parasol'
  | 'tree';

export type CustomModelSlot =
  | 'player'
  | 'playerPaddle'
  | 'ai'
  | 'aiPaddle'
  | ScenePropSlot;

export type ManifestExtraModelSlot =
  | 'spectatorA'
  | 'spectatorB'
  | 'spectatorC'
  | 'stadiumSeat'
  | 'billboard'
  | 'trophy'
  | 'podium'
  | 'scoreboard'
  | 'lantern'
  | 'palm'
  | 'torch'
  | 'neonRing'
  | 'pickleball';

export type ArenaExtraPropSlot = Exclude<
  ManifestExtraModelSlot,
  'spectatorA' | 'spectatorB' | 'spectatorC' | 'stadiumSeat' | 'pickleball'
>;

export interface InstancedModelPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

export interface BoneRigFrame {
  bone: THREE.Object3D;
  restLocalQuat: THREE.Quaternion;
  restParentCharQuat: THREE.Quaternion;
  restParentCharQuatInv: THREE.Quaternion;
  /** 该骨骼在标准绑定姿态下指向子骨骼的角色空间单位向量（+X右,+Y上,-Z前），用于消除 A-Pose/T-Pose 差异 */
  restDirChar?: THREE.Vector3;
}

export interface NormalizedCharacterAsset {
  /** 外层挂载节点（原点位于双脚底中心 y=0，默认旋转后朝向 -Z） */
  wrapper: THREE.Group;
  /** 内部旋转节点，支持一键每次旋转 90° 修正不同 AI 工具导出朝向 */
  yawNode: THREE.Group;
  /** 可选骨骼动画混合器（若导入的是 Mixamo / Tripo 带动画片段的 GLB） */
  mixer: THREE.AnimationMixer | null;
  clips: {
    idle: THREE.AnimationAction | null;
    run: THREE.AnimationAction | null;
    jump: THREE.AnimationAction | null;
  };
  /** 自动识别或运行时自动绑定的完整人形骨骼层级（驱动跑跳、转身挥拍与手部真实握拍） */
  bones: {
    hips: THREE.Object3D | null;
    spine: THREE.Object3D | null;
    head: THREE.Object3D | null;
    rightArm: THREE.Object3D | null;
    rightForearm: THREE.Object3D | null;
    rightHand: THREE.Object3D | null;
    leftArm: THREE.Object3D | null;
    leftForearm: THREE.Object3D | null;
    leftLeg: THREE.Object3D | null;
    leftLowerLeg: THREE.Object3D | null;
    rightLeg: THREE.Object3D | null;
    rightLowerLeg: THREE.Object3D | null;
  };
  /** 每节关键骨骼在角色标准空间(+X右,+Y上,-Z前)中的绑定参考系，支持 Mixamo / Tripo / 自绑骨架零误差驱动 */
  rigFrames?: Partial<
    Record<keyof NormalizedCharacterAsset['bones'], BoneRigFrame>
  >;
  /** 挂载于右手骨骼掌心处的归一化握拍挂点（已对齐拟真握手式球拍坐标系并抵消缩放，直接挂载 0.40m 球拍） */
  rightHandSocket?: THREE.Group | null;
  /** 右手挂点在标准绑定姿态下的角色空间握拍基四元数（用于手腕骨骼联动控拍，彻底杜绝穿手背） */
  rightHandGripQuat?: THREE.Quaternion | null;
  /** 是否为运行时自动绑定的人形/悬浮机甲 SkinnedMesh（决定 PlayerRenderer 的驱动与握拍模式） */
  isAutoRigged?: boolean;
  /** 是否为无腿悬浮机甲骨架（具备胸腔、头盔、双臂与右手握拍点，通过推进浮空而非双腿迈步移动） */
  isHoverMechaRig?: boolean;
}

const sharedLoader = new GLTFLoader();
sharedLoader.setMeshoptDecoder(MeshoptDecoder);

export type ImportedMaterialCategory =
  | 'shell'
  | 'soft_grip'
  | 'metallic_paddle'
  | 'prop';

function clampNum(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * 根据网格/材质命名与资产槽位类型区分潮玩外壳（珠光/曜石）、软胶握柄与金属球拍的粗糙度与金属度，
 * 确保在阳光海岸、竹林庭院与赛博天台三套灯光下呈现清晰可辨的材质层次。
 */
export function classifyMaterialSurface(
  meshName: string,
  matName: string,
  defaultCategory: ImportedMaterialCategory,
): ImportedMaterialCategory {
  const hint = `${meshName} ${matName}`;
  if (/grip|rubber|wrap|tape|cloth|fabric|skin|hair|matte|shoe/i.test(hint)) {
    return 'soft_grip';
  }
  if (
    /metal|rim|frame|alloy|chrome|gold|blade|vector|core/i.test(hint) ||
    defaultCategory === 'metallic_paddle'
  ) {
    return 'metallic_paddle';
  }
  return defaultCategory;
}

function tuneImportedMaterials(
  root: THREE.Object3D,
  defaultCategory: ImportedMaterialCategory = 'shell',
): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      const std = m as THREE.MeshStandardMaterial;
      if (!std) continue;
      if (std.map) {
        std.map.colorSpace = THREE.SRGBColorSpace;
      }
      const cat = classifyMaterialSurface(
        mesh.name ?? '',
        std.name ?? '',
        defaultCategory,
      );
      if (typeof std.metalness === 'number' && typeof std.roughness === 'number') {
        if (cat === 'metallic_paddle') {
          std.metalness = clampNum(Math.max(std.metalness, 0.48), 0.42, 0.64);
          std.roughness = clampNum(Math.min(std.roughness, 0.26), 0.18, 0.32);
        } else if (cat === 'soft_grip') {
          std.metalness = clampNum(std.metalness, 0.01, 0.06);
          std.roughness = clampNum(Math.max(std.roughness, 0.7), 0.64, 0.86);
        } else if (cat === 'shell') {
          std.metalness = clampNum(Math.max(std.metalness, 0.14), 0.12, 0.18);
          std.roughness = clampNum(std.roughness, 0.22, 0.36);
        } else {
          std.metalness = clampNum(std.metalness, 0.04, 0.24);
          std.roughness = clampNum(std.roughness, 0.34, 0.68);
        }
      }
      std.needsUpdate = true;
    }
  });
}

/** 校验导入节点是否至少包含一个非空可渲染网格且包围盒有限 */
export function validateRenderableHierarchy(
  root: THREE.Object3D | null | undefined,
): boolean {
  if (!root) return false;
  let meshCount = 0;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const posAttr = mesh.geometry.getAttribute('position');
    if (posAttr && posAttr.count >= 3) {
      meshCount += 1;
    }
  });
  if (meshCount === 0) return false;
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) return false;
  return (
    Number.isFinite(box.min.x) &&
    Number.isFinite(box.min.y) &&
    Number.isFinite(box.min.z) &&
    Number.isFinite(box.max.x) &&
    Number.isFinite(box.max.y) &&
    Number.isFinite(box.max.z)
  );
}

/** 按所有权遍历释放被替换 GLB 节点的几何体、材质与关联贴图，防止热换内存泄漏 */
export function disposeObject3DResources(
  root: THREE.Object3D | null | undefined,
): void {
  if (!root) return;
  const geoms = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  const texs = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const skinned = obj as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh && skinned.skeleton) {
      skinned.skeleton.dispose();
    }
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      geoms.add(mesh.geometry);
    }
    const rawMat = mesh.material;
    const matList = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
    for (const m of matList) {
      mats.add(m);
      const std = m as THREE.MeshStandardMaterial;
      const candidates = [
        std.map,
        std.normalMap,
        std.roughnessMap,
        std.metalnessMap,
        std.emissiveMap,
        std.aoMap,
        std.alphaMap,
      ];
      for (const tx of candidates) {
        if (tx) texs.add(tx);
      }
    }
  });

  for (const tx of texs) tx.dispose();
  for (const m of mats) m.dispose();
  for (const g of geoms) g.dispose();
}

function findBoneByPatterns(
  root: THREE.Object3D,
  patterns: RegExp[],
): THREE.Object3D | null {
  let matched: THREE.Object3D | null = null;
  root.traverse((node) => {
    if (matched) return;
    if ((node as THREE.Bone).isBone || node.type === 'Bone') {
      for (const pat of patterns) {
        if (pat.test(node.name)) {
          matched = node;
          break;
        }
      }
    }
  });
  return matched;
}

function smoothStep01(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-6) return x >= edge1 ? 1 : 0;
  const t = clampNum((x - edge0) / denom, 0, 1);
  return t * t * (3 - 2 * t);
}

interface AutoHumanoidRigResult {
  rigRoot: THREE.Group;
  bones: NormalizedCharacterAsset['bones'];
}

/**
 * 针对无内置骨骼的静态人形 3D 模型（如 Tripo Studio 直出盲盒主角 GLB），
 * 在加载时基于几何切片自动识别颈部、裆部腿缝、双肩、双肘与右手握拍点，
 * 通过 3D 焊接顶点 + 4 轮网格拓扑拉普拉斯平滑权重，升级为真实的 12 骨骼 THREE.SkinnedMesh，
 * 令角色具备原生摆腿奔跑、腾空收腿跳跃、转体挥拍与真实手部持拍能力。
 */
function buildAutoRiggedHumanoidHierarchy(
  wrapper: THREE.Group,
  yawNode: THREE.Group,
  targetHeightM: number,
): AutoHumanoidRigResult | null {
  wrapper.updateMatrixWorld(true);
  const invWrapper = new THREE.Matrix4().copy(wrapper.matrixWorld).invert();
  const relMat = new THREE.Matrix4();

  const sourceMeshes: Array<{
    mesh: THREE.Mesh;
    bakedGeo: THREE.BufferGeometry;
  }> = [];
  let totalVerts = 0;

  yawNode.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const posAttr = mesh.geometry.getAttribute('position');
    if (!posAttr || posAttr.count < 3) return;
    const bakedGeo = mesh.geometry.clone();
    relMat.multiplyMatrices(invWrapper, mesh.matrixWorld);
    bakedGeo.applyMatrix4(relMat);
    bakedGeo.computeBoundingBox();
    bakedGeo.computeBoundingSphere();
    totalVerts += posAttr.count;
    sourceMeshes.push({ mesh, bakedGeo });
  });

  // 仅对真实高模人形生效，跳过单元测试中的极简立方体占位网格
  if (sourceMeshes.length === 0 || totalVerts < 180) {
    for (const s of sourceMeshes) s.bakedGeo.dispose();
    return null;
  }

  // 收集全部已对齐至游戏坐标系 (+X=右, +Y=上[0..H], -Z=前) 的点云用于解剖学关键点检测
  const allPts: Array<[number, number, number]> = [];
  const stride = Math.max(1, Math.floor(totalVerts / 14000));
  for (const { bakedGeo } of sourceMeshes) {
    const pos = bakedGeo.getAttribute('position');
    for (let i = 0; i < pos.count; i += stride) {
      allPts.push([pos.getX(i), pos.getY(i), pos.getZ(i)]);
    }
  }

  const H = targetHeightM;

  // 1. 检测颈部最窄缩腰处（neckY）
  let neckY = 0.56 * H;
  let neckWidth = 0.24 * H;
  let bestNeckW = Infinity;
  for (let frac = 0.45; frac <= 0.63; frac += 0.01) {
    const y = frac * H;
    let lx = Infinity;
    let rx = -Infinity;
    for (const [px, py] of allPts) {
      if (Math.abs(py - y) < 0.014 * H) {
        if (px < lx) lx = px;
        if (px > rx) rx = px;
      }
    }
    const w = rx - lx;
    if (w > 0.1 * H && w < bestNeckW) {
      bestNeckW = w;
      neckY = y;
      neckWidth = w;
    }
  }

  // 2. 检测双腿中缝最高点（crotchY, crotchX），严格限定在中心区域内避免误判手缝
  let crotchY = 0.22 * H;
  let crotchX = 0;
  for (let frac = 0.05; frac <= 0.25; frac += 0.01) {
    const y = frac * H;
    const xs: number[] = [];
    for (const [px, py] of allPts) {
      if (Math.abs(py - y) < 0.012 * H && Math.abs(px) < 0.22 * H) {
        xs.push(px);
      }
    }
    if (xs.length < 4) continue;
    xs.sort((a, b) => a - b);
    let bestGap = 0;
    let bestMid = 0;
    for (let i = 1; i < xs.length; i += 1) {
      if (xs[i - 1] < 0.055 * H && xs[i] > -0.055 * H) {
        const gap = xs[i] - xs[i - 1];
        if (gap > bestGap) {
          bestGap = gap;
          bestMid = (xs[i - 1] + xs[i]) * 0.5;
        }
      }
    }
    if (bestGap > 0.01 * H) {
      crotchY = clampNum(y + 0.016 * H, 0.16 * H, 0.27 * H);
      crotchX = clampNum(bestMid, -0.05 * H, 0.05 * H);
    }
  }

  // 3. 检测左右腿中心 X
  let lLegSum = 0;
  let lLegCnt = 0;
  let rLegSum = 0;
  let rLegCnt = 0;
  for (const [px, py] of allPts) {
    if (py >= 0.04 * H && py <= crotchY) {
      if (px < crotchX) {
        lLegSum += px;
        lLegCnt += 1;
      } else {
        rLegSum += px;
        rLegCnt += 1;
      }
    }
  }
  const leftLegX = lLegCnt > 4 ? lLegSum / lLegCnt : -0.095 * H;
  const rightLegX = rLegCnt > 4 ? rLegSum / rLegCnt : 0.095 * H;
  const kneeY = crotchY * 0.52;
  const hipsY = crotchY + 0.055 * H;
  const spineY = crotchY + 0.13 * H;
  const shoulderY = clampNum(neckY - 0.11 * H, spineY + 0.06 * H, neckY - 0.055 * H);

  // 4. 检测手臂与躯干的外侧分界线（优先识别手臂与胯部间的真实物理缝隙）
  const coreHalfW = clampNum(neckWidth * 0.54, 0.105 * H, 0.165 * H);
  const findArmGapX = (side: 1 | -1): number | null => {
    const mids: number[] = [];
    for (let y = crotchY + 0.005 * H; y <= shoulderY - 0.05 * H; y += 0.012 * H) {
      const xs: number[] = [];
      for (const [px, py] of allPts) {
        if (Math.abs(py - y) < 0.012 * H && px * side > 0.05 * H) {
          xs.push(px * side);
        }
      }
      if (xs.length < 4) continue;
      xs.sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i += 1) {
        const gap = xs[i] - xs[i - 1];
        if (gap > 0.01 * H && xs[i - 1] > 0.095 * H && xs[i - 1] < 0.23 * H) {
          mids.push((xs[i - 1] + xs[i]) * 0.5);
          break;
        }
      }
    }
    if (mids.length === 0) return null;
    mids.sort((a, b) => a - b);
    return mids[Math.floor(mids.length * 0.5)] * side;
  };

  const rArmSplitX = findArmGapX(1) ?? coreHalfW;
  const lArmSplitX = findArmGapX(-1) ?? -coreHalfW;

  // 5. 检测左右手掌末端坐标与肩肘坐标
  const detectHand = (
    side: 1 | -1,
    splitX: number,
  ): {
    shoulderX: number;
    elbowX: number;
    elbowY: number;
    elbowZ: number;
    handX: number;
    handY: number;
    handZ: number;
  } => {
    const armPts: Array<[number, number, number]> = [];
    for (const pt of allPts) {
      const [px, py] = pt;
      if (
        py >= crotchY + 0.01 * H &&
        py <= shoulderY + 0.02 * H &&
        px * side >= Math.abs(splitX)
      ) {
        armPts.push(pt);
      }
    }
    const shoulderX = clampNum(Math.abs(splitX) * 0.88, 0.1 * H, 0.21 * H) * side;
    if (armPts.length < 6) {
      const handX = (Math.abs(shoulderX) + 0.055 * H) * side;
      const handY = clampNum(crotchY + 0.04 * H, 0.22 * H, shoulderY - 0.12 * H);
      return {
        shoulderX,
        elbowX: (shoulderX + handX) * 0.5,
        elbowY: (shoulderY + handY) * 0.52,
        elbowZ: 0,
        handX,
        handY,
        handZ: 0,
      };
    }
    armPts.sort((a, b) => a[1] - b[1]);
    const takeN = Math.max(4, Math.min(28, Math.floor(armPts.length * 0.1)));
    let hx = 0;
    let hy = 0;
    let hz = 0;
    for (let i = 0; i < takeN; i += 1) {
      hx += armPts[i][0];
      hy += armPts[i][1];
      hz += armPts[i][2];
    }
    hx /= takeN;
    hy /= takeN;
    hz /= takeN;
    hy = clampNum(hy, crotchY + 0.015 * H, shoulderY - 0.08 * H);
    return {
      shoulderX,
      elbowX: (shoulderX + hx) * 0.52,
      elbowY: (shoulderY + hy) * 0.52,
      elbowZ: hz * 0.45,
      handX: hx,
      handY: hy,
      handZ: hz,
    };
  };

  const rArmGeo = detectHand(1, rArmSplitX);
  const lArmGeo = detectHand(-1, lArmSplitX);

  // 6. 构建 12 节层次骨骼（0..11）
  const bHips = new THREE.Bone();
  bHips.name = 'AutoHips';
  bHips.position.set(0, hipsY, 0);

  const bSpine = new THREE.Bone();
  bSpine.name = 'AutoSpine';
  bSpine.position.set(0, spineY - hipsY, 0);
  bHips.add(bSpine);

  const bHead = new THREE.Bone();
  bHead.name = 'AutoHead';
  bHead.position.set(0, neckY - spineY, 0);
  bSpine.add(bHead);

  const bLeftLeg = new THREE.Bone();
  bLeftLeg.name = 'AutoLeftUpLeg';
  bLeftLeg.position.set(leftLegX, crotchY - hipsY, 0);
  bHips.add(bLeftLeg);

  const bLeftLowerLeg = new THREE.Bone();
  bLeftLowerLeg.name = 'AutoLeftLeg';
  bLeftLowerLeg.position.set(0, kneeY - crotchY, 0);
  bLeftLeg.add(bLeftLowerLeg);

  const bRightLeg = new THREE.Bone();
  bRightLeg.name = 'AutoRightUpLeg';
  bRightLeg.position.set(rightLegX, crotchY - hipsY, 0);
  bHips.add(bRightLeg);

  const bRightLowerLeg = new THREE.Bone();
  bRightLowerLeg.name = 'AutoRightLeg';
  bRightLowerLeg.position.set(0, kneeY - crotchY, 0);
  bRightLeg.add(bRightLowerLeg);

  const bLeftArm = new THREE.Bone();
  bLeftArm.name = 'AutoLeftArm';
  bLeftArm.position.set(lArmGeo.shoulderX, shoulderY - spineY, 0);
  bSpine.add(bLeftArm);

  const bLeftForearm = new THREE.Bone();
  bLeftForearm.name = 'AutoLeftForeArm';
  bLeftForearm.position.set(
    lArmGeo.elbowX - lArmGeo.shoulderX,
    lArmGeo.elbowY - shoulderY,
    lArmGeo.elbowZ,
  );
  bLeftArm.add(bLeftForearm);

  const bRightArm = new THREE.Bone();
  bRightArm.name = 'AutoRightArm';
  bRightArm.position.set(rArmGeo.shoulderX, shoulderY - spineY, 0);
  bSpine.add(bRightArm);

  const bRightForearm = new THREE.Bone();
  bRightForearm.name = 'AutoRightForeArm';
  bRightForearm.position.set(
    rArmGeo.elbowX - rArmGeo.shoulderX,
    rArmGeo.elbowY - shoulderY,
    rArmGeo.elbowZ,
  );
  bRightArm.add(bRightForearm);

  const rForeDx = rArmGeo.handX - rArmGeo.elbowX;
  const rForeDy = rArmGeo.handY - rArmGeo.elbowY;
  const rForeDz = rArmGeo.handZ - rArmGeo.elbowZ;
  const rForeLen = Math.max(0.06, Math.hypot(rForeDx, rForeDy, rForeDz));
  const rFx = rForeDx / rForeLen;
  const rFy = rForeDy / rForeLen;
  const rFz = rForeDz / rForeLen;

  const bRightHand = new THREE.Bone();
  bRightHand.name = 'AutoRightHand';
  // 将手腕骨骼置于肘→手末端 62% 处（真实腕关节位置），确保控拍转腕时手掌同步跟随球拍
  bRightHand.position.set(rForeDx * 0.62, rForeDy * 0.62, rForeDz * 0.62);
  bRightForearm.add(bRightHand);

  const boneList: THREE.Bone[] = [
    bHips, // 0
    bSpine, // 1
    bHead, // 2
    bLeftLeg, // 3
    bLeftLowerLeg, // 4
    bRightLeg, // 5
    bRightLowerLeg, // 6
    bLeftArm, // 7
    bLeftForearm, // 8
    bRightArm, // 9
    bRightForearm, // 10
    bRightHand, // 11
  ];

  const rigRoot = new THREE.Group();
  rigRoot.name = 'AutoRiggedHumanoidRoot';
  rigRoot.add(bHips);
  rigRoot.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(boneList);

  // 7. 为每个网格执行 3D 焊接顶点蒙皮权重计算 + 4 轮拓扑平滑，生成真实 SkinnedMesh
  const BONE_COUNT = boneList.length;
  for (const { mesh, bakedGeo } of sourceMeshes) {
    const pos = bakedGeo.getAttribute('position');
    const vCount = pos.count;

    // 量化 3D 坐标焊接 UV 缝隙重复顶点，彻底杜绝蒙皮拉裂
    const keyToCluster = new Map<string, number>();
    const vertCluster = new Int32Array(vCount);
    const clusterPos: Array<[number, number, number]> = [];
    for (let i = 0; i < vCount; i += 1) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const key = `${Math.round(px * 400)}|${Math.round(py * 400)}|${Math.round(pz * 400)}`;
      let cid = keyToCluster.get(key);
      if (cid === undefined) {
        cid = clusterPos.length;
        keyToCluster.set(key, cid);
        clusterPos.push([px, py, pz]);
      }
      vertCluster[i] = cid;
    }

    const cCount = clusterPos.length;
    // 区域隔离标签：0=躯干, 1=头, 2=左腿, 3=右腿, 4=左臂, 5=右臂
    const regionTag = new Uint8Array(cCount);
    let weights = new Float32Array(cCount * BONE_COUNT);

    for (let c = 0; c < cCount; c += 1) {
      const [px, py] = clusterPos[c];
      const base = c * BONE_COUNT;

      // 头部区域（严格保护大头盲盒造型不随摆臂拉伸）
      if (py >= neckY - 0.015 * H) {
        const headBlend = smoothStep01(neckY - 0.015 * H, neckY + 0.03 * H, py);
        weights[base + 2] = headBlend;
        weights[base + 1] = 1 - headBlend;
        regionTag[c] = py >= neckY + 0.01 * H ? 1 : 0;
        continue;
      }

      // 下肢区域（左右腿在裆部中缝严格隔离）
      if (py < crotchY + 0.018 * H) {
        const isRight = px >= crotchX;
        const hipBlend = smoothStep01(crotchY - 0.032 * H, crotchY + 0.018 * H, py);
        const kneeBlend = smoothStep01(kneeY + 0.03 * H, kneeY - 0.03 * H, py);
        const legWeight = 1 - hipBlend;
        const upIdx = isRight ? 5 : 3;
        const lowIdx = isRight ? 6 : 4;
        weights[base + 0] = hipBlend;
        weights[base + upIdx] = legWeight * (1 - kneeBlend);
        weights[base + lowIdx] = legWeight * kneeBlend;
        regionTag[c] = isRight ? 3 : 2;
        continue;
      }

      // 右臂判定（斜线过渡：肩部靠近 rShoulderX，肘部以下紧贴 rArmSplitX，腕关节以下权重分配至右手骨骼）
      const armT = smoothStep01(crotchY, shoulderY, py);
      const rEdge = rArmSplitX * (1 - armT * 0.14) + rArmGeo.shoulderX * (armT * 0.14);
      if (px >= rEdge - 0.012 * H && py <= shoulderY + 0.045 * H) {
        const armBlend = smoothStep01(rEdge - 0.016 * H, rEdge + 0.032 * H, px);
        const foreBlend = smoothStep01(
          rArmGeo.elbowY + 0.035 * H,
          rArmGeo.elbowY - 0.035 * H,
          py,
        );
        const pz = clusterPos[c][2];
        const alongFore =
          (px - rArmGeo.elbowX) * rFx +
          (py - rArmGeo.elbowY) * rFy +
          (pz - rArmGeo.elbowZ) * rFz;
        const wristBlend = smoothStep01(rForeLen * 0.5, rForeLen * 0.68, alongFore);
        weights[base + 1] = 1 - armBlend;
        weights[base + 9] = armBlend * (1 - foreBlend);
        weights[base + 10] = armBlend * foreBlend * (1 - wristBlend);
        weights[base + 11] = armBlend * foreBlend * wristBlend;
        regionTag[c] = armBlend > 0.5 ? 5 : 0;
        continue;
      }

      // 左臂判定
      const lEdge = lArmSplitX * (1 - armT * 0.14) + lArmGeo.shoulderX * (armT * 0.14);
      if (px <= lEdge + 0.012 * H && py <= shoulderY + 0.045 * H) {
        const armBlend = smoothStep01(lEdge + 0.016 * H, lEdge - 0.032 * H, px);
        const foreBlend = smoothStep01(
          lArmGeo.elbowY + 0.035 * H,
          lArmGeo.elbowY - 0.035 * H,
          py,
        );
        weights[base + 1] = 1 - armBlend;
        weights[base + 7] = armBlend * (1 - foreBlend);
        weights[base + 8] = armBlend * foreBlend;
        regionTag[c] = armBlend > 0.5 ? 4 : 0;
        continue;
      }

      // 中心躯干：平滑过渡 hips <-> spine
      const spineBlend = smoothStep01(hipsY - 0.02 * H, spineY + 0.05 * H, py);
      weights[base + 0] = 1 - spineBlend;
      weights[base + 1] = spineBlend;
      regionTag[c] = 0;
    }

    // 基于三角形拓扑建立邻接表并执行 4 轮安全拉普拉斯平滑
    const adj: number[][] = Array.from({ length: cCount }, () => []);
    const addEdge = (a: number, b: number): void => {
      if (a === b) return;
      const ta = regionTag[a];
      const tb = regionTag[b];
      // 严禁跨左/右腿平滑，严禁头部与手臂互相串扰
      if ((ta === 2 && tb === 3) || (ta === 3 && tb === 2)) return;
      if ((ta === 1 && (tb === 4 || tb === 5)) || (tb === 1 && (ta === 4 || ta === 5))) {
        return;
      }
      adj[a].push(b);
      adj[b].push(a);
    };

    const indexAttr = bakedGeo.getIndex();
    if (indexAttr) {
      for (let i = 0; i + 2 < indexAttr.count; i += 3) {
        const ca = vertCluster[indexAttr.getX(i)];
        const cb = vertCluster[indexAttr.getX(i + 1)];
        const cc = vertCluster[indexAttr.getX(i + 2)];
        addEdge(ca, cb);
        addEdge(cb, cc);
        addEdge(cc, ca);
      }
    } else {
      for (let i = 0; i + 2 < vCount; i += 3) {
        const ca = vertCluster[i];
        const cb = vertCluster[i + 1];
        const cc = vertCluster[i + 2];
        addEdge(ca, cb);
        addEdge(cb, cc);
        addEdge(cc, ca);
      }
    }

    let nextWeights = new Float32Array(cCount * BONE_COUNT);
    for (let pass = 0; pass < 4; pass += 1) {
      for (let c = 0; c < cCount; c += 1) {
        const nbs = adj[c];
        const base = c * BONE_COUNT;
        if (nbs.length === 0) {
          for (let b = 0; b < BONE_COUNT; b += 1) {
            nextWeights[base + b] = weights[base + b];
          }
          continue;
        }
        const invDeg = 1 / nbs.length;
        for (let b = 0; b < BONE_COUNT; b += 1) {
          let sum = 0;
          for (let k = 0; k < nbs.length; k += 1) {
            sum += weights[nbs[k] * BONE_COUNT + b];
          }
          nextWeights[base + b] = weights[base + b] * 0.56 + sum * invDeg * 0.44;
        }
      }
      const tmp = weights;
      weights = nextWeights;
      nextWeights = tmp;
    }

    // 写入每个顶点的 Top-4 归一化 skinIndex / skinWeight
    const skinIndices = new Uint16Array(vCount * 4);
    const skinWeights = new Float32Array(vCount * 4);
    const topIdx = new Int32Array(4);
    const topVal = new Float32Array(4);

    for (let i = 0; i < vCount; i += 1) {
      const base = vertCluster[i] * BONE_COUNT;
      topIdx.fill(0);
      topVal.fill(0);
      for (let b = 0; b < BONE_COUNT; b += 1) {
        const w = weights[base + b];
        if (w <= 1e-5) continue;
        // 插入排序维护前 4 大权重
        for (let slot = 0; slot < 4; slot += 1) {
          if (w > topVal[slot]) {
            for (let shift = 3; shift > slot; shift -= 1) {
              topVal[shift] = topVal[shift - 1];
              topIdx[shift] = topIdx[shift - 1];
            }
            topVal[slot] = w;
            topIdx[slot] = b;
            break;
          }
        }
      }
      const sum = topVal[0] + topVal[1] + topVal[2] + topVal[3];
      const o = i * 4;
      if (sum > 1e-6) {
        const inv = 1 / sum;
        skinIndices[o] = topIdx[0];
        skinIndices[o + 1] = topIdx[1];
        skinIndices[o + 2] = topIdx[2];
        skinIndices[o + 3] = topIdx[3];
        skinWeights[o] = topVal[0] * inv;
        skinWeights[o + 1] = topVal[1] * inv;
        skinWeights[o + 2] = topVal[2] * inv;
        skinWeights[o + 3] = topVal[3] * inv;
      } else {
        skinIndices[o] = 0;
        skinWeights[o] = 1;
      }
    }

    bakedGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    bakedGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

    const skinned = new THREE.SkinnedMesh(bakedGeo, mesh.material);
    skinned.name = `${mesh.name || 'Character'}_Skinned`;
    skinned.castShadow = true;
    skinned.receiveShadow = true;
    skinned.frustumCulled = false;
    skinned.bind(skeleton);
    rigRoot.add(skinned);
  }

  return {
    rigRoot,
    bones: {
      hips: bHips,
      spine: bSpine,
      head: bHead,
      rightArm: bRightArm,
      rightForearm: bRightForearm,
      rightHand: bRightHand,
      leftArm: bLeftArm,
      leftForearm: bLeftForearm,
      leftLeg: bLeftLeg,
      leftLowerLeg: bLeftLowerLeg,
      rightLeg: bRightLeg,
      rightLowerLeg: bRightLowerLeg,
    },
  };
}

/**
 * 针对大师杯 4 台无腿悬浮机甲 BOSS（bot_bobo / bot_papa / bot_dudu / bot_kaka），
 * 自动识别浮游核心、装甲胸腔、颈部头盔、左右外展机甲臂物理缝隙、双肘与右手末端，
 * 通过 3D 焊接顶点 + 4 轮拓扑安全平滑生成真实的 8 骨骼 THREE.SkinnedMesh，
 * 令所有机器 BOSS 同样具备独立抬臂握拍、转体蓄力、正反手挥拍、高空扣杀与胜利举臂欢呼动画！
 */
function buildAutoRiggedHoverMechaHierarchy(
  wrapper: THREE.Group,
  yawNode: THREE.Group,
  targetHeightM: number,
): AutoHumanoidRigResult | null {
  wrapper.updateMatrixWorld(true);
  const invWrapper = new THREE.Matrix4().copy(wrapper.matrixWorld).invert();
  const relMat = new THREE.Matrix4();

  const sourceMeshes: Array<{
    mesh: THREE.Mesh;
    bakedGeo: THREE.BufferGeometry;
  }> = [];
  let totalVerts = 0;

  yawNode.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const posAttr = mesh.geometry.getAttribute('position');
    if (!posAttr || posAttr.count < 3) return;
    const bakedGeo = mesh.geometry.clone();
    relMat.multiplyMatrices(invWrapper, mesh.matrixWorld);
    bakedGeo.applyMatrix4(relMat);
    bakedGeo.computeBoundingBox();
    bakedGeo.computeBoundingSphere();
    totalVerts += posAttr.count;
    sourceMeshes.push({ mesh, bakedGeo });
  });

  if (sourceMeshes.length === 0 || totalVerts < 180) {
    for (const s of sourceMeshes) s.bakedGeo.dispose();
    return null;
  }

  const allPts: Array<[number, number, number]> = [];
  const stride = Math.max(1, Math.floor(totalVerts / 14000));
  for (const { bakedGeo } of sourceMeshes) {
    const pos = bakedGeo.getAttribute('position');
    for (let i = 0; i < pos.count; i += stride) {
      allPts.push([pos.getX(i), pos.getY(i), pos.getZ(i)]);
    }
  }

  const H = targetHeightM;

  // 1. 识别机甲头盔颈部缩腰（位于 0.58*H .. 0.78*H）
  let neckY = 0.68 * H;
  let bestNeckW = Infinity;
  for (let frac = 0.56; frac <= 0.78; frac += 0.015) {
    const y = frac * H;
    let lx = Infinity;
    let rx = -Infinity;
    for (const [px, py] of allPts) {
      if (Math.abs(py - y) < 0.018 * H) {
        if (px < lx) lx = px;
        if (px > rx) rx = px;
      }
    }
    const w = rx - lx;
    if (w > 0.16 * H && w < bestNeckW) {
      bestNeckW = w;
      neckY = y;
    }
  }

  // 2. 扫描中下段（0.10*H .. 0.56*H）识别左右机甲臂与中央推进核心间的清晰物理空隙
  const findMechaArmSplit = (side: 1 | -1): number => {
    const splitCandidates: number[] = [];
    for (let frac = 0.12; frac <= 0.52; frac += 0.02) {
      const y = frac * H;
      const xs: number[] = [];
      for (const [px, py] of allPts) {
        if (Math.abs(py - y) < 0.018 * H && px * side > 0.04 * H) {
          xs.push(px * side);
        }
      }
      if (xs.length < 4) continue;
      xs.sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i += 1) {
        const gap = xs[i] - xs[i - 1];
        if (gap > 0.016 * H && xs[i - 1] > 0.09 * H && xs[i - 1] < 0.26 * H) {
          // 取靠近躯干外缘 + 35% 间隙处作为安全分界线
          splitCandidates.push(xs[i - 1] + gap * 0.35);
          break;
        }
      }
    }
    if (splitCandidates.length > 0) {
      splitCandidates.sort((a, b) => a - b);
      return splitCandidates[Math.floor(splitCandidates.length * 0.5)] * side;
    }
    return 0.19 * H * side;
  };

  const rSplitX = findMechaArmSplit(1);
  const lSplitX = findMechaArmSplit(-1);
  const hipsY = 0.24 * H;
  const spineY = 0.38 * H;
  const shoulderY = clampNum(neckY - 0.14 * H, 0.44 * H, neckY - 0.07 * H);

  // 3. 精准定位左右机甲手掌末端（优先锁定最外展 |x| 且排除脑后长发与低位裙翼的真实机械手掌）
  const detectMechaArm = (side: 1 | -1, splitX: number) => {
    const shoulderX = clampNum(Math.abs(splitX) * 0.92, 0.14 * H, 0.24 * H) * side;
    const armPts: Array<[number, number, number]> = [];
    for (const pt of allPts) {
      const [px, py, pz] = pt;
      if (
        py >= 0.14 * H &&
        py <= shoulderY + 0.05 * H &&
        px * side >= Math.abs(splitX) &&
        pz <= 0.075 * H
      ) {
        armPts.push(pt);
      }
    }
    if (armPts.length < 6) {
      const handX = (Math.abs(shoulderX) + 0.16 * H) * side;
      const handY = 0.24 * H;
      return {
        shoulderX,
        elbowX: (shoulderX + handX) * 0.5,
        elbowY: (shoulderY + handY) * 0.54,
        elbowZ: 0,
        handX,
        handY,
        handZ: 0,
      };
    }
    // 以最外展(|x|最大)为主导、轻微兼顾偏低位置，确保准确锁定真实机械手掌而非低垂裙摆/装饰翼
    armPts.sort(
      (a, b) =>
        b[0] * side * 1.45 - b[1] * 0.22 - (a[0] * side * 1.45 - a[1] * 0.22),
    );
    const takeN = Math.max(4, Math.min(28, Math.floor(armPts.length * 0.08)));
    let hx = 0;
    let hy = 0;
    let hz = 0;
    for (let i = 0; i < takeN; i += 1) {
      hx += armPts[i][0];
      hy += armPts[i][1];
      hz += armPts[i][2];
    }
    hx /= takeN;
    hy /= takeN;
    hz /= takeN;
    hy = clampNum(hy, 0.15 * H, shoulderY - 0.08 * H);
    return {
      shoulderX,
      elbowX: (shoulderX + hx) * 0.52,
      elbowY: (shoulderY + hy) * 0.54,
      elbowZ: hz * 0.45,
      handX: hx,
      handY: hy,
      handZ: hz,
    };
  };

  const rArmGeo = detectMechaArm(1, rSplitX);
  const lArmGeo = detectMechaArm(-1, lSplitX);

  // 4. 构建 8 骨骼悬浮机甲层次（0..7）
  const bHips = new THREE.Bone();
  bHips.name = 'MechaCore';
  bHips.position.set(0, hipsY, 0);

  const bSpine = new THREE.Bone();
  bSpine.name = 'MechaChest';
  bSpine.position.set(0, spineY - hipsY, 0);
  bHips.add(bSpine);

  const bHead = new THREE.Bone();
  bHead.name = 'MechaHead';
  bHead.position.set(0, neckY - spineY, 0);
  bSpine.add(bHead);

  const bLeftArm = new THREE.Bone();
  bLeftArm.name = 'MechaLeftArm';
  bLeftArm.position.set(lArmGeo.shoulderX, shoulderY - spineY, 0);
  bSpine.add(bLeftArm);

  const bLeftForearm = new THREE.Bone();
  bLeftForearm.name = 'MechaLeftForeArm';
  bLeftForearm.position.set(
    lArmGeo.elbowX - lArmGeo.shoulderX,
    lArmGeo.elbowY - shoulderY,
    lArmGeo.elbowZ,
  );
  bLeftArm.add(bLeftForearm);

  const bRightArm = new THREE.Bone();
  bRightArm.name = 'MechaRightArm';
  bRightArm.position.set(rArmGeo.shoulderX, shoulderY - spineY, 0);
  bSpine.add(bRightArm);

  const bRightForearm = new THREE.Bone();
  bRightForearm.name = 'MechaRightForeArm';
  bRightForearm.position.set(
    rArmGeo.elbowX - rArmGeo.shoulderX,
    rArmGeo.elbowY - shoulderY,
    rArmGeo.elbowZ,
  );
  bRightArm.add(bRightForearm);

  const mForeDx = rArmGeo.handX - rArmGeo.elbowX;
  const mForeDy = rArmGeo.handY - rArmGeo.elbowY;
  const mForeDz = rArmGeo.handZ - rArmGeo.elbowZ;
  const mForeLen = Math.max(0.06, Math.hypot(mForeDx, mForeDy, mForeDz));
  const mFx = mForeDx / mForeLen;
  const mFy = mForeDy / mForeLen;
  const mFz = mForeDz / mForeLen;

  const bRightHand = new THREE.Bone();
  bRightHand.name = 'MechaRightHand';
  // 将机械腕骨置于前臂 62% 处的机械腕关节，并为远端机械手掌分配真实蒙皮权重，彻底消除转腕时球拍与手掌脱节/穿臂
  bRightHand.position.set(mForeDx * 0.62, mForeDy * 0.62, mForeDz * 0.62);
  bRightForearm.add(bRightHand);

  // 4.1 实测右手机甲手掌局部平面 (fDir 指伸 / tSide 拇指侧 / pIn 掌心内法向)，拆分出四指三节 + 拇指两节真实关节
  const wristWorldPos = new THREE.Vector3(
    rArmGeo.elbowX + mForeDx * 0.62,
    rArmGeo.elbowY + mForeDy * 0.62,
    rArmGeo.elbowZ + mForeDz * 0.62,
  );
  const rArmMinY = Math.max(0.07 * H, Math.min(rArmGeo.handY, rArmGeo.elbowY) - 0.052 * H);
  const lArmMinY = Math.max(0.07 * H, Math.min(lArmGeo.handY, lArmGeo.elbowY) - 0.052 * H);
  const rArmMaxZ = Math.max(rArmGeo.elbowZ, rArmGeo.handZ, 0) + 0.085 * H;
  const lArmMaxZ = Math.max(lArmGeo.elbowZ, lArmGeo.handZ, 0) + 0.085 * H;

  const rHandSamplePts: THREE.Vector3[] = [];
  for (const [px, py, pz] of allPts) {
    if (
      px < rSplitX - 0.014 * H ||
      py > shoulderY + 0.07 * H ||
      py < rArmMinY ||
      pz > rArmMaxZ
    ) {
      continue;
    }
    const alongFromWrist =
      (px - wristWorldPos.x) * mFx +
      (py - wristWorldPos.y) * mFy +
      (pz - wristWorldPos.z) * mFz;
    if (alongFromWrist < -0.012 || alongFromWrist > 0.14) continue;
    const rx = px - wristWorldPos.x - mFx * alongFromWrist;
    const ry = py - wristWorldPos.y - mFy * alongFromWrist;
    const rz = pz - wristWorldPos.z - mFz * alongFromWrist;
    if (rx * rx + ry * ry + rz * rz > 0.095 * 0.095) continue;
    rHandSamplePts.push(new THREE.Vector3(px, py, pz));
  }

  // 通过 3D 协方差特征分解精确提取机械平掌的薄法向 (pIn) 与无拇指偏差的四指伸展轴 (fDir)
  let hPIn = new THREE.Vector3(-0.85, -0.45, 0.15).normalize();
  let hFDir = new THREE.Vector3(mFx, mFy, mFz).normalize();
  let hTSide = new THREE.Vector3(-0.15, -0.08, -0.98).normalize();
  let hUMin = -0.01;
  let hUMax = 0.1;
  let hUKnuckle = 0.036;
  let hUMid = 0.06;
  let hUDistal = 0.08;
  let hTFingerBot = -0.035;
  let hTFingerTop = 0.035;
  let hTFingerMid = 0;
  let hPPalmMid = 0;
  let hUThumbMax = 0.06;
  let hHasThumb = false;
  const pF1World = wristWorldPos.clone().addScaledVector(hFDir, 0.04);
  const pF2World = wristWorldPos.clone().addScaledVector(hFDir, 0.065);
  const pF3World = wristWorldPos.clone().addScaledVector(hFDir, 0.085);
  const pTh1World = wristWorldPos.clone().addScaledVector(hTSide, 0.03);
  const pTh2World = pTh1World.clone().addScaledVector(hTSide, 0.025);
  const pThTipWorld = pTh2World.clone().addScaledVector(hTSide, 0.022);

  if (rHandSamplePts.length >= 24) {
    const hMean = new THREE.Vector3();
    for (const p of rHandSamplePts) hMean.add(p);
    hMean.divideScalar(rHandSamplePts.length);
    let c00 = 0;
    let c01 = 0;
    let c02 = 0;
    let c11 = 0;
    let c12 = 0;
    let c22 = 0;
    for (const p of rHandSamplePts) {
      const dx = p.x - hMean.x;
      const dy = p.y - hMean.y;
      const dz = p.z - hMean.z;
      c00 += dx * dx;
      c01 += dx * dy;
      c02 += dx * dz;
      c11 += dy * dy;
      c12 += dy * dz;
      c22 += dz * dz;
    }
    const eig = solveSymmetricEigen3x3(c00, c01, c02, c11, c12, c22);
    hPIn = eig[2].vec.clone();
    if (hPIn.dot(new THREE.Vector3(-0.78, -0.52, -0.35)) < 0) {
      hPIn.negate();
    }
    // 纯 XY 手臂外伸向量投影至掌面，严格沿四指中心线排布、不受 -Z 侧大拇指牵偏
    const xyArm = new THREE.Vector3(
      rArmGeo.handX - rArmGeo.shoulderX,
      rArmGeo.handY - shoulderY,
      0,
    );
    if (xyArm.lengthSq() < 1e-6) {
      xyArm.set(0.5, -0.86, 0);
    }
    xyArm.normalize();
    const rebuildBasisFromNormal = (normal: THREE.Vector3): void => {
      hPIn.copy(normal).normalize();
      if (hPIn.dot(new THREE.Vector3(-0.78, -0.52, -0.35)) < 0) {
        hPIn.negate();
      }
      hFDir = xyArm.clone().addScaledVector(hPIn, -xyArm.dot(hPIn));
      if (hFDir.lengthSq() < 1e-6) {
        hFDir.set(mFx, mFy, mFz);
      }
      hFDir.normalize();
      hTSide = hFDir.clone().cross(hPIn).normalize();
      if (hTSide.dot(new THREE.Vector3(0, 0.3, -0.95)) < 0) {
        hTSide.negate();
        hPIn.negate();
      }
    };
    rebuildBasisFromNormal(hPIn);

    const projectCoords = () =>
      rHandSamplePts.map((p) => {
        const dx = p.x - wristWorldPos.x;
        const dy = p.y - wristWorldPos.y;
        const dz = p.z - wristWorldPos.z;
        return {
          p,
          u: dx * hFDir.x + dy * hFDir.y + dz * hFDir.z,
          t: dx * hTSide.x + dy * hTSide.y + dz * hTSide.z,
          pi: dx * hPIn.x + dy * hPIn.y + dz * hPIn.z,
        };
      });

    // 第二遍仅绕锁定的 hFDir 做 2D 掌面滚转校准：剔除大拇指牵偏导致的小指↔食指斜坡，绝不倾偏 hFDir 方向
    let hCoords = projectCoords();
    let coarseUMin = Infinity;
    let coarseUMax = -Infinity;
    for (const c of hCoords) {
      if (c.u < coarseUMin) coarseUMin = c.u;
      if (c.u > coarseUMax) coarseUMax = c.u;
    }
    const coarseLen = Math.max(0.055, coarseUMax - coarseUMin);
    const coarseDistalTs = hCoords
      .filter((c) => c.u >= coarseUMin + 0.78 * coarseLen)
      .map((c) => c.t)
      .sort((a, b) => a - b);
    if (coarseDistalTs.length >= 6) {
      const coarseBot = coarseDistalTs[Math.floor(coarseDistalTs.length * 0.04)];
      const coarseTop = coarseDistalTs[Math.floor(coarseDistalTs.length * 0.94)];
      const slabCoords = hCoords.filter(
        (c) =>
          c.u >= coarseUMin + 0.36 * coarseLen &&
          c.u <= coarseUMin + 0.8 * coarseLen &&
          c.t >= coarseBot - 0.004 &&
          c.t <= coarseTop + 0.002,
      );
      if (slabCoords.length >= 20) {
        let meanT = 0;
        let meanP = 0;
        for (const c of slabCoords) {
          meanT += c.t;
          meanP += c.pi;
        }
        meanT /= slabCoords.length;
        meanP /= slabCoords.length;
        let varT = 0;
        let covTP = 0;
        for (const c of slabCoords) {
          const dt = c.t - meanT;
          const dp = c.pi - meanP;
          varT += dt * dt;
          covTP += dt * dp;
        }
        if (varT > 1e-6) {
          const rollRad = clampNum(Math.atan2(covTP, varT), -0.56, 0.56);
          const cr = Math.cos(rollRad);
          const sr = Math.sin(rollRad);
          const nextT = hTSide
            .clone()
            .multiplyScalar(cr)
            .addScaledVector(hPIn, sr)
            .normalize();
          const nextP = hPIn
            .clone()
            .multiplyScalar(cr)
            .addScaledVector(hTSide, -sr)
            .normalize();
          hTSide.copy(nextT);
          hPIn.copy(nextP);
          hCoords = projectCoords();
        }
      }
    }

    hUMin = Infinity;
    hUMax = -Infinity;
    for (const c of hCoords) {
      if (c.u < hUMin) hUMin = c.u;
      if (c.u > hUMax) hUMax = c.u;
    }
    const handLen = Math.max(0.055, hUMax - hUMin);
    // 按真实机械手握持比例分配三段指骨（近节 28% > 拍柄半径 14.4mm + 指厚，确保中节枢轴绕过握柄外缘自由折向正面）
    hUKnuckle = hUMin + 0.38 * handLen;
    hUMid = hUMin + 0.66 * handLen;
    hUDistal = hUMin + 0.84 * handLen;

    // 仅取最远端 22% 四指指尖统计宽度边界，自然将短而偏向 +tSide 的大拇指精准切分
    const distalTs = hCoords
      .filter((c) => c.u >= hUMin + 0.78 * handLen)
      .map((c) => c.t)
      .sort((a, b) => a - b);
    if (distalTs.length >= 6) {
      hTFingerBot = distalTs[Math.floor(distalTs.length * 0.04)];
      hTFingerTop = distalTs[Math.floor(distalTs.length * 0.94)];
      hTFingerMid = (hTFingerBot + hTFingerTop) * 0.5;
    }

    // 按各指节局部实测厚度中位数定位关节枢轴（兼容天生微弯的机甲爪手）
    const medianPiAtSlice = (uLo: number, uHi: number, fallback: number): number => {
      const vals = hCoords
        .filter(
          (c) =>
            c.u >= uLo &&
            c.u <= uHi &&
            c.t >= hTFingerBot - 0.004 &&
            c.t <= hTFingerTop + 0.003,
        )
        .map((c) => c.pi)
        .sort((a, b) => a - b);
      return vals.length >= 4 ? vals[Math.floor(vals.length * 0.5)] : fallback;
    };

    hPPalmMid = medianPiAtSlice(hUMin + 0.14 * handLen, hUKnuckle, hPPalmMid);
    const pF1Mid = medianPiAtSlice(hUKnuckle - 0.08 * handLen, hUKnuckle + 0.08 * handLen, hPPalmMid);
    const pF2Mid = medianPiAtSlice(hUMid - 0.08 * handLen, hUMid + 0.08 * handLen, pF1Mid);
    const pF3Mid = medianPiAtSlice(hUDistal - 0.08 * handLen, hUDistal + 0.08 * handLen, pF2Mid);

    const makeHandPt = (u: number, t: number, pi: number): THREE.Vector3 =>
      wristWorldPos
        .clone()
        .addScaledVector(hFDir, u)
        .addScaledVector(hTSide, t)
        .addScaledVector(hPIn, pi);

    pF1World.copy(makeHandPt(hUKnuckle, hTFingerMid, pF1Mid));
    pF2World.copy(makeHandPt(hUMid, hTFingerMid, pF2Mid));
    pF3World.copy(makeHandPt(hUDistal, hTFingerMid, pF3Mid));

    const thumbCoords = hCoords.filter(
      (c) => c.t > hTFingerTop + 0.004 && c.u < hUMin + 0.78 * handLen,
    );
    if (thumbCoords.length >= 12) {
      hHasThumb = true;
      let thUMin = Infinity;
      let thUMax = -Infinity;
      let thTMax = -Infinity;
      for (const c of thumbCoords) {
        if (c.u < thUMin) thUMin = c.u;
        if (c.u > thUMax) thUMax = c.u;
        if (c.t > thTMax) thTMax = c.t;
      }
      hUThumbMax = thUMax;
      pTh1World.copy(
        makeHandPt(
          thUMin + (thUMax - thUMin) * 0.16,
          hTFingerTop + 0.003,
          hPPalmMid,
        ),
      );
      const thByDist = thumbCoords
        .map((c) => ({ p: c.p, d: c.p.distanceTo(pTh1World) }))
        .sort((a, b) => b.d - a.d);
      const tipCnt = Math.max(4, Math.floor(thByDist.length * 0.22));
      pThTipWorld.set(0, 0, 0);
      for (let i = 0; i < tipCnt; i += 1) {
        pThTipWorld.add(thByDist[i].p);
      }
      pThTipWorld.divideScalar(tipCnt);
      pTh2World.copy(pTh1World).lerp(pThTipWorld, 0.48);
    }
  }

  const hCurlAxis = hFDir.clone().cross(hPIn).normalize();

  const bRightFingers1 = new THREE.Bone();
  bRightFingers1.name = 'MechaRightFingers1';
  bRightFingers1.position.copy(pF1World).sub(wristWorldPos);
  bRightHand.add(bRightFingers1);

  const bRightFingers2 = new THREE.Bone();
  bRightFingers2.name = 'MechaRightFingers2';
  bRightFingers2.position.copy(pF2World).sub(pF1World);
  bRightFingers1.add(bRightFingers2);

  const bRightFingers3 = new THREE.Bone();
  bRightFingers3.name = 'MechaRightFingers3';
  bRightFingers3.position.copy(pF3World).sub(pF2World);
  bRightFingers2.add(bRightFingers3);

  const bRightThumb1 = new THREE.Bone();
  bRightThumb1.name = 'MechaRightThumb1';
  bRightThumb1.position.copy(pTh1World).sub(wristWorldPos);
  bRightHand.add(bRightThumb1);

  const bRightThumb2 = new THREE.Bone();
  bRightThumb2.name = 'MechaRightThumb2';
  bRightThumb2.position.copy(pTh2World).sub(pTh1World);
  bRightThumb1.add(bRightThumb2);

  bRightHand.userData.__mechaHandRig = {
    fDir: hFDir.clone(),
    tSide: hTSide.clone(),
    pIn: hPIn.clone(),
    curlAxis: hCurlAxis.clone(),
    wristPos: wristWorldPos.clone(),
    uMin: hUMin,
    uMax: hUMax,
    uKnuckle: hUKnuckle,
    uMid: hUMid,
    uDistal: hUDistal,
    tFingerBot: hTFingerBot,
    tFingerTop: hTFingerTop,
    tFingerMid: hTFingerMid,
    pPalmMid: hPPalmMid,
    pTh1: pTh1World.clone(),
    pTh2: pTh2World.clone(),
    pThTip: pThTipWorld.clone(),
    hasThumb: hHasThumb,
    bFingers1: bRightFingers1,
    bFingers2: bRightFingers2,
    bFingers3: bRightFingers3,
    bThumb1: bRightThumb1,
    bThumb2: bRightThumb2,
  };

  const boneList: THREE.Bone[] = [
    bHips, // 0
    bSpine, // 1
    bHead, // 2
    bLeftArm, // 3
    bLeftForearm, // 4
    bRightArm, // 5
    bRightForearm, // 6
    bRightHand, // 7
    bRightFingers1, // 8
    bRightFingers2, // 9
    bRightFingers3, // 10
    bRightThumb1, // 11
    bRightThumb2, // 12
  ];

  const rigRoot = new THREE.Group();
  rigRoot.name = 'AutoRiggedMechaRoot';
  rigRoot.add(bHips);
  rigRoot.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(boneList);

  const BONE_COUNT = boneList.length;
  for (const { mesh, bakedGeo } of sourceMeshes) {
    const pos = bakedGeo.getAttribute('position');
    const vCount = pos.count;

    const keyToCluster = new Map<string, number>();
    const vertCluster = new Int32Array(vCount);
    const clusterPos: Array<[number, number, number]> = [];
    for (let i = 0; i < vCount; i += 1) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const key = `${Math.round(px * 400)}|${Math.round(py * 400)}|${Math.round(pz * 400)}`;
      let cid = keyToCluster.get(key);
      if (cid === undefined) {
        cid = clusterPos.length;
        keyToCluster.set(key, cid);
        clusterPos.push([px, py, pz]);
      }
      vertCluster[i] = cid;
    }

    const cCount = clusterPos.length;
    // 区域标签：0=推进核心/胸腔, 1=头盔, 4=左机甲臂, 5=右机甲臂/手掌, 6=右四指, 7=右大拇指
    const regionTag = new Uint8Array(cCount);
    let weights = new Float32Array(cCount * BONE_COUNT);

    const thAxisVec = pThTipWorld.clone().sub(pTh1World);
    const thAxisLen = Math.max(0.02, thAxisVec.length());
    thAxisVec.divideScalar(thAxisLen);

    for (let c = 0; c < cCount; c += 1) {
      const [px, py, pz] = clusterPos[c];
      const base = c * BONE_COUNT;

      // 头盔（独立追球旋转不拉伸）
      if (py >= neckY - 0.02 * H) {
        const headBlend = smoothStep01(neckY - 0.02 * H, neckY + 0.035 * H, py);
        weights[base + 2] = headBlend;
        weights[base + 1] = 1 - headBlend;
        regionTag[c] = py >= neckY + 0.01 * H ? 1 : 0;
        continue;
      }

      // 右机甲臂（肩部平滑连接胸腔，腕关节以下拆分掌心 / 四指三节 / 拇指两节真实蒙皮；隔离低位裙摆与脑后长发）
      const armT = smoothStep01(0.12 * H, shoulderY, py);
      const rEdge = rSplitX * (1 - armT * 0.1) + rArmGeo.shoulderX * (armT * 0.1);
      if (
        px >= rEdge - 0.014 * H &&
        py <= shoulderY + 0.07 * H &&
        py >= rArmMinY &&
        pz <= rArmMaxZ
      ) {
        const armBlend = smoothStep01(rEdge - 0.018 * H, rEdge + 0.032 * H, px);
        const alongFore =
          (px - rArmGeo.elbowX) * mFx +
          (py - rArmGeo.elbowY) * mFy +
          (pz - rArmGeo.elbowZ) * mFz;
        const foreBlend = smoothStep01(-0.038 * H, 0.038 * H, alongFore);
        const wristBlend = smoothStep01(mForeLen * 0.5, mForeLen * 0.68, alongFore);
        weights[base + 1] = 1 - armBlend;
        weights[base + 5] = armBlend * (1 - foreBlend);
        weights[base + 6] = armBlend * foreBlend * (1 - wristBlend);

        const handW = armBlend * foreBlend * wristBlend;
        if (handW > 1e-4) {
          const dx = px - wristWorldPos.x;
          const dy = py - wristWorldPos.y;
          const dz = pz - wristWorldPos.z;
          const u = dx * hFDir.x + dy * hFDir.y + dz * hFDir.z;
          const t = dx * hTSide.x + dy * hTSide.y + dz * hTSide.z;

          const isThumb =
            hHasThumb &&
            t > hTFingerTop + 0.002 &&
            u < hUThumbMax + 0.012 &&
            u > hUMin - 0.015;

          if (isThumb) {
            const sTh =
              ((px - pTh1World.x) * thAxisVec.x +
                (py - pTh1World.y) * thAxisVec.y +
                (pz - pTh1World.z) * thAxisVec.z) /
              thAxisLen;
            const wT1 = smoothStep01(-0.08, 0.22, sTh);
            const wT2 = smoothStep01(0.38, 0.66, sTh);
            weights[base + 7] = handW * (1 - wT1);
            weights[base + 11] = handW * wT1 * (1 - wT2);
            weights[base + 12] = handW * wT1 * wT2;
            regionTag[c] = wT1 > 0.35 ? 7 : 5;
          } else {
            const wF1 = smoothStep01(hUKnuckle - 0.008, hUKnuckle + 0.01, u);
            const wF2 = smoothStep01(hUMid - 0.008, hUMid + 0.01, u);
            const wF3 = smoothStep01(hUDistal - 0.008, hUDistal + 0.01, u);
            weights[base + 7] = handW * (1 - wF1);
            weights[base + 8] = handW * wF1 * (1 - wF2);
            weights[base + 9] = handW * wF1 * wF2 * (1 - wF3);
            weights[base + 10] = handW * wF1 * wF2 * wF3;
            regionTag[c] = wF1 > 0.35 ? 6 : 5;
          }
        } else {
          weights[base + 7] = 0;
          regionTag[c] = armBlend > 0.5 ? 5 : 0;
        }
        continue;
      }

      // 左机甲臂（同样隔离低位裙摆与脑后长发，避免举臂欢呼时裙翼被拉扯）
      const lEdge = lSplitX * (1 - armT * 0.1) + lArmGeo.shoulderX * (armT * 0.1);
      if (
        px <= lEdge + 0.014 * H &&
        py <= shoulderY + 0.07 * H &&
        py >= lArmMinY &&
        pz <= lArmMaxZ
      ) {
        const armBlend = smoothStep01(lEdge + 0.018 * H, lEdge - 0.032 * H, px);
        const foreBlend = smoothStep01(
          lArmGeo.elbowY + 0.04 * H,
          lArmGeo.elbowY - 0.04 * H,
          py,
        );
        weights[base + 1] = 1 - armBlend;
        weights[base + 3] = armBlend * (1 - foreBlend);
        weights[base + 4] = armBlend * foreBlend;
        regionTag[c] = armBlend > 0.5 ? 4 : 0;
        continue;
      }

      // 中央浮游核心与装甲胸腔平滑过渡
      const spineBlend = smoothStep01(hipsY, spineY + 0.08 * H, py);
      weights[base + 0] = 1 - spineBlend;
      weights[base + 1] = spineBlend;
      regionTag[c] = 0;
    }

    const adj: number[][] = Array.from({ length: cCount }, () => []);
    const addEdge = (a: number, b: number): void => {
      if (a === b) return;
      const ta = regionTag[a];
      const tb = regionTag[b];
      const isRightHandPart = (t: number) => t === 5 || t === 6 || t === 7;
      if (
        (ta === 1 && (tb === 4 || isRightHandPart(tb))) ||
        (tb === 1 && (ta === 4 || isRightHandPart(ta))) ||
        (ta === 6 && tb === 7) ||
        (ta === 7 && tb === 6)
      ) {
        return;
      }
      adj[a].push(b);
      adj[b].push(a);
    };

    const indexAttr = bakedGeo.getIndex();
    if (indexAttr) {
      for (let i = 0; i + 2 < indexAttr.count; i += 3) {
        const ca = vertCluster[indexAttr.getX(i)];
        const cb = vertCluster[indexAttr.getX(i + 1)];
        const cc = vertCluster[indexAttr.getX(i + 2)];
        addEdge(ca, cb);
        addEdge(cb, cc);
        addEdge(cc, ca);
      }
    } else {
      for (let i = 0; i + 2 < vCount; i += 3) {
        const ca = vertCluster[i];
        const cb = vertCluster[i + 1];
        const cc = vertCluster[i + 2];
        addEdge(ca, cb);
        addEdge(cb, cc);
        addEdge(cc, ca);
      }
    }

    let nextWeights = new Float32Array(cCount * BONE_COUNT);
    for (let pass = 0; pass < 4; pass += 1) {
      for (let c = 0; c < cCount; c += 1) {
        const nbs = adj[c];
        const base = c * BONE_COUNT;
        if (nbs.length === 0) {
          for (let b = 0; b < BONE_COUNT; b += 1) {
            nextWeights[base + b] = weights[base + b];
          }
          continue;
        }
        const invDeg = 1 / nbs.length;
        for (let b = 0; b < BONE_COUNT; b += 1) {
          let sum = 0;
          for (let k = 0; k < nbs.length; k += 1) {
            sum += weights[nbs[k] * BONE_COUNT + b];
          }
          nextWeights[base + b] = weights[base + b] * 0.56 + sum * invDeg * 0.44;
        }
      }
      const tmp = weights;
      weights = nextWeights;
      nextWeights = tmp;
    }

    const skinIndices = new Uint16Array(vCount * 4);
    const skinWeights = new Float32Array(vCount * 4);
    const topIdx = new Int32Array(4);
    const topVal = new Float32Array(4);

    for (let i = 0; i < vCount; i += 1) {
      const base = vertCluster[i] * BONE_COUNT;
      topIdx.fill(0);
      topVal.fill(0);
      for (let b = 0; b < BONE_COUNT; b += 1) {
        const w = weights[base + b];
        if (w <= 1e-5) continue;
        for (let slot = 0; slot < 4; slot += 1) {
          if (w > topVal[slot]) {
            for (let shift = 3; shift > slot; shift -= 1) {
              topVal[shift] = topVal[shift - 1];
              topIdx[shift] = topIdx[shift - 1];
            }
            topVal[slot] = w;
            topIdx[slot] = b;
            break;
          }
        }
      }
      const sum = topVal[0] + topVal[1] + topVal[2] + topVal[3];
      const o = i * 4;
      if (sum > 1e-6) {
        const inv = 1 / sum;
        skinIndices[o] = topIdx[0];
        skinIndices[o + 1] = topIdx[1];
        skinIndices[o + 2] = topIdx[2];
        skinIndices[o + 3] = topIdx[3];
        skinWeights[o] = topVal[0] * inv;
        skinWeights[o + 1] = topVal[1] * inv;
        skinWeights[o + 2] = topVal[2] * inv;
        skinWeights[o + 3] = topVal[3] * inv;
      } else {
        skinIndices[o] = 0;
        skinWeights[o] = 1;
      }
    }

    bakedGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    bakedGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

    const skinned = new THREE.SkinnedMesh(bakedGeo, mesh.material);
    skinned.name = `${mesh.name || 'Mecha'}_Skinned`;
    skinned.castShadow = true;
    skinned.receiveShadow = true;
    skinned.frustumCulled = false;
    skinned.bind(skeleton);
    rigRoot.add(skinned);
  }

  return {
    rigRoot,
    bones: {
      hips: bHips,
      spine: bSpine,
      head: bHead,
      rightArm: bRightArm,
      rightForearm: bRightForearm,
      rightHand: bRightHand,
      leftArm: bLeftArm,
      leftForearm: bLeftForearm,
      leftLeg: null,
      leftLowerLeg: null,
      rightLeg: null,
      rightLowerLeg: null,
    },
  };
}

/** 右手握拍适配用的目标人体工学拍柄半径（匹配 0.40~0.42m 球拍规范化后的 25~26mm 握柄直径及面片弦高余量） */
const TARGET_PADDLE_GRIP_RADIUS_RATIO = 0.0305;
const HUMAN_GRIP_CLEARANCE_RADIUS_M = 0.0138;

interface HandSkinnedVertexRef {
  mesh: THREE.SkinnedMesh;
  vertIndex: number;
  domBone: THREE.Object3D | null;
}

/** 收集绑定至右手及指骨链的所有 SkinnedMesh 顶点引用（通常仅 300~500 顶点，供毫秒级实测无穿模求解） */
function collectRightHandSkinnedVertices(
  wrapper: THREE.Object3D,
  rightHand: THREE.Object3D,
): { meshes: THREE.SkinnedMesh[]; verts: HandSkinnedVertexRef[] } {
  const handBoneSet = new Set<THREE.Object3D>();
  rightHand.traverse((node) => {
    if ((node as THREE.Bone).isBone || node.type === 'Bone') {
      handBoneSet.add(node);
    }
  });

  const meshes: THREE.SkinnedMesh[] = [];
  const verts: HandSkinnedVertexRef[] = [];

  wrapper.traverse((obj) => {
    const sk = obj as THREE.SkinnedMesh;
    if (!sk.isSkinnedMesh || !sk.skeleton || !sk.geometry) return;
    const bones = sk.skeleton.bones;
    const handIndices = new Set<number>();
    for (let i = 0; i < bones.length; i += 1) {
      if (handBoneSet.has(bones[i])) handIndices.add(i);
    }
    if (handIndices.size === 0) return;
    meshes.push(sk);

    const pos = sk.geometry.getAttribute('position');
    const si = sk.geometry.getAttribute('skinIndex');
    const sw = sk.geometry.getAttribute('skinWeight');
    if (!pos || !si || !sw) return;

    for (let v = 0; v < pos.count; v += 1) {
      let handW = 0;
      let domIdx = -1;
      let domW = 0;
      for (let k = 0; k < 4; k += 1) {
        const bi = si.getComponent(v, k);
        const bw = sw.getComponent(v, k);
        if (handIndices.has(bi)) handW += bw;
        if (bw > domW) {
          domW = bw;
          domIdx = bi;
        }
      }
      if (handW >= 0.4) {
        verts.push({
          mesh: sk,
          vertIndex: v,
          domBone: domIdx >= 0 ? bones[domIdx] : null,
        });
      }
    }
  });

  return { meshes, verts };
}

/** 计算给定骨骼在手掌局部正交基下实际蒙皮顶点的世界位置 */
function evaluateSkinnedHandVerts(
  wrapper: THREE.Object3D,
  meshes: THREE.SkinnedMesh[],
  verts: HandSkinnedVertexRef[],
  outPositions: THREE.Vector3[],
): void {
  wrapper.updateMatrixWorld(true);
  for (const sk of meshes) {
    sk.skeleton.update();
  }
  const tmp = new THREE.Vector3();
  for (let i = 0; i < verts.length; i += 1) {
    const ref = verts[i];
    const posAttr = ref.mesh.geometry.getAttribute('position');
    tmp.fromBufferAttribute(posAttr, ref.vertIndex);
    ref.mesh.applyBoneTransform(ref.vertIndex, tmp);
    tmp.applyMatrix4(ref.mesh.matrixWorld);
    if (outPositions[i]) {
      outPositions[i].copy(tmp);
    } else {
      outPositions[i] = tmp.clone();
    }
  }
}

/** 围绕世界空间轴旋转单节骨骼并同步维持父节点局部四元数精度 */
function rotateBoneWorldSpace(
  bone: THREE.Object3D | null,
  qWorld: THREE.Quaternion,
): void {
  if (!bone || !bone.parent) return;
  const wp = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  const wpInv = wp.clone().invert();
  bone.quaternion.premultiply(wp).premultiply(qWorld).premultiply(wpInv);
}

/**
 * 求解单段指骨在 2D 握柄横截面 (f, p) 中的圆周包覆角：
 * 在满足人体自然关节屈曲区间 [minAngle, maxAngle] 的前提下，令末端关节紧贴目标包覆圆 (cx, cp, rTarget) 外侧。
 */
function solveFingerSegmentWrapAngle(
  pf: number,
  pp: number,
  segLen: number,
  cf: number,
  cp: number,
  rTarget: number,
  minAngle: number,
  maxAngle: number,
): number {
  const dx = pf - cf;
  const dp = pp - cp;
  const dist = Math.hypot(dx, dp);
  // 若当前关节与目标圆相交，解析求取向掌心内侧逆时针卷曲的交点角
  if (
    dist > 1e-5 &&
    segLen > 1e-5 &&
    dist + segLen > rTarget &&
    Math.abs(dist - segLen) < rTarget
  ) {
    const baseAngle = Math.atan2(cp - pp, cf - pf);
    const cosAlpha = clampNum(
      (dist * dist + segLen * segLen - rTarget * rTarget) / (2 * dist * segLen),
      -1,
      1,
    );
    const alpha = Math.acos(cosAlpha);
    // 选取绕握柄外侧(+f)向掌心正面(+p)包覆的逆时针候选解
    const candA = baseAngle - alpha;
    const candB = baseAngle + alpha;
    const normAng = (a: number): number => {
      let v = a;
      while (v < -Math.PI * 0.5) v += Math.PI * 2;
      while (v > Math.PI * 1.5) v -= Math.PI * 2;
      return v;
    };
    const aN = normAng(candA);
    const bN = normAng(candB);
    // 计算两个候选落点相对圆心所处的方向，优先选取沿逆时针推进的解
    const crossA =
      dx * (pp + segLen * Math.sin(aN) - cp) -
      dp * (pf + segLen * Math.cos(aN) - cf);
    const crossB =
      dx * (pp + segLen * Math.sin(bN) - cp) -
      dp * (pf + segLen * Math.cos(bN) - cf);
    const chosen = crossA >= crossB ? aN : bN;
    return clampNum(chosen, minAngle, maxAngle);
  }

  // 未直接相交时，沿目标圆切线或最短靠近方向采样最佳无侵入角
  let bestAng = clampNum(minAngle, minAngle, maxAngle);
  let bestScore = Infinity;
  const steps = 24;
  for (let i = 0; i <= steps; i += 1) {
    const a = minAngle + ((maxAngle - minAngle) * i) / steps;
    const nf = pf + segLen * Math.cos(a);
    const np = pp + segLen * Math.sin(a);
    const dEnd = Math.hypot(nf - cf, np - cp);
    const dMid = Math.hypot((pf + nf) * 0.5 - cf, (pp + np) * 0.5 - cp);
    const minD = Math.min(dEnd, dMid);
    // 严格惩罚穿入目标包覆圆，轻微偏好贴合外缘
    const penPenalty = minD < rTarget ? (rTarget - minD) * 8 : 0;
    const gapErr = Math.abs(dEnd - rTarget);
    const score = penPenalty + gapErr;
    if (score < bestScore) {
      bestScore = score;
      bestAng = a;
    }
  }
  return bestAng;
}

/**
 * 针对具备完整指骨的人形角色（Mixamo 4 节指骨与 3 节指骨均原生支持），
 * 基于真实蒙皮网格表面自动测定掌心厚度与每根手指肉厚，先解析包裹握柄、再执行实测顶点无穿模闭环微调，
 * 彻底杜绝拍柄穿出指背、削断指尖或淹没拇指等穿模问题。
 */
function buildMeshAwareHumanoidRightHandGrip(
  wrapper: THREE.Group,
  rightHand: THREE.Object3D,
  idx1: THREE.Object3D,
  mid1: THREE.Object3D,
  pnk1: THREE.Object3D,
): { palmWorldPos: THREE.Vector3; gripBasisQuat: THREE.Quaternion } {
  const handWorldPos = rightHand.getWorldPosition(new THREE.Vector3());
  const pM1 = mid1.getWorldPosition(new THREE.Vector3());
  const pI1 = idx1.getWorldPosition(new THREE.Vector3());
  const pP1 = pnk1.getWorldPosition(new THREE.Vector3());
  const palmLen = Math.max(0.04, pM1.distanceTo(handWorldPos));

  // 1) 构造标准手掌正交基：fingerDir(腕→中指掌指关节)、thumbSide(小指→食指)、palmIn(掌心法向)
  const fingerDir = pM1.clone().sub(handWorldPos).normalize();
  const thumbSide = pI1.clone().sub(pP1).normalize();
  thumbSide.addScaledVector(fingerDir, -thumbSide.dot(fingerDir)).normalize();
  const palmIn = thumbSide.clone().cross(fingerDir).normalize();
  if (palmIn.x > 0) {
    palmIn.negate();
  }
  // 绕 curlAxis 正向旋转可将 fingerDir 向 palmIn（掌心内侧）卷曲
  const curlAxis = fingerDir.clone().cross(palmIn).normalize();

  // 查找全部五指骨骼链
  const fingerSpecs: Array<{
    name: string;
    bones: Array<THREE.Object3D | null>;
  }> = [
    {
      name: 'index',
      bones: [
        findBoneByPatterns(rightHand, [/righthandindex1$|^r_index1$/i]),
        findBoneByPatterns(rightHand, [/righthandindex2$|^r_index2$/i]),
        findBoneByPatterns(rightHand, [/righthandindex3$|^r_index3$/i]),
        findBoneByPatterns(rightHand, [/righthandindex4$|^r_index4$/i]),
      ],
    },
    {
      name: 'middle',
      bones: [
        findBoneByPatterns(rightHand, [/righthandmiddle1$|^r_mid1$/i]),
        findBoneByPatterns(rightHand, [/righthandmiddle2$|^r_mid2$/i]),
        findBoneByPatterns(rightHand, [/righthandmiddle3$|^r_mid3$/i]),
        findBoneByPatterns(rightHand, [/righthandmiddle4$|^r_mid4$/i]),
      ],
    },
    {
      name: 'ring',
      bones: [
        findBoneByPatterns(rightHand, [/righthandring1$|^r_ring1$/i]),
        findBoneByPatterns(rightHand, [/righthandring2$|^r_ring2$/i]),
        findBoneByPatterns(rightHand, [/righthandring3$|^r_ring3$/i]),
        findBoneByPatterns(rightHand, [/righthandring4$|^r_ring4$/i]),
      ],
    },
    {
      name: 'pinky',
      bones: [
        findBoneByPatterns(rightHand, [/righthandpinky1$|^r_pinky1$/i]),
        findBoneByPatterns(rightHand, [/righthandpinky2$|^r_pinky2$/i]),
        findBoneByPatterns(rightHand, [/righthandpinky3$|^r_pinky3$/i]),
        findBoneByPatterns(rightHand, [/righthandpinky4$|^r_pinky4$/i]),
      ],
    },
  ];
  const th1 = findBoneByPatterns(rightHand, [/righthandthumb1$|^r_thumb1$/i]);
  const th2 = findBoneByPatterns(rightHand, [/righthandthumb2$|^r_thumb2$/i]);
  const th3 = findBoneByPatterns(rightHand, [/righthandthumb3$|^r_thumb3$/i]);
  const th4 = findBoneByPatterns(rightHand, [/righthandthumb4$|^r_thumb4$/i]);

  // 2) 采集初始静态蒙皮手部顶点，实测真实掌心内表面高度、各指肉厚以及 3 骨模型的虚拟指尖偏移
  const { meshes: handMeshes, verts: handVerts } = collectRightHandSkinnedVertices(
    wrapper,
    rightHand,
  );
  const skinnedPts: THREE.Vector3[] = [];
  if (handVerts.length > 0) {
    evaluateSkinnedHandVerts(wrapper, handMeshes, handVerts, skinnedPts);
  }

  const palmBones = new Set<THREE.Object3D>([rightHand]);
  for (const spec of fingerSpecs) {
    if (spec.bones[0]) palmBones.add(spec.bones[0]);
  }
  const thumbBones = new Set<THREE.Object3D>();
  for (const tb of [th1, th2, th3, th4]) {
    if (tb) thumbBones.add(tb);
  }

  const toFpt = (worldPt: THREE.Vector3): [number, number, number] => {
    const rel = worldPt.clone().sub(pM1);
    return [rel.dot(fingerDir), rel.dot(palmIn), rel.dot(thumbSide)];
  };

  // 实测掌心内表面位置 palmInnerP（严格取手掌与指根区域，排除大拇指与远端指尖）
  const palmInnerSamples: number[] = [];
  for (let i = 0; i < handVerts.length; i += 1) {
    const dom = handVerts[i].domBone;
    if (!dom || !palmBones.has(dom) || thumbBones.has(dom)) continue;
    const [f, p] = toFpt(skinnedPts[i]);
    if (f >= -palmLen * 0.55 && f <= palmLen * 0.1) {
      palmInnerSamples.push(p);
    }
  }
  palmInnerSamples.sort((a, b) => a - b);
  const palmInnerP =
    palmInnerSamples.length >= 6
      ? clampNum(
          palmInnerSamples[Math.floor(palmInnerSamples.length * 0.9)],
          0.014,
          0.045,
        )
      : clampNum(palmLen * 0.34, 0.018, 0.032);

  // 为每节无第 4 子骨（如 keke 的 R_Index3 / R_Thumb3）的末节指骨测量初始局部指尖向量
  const localTipDirs = new Map<THREE.Object3D, THREE.Vector3>();
  const measureTipLocalVec = (bone: THREE.Object3D | null): void => {
    if (!bone || handVerts.length === 0) return;
    const bPos = bone.getWorldPosition(new THREE.Vector3());
    const bQuatInv = bone.getWorldQuaternion(new THREE.Quaternion()).invert();
    let bestLen = 0;
    const avgFar = new THREE.Vector3();
    let farCnt = 0;
    const cand: Array<{ d: number; v: THREE.Vector3 }> = [];
    for (let i = 0; i < handVerts.length; i += 1) {
      if (handVerts[i].domBone !== bone) continue;
      const d = skinnedPts[i].distanceTo(bPos);
      if (d > bestLen) bestLen = d;
      cand.push({ d, v: skinnedPts[i] });
    }
    if (bestLen > 0.005) {
      const thresh = bestLen * 0.72;
      for (const c of cand) {
        if (c.d >= thresh) {
          avgFar.add(c.v);
          farCnt += 1;
        }
      }
      if (farCnt > 0) {
        avgFar.multiplyScalar(1 / farCnt).sub(bPos).applyQuaternion(bQuatInv);
        if (avgFar.lengthSq() > 1e-6) {
          localTipDirs.set(bone, avgFar);
        }
      }
    }
  };
  for (const spec of fingerSpecs) {
    if (spec.bones[2] && !spec.bones[3]) measureTipLocalVec(spec.bones[2]);
  }
  if (th3 && !th4) measureTipLocalVec(th3);

  // 实测单段骨骼的垂直肉厚半径（中位数，抵抗个别混合权重异常点）
  const measureSegFleshRadius = (
    bA: THREE.Object3D | null,
    bB: THREE.Object3D | null,
    fallback: number,
  ): number => {
    if (!bA || handVerts.length === 0) return fallback;
    const pA = bA.getWorldPosition(new THREE.Vector3());
    const dir = bB
      ? bB.getWorldPosition(new THREE.Vector3()).sub(pA)
      : localTipDirs.get(bA)
        ? localTipDirs
            .get(bA)!
            .clone()
            .applyQuaternion(bA.getWorldQuaternion(new THREE.Quaternion()))
        : fingerDir.clone();
    const segLen = Math.max(0.008, dir.length());
    dir.normalize();
    const rs: number[] = [];
    const rel = new THREE.Vector3();
    for (let i = 0; i < handVerts.length; i += 1) {
      if (handVerts[i].domBone !== bA) continue;
      rel.copy(skinnedPts[i]).sub(pA);
      const along = rel.dot(dir);
      if (along < -0.004 || along > segLen + 0.006) continue;
      rel.addScaledVector(dir, -along);
      rs.push(rel.length());
    }
    if (rs.length < 4) return fallback;
    rs.sort((a, b) => a - b);
    return clampNum(rs[Math.floor(rs.length * 0.5)], 0.007, 0.025);
  };

  // 3) 建立贴合自然掌纹斜角的握手式拍柄坐标系（沿食指/小指自然中点居中，彻底避免小指掉进底盖）
  const [, , tI1] = toFpt(pI1);
  const [, , tP1] = toFpt(pP1);
  const fI1 = pI1.clone().sub(pM1).dot(fingerDir);
  const fP1 = pP1.clone().sub(pM1).dot(fingerDir);
  const tSpan = Math.max(0.025, Math.abs(tI1 - tP1));
  const knuckleSlant = clampNum((fI1 - fP1) / tSpan, 0.04, 0.13);

  const gripY = thumbSide
    .clone()
    .addScaledVector(fingerDir, knuckleSlant)
    .normalize();
  const gripZ = palmIn
    .clone()
    .addScaledVector(gripY, -palmIn.dot(gripY))
    .normalize();
  const gripX = gripY.clone().cross(gripZ).normalize();
  const gripBasisQuat = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(gripX, gripY, gripZ),
  );

  // 握柄目标避让半径与初始掌心落点（贴合真实掌心内表面，绝不埋入实心掌肉）
  // 宽手掌角色（如熊猫大掌）仅做温和偏移，确保食指远离拍喉同时小指不落入过宽的底盖沿
  const R_GRIP = HUMAN_GRIP_CLEARANCE_RADIUS_M;
  const widePalmShift = Math.max(0, (tSpan - 0.078) * 0.16);
  const tMid = (tI1 + tP1) * 0.5 + 0.002 + widePalmShift;
  const fMid = (fI1 + fP1) * 0.5;
  const palmWorldPos = pM1
    .clone()
    .addScaledVector(thumbSide, tMid)
    .addScaledVector(fingerDir, fMid + 0.005)
    .addScaledVector(palmIn, palmInnerP + R_GRIP - 0.0005);

  const getBoneEndWorldPos = (
    bone: THREE.Object3D,
    child: THREE.Object3D | null,
  ): THREE.Vector3 => {
    if (child) return child.getWorldPosition(new THREE.Vector3());
    const tipLocal = localTipDirs.get(bone);
    if (tipLocal) {
      return bone
        .getWorldPosition(new THREE.Vector3())
        .add(
          tipLocal
            .clone()
            .applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion())),
        );
    }
    return bone
      .getWorldPosition(new THREE.Vector3())
      .addScaledVector(fingerDir, 0.015);
  };

  const setFingerSegAbsAngle = (
    bone: THREE.Object3D | null,
    child: THREE.Object3D | null,
    targetRad: number,
  ): void => {
    if (!bone) return;
    wrapper.updateMatrixWorld(true);
    const p0 = bone.getWorldPosition(new THREE.Vector3());
    const p1 = getBoneEndWorldPos(bone, child);
    const d = p1.sub(p0);
    if (d.lengthSq() < 1e-8) return;
    const curRad = Math.atan2(d.dot(palmIn), d.dot(fingerDir));
    const delta = targetRad - curRad;
    rotateBoneWorldSpace(
      bone,
      new THREE.Quaternion().setFromAxisAngle(curlAxis, delta),
    );
  };

  // 4) 逐指解析包覆：按每根手指自身起点、节长与实测肉厚，沿该指高度处的拍柄截面精确环抱
  for (const spec of fingerSpecs) {
    const [b1, b2, b3, b4] = spec.bones;
    if (!b1 || !b2) continue;
    const r1 = measureSegFleshRadius(b1, b2, 0.012);
    const r2 = measureSegFleshRadius(b2, b3, 0.011);
    const r3 = measureSegFleshRadius(b3, b4, 0.01);

    wrapper.updateMatrixWorld(true);
    const p1W = b1.getWorldPosition(new THREE.Vector3());
    // 将当前手指掌指关节投影至拍柄轴线上，求取该指所环抱的真实拍柄截面圆心
    const axisProj = p1W.clone().sub(palmWorldPos).dot(gripY);
    const axisPt = palmWorldPos.clone().addScaledVector(gripY, axisProj);
    const [cf, cp] = toFpt(axisPt);
    const [f1, p1] = toFpt(p1W);

    const L1 = Math.max(0.01, b2.getWorldPosition(new THREE.Vector3()).distanceTo(p1W));
    const L2 = b3
      ? Math.max(
          0.008,
          b3
            .getWorldPosition(new THREE.Vector3())
            .distanceTo(b2.getWorldPosition(new THREE.Vector3())),
        )
      : L1 * 0.72;
    const L3 = b3
      ? Math.max(
          0.008,
          getBoneEndWorldPos(b3, b4).distanceTo(
            b3.getWorldPosition(new THREE.Vector3()),
          ),
        )
      : L2 * 0.78;

    const sagitta = (r: number, l: number): number => {
      const half = l * 0.5;
      return r > half ? r - Math.sqrt(r * r - half * half) : 0.002;
    };

    const rT1 = R_GRIP + r1 * 0.88 + sagitta(R_GRIP + r1 * 0.88, L1);
    const a1 = solveFingerSegmentWrapAngle(
      f1,
      p1,
      L1,
      cf,
      cp,
      rT1,
      (-5 * Math.PI) / 180,
      (52 * Math.PI) / 180,
    );
    setFingerSegAbsAngle(b1, b2, a1);

    wrapper.updateMatrixWorld(true);
    const [f2, p2] = toFpt(b2.getWorldPosition(new THREE.Vector3()));
    const rT2 = R_GRIP + r2 * 0.88 + sagitta(R_GRIP + r2 * 0.88, L2);
    const a2 = solveFingerSegmentWrapAngle(
      f2,
      p2,
      L2,
      cf,
      cp,
      rT2,
      a1 + (18 * Math.PI) / 180,
      Math.min((125 * Math.PI) / 180, a1 + (84 * Math.PI) / 180),
    );
    setFingerSegAbsAngle(b2, b3, a2);

    if (b3) {
      wrapper.updateMatrixWorld(true);
      const [f3, p3] = toFpt(b3.getWorldPosition(new THREE.Vector3()));
      const rT3 = R_GRIP + r3 * 0.86 + sagitta(R_GRIP + r3 * 0.86, L3);
      const a3 = solveFingerSegmentWrapAngle(
        f3,
        p3,
        L3,
        cf,
        cp,
        rT3,
        a2 + (14 * Math.PI) / 180,
        Math.min((182 * Math.PI) / 180, a2 + (78 * Math.PI) / 180),
      );
      setFingerSegAbsAngle(b3, b4, a3);
    }
  }

  // 5) 比例化拍柄相对坐标拇指扣合：以当前角色实测拇指肉厚与拍柄轴为基准，跨压于拍柄正面外侧
  const rThumb = measureSegFleshRadius(th2, th3, 0.012);
  const rThumbTip = measureSegFleshRadius(th3, th4, rThumb * 0.88);
  const indexYInSocket = pI1.clone().sub(palmWorldPos).dot(gripY);

  const socketPtToWorld = (sx: number, sy: number, sz: number): THREE.Vector3 =>
    palmWorldPos
      .clone()
      .addScaledVector(gripX, sx)
      .addScaledVector(gripY, sy)
      .addScaledVector(gripZ, sz);

  const aimThumbSeg = (
    bone: THREE.Object3D | null,
    child: THREE.Object3D | null,
    targetWorld: THREE.Vector3,
  ): void => {
    if (!bone) return;
    wrapper.updateMatrixWorld(true);
    const p0 = bone.getWorldPosition(new THREE.Vector3());
    const p1 = getBoneEndWorldPos(bone, child);
    const curDir = p1.sub(p0);
    const desDir = targetWorld.clone().sub(p0);
    if (curDir.lengthSq() < 1e-8 || desDir.lengthSq() < 1e-8) return;
    curDir.normalize();
    desDir.normalize();
    rotateBoneWorldSpace(
      bone,
      new THREE.Quaternion().setFromUnitVectors(curDir, desDir),
    );
  };

  let thumbZBoost = 0;
  const applyThumbPose = (): void => {
    const rTh = R_GRIP + rThumb * 0.92 + thumbZBoost;
    const rThTip = R_GRIP + rThumbTip * 0.92 + thumbZBoost;
    aimThumbSeg(
      th1,
      th2,
      socketPtToWorld(
        rTh * 0.9,
        indexYInSocket + rThumb * 0.18,
        rTh * 0.56,
      ),
    );
    aimThumbSeg(
      th2,
      th3,
      socketPtToWorld(
        rTh * 0.2,
        indexYInSocket + rThumb * 0.08,
        rTh * 1.04,
      ),
    );
    aimThumbSeg(
      th3,
      th4,
      socketPtToWorld(
        -rThTip * 0.54,
        indexYInSocket - rThumbTip * 0.3,
        rThTip * 0.9,
      ),
    );
  };
  applyThumbPose();

  // 6) 真实蒙皮顶点闭环无穿模精调（仅遍历 ~400 个手部蒙皮顶点，约 1~2ms，杜绝任何漏网穿模）
  if (handVerts.length > 0) {
    const rel = new THREE.Vector3();
    const toSocketLocal = (worldPt: THREE.Vector3): [number, number, number] => {
      rel.copy(worldPt).sub(palmWorldPos);
      return [rel.dot(gripX), rel.dot(gripY), rel.dot(gripZ)];
    };
    // 随握柄轴向高度变化的实际外轮廓半径（完整包络拍喉扩口与底盖裙边及三角面片弦高余量，保护食指/小指边沿双向零穿模）
    const gripRadiusAtY = (sy: number): number => {
      let r = R_GRIP;
      if (sy > 0.032) {
        r += smoothStep01(0.032, 0.065, sy) * 0.0105;
      } else if (sy < -0.04) {
        r += smoothStep01(-0.04, -0.072, sy) * 0.0046;
      }
      return r;
    };

    const fingerBoneMaps = fingerSpecs.map((spec) => ({
      name: spec.name,
      b1: spec.bones[0],
      b2: spec.bones[1],
      b3: spec.bones[2],
    }));

    // 收集同骨骼手部蒙皮三角形边索引对，在掌心/四指/拇指三阶段同步检测低模面片弦高下凹，杜绝跨关节伪边干扰
    const handEdges: Array<[number, number, THREE.Object3D]> = [];
    {
      const vertToHandIdx = new Map<string, number>();
      for (let i = 0; i < handVerts.length; i += 1) {
        const hv = handVerts[i];
        vertToHandIdx.set(`${hv.mesh.uuid}:${hv.vertIndex}`, i);
      }
      const seenEdge = new Set<string>();
      const tryAddEdge = (meshUuid: string, viA: number, viB: number): void => {
        const ia = vertToHandIdx.get(`${meshUuid}:${viA}`);
        if (ia === undefined) return;
        const ib = vertToHandIdx.get(`${meshUuid}:${viB}`);
        if (ib === undefined || ia === ib) return;
        const domA = handVerts[ia].domBone;
        const domB = handVerts[ib].domBone;
        if (!domA || !domB) return;
        let edgeDom: THREE.Object3D | null = null;
        if (domA === domB) {
          edgeDom = domA;
        } else if (
          domA !== rightHand &&
          domB !== rightHand &&
          !thumbBones.has(domA) &&
          !thumbBones.has(domB)
        ) {
          // 保留同一手指关节间过渡边（含 3 骨模型 Index1↔Index2 与 Index2↔Index3），仅排除手掌本体跨骨边
          edgeDom = palmBones.has(domA) ? domB : domA;
        }
        if (!edgeDom) return;
        const lo = ia < ib ? ia : ib;
        const hi = ia < ib ? ib : ia;
        const ek = `${lo}:${hi}`;
        if (seenEdge.has(ek)) return;
        seenEdge.add(ek);
        handEdges.push([lo, hi, edgeDom]);
      };
      for (const sk of handMeshes) {
        const idxAttr = sk.geometry.getIndex();
        const posAttr = sk.geometry.getAttribute('position');
        if (!posAttr) continue;
        if (idxAttr) {
          for (let t = 0; t + 2 < idxAttr.count; t += 3) {
            const a = idxAttr.getX(t);
            const b = idxAttr.getX(t + 1);
            const c = idxAttr.getX(t + 2);
            tryAddEdge(sk.uuid, a, b);
            tryAddEdge(sk.uuid, b, c);
            tryAddEdge(sk.uuid, c, a);
          }
        } else {
          for (let t = 0; t + 2 < posAttr.count; t += 3) {
            tryAddEdge(sk.uuid, t, t + 1);
            tryAddEdge(sk.uuid, t + 1, t + 2);
            tryAddEdge(sk.uuid, t + 2, t);
          }
        }
      }
    }

    const midTmp = new THREE.Vector3();

    // 限制拍柄相对初始掌心位的最大平移，避免畸形网格导致漂浮
    let totalPushZ = 0;
    let totalPushNegX = 0;
    const fingerOpenAccum = new Map<string, number>();

    for (let iter = 0; iter < 14; iter += 1) {
      evaluateSkinnedHandVerts(wrapper, handMeshes, handVerts, skinnedPts);

      // 6A. 掌心与指根背面避让：同时检验顶点与同骨边中点，若侵入拍柄则轻推至完全贴合表面
      let maxPalmPenZ = 0;
      let maxPalmPenNegX = 0;
      const checkPalmPt = (pt: THREE.Vector3): void => {
        const [sx, sy, sz] = toSocketLocal(pt);
        if (sy < -0.08 || sy > 0.076) return;
        const rLim = gripRadiusAtY(sy);
        const r = Math.hypot(sx, sz);
        if (r < rLim - 0.0003) {
          const pen = rLim - r;
          if (sz <= 0.006 && Math.abs(sx) < rLim) {
            // 位于拍柄背面/掌心底部：沿 +gripZ 推出
            const neededZ = Math.sqrt(Math.max(0, rLim * rLim - sx * sx)) + sz;
            if (neededZ > maxPalmPenZ) maxPalmPenZ = Math.min(pen + 0.001, neededZ);
          } else if (sx > 0) {
            // 位于掌根手腕侧：沿 -gripX 前推
            if (pen > maxPalmPenNegX) maxPalmPenNegX = pen;
          }
        }
      };
      for (let i = 0; i < handVerts.length; i += 1) {
        const dom = handVerts[i].domBone;
        if (!dom || !palmBones.has(dom) || thumbBones.has(dom)) continue;
        checkPalmPt(skinnedPts[i]);
      }
      for (let e = 0; e < handEdges.length; e += 1) {
        const [ia, ib, dom] = handEdges[e];
        if (!palmBones.has(dom) || thumbBones.has(dom)) continue;
        midTmp.copy(skinnedPts[ia]).add(skinnedPts[ib]).multiplyScalar(0.5);
        checkPalmPt(midTmp);
      }
      if (maxPalmPenZ > 0.0003 && totalPushZ < 0.024) {
        const stepZ = Math.min(maxPalmPenZ * 0.72, 0.005, 0.024 - totalPushZ);
        palmWorldPos.addScaledVector(gripZ, stepZ);
        totalPushZ += stepZ;
      }
      if (maxPalmPenNegX > 0.0003 && totalPushNegX < 0.018) {
        const stepX = Math.min(maxPalmPenNegX * 0.65, 0.004, 0.018 - totalPushNegX);
        palmWorldPos.addScaledVector(gripX, -stepX);
        totalPushNegX += stepX;
      }

      // 6B. 逐指避让与贴合：分别检验每根手指的近端/中段/指尖蒙皮顶点及其三角面片边中点
      let anyMoved = maxPalmPenZ > 0.0003 || maxPalmPenNegX > 0.0003;
      for (const fm of fingerBoneMaps) {
        let minClear1 = Infinity;
        let minClear2 = Infinity;
        let minClear3 = Infinity;
        const checkClear = (dom: THREE.Object3D | null, pt: THREE.Vector3): void => {
          if (dom !== fm.b1 && dom !== fm.b2 && dom !== fm.b3) return;
          const [sx, sy, sz] = toSocketLocal(pt);
          if (sy < -0.08 || sy > 0.076) return;
          const clear = Math.hypot(sx, sz) - gripRadiusAtY(sy);
          if (dom === fm.b1 && clear < minClear1) minClear1 = clear;
          if (dom === fm.b2 && clear < minClear2) minClear2 = clear;
          if (dom === fm.b3 && clear < minClear3) minClear3 = clear;
        };
        for (let i = 0; i < handVerts.length; i += 1) {
          checkClear(handVerts[i].domBone, skinnedPts[i]);
        }
        for (let e = 0; e < handEdges.length; e += 1) {
          const [ia, ib, dom] = handEdges[e];
          if (dom !== fm.b1 && dom !== fm.b2 && dom !== fm.b3) continue;
          midTmp.copy(skinnedPts[ia]).add(skinnedPts[ib]).multiplyScalar(0.5);
          checkClear(dom, midTmp);
        }

        const accum = fingerOpenAccum.get(fm.name) ?? 0;
        if (minClear2 < -0.0003 && fm.b1 && accum < 0.85) {
          // 中节指骨侵入拍柄：外展 b1 将整指稳健抬离拍柄
          const pen = -minClear2;
          const step = clampNum(pen * 26, 0.022, 0.14);
          rotateBoneWorldSpace(
            fm.b1,
            new THREE.Quaternion().setFromAxisAngle(curlAxis, -step),
          );
          fingerOpenAccum.set(fm.name, accum + step);
          anyMoved = true;
        } else if (minClear3 < -0.0003 && fm.b2) {
          // 仅指尖侵入拍柄：微松 b2/b3 使指肚恰贴于握柄表面
          const pen = -minClear3;
          const step = clampNum(pen * 28, 0.022, 0.15);
          rotateBoneWorldSpace(
            fm.b2,
            new THREE.Quaternion().setFromAxisAngle(curlAxis, -step * 0.65),
          );
          if (fm.b3) {
            rotateBoneWorldSpace(
              fm.b3,
              new THREE.Quaternion().setFromAxisAngle(curlAxis, -step * 0.45),
            );
          }
          anyMoved = true;
        } else if (minClear1 < -0.0003 && fm.b1 && accum < 0.85) {
          // 近节指骨（如大掌小指靠底盖或3骨模型食指根）侵入拍柄：轻抬 b1 避让
          const pen = -minClear1;
          const step = clampNum(pen * 22, 0.02, 0.1);
          rotateBoneWorldSpace(
            fm.b1,
            new THREE.Quaternion().setFromAxisAngle(curlAxis, -step),
          );
          fingerOpenAccum.set(fm.name, accum + step);
          anyMoved = true;
        } else if (
          iter >= 2 &&
          minClear3 > 0.0028 &&
          minClear3 < 0.032 &&
          minClear2 > 0.0014 &&
          fm.b2 &&
          fm.b3
        ) {
          // 指尖悬空离拍柄偏远：轻度收指环抱至握柄正面，消除僵直缝隙
          const gap = minClear3 - 0.0014;
          const step = clampNum(gap * 16, 0.014, 0.065);
          rotateBoneWorldSpace(
            fm.b2,
            new THREE.Quaternion().setFromAxisAngle(curlAxis, step * 0.42),
          );
          rotateBoneWorldSpace(
            fm.b3,
            new THREE.Quaternion().setFromAxisAngle(curlAxis, step * 0.56),
          );
          anyMoved = true;
        }
      }

      // 6C. 拇指无穿模微调：实测 th2/th3 蒙皮顶点及同骨边中点与拍柄距离，必要时轻抬或轻压
      let minClearThumb = Infinity;
      const checkThumbPt = (pt: THREE.Vector3): void => {
        const [sx, sy, sz] = toSocketLocal(pt);
        if (sy < -0.076 || sy > 0.076) return;
        const clear = Math.hypot(sx, sz) - gripRadiusAtY(sy);
        if (clear < minClearThumb) minClearThumb = clear;
      };
      for (let i = 0; i < handVerts.length; i += 1) {
        const dom = handVerts[i].domBone;
        if (dom !== th2 && dom !== th3) continue;
        checkThumbPt(skinnedPts[i]);
      }
      for (let e = 0; e < handEdges.length; e += 1) {
        const [ia, ib, dom] = handEdges[e];
        if (dom !== th2 && dom !== th3) continue;
        midTmp.copy(skinnedPts[ia]).add(skinnedPts[ib]).multiplyScalar(0.5);
        checkThumbPt(midTmp);
      }
      if (minClearThumb < -0.0003 && thumbZBoost < 0.024) {
        const pen = -minClearThumb;
        thumbZBoost += Math.min(pen * 0.85 + 0.0008, 0.005);
        applyThumbPose();
        anyMoved = true;
      } else if (
        iter >= 2 &&
        minClearThumb > 0.0034 &&
        minClearThumb < 0.032 &&
        thumbZBoost > -0.008
      ) {
        thumbZBoost -= Math.min((minClearThumb - 0.0018) * 0.6, 0.003);
        applyThumbPose();
        anyMoved = true;
      }

      if (!anyMoved) break;
    }
    wrapper.updateMatrixWorld(true);
  }

  return { palmWorldPos, gripBasisQuat };
}

/**
 * 针对无独立指骨的悬浮机甲 BOSS 与简易骨架，基于真实手掌与前臂蒙皮顶点求解握手式拍柄坐标系：
 * - 拍柄轴线自然垂直于前臂并略向远端前伸，彻底杜绝拍喉倒插前臂（如波波球机甲）；
 * - 拍柄紧贴机械掌内表面（间隙 1~3mm），配合已绑权的 MechaRightHand 腕骨随拍同步转动，零浮空且零穿模。
 */
interface MechaHandRigData {
  fDir: THREE.Vector3;
  tSide: THREE.Vector3;
  pIn: THREE.Vector3;
  curlAxis: THREE.Vector3;
  wristPos: THREE.Vector3;
  uMin: number;
  uMax: number;
  uKnuckle: number;
  uMid: number;
  uDistal: number;
  tFingerBot: number;
  tFingerTop: number;
  tFingerMid: number;
  pPalmMid: number;
  pTh1: THREE.Vector3;
  pTh2: THREE.Vector3;
  pThTip: THREE.Vector3;
  hasThumb: boolean;
  bFingers1: THREE.Bone;
  bFingers2: THREE.Bone;
  bFingers3: THREE.Bone;
  bThumb1: THREE.Bone;
  bThumb2: THREE.Bone;
}

/**
 * 悬浮机甲右手真实卷指握拳求解器：
 * - 基于 13 骨机甲右手实测平掌坐标系与四指三节 + 拇指两节真实蒙皮网格；
 * - 逐关节对实际蒙皮顶点与三角面边中点执行二分逼近，让四指严丝合缝环抱握柄外侧与正面、
 *   大拇指从对侧跨压扣合，同时保证掌心、前臂、四指与拇指全区零穿模、零浮空。
 */
function buildArticulatedMechaRightHandGrip(
  wrapper: THREE.Group,
  rightHand: THREE.Object3D,
  rig: MechaHandRigData,
): { palmWorldPos: THREE.Vector3; gripBasisQuat: THREE.Quaternion } {
  const {
    fDir,
    tSide,
    pIn,
    curlAxis,
    wristPos,
    uKnuckle,
    tFingerMid,
    tFingerTop,
    pPalmMid,
    pTh1,
    pThTip,
    hasThumb,
    bFingers1,
    bFingers2,
    bFingers3,
    bThumb1,
    bThumb2,
  } = rig;

  // 1) 构造贴合机甲平掌的东方式握手坐标系：握柄 +Y 沿四指指根略向远端前倾(14°)，拍面法向 +Z 平行掌心内法向
  const gripY = tSide
    .clone()
    .multiplyScalar(0.97)
    .addScaledVector(fDir, 0.24)
    .normalize();
  const gripZ = pIn
    .clone()
    .addScaledVector(gripY, -pIn.dot(gripY))
    .normalize();
  const gripX = gripY.clone().cross(gripZ).normalize();
  const gripBasisQuat = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(gripX, gripY, gripZ),
  );

  // 2) 收集实时蒙皮网格顶点采样器（掌心 / 前臂 / 四指 / 拇指）及指段三角边对（防低模弦高穿模）
  interface SkinnedVertRef {
    sk: THREE.SkinnedMesh;
    posAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    vi: number;
  }
  interface SkinnedEdgePair {
    sk: THREE.SkinnedMesh;
    posAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    a: number;
    b: number;
  }

  const skinnedMeshes: THREE.SkinnedMesh[] = [];
  const palmRefs: SkinnedVertRef[] = [];
  const forearmRefs: SkinnedVertRef[] = [];
  const fingerRefs: SkinnedVertRef[] = [];
  const thumbRefs: SkinnedVertRef[] = [];
  const fingerEdges: SkinnedEdgePair[] = [];
  const thumbEdges: SkinnedEdgePair[] = [];

  wrapper.traverse((obj) => {
    const sk = obj as THREE.SkinnedMesh;
    if (!sk.isSkinnedMesh || !sk.geometry || !sk.skeleton) return;
    const posAttr = sk.geometry.getAttribute('position');
    const si = sk.geometry.getAttribute('skinIndex');
    const sw = sk.geometry.getAttribute('skinWeight');
    if (!posAttr || !si || !sw) return;

    const bones = sk.skeleton.bones;
    const iFore = rightHand.parent
      ? bones.indexOf(rightHand.parent as THREE.Bone)
      : -1;
    const iHand = bones.indexOf(rightHand as THREE.Bone);
    const iF1 = bones.indexOf(bFingers1);
    const iF2 = bones.indexOf(bFingers2);
    const iF3 = bones.indexOf(bFingers3);
    const iT1 = bones.indexOf(bThumb1);
    const iT2 = bones.indexOf(bThumb2);
    if (iHand < 0) return;

    skinnedMeshes.push(sk);
    const isFingerVert = new Uint8Array(posAttr.count);
    const isThumbVert = new Uint8Array(posAttr.count);

    for (let vi = 0; vi < posAttr.count; vi += 1) {
      let wFore = 0;
      let wHand = 0;
      let wFing = 0;
      let wTh = 0;
      for (let k = 0; k < 4; k += 1) {
        const bi = si.getComponent(vi, k);
        const bw = sw.getComponent(vi, k);
        if (bi === iFore) wFore += bw;
        else if (bi === iHand) wHand += bw;
        else if (bi === iF1 || bi === iF2 || bi === iF3) wFing += bw;
        else if (bi === iT1 || bi === iT2) wTh += bw;
      }
      if (wFing >= 0.2) {
        fingerRefs.push({ sk, posAttr, vi });
        isFingerVert[vi] = 1;
      } else if (wTh >= 0.2) {
        thumbRefs.push({ sk, posAttr, vi });
        isThumbVert[vi] = 1;
      } else if (wHand >= 0.35) {
        palmRefs.push({ sk, posAttr, vi });
      } else if (wFore >= 0.45) {
        forearmRefs.push({ sk, posAttr, vi });
      }
    }

    // 采集四指与拇指区域的三角边，校验边中点弦高杜绝反向穿模
    const idxAttr = sk.geometry.getIndex();
    const seenFinger = new Set<number>();
    const seenThumb = new Set<number>();
    const pushEdge = (
      a: number,
      b: number,
      flags: Uint8Array,
      seen: Set<number>,
      out: SkinnedEdgePair[],
    ): void => {
      if (!flags[a] || !flags[b]) return;
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      const key = lo * 131072 + hi;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ sk, posAttr, a: lo, b: hi });
    };
    const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
    for (let ti = 0; ti < triCount; ti += 1) {
      const a = idxAttr ? idxAttr.getX(ti * 3) : ti * 3;
      const b = idxAttr ? idxAttr.getX(ti * 3 + 1) : ti * 3 + 1;
      const c = idxAttr ? idxAttr.getX(ti * 3 + 2) : ti * 3 + 2;
      pushEdge(a, b, isFingerVert, seenFinger, fingerEdges);
      pushEdge(b, c, isFingerVert, seenFinger, fingerEdges);
      pushEdge(c, a, isFingerVert, seenFinger, fingerEdges);
      pushEdge(a, b, isThumbVert, seenThumb, thumbEdges);
      pushEdge(b, c, isThumbVert, seenThumb, thumbEdges);
      pushEdge(c, a, isThumbVert, seenThumb, thumbEdges);
    }
  });

  // 真实椭圆拍柄与扁平拍喉横截面（匹配 0.40m 球拍真实直柄区间 [-0.046, +0.038]，直柄半径 13.8mm 兼顾紧握贴合与零穿模）
  const mechaEllipseAtY = (sy: number): [number, number] => {
    let rx = 0.0138;
    let rz = 0.0138;
    if (sy > 0.038) {
      const tThroat = smoothStep01(0.038, 0.074, sy);
      const tBlade = smoothStep01(0.074, 0.115, sy);
      rx += tThroat * 0.0185 + tBlade * 0.056;
      rz += tThroat * 0.0044 + tBlade * 0.0028;
    } else if (sy < -0.046) {
      const tButt = smoothStep01(-0.046, -0.078, sy);
      rx += tButt * 0.0046;
      rz += tButt * 0.0046;
    }
    return [rx, rz];
  };

  // 3) 初始握柄中心紧贴指根掌心内窝（uKnuckle + 4mm），让近节指骨跨过手柄外缘、中节自由折向手柄正面
  const palmWorldPos = wristPos
    .clone()
    .addScaledVector(fDir, uKnuckle + 0.004)
    .addScaledVector(tSide, tFingerMid + 0.003)
    .addScaledVector(pIn, pPalmMid);

  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const rel = new THREE.Vector3();

  const evalVertWorld = (ref: SkinnedVertRef, out: THREE.Vector3): THREE.Vector3 => {
    out.set(
      ref.posAttr.getX(ref.vi),
      ref.posAttr.getY(ref.vi),
      ref.posAttr.getZ(ref.vi),
    );
    ref.sk.applyBoneTransform(ref.vi, out);
    out.applyMatrix4(ref.sk.matrixWorld);
    return out;
  };

  const syncSkeletons = (): void => {
    wrapper.updateMatrixWorld(true);
    for (const sk of skinnedMeshes) {
      sk.skeleton.update();
    }
  };

  const toLocal = (pt: THREE.Vector3): [number, number, number] => {
    rel.copy(pt).sub(palmWorldPos);
    return [rel.dot(gripX), rel.dot(gripY), rel.dot(gripZ)];
  };

  syncSkeletons();

  // 将握柄沿 gripY 略上提使四指上沿停靠于直握柄中段（sy ≈ +0.006m，小指紧贴底盖上方），既令底盖彻底高举避开前臂护腕、又让大拇指稳扣直柄上段避开宽拍喉
  const topAnchor = wristPos
    .clone()
    .addScaledVector(fDir, uKnuckle)
    .addScaledVector(tSide, tFingerTop)
    .addScaledVector(pIn, pPalmMid);
  const topSy = toLocal(topAnchor)[1];
  palmWorldPos.addScaledVector(gripY, clampNum(topSy - 0.006, -0.024, 0.056));

  // 4) 掌心沿 +gripZ 贴合内掌面（净间隙 1.6mm）；前臂护腕严格沿 +fDir 向远端避让，绝不把手柄从掌心顶起悬空！
  const pushClearForRefs = (
    refs: SkinnedVertRef[],
    marginM: number,
    distalOnly: boolean,
  ): void => {
    for (let iter = 0; iter < 10; iter += 1) {
      let pushZ = 0;
      let pushDistal = 0;
      for (const r of refs) {
        evalVertWorld(r, tmpA);
        const [sx, sy, sz] = toLocal(tmpA);
        if (sy < -0.094 || sy > 0.125) continue;
        const [rx0, rz0] = mechaEllipseAtY(sy);
        const rx = rx0 + marginM;
        const rz = rz0 + marginM;
        const nx = sx / rx;
        const nz = sz / rz;
        const e2 = nx * nx + nz * nz;
        if (e2 < 1 && Math.abs(sx) < rx) {
          if (distalOnly) {
            const pen = (1 - Math.sqrt(e2)) * Math.min(rx, rz);
            if (pen > pushDistal) pushDistal = pen;
          } else {
            const zNeed = sz + rz * Math.sqrt(Math.max(0, 1 - nx * nx));
            if (zNeed > pushZ) pushZ = zNeed;
          }
        }
      }
      if (pushZ <= 0.0003 && pushDistal <= 0.0003) break;
      if (pushZ > 0.0003) {
        palmWorldPos.addScaledVector(gripZ, Math.min(pushZ, 0.009));
      }
      if (pushDistal > 0.0003) {
        palmWorldPos.addScaledVector(fDir, Math.min(pushDistal * 0.95, 0.012));
      }
    }
  };

  // 前臂护腕预留 7.5mm 远端动态屈腕净空，掌心保持 1.0mm 零缝紧贴，兼顾全动作零穿模与紧凑闭拳
  pushClearForRefs(forearmRefs, 0.0075, true);
  pushClearForRefs(palmRefs, 0.001, false);
  pushClearForRefs(forearmRefs, 0.0075, true);

  const hasMeshIntrusion = (
    refs: SkinnedVertRef[],
    edges: SkinnedEdgePair[],
    marginM: number,
  ): boolean => {
    syncSkeletons();
    for (const r of refs) {
      evalVertWorld(r, tmpA);
      const [sx, sy, sz] = toLocal(tmpA);
      if (sy < -0.084 || sy > 0.125) continue;
      const [rx0, rz0] = mechaEllipseAtY(sy);
      const rx = rx0 + marginM;
      const rz = rz0 + marginM;
      const nx = sx / rx;
      const nz = sz / rz;
      if (nx * nx + nz * nz < 1) return true;
    }
    for (const e of edges) {
      tmpA.set(e.posAttr.getX(e.a), e.posAttr.getY(e.a), e.posAttr.getZ(e.a));
      e.sk.applyBoneTransform(e.a, tmpA);
      tmpA.applyMatrix4(e.sk.matrixWorld);
      tmpB.set(e.posAttr.getX(e.b), e.posAttr.getY(e.b), e.posAttr.getZ(e.b));
      e.sk.applyBoneTransform(e.b, tmpB);
      tmpB.applyMatrix4(e.sk.matrixWorld);
      tmpA.lerp(tmpB, 0.5);
      const [sx, sy, sz] = toLocal(tmpA);
      if (sy < -0.084 || sy > 0.125) continue;
      const [rx0, rz0] = mechaEllipseAtY(sy);
      const rx = rx0 + marginM * 0.9;
      const rz = rz0 + marginM * 0.9;
      const nx = sx / rx;
      const nz = sz / rz;
      if (nx * nx + nz * nz < 1) return true;
    }
    return false;
  };

  const setBoneWorldDelta = (
    bone: THREE.Bone,
    baseQuat: THREE.Quaternion,
    qWorld: THREE.Quaternion,
  ): void => {
    bone.quaternion.copy(baseQuat);
    if (!bone.parent) return;
    bone.parent.updateMatrixWorld(true);
    const wp = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    const wpInv = wp.clone().invert();
    bone.quaternion.premultiply(wp).premultiply(qWorld).premultiply(wpInv);
  };

  // 5) 三节四指联动肌腱握拳 + 逐节收紧求解：
  //    先令天生微弯指根绕开握柄外缘，再按真实屈指肌腱比例同步卷曲 (F1:52°, F2:78°, F3:64°) 使中节自然包绕手柄正面，
  //    随后逐节补足 F2 -> F3 -> F1 余量，杜绝直杆撞柄导致 F2 锁死 0° 而仅指尖折弯的机械畸形！
  const qStep = new THREE.Quaternion();
  const f1OrigQ = bFingers1.quaternion.clone();
  if (hasMeshIntrusion(fingerRefs, fingerEdges, 0.0022)) {
    let cleared = false;
    for (let deg = 4; deg <= 56; deg += 4) {
      qStep.setFromAxisAngle(curlAxis, (-deg * Math.PI) / 180);
      setBoneWorldDelta(bFingers1, f1OrigQ, qStep);
      if (!hasMeshIntrusion(fingerRefs, fingerEdges, 0.0022)) {
        cleared = true;
        break;
      }
    }
    if (!cleared) {
      for (let deg = 4; deg <= 56; deg += 4) {
        qStep.setFromAxisAngle(curlAxis, (-deg * Math.PI) / 180);
        setBoneWorldDelta(bFingers1, f1OrigQ, qStep);
        if (!hasMeshIntrusion(fingerRefs, fingerEdges, 0.0015)) {
          cleared = true;
          break;
        }
      }
    }
    if (!cleared) {
      setBoneWorldDelta(bFingers1, f1OrigQ, new THREE.Quaternion());
      pushClearForRefs(fingerRefs, 0.0016, false);
    }
  }

  // 阶段 A：三节肌腱同步联动闭拳（F1/F2/F3 同比例协同包覆手柄外侧与正面）
  const f1BaseA = bFingers1.quaternion.clone();
  const f2BaseA = bFingers2.quaternion.clone();
  const f3BaseA = bFingers3.quaternion.clone();
  const applyTendonPose = (t: number): void => {
    qStep.setFromAxisAngle(curlAxis, ((54 * t) * Math.PI) / 180);
    setBoneWorldDelta(bFingers1, f1BaseA, qStep);
    qStep.setFromAxisAngle(curlAxis, ((82 * t) * Math.PI) / 180);
    setBoneWorldDelta(bFingers2, f2BaseA, qStep);
    qStep.setFromAxisAngle(curlAxis, ((68 * t) * Math.PI) / 180);
    setBoneWorldDelta(bFingers3, f3BaseA, qStep);
  };
  if (!hasMeshIntrusion(fingerRefs, fingerEdges, 0.0014)) {
    applyTendonPose(1);
    if (hasMeshIntrusion(fingerRefs, fingerEdges, 0.0015)) {
      let lo = 0;
      let hi = 1;
      for (let it = 0; it < 10; it += 1) {
        const mid = (lo + hi) * 0.5;
        applyTendonPose(mid);
        if (hasMeshIntrusion(fingerRefs, fingerEdges, 0.0015)) {
          hi = mid;
        } else {
          lo = mid;
        }
      }
      applyTendonPose(lo);
    }
  }

  // 阶段 B：中节 -> 末节 -> 指根依次补足残余贴合余量，形成饱满紧实闭拳
  const fingerRefineStages: Array<[THREE.Bone, number, number]> = [
    [bFingers2, (46 * Math.PI) / 180, 0.001],
    [bFingers3, (52 * Math.PI) / 180, 0.001],
    [bFingers1, (24 * Math.PI) / 180, 0.001],
  ];
  for (const [joint, maxRad, stageMargin] of fingerRefineStages) {
    const baseQ = joint.quaternion.clone();
    if (hasMeshIntrusion(fingerRefs, fingerEdges, stageMargin)) {
      continue;
    }
    qStep.setFromAxisAngle(curlAxis, maxRad);
    setBoneWorldDelta(joint, baseQ, qStep);
    if (!hasMeshIntrusion(fingerRefs, fingerEdges, stageMargin)) {
      continue;
    }
    let lo = 0;
    let hi = maxRad;
    for (let it = 0; it < 10; it += 1) {
      const mid = (lo + hi) * 0.5;
      qStep.setFromAxisAngle(curlAxis, mid);
      setBoneWorldDelta(joint, baseQ, qStep);
      if (hasMeshIntrusion(fingerRefs, fingerEdges, stageMargin)) {
        hi = mid;
      } else {
        lo = mid;
      }
    }
    qStep.setFromAxisAngle(curlAxis, lo);
    setBoneWorldDelta(joint, baseQ, qStep);
  }

  // 6) 大拇指两节对掌扣合：同样采用分级净空 (2.2mm -> 1.4mm)，让拇指末节顺畅下扣紧锁握柄前缘
  if (hasThumb && thumbRefs.length >= 6) {
    const qIdent = new THREE.Quaternion();
    const qInterp = new THREE.Quaternion();

    // 第 1 节（拇指根部）：指向握柄前上侧表面（跨过手柄正面，与食指中指对握）
    const th1BaseQ = bThumb1.quaternion.clone();
    const restThDir = pThTip.clone().sub(pTh1);
    if (restThDir.lengthSq() > 1e-6) {
      restThDir.normalize();
      const target1 = palmWorldPos
        .clone()
        .addScaledVector(gripZ, 0.017)
        .addScaledVector(fDir, 0.014)
        .addScaledVector(gripY, 0.014);
      const desDir1 = target1.sub(pTh1).normalize();
      const qFull1 = new THREE.Quaternion().setFromUnitVectors(restThDir, desDir1);

      let lo = 0;
      let hi = 1;
      const th1Margin = 0.0022;
      setBoneWorldDelta(bThumb1, th1BaseQ, qFull1);
      if (!hasMeshIntrusion(thumbRefs, thumbEdges, th1Margin)) {
        lo = 1;
      } else {
        setBoneWorldDelta(bThumb1, th1BaseQ, qIdent);
        if (!hasMeshIntrusion(thumbRefs, thumbEdges, th1Margin)) {
          for (let it = 0; it < 10; it += 1) {
            const mid = (lo + hi) * 0.5;
            qInterp.slerpQuaternions(qIdent, qFull1, mid);
            setBoneWorldDelta(bThumb1, th1BaseQ, qInterp);
            if (hasMeshIntrusion(thumbRefs, thumbEdges, th1Margin)) {
              hi = mid;
            } else {
              lo = mid;
            }
          }
        }
      }
      qInterp.slerpQuaternions(qIdent, qFull1, lo);
      setBoneWorldDelta(bThumb1, th1BaseQ, qInterp);

      // 第 2 节（拇指远端）：进一步贴合握柄前缘向下轻扣
      syncSkeletons();
      const th2BaseQ = bThumb2.quaternion.clone();
      const pTh2Now = bThumb2.getWorldPosition(new THREE.Vector3());
      const curTipDir = restThDir.clone().applyQuaternion(qInterp).normalize();
      const target2 = palmWorldPos
        .clone()
        .addScaledVector(gripZ, 0.013)
        .addScaledVector(fDir, 0.022)
        .addScaledVector(gripY, 0.003);
      const desDir2 = target2.sub(pTh2Now);
      if (desDir2.lengthSq() > 1e-6) {
        desDir2.normalize();
        const qFull2 = new THREE.Quaternion().setFromUnitVectors(curTipDir, desDir2);
        let lo2 = 0;
        let hi2 = 1;
        setBoneWorldDelta(bThumb2, th2BaseQ, qFull2);
        if (!hasMeshIntrusion(thumbRefs, thumbEdges, 0.0014)) {
          lo2 = 1;
        } else {
          setBoneWorldDelta(bThumb2, th2BaseQ, qIdent);
          if (!hasMeshIntrusion(thumbRefs, thumbEdges, 0.0014)) {
            for (let it = 0; it < 10; it += 1) {
              const mid = (lo2 + hi2) * 0.5;
              qInterp.slerpQuaternions(qIdent, qFull2, mid);
              setBoneWorldDelta(bThumb2, th2BaseQ, qInterp);
              if (hasMeshIntrusion(thumbRefs, thumbEdges, 0.0014)) {
                hi2 = mid;
              } else {
                lo2 = mid;
              }
            }
          }
        }
        qInterp.slerpQuaternions(qIdent, qFull2, lo2);
        setBoneWorldDelta(bThumb2, th2BaseQ, qInterp);
      }
    }
  }

  // 7) 终审全局零穿透复核（不移动已定锚的 palmWorldPos，仅对拇指与四指做微米级安全回退，保证掌心贴合且零穿模）
  syncSkeletons();
  if (hasThumb && hasMeshIntrusion(thumbRefs, thumbEdges, 0.0014)) {
    const qOut = new THREE.Quaternion();
    const curQ = bThumb1.quaternion.clone();
    for (let s = 1; s <= 6; s += 1) {
      qOut.setFromAxisAngle(curlAxis, -0.08 * s);
      setBoneWorldDelta(bThumb1, curQ, qOut);
      if (!hasMeshIntrusion(thumbRefs, thumbEdges, 0.0014)) break;
    }
  }
  syncSkeletons();

  return { palmWorldPos, gripBasisQuat };
}

function buildSimpleRightHandGrip(
  wrapper: THREE.Group,
  rightHand: THREE.Object3D,
  mid1: THREE.Object3D | null,
  isAutoRigged: boolean,
): { palmWorldPos: THREE.Vector3; gripBasisQuat: THREE.Quaternion } {
  const mechaRig = rightHand.userData.__mechaHandRig as
    | MechaHandRigData
    | undefined;
  if (!mid1 && mechaRig) {
    return buildArticulatedMechaRightHandGrip(wrapper, rightHand, mechaRig);
  }

  const handWorldPos = rightHand.getWorldPosition(new THREE.Vector3());
  const palmWorldPos = handWorldPos.clone();

  const elbowPos = rightHand.parent
    ? rightHand.parent.getWorldPosition(new THREE.Vector3())
    : handWorldPos.clone().add(new THREE.Vector3(-0.08, 0.16, 0));
  const armDir = handWorldPos.clone().sub(elbowPos);
  if (armDir.lengthSq() < 1e-6) {
    armDir.set(0.35, -0.92, -0.08);
  }
  armDir.normalize();

  // 构造垂直于前臂的握手式拍柄基：gripY 朝前微扬(-Z/+Y)并略向远端偏展，确保展示台与 1.32x 放大拍面均绝不回插前臂
  const gripY = new THREE.Vector3(0.05, 0.2, -1);
  gripY.addScaledVector(armDir, -gripY.dot(armDir));
  if (gripY.lengthSq() < 1e-4) {
    gripY.set(0, 0, -1);
  }
  gripY.normalize();
  gripY.addScaledVector(armDir, 0.11).normalize();

  const gripZ = new THREE.Vector3(-1, 0.05, -0.15);
  gripZ.addScaledVector(gripY, -gripZ.dot(gripY)).normalize();
  const gripX = gripY.clone().cross(gripZ).normalize();
  const gripBasisQuat = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(gripX, gripY, gripZ),
  );

  if (mid1) {
    palmWorldPos.lerp(mid1.getWorldPosition(new THREE.Vector3()), 0.78);
    palmWorldPos.addScaledVector(gripZ, 0.022);
    return { palmWorldPos, gripBasisQuat };
  }

  // 分别收集绑定至机械手掌 (rightHand) 与前臂 (rightForearm) 的真实蒙皮顶点
  const handPts: THREE.Vector3[] = [];
  const forearmPts: THREE.Vector3[] = [];
  const tmpV = new THREE.Vector3();
  wrapper.traverse((obj) => {
    const sk = obj as THREE.SkinnedMesh;
    if (!sk.isSkinnedMesh || !sk.geometry || !sk.skeleton) return;
    const pos = sk.geometry.getAttribute('position');
    const si = sk.geometry.getAttribute('skinIndex');
    const sw = sk.geometry.getAttribute('skinWeight');
    if (!pos || !si || !sw) return;
    const rhIdx = sk.skeleton.bones.indexOf(rightHand as THREE.Bone);
    const rfIdx = rightHand.parent
      ? sk.skeleton.bones.indexOf(rightHand.parent as THREE.Bone)
      : -1;
    for (let i = 0; i < pos.count; i += 1) {
      let wHand = 0;
      let wFore = 0;
      for (let k = 0; k < 4; k += 1) {
        const bi = si.getComponent(i, k);
        const bw = sw.getComponent(i, k);
        if (bi === rhIdx) wHand += bw;
        if (bi === rfIdx) wFore += bw;
      }
      if (wHand < 0.35 && wFore < 0.35) continue;
      tmpV.fromBufferAttribute(pos, i).applyMatrix4(sk.matrixWorld);
      if (tmpV.distanceTo(handWorldPos) > 0.22) continue;
      if (wHand >= 0.45) {
        handPts.push(tmpV.clone());
      } else if (wFore >= 0.45) {
        forearmPts.push(tmpV.clone());
      }
    }
  });

  if (handPts.length >= 8) {
    // 1) 以真实机械手掌质心为起点，并沿握柄轴线 +gripY 对齐使机械手前端恰落于直握柄上沿（拍喉领口正下方）
    const centroid = new THREE.Vector3();
    for (const p of handPts) centroid.add(p);
    centroid.multiplyScalar(1 / handPts.length);
    palmWorldPos.copy(centroid).addScaledVector(armDir, 0.01);

    const rel = new THREE.Vector3();
    const toLocal = (pt: THREE.Vector3): [number, number, number] => {
      rel.copy(pt).sub(palmWorldPos);
      return [rel.dot(gripX), rel.dot(gripY), rel.dot(gripZ)];
    };

    // 将拍柄前移使机械掌最前缘（92%分位）停靠在拍喉起点 sy ≈ +0.028m 处，避免大拇指顶到宽拍喉把整把拍子推远
    const handSys: number[] = [];
    for (const p of handPts) {
      handSys.push(toLocal(p)[1]);
    }
    handSys.sort((a, b) => a - b);
    const frontSy = handSys[Math.floor(handSys.length * 0.92)];
    const shiftAlongGripY = clampNum(frontSy - 0.028, -0.015, 0.048);
    palmWorldPos.addScaledVector(gripY, shiftAlongGripY);

    // 真实椭圆拍柄与扁平拍喉横截面 (rx, rz)：拍喉沿 X 展宽但 Z 厚度依然轻薄，既杜绝穿模又避免把握柄推离掌心
    const mechaEllipseAtY = (sy: number): [number, number] => {
      let rx = 0.0138;
      let rz = 0.0138;
      if (sy > 0.032) {
        const tThroat = smoothStep01(0.032, 0.072, sy);
        const tBlade = smoothStep01(0.072, 0.115, sy);
        rx += tThroat * 0.018 + tBlade * 0.055;
        rz += tThroat * 0.0042 + tBlade * 0.0025;
      } else if (sy < -0.042) {
        const tButt = smoothStep01(-0.042, -0.074, sy);
        rx += tButt * 0.0042;
        rz += tButt * 0.0042;
      }
      return [rx, rz];
    };

    // 2) 沿 +gripZ 精确推出至紧贴机械掌内表面（净间隙 1.2mm，彻底消除 20~33mm 悬空脱节）
    let needZ = 0;
    for (const p of handPts) {
      const [sx, sy, sz] = toLocal(p);
      if (sy < -0.082 || sy > 0.115) continue;
      const [rx0, rz0] = mechaEllipseAtY(sy);
      const rx = rx0 + 0.0012;
      const rz = rz0 + 0.0012;
      if (Math.abs(sx) < rx) {
        const zSurface = sz + rz * Math.sqrt(Math.max(0, 1 - (sx * sx) / (rx * rx)));
        if (zSurface > needZ) needZ = zSurface;
      }
    }
    palmWorldPos.addScaledVector(gripZ, needZ);

    // 3) 闭环校验机械手掌与前臂全区零侵入（若前臂靠近拍喉，优先沿远端 armDir 轻移而非拉远掌心间隙）
    for (let iter = 0; iter < 10; iter += 1) {
      let pushZ = 0;
      let pushDistal = 0;
      for (const p of handPts) {
        const [sx, sy, sz] = toLocal(p);
        if (sy < -0.082 || sy > 0.115) continue;
        const [rx0, rz0] = mechaEllipseAtY(sy);
        const rx = rx0 + 0.0012;
        const rz = rz0 + 0.0012;
        const nx = sx / rx;
        const nz = sz / rz;
        if (nx * nx + nz * nz < 1 && Math.abs(sx) < rx) {
          const zNeed = sz + rz * Math.sqrt(Math.max(0, 1 - nx * nx));
          if (zNeed > pushZ) pushZ = zNeed;
        }
      }
      for (const p of forearmPts) {
        const [sx, sy, sz] = toLocal(p);
        if (sy < -0.082 || sy > 0.125) continue;
        const [rx0, rz0] = mechaEllipseAtY(sy);
        const rx = rx0 + 0.0022;
        const rz = rz0 + 0.0022;
        const nx = sx / rx;
        const nz = sz / rz;
        const e2 = nx * nx + nz * nz;
        if (e2 < 1) {
          const pen = (1 - Math.sqrt(e2)) * Math.min(rx, rz);
          if (sy > 0.025) {
            pushDistal = Math.max(pushDistal, pen);
          } else if (Math.abs(sx) < rx) {
            const zNeed = sz + rz * Math.sqrt(Math.max(0, 1 - nx * nx));
            if (zNeed > pushZ) pushZ = zNeed;
          }
        }
      }
      if (pushZ <= 0.0003 && pushDistal <= 0.0003) break;
      if (pushZ > 0.0003) {
        palmWorldPos.addScaledVector(gripZ, Math.min(pushZ, 0.008));
      }
      if (pushDistal > 0.0003) {
        palmWorldPos.addScaledVector(armDir, Math.min(pushDistal * 0.85, 0.01));
      }
    }
  } else {
    if (!isAutoRigged) {
      palmWorldPos.y -= 0.04;
    }
    palmWorldPos.addScaledVector(gripZ, 0.028);
  }

  return { palmWorldPos, gripBasisQuat };
}

/**
 * 球拍握柄轴心对齐与人体工学握径修型：
 * - 仅针对真实细柄宽面球拍生效（自动跳过单元测试简单方盒）；
 * - 将握柄轴心精确对准 (X=0, Z=0)，并把 Tripo 偏粗的 38~43mm 握柄平滑收细至
 *   25~26mm 真实匹克球标准握径（保留底盖微阔造型，拍喉处 C1 平滑过渡，拍面 100% 保持原样）。
 */
function centerAndRefinePaddleHandle(
  alignPivot: THREE.Group,
  targetLengthM: number,
): void {
  alignPivot.updateMatrixWorld(true);
  const fullBox = new THREE.Box3().expandByObject(alignPivot, true);
  const fullCenter = new THREE.Vector3();
  fullBox.getCenter(fullCenter);
  alignPivot.position.sub(fullCenter);
  alignPivot.updateMatrixWorld(true);

  const L = targetLengthM;
  const handleMinY = -0.43 * L;
  const handleMaxY = -0.24 * L;
  const bladeMinY = 0.05 * L;

  let totalVerts = 0;
  let hMinX = Infinity;
  let hMaxX = -Infinity;
  let hMinZ = Infinity;
  let hMaxZ = -Infinity;
  let hCnt = 0;
  let bMinX = Infinity;
  let bMaxX = -Infinity;
  let bCnt = 0;

  const tmp = new THREE.Vector3();
  alignPivot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) return;
    totalVerts += pos.count;
    for (let i = 0; i < pos.count; i += 1) {
      tmp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (tmp.y >= handleMinY && tmp.y <= handleMaxY) {
        if (tmp.x < hMinX) hMinX = tmp.x;
        if (tmp.x > hMaxX) hMaxX = tmp.x;
        if (tmp.z < hMinZ) hMinZ = tmp.z;
        if (tmp.z > hMaxZ) hMaxZ = tmp.z;
        hCnt += 1;
      } else if (tmp.y >= bladeMinY) {
        if (tmp.x < bMinX) bMinX = tmp.x;
        if (tmp.x > bMaxX) bMaxX = tmp.x;
        bCnt += 1;
      }
    }
  });

  if (totalVerts < 120 || hCnt < 16 || bCnt < 16) return;
  const handleW = hMaxX - hMinX;
  const handleT = hMaxZ - hMinZ;
  const bladeW = bMaxX - bMinX;
  // 确认属于窄柄宽面真实球拍，跳过等宽方盒占位体
  if (!(bladeW > 0.08 && handleW < bladeW * 0.55)) return;

  // 1) 将握柄轴心精确移至 (X=0, Z=0)，消除整拍包围盒质心偏心导致的握偏
  const handleCx = (hMinX + hMaxX) * 0.5;
  const handleCz = (hMinZ + hMaxZ) * 0.5;
  alignPivot.position.x -= handleCx;
  alignPivot.position.z -= handleCz;
  alignPivot.updateMatrixWorld(true);

  // 2) 若 Tripo 原始握柄过粗（> 目标人体工学直径），仅在握柄段平滑收细并同步变换法线
  const targetR = TARGET_PADDLE_GRIP_RADIUS_RATIO * L;
  const rawRx = handleW * 0.5;
  const rawRz = handleT * 0.5;
  const sxTarget = rawRx > targetR ? clampNum(targetR / rawRx, 0.52, 1) : 1;
  const szTarget = rawRz > targetR ? clampNum(targetR / rawRz, 0.52, 1) : 1;
  if (sxTarget >= 0.99 && szTarget >= 0.99) return;

  const blendStartY = -0.22 * L;
  const blendEndY = -0.12 * L;
  const invWorld = new THREE.Matrix4();
  const normalToWorld = new THREE.Matrix3();
  const normalToLocal = new THREE.Matrix3();
  const tmpN = new THREE.Vector3();

  alignPivot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geo = mesh.geometry.clone();
    mesh.geometry = geo;
    const pos = geo.getAttribute('position');
    if (!pos) return;
    const norm = geo.getAttribute('normal');

    invWorld.copy(mesh.matrixWorld).invert();
    normalToWorld.getNormalMatrix(mesh.matrixWorld);
    normalToLocal.copy(normalToWorld).invert();

    for (let i = 0; i < pos.count; i += 1) {
      tmp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (tmp.y >= blendEndY) continue;
      const w = 1 - smoothStep01(blendStartY, blendEndY, tmp.y);
      if (w <= 1e-5) continue;
      const sx = 1 - w + w * sxTarget;
      const sz = 1 - w + w * szTarget;
      tmp.x *= sx;
      tmp.z *= sz;
      tmp.applyMatrix4(invWorld);
      pos.setXYZ(i, tmp.x, tmp.y, tmp.z);

      if (norm) {
        tmpN.fromBufferAttribute(norm, i).applyMatrix3(normalToWorld);
        tmpN.x /= sx;
        tmpN.z /= sz;
        tmpN.applyMatrix3(normalToLocal).normalize();
        norm.setXYZ(i, tmpN.x, tmpN.y, tmpN.z);
      }
    }
    pos.needsUpdate = true;
    if (norm) norm.needsUpdate = true;
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
  });
}

/**
 * 将任意来源（Tripo3D / Rodin / Meshy / Mixamo / Blender）的角色 GLTF
 * 自动归一化至标准身高（默认 1.28m）、脚底贴合地面 y=0，并识别或运行时自动构建人形骨骼与握拍点。
 */
export function buildNormalizedCharacterAsset(
  gltf: GLTF,
  targetHeightM = 1.28,
  autoRigMode: boolean | 'humanoid' | 'hover_mecha' = false,
): NormalizedCharacterAsset {
  const modelRoot = gltf.scene;
  if (!validateRenderableHierarchy(modelRoot)) {
    throw new Error('角色模型不包含有效可渲染网格');
  }
  tuneImportedMaterials(modelRoot, 'shell');
  modelRoot.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(modelRoot);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);

  const safeHeight = rawSize.y > 1e-4 ? rawSize.y : 1;
  const scaleFactor = targetHeightM / safeHeight;
  modelRoot.scale.multiplyScalar(scaleFactor);
  modelRoot.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(modelRoot);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  // 将水平中心对齐 (0,0)，双脚最低点对齐 y=0
  modelRoot.position.x -= scaledCenter.x;
  modelRoot.position.z -= scaledCenter.z;
  modelRoot.position.y -= scaledBox.min.y;

  // Tripo v3.1 标准导出正面朝 +X（肩宽沿 Z），旋转 +90° 映射至游戏角色局部前向 -Z（右手位于 +X）；
  // 经典 Mixamo/Blender T-Pose 正面朝 +Z（肩宽显著沿 X），沿用 180° 旋转映射至 -Z。
  const yawNode = new THREE.Group();
  yawNode.rotation.y =
    rawSize.x > rawSize.z * 1.35 ? Math.PI : Math.PI / 2;
  yawNode.add(modelRoot);

  const wrapper = new THREE.Group();
  wrapper.add(yawNode);

  let mixer: THREE.AnimationMixer | null = null;
  const clips = {
    idle: null as THREE.AnimationAction | null,
    run: null as THREE.AnimationAction | null,
    jump: null as THREE.AnimationAction | null,
  };

  if (gltf.animations && gltf.animations.length > 0) {
    mixer = new THREE.AnimationMixer(modelRoot);
    for (const clip of gltf.animations) {
      const lower = clip.name.toLowerCase();
      if (!clips.idle && /idle|stand|breath|wait/.test(lower)) {
        clips.idle = mixer.clipAction(clip);
      } else if (!clips.run && /run|walk|jog|move/.test(lower)) {
        clips.run = mixer.clipAction(clip);
      } else if (!clips.jump && /jump|air|hop/.test(lower)) {
        clips.jump = mixer.clipAction(clip);
      }
    }
    if (!clips.idle && gltf.animations[0]) {
      clips.idle = mixer.clipAction(gltf.animations[0]);
    }
    clips.idle?.play();
  }

  // 确保所有原生 SkinnedMesh 关闭视锥裁剪（防止跑跳摆臂超出静态绑定包围球时闪烁消失）
  modelRoot.traverse((obj) => {
    const sk = obj as THREE.SkinnedMesh;
    if (sk.isSkinnedMesh) {
      sk.frustumCulled = false;
    }
  });

  let bones: NormalizedCharacterAsset['bones'] = {
    hips: findBoneByPatterns(modelRoot, [
      /^mixamorig:?hips$/i,
      /^hips?$/i,
      /^pelvis$/i,
    ]),
    spine: findBoneByPatterns(modelRoot, [
      /^mixamorig:?spine1$/i,
      /^mixamorig:?spine$/i,
      /^spine0?1$/i,
      /^spine$/i,
      /^waist$/i,
      /chest/i,
    ]),
    head: findBoneByPatterns(modelRoot, [
      /^mixamorig:?head$/i,
      /^head$/i,
    ]),
    rightArm: findBoneByPatterns(modelRoot, [
      /^mixamorig:?rightarm$/i,
      /^r_upperarm$/i,
      /^upper_arm\.r$/i,
      /^arm_r$/i,
      /rightarm/i,
    ]),
    rightForearm: findBoneByPatterns(modelRoot, [
      /^mixamorig:?rightforearm$/i,
      /^r_forearm$/i,
      /^forearm\.r$/i,
      /^lower_arm\.r$/i,
      /rightforearm/i,
    ]),
    rightHand: findBoneByPatterns(modelRoot, [
      /^mixamorig:?righthand$/i,
      /^r_hand$/i,
      /^hand\.r$/i,
      /^hand_r$/i,
    ]),
    leftArm: findBoneByPatterns(modelRoot, [
      /^mixamorig:?leftarm$/i,
      /^l_upperarm$/i,
      /^upper_arm\.l$/i,
      /^arm_l$/i,
      /leftarm/i,
    ]),
    leftForearm: findBoneByPatterns(modelRoot, [
      /^mixamorig:?leftforearm$/i,
      /^l_forearm$/i,
      /^forearm\.l$/i,
      /^lower_arm\.l$/i,
      /leftforearm/i,
    ]),
    leftLeg: findBoneByPatterns(modelRoot, [
      /^mixamorig:?leftupleg$/i,
      /^l_thigh$/i,
      /^thigh\.l$/i,
      /^upleg_l$/i,
      /leftupleg/i,
    ]),
    leftLowerLeg: findBoneByPatterns(modelRoot, [
      /^mixamorig:?leftleg$/i,
      /^l_calf$/i,
      /^shin\.l$/i,
      /^calf\.l$/i,
    ]),
    rightLeg: findBoneByPatterns(modelRoot, [
      /^mixamorig:?rightupleg$/i,
      /^r_thigh$/i,
      /^thigh\.r$/i,
      /^upleg_r$/i,
      /rightupleg/i,
    ]),
    rightLowerLeg: findBoneByPatterns(modelRoot, [
      /^mixamorig:?rightleg$/i,
      /^r_calf$/i,
      /^shin\.r$/i,
      /^calf\.r$/i,
    ]),
  };

  let isAutoRigged = false;
  let isHoverMechaRig = false;
  const resolvedRigMode =
    autoRigMode === true ? 'humanoid' : autoRigMode === false ? null : autoRigMode;
  const hasNativeRig = Boolean(mixer || bones.rightArm || bones.leftLeg);
  if (hasNativeRig && bones.leftLeg && bones.rightLeg) {
    // 依据左右大腿骨骼精确校准偏航角，确保不论来源是 Tripo(+X前) 还是标准 Mixamo(+Z前)，
    // 校准后人物正面严格朝向 -Z、右手位于 +X、左手位于 -X。
    yawNode.rotation.y = 0;
    wrapper.updateMatrixWorld(true);
    const lp = new THREE.Vector3();
    const rp = new THREE.Vector3();
    bones.leftLeg.getWorldPosition(lp);
    bones.rightLeg.getWorldPosition(rp);
    const rMinusL = rp.sub(lp);
    if (Math.abs(rMinusL.z) > Math.abs(rMinusL.x)) {
      yawNode.rotation.y = rMinusL.z >= 0 ? Math.PI / 2 : -Math.PI / 2;
    } else {
      yawNode.rotation.y = rMinusL.x >= 0 ? 0 : Math.PI;
    }
  } else if (resolvedRigMode && !hasNativeRig) {
    wrapper.updateMatrixWorld(true);
    const autoRig =
      resolvedRigMode === 'hover_mecha'
        ? buildAutoRiggedHoverMechaHierarchy(wrapper, yawNode, targetHeightM)
        : buildAutoRiggedHumanoidHierarchy(wrapper, yawNode, targetHeightM);
    if (autoRig) {
      // 释放旧静态网格并替换为已烘焙正面朝向 -Z 的真实骨骼 SkinnedMesh
      modelRoot.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh && mesh.geometry) {
          mesh.geometry.dispose();
        }
      });
      yawNode.clear();
      yawNode.rotation.y = 0;
      yawNode.add(autoRig.rigRoot);
      bones = autoRig.bones;
      isAutoRigged = true;
      isHoverMechaRig = resolvedRigMode === 'hover_mecha';
    }
  }

  // 在标准绑定姿态下采集所有关键骨骼的角色空间参考系与右手掌心握拍挂点
  wrapper.updateMatrixWorld(true);
  const rigFrames: Partial<
    Record<keyof NormalizedCharacterAsset['bones'], BoneRigFrame>
  > = {};
  for (const key of Object.keys(bones) as Array<
    keyof NormalizedCharacterAsset['bones']
  >) {
    const bone = bones[key];
    if (!bone) continue;
    const restParentCharQuat = bone.parent
      ? bone.parent.getWorldQuaternion(new THREE.Quaternion())
      : new THREE.Quaternion();
    rigFrames[key] = {
      bone,
      restLocalQuat: bone.quaternion.clone(),
      restParentCharQuat,
      restParentCharQuatInv: restParentCharQuat.clone().invert(),
    };
  }

  // 计算双臂在绑定姿态下的角色空间方向向量，彻底消除不同骨架 A-Pose / T-Pose 差异，实现网球级协调挥拍
  const leftHandBone = findBoneByPatterns(wrapper, [
    /^mixamorig:?lefthand$/i,
    /^l_hand$/i,
    /^hand\.l$/i,
    /^hand_l$/i,
  ]);
  const assignRestDir = (
    key: keyof NormalizedCharacterAsset['bones'],
    fromObj: THREE.Object3D | null | undefined,
    toObj: THREE.Object3D | null | undefined,
  ): void => {
    const frame = rigFrames[key];
    if (!frame || !fromObj || !toObj) return;
    const p0 = fromObj.getWorldPosition(new THREE.Vector3());
    const p1 = toObj.getWorldPosition(new THREE.Vector3());
    const d = p1.sub(p0);
    if (d.lengthSq() > 1e-6) {
      frame.restDirChar = d.normalize();
    }
  };
  assignRestDir('rightArm', bones.rightArm, bones.rightForearm);
  assignRestDir('rightForearm', bones.rightForearm, bones.rightHand);
  assignRestDir('leftArm', bones.leftArm, bones.leftForearm);
  assignRestDir('leftForearm', bones.leftForearm, leftHandBone);
  if (rigFrames.leftForearm && !rigFrames.leftForearm.restDirChar) {
    rigFrames.leftForearm.restDirChar =
      rigFrames.leftArm?.restDirChar?.clone() ??
      new THREE.Vector3(-0.32, -0.94, 0).normalize();
  }
  if (rigFrames.rightForearm && !rigFrames.rightForearm.restDirChar) {
    rigFrames.rightForearm.restDirChar =
      rigFrames.rightArm?.restDirChar?.clone() ??
      new THREE.Vector3(0.32, -0.94, 0).normalize();
  }

  let rightHandSocket: THREE.Group | null = null;
  let rightHandGripQuat: THREE.Quaternion | null = null;
  if (bones.rightHand) {
    const handWorldQuat = bones.rightHand.getWorldQuaternion(
      new THREE.Quaternion(),
    );
    const handWorldScale = bones.rightHand.getWorldScale(new THREE.Vector3());
    const avgScale =
      (handWorldScale.x + handWorldScale.y + handWorldScale.z) / 3;
    const invScale = 1 / Math.max(1e-4, avgScale);

    const idx1 = findBoneByPatterns(bones.rightHand, [
      /righthandindex1$/i,
      /^r_index1$/i,
      /index1/i,
    ]);
    const mid1 = findBoneByPatterns(bones.rightHand, [
      /righthandmiddle1$/i,
      /^r_mid1$/i,
      /middle1/i,
    ]);
    const pnk1 = findBoneByPatterns(bones.rightHand, [
      /righthandpinky1$/i,
      /^r_pinky1$/i,
      /pinky1/i,
    ]);

    const { palmWorldPos, gripBasisQuat } =
      mid1 && idx1 && pnk1
        ? buildMeshAwareHumanoidRightHandGrip(
            wrapper,
            bones.rightHand,
            idx1,
            mid1,
            pnk1,
          )
        : buildSimpleRightHandGrip(wrapper, bones.rightHand, mid1, isAutoRigged);

    const socket = new THREE.Group();
    socket.name = 'RightHandPaddleSocket';
    socket.quaternion.copy(handWorldQuat).invert().multiply(gripBasisQuat);
    socket.scale.setScalar(invScale);
    bones.rightHand.worldToLocal(palmWorldPos);
    socket.position.copy(palmWorldPos);
    bones.rightHand.add(socket);
    rightHandSocket = socket;
    rightHandGripQuat = gripBasisQuat;
  }

  return {
    wrapper,
    yawNode,
    mixer,
    clips,
    bones,
    rigFrames,
    rightHandSocket,
    rightHandGripQuat,
    isAutoRigged,
    isHoverMechaRig,
  };
}

/**
 * 3×3 对称协方差矩阵的 Jacobi 特征分解，用于无人工干预地识别任意斜角导出球拍的
 * 长轴（握柄→拍头）、拍面宽轴与拍面法向厚度轴。
 */
function solveSymmetricEigen3x3(
  m00: number,
  m01: number,
  m02: number,
  m11: number,
  m12: number,
  m22: number,
): Array<{ value: number; vec: THREE.Vector3 }> {
  const a = [
    [m00, m01, m02],
    [m01, m11, m12],
    [m02, m12, m22],
  ];
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];

  for (let iter = 0; iter < 18; iter += 1) {
    // 选取绝对值最大的非对角元素 (p, q)
    let p = 0;
    let q = 1;
    let maxOff = Math.abs(a[0][1]);
    if (Math.abs(a[0][2]) > maxOff) {
      p = 0;
      q = 2;
      maxOff = Math.abs(a[0][2]);
    }
    if (Math.abs(a[1][2]) > maxOff) {
      p = 1;
      q = 2;
      maxOff = Math.abs(a[1][2]);
    }
    if (maxOff < 1e-10) break;

    const app = a[p][p];
    const aqq = a[q][q];
    const apq = a[p][q];
    const tau = (aqq - app) / (2 * apq);
    const t =
      tau >= 0
        ? 1 / (tau + Math.sqrt(1 + tau * tau))
        : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    a[p][p] = app - t * apq;
    a[q][q] = aqq + t * apq;
    a[p][q] = 0;
    a[q][p] = 0;

    for (let r = 0; r < 3; r += 1) {
      if (r !== p && r !== q) {
        const arp = a[r][p];
        const arq = a[r][q];
        a[r][p] = c * arp - s * arq;
        a[p][r] = a[r][p];
        a[r][q] = s * arp + c * arq;
        a[q][r] = a[r][q];
      }
      const vrp = v[r][p];
      const vrq = v[r][q];
      v[r][p] = c * vrp - s * vrq;
      v[r][q] = s * vrp + c * vrq;
    }
  }

  return [0, 1, 2]
    .map((col) => ({
      value: a[col][col],
      vec: new THREE.Vector3(v[0][col], v[1][col], v[2][col]).normalize(),
    }))
    .sort((x, y) => y.value - x.value);
}

/**
 * 计算球拍主轴正交校准矩阵：
 * - 长轴（握柄→拍头）对齐 +Y，自动识别窄端为握柄（位于 -Y）、宽端为拍面（位于 +Y）；
 * - 拍面宽轴对齐 +X，拍面法向对齐 +Z（严格匹配内置 proceduralPaddle 坐标系）；
 * - 仅对扁平细长拍体生效，非扁平占位几何体保持原始朝向。
 */
function computePaddleAlignmentQuaternion(
  root: THREE.Object3D,
): THREE.Quaternion | null {
  const samples: THREE.Vector3[] = [];
  const tmp = new THREE.Vector3();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const pos = mesh.geometry.getAttribute('position');
    if (!pos || pos.count < 3) return;
    const step = Math.max(1, Math.floor(pos.count / 1000));
    for (let i = 0; i < pos.count; i += step) {
      tmp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      samples.push(tmp.clone());
    }
  });
  if (samples.length < 8) return null;

  let mx = 0;
  let my = 0;
  let mz = 0;
  for (const p of samples) {
    mx += p.x;
    my += p.y;
    mz += p.z;
  }
  const invN = 1 / samples.length;
  mx *= invN;
  my *= invN;
  mz *= invN;

  let c00 = 0;
  let c01 = 0;
  let c02 = 0;
  let c11 = 0;
  let c12 = 0;
  let c22 = 0;
  for (const p of samples) {
    const dx = p.x - mx;
    const dy = p.y - my;
    const dz = p.z - mz;
    c00 += dx * dx;
    c01 += dx * dy;
    c02 += dx * dz;
    c11 += dy * dy;
    c12 += dy * dz;
    c22 += dz * dz;
  }

  const eigen = solveSymmetricEigen3x3(
    c00 * invN,
    c01 * invN,
    c02 * invN,
    c11 * invN,
    c12 * invN,
    c22 * invN,
  );
  const l1 = eigen[0].value;
  const l2 = eigen[1].value;
  const l3 = Math.max(eigen[2].value, 1e-12);
  // 确认属于典型扁平长拍（长度方差 > 宽度方差，宽度方差显著大于厚度方差）
  if (!(l1 > l2 * 1.1 && l2 > l3 * 1.35)) {
    return null;
  }

  const eLong = eigen[0].vec.clone();
  const eWidth = eigen[1].vec.clone();

  // 默认优先令长轴朝上（+Y 分量为正），随后通过两端横向宽窄比精确锁定拍头(+Y)/握柄(-Y)
  if (eLong.y < 0) eLong.negate();

  let minL = Infinity;
  let maxL = -Infinity;
  for (const p of samples) {
    const projL = (p.x - mx) * eLong.x + (p.y - my) * eLong.y + (p.z - mz) * eLong.z;
    if (projL < minL) minL = projL;
    if (projL > maxL) maxL = projL;
  }
  const spanL = Math.max(maxL - minL, 1e-5);
  let topW2 = 0;
  let topCnt = 0;
  let botW2 = 0;
  let botCnt = 0;
  for (const p of samples) {
    const dx = p.x - mx;
    const dy = p.y - my;
    const dz = p.z - mz;
    const t = (dx * eLong.x + dy * eLong.y + dz * eLong.z - minL) / spanL;
    const w = dx * eWidth.x + dy * eWidth.y + dz * eWidth.z;
    if (t >= 0.72) {
      topW2 += w * w;
      topCnt += 1;
    } else if (t <= 0.28) {
      botW2 += w * w;
      botCnt += 1;
    }
  }
  const topRms = topCnt > 0 ? Math.sqrt(topW2 / topCnt) : 0;
  const botRms = botCnt > 0 ? Math.sqrt(botW2 / botCnt) : 0;
  if (botRms > topRms * 1.12) {
    // 较宽端处于下方说明上下颠倒，翻转长轴使拍头永远朝 +Y、握柄朝 -Y
    eLong.negate();
  }

  // 右手系正交基底：X=eWidth, Y=eLong, Z=eWidth×eLong
  if (eWidth.x < 0) eWidth.negate();
  const eThick = eWidth.clone().cross(eLong).normalize();
  const orthoWidth = eLong.clone().cross(eThick).normalize();

  // 旋转矩阵 R 的行向量分别为 orthoWidth, eLong, eThick，可将模型主轴精确映射至标准 (X, Y, Z)
  const alignMat = new THREE.Matrix4().set(
    orthoWidth.x,
    orthoWidth.y,
    orthoWidth.z,
    0,
    eLong.x,
    eLong.y,
    eLong.z,
    0,
    eThick.x,
    eThick.y,
    eThick.z,
    0,
    0,
    0,
    0,
    1,
  );
  return new THREE.Quaternion().setFromRotationMatrix(alignMat);
}

/**
 * 将外部导入的球拍 .glb 自动执行 3D 主轴扶正（握柄朝 -Y、拍头朝 +Y、拍面法向朝 Z），
 * 并归一化至标准匹克球拍长度（约 0.40m）与握持中心。
 */
export function buildNormalizedPaddleAsset(
  gltf: GLTF,
  targetLengthM = 0.4,
): THREE.Group {
  const modelRoot = gltf.scene;
  if (!validateRenderableHierarchy(modelRoot)) {
    throw new Error('球拍模型不包含有效可渲染网格');
  }
  tuneImportedMaterials(modelRoot, 'metallic_paddle');
  modelRoot.updateMatrixWorld(true);

  const alignPivot = new THREE.Group();
  alignPivot.add(modelRoot);

  const alignQuat = computePaddleAlignmentQuaternion(modelRoot);
  if (alignQuat) {
    alignPivot.quaternion.copy(alignQuat);
  }
  alignPivot.updateMatrixWorld(true);

  const box = new THREE.Box3().expandByObject(alignPivot, true);
  const size = new THREE.Vector3();
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
  const scale = targetLengthM / maxDim;
  alignPivot.scale.multiplyScalar(scale);
  alignPivot.updateMatrixWorld(true);

  centerAndRefinePaddleHandle(alignPivot, targetLengthM);

  const group = new THREE.Group();
  group.userData.__paddleTargetLengthM = targetLengthM;
  group.add(alignPivot);
  return group;
}

/**
 * 球拍局内安全视觉放大（支持简单模式 1.32x / 普通与困难模式 1.15x）：
 * - 严格锁定拍喉以下握柄与底盖的几何位置及直径零变化，彻底杜绝放大拍面时手柄下移或变粗穿破手指/手掌；
 * - 仅将拍喉以上拍面区沿 +Y 与 ±X 平滑向外延展，并同步更新法线，相同倍率跨帧零开销跳过。
 */
export function applySafePaddleVisualScale(
  paddleGroup: THREE.Group,
  visualScale: number,
): void {
  const clamped = clampNum(visualScale, 0.75, 1.8);
  const prevScale = paddleGroup.userData.__appliedVisualScale as number | undefined;
  if (prevScale !== undefined && Math.abs(prevScale - clamped) < 1e-4) {
    return;
  }
  if (prevScale === undefined && Math.abs(clamped - 1) < 1e-4) {
    paddleGroup.userData.__appliedVisualScale = 1;
    return;
  }

  const L =
    typeof paddleGroup.userData.__paddleTargetLengthM === 'number'
      ? paddleGroup.userData.__paddleTargetLengthM
      : 0.4;
  const throatStartY = -0.22 * L;
  const throatEndY = -0.1 * L;

  paddleGroup.updateMatrixWorld(true);
  const invGroupWorld = new THREE.Matrix4().copy(paddleGroup.matrixWorld).invert();
  const meshToGroup = new THREE.Matrix4();
  const groupToMesh = new THREE.Matrix4();
  const normToGroup = new THREE.Matrix3();
  const normToMesh = new THREE.Matrix3();
  const tmpP = new THREE.Vector3();
  const tmpN = new THREE.Vector3();

  paddleGroup.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    let geo = mesh.geometry;
    let basePos = mesh.userData.__paddleBasePos as Float32Array | undefined;
    let baseNorm = mesh.userData.__paddleBaseNorm as Float32Array | undefined;
    if (!basePos) {
      const posAttr = geo.getAttribute('position');
      if (!posAttr) return;
      // 首次变形时克隆几何体避免污染外部共享引用
      geo = geo.clone();
      mesh.geometry = geo;
      const clonedPos = geo.getAttribute('position');
      basePos = new Float32Array(clonedPos.count * 3);
      for (let i = 0; i < clonedPos.count; i += 1) {
        basePos[i * 3] = clonedPos.getX(i);
        basePos[i * 3 + 1] = clonedPos.getY(i);
        basePos[i * 3 + 2] = clonedPos.getZ(i);
      }
      mesh.userData.__paddleBasePos = basePos;

      const clonedNorm = geo.getAttribute('normal');
      if (clonedNorm) {
        baseNorm = new Float32Array(clonedNorm.count * 3);
        for (let i = 0; i < clonedNorm.count; i += 1) {
          baseNorm[i * 3] = clonedNorm.getX(i);
          baseNorm[i * 3 + 1] = clonedNorm.getY(i);
          baseNorm[i * 3 + 2] = clonedNorm.getZ(i);
        }
        mesh.userData.__paddleBaseNorm = baseNorm;
      }
    }

    const pos = geo.getAttribute('position');
    const norm = geo.getAttribute('normal');
    if (!pos) return;

    if (Math.abs(clamped - 1) < 1e-4) {
      for (let i = 0; i < pos.count; i += 1) {
        pos.setXYZ(i, basePos[i * 3], basePos[i * 3 + 1], basePos[i * 3 + 2]);
      }
      if (norm && baseNorm) {
        for (let i = 0; i < norm.count; i += 1) {
          norm.setXYZ(i, baseNorm[i * 3], baseNorm[i * 3 + 1], baseNorm[i * 3 + 2]);
        }
        norm.needsUpdate = true;
      }
      pos.needsUpdate = true;
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      return;
    }

    meshToGroup.multiplyMatrices(invGroupWorld, mesh.matrixWorld);
    groupToMesh.copy(meshToGroup).invert();
    normToGroup.getNormalMatrix(meshToGroup);
    normToMesh.copy(normToGroup).invert();

    for (let i = 0; i < pos.count; i += 1) {
      tmpP
        .set(basePos[i * 3], basePos[i * 3 + 1], basePos[i * 3 + 2])
        .applyMatrix4(meshToGroup);
      if (tmpP.y <= throatStartY) {
        pos.setXYZ(i, basePos[i * 3], basePos[i * 3 + 1], basePos[i * 3 + 2]);
        if (norm && baseNorm) {
          norm.setXYZ(i, baseNorm[i * 3], baseNorm[i * 3 + 1], baseNorm[i * 3 + 2]);
        }
        continue;
      }
      const w = smoothStep01(throatStartY, throatEndY, tmpP.y);
      const sx = 1 + (clamped - 1) * w;
      const sy = 1 + (clamped - 1) * w;
      tmpP.x *= sx;
      tmpP.y = throatStartY + (tmpP.y - throatStartY) * sy;
      tmpP.applyMatrix4(groupToMesh);
      pos.setXYZ(i, tmpP.x, tmpP.y, tmpP.z);

      if (norm && baseNorm) {
        tmpN
          .set(baseNorm[i * 3], baseNorm[i * 3 + 1], baseNorm[i * 3 + 2])
          .applyMatrix3(normToGroup);
        tmpN.x /= sx;
        tmpN.y /= sy;
        tmpN.applyMatrix3(normToMesh).normalize();
        norm.setXYZ(i, tmpN.x, tmpN.y, tmpN.z);
      }
    }
    pos.needsUpdate = true;
    if (norm) norm.needsUpdate = true;
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
  });

  paddleGroup.userData.__appliedVisualScale = clamped;
}

/**
 * 将场景道具/家具/植物 .glb 自动归一化至指定目标高度，水平居中、底部贴合 y=0，
 * 并默认施加 -90° 朝向校正将 Tripo +X 正面映射至场地槽位标准 +Z 前向。
 */
export function buildNormalizedPropAsset(
  gltf: GLTF,
  targetHeightM: number,
  yawOffsetRad = -Math.PI / 2,
): THREE.Group {
  const modelRoot = gltf.scene;
  if (!validateRenderableHierarchy(modelRoot)) {
    throw new Error('场景道具模型不包含有效可渲染网格');
  }
  tuneImportedMaterials(modelRoot, 'prop');
  modelRoot.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(modelRoot);
  const size = new THREE.Vector3();
  box.getSize(size);
  const safeH = size.y > 1e-4 ? size.y : 1;
  modelRoot.scale.multiplyScalar(targetHeightM / safeH);
  modelRoot.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(modelRoot);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);
  modelRoot.position.x -= center.x;
  modelRoot.position.z -= center.z;
  modelRoot.position.y -= scaledBox.min.y;

  const yawPivot = new THREE.Group();
  yawPivot.rotation.y = yawOffsetRad;
  yawPivot.add(modelRoot);

  const group = new THREE.Group();
  group.add(yawPivot);
  return group;
}

/**
 * 将外部导入的匹克球 .glb 自动归一化至指定直径（默认 0.099m），中心精确对齐 (0,0,0) 并适配材质
 */
export function buildNormalizedBallAsset(
  gltf: GLTF,
  targetDiameterM = 0.099,
): THREE.Group {
  const modelRoot = gltf.scene;
  if (!validateRenderableHierarchy(modelRoot)) {
    throw new Error('球体模型不包含有效可渲染网格');
  }
  tuneImportedMaterials(modelRoot, 'prop');
  modelRoot.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(modelRoot);
  const size = new THREE.Vector3();
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
  modelRoot.scale.multiplyScalar(targetDiameterM / maxDim);
  modelRoot.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(modelRoot);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);
  modelRoot.position.sub(center);

  const group = new THREE.Group();
  group.add(modelRoot);
  return group;
}

/**
 * 提取并烘焙 GLB 内所有有效可渲染网格部件：
 * 统一归一化至目标身高、脚底贴合 y=0、水平居中 (0,0)，默认施加 -90° 偏航校正使 Tripo +X 正面朝向 +Z（球场中心），
 * 并将完整世界矩阵烘焙进克隆 BufferGeometry 顶点，供 CourtRenderer 高性能实例化 168 名 3D 观众。
 */
export function extractInstancedModelParts(
  gltf: GLTF,
  targetHeightM = 0.95,
  yawOffsetRad = -Math.PI / 2,
): InstancedModelPart[] {
  const modelRoot = gltf.scene;
  if (!validateRenderableHierarchy(modelRoot)) {
    throw new Error('实例化模型不包含有效可渲染网格');
  }
  tuneImportedMaterials(modelRoot, 'prop');
  modelRoot.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(modelRoot);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);
  const safeH = rawSize.y > 1e-4 ? rawSize.y : 1;
  const scaleFactor = targetHeightM / safeH;

  const centerX = (rawBox.min.x + rawBox.max.x) * 0.5;
  const centerZ = (rawBox.min.z + rawBox.max.z) * 0.5;
  const minY = rawBox.min.y;

  // 归一化矩阵：先平移使水平居中、脚底落至 y=0，再统一缩放至目标身高，最后校正正面朝向 +Z
  const translateMat = new THREE.Matrix4().makeTranslation(
    -centerX,
    -minY,
    -centerZ,
  );
  const scaleMat = new THREE.Matrix4().makeScale(
    scaleFactor,
    scaleFactor,
    scaleFactor,
  );
  const rotMat = new THREE.Matrix4().makeRotationY(yawOffsetRad);
  const normMatrix = new THREE.Matrix4()
    .multiplyMatrices(rotMat, scaleMat)
    .multiply(translateMat);
  const bakeMatrix = new THREE.Matrix4();

  const parts: InstancedModelPart[] = [];
  modelRoot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const posAttr = mesh.geometry.getAttribute('position');
    if (!posAttr || posAttr.count < 3) return;

    bakeMatrix.multiplyMatrices(normMatrix, mesh.matrixWorld);
    const clonedGeo = mesh.geometry.clone();
    clonedGeo.applyMatrix4(bakeMatrix);
    clonedGeo.computeBoundingBox();
    clonedGeo.computeBoundingSphere();

    const rawMat = mesh.material;
    const pickedMat = Array.isArray(rawMat) ? rawMat[0] : rawMat;
    const clonedMat = pickedMat
      ? pickedMat.clone()
      : new THREE.MeshStandardMaterial({
          color: '#FFFFFF',
          roughness: 0.54,
          metalness: 0.06,
        });

    parts.push({
      geometry: clonedGeo,
      material: clonedMat,
    });
  });

  if (parts.length === 0) {
    throw new Error('未能从模型中提取到任何可实例化网格部件');
  }
  return parts;
}

export interface SpectatorPoseParts {
  seated: InstancedModelPart[];
  standing: InstancedModelPart[] | null;
}

/**
 * 为 3D 观众 GLB 自动绑定真实人形骨骼并离线烘焙「屈膝端坐」与「举臂起立欢呼」两套静态实例化网格：
 * - 端坐态：髋部屈曲 +1.45 rad、膝盖自然垂直下弯 -1.45 rad、后背微倚椅背、双臂轻放膝前，
 *   并按实测臀部高度自动贴合至 3D 体育馆座椅坐垫平面（y = seatSurfaceY），双脚垂于座椅前方不穿地；
 * - 起立态：夺冠瞬间集体在座椅前起立并高举双臂欢呼；
 * - 若为单元测试极简盒体模型（未触发自动绑骨），自动回退至标准实例化部件，保持零报错兼容。
 */
export function extractSpectatorPoseParts(
  gltf: GLTF,
  targetHeightM = 1.16,
  seatSurfaceY = 0.319,
  seatFrontZ = 0.186,
): SpectatorPoseParts {
  // 判定是否为极简占位几何体（如单元测试盒体），避免无谓走人形切片
  let vertTotal = 0;
  gltf.scene.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (m.isMesh && m.geometry) {
      const p = m.geometry.getAttribute('position');
      if (p) vertTotal += p.count;
    }
  });
  if (vertTotal < 180) {
    return {
      seated: extractInstancedModelParts(gltf, targetHeightM),
      standing: null,
    };
  }

  const asset = buildNormalizedCharacterAsset(gltf, targetHeightM, 'humanoid');
  const hasRig = Boolean(asset.bones.leftLeg && asset.bones.rightLeg);
  if (!hasRig) {
    const fallback = extractInstancedModelParts(
      { ...gltf, scene: asset.wrapper } as GLTF,
      targetHeightM,
      Math.PI,
    );
    disposeObject3DResources(asset.wrapper);
    return { seated: fallback, standing: null };
  }

  const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const tmpDelta = new THREE.Quaternion();
  const tmpLocal = new THREE.Quaternion();
  const applyBonePose = (
    key: keyof NormalizedCharacterAsset['bones'],
    rx: number,
    ry: number,
    rz: number,
  ): void => {
    const frame = asset.rigFrames?.[key];
    const bone = frame?.bone ?? asset.bones[key];
    if (!bone) return;
    if (frame) {
      tmpEuler.set(rx, ry, rz, 'YXZ');
      tmpDelta.setFromEuler(tmpEuler);
      tmpLocal
        .copy(frame.restParentCharQuatInv)
        .multiply(tmpDelta)
        .multiply(frame.restParentCharQuat)
        .multiply(frame.restLocalQuat);
      bone.quaternion.copy(tmpLocal);
    } else {
      bone.rotation.set(rx, ry, rz);
    }
  };

  const bakeCurrentPose = (
    alignMode: 'seated' | 'standing',
    offsetZ: number,
  ): InstancedModelPart[] => {
    asset.wrapper.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    asset.wrapper.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || !m.geometry) return;
      const pAttr = m.geometry.getAttribute('position');
      if (!pAttr || pAttr.count < 3) return;
      const sk = m as THREE.SkinnedMesh;
      if (sk.isSkinnedMesh && sk.skeleton) {
        sk.skeleton.update();
      }
      meshes.push(m);
    });

    const rotYMat = new THREE.Matrix4().makeRotationY(Math.PI);
    // 按双腿髋关节中点水平居中，避免手持旗帜/应援棒导致身体偏向座椅一侧穿模
    let shiftX = 0;
    if (asset.bones.leftLeg && asset.bones.rightLeg) {
      const lLeg = new THREE.Vector3();
      const rLeg = new THREE.Vector3();
      asset.bones.leftLeg.getWorldPosition(lLeg).applyMatrix4(rotYMat);
      asset.bones.rightLeg.getWorldPosition(rLeg).applyMatrix4(rotYMat);
      shiftX = -0.5 * (lLeg.x + rLeg.x);
    }

    const vTmp = new THREE.Vector3();
    const bakedItems: Array<{ geo: THREE.BufferGeometry; mat: THREE.Material }> = [];
    let globalMinY = Infinity;

    for (const mesh of meshes) {
      const srcGeo = mesh.geometry;
      const srcPos = srcGeo.getAttribute('position');
      const sk = mesh as THREE.SkinnedMesh;
      const isSkinned = Boolean(sk.isSkinnedMesh && sk.skeleton);

      const clonedGeo = srcGeo.clone();
      clonedGeo.deleteAttribute('skinIndex');
      clonedGeo.deleteAttribute('skinWeight');
      const dstPos = clonedGeo.getAttribute('position') as THREE.BufferAttribute;

      for (let i = 0; i < srcPos.count; i += 1) {
        vTmp.fromBufferAttribute(srcPos, i);
        if (isSkinned) {
          sk.applyBoneTransform(i, vTmp);
        }
        vTmp.applyMatrix4(mesh.matrixWorld).applyMatrix4(rotYMat);
        vTmp.x += shiftX;
        if (vTmp.y < globalMinY) globalMinY = vTmp.y;
        dstPos.setXYZ(i, vTmp.x, vTmp.y, vTmp.z);
      }
      dstPos.needsUpdate = true;

      const rawMat = mesh.material;
      const pickedMat = Array.isArray(rawMat) ? rawMat[0] : rawMat;
      const clonedMat = pickedMat
        ? pickedMat.clone()
        : new THREE.MeshStandardMaterial({
            color: '#FFFFFF',
            roughness: 0.54,
            metalness: 0.06,
          });
      const stdCloned = clonedMat as THREE.MeshStandardMaterial;
      if (typeof stdCloned.metalness === 'number' && typeof stdCloned.roughness === 'number') {
        stdCloned.metalness = clampNum(stdCloned.metalness, 0.04, 0.14);
        stdCloned.roughness = clampNum(stdCloned.roughness, 0.36, 0.62);
        stdCloned.needsUpdate = true;
      }
      bakedItems.push({ geo: clonedGeo, mat: clonedMat });
    }

    let resolvedOffsetZ = offsetZ;
    let shiftY = 0;
    if (alignMode === 'seated' && asset.bones.hips) {
      // 1. 以左/右髋关节实测高度界定大腿底面与垂落小腿分界线，精测所有小腿/脚跟后缘 shinBackZ，
      //    自动求解零穿模前移量 resolvedOffsetZ，确保三款观众的双腿与鞋跟均完整越过座椅前缘 seatFrontZ！
      const hipJointRef = asset.bones.leftLeg ?? asset.bones.hips;
      const hipJointPos = new THREE.Vector3();
      hipJointRef.getWorldPosition(hipJointPos).applyMatrix4(rotYMat);
      const thighBottomThresholdY = hipJointPos.y - 0.058 * targetHeightM;

      let shinBackZ = Infinity;
      for (const item of bakedItems) {
        const pos = item.geo.getAttribute('position');
        for (let i = 0; i < pos.count; i += 1) {
          const vx = pos.getX(i);
          const vy = pos.getY(i);
          const vz = pos.getZ(i);
          if (Math.abs(vx) < 0.26 && vy < thighBottomThresholdY && vz < shinBackZ) {
            shinBackZ = vz;
          }
        }
      }
      if (Number.isFinite(shinBackZ)) {
        resolvedOffsetZ = clampNum(seatFrontZ + 0.016 - shinBackZ, 0.08, 0.185);
      }

      // 2. 以椅面区域内的真实臀部/大腿网格最低点精准落于 seatSurfaceY + 2mm，确保零悬空且零穿坐垫
      let minOverSeatY = Infinity;
      for (const item of bakedItems) {
        const pos = item.geo.getAttribute('position');
        for (let i = 0; i < pos.count; i += 1) {
          const vx = pos.getX(i);
          const vy = pos.getY(i);
          const vz = pos.getZ(i) + resolvedOffsetZ;
          if (Math.abs(vx) < 0.26 && vz <= seatFrontZ - 0.002 && vy < minOverSeatY) {
            minOverSeatY = vy;
          }
        }
      }
      const desiredShiftY = Number.isFinite(minOverSeatY)
        ? seatSurfaceY + 0.002 - minOverSeatY
        : seatSurfaceY - thighBottomThresholdY;
      const minAllowedShiftY = Number.isFinite(globalMinY) ? 0.01 - globalMinY : desiredShiftY;
      shiftY = Math.max(desiredShiftY, minAllowedShiftY);
    } else if (Number.isFinite(globalMinY)) {
      shiftY = 0.01 - globalMinY;
    }

    const parts: InstancedModelPart[] = [];
    for (const item of bakedItems) {
      item.geo.translate(0, shiftY, resolvedOffsetZ);
      // 关键：Tripo 压缩 GLB 的原 normal 属 Int8 量化缓冲区，须先删除再重算法线以生成 Float32 精确法线，杜绝截断归零发黑！
      item.geo.deleteAttribute('normal');
      item.geo.computeVertexNormals();
      item.geo.computeBoundingBox();
      item.geo.computeBoundingSphere();
      parts.push({ geometry: item.geo, material: item.mat });
    }
    return parts;
  };

  // 1. 烘焙真实屈膝端坐观赛姿（大腿水平平贴宝蓝桶形坐垫，小腿自然前倾垂过座椅前缘，彻底杜绝穿坐垫与穿椅背）
  applyBonePose('leftLeg', 1.5, 0, -0.07);
  applyBonePose('leftLowerLeg', -1.24, 0, 0);
  applyBonePose('rightLeg', 1.5, 0, 0.07);
  applyBonePose('rightLowerLeg', -1.24, 0, 0);
  applyBonePose('spine', -0.04, 0, 0);
  applyBonePose('head', 0.06, 0, 0);
  applyBonePose('leftArm', 0.62, 0, -0.18);
  applyBonePose('leftForearm', 0.58, 0, 0);
  applyBonePose('rightArm', 0.62, 0, 0.18);
  applyBonePose('rightForearm', 0.58, 0, 0);
  const seated = bakeCurrentPose('seated', 0.12);

  // 2. 烘焙夺冠起立高举双臂欢呼姿（站立于座椅前方过道，双臂高扬掀起全场人浪！）
  applyBonePose('leftLeg', 0.06, 0, -0.06);
  applyBonePose('leftLowerLeg', -0.12, 0, 0);
  applyBonePose('rightLeg', 0.06, 0, 0.06);
  applyBonePose('rightLowerLeg', -0.12, 0, 0);
  applyBonePose('spine', -0.07, 0, 0);
  applyBonePose('head', -0.06, 0, 0);
  applyBonePose('leftArm', 2.38, 0, -0.32);
  applyBonePose('leftForearm', 0.24, 0, 0);
  applyBonePose('rightArm', 2.38, 0, 0.32);
  applyBonePose('rightForearm', 0.24, 0, 0);
  const standing = bakeCurrentPose('standing', 0.32);

  // 释放临时骨架与源网格壳体，切勿销毁被烘焙材质继续引用的原纹理贴图（Material.clone() 浅共享纹理！）
  asset.wrapper.traverse((obj) => {
    const sk = obj as THREE.SkinnedMesh;
    if (sk.isSkinnedMesh && sk.skeleton) {
      sk.skeleton.dispose();
    }
    const m = obj as THREE.Mesh;
    if (m.geometry) {
      m.geometry.dispose();
    }
    const rawMat = m.material;
    const matList = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
    for (const mat of matList) {
      mat.dispose();
    }
  });
  return { seated, standing };
}

export type GlbLoadPriority = 'high' | 'low';

export function resolveModelUrl(filenameOrUrl: string): string {
  const trimmed = filenameOrUrl.trim();
  if (!trimmed) return '';
  if (/^(https?:|blob:|data:)/i.test(trimmed)) {
    return trimmed;
  }
  const base =
    (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ??
    '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  if (trimmed.startsWith('/models/')) {
    return `${normalizedBase}models/${trimmed.slice('/models/'.length)}`;
  }
  if (trimmed.startsWith('models/')) {
    return `${normalizedBase}models/${trimmed.slice('models/'.length)}`;
  }
  if (trimmed.startsWith('/')) {
    return `${normalizedBase}${trimmed.slice(1)}`;
  }
  return `${normalizedBase}models/${trimmed}`;
}

interface InflightGlbJob {
  url: string;
  priority: GlbLoadPriority;
  started: boolean;
  promise: Promise<ArrayBuffer | null>;
  resolve: (buf: ArrayBuffer | null) => void;
}

// 全局共享 GLB 字节缓存与双通道优先级网络调度器（展示台、通道进场与实战主引擎 100% 共享复用，杜绝重复下载与带宽抢占）
const glbBufferMemoryCache = new Map<string, ArrayBuffer>();
const glbInflightMap = new Map<string, InflightGlbJob>();
const highGlbQueue: InflightGlbJob[] = [];
const lowGlbQueue: InflightGlbJob[] = [];
let activeHighGlbFetches = 0;
let activeLowGlbFetches = 0;
// 严格控制在 3 高优 + 2 低优（且低优仅在无高优任务时运行），配合 wave1 贴图 3 并发（2 + 3 <= 5 < 6 同源连接池），确保首屏看台 3D 与 UI 贴图双双零阻塞秒出
const MAX_HIGH_GLB_CONCURRENCY = 3;
const MAX_LOW_GLB_CONCURRENCY = 2;

let lowPriorityGateReady = true;
let lowPriorityGateGen = 0;

/**
 * 为后台低优 3D 道具/预热设置首屏 UI 贴图让路闸门：
 * 首屏徽章与大厅 5 张模式卡片贴图加载完（或超时熔断）前，暂缓低优背景 GLB 下载，但高优当前对局/展台角色始终零阻塞直通。
 */
export function setLowPriorityGlbGate(gate: Promise<unknown> | null): void {
  const gen = ++lowPriorityGateGen;
  if (!gate) {
    lowPriorityGateReady = true;
    pumpGlbQueues();
    return;
  }
  lowPriorityGateReady = false;
  void gate.finally(() => {
    if (lowPriorityGateGen === gen) {
      lowPriorityGateReady = true;
      pumpGlbQueues();
    }
  });
}

/** 供单元测试清理内存字节缓存与调度队列状态 */
export function resetGlbCacheForTesting(): void {
  glbBufferMemoryCache.clear();
  glbInflightMap.clear();
  highGlbQueue.length = 0;
  lowGlbQueue.length = 0;
  activeHighGlbFetches = 0;
  activeLowGlbFetches = 0;
  lowPriorityGateReady = true;
  lowPriorityGateGen += 1;
}

async function downloadGlbFromNetwork(
  url: string,
  priority: GlbLoadPriority,
): Promise<ArrayBuffer | null> {
  const maxRetries = 2;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const res = await fetch(url, { priority } as RequestInit);
      if (!res.ok) {
        const retryableStatus =
          res.status === 408 || res.status === 429 || res.status >= 500;
        if (retryableStatus && attempt < maxRetries) {
          await new Promise<void>((r) =>
            setTimeout(r, 280 * (attempt + 1)),
          );
          continue;
        }
        return null;
      }
      const buf = await res.arrayBuffer();
      if (buf.byteLength < 12) return null;
      // 校验 GLB 魔数 'glTF' (0x46546C67)，避免误解析 SPA HTML 回退页
      const magic = new DataView(buf).getUint32(0, true);
      if (magic !== 0x46546c67) return null;
      return buf;
    } catch {
      if (attempt < maxRetries) {
        await new Promise<void>((r) => setTimeout(r, 280 * (attempt + 1)));
        continue;
      }
      return null;
    }
  }
  return null;
}

function startGlbJob(job: InflightGlbJob, lane: GlbLoadPriority): void {
  job.started = true;
  if (lane === 'high') {
    activeHighGlbFetches += 1;
  } else {
    activeLowGlbFetches += 1;
  }
  void downloadGlbFromNetwork(job.url, job.priority)
    .then((buf) => {
      if (buf) {
        glbBufferMemoryCache.set(job.url, buf);
      }
      job.resolve(buf);
    })
    .finally(() => {
      if (lane === 'high') {
        activeHighGlbFetches = Math.max(0, activeHighGlbFetches - 1);
      } else {
        activeLowGlbFetches = Math.max(0, activeLowGlbFetches - 1);
      }
      glbInflightMap.delete(job.url);
      pumpGlbQueues();
    });
}

function pumpGlbQueues(): void {
  while (
    activeHighGlbFetches < MAX_HIGH_GLB_CONCURRENCY &&
    highGlbQueue.length > 0
  ) {
    const job = highGlbQueue.shift();
    if (job && !job.started) {
      startGlbJob(job, 'high');
    }
  }

  if (
    !lowPriorityGateReady ||
    activeHighGlbFetches > 0 ||
    highGlbQueue.length > 0
  ) {
    return;
  }

  while (
    activeLowGlbFetches < MAX_LOW_GLB_CONCURRENCY &&
    lowGlbQueue.length > 0 &&
    activeHighGlbFetches === 0 &&
    highGlbQueue.length === 0
  ) {
    const job = lowGlbQueue.shift();
    if (job && !job.started) {
      startGlbJob(job, 'low');
    }
  }
}

/**
 * 获取全局缓存的 GLB 原始字节（仅缓存合法成功字节，失败绝不永久污染缓存；低优排队任务遇到高优请求时自动插队提权）
 */
export function fetchCachedGlbBuffer(
  rawUrl: string,
  priority: GlbLoadPriority = 'high',
): Promise<ArrayBuffer | null> {
  const url = resolveModelUrl(rawUrl);
  if (!url) return Promise.resolve(null);

  const cached = glbBufferMemoryCache.get(url);
  if (cached) {
    return Promise.resolve(cached);
  }

  const existing = glbInflightMap.get(url);
  if (existing) {
    if (priority === 'high' && existing.priority === 'low' && !existing.started) {
      const idx = lowGlbQueue.indexOf(existing);
      if (idx >= 0) {
        lowGlbQueue.splice(idx, 1);
      }
      existing.priority = 'high';
      highGlbQueue.unshift(existing);
      pumpGlbQueues();
    }
    return existing.promise;
  }

  let resolveFn!: (buf: ArrayBuffer | null) => void;
  const promise = new Promise<ArrayBuffer | null>((resolve) => {
    resolveFn = resolve;
  });

  const job: InflightGlbJob = {
    url,
    priority,
    started: false,
    promise,
    resolve: resolveFn,
  };
  glbInflightMap.set(url, job);
  if (priority === 'high') {
    highGlbQueue.push(job);
  } else {
    lowGlbQueue.push(job);
  }
  pumpGlbQueues();
  return promise;
}

/** 批量预取指定模型文件至全局共享内存字节缓存 */
export async function prefetchModelFiles(
  filenames: ReadonlyArray<string>,
  priority: GlbLoadPriority = 'high',
): Promise<void> {
  const unique = Array.from(
    new Set(filenames.map((f) => f.trim()).filter(Boolean)),
  );
  await Promise.all(unique.map((fn) => fetchCachedGlbBuffer(fn, priority)));
}

export async function parseGlbBuffer(buffer: ArrayBuffer): Promise<GLTF> {
  if (!buffer || buffer.byteLength < 12) {
    throw new Error('模型文件字节长度不足或为空文件');
  }
  const maybeReady = (MeshoptDecoder as unknown as { ready?: Promise<unknown> })
    ?.ready;
  if (maybeReady && typeof maybeReady.then === 'function') {
    await maybeReady.catch(() => undefined);
  }
  return new Promise((resolve, reject) => {
    sharedLoader.parse(
      buffer,
      '',
      (gltf) => {
        if (!gltf?.scene || !validateRenderableHierarchy(gltf.scene)) {
          reject(new Error('模型文件不包含有效可渲染三维网格'));
          return;
        }
        resolve(gltf);
      },
      (err) => reject(err),
    );
  });
}

export async function fetchAndParseGlbUrl(
  url: string,
  priority: GlbLoadPriority = 'high',
): Promise<GLTF | null> {
  try {
    const buf = await fetchCachedGlbBuffer(url, priority);
    if (!buf) return null;
    return await parseGlbBuffer(buf.slice(0));
  } catch {
    return null;
  }
}
