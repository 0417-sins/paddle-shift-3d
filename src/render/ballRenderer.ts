import * as THREE from 'three';
import { DEFAULT_PHYSICS_CONFIG } from '../config/physicsConfig';
import { TrajectoryPrediction } from '../physics/ballPhysics';
import { BallState, LabOverlayOptions, Vec3 } from '../types/gameTypes';
import { disposeObject3DResources } from './gltfModelAdapter';

export interface ZoneRingOptions {
  showZoneRings: boolean;
  greenRadius: number;
  yellowRadius: number;
  redRadius: number;
  playerPos: Vec3;
  strikeCenter?: Vec3;
  contactPos?: Vec3 | null;
}

/**
 * 统一计算当前来球地面三色范围圈的锚点坐标（供渲染高亮与击球判定共用，消除视觉与判定偏移）
 */
export function getActiveZoneAnchor(
  ball: BallState,
  prediction: TrajectoryPrediction | null,
  showZoneRings: boolean,
  showLandingGuide: boolean,
): Vec3 | null {
  const bounce = prediction?.firstBounce;
  const isOpponentIncoming = ball.lastHitBy === 'machine' || ball.lastHitBy === 'ai';
  if (
    showZoneRings &&
    showLandingGuide &&
    ball.active &&
    !ball.resting &&
    isOpponentIncoming &&
    ball.bounceCountOnSide <= 1 &&
    bounce &&
    bounce.pos.z > 0
  ) {
    return prediction?.idealReturnPos ?? bounce.pos;
  }
  return null;
}

/**
 * 球体与辅助标记渲染器：
 * 包含高对比荧光黄绿匹克球、垂直地面接触阴影、简单模式专属绿/黄/红三色同心接球区提示、
 * 最近击球落点标记，以及物理实验室的「预测 vs 实际」3D 轨迹对比线。
 */
const MAX_TRAJECTORY_BUFFER_POINTS = 640;

export class BallRenderer {
  private readonly ballMesh: THREE.Mesh;
  private readonly customBallSlot = new THREE.Group();
  private hasCustomBall = false;
  private readonly powerAuraMesh: THREE.Mesh;
  private readonly powerRingMesh: THREE.Mesh;
  private readonly powerRingCrossMesh: THREE.Mesh;
  private impactSquash = 0;
  private readonly mirageBallMesh: THREE.Mesh;
  private readonly shadowMesh: THREE.Mesh;
  private readonly zoneGroup: THREE.Group;
  private readonly greenFillMesh: THREE.Mesh;
  private readonly greenBorderMesh: THREE.Mesh;
  private readonly yellowFillMesh: THREE.Mesh;
  private readonly yellowBorderMesh: THREE.Mesh;
  private readonly redFillMesh: THREE.Mesh;
  private readonly redBorderMesh: THREE.Mesh;
  private readonly landingRing: THREE.Mesh;
  private readonly timingRing: THREE.Mesh;
  private readonly lastLandingMarker: THREE.Mesh;

  private readonly predictedLine: THREE.Line;
  private readonly actualLine: THREE.Line;
  private readonly predictedBuffer = new Float32Array(
    MAX_TRAJECTORY_BUFFER_POINTS * 3,
  );
  private readonly actualBuffer = new Float32Array(
    MAX_TRAJECTORY_BUFFER_POINTS * 3,
  );
  private readonly predictedPosAttr: THREE.BufferAttribute;
  private readonly actualPosAttr: THREE.BufferAttribute;
  private actualUploadedCount = 0;

  private predictionTimer = 0;
  private cachedRadiiKey = '';

  constructor(scene: THREE.Scene) {
    const r = DEFAULT_PHYSICS_CONFIG.ballRadius;
    this.ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(r * 1.35, 18, 16),
      new THREE.MeshStandardMaterial({
        color: '#D9FF43',
        emissive: '#84CC16',
        emissiveIntensity: 0.25,
        roughness: 0.35,
      }),
    );
    this.ballMesh.castShadow = true;
    scene.add(this.ballMesh);

    this.customBallSlot.visible = false;
    scene.add(this.customBallSlot);

    // 强袭/破界大招超大高能能量球外壳与双十字旋转等离子光环（释放绝技时再放大 1.65 倍，视觉震撼拉满！）
    this.powerAuraMesh = new THREE.Mesh(
      new THREE.SphereGeometry(r * 3.85, 18, 16),
      new THREE.MeshBasicMaterial({
        color: '#FF7B24',
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.powerAuraMesh.visible = false;
    scene.add(this.powerAuraMesh);

    this.powerRingMesh = new THREE.Mesh(
      new THREE.RingGeometry(r * 3.4, r * 4.9, 32),
      new THREE.MeshBasicMaterial({
        color: '#FFE066',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.powerRingMesh.visible = false;
    scene.add(this.powerRingMesh);

    this.powerRingCrossMesh = new THREE.Mesh(
      new THREE.RingGeometry(r * 2.9, r * 4.3, 32),
      new THREE.MeshBasicMaterial({
        color: '#FFFFFF',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.powerRingCrossMesh.visible = false;
    scene.add(this.powerRingCrossMesh);

    this.mirageBallMesh = new THREE.Mesh(
      new THREE.SphereGeometry(r * 1.35, 16, 14),
      new THREE.MeshBasicMaterial({
        color: '#F472B6',
        transparent: true,
        opacity: 0.78,
      }),
    );
    this.mirageBallMesh.visible = false;
    scene.add(this.mirageBallMesh);

    this.shadowMesh = new THREE.Mesh(
      new THREE.CircleGeometry(0.11, 20),
      new THREE.MeshBasicMaterial({
        color: '#0F172A',
        transparent: true,
        opacity: 0.42,
      }),
    );
    this.shadowMesh.rotation.x = -Math.PI / 2;
    this.shadowMesh.position.y = 0.006;
    scene.add(this.shadowMesh);

    this.zoneGroup = new THREE.Group();
    this.zoneGroup.visible = false;
    scene.add(this.zoneGroup);

    const makeFlatMesh = (
      geom: THREE.BufferGeometry,
      color: string,
      opacity: number,
      yOffset: number,
    ) => {
      const m = new THREE.Mesh(
        geom,
        new THREE.MeshBasicMaterial({
          color,
          side: THREE.DoubleSide,
          transparent: true,
          opacity,
          depthWrite: false,
        }),
      );
      m.rotation.x = -Math.PI / 2;
      m.position.y = yOffset;
      this.zoneGroup.add(m);
      return m;
    };

    // 默认半径 1.45 / 2.10 / 2.75，后续按难度实时匹配重建一次几何体
    this.redFillMesh = makeFlatMesh(new THREE.RingGeometry(2.1, 2.75, 48), '#EF4444', 0.14, 0.009);
    this.redBorderMesh = makeFlatMesh(new THREE.RingGeometry(2.69, 2.75, 48), '#EF4444', 0.48, 0.011);
    this.yellowFillMesh = makeFlatMesh(new THREE.RingGeometry(1.45, 2.1, 48), '#FACC15', 0.16, 0.01);
    this.yellowBorderMesh = makeFlatMesh(new THREE.RingGeometry(2.04, 2.1, 48), '#FACC15', 0.55, 0.012);
    this.greenFillMesh = makeFlatMesh(new THREE.CircleGeometry(1.45, 48), '#22C55E', 0.2, 0.011);
    this.greenBorderMesh = makeFlatMesh(new THREE.RingGeometry(1.38, 1.45, 48), '#4ADE80', 0.72, 0.013);
    this.cachedRadiiKey = '1.45-2.1-2.75';

    this.landingRing = new THREE.Mesh(
      new THREE.RingGeometry(0.14, 0.21, 32),
      new THREE.MeshBasicMaterial({
        color: '#22C55E',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      }),
    );
    this.landingRing.rotation.x = -Math.PI / 2;
    this.landingRing.position.y = 0.014;
    this.landingRing.visible = false;
    scene.add(this.landingRing);

    this.timingRing = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.24, 32),
      new THREE.MeshBasicMaterial({
        color: '#FFFFFF',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
      }),
    );
    this.timingRing.rotation.x = -Math.PI / 2;
    this.timingRing.position.y = 0.015;
    this.timingRing.visible = false;
    scene.add(this.timingRing);

    this.lastLandingMarker = new THREE.Mesh(
      new THREE.CircleGeometry(0.18, 24),
      new THREE.MeshBasicMaterial({
        color: '#22C55E',
        transparent: true,
        opacity: 0.82,
      }),
    );
    this.lastLandingMarker.rotation.x = -Math.PI / 2;
    this.lastLandingMarker.position.y = 0.008;
    this.lastLandingMarker.visible = false;
    scene.add(this.lastLandingMarker);

    const predictedGeom = new THREE.BufferGeometry();
    this.predictedPosAttr = new THREE.BufferAttribute(this.predictedBuffer, 3);
    this.predictedPosAttr.setUsage(THREE.DynamicDrawUsage);
    predictedGeom.setAttribute('position', this.predictedPosAttr);
    predictedGeom.setDrawRange(0, 0);
    this.predictedLine = new THREE.Line(
      predictedGeom,
      new THREE.LineDashedMaterial({
        color: '#06B6D4',
        dashSize: 0.25,
        gapSize: 0.14,
      }),
    );
    this.predictedLine.frustumCulled = false;
    this.predictedLine.visible = false;
    scene.add(this.predictedLine);

    const actualGeom = new THREE.BufferGeometry();
    this.actualPosAttr = new THREE.BufferAttribute(this.actualBuffer, 3);
    this.actualPosAttr.setUsage(THREE.DynamicDrawUsage);
    actualGeom.setAttribute('position', this.actualPosAttr);
    actualGeom.setDrawRange(0, 0);
    this.actualLine = new THREE.Line(
      actualGeom,
      new THREE.LineBasicMaterial({ color: '#F59E0B' }),
    );
    this.actualLine.frustumCulled = false;
    this.actualLine.visible = false;
    scene.add(this.actualLine);
  }

  public setPrediction(prediction: TrajectoryPrediction | null): void {
    this.predictionTimer = 0;
    this.actualUploadedCount = 0;
    if (!prediction || prediction.points.length < 2) {
      this.predictedLine.geometry.setDrawRange(0, 0);
      this.predictedLine.visible = false;
      return;
    }
    const count = Math.min(
      MAX_TRAJECTORY_BUFFER_POINTS,
      prediction.points.length,
    );
    for (let i = 0; i < count; i += 1) {
      const pt = prediction.points[i].pos;
      const base = i * 3;
      this.predictedBuffer[base] = pt.x;
      this.predictedBuffer[base + 1] = pt.y;
      this.predictedBuffer[base + 2] = pt.z;
    }
    this.predictedPosAttr.needsUpdate = true;
    this.predictedLine.geometry.setDrawRange(0, count);
    this.predictedLine.computeLineDistances();
  }

  public markLastLanding(pos: Vec3, kind: 'good' | 'kitchen' | 'fault'): void {
    this.lastLandingMarker.position.set(pos.x, 0.008, pos.z);
    const color =
      kind === 'good' ? '#22C55E' : kind === 'kitchen' ? '#F59E0B' : '#EF4444';
    (this.lastLandingMarker.material as THREE.MeshBasicMaterial).color.set(color);
    this.lastLandingMarker.visible = true;
  }

  public clearLastLanding(): void {
    this.lastLandingMarker.visible = false;
  }

  public clearShotTrails(): void {
    this.actualUploadedCount = 0;
    this.predictedLine.geometry.setDrawRange(0, 0);
    this.actualLine.geometry.setDrawRange(0, 0);
    this.predictedLine.visible = false;
    this.actualLine.visible = false;
  }

  private updateZoneRadii(greenRadius: number, yellowRadius: number, redRadius: number): void {
    const key = `${greenRadius}-${yellowRadius}-${redRadius}`;
    if (key === this.cachedRadiiKey) return;
    this.cachedRadiiKey = key;

    const replaceGeom = (mesh: THREE.Mesh, nextGeom: THREE.BufferGeometry) => {
      mesh.geometry.dispose();
      mesh.geometry = nextGeom;
    };

    replaceGeom(this.greenFillMesh, new THREE.CircleGeometry(greenRadius, 48));
    replaceGeom(
      this.greenBorderMesh,
      new THREE.RingGeometry(Math.max(0.05, greenRadius - 0.07), greenRadius, 48),
    );
    replaceGeom(this.yellowFillMesh, new THREE.RingGeometry(greenRadius, yellowRadius, 48));
    replaceGeom(
      this.yellowBorderMesh,
      new THREE.RingGeometry(Math.max(greenRadius, yellowRadius - 0.06), yellowRadius, 48),
    );
    replaceGeom(this.redFillMesh, new THREE.RingGeometry(yellowRadius, redRadius, 48));
    replaceGeom(
      this.redBorderMesh,
      new THREE.RingGeometry(Math.max(yellowRadius, redRadius - 0.06), redRadius, 48),
    );
  }

  /**
   * 挂载或卸载中心对齐的外部 3D 匹克球模型（如 scene_pickleball.glb）：
   * - 挂载时自动隐藏程序化球体，同步球体位移与高速自旋，并保留阴影、幻影球与轨迹线；
   * - 传入 null 时释放旧资源并完整回退至内置高对比荧光匹克球。
   */
  public setCustomBallGroup(group: THREE.Group | null): void {
    for (const prev of this.customBallSlot.children) {
      if (prev !== group) {
        disposeObject3DResources(prev);
      }
    }
    this.customBallSlot.clear();
    if (group) {
      this.customBallSlot.add(group);
      this.hasCustomBall = true;
    } else {
      this.hasCustomBall = false;
      this.customBallSlot.visible = false;
    }
  }

  public hasCustomBallAsset(): boolean {
    return this.hasCustomBall;
  }

  public getCustomBallSlot(): THREE.Group {
    return this.customBallSlot;
  }

  /** 触发击球或重弹瞬间的弹性挤压形变，增强高帧率打击视觉爽感 */
  public triggerImpactSquash(strength = 0.35): void {
    this.impactSquash = Math.min(0.55, Math.max(this.impactSquash, strength));
  }

  public sync(
    ball: BallState,
    renderPos: Vec3,
    prediction: TrajectoryPrediction | null,
    actualTrail: Vec3[],
    lab: LabOverlayOptions,
    dt: number,
    ballTimeScale = 1,
    zoneConfig?: ZoneRingOptions,
    flowVisionActive = false,
  ): void {
    this.ballMesh.visible = ball.active && !this.hasCustomBall;
    this.customBallSlot.visible = ball.active && this.hasCustomBall;
    this.shadowMesh.visible = ball.active;
    const ballMat = this.ballMesh.material as THREE.MeshStandardMaterial;
    if (ball.powerStrike) {
      ballMat.color.set('#FF5E7E');
      ballMat.emissive.set('#F97316');
      ballMat.emissiveIntensity = 0.65;
    } else {
      ballMat.color.set('#D9FF43');
      ballMat.emissive.set('#84CC16');
      ballMat.emissiveIntensity = 0.25;
    }

    if (ball.active && !ball.resting && ball.mirageOffset) {
      this.mirageBallMesh.visible = true;
      this.mirageBallMesh.position.set(
        renderPos.x + ball.mirageOffset.x,
        renderPos.y + ball.mirageOffset.y,
        renderPos.z + ball.mirageOffset.z,
      );
      (this.mirageBallMesh.material as THREE.MeshBasicMaterial).opacity =
        flowVisionActive ? 0.16 : 0.82;
    } else {
      this.mirageBallMesh.visible = false;
    }
    this.ballMesh.position.set(renderPos.x, renderPos.y, renderPos.z);

    // 弹性挤压与高速飞行拉伸（Squash & Stretch）
    if (this.impactSquash > 0.001) {
      this.impactSquash = Math.max(0, this.impactSquash - dt * 4.8);
    }
    const speedMag = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
    const stretch = ball.active && !ball.resting ? Math.min(0.24, Math.max(0, (speedMag - 12) * 0.011)) : 0;
    const sq = this.impactSquash;
    const scaleX = 1 + sq * 0.45 - stretch * 0.35;
    const scaleY = 1 - sq * 0.42 - stretch * 0.35;
    const scaleZ = 1 + sq * 0.15 + stretch;
    this.ballMesh.scale.set(scaleX, scaleY, scaleZ);

    if (this.hasCustomBall) {
      this.customBallSlot.position.set(renderPos.x, renderPos.y, renderPos.z);
      if (ball.active && !ball.resting) {
        const spinX = Math.abs(ball.spin.x) > 0.05 ? ball.spin.x : -ball.vel.z * 1.4;
        const spinY = ball.spin.y;
        const spinZ = Math.abs(ball.spin.z) > 0.05 ? ball.spin.z : ball.vel.x * 1.4;
        this.customBallSlot.rotation.x += spinX * dt;
        this.customBallSlot.rotation.y += spinY * dt;
        this.customBallSlot.rotation.z += spinZ * dt;
      }
      const ballScale = ball.powerStrike ? 1.18 : 1;
      this.customBallSlot.scale.set(
        ballScale * scaleX,
        ballScale * scaleY,
        ballScale * scaleZ,
      );
    }

    // 破界大招/强攻重球高能光球外壳与双十字旋转光环（绝技球体积规模翻倍！）
    const isUltimateBall = Boolean(ball.active && !ball.resting && ball.overdrivePaddle);
    const isSuperBall = Boolean(ball.active && !ball.resting && (ball.powerStrike || ball.overdrivePaddle));
    this.powerAuraMesh.visible = isSuperBall;
    this.powerRingMesh.visible = isSuperBall;
    this.powerRingCrossMesh.visible = isSuperBall;
    if (isSuperBall) {
      const ultScale = isUltimateBall ? 1.55 : 0.92;
      this.powerAuraMesh.position.set(renderPos.x, renderPos.y, renderPos.z);
      const pulse = (1 + Math.sin(this.predictionTimer * 26) * 0.22) * ultScale;
      this.powerAuraMesh.scale.setScalar(pulse);
      const auraColor = isUltimateBall ? '#FF3B9A' : '#FF8C24';
      (this.powerAuraMesh.material as THREE.MeshBasicMaterial).color.set(auraColor);

      this.powerRingMesh.position.set(renderPos.x, renderPos.y, renderPos.z);
      this.powerRingMesh.rotation.x += dt * (isUltimateBall ? 16 : 12);
      this.powerRingMesh.rotation.y += dt * (isUltimateBall ? 19 : 15);
      this.powerRingMesh.scale.setScalar(
        (0.95 + Math.cos(this.predictionTimer * 22) * 0.2) * ultScale,
      );

      this.powerRingCrossMesh.position.set(renderPos.x, renderPos.y, renderPos.z);
      this.powerRingCrossMesh.rotation.y -= dt * (isUltimateBall ? 18 : 14);
      this.powerRingCrossMesh.rotation.z += dt * (isUltimateBall ? 15 : 11);
      this.powerRingCrossMesh.scale.setScalar(
        (0.92 + Math.sin(this.predictionTimer * 20) * 0.18) * ultScale,
      );
    }

    this.shadowMesh.position.set(renderPos.x, 0.006, renderPos.z);
    const hRatio = Math.min(1, Math.max(0, renderPos.y / 3.5));
    const s = 1 + hRatio * 0.9;
    this.shadowMesh.scale.set(s, s, 1);
    (this.shadowMesh.material as THREE.MeshBasicMaterial).opacity =
      0.46 - hRatio * 0.28;

    this.predictionTimer += dt;
    const bounce = prediction?.firstBounce;
    const activeAnchor = getActiveZoneAnchor(
      ball,
      prediction,
      Boolean(zoneConfig?.showZoneRings),
      lab.showLandingGuide,
    );

    if (activeAnchor && bounce && zoneConfig) {
      this.updateZoneRadii(
        zoneConfig.greenRadius,
        zoneConfig.yellowRadius,
        zoneConfig.redRadius,
      );
      const center = activeAnchor;
      this.zoneGroup.visible = true;
      this.zoneGroup.position.set(center.x, 0, center.z);

      // 直接以玩家脚下中心到地面三色圈圆心的水平距离实时高亮对应色圈，确保所见即所判
      const dist = Math.hypot(
        center.x - zoneConfig.playerPos.x,
        center.z - zoneConfig.playerPos.z,
      );

      const greenMat = this.greenFillMesh.material as THREE.MeshBasicMaterial;
      const greenEdge = this.greenBorderMesh.material as THREE.MeshBasicMaterial;
      const yellowMat = this.yellowFillMesh.material as THREE.MeshBasicMaterial;
      const yellowEdge = this.yellowBorderMesh.material as THREE.MeshBasicMaterial;
      const redMat = this.redFillMesh.material as THREE.MeshBasicMaterial;
      const redEdge = this.redBorderMesh.material as THREE.MeshBasicMaterial;

      if (dist <= zoneConfig.greenRadius) {
        greenMat.opacity = 0.36;
        greenEdge.opacity = 0.96;
        yellowMat.opacity = 0.12;
        yellowEdge.opacity = 0.35;
        redMat.opacity = 0.1;
        redEdge.opacity = 0.28;
      } else if (dist <= zoneConfig.yellowRadius) {
        greenMat.opacity = 0.14;
        greenEdge.opacity = 0.45;
        yellowMat.opacity = 0.34;
        yellowEdge.opacity = 0.94;
        redMat.opacity = 0.12;
        redEdge.opacity = 0.32;
      } else if (dist <= zoneConfig.redRadius) {
        greenMat.opacity = 0.1;
        greenEdge.opacity = 0.35;
        yellowMat.opacity = 0.12;
        yellowEdge.opacity = 0.38;
        redMat.opacity = 0.34;
        redEdge.opacity = 0.94;
      } else {
        greenMat.opacity = 0.22;
        greenEdge.opacity = 0.78;
        yellowMat.opacity = 0.16;
        yellowEdge.opacity = 0.55;
        redMat.opacity = 0.15;
        redEdge.opacity = 0.48;
      }

      // 落地中心点提示环 + 缩圈节奏提示
      this.landingRing.visible = true;
      this.landingRing.position.set(bounce.pos.x, 0.014, bounce.pos.z);

      this.timingRing.visible = ball.bounceCountOnSide === 0;
      this.timingRing.position.set(bounce.pos.x, 0.015, bounce.pos.z);
      const wallTimeToBounce = bounce.time / Math.max(0.25, ballTimeScale);
      const remainRatio = Math.max(
        0.15,
        1 - this.predictionTimer / Math.max(0.1, wallTimeToBounce),
      );
      const shrink = 0.4 + remainRatio * 1.25;
      this.timingRing.scale.set(shrink, shrink, 1);
    } else {
      this.zoneGroup.visible = false;
      this.landingRing.visible = false;
      this.timingRing.visible = false;
    }

    if (lab.showTrajectories && prediction && prediction.points.length >= 2) {
      this.predictedLine.visible = true;
    } else {
      this.predictedLine.visible = false;
    }

    if (lab.showTrajectories && actualTrail.length >= 2) {
      const count = Math.min(MAX_TRAJECTORY_BUFFER_POINTS, actualTrail.length);
      if (count !== this.actualUploadedCount) {
        const startIdx =
          count > this.actualUploadedCount ? this.actualUploadedCount : 0;
        for (let i = startIdx; i < count; i += 1) {
          const p = actualTrail[i];
          const base = i * 3;
          this.actualBuffer[base] = p.x;
          this.actualBuffer[base + 1] = p.y;
          this.actualBuffer[base + 2] = p.z;
        }
        this.actualUploadedCount = count;
        this.actualPosAttr.needsUpdate = true;
        this.actualLine.geometry.setDrawRange(0, count);
      }
      this.actualLine.visible = true;
    } else {
      this.actualLine.visible = false;
    }
  }

  public dispose(): void {
    for (const child of this.customBallSlot.children) {
      disposeObject3DResources(child);
    }
    this.customBallSlot.clear();
    this.hasCustomBall = false;
    const meshes: THREE.Object3D[] = [
      this.ballMesh,
      this.mirageBallMesh,
      this.shadowMesh,
      this.greenFillMesh,
      this.greenBorderMesh,
      this.yellowFillMesh,
      this.yellowBorderMesh,
      this.redFillMesh,
      this.redBorderMesh,
      this.landingRing,
      this.timingRing,
      this.lastLandingMarker,
      this.predictedLine,
      this.actualLine,
    ];
    for (const obj of meshes) {
      const m = obj as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material;
      if (Array.isArray(mat)) {
        for (const item of mat) item.dispose();
      } else if (mat) {
        mat.dispose();
      }
    }
  }
}
