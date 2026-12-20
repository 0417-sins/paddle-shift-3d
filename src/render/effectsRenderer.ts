import * as THREE from 'three';
import { ContactZone, ShotType, TimingQuality, Vec3 } from '../types/gameTypes';

export type TrailTier = 'subtle' | 'heavy' | 'ultimate';

export interface ShotTrailStyle {
  color: string;
  width: number;
  /** 是否开启球体立体彗尾：普通击球带轻盈短尾，重击放大增强，破界绝技触发特大等离子流光特效 */
  enabled: boolean;
  /** 拖尾特效等级：subtle(普通轻柔短尾) / heavy(重击高燃大尾) / ultimate(绝技超大星环流光) */
  tier: TrailTier;
  /** 拖尾采样长度上限 */
  maxPoints: number;
  /** 拖尾透明度强度系数 */
  opacityScale: number;
}

/** 按击球球型、时机与接触圈返回三级立体球形彗尾配置（普通轻盈短尾 / 重击饱满满燃 / 技能特大破界） */
export function getShotTrailStyle(
  shotType: ShotType,
  timing: TimingQuality,
  contactZone?: ContactZone,
  speed = 0,
): ShotTrailStyle {
  if (contactZone === 'red') {
    return {
      color: '#EF4444',
      width: 0.06,
      enabled: true,
      tier: 'subtle',
      maxPoints: 7,
      opacityScale: 0.44,
    };
  }
  if (shotType === 'overdrive') {
    return {
      color: '#FF2E93',
      width: 0.34,
      enabled: true,
      tier: 'ultimate',
      maxPoints: 34,
      opacityScale: 1.28,
    };
  }
  if (shotType === 'smash') {
    return {
      color: '#FF7B1C',
      width: 0.23,
      enabled: true,
      tier: 'heavy',
      maxPoints: 24,
      opacityScale: 1.05,
    };
  }
  if (shotType === 'curve') {
    return {
      color: '#00E5FF',
      width: 0.19,
      enabled: true,
      tier: 'heavy',
      maxPoints: 22,
      opacityScale: 0.96,
    };
  }
  if (shotType === 'dink') {
    return {
      color: '#14E6B8',
      width: 0.095,
      enabled: true,
      tier: 'subtle',
      maxPoints: 10,
      opacityScale: 0.56,
    };
  }
  if (shotType === 'lob') {
    return {
      color: '#B266FF',
      width: 0.11,
      enabled: true,
      tier: 'subtle',
      maxPoints: 12,
      opacityScale: 0.62,
    };
  }
  if (shotType === 'serve') {
    return {
      color: '#C4FF0E',
      width: 0.105,
      enabled: true,
      tier: 'subtle',
      maxPoints: 11,
      opacityScale: 0.6,
    };
  }
  if (shotType === 'drive' && (timing === 'PERFECT' || speed >= 18.2)) {
    const heavyBonus = speed >= 21.2 ? 0.03 : 0;
    return {
      color: '#FFE033',
      width: 0.18 + heavyBonus,
      enabled: true,
      tier: 'heavy',
      maxPoints: 22,
      opacityScale: 0.98,
    };
  }
  return {
    color: '#38BDF8',
    width: 0.105,
    enabled: true,
    tier: 'subtle',
    maxPoints: 11,
    opacityScale: 0.62,
  };
}

interface SparkSlot {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  life: number;
  gravity: number;
  spinRate: number;
  active: boolean;
}

interface RippleSlot {
  mesh: THREE.Mesh;
  age: number;
  life: number;
  maxScale: number;
  active: boolean;
}

interface ShockwaveSlot {
  mesh: THREE.Mesh;
  age: number;
  life: number;
  maxScale: number;
  active: boolean;
}

interface SwingSlashSlot {
  group: THREE.Group;
  outerMat: THREE.MeshBasicMaterial;
  coreMat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  spinSign: number;
  active: boolean;
}

const MAX_TRAIL_POINTS = 36;
const MAX_SPARKS = 84;
const MAX_RIPPLES = 14;
const MAX_SHOCKWAVES = 10;
const MAX_SWING_SLASHES = 8;
const MAX_ULT_TRAIL_RINGS = 6;

/**
 * 商业级 3D 打击感与高燃技能特效渲染器：
 * - 双层高亮能量彗尾（外层高饱和光晕 + 内层炽白核心）
 * - 拍面击球三维空气冲击波光环（面向球速方向爆裂扩散）
 * - 扩展火花 / 鱼跃尘浪 / 夺冠礼花彩色粒子池
 * - 角色大招蓄能光柱与螺旋元素气场环（配合慢动作特写镜头炫酷拉满）
 */
export class EffectsRenderer {
  private readonly trailPoints: THREE.Vector3[] = [];
  private readonly trailAuraMesh: THREE.Mesh;
  private readonly trailMesh: THREE.Mesh;
  private readonly trailCoreMesh: THREE.Mesh;
  private readonly trailBeads: THREE.Mesh[] = [];
  private readonly trailUltRings: THREE.Mesh[] = [];
  private readonly trailAuraPositions: Float32Array;
  private readonly trailPositions: Float32Array;
  private readonly trailCorePositions: Float32Array;
  private readonly trailAuraColors: Float32Array;
  private readonly trailColors: Float32Array;
  private readonly trailCoreColors: Float32Array;
  private trailColor = new THREE.Color('#38BDF8');
  private trailWidth = 0.105;
  private trailEnabled = true;
  private trailTier: TrailTier = 'subtle';
  private trailMaxPoints = 11;
  private trailOpacityScale = 0.62;
  private trailSampleAccum = 0;
  private trailSparkStep = 0;
  private trailAnimClock = 0;

  private readonly sparks: SparkSlot[] = [];
  private readonly ripples: RippleSlot[] = [];
  private readonly shockwaves: ShockwaveSlot[] = [];
  private readonly swingSlashes: SwingSlashSlot[] = [];

  // 角色开大招时的 3D 蓄能光柱 + 双层元素旋涡光环
  private readonly ultAuraGroup = new THREE.Group();
  private readonly ultPillarMesh: THREE.Mesh;
  private readonly ultRingOuter: THREE.Mesh;
  private readonly ultRingInner: THREE.Mesh;
  private ultAuraTimer = 0;
  private ultAuraDuration = 0;

  constructor(scene: THREE.Scene) {
    // 1. 三层炫彩光感能量彗尾（超宽柔光外晕 + 高饱和流光主带 + 炽白闪电内核）
    const vertCount = MAX_TRAIL_POINTS * 2;
    this.trailAuraPositions = new Float32Array(vertCount * 3);
    this.trailPositions = new Float32Array(vertCount * 3);
    this.trailCorePositions = new Float32Array(vertCount * 3);
    this.trailAuraColors = new Float32Array(vertCount * 4);
    this.trailColors = new Float32Array(vertCount * 4);
    this.trailCoreColors = new Float32Array(vertCount * 4);
    const indices: number[] = [];
    for (let i = 0; i < MAX_TRAIL_POINTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    const buildRibbon = (
      positions: Float32Array,
      colors: Float32Array,
    ): THREE.Mesh => {
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geom.setAttribute('color', new THREE.BufferAttribute(colors, 4));
      geom.setIndex(indices);
      geom.setDrawRange(0, 0);
      const mat = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    };

    this.trailAuraMesh = buildRibbon(this.trailAuraPositions, this.trailAuraColors);
    this.trailMesh = buildRibbon(this.trailPositions, this.trailColors);
    this.trailCoreMesh = buildRibbon(this.trailCorePositions, this.trailCoreColors);

    // 1.5 贴合圆形球体的渐缩球形流光尾珠（10 颗与十字锥形核心无缝融合，告别生硬扁平矩形条！）
    const beadGeo = new THREE.SphereGeometry(1, 14, 12);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#38BDF8',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const bead = new THREE.Mesh(beadGeo, mat);
      bead.visible = false;
      scene.add(bead);
      this.trailBeads.push(bead);
    }

    // 1.6 破界绝技专属 3D 音爆等离子光环阵（沿球路立体穿透排布，释放技能时视觉规模拉满！）
    const ultRingGeo = new THREE.TorusGeometry(1, 0.12, 10, 28);
    for (let i = 0; i < MAX_ULT_TRAIL_RINGS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#FF2E93',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const ring = new THREE.Mesh(ultRingGeo, mat);
      ring.visible = false;
      scene.add(ring);
      this.trailUltRings.push(ring);
    }

    // 2. 击球火花 / 礼花粒子池（64 颗）
    const sparkGeo = new THREE.OctahedronGeometry(0.046, 0);
    for (let i = 0; i < MAX_SPARKS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#FFE033',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(sparkGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.sparks.push({
        mesh,
        vel: new THREE.Vector3(),
        age: 0,
        life: 0.28,
        gravity: 0,
        spinRate: 6,
        active: false,
      });
    }

    // 3. 地面扩散光波纹 / 鱼跃气浪圈池
    const rippleGeo = new THREE.RingGeometry(0.14, 0.24, 36);
    for (let i = 0; i < MAX_RIPPLES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#22C55E',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(rippleGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.018;
      mesh.visible = false;
      scene.add(mesh);
      this.ripples.push({
        mesh,
        age: 0,
        life: 0.4,
        maxScale: 2.6,
        active: false,
      });
    }

    // 4. 击球瞬间垂直 3D 空气冲击波环（重抽 / 暴扣 / 弹反 / 大招立体炸裂）
    const shockGeo = new THREE.RingGeometry(0.12, 0.28, 32);
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#FFFFFF',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(shockGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.shockwaves.push({
        mesh,
        age: 0,
        life: 0.28,
        maxScale: 3.4,
        active: false,
      });
    }

    // 4.5 挥拍击球三维能量斩击光弧（零泛光负担，主机级街机运动打击张力）
    const slashOuterGeo = new THREE.RingGeometry(0.46, 0.92, 24, 1, -0.45, Math.PI * 0.92);
    const slashCoreGeo = new THREE.RingGeometry(0.62, 0.78, 24, 1, -0.35, Math.PI * 0.82);
    for (let i = 0; i < MAX_SWING_SLASHES; i++) {
      const group = new THREE.Group();
      const outerMat = new THREE.MeshBasicMaterial({
        color: '#38BDF8',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const coreMat = new THREE.MeshBasicMaterial({
        color: '#FFFFFF',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const outerMesh = new THREE.Mesh(slashOuterGeo, outerMat);
      const coreMesh = new THREE.Mesh(slashCoreGeo, coreMat);
      coreMesh.position.z = 0.01;
      group.add(outerMesh, coreMesh);
      group.visible = false;
      scene.add(group);
      this.swingSlashes.push({
        group,
        outerMat,
        coreMat,
        age: 0,
        life: 0.22,
        spinSign: 1,
        active: false,
      });
    }

    // 5. 超级宏大规模的破界绝技 3D 元素能量光柱与双层旋转魔纹光环（视觉冲击力翻倍！）
    this.ultPillarMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(1.35, 1.85, 7.2, 28, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#FF7B24',
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.ultPillarMesh.position.y = 3.6;
    this.ultAuraGroup.add(this.ultPillarMesh);

    this.ultRingOuter = new THREE.Mesh(
      new THREE.RingGeometry(1.45, 2.35, 48),
      new THREE.MeshBasicMaterial({
        color: '#FFE066',
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.ultRingOuter.rotation.x = -Math.PI / 2;
    this.ultRingOuter.position.y = 0.05;
    this.ultAuraGroup.add(this.ultRingOuter);

    this.ultRingInner = new THREE.Mesh(
      new THREE.TorusGeometry(1.65, 0.085, 12, 42),
      new THREE.MeshBasicMaterial({
        color: '#FFFFFF',
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.ultRingInner.rotation.x = Math.PI / 2;
    this.ultRingInner.position.y = 0.92;
    this.ultAuraGroup.add(this.ultRingInner);

    this.ultAuraGroup.visible = false;
    scene.add(this.ultAuraGroup);
  }

  public setTrailStyle(
    color: string,
    width: number,
    enabled = true,
    tier?: TrailTier,
    maxPoints?: number,
    opacityScale?: number,
  ): void {
    this.trailColor.set(color);
    this.trailWidth = width;
    this.trailEnabled = enabled;
    const resolvedTier: TrailTier =
      tier ?? (width >= 0.3 ? 'ultimate' : width >= 0.16 ? 'heavy' : 'subtle');
    this.trailTier = resolvedTier;
    this.trailMaxPoints = Math.min(
      MAX_TRAIL_POINTS,
      Math.max(
        5,
        maxPoints ??
          (resolvedTier === 'ultimate' ? 34 : resolvedTier === 'heavy' ? 22 : 11),
      ),
    );
    this.trailOpacityScale =
      opacityScale ??
      (resolvedTier === 'ultimate' ? 1.25 : resolvedTier === 'heavy' ? 1.0 : 0.6);
    if (!enabled) {
      this.clearTrail();
    } else if (this.trailPoints.length > this.trailMaxPoints) {
      this.trailPoints.splice(0, this.trailPoints.length - this.trailMaxPoints);
    }
  }

  public clearTrail(): void {
    this.trailPoints.length = 0;
    this.trailAuraMesh.visible = false;
    this.trailMesh.visible = false;
    this.trailCoreMesh.visible = false;
    for (const bead of this.trailBeads) {
      bead.visible = false;
    }
    for (const ring of this.trailUltRings) {
      ring.visible = false;
    }
    this.trailSampleAccum = 0;
    this.trailSparkStep = 0;
  }

  /** 推入当前球位：三级球形立体彗尾（普通轻盈短尾 / 重击高燃大尾 / 破界绝技超大星环流光） */
  public pushBallPos(pos: Vec3, active: boolean): void {
    if (!active || !this.trailEnabled) {
      if (this.trailPoints.length > 0) {
        this.trailPoints.shift();
        this.rebuildTrailGeometry();
      }
      return;
    }

    const minSpacing =
      this.trailTier === 'ultimate' ? 0.048 : this.trailTier === 'heavy' ? 0.055 : 0.068;
    const last = this.trailPoints[this.trailPoints.length - 1];
    if (
      !last ||
      Math.hypot(pos.x - last.x, pos.y - last.y, pos.z - last.z) >= minSpacing
    ) {
      this.trailPoints.push(new THREE.Vector3(pos.x, pos.y, pos.z));
      while (this.trailPoints.length > this.trailMaxPoints) {
        this.trailPoints.shift();
      }
      this.trailSparkStep += 1;
      if (this.trailTier === 'ultimate') {
        // 破界绝技球飞行沿途持续喷涌双倍等离子星芒火花
        this.spawnTrailGlint(pos, true);
        if (this.trailSparkStep % 2 === 0) {
          this.spawnTrailGlint(pos, true);
        }
      } else if (this.trailTier === 'heavy') {
        if (this.trailSparkStep % 2 === 0) {
          this.spawnTrailGlint(pos, false);
        }
      }
    }
    this.rebuildTrailGeometry();
  }

  private spawnTrailGlint(pos: Vec3, isUltimate = false): void {
    for (const slot of this.sparks) {
      if (slot.active) continue;
      slot.active = true;
      slot.age = 0;
      slot.life = isUltimate ? 0.42 : 0.24;
      slot.gravity = isUltimate ? 0.45 : 0.9;
      slot.spinRate = isUltimate ? 16 : 11;
      const jitter = this.trailWidth * (isUltimate ? 0.95 : 0.5);
      slot.mesh.position.set(
        pos.x + (Math.random() - 0.5) * jitter,
        pos.y + (Math.random() - 0.5) * jitter,
        pos.z + (Math.random() - 0.5) * jitter,
      );
      slot.mesh.scale.setScalar(isUltimate ? 1.55 : 0.85);
      slot.mesh.visible = true;
      (slot.mesh.material as THREE.MeshBasicMaterial).color.set(
        Math.random() < (isUltimate ? 0.45 : 0.35)
          ? '#FFFFFF'
          : `#${this.trailColor.getHexString()}`,
      );
      (slot.mesh.material as THREE.MeshBasicMaterial).opacity = isUltimate ? 1.0 : 0.92;
      const spread = isUltimate ? 2.4 : 1.15;
      slot.vel.set(
        (Math.random() - 0.5) * spread,
        (isUltimate ? 0.5 : 0.32) + Math.random() * (isUltimate ? 1.4 : 0.75),
        (Math.random() - 0.5) * spread,
      );
      return;
    }
  }

  private rebuildTrailGeometry(): void {
    const count = this.trailPoints.length;
    if (count < 2) {
      this.trailAuraMesh.visible = false;
      this.trailMesh.visible = false;
      this.trailCoreMesh.visible = false;
      for (const bead of this.trailBeads) {
        bead.visible = false;
      }
      for (const ring of this.trailUltRings) {
        ring.visible = false;
      }
      return;
    }

    const isUltimate = this.trailTier === 'ultimate';
    const isHeavy = this.trailTier === 'heavy';
    this.trailAuraMesh.visible = true;
    this.trailMesh.visible = true;
    this.trailCoreMesh.visible = true;
    const r = this.trailColor.r;
    const g = this.trailColor.g;
    const b = this.trailColor.b;

    const tangent = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3();
    const orthoUp = new THREE.Vector3();
    const zAxis = new THREE.Vector3(0, 0, 1);

    const radiusMult = isUltimate ? 0.92 : isHeavy ? 0.68 : 0.5;
    const coreRatio = isUltimate ? 0.46 : isHeavy ? 0.42 : 0.34;
    const opScale = this.trailOpacityScale;

    for (let i = 0; i < count; i++) {
      const p = this.trailPoints[i];
      const prev = this.trailPoints[Math.max(0, i - 1)];
      const next = this.trailPoints[Math.min(count - 1, i + 1)];
      tangent.subVectors(next, prev);
      if (tangent.lengthSq() < 1e-8) {
        tangent.set(0, 0, -1);
      } else {
        tangent.normalize();
      }
      side.crossVectors(tangent, up);
      if (side.lengthSq() < 1e-4) {
        side.set(1, 0, 0);
      } else {
        side.normalize();
      }
      // 正交竖向翼：与水平翼正交交叉形成真正的三维圆形管状/水滴锥形尾迹，从任何角度看都紧密贴合圆球！
      orthoUp.crossVectors(side, tangent).normalize();

      const progress = i / (count - 1);
      // 球头端严格贴合圆形匹克球半径，尾端自然收尖成水滴彗尾；绝技附加高速波动脉冲
      const taper = Math.pow(progress, isUltimate ? 1.05 : isHeavy ? 1.25 : 1.55);
      const ultPulse = isUltimate
        ? 1 + Math.sin(this.trailAnimClock * 26 - progress * 9) * 0.16
        : 1;
      const radiusH = this.trailWidth * radiusMult * taper * ultPulse;
      const radiusV = this.trailWidth * radiusMult * taper * ultPulse;
      const coreR = radiusH * coreRatio;
      const alpha = Math.min(1, progress * progress * 0.72 * opScale);
      const coreAlpha = Math.min(1, progress * progress * 0.9 * opScale);

      const idxA = i * 2;
      const idxB = idxA + 1;

      // 水平截面羽带
      this.trailPositions[idxA * 3] = p.x - side.x * radiusH;
      this.trailPositions[idxA * 3 + 1] = p.y - side.y * radiusH;
      this.trailPositions[idxA * 3 + 2] = p.z - side.z * radiusH;

      this.trailPositions[idxB * 3] = p.x + side.x * radiusH;
      this.trailPositions[idxB * 3 + 1] = p.y + side.y * radiusH;
      this.trailPositions[idxB * 3 + 2] = p.z + side.z * radiusH;

      // 竖直正交截面羽带（与水平带十字立体包裹球体）
      this.trailAuraPositions[idxA * 3] = p.x - orthoUp.x * radiusV;
      this.trailAuraPositions[idxA * 3 + 1] = p.y - orthoUp.y * radiusV;
      this.trailAuraPositions[idxA * 3 + 2] = p.z - orthoUp.z * radiusV;

      this.trailAuraPositions[idxB * 3] = p.x + orthoUp.x * radiusV;
      this.trailAuraPositions[idxB * 3 + 1] = p.y + orthoUp.y * radiusV;
      this.trailAuraPositions[idxB * 3 + 2] = p.z + orthoUp.z * radiusV;

      // 炽白细光芯
      this.trailCorePositions[idxA * 3] = p.x - side.x * coreR;
      this.trailCorePositions[idxA * 3 + 1] = p.y - side.y * coreR;
      this.trailCorePositions[idxA * 3 + 2] = p.z - side.z * coreR;

      this.trailCorePositions[idxB * 3] = p.x + side.x * coreR;
      this.trailCorePositions[idxB * 3 + 1] = p.y + side.y * coreR;
      this.trailCorePositions[idxB * 3 + 2] = p.z + side.z * coreR;

      this.trailAuraColors[idxA * 4] = r;
      this.trailAuraColors[idxA * 4 + 1] = g;
      this.trailAuraColors[idxA * 4 + 2] = b;
      this.trailAuraColors[idxA * 4 + 3] = alpha * 0.88;

      this.trailAuraColors[idxB * 4] = r;
      this.trailAuraColors[idxB * 4 + 1] = g;
      this.trailAuraColors[idxB * 4 + 2] = b;
      this.trailAuraColors[idxB * 4 + 3] = alpha * 0.88;

      this.trailColors[idxA * 4] = r;
      this.trailColors[idxA * 4 + 1] = g;
      this.trailColors[idxA * 4 + 2] = b;
      this.trailColors[idxA * 4 + 3] = alpha;

      this.trailColors[idxB * 4] = r;
      this.trailColors[idxB * 4 + 1] = g;
      this.trailColors[idxB * 4 + 2] = b;
      this.trailColors[idxB * 4 + 3] = alpha;

      this.trailCoreColors[idxA * 4] = 1;
      this.trailCoreColors[idxA * 4 + 1] = 1;
      this.trailCoreColors[idxA * 4 + 2] = 1;
      this.trailCoreColors[idxA * 4 + 3] = coreAlpha;

      this.trailCoreColors[idxB * 4] = 1;
      this.trailCoreColors[idxB * 4 + 1] = 1;
      this.trailCoreColors[idxB * 4 + 2] = 1;
      this.trailCoreColors[idxB * 4 + 3] = coreAlpha;
    }

    // 同步更新渐缩球形流光残影：普通击球仅 4 颗轻柔球影、重击 8 颗高能光珠、绝技全 10 颗超巨能量球核！
    const beadCount = this.trailBeads.length;
    const activeBeadCount = isUltimate ? beadCount : isHeavy ? 8 : 4;
    for (let bi = 0; bi < beadCount; bi++) {
      const bead = this.trailBeads[bi];
      if (bi < beadCount - activeBeadCount || count < 3) {
        bead.visible = false;
        continue;
      }
      const localIdx = bi - (beadCount - activeBeadCount);
      const tNorm = (localIdx + 1) / (activeBeadCount + 1);
      const ptIdx = Math.min(count - 1, Math.floor(tNorm * (count - 1)));
      const pt = this.trailPoints[ptIdx];
      if (!pt) {
        bead.visible = false;
        continue;
      }
      const beadScaleMult = isUltimate ? 0.72 : isHeavy ? 0.52 : 0.44;
      const sphereR = Math.max(
        0.018,
        this.trailWidth * beadScaleMult * Math.pow(tNorm, isUltimate ? 0.95 : 1.2),
      );
      bead.position.copy(pt);
      bead.scale.setScalar(sphereR);
      const bMat = bead.material as THREE.MeshBasicMaterial;
      bMat.color.copy(this.trailColor);
      if (bi >= beadCount - 2) {
        bMat.color.lerp(new THREE.Color('#FFFFFF'), isUltimate ? 0.62 : 0.42);
      }
      bMat.opacity = Math.min(
        0.92,
        Math.pow(tNorm, 1.35) * (isUltimate ? 0.72 : isHeavy ? 0.5 : 0.34),
      );
      bead.visible = true;
    }

    // 破界绝技专属 3D 穿云音爆环：沿飞行轨迹等距套在球体尾部，高速扩张旋转形成极致大招奇观！
    for (let ri = 0; ri < this.trailUltRings.length; ri++) {
      const ring = this.trailUltRings[ri];
      if (!isUltimate || count < 5) {
        ring.visible = false;
        continue;
      }
      const tNorm = 0.24 + (ri / Math.max(1, this.trailUltRings.length - 1)) * 0.72;
      const ptIdx = Math.min(count - 2, Math.max(1, Math.floor(tNorm * (count - 1))));
      const pt = this.trailPoints[ptIdx];
      const prev = this.trailPoints[ptIdx - 1];
      const next = this.trailPoints[ptIdx + 1];
      tangent.subVectors(next, prev);
      if (tangent.lengthSq() < 1e-8) {
        tangent.set(0, 0, -1);
      } else {
        tangent.normalize();
      }
      ring.position.copy(pt);
      ring.quaternion.setFromUnitVectors(zAxis, tangent);
      const ringRadius =
        (0.14 + (1 - tNorm) * 0.34) *
        (1 + Math.sin(this.trailAnimClock * 20 + ri * 1.3) * 0.14);
      ring.scale.set(ringRadius, ringRadius, ringRadius * 0.65);
      const rMat = ring.material as THREE.MeshBasicMaterial;
      rMat.color.copy(this.trailColor);
      if (ri % 2 === 1) {
        rMat.color.lerp(new THREE.Color('#FFFFFF'), 0.55);
      }
      rMat.opacity = Math.min(0.9, Math.pow(tNorm, 0.85) * 0.82);
      ring.visible = true;
    }

    for (const mesh of [this.trailAuraMesh, this.trailMesh, this.trailCoreMesh]) {
      (mesh.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (mesh.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
      mesh.geometry.setDrawRange(0, (count - 1) * 6);
    }
  }

  /** 在击球瞬间爆发立体能量星芒与定向冲击波光环 */
  public spawnHitBurst(pos: Vec3, color: string, intensity = 1): void {
    const count = Math.min(22, Math.max(8, Math.round(8 + intensity * 7)));
    let spawned = 0;
    for (const slot of this.sparks) {
      if (slot.active) continue;
      slot.active = true;
      slot.age = 0;
      slot.life = 0.22 + Math.random() * 0.16;
      slot.gravity = 4.2;
      slot.spinRate = 8 + Math.random() * 8;
      slot.mesh.position.set(pos.x, pos.y, pos.z);
      slot.mesh.scale.setScalar(0.85 + intensity * 0.45);
      slot.mesh.visible = true;
      (slot.mesh.material as THREE.MeshBasicMaterial).color.set(
        spawned % 3 === 0 ? '#FFFFFF' : color,
      );
      (slot.mesh.material as THREE.MeshBasicMaterial).opacity = 0.98;

      const theta = (Math.PI * 2 * spawned) / count + (Math.random() - 0.5) * 0.45;
      const spd = (2.6 + Math.random() * 3.2) * (0.75 + intensity * 0.52);
      slot.vel.set(
        Math.cos(theta) * spd,
        (Math.random() * 0.9 + 0.15) * spd * 0.72,
        Math.sin(theta) * spd,
      );

      spawned += 1;
      if (spawned >= count) break;
    }

    // 同步生成立体 3D 击球空气冲击波环
    if (intensity >= 0.85) {
      this.spawnImpactShockwave(pos, color, 2.2 + intensity * 1.4);
    }
  }

  /** 生成面向球网/镜头方向的 3D 爆裂空气冲击波环 */
  public spawnImpactShockwave(
    pos: Vec3,
    color: string,
    maxScale = 3.2,
  ): void {
    for (const sw of this.shockwaves) {
      if (sw.active) continue;
      sw.active = true;
      sw.age = 0;
      sw.life = 0.26;
      sw.maxScale = maxScale;
      sw.mesh.position.set(pos.x, Math.max(0.25, pos.y), pos.z);
      sw.mesh.rotation.set(0, 0, Math.random() * Math.PI);
      sw.mesh.scale.setScalar(0.35);
      sw.mesh.visible = true;
      (sw.mesh.material as THREE.MeshBasicMaterial).color.set(color);
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = 0.92;
      return;
    }
  }

  /** 触发角色开大招时的 3D 能量光柱与旋转气场环 */
  public triggerUltimateAura(
    actorPos: Vec3,
    color: string,
    durationSec = 1.0,
  ): void {
    this.ultAuraDuration = Math.max(0.4, durationSec);
    this.ultAuraTimer = this.ultAuraDuration;
    this.ultAuraGroup.position.set(actorPos.x, 0, actorPos.z);
    this.ultAuraGroup.visible = true;
    (this.ultPillarMesh.material as THREE.MeshBasicMaterial).color.set(color);
    (this.ultRingOuter.material as THREE.MeshBasicMaterial).color.set(color);
    this.spawnGroundWave(actorPos, color, 4.4);
  }

  /** 触发鱼跃飞扑地面能量尘浪或大招脚下扩散波 */
  public spawnGroundWave(pos: Vec3, color: string, maxScale = 3.2): void {
    for (const slot of this.ripples) {
      if (slot.active) continue;
      slot.active = true;
      slot.age = 0;
      slot.life = 0.42;
      slot.maxScale = maxScale;
      slot.mesh.position.set(pos.x, 0.02, pos.z);
      slot.mesh.scale.set(0.55, 0.55, 1);
      slot.mesh.visible = true;
      (slot.mesh.material as THREE.MeshBasicMaterial).color.set(color);
      (slot.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9;
      return;
    }
  }

  /** 得分或夺冠时在角色头顶与场边绽放彩色 3D 庆典礼花 */
  public spawnCelebrationFireworks(centerPos: Vec3, big = false): void {
    const palette = ['#FFE033', '#FF4D8D', '#00E5FF', '#22E58B', '#FF8C24', '#FFFFFF'];
    const total = big ? 34 : 18;
    let spawned = 0;
    for (const slot of this.sparks) {
      if (slot.active) continue;
      slot.active = true;
      slot.age = 0;
      slot.life = big ? 1.15 + Math.random() * 0.45 : 0.72 + Math.random() * 0.25;
      slot.gravity = 5.4;
      slot.spinRate = 10;
      slot.mesh.position.set(
        centerPos.x + (Math.random() - 0.5) * 1.4,
        1.55 + Math.random() * 1.1,
        centerPos.z + (Math.random() - 0.5) * 1.2,
      );
      slot.mesh.scale.setScalar(big ? 1.45 : 1.15);
      slot.mesh.visible = true;
      (slot.mesh.material as THREE.MeshBasicMaterial).color.set(
        palette[spawned % palette.length],
      );
      (slot.mesh.material as THREE.MeshBasicMaterial).opacity = 1;

      const angle = Math.random() * Math.PI * 2;
      const spd = (big ? 3.2 : 2.2) + Math.random() * 2.8;
      slot.vel.set(
        Math.cos(angle) * spd,
        2.8 + Math.random() * (big ? 3.8 : 2.2),
        Math.sin(angle) * spd,
      );
      spawned += 1;
      if (spawned >= total) break;
    }
  }

  /** 在击球挥拍轨迹上绽放三维高亮月牙光弧，大幅增强实机挥拍打击张力 */
  public spawnSwingSlash(
    pos: Vec3,
    color: string,
    isHumanPlayer: boolean,
    scale = 1.0,
    isOverhead = false,
  ): void {
    for (const sl of this.swingSlashes) {
      if (sl.active) continue;
      sl.active = true;
      sl.age = 0;
      sl.life = scale >= 1.35 ? 0.28 : 0.2;
      sl.spinSign = isHumanPlayer ? 1 : -1;
      sl.group.position.set(pos.x, Math.max(0.42, pos.y), pos.z);
      if (isOverhead) {
        // 扣杀/高球：近乎竖直劈砍月牙弧
        sl.group.rotation.set(0.18, isHumanPlayer ? 0 : Math.PI, -0.55);
      } else {
        // 平抽/香蕉侧旋：倾斜横扫月牙光刃
        sl.group.rotation.set(
          Math.PI * 0.42,
          isHumanPlayer ? -0.25 : Math.PI + 0.25,
          isHumanPlayer ? -0.3 : 0.3,
        );
      }
      sl.group.scale.setScalar(scale * 0.72);
      sl.outerMat.color.set(color);
      sl.outerMat.opacity = 0.92;
      sl.coreMat.opacity = 0.96;
      sl.group.visible = true;
      return;
    }
  }

  /** 在球落地位置展开扩散光波纹 */
  public spawnBounceRipple(pos: Vec3, kind: 'good' | 'kitchen' | 'fault'): void {
    const col =
      kind === 'good' ? '#22E58B' : kind === 'kitchen' ? '#FFB830' : '#FF3D5A';
    this.spawnGroundWave(pos, col, kind === 'fault' ? 3.1 : 2.6);
  }

  /** 逐帧推进火花、冲击波、大招气场、波纹及拖尾消散 */
  public update(dt: number): void {
    this.trailAnimClock += dt;
    this.trailSampleAccum += dt;
    const trimThreshold = Math.max(6, Math.round(this.trailMaxPoints * 0.72));
    if (this.trailSampleAccum >= 0.026 && this.trailPoints.length > 0) {
      this.trailSampleAccum = 0;
      if (this.trailPoints.length > trimThreshold) {
        this.trailPoints.shift();
        this.rebuildTrailGeometry();
      }
    }

    if (this.ultAuraTimer > 0) {
      this.ultAuraTimer = Math.max(0, this.ultAuraTimer - dt);
      const k = this.ultAuraDuration > 0 ? this.ultAuraTimer / this.ultAuraDuration : 0;
      if (this.ultAuraTimer <= 0) {
        this.ultAuraGroup.visible = false;
      } else {
        this.ultPillarMesh.rotation.y += dt * 4.5;
        this.ultRingOuter.rotation.z -= dt * 5.2;
        this.ultRingInner.rotation.z += dt * 7.4;
        const pulse = 1 + Math.sin(k * Math.PI * 6) * 0.14;
        this.ultRingInner.position.y = 0.35 + (1 - k) * 1.9;
        this.ultRingInner.scale.setScalar(pulse);
        (this.ultPillarMesh.material as THREE.MeshBasicMaterial).opacity = 0.34 * k;
        (this.ultRingOuter.material as THREE.MeshBasicMaterial).opacity = 0.88 * k;
        (this.ultRingInner.material as THREE.MeshBasicMaterial).opacity = 0.92 * k;
      }
    }

    for (const slot of this.sparks) {
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= slot.life) {
        slot.active = false;
        slot.mesh.visible = false;
        continue;
      }
      const k = slot.age / slot.life;
      slot.vel.y -= slot.gravity * dt;
      slot.mesh.position.addScaledVector(slot.vel, dt);
      slot.mesh.rotation.x += slot.spinRate * dt;
      slot.mesh.rotation.y += slot.spinRate * 0.8 * dt;
      slot.vel.multiplyScalar(Math.max(0, 1 - 3.6 * dt));
      slot.mesh.scale.setScalar(Math.max(0.08, (1 - k) * 1.25));
      (slot.mesh.material as THREE.MeshBasicMaterial).opacity = 0.98 * (1 - k);
    }

    for (const slot of this.ripples) {
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= slot.life) {
        slot.active = false;
        slot.mesh.visible = false;
        continue;
      }
      const k = slot.age / slot.life;
      const s = 0.55 + k * slot.maxScale;
      slot.mesh.scale.set(s, s, 1);
      (slot.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
    }

    for (const sw of this.shockwaves) {
      if (!sw.active) continue;
      sw.age += dt;
      if (sw.age >= sw.life) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const k = sw.age / sw.life;
      const eased = 1 - Math.pow(1 - k, 3);
      const s = 0.35 + eased * sw.maxScale;
      sw.mesh.scale.setScalar(s);
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = 0.92 * (1 - k);
    }

    for (const sl of this.swingSlashes) {
      if (!sl.active) continue;
      sl.age += dt;
      if (sl.age >= sl.life) {
        sl.active = false;
        sl.group.visible = false;
        continue;
      }
      const k = sl.age / sl.life;
      const eased = 1 - Math.pow(1 - k, 2.6);
      sl.group.rotation.z += sl.spinSign * dt * 7.8;
      sl.group.scale.multiplyScalar(1 + dt * 2.4 * (1 - k));
      sl.outerMat.opacity = 0.92 * (1 - eased);
      sl.coreMat.opacity = 0.96 * Math.max(0, 1 - eased * 1.15);
    }
  }
}
