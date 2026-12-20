import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ARENA_THEMES } from '../config/arenaConfig';
import {
  DIFFICULTY_PROFILES,
  DifficultyLevel,
} from '../config/difficultyConfig';
import {
  getCharacterProfile,
  getSignaturePaddleProfile,
} from '../config/rosterConfig';
import {
  disposeObject3DResources,
} from '../render/gltfModelAdapter';
import {
  TUNNEL_RUN_CADENCE,
  applyTennisPoseToAsset,
  buildTunnelRunPoseTarget,
  createTennisRigSolverState,
  resetTennisRigSolverState,
} from '../render/tennisPoseSolver';
import {
  ArenaThemeId,
  CharacterId,
  RuleVariant,
} from '../types/gameTypes';
import {
  BuiltShowcaseEntry,
  getOrBuildShowcaseEntry,
} from './CharacterTurntable3D';
import { CutoutImg } from './cutoutImage';
import { getArenaBannerUrl } from './uiTextureAssets';
import { BoltIcon, ShieldIcon, StadiumIcon } from './UiIcons';

export interface VsSplashContext {
  stageHeading: string;
  playerCharId: CharacterId;
  aiCharId: CharacterId;
  arenaId: ArenaThemeId;
  difficulty: DifficultyLevel;
  ruleVariant: RuleVariant;
  dynamicCourtEnabled?: boolean;
}

export interface VsLoadingSplashProps {
  context: VsSplashContext;
  modalOpen?: boolean;
  /** 对局双方真实 3D 模型与球拍是否已在主引擎挂载就绪（默认 true 兼容无引擎测试） */
  assetsReady?: boolean;
  onFinish: () => void;
}

const TUNNEL_ACCENT_BY_ARENA: Record<
  ArenaThemeId,
  { wall: string; floor: string; neon: string; gate: string; fog: string }
> = {
  sunshine_coast: {
    wall: '#0F2B6B',
    floor: '#122E72',
    neon: '#00D4FF',
    gate: '#FFF4C2',
    fog: '#0C2154',
  },
  bamboo_courtyard: {
    wall: '#0B352A',
    floor: '#0E3F31',
    neon: '#22E58B',
    gate: '#FFEFA8',
    fog: '#082820',
  },
  crimson_arena: {
    wall: '#3E141B',
    floor: '#4B1820',
    neon: '#FF9B26',
    gate: '#FFE9B3',
    fog: '#2C0D12',
  },
  cyber_rooftop: {
    wall: '#12133C',
    floor: '#17174A',
    neon: '#A855F7',
    gate: '#80F2FF',
    fog: '#0B0B2A',
  },
};

const WALKOUT_DURATION_MS = 2700;

/**
 * 赛前「3D 球员通道跑步进场」过渡演出（VsLoadingSplash）：
 * - 实时三维透视体育馆球员通道，沿途流光拱门、指引灯带与尽头耀眼赛场出口光门扑面而来；
 * - 玩家选定的 3D 主角手持专属本命 3D 球拍，以真实骨骼跑步步态大步流星奔向赛场；
 * - 底部简洁转播对阵条展示我方与对手信息及赛前锦囊，点击或按空格随时秒切实战开球；
 * - 在无 WebGL 环境（如服务端测试）下自动优雅降级。
 */
export const VsLoadingSplash: React.FC<VsLoadingSplashProps> = ({
  context,
  modalOpen = false,
  assetsReady = true,
  onFinish,
}) => {
  const pChar = getCharacterProfile(context.playerCharId);
  const pPad = getSignaturePaddleProfile(context.playerCharId);
  const aChar = getCharacterProfile(context.aiCharId);
  const aPad = getSignaturePaddleProfile(context.aiCharId);
  const arena = ARENA_THEMES[context.arenaId];
  const diff = DIFFICULTY_PROFILES[context.difficulty];
  const isSurge = context.ruleVariant === 'surge';
  const dynamicActive = isSurge && (context.dynamicCourtEnabled ?? true);

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const [webglActive, setWebglActive] = useState(true);
  const [exitRequested, setExitRequested] = useState(false);
  const finishedOnceRef = useRef(false);

  const requestExit = (): void => {
    setExitRequested(true);
  };

  useEffect(() => {
    if (!exitRequested || !assetsReady || finishedOnceRef.current) return;
    finishedOnceRef.current = true;
    onFinish();
  }, [assetsReady, exitRequested, onFinish]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setExitRequested(true);
    }, WALKOUT_DURATION_MS);

    const handleKey = (e: KeyboardEvent): void => {
      if (modalOpen) return;
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setExitRequested(true);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKey);
    };
  }, [modalOpen]);

  // 实时 3D 球员通道跑步进场场景
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglActive(false);
      return;
    }

    const theme = TUNNEL_ACCENT_BY_ARENA[context.arenaId];
    const isMobileCap =
      typeof window !== 'undefined' &&
      ((typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches) ||
        window.innerWidth <= 900);
    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, isMobileCap ? 1.25 : 1.5),
    );
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.className = 'tunnel-webgl-canvas';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(theme.fog);
    scene.fog = new THREE.Fog(theme.fog, 11, 30);

    const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 60);
    camera.position.set(1.25, 1.18, 2.75);
    camera.lookAt(0, 0.85, -3.5);

    const hemi = new THREE.HemisphereLight('#FFFFFF', theme.wall, 1.15);
    scene.add(hemi);

    const gateKeyLight = new THREE.PointLight(theme.gate, 16, 26, 1.3);
    gateKeyLight.position.set(0, 2.6, -13.5);
    scene.add(gateKeyLight);

    const heroFillLight = new THREE.DirectionalLight('#FFFBF2', 1.75);
    heroFillLight.position.set(2.4, 3.2, 4.0);
    scene.add(heroFillLight);

    const heroRimLight = new THREE.DirectionalLight(pChar.palette.primaryHex, 1.5);
    heroRimLight.position.set(-2.4, 2.4, -4.5);
    scene.add(heroRimLight);

    // 1. 球员通道地板与两侧墙面（长廊纵深 34 米）
    const floorMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 36),
      new THREE.MeshStandardMaterial({
        color: theme.floor,
        roughness: 0.28,
        metalness: 0.22,
      }),
    );
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(0, 0, -10);
    scene.add(floorMesh);

    // 中央奔跑红毯/蓝毯赛道
    const carpetMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.35, 36),
      new THREE.MeshStandardMaterial({
        color: pChar.palette.primaryHex,
        roughness: 0.42,
        metalness: 0.08,
      }),
    );
    carpetMesh.rotation.x = -Math.PI / 2;
    carpetMesh.position.set(0, 0.008, -10);
    scene.add(carpetMesh);

    const wallMat = new THREE.MeshStandardMaterial({
      color: theme.wall,
      roughness: 0.52,
      metalness: 0.18,
    });
    for (const sx of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(36, 4.4), wallMat);
      wall.position.set(sx * 2.8, 2.2, -10);
      wall.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      scene.add(wall);

      // 侧墙底部连续灯带
      const trimStrip = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.12, 34),
        new THREE.MeshBasicMaterial({ color: theme.neon }),
      );
      trimStrip.position.set(sx * 2.74, 0.28, -10);
      scene.add(trimStrip);
    }

    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 36), wallMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, 4.2, -10);
    scene.add(ceiling);

    // 2. 沿通道循环飞掠的 10 道流光发光拱门与地面箭头光带
    const archGroup = new THREE.Group();
    scene.add(archGroup);
    const arches: THREE.Group[] = [];
    const archSpan = 3.0;
    const archCount = 10;
    const ribMat = new THREE.MeshStandardMaterial({
      color: '#1E3A8A',
      roughness: 0.32,
      metalness: 0.45,
    });
    const neonMat = new THREE.MeshBasicMaterial({ color: theme.neon });
    const goldMat = new THREE.MeshBasicMaterial({ color: '#FFE066' });

    for (let i = 0; i < archCount; i++) {
      const unit = new THREE.Group();
      for (const sx of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.26, 4.1, 0.28), ribMat);
        post.position.set(sx * 2.66, 2.05, 0);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 3.6, 0.08), neonMat);
        strip.position.set(sx * 2.52, 2.0, 0.12);
        unit.add(post, strip);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(5.55, 0.28, 0.28), ribMat);
      beam.position.set(0, 4.05, 0);
      const topLight = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.09, 0.12), goldMat);
      topLight.position.set(0, 3.88, 0.12);
      const floorStrip = new THREE.Mesh(
        new THREE.PlaneGeometry(1.9, 0.12),
        new THREE.MeshBasicMaterial({
          color: '#FFFFFF',
          transparent: true,
          opacity: 0.65,
        }),
      );
      floorStrip.rotation.x = -Math.PI / 2;
      floorStrip.position.set(0, 0.016, 0);
      unit.add(beam, topLight, floorStrip);
      unit.position.z = 5 - i * archSpan;
      archGroup.add(unit);
      arches.push(unit);
    }

    // 3. 通道尽头耀眼赛场出口光门与柔和径向光晕（关闭雾效，呈现冲出昏暗通道迎向阳光赛场的视觉震撼）
    const exitGate = new THREE.Mesh(
      new THREE.PlaneGeometry(4.8, 3.9),
      new THREE.MeshBasicMaterial({
        color: theme.gate,
        transparent: true,
        opacity: 0.98,
        fog: false,
      }),
    );
    exitGate.position.set(0, 1.95, -22.5);
    scene.add(exitGate);

    // 柔和径向渐变贴图（避免圆形硬边）
    let haloTex: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const g = c.getContext('2d');
      if (g) {
        const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
        grad.addColorStop(0, 'rgba(255,255,240,0.95)');
        grad.addColorStop(0.42, 'rgba(255,232,160,0.45)');
        grad.addColorStop(1, 'rgba(255,232,160,0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, 128, 128);
        haloTex = new THREE.CanvasTexture(c);
      }
    }
    const exitHalo = new THREE.Mesh(
      new THREE.PlaneGeometry(8.6, 7.6),
      new THREE.MeshBasicMaterial({
        map: haloTex,
        color: theme.gate,
        transparent: true,
        opacity: 0.76,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    exitHalo.position.set(0, 2.05, -21.2);
    scene.add(exitHalo);

    // 4. 迎面飞驰的 24 颗璀璨通道星光微粒
    const sparkGeo = new THREE.OctahedronGeometry(0.036, 0);
    const tunnelSparks: Array<{ mesh: THREE.Mesh; speed: number }> = [];
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(
        sparkGeo,
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? '#FFFFFF' : i % 3 === 0 ? '#FFE066' : theme.neon,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      m.position.set(
        (Math.random() - 0.5) * 4.4,
        0.35 + Math.random() * 3.1,
        -20 + Math.random() * 24,
      );
      scene.add(m);
      tunnelSparks.push({ mesh: m, speed: 9.5 + Math.random() * 6.5 });
    }

    // 5. 通道内奔跑的 3D 英雄节点（直接从缓存秒挂载，无需重新解析 GLB！）
    const runnerGroup = new THREE.Group();
    scene.add(runnerGroup);

    const runnerShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.42, 24),
      new THREE.MeshBasicMaterial({
        color: '#060D24',
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      }),
    );
    runnerShadow.rotation.x = -Math.PI / 2;
    runnerShadow.position.y = 0.02;
    scene.add(runnerShadow);

    const handPaddleMount = new THREE.Group();
    const paddleSlot = new THREE.Group();
    paddleSlot.position.set(0, 0.132, 0);
    handPaddleMount.add(paddleSlot);

    const solverState = createTennisRigSolverState();
    let mountedEntry: BuiltShowcaseEntry | null = null;
    let disposed = false;

    void getOrBuildShowcaseEntry(context.playerCharId).then((entry) => {
      if (disposed || !entry) return;
      if (entry.asset.wrapper.parent) {
        entry.asset.wrapper.parent.remove(entry.asset.wrapper);
      }
      if (entry.paddleGroup && entry.paddleGroup.parent) {
        entry.paddleGroup.parent.remove(entry.paddleGroup);
      }
      paddleSlot.clear();
      if (entry.paddleGroup) {
        paddleSlot.add(entry.paddleGroup);
      }
      runnerGroup.clear();
      runnerGroup.add(entry.asset.wrapper);
      mountedEntry = entry;
      resetTennisRigSolverState(solverState);

      if (entry.asset.rightHandSocket) {
        handPaddleMount.position.set(0, 0, 0);
        handPaddleMount.rotation.set(0, 0, 0);
        entry.asset.rightHandSocket.add(handPaddleMount);
      } else if (entry.asset.bones.rightHand) {
        handPaddleMount.position.set(0.012, -0.015, -0.025);
        handPaddleMount.rotation.set(0, 0, 0);
        entry.asset.bones.rightHand.add(handPaddleMount);
      }

      const initPose = buildTunnelRunPoseTarget(0, entry.isHover);
      applyTennisPoseToAsset(entry.asset, initPose, solverState, 0.016, handPaddleMount, true);
    });

    const syncSize = () => {
      const w = Math.max(280, host.clientWidth || window.innerWidth);
      const h = Math.max(220, host.clientHeight || window.innerHeight);
      const aspect = w / h;
      renderer.setSize(w, h, false);
      camera.aspect = aspect;
      camera.fov =
        aspect < 0.9 ? Math.min(60, 46 + (0.9 - aspect) * 26) : 46;
      camera.updateProjectionMatrix();
    };
    syncSize();
    window.addEventListener('resize', syncSize);
    window.addEventListener('orientationchange', syncSize);

    let rafId = 0;
    let elapsed = 0;
    let lastMs = performance.now();
    const totalSec = WALKOUT_DURATION_MS / 1000;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) / 1000));
      lastMs = now;
      elapsed += dt;
      const u = Math.min(1, elapsed / totalSec);

      // 拱门持续高速向镜头掠过，营造大步奔跑穿过球员通道的速度感
      const runSpeed = 8.4 + u * 5.2;
      for (const arch of arches) {
        arch.position.z += runSpeed * dt;
        if (arch.position.z > 6.5) {
          arch.position.z -= archCount * archSpan;
        }
      }

      for (const sp of tunnelSparks) {
        sp.mesh.position.z += sp.speed * dt;
        sp.mesh.rotation.y += dt * 4.2;
        if (sp.mesh.position.z > 5.0) {
          sp.mesh.position.z = -20.5;
          sp.mesh.position.x = (Math.random() - 0.5) * 4.4;
        }
      }

      // 出口光门随冲刺临近逐渐放大明亮
      const gateScale = 1 + u * 0.42;
      exitGate.scale.setScalar(gateScale);
      exitHalo.scale.setScalar(1 + u * 0.65 + Math.sin(elapsed * 8) * 0.06);

      // 英雄沿通道向 -Z 赛场出口全力奔跑（最后 0.55 秒加速冲入光芒！）
      const sprintZ = -u * 5.2 - Math.pow(Math.max(0, u - 0.72) / 0.28, 2) * 6.5;
      if (mountedEntry) {
        const pose = buildTunnelRunPoseTarget(elapsed, mountedEntry.isHover);
        const bodyTurnYaw = applyTennisPoseToAsset(
          mountedEntry.asset,
          pose,
          solverState,
          dt,
          handPaddleMount,
          false,
        );
        const runPhase = elapsed * TUNNEL_RUN_CADENCE;
        const bounceY = mountedEntry.isHover
          ? 0.18 + Math.sin(elapsed * 4.5) * 0.05
          : Math.pow(Math.sin(runPhase), 2) * 0.088;
        runnerGroup.position.set(0, bounceY, sprintZ);
        runnerGroup.rotation.y = bodyTurnYaw;
      } else {
        runnerGroup.position.set(0, 0, sprintZ);
      }
      runnerShadow.position.set(0, 0.02, sprintZ);

      // 电影级转播低仰角跟拍运镜：从清晰侧后 3/4 视角平滑跟进至背影冲刺入场，完整展现自然流畅的全身跑步摆臂
      const camX = 1.62 * (1 - u * 0.68) + Math.sin(elapsed * 2.0) * 0.05;
      const camY = 0.98 + u * 0.18 + Math.pow(Math.sin(elapsed * TUNNEL_RUN_CADENCE), 2) * 0.022;
      const camZ = sprintZ + 2.75 - u * 0.45;
      camera.position.set(camX, camY, camZ);
      camera.lookAt(0, 0.78, sprintZ - 2.6);

      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncSize);
      window.removeEventListener('orientationchange', syncSize);
      // 仅安全摘除缓存角色与球拍，不销毁缓存资源！
      if (handPaddleMount.parent) {
        handPaddleMount.parent.remove(handPaddleMount);
      }
      paddleSlot.clear();
      runnerGroup.clear();
      disposeObject3DResources(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, [context.arenaId, context.playerCharId, pChar.palette.primaryHex]);

  return (
    <div
      className="pop-vs-splash is-tunnel-walkout"
      onClick={requestExit}
      style={
        {
          '--p1-color': pChar.palette.primaryHex,
          '--p2-color': aChar.palette.primaryHex,
          '--vs-arena-tex': `url(${getArenaBannerUrl(context.arenaId)})`,
        } as React.CSSProperties
      }
      role="dialog"
      aria-label="球员通道奔跑进场过渡画面"
    >
      {/* 实时 3D 体育馆球员通道 WebGL 画布 */}
      {webglActive && (
        <div ref={canvasHostRef} className="tunnel-canvas-host" aria-hidden="true" />
      )}

      {/* 无 WebGL 时的优雅降级底图 */}
      {!webglActive && (
        <div className="tunnel-fallback-bg" aria-hidden="true" />
      )}

      {/* 出口入场柔和白金闪光遮罩（最后 0.45 秒平滑衔接进入赛场） */}
      <div className="tunnel-exit-flash" aria-hidden="true" />

      {/* 顶部赛事胶囊 */}
      <header className="pop-vs-header tunnel-top-bar">
        <span className="vs-stage-badge">{context.stageHeading}</span>
        <div className="pop-vs-stadium-pill">
          <StadiumIcon size={15} />
          <strong>{arena.name}</strong>
          <span>·</span>
          <em>{dynamicActive ? arena.dynamicMechanicTitle : '标准赛场'}</em>
        </div>
      </header>

      {/* 底部主机级转播对阵条 + 赛前锦囊 + 进场进度条 */}
      <footer className="pop-vs-footer tunnel-broadcast-dock">
        <div className="tunnel-matchup-strip">
          <div className="tunnel-fighter p1">
            <div className="tunnel-avatar">
              <CutoutImg src={pChar.portraitUrl} alt={pChar.name} />
            </div>
            <div className="tunnel-fighter-meta">
              <span className="tunnel-role-tag p1">
                我方出战 · {pChar.archetypeLabel}
              </span>
              <h2>{pChar.name}</h2>
              <p>
                <BoltIcon size={13} /> {pPad.name}
                {isSurge ? ` · 【${pPad.skillName}】` : ''}
              </p>
            </div>
          </div>

          <div className="tunnel-vs-core">
            <span className="tunnel-walkout-tag">球员通道进场中</span>
            <strong className="tunnel-vs-letters">VS</strong>
          </div>

          <div className="tunnel-fighter p2">
            <div className="tunnel-fighter-meta align-right">
              <span className="tunnel-role-tag p2">
                {aChar.mastersBossOnly ? '大师杯 BOSS' : '对手'} ({diff.label}) ·{' '}
                {aChar.archetypeLabel}
              </span>
              <h2>{aChar.name}</h2>
              <p>
                <BoltIcon size={13} /> {aPad.name}
                {isSurge ? ` · 【${aPad.skillName}】` : ''}
              </p>
            </div>
            <div className="tunnel-avatar">
              <CutoutImg src={aChar.portraitUrl} alt={aChar.name} />
            </div>
          </div>
        </div>

        <div className="pop-vs-tip-card">
          <span className="vs-tip-pill">
            <ShieldIcon size={13} /> 赛前锦囊
          </span>
          <p>
            {isSurge
              ? aPad.counterTip
              : '轻按蓄力打出柔和控球，长按甜点绿区轰出极速重抽，抓住对手高球果断起跳暴扣！'}
          </p>
        </div>

        <div className="pop-vs-progress-shell">
          <div className="pop-vs-progress-fill tunnel-progress-anim" />
        </div>
        <span className="pop-vs-skip-note">
          {exitRequested && !assetsReady
            ? '正在装载选手与赛场 3D 模型，即将进场开球...'
            : '点击屏幕或按 [空格键] 立即进场开球'}
        </span>
      </footer>
    </div>
  );
};
