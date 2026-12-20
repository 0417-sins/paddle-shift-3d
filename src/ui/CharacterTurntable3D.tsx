import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  getCharacterProfile,
  getSignaturePaddleProfile,
} from '../config/rosterConfig';
import {
  GlbLoadPriority,
  NormalizedCharacterAsset,
  buildNormalizedCharacterAsset,
  buildNormalizedPaddleAsset,
  disposeObject3DResources,
  fetchCachedGlbBuffer,
  parseGlbBuffer,
  resolveModelUrl,
} from '../render/gltfModelAdapter';
import {
  applyTennisPoseToAsset,
  buildShowcaseTennisPoseTarget,
  createTennisRigSolverState,
  resetTennisRigSolverState,
} from '../render/tennisPoseSolver';
import { CharacterId } from '../types/gameTypes';
import { CutoutImg } from './cutoutImage';

export interface CharacterTurntable3DProps {
  charId: CharacterId;
  className?: string;
  /** 紧凑模式（用于大师杯/巡回赛底部对手卡与图鉴详情卡） */
  compact?: boolean;
  /** 可选同步后台预热的角色列表（如其余 5 位英雄或 4 位机甲 BOSS），实现切换 0ms 秒出 */
  prewarmIds?: ReadonlyArray<CharacterId>;
}

export interface BuiltShowcaseEntry {
  charId: CharacterId;
  asset: NormalizedCharacterAsset;
  paddleGroup: THREE.Group | null;
  isHover: boolean;
}

// 复用全局共享 GLB 字节缓存与已解析 3D 展示台模型双层缓存：彻底消除切英雄/进实战重复下载与 UI 图片带宽抢占！
export { fetchCachedGlbBuffer, resolveModelUrl };
const builtShowcaseCache = new Map<CharacterId, Promise<BuiltShowcaseEntry | null>>();

/**
 * 获取或首次解析缓存好的 3D 角色+专属球拍组装件（供 3D 展示台与 3D 球员通道跑步进场共同秒级复用）
 */
export function getOrBuildShowcaseEntry(
  charId: CharacterId,
  priority: GlbLoadPriority = 'high',
): Promise<BuiltShowcaseEntry | null> {
  const charProf = getCharacterProfile(charId);
  const hit = builtShowcaseCache.get(charId);
  if (hit) {
    if (priority === 'high') {
      // 若此前在后台以低优排队预热，用户点中时立即提升底层 GLB 下载优先级
      void fetchCachedGlbBuffer(resolveModelUrl(charProf.glbFileName), 'high');
      void fetchCachedGlbBuffer(
        resolveModelUrl(`paddle_${charId}.glb`),
        'high',
      );
    }
    return hit;
  }

  const task = (async (): Promise<BuiltShowcaseEntry | null> => {
    const [charBuf, paddleBuf] = await Promise.all([
      fetchCachedGlbBuffer(resolveModelUrl(charProf.glbFileName), priority),
      fetchCachedGlbBuffer(resolveModelUrl(`paddle_${charId}.glb`), priority),
    ]);
    if (!charBuf) return null;
    try {
      const [charGltf, paddleGltf] = await Promise.all([
        parseGlbBuffer(charBuf.slice(0)),
        paddleBuf ? parseGlbBuffer(paddleBuf.slice(0)) : Promise.resolve(null),
      ]);
      const asset = buildNormalizedCharacterAsset(
        charGltf,
        charProf.isHover ? 1.12 : 1.3,
        charProf.isHover ? 'hover_mecha' : 'humanoid',
      );
      const paddleGroup = paddleGltf
        ? buildNormalizedPaddleAsset(paddleGltf, 0.42)
        : null;
      return {
        charId,
        asset,
        paddleGroup,
        isHover: charProf.isHover,
      };
    } catch {
      return null;
    }
  })().then((res) => {
    if (!res) {
      // 偶发断网失败绝不永久锁死缓存，允许下次点击自动重试恢复
      builtShowcaseCache.delete(charId);
    }
    return res;
  });

  builtShowcaseCache.set(charId, task);
  return task;
}

let prewarmQueueRunning = false;
let prewarmTimerId: number | null = null;
const prewarmQueue: CharacterId[] = [];

/** 离开选人/赛程/图鉴页或正式启动对局时立即清空后台角色预热队列，绝不在通道进场或实战中抢占带宽与主线程算力 */
export function cancelShowcasePrewarm(): void {
  prewarmQueue.length = 0;
  prewarmQueueRunning = false;
  if (prewarmTimerId !== null && typeof window !== 'undefined') {
    window.clearTimeout(prewarmTimerId);
    prewarmTimerId = null;
  }
}

/** 在浏览器空闲间隙以低优先级错峰预解析其余角色 3D 建模，全程让路给 UI 贴图与当前主角色 */
export function prewarmShowcaseModels(ids: ReadonlyArray<CharacterId>): void {
  if (typeof window === 'undefined') return;
  for (const id of ids) {
    if (!builtShowcaseCache.has(id) && !prewarmQueue.includes(id)) {
      prewarmQueue.push(id);
    }
  }
  if (prewarmQueueRunning) return;
  prewarmQueueRunning = true;

  const pump = () => {
    prewarmTimerId = null;
    if (!prewarmQueueRunning) return;
    const nextId = prewarmQueue.shift();
    if (!nextId) {
      prewarmQueueRunning = false;
      return;
    }
    void getOrBuildShowcaseEntry(nextId, 'low').finally(() => {
      if (!prewarmQueueRunning) return;
      prewarmTimerId = window.setTimeout(pump, 240);
    });
  };
  prewarmTimerId = window.setTimeout(pump, 360);
}

interface FloatingSpark {
  mesh: THREE.Mesh;
  angle: number;
  radius: number;
  speed: number;
  heightBase: number;
  bobPhase: number;
}

/**
 * 主机级 3D 持拍可旋转展示台（零 2D 切图闪断 + 缓存秒切 + 立体光环星芒舞台）：
 * - 已解析角色与本命球拍驻留内存缓存，切换角色直接替换场景节点，严禁先跳 2D 图片再跳建模；
 * - 多层金属光泽圆台 + 双层逆向能量光环 + 环绕漂浮星光粒子，彻底告别单调白底；
 * - 仅在无 WebGL 的自动化测试环境中降级为静态立绘。
 */
export const CharacterTurntable3D: React.FC<CharacterTurntable3DProps> = ({
  charId,
  className = '',
  compact = false,
  prewarmIds,
}) => {
  const charProf = getCharacterProfile(charId);
  const paddleProf = getSignaturePaddleProfile(charId);

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const [webglReady, setWebglReady] = useState(true);
  const [dragging, setDragging] = useState(false);

  const runtimeRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    turntableGroup: THREE.Group;
    actorRoot: THREE.Group;
    pedestalRing: THREE.Mesh;
    pedestalOuterRing: THREE.Mesh;
    pedestalGlow: THREE.Mesh;
    pedestalPlateMat: THREE.MeshStandardMaterial;
    hoverThrusterRing: THREE.Mesh;
    rimLight: THREE.DirectionalLight;
    sparks: FloatingSpark[];
    currentEntry: BuiltShowcaseEntry | null;
    handPaddleMount: THREE.Group;
    paddleSlot: THREE.Group;
    solverState: ReturnType<typeof createTennisRigSolverState>;
    isHover: boolean;
    popScale: number;
    yaw: number;
    yawVel: number;
    pitch: number;
    targetPitch: number;
    isDragging: boolean;
    lastPointerX: number;
    lastPointerY: number;
    idleAutoPause: number;
    animTime: number;
    loadGen: number;
  } | null>(null);

  // 1. 初始化透明 WebGL 展示舞台、立体冠军圆台与漂浮星芒粒子
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglReady(false);
      return;
    }

    const isMobileCap =
      typeof window !== 'undefined' &&
      ((typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches) ||
        window.innerWidth <= 900);
    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, isMobileCap ? 1.25 : 1.5),
    );
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.className = 'ct3d-canvas';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
    camera.position.set(0, compact ? 0.96 : 1.02, compact ? 2.88 : 2.68);
    camera.lookAt(0, compact ? 0.67 : 0.69, 0);

    const hemi = new THREE.HemisphereLight('#FFFFFF', '#93C5FD', 1.36);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#FFFBF0', 1.9);
    keyLight.position.set(2.4, 3.8, 3.2);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#E0F2FE', 0.92);
    fillLight.position.set(-2.6, 1.8, 2.2);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#00D1FF', 1.55);
    rimLight.position.set(-1.6, 2.6, -2.8);
    scene.add(rimLight);

    const turntableGroup = new THREE.Group();
    scene.add(turntableGroup);

    // 立体双阶冠军舞台底座（告别灰扁圆片）
    const pedestalBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.72, 0.085, 42),
      new THREE.MeshStandardMaterial({
        color: '#172A5E',
        roughness: 0.34,
        metalness: 0.38,
      }),
    );
    pedestalBase.position.y = -0.045;
    turntableGroup.add(pedestalBase);

    const pedestalPlateMat = new THREE.MeshStandardMaterial({
      color: '#2563EB',
      roughness: 0.25,
      metalness: 0.22,
      emissive: '#1D4ED8',
      emissiveIntensity: 0.25,
    });
    const pedestalPlate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.56, 0.59, 0.025, 42),
      pedestalPlateMat,
    );
    pedestalPlate.position.y = -0.004;
    turntableGroup.add(pedestalPlate);

    const contactShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.42, 32),
      new THREE.MeshBasicMaterial({
        color: '#071029',
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      }),
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.011;
    turntableGroup.add(contactShadow);

    const pedestalGlow = new THREE.Mesh(
      new THREE.CircleGeometry(0.84, 42),
      new THREE.MeshBasicMaterial({
        color: '#0066FF',
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    pedestalGlow.rotation.x = -Math.PI / 2;
    pedestalGlow.position.y = -0.075;
    turntableGroup.add(pedestalGlow);

    const pedestalRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.6, 0.02, 12, 48),
      new THREE.MeshBasicMaterial({
        color: '#FFBE3B',
        transparent: true,
        opacity: 0.94,
      }),
    );
    pedestalRing.rotation.x = Math.PI / 2;
    pedestalRing.position.y = 0.014;
    turntableGroup.add(pedestalRing);

    const pedestalOuterRing = new THREE.Mesh(
      new THREE.RingGeometry(0.74, 0.785, 48, 1, 0, Math.PI * 1.45),
      new THREE.MeshBasicMaterial({
        color: '#FFFFFF',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    pedestalOuterRing.rotation.x = -Math.PI / 2;
    pedestalOuterRing.position.y = -0.04;
    turntableGroup.add(pedestalOuterRing);

    const hoverThrusterRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.25, 0.022, 10, 32),
      new THREE.MeshBasicMaterial({
        color: '#00D1FF',
        transparent: true,
        opacity: 0.88,
      }),
    );
    hoverThrusterRing.rotation.x = Math.PI / 2;
    hoverThrusterRing.position.y = 0.09;
    hoverThrusterRing.visible = false;
    turntableGroup.add(hoverThrusterRing);

    // 环绕上升的 14 颗轻盈星芒微粒（零性能负担，极大提升大厂舞台灵动感）
    const sparks: FloatingSpark[] = [];
    const sparkGeo = new THREE.OctahedronGeometry(compact ? 0.016 : 0.022, 0);
    const sparkCount = compact ? 8 : 14;
    for (let i = 0; i < sparkCount; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? '#FFFFFF' : '#FFE066',
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(sparkGeo, mat);
      scene.add(mesh);
      sparks.push({
        mesh,
        angle: (i / sparkCount) * Math.PI * 2,
        radius: 0.56 + (i % 4) * 0.12,
        speed: 0.45 + (i % 3) * 0.22,
        heightBase: 0.14 + (i % 5) * 0.24,
        bobPhase: i * 0.9,
      });
    }

    const actorRoot = new THREE.Group();
    actorRoot.rotation.y = Math.PI;
    turntableGroup.add(actorRoot);

    const handPaddleMount = new THREE.Group();
    const paddleSlot = new THREE.Group();
    paddleSlot.position.set(0, 0.132, 0);
    handPaddleMount.add(paddleSlot);

    const rt = {
      renderer,
      scene,
      camera,
      turntableGroup,
      actorRoot,
      pedestalRing,
      pedestalOuterRing,
      pedestalGlow,
      pedestalPlateMat,
      hoverThrusterRing,
      rimLight,
      sparks,
      currentEntry: null as BuiltShowcaseEntry | null,
      handPaddleMount,
      paddleSlot,
      solverState: createTennisRigSolverState(),
      isHover: false,
      popScale: 1,
      yaw: -0.24,
      yawVel: 0,
      pitch: 0,
      targetPitch: 0,
      isDragging: false,
      lastPointerX: 0,
      lastPointerY: 0,
      idleAutoPause: 0,
      animTime: 0,
      loadGen: 0,
    };
    runtimeRef.current = rt;

    const syncSize = () => {
      const w = Math.max(120, host.clientWidth || 260);
      const h = Math.max(140, host.clientHeight || 240);
      const aspect = w / h;
      renderer.setSize(w, h, false);
      camera.aspect = aspect;
      camera.fov =
        aspect < 0.9 ? Math.min(43, 34 + (0.9 - aspect) * 16) : 34;
      camera.updateProjectionMatrix();
    };
    syncSize();

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(syncSize);
      resizeObserver.observe(host);
    }

    let rafId = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      rt.animTime += dt;

      if (!rt.isDragging) {
        if (Math.abs(rt.yawVel) > 0.002) {
          rt.yaw += rt.yawVel * dt;
          rt.yawVel *= Math.exp(-dt * 4.8);
        } else {
          rt.yawVel = 0;
        }
        if (rt.idleAutoPause > 0) {
          rt.idleAutoPause = Math.max(0, rt.idleAutoPause - dt);
        } else {
          rt.yaw += dt * 0.24;
        }
        rt.targetPitch *= Math.exp(-dt * 4.2);
      }
      rt.pitch += (rt.targetPitch - rt.pitch) * Math.min(1, dt * 12);

      // 丝滑弹性入场缩放（切角秒切时轻盈弹起，彻底告别卡顿跳图）
      rt.popScale += (1 - rt.popScale) * Math.min(1, dt * 15);

      if (rt.currentEntry) {
        const pose = buildShowcaseTennisPoseTarget(rt.animTime, null, rt.isHover);
        const bodyTurnYaw = applyTennisPoseToAsset(
          rt.currentEntry.asset,
          pose,
          rt.solverState,
          dt,
          rt.handPaddleMount,
          false,
        );
        rt.actorRoot.rotation.y = Math.PI + bodyTurnYaw;
        rt.actorRoot.scale.setScalar(rt.popScale);
        rt.actorRoot.position.y = rt.isHover
          ? 0.16 + Math.sin(rt.animTime * 3.1) * 0.045
          : Math.max(0, Math.sin(rt.animTime * 2.4)) * 0.012;
      }

      rt.turntableGroup.rotation.y = rt.yaw;
      rt.turntableGroup.rotation.x = rt.pitch;
      const ringPulse = 1 + Math.sin(rt.animTime * 3.2) * 0.025;
      rt.pedestalRing.scale.set(ringPulse, ringPulse, 1);
      rt.pedestalOuterRing.rotation.z += dt * 0.65;
      if (rt.hoverThrusterRing.visible) {
        const hp = 0.94 + Math.sin(rt.animTime * 6.5) * 0.08;
        rt.hoverThrusterRing.scale.set(hp, hp, 1);
      }

      for (const sp of rt.sparks) {
        const a = sp.angle + rt.animTime * sp.speed;
        const y = sp.heightBase + ((rt.animTime * 0.18 + sp.bobPhase) % 1.15);
        sp.mesh.position.set(Math.cos(a) * sp.radius, y, Math.sin(a) * sp.radius);
        sp.mesh.rotation.y += dt * 2.2;
        const fade = Math.sin(Math.min(1, y / 1.35) * Math.PI);
        (sp.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0.08, fade * 0.78);
      }

      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      cancelShowcasePrewarm();
      resizeObserver?.disconnect();
      // 仅摘除缓存角色与球拍节点，绝不销毁缓存几何体与贴图，供下次秒级复用！
      if (rt.handPaddleMount.parent) {
        rt.handPaddleMount.parent.remove(rt.handPaddleMount);
      }
      rt.paddleSlot.clear();
      rt.actorRoot.clear();
      rt.currentEntry = null;
      disposeObject3DResources(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
      runtimeRef.current = null;
    };
  }, [compact]);

  // 2. 切换角色时从内存缓存秒切 3D 建模（零 2D 跳图、零重新解析停顿）
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;

    const myGen = ++rt.loadGen;

    (rt.pedestalGlow.material as THREE.MeshBasicMaterial).color.set(
      charProf.palette.primaryHex,
    );
    rt.pedestalPlateMat.color.set(charProf.palette.primaryHex);
    rt.pedestalPlateMat.emissive.set(charProf.palette.primaryHex);
    (rt.pedestalRing.material as THREE.MeshBasicMaterial).color.set(
      charProf.palette.accentHex,
    );
    (rt.hoverThrusterRing.material as THREE.MeshBasicMaterial).color.set(
      charProf.palette.primaryHex,
    );
    rt.rimLight.color.set(charProf.palette.primaryHex);
    for (let i = 0; i < rt.sparks.length; i++) {
      (rt.sparks[i].mesh.material as THREE.MeshBasicMaterial).color.set(
        i % 3 === 0
          ? '#FFFFFF'
          : i % 3 === 1
            ? charProf.palette.accentHex
            : charProf.palette.primaryHex,
      );
    }
    rt.hoverThrusterRing.visible = charProf.isHover;
    rt.isHover = charProf.isHover;

    rt.yaw = -0.24;
    rt.yawVel = 0;
    rt.targetPitch = 0;
    rt.idleAutoPause = 1.4;

    let cancelled = false;
    void getOrBuildShowcaseEntry(charId).then((entry) => {
      if (
        cancelled ||
        !entry ||
        !runtimeRef.current ||
        runtimeRef.current.loadGen !== myGen
      ) {
        return;
      }

      const activeRt = runtimeRef.current;
      // 安全摘除上一个缓存角色与球拍（绝不销毁缓存！）
      if (activeRt.handPaddleMount.parent) {
        activeRt.handPaddleMount.parent.remove(activeRt.handPaddleMount);
      }
      activeRt.paddleSlot.clear();
      activeRt.actorRoot.clear();

      // 若该缓存对象曾挂在别的临时舞台（如通道演出），先确保解绑
      if (entry.asset.wrapper.parent) {
        entry.asset.wrapper.parent.remove(entry.asset.wrapper);
      }
      if (entry.paddleGroup && entry.paddleGroup.parent) {
        entry.paddleGroup.parent.remove(entry.paddleGroup);
      }
      if (entry.paddleGroup) {
        activeRt.paddleSlot.add(entry.paddleGroup);
      }

      activeRt.actorRoot.add(entry.asset.wrapper);
      activeRt.currentEntry = entry;
      activeRt.popScale = 0.88;
      resetTennisRigSolverState(activeRt.solverState);

      if (entry.asset.rightHandSocket) {
        activeRt.handPaddleMount.position.set(0, 0, 0);
        activeRt.handPaddleMount.rotation.set(0, 0, 0);
        entry.asset.rightHandSocket.add(activeRt.handPaddleMount);
      } else if (entry.asset.bones.rightHand) {
        activeRt.handPaddleMount.position.set(0.012, -0.015, -0.025);
        activeRt.handPaddleMount.rotation.set(0, 0, 0);
        entry.asset.bones.rightHand.add(activeRt.handPaddleMount);
      }

      const initPose = buildShowcaseTennisPoseTarget(0, null, entry.isHover);
      applyTennisPoseToAsset(
        entry.asset,
        initPose,
        activeRt.solverState,
        0.016,
        activeRt.handPaddleMount,
        true,
      );
    });

    if (prewarmIds && prewarmIds.length > 0) {
      prewarmShowcaseModels(prewarmIds);
    }

    return () => {
      cancelled = true;
    };
  }, [
    charId,
    charProf.isHover,
    charProf.palette.accentHex,
    charProf.palette.primaryHex,
    prewarmIds,
  ]);

  // 3. 纯 360° 鼠标与触控拖曳旋转
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const rt = runtimeRef.current;
    if (!rt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    rt.isDragging = true;
    rt.lastPointerX = e.clientX;
    rt.lastPointerY = e.clientY;
    rt.yawVel = 0;
    rt.idleAutoPause = 3.2;
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rt = runtimeRef.current;
    if (!rt || !rt.isDragging) return;
    const dx = e.clientX - rt.lastPointerX;
    const dy = e.clientY - rt.lastPointerY;
    rt.lastPointerX = e.clientX;
    rt.lastPointerY = e.clientY;

    const deltaYaw = dx * 0.0115;
    rt.yaw += deltaYaw;
    rt.yawVel = deltaYaw * 42;
    rt.targetPitch = Math.max(
      -0.2,
      Math.min(0.24, rt.targetPitch + dy * 0.0035),
    );
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const rt = runtimeRef.current;
    if (!rt || !rt.isDragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    rt.isDragging = false;
    rt.idleAutoPause = 2.8;
    setDragging(false);
  };

  return (
    <div
      className={`ct3d-stage ${compact ? 'is-compact' : ''} ${
        dragging ? 'is-dragging' : ''
      } ${className}`}
      aria-label={`${charProf.name} 3D 持拍旋转展示台`}
    >
      {webglReady && (
        <div
          ref={canvasHostRef}
          className="ct3d-canvas-host is-ready"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUpOrCancel}
          onPointerCancel={handlePointerUpOrCancel}
          role="img"
          aria-label={`拖曳旋转查看 ${charProf.name} 与 ${paddleProf.name}`}
        />
      )}

      {!webglReady && (
        <div className="ct3d-fallback-wrap">
          <CutoutImg
            src={charProf.portraitUrl}
            alt={charProf.name}
            className="ct3d-fallback-img"
          />
        </div>
      )}

      <div className="ct3d-control-dock">
        <div className="ct3d-paddle-chip">
          <span className="ct3d-chip-dot" />
          <span>{paddleProf.name}</span>
          {webglReady && <em className="ct3d-rotate-tag">↔ 拖动旋转</em>}
        </div>
      </div>
    </div>
  );
};
