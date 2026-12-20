import * as THREE from 'three';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { CHARACTER_ROSTER, CORE_PADDLES } from '../config/rosterConfig';
import { GameEngine } from '../core/gameEngine';
import { TournamentManager } from '../modes/campaignModes';
import {
  createInitialAiState,
  createInitialPlayerState,
} from '../player/playerController';
import { BallRenderer } from '../render/ballRenderer';
import { CourtRenderer } from '../render/courtRenderer';
import {
  fetchAndParseGlbUrl,
  fetchCachedGlbBuffer,
  prefetchModelFiles,
  resetGlbCacheForTesting,
  resolveModelUrl,
  setLowPriorityGlbGate,
} from '../render/gltfModelAdapter';
import { PlayerRenderer } from '../render/playerRenderer';
import {
  cancelShowcasePrewarm,
  fetchCachedGlbBuffer as turntableFetchCachedGlbBuffer,
  resolveModelUrl as turntableResolveModelUrl,
} from '../ui/CharacterTurntable3D';
import { createDefaultCareerProfile } from '../career/careerSystem';
import { loadSharedImageElement } from '../ui/cutoutImage';
import { MainHub } from '../ui/MainHub';
import { TitleScreen } from '../ui/TitleScreen';
import { TournamentHub } from '../ui/TournamentHub';
import { preloadUiTextures, UI_TEXTURES } from '../ui/uiTextureAssets';
import { VsLoadingSplash } from '../ui/VsLoadingSplash';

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
  (globalThis as unknown as Record<string, unknown>).createImageBitmap =
    async () => ({
      width: 1,
      height: 1,
      close() {},
    });
}

async function getFsAndRoot(): Promise<{
  fs: NodeFsLike;
  path: NodePathLike;
  rootDir: string;
}> {
  const fsMod = 'node:fs';
  const pathMod = 'node:path';
  const fs = (await import(/* @vite-ignore */ fsMod)) as NodeFsLike;
  const path = (await import(/* @vite-ignore */ pathMod)) as NodePathLike;
  const proc = (globalThis as unknown as { process: { cwd: () => string } })
    .process;
  return { fs, path, rootDir: proc.cwd() };
}

/** 构造一个合法的最小二进制 GLB（含真实三角形网格），用于毫秒级模拟网络调度与乱序竞态 */
function createMinimalValidGlbBuffer(): ArrayBuffer {
  const positions = new Float32Array([
    -0.1, 0.0, 0.0,
    0.1, 0.0, 0.0,
    0.0, 0.3, -0.05,
  ]);
  const indices = new Uint16Array([0, 1, 2]);
  const posBytes = new Uint8Array(positions.buffer);
  const idxBytes = new Uint8Array(indices.buffer);
  const binLength = 36 + 8; // 36 bytes float32 + 6 bytes uint16 padded to 8
  const binChunk = new Uint8Array(binLength);
  binChunk.set(posBytes, 0);
  binChunk.set(idxBytes, 36);

  const gltfJson = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [
      {
        primitives: [{ attributes: { POSITION: 0 }, indices: 1 }],
      },
    ],
    buffers: [{ byteLength: binLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36, target: 34962 },
      { buffer: 0, byteOffset: 36, byteLength: 6, target: 34963 },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: 'VEC3',
        min: [-0.1, 0.0, -0.05],
        max: [0.1, 0.3, 0.0],
      },
      {
        bufferView: 1,
        componentType: 5123,
        count: 3,
        type: 'SCALAR',
      },
    ],
  };

  let jsonStr = JSON.stringify(gltfJson);
  while (jsonStr.length % 4 !== 0) {
    jsonStr += ' ';
  }
  const jsonBytes = new TextEncoder().encode(jsonStr);
  const totalLength = 12 + 8 + jsonBytes.byteLength + 8 + binChunk.byteLength;
  const out = new ArrayBuffer(totalLength);
  const dv = new DataView(out);
  const u8 = new Uint8Array(out);

  // Header: 'glTF', version 2, totalLength
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, totalLength, true);

  // Chunk 0: JSON
  dv.setUint32(12, jsonBytes.byteLength, true);
  dv.setUint32(16, 0x4e4f534a, true);
  u8.set(jsonBytes, 20);

  // Chunk 1: BIN
  const binHeaderOffset = 20 + jsonBytes.byteLength;
  dv.setUint32(binHeaderOffset, binChunk.byteLength, true);
  dv.setUint32(binHeaderOffset + 4, 0x004e4942, true);
  u8.set(binChunk, binHeaderOffset + 8);

  return out;
}

const origFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = origFetch;
  resetGlbCacheForTesting();
});

describe('破界大师杯机器 BOSS 角色切换一致性、首屏 UI 贴图优先调度与零老原型闪烁回归套件', () => {
  it('共享 GLB 双通道调度器：UI 贴图闸门期间低优背景 GLB 严格让路，高优对局角色直通且支持低优排队自动提权与瞬态重试', async () => {
    const sampleGlb = createMinimalValidGlbBuffer();
    const fetchLog: Array<{ url: string; priority?: string }> = [];
    let failOnceCount = 0;

    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const url = String(input);
      fetchLog.push({
        url,
        priority: (init as { priority?: string } | undefined)?.priority,
      });

      if (url.endsWith('bot_papa.glb') && failOnceCount === 0) {
        failOnceCount += 1;
        return new Response('Service Unavailable', { status: 503 });
      }
      if (url.endsWith('missing_404.glb')) {
        return new Response('Not Found', { status: 404 });
      }
      return new Response(sampleGlb.slice(0), {
        status: 200,
        headers: { 'Content-Type': 'model/gltf-binary' },
      });
    }) as typeof fetch;

    // 1. 开启首屏 UI 贴图优先闸门：此时低优场景道具与预热请求绝不能抢先发起任何网络 fetch
    let releaseUiGate!: () => void;
    const uiGate = new Promise<void>((resolve) => {
      releaseUiGate = resolve;
    });
    setLowPriorityGlbGate(uiGate);

    const lowPropPromise = fetchCachedGlbBuffer('scene_lantern.glb', 'low');
    const lowBossPrewarm = fetchCachedGlbBuffer('bot_bobo.glb', 'low');
    await new Promise<void>((r) => setTimeout(r, 20));
    expect(
      fetchLog,
      '首屏 UI 闸门未放行前，低优背景 GLB 请求数为 0，100% 让出带宽给 UI 贴图',
    ).toHaveLength(0);

    // 2. 玩家进入选人/开球高优请求 bot_bobo.glb：原本排在低优队列中的任务应立即插队提权直通，且与展示台共享同一缓存零重复下载！
    const highBossFromTurntable = turntableFetchCachedGlbBuffer(
      turntableResolveModelUrl('bot_bobo.glb'),
      'high',
    );
    const [bufLowPromoted, bufHigh] = await Promise.all([
      lowBossPrewarm,
      highBossFromTurntable,
    ]);
    expect(bufHigh).toBeTruthy();
    expect(bufLowPromoted).toBe(bufHigh);
    expect(
      fetchLog.filter((item) => item.url.endsWith('bot_bobo.glb')),
      '展示台与主引擎共享同一缓存与提权任务，仅发起 1 次 fetch',
    ).toHaveLength(1);
    expect(fetchLog[0].priority).toBe('high');
    expect(
      fetchLog.filter((item) => item.url.endsWith('scene_lantern.glb')),
      '低优道具在 UI 闸门未放行前仍保持挂起',
    ).toHaveLength(0);

    // 主引擎随后解析 bot_bobo.glb 直接命中内存缓存，不再产生任何新网络请求
    const parsedGltf = await fetchAndParseGlbUrl('/models/bot_bobo.glb', 'high');
    expect(parsedGltf?.scene).toBeTruthy();
    expect(
      fetchLog.filter((item) => item.url.endsWith('bot_bobo.glb')),
    ).toHaveLength(1);

    // 3. 放行 UI 贴图闸门后，后台低优场景道具自动恢复下载
    releaseUiGate();
    const lanternBuf = await lowPropPromise;
    expect(lanternBuf).toBeTruthy();
    expect(
      fetchLog.filter((item) => item.url.endsWith('scene_lantern.glb')),
    ).toHaveLength(1);

    // 4. 偶发 503 自动指数退避重试成功，而真实 404 快速失败且不污染后续重试
    const retriedBuf = await fetchCachedGlbBuffer('bot_papa.glb', 'high');
    expect(retriedBuf).toBeTruthy();
    expect(
      fetchLog.filter((item) => item.url.endsWith('bot_papa.glb')).length,
    ).toBe(2);

    const missingBuf = await fetchCachedGlbBuffer('missing_404.glb', 'high');
    expect(missingBuf).toBeNull();
    expect(
      fetchLog.filter((item) => item.url.endsWith('missing_404.glb')).length,
    ).toBe(1);
  });

  it('大师杯对手切换（默认泡泡海獭 baobao -> 首轮机器 BOSS 零号·白星 bot_bobo）：立即卸载旧角色、防乱序覆盖并完整挂载真实机器 BOSS 建模', async () => {
    const { fs, path, rootDir } = await getFsAndRoot();
    const modelsDir = path.resolve(rootDir, 'public/models');

    // 用可控延迟开关拦截 bot_bobo.glb，模拟首进大师杯时 bot_bobo 尚在网络传输中的真实窗口
    let releaseBotBoboNetwork!: () => void;
    const botBoboGate = new Promise<void>((resolve) => {
      releaseBotBoboNetwork = resolve;
    });
    let failFirstKekeOnce = true;
    const requestedUrls: string[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);

      if (url.endsWith('/manifest.json')) {
        const manifestText = fs.readFileSync(
          path.join(modelsDir, 'manifest.json'),
          'utf-8',
        );
        return new Response(manifestText, {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const fileName = url.split('/').pop()?.split('?')[0] ?? '';
      if (fileName === 'bot_bobo.glb') {
        await botBoboGate;
      }
      if (fileName === 'keke.glb' && failFirstKekeOnce) {
        failFirstKekeOnce = false;
        // 模拟整轮网络断连失败（返回 404/网络断开后不缓存黑名单），验证后续 waitForActiveActorsReady 能成功恢复真实 GLB！
        return new Response('Temporary CDN miss', { status: 404 });
      }

      const fullPath = path.join(modelsDir, fileName);
      if (!fs.existsSync(fullPath)) {
        return new Response('Not Found', { status: 404 });
      }
      const raw = fs.readFileSync(fullPath);
      const copy = new Uint8Array(raw.byteLength);
      copy.set(raw);
      return new Response(copy.buffer, {
        status: 200,
        headers: { 'Content-Type': 'model/gltf-binary' },
      });
    }) as typeof fetch;

    // 构造携带真实 PlayerRenderer / CourtRenderer / BallRenderer 的引擎运行时上下文，复刻 GameEngine 完整角色槽生命周期
    const scene = new THREE.Scene();
    const playerRenderer = new PlayerRenderer(scene, 'player');
    const aiRenderer = new PlayerRenderer(scene, 'ai');
    const courtRenderer = new CourtRenderer(scene);
    const ballRenderer = new BallRenderer(scene);
    const tournamentMgr = new TournamentManager();

    const engineCtx: Record<string, unknown> = {
      disposed: false,
      gameMode: 'world_tour',
      ruleVariant: 'classic',
      difficulty: 'normal',
      arenaTheme: 'sunshine_coast',
      dynamicCourtEnabled: false,
      showPodium: false,
      windSpeedX: 0,
      windPhase: 0,
      portalPhase: 0,
      playerCharId: 'momo',
      playerPaddleId: CHARACTER_ROSTER.momo.signaturePaddleId,
      aiCharId: 'baobao',
      aiPaddleId: CHARACTER_ROSTER.baobao.signaturePaddleId,
      player: createInitialPlayerState(),
      aiPlayer: createInitialAiState(),
      hazards: [],
      labOptions: {
        showTrajectories: false,
        showLandingGuide: true,
        showReachRing: false,
      },
      playerRenderer,
      aiRenderer,
      courtRenderer,
      ballRenderer,
      tournamentMgr,
      slotLoadGen: {},
      missingGlbCache: new Set<string>(),
      manualCharOverride: { player: false, ai: false },
      manualPaddleOverride: { player: false, ai: false },
      loadedRosterCharId: { player: null, ai: null },
      loadedRosterPaddleId: { player: null, ai: null },
      inflightRosterCharId: { player: null, ai: null },
      inflightRosterPaddleId: { player: null, ai: null },
      activeCharTasks: {
        player: Promise.resolve(),
        ai: Promise.resolve(),
      },
      activePaddleTasks: {
        player: Promise.resolve(),
        ai: Promise.resolve(),
      },
      manifestData: { pickleball: 'scene_pickleball.glb' },
      manifestConfigPromise: Promise.resolve(),
      loadedManifestSlots: new Set<string>(),
      inflightManifestSlots: new Map<string, Promise<void>>(),
      cameraController: {
        getShowcaseMode: () => 'off',
        setShowcaseMode: () => {},
      },
      resetFullMatchCounters: () => {},
      applyModeSetup: () => {},
      setCrowdMood: () => {},
      emitSnapshot: () => {},
    };
    Object.setPrototypeOf(engineCtx, GameEngine.prototype);
    const eng = engineCtx as unknown as GameEngine;

    // 步骤 1：初始默认状态（模拟玩家停留在主菜单期间，后台已将默认对手 baobao 泡泡海獭 3D 模型挂载到 aiRenderer）
    await eng.waitForActiveActorsReady(5000);
    expect(aiRenderer.hasCustomCharacter()).toBe(true);
    expect(
      (engineCtx.loadedRosterCharId as { ai: string | null }).ai,
    ).toBe('baobao');

    // 步骤 2：模拟玩家在首次弱网下点击选了「可可猫 keke」（首次 keke.glb 遭遇失败，验证绝不永久拉黑！）
    eng.setPlayerCharacter('keke');
    await (engineCtx.activeCharTasks as { player: Promise<void> }).player;
    expect(
      (engineCtx.missingGlbCache as Set<string>).has('keke.glb'),
      '官方主角 GLB 偶发加载失败绝不能被永久拉黑进 missingGlbCache',
    ).toBe(false);

    // 步骤 3：玩家在破界大师杯点击「出战开球」切入首轮对阵机器 BOSS「零号·白星 bot_bobo」
    // 此时 bot_bobo.glb 仍在网络阻塞中：旧对手 baobao.glb 必须在同一毫秒被立即卸载，绝不可残留在球场上冒充机器人！
    eng.startTournament('keke');
    expect(engineCtx.aiCharId).toBe('bot_bobo');
    expect(engineCtx.aiPaddleId).toBe(CORE_PADDLES.cloud_core.id);
    expect(
      aiRenderer.hasCustomCharacter(),
      'bot_bobo 下载完成前必须立即卸除旧角色 baobao.glb，彻底杜绝场上出现错乱的泡泡海獭建模',
    ).toBe(false);
    expect(
      (engineCtx.loadedRosterCharId as { ai: string | null }).ai,
    ).toBeNull();
    expect(aiRenderer.getActiveVisorStyle()).toBe(
      CHARACTER_ROSTER.bot_bobo.palette.visorStyle,
    );
    expect(eng.areActiveActorsReady()).toBe(false);

    // 步骤 4：放行 bot_bobo.glb 网络传输，并通过通道进场闸门 waitForActiveActorsReady 等待双方真实 3D 模型就绪
    releaseBotBoboNetwork();
    const allReady = await eng.waitForActiveActorsReady(6500);
    expect(
      allReady,
      '可可猫（自动重试恢复）与零号·白星双方真实 3D 角色与专属球拍必须在进场前 100% 挂载就绪',
    ).toBe(true);
    expect(playerRenderer.hasCustomCharacter()).toBe(true);
    expect(playerRenderer.hasCustomPaddle()).toBe(true);
    expect(aiRenderer.hasCustomCharacter()).toBe(true);
    expect(aiRenderer.hasCustomPaddle()).toBe(true);
    expect(
      (engineCtx.loadedRosterCharId as { player: string; ai: string }),
    ).toEqual({
      player: 'keke',
      ai: 'bot_bobo',
    });

    // 步骤 5：同局重开或重复同步角色时，不得重复下载或拆卸已挂载好的 3D 模型（零原型闪断）
    const fetchCountBeforeRetry = requestedUrls.length;
    (
      eng as unknown as { syncRosterAndArenaVisuals: (p?: string) => void }
    ).syncRosterAndArenaVisuals('high');
    expect(requestedUrls.length).toBe(fetchCountBeforeRetry);
    expect(aiRenderer.hasCustomCharacter()).toBe(true);

    // 步骤 6：大师杯连续晋级全部后续轮次（R2 bot_papa -> R3 bot_dudu -> R4 bot_kaka），每轮均立即卸除旧 BOSS 并挂载当轮专属机器 BOSS 与本命拍
    for (const expectedBoss of ['bot_papa', 'bot_dudu', 'bot_kaka'] as const) {
      tournamentMgr.onMatchFinished(true);
      eng.advanceTournamentRound();
      expect(engineCtx.aiCharId).toBe(expectedBoss);
      const ready = await eng.waitForActiveActorsReady(6500);
      expect(ready).toBe(true);
      expect(
        (engineCtx.loadedRosterCharId as { ai: string | null }).ai,
      ).toBe(expectedBoss);
      expect(
        (engineCtx.loadedRosterPaddleId as { ai: string | null }).ai,
      ).toBe(CHARACTER_ROSTER[expectedBoss].signaturePaddleId);
    }

    // 步骤 7：切入发球机自由练（training）模式，校验 waitForActiveActorsReady 会同步确保 scene_machine.glb 真实 3D 发球机就绪
    (engineCtx.manifestData as Record<string, string>).machine =
      'scene_machine.glb';
    engineCtx.gameMode = 'training';
    expect(
      eng.areActiveActorsReady(),
      '发球机 GLB 尚未加载前 training 模式不应提前判定就绪',
    ).toBe(false);
    const trainingReady = await eng.waitForActiveActorsReady(6500);
    expect(trainingReady).toBe(true);
    expect(
      (engineCtx.loadedManifestSlots as Set<string>).has('machine'),
    ).toBe(true);
  }, 30000);

  it('乱序慢网竞态防护：旧对手（baobao）延迟返回的网络包绝不可覆盖新启动的大师杯机器 BOSS（bot_bobo）', async () => {
    const sampleGlb = createMinimalValidGlbBuffer();
    let resolveSlowBaobao!: () => void;
    const slowBaobaoGate = new Promise<void>((r) => {
      resolveSlowBaobao = r;
    });

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('baobao.glb')) {
        await slowBaobaoGate;
      }
      return new Response(sampleGlb.slice(0), {
        status: 200,
        headers: { 'Content-Type': 'model/gltf-binary' },
      });
    }) as typeof fetch;

    const scene = new THREE.Scene();
    const playerRenderer = new PlayerRenderer(scene, 'player');
    const aiRenderer = new PlayerRenderer(scene, 'ai');
    const courtRenderer = new CourtRenderer(scene);
    const ballRenderer = new BallRenderer(scene);
    const tournamentMgr = new TournamentManager();

    const engineCtx: Record<string, unknown> = {
      disposed: false,
      gameMode: 'world_tour',
      ruleVariant: 'classic',
      difficulty: 'normal',
      arenaTheme: 'sunshine_coast',
      dynamicCourtEnabled: false,
      showPodium: false,
      windSpeedX: 0,
      windPhase: 0,
      portalPhase: 0,
      playerCharId: 'momo',
      playerPaddleId: CHARACTER_ROSTER.momo.signaturePaddleId,
      aiCharId: 'baobao',
      aiPaddleId: CHARACTER_ROSTER.baobao.signaturePaddleId,
      player: createInitialPlayerState(),
      aiPlayer: createInitialAiState(),
      hazards: [],
      labOptions: {
        showTrajectories: false,
        showLandingGuide: true,
        showReachRing: false,
      },
      playerRenderer,
      aiRenderer,
      courtRenderer,
      ballRenderer,
      tournamentMgr,
      slotLoadGen: {},
      missingGlbCache: new Set<string>(),
      manualCharOverride: { player: false, ai: false },
      manualPaddleOverride: { player: false, ai: false },
      loadedRosterCharId: { player: null, ai: null },
      loadedRosterPaddleId: { player: null, ai: null },
      inflightRosterCharId: { player: null, ai: null },
      inflightRosterPaddleId: { player: null, ai: null },
      activeCharTasks: {
        player: Promise.resolve(),
        ai: Promise.resolve(),
      },
      activePaddleTasks: {
        player: Promise.resolve(),
        ai: Promise.resolve(),
      },
      manifestData: null,
      manifestConfigPromise: Promise.resolve(),
      loadedManifestSlots: new Set<string>(),
      inflightManifestSlots: new Map<string, Promise<void>>(),
      cameraController: {
        getShowcaseMode: () => 'off',
        setShowcaseMode: () => {},
      },
      resetFullMatchCounters: () => {},
      applyModeSetup: () => {},
      setCrowdMood: () => {},
      emitSnapshot: () => {},
    };
    Object.setPrototypeOf(engineCtx, GameEngine.prototype);
    const eng = engineCtx as unknown as GameEngine;

    // 1. 先发起默认对手 baobao 的异步加载（此时卡在网络途中）
    (
      eng as unknown as { syncRosterAndArenaVisuals: (p?: string) => void }
    ).syncRosterAndArenaVisuals('low');
    const danglingBaobaoTask = (
      engineCtx.activeCharTasks as { ai: Promise<void> }
    ).ai;

    // 2. 玩家立即启动破界大师杯切到机器 BOSS bot_bobo，且 bot_bobo 先一步加载完成
    eng.startTournament('keke');
    expect(await eng.waitForActiveActorsReady(3000)).toBe(true);
    expect(
      (engineCtx.loadedRosterCharId as { ai: string | null }).ai,
    ).toBe('bot_bobo');

    // 3. 此时早先挂起的慢网 baobao.glb 才迟迟返回：必须被世代令牌拦截丢弃，严禁篡改场上已就绪的 bot_bobo！
    resolveSlowBaobao();
    await danglingBaobaoTask;
    expect(
      (engineCtx.loadedRosterCharId as { ai: string | null }).ai,
    ).toBe('bot_bobo');
    expect(aiRenderer.hasCustomCharacter()).toBe(true);
    expect(aiRenderer.getActiveVisorStyle()).toBe(
      CHARACTER_ROSTER.bot_bobo.palette.visorStyle,
    );
  });

  it('首屏 HTML 与模式大厅高优图片预热链路完备，且球员通道进场演出在模型未就绪前显示装载提示', async () => {
    const { fs, path, rootDir } = await getFsAndRoot();
    const indexHtml = fs.readFileSync(path.resolve(rootDir, 'index.html'), 'utf-8');

    const criticalWave0Urls = [
      UI_TEXTURES.titleEmblem,
      UI_TEXTURES.modeMasters,
      UI_TEXTURES.modeWorldTour,
      UI_TEXTURES.modeOnlinePvp,
      UI_TEXTURES.modeTraining,
      UI_TEXTURES.modeCodex,
    ];
    for (const relUrl of criticalWave0Urls) {
      expect(
        indexHtml,
        `index.html 应在 <head> 预加载首屏/主大厅核心贴图 ${relUrl}`,
      ).toContain(`href="${relUrl}"`);
      const diskPath = path.resolve(rootDir, `public${relUrl}`);
      expect(fs.existsSync(diskPath), `${relUrl} 应存在于 public 目录`).toBe(
        true,
      );
    }

    await expect(preloadUiTextures()).resolves.toBeUndefined();

    const noop = () => {};
    const hubHtml = renderToStaticMarkup(
      React.createElement(MainHub, {
        muted: false,
        hasActiveMatch: false,
        onResumeActiveMatch: noop,
        onOpenMasters: noop,
        onOpenWorldTour: noop,
        onOpenOnlinePvp: noop,
        onOpenTrainingHub: noop,
        onOpenCodex: noop,
        onOpenSettings: noop,
        onToggleMute: noop,
      }),
    );
    expect(hubHtml.toLowerCase()).toContain('fetchpriority="high"');
    expect(hubHtml).toContain(UI_TEXTURES.modeOnlinePvp);

    const splashWaitingHtml = renderToStaticMarkup(
      React.createElement(VsLoadingSplash, {
        context: {
          stageHeading: '破界大师杯 · 八强赛 · 星际磁浮热身',
          playerCharId: 'keke',
          aiCharId: 'bot_bobo',
          arenaId: 'sunshine_coast',
          difficulty: 'easy',
          ruleVariant: 'surge',
          dynamicCourtEnabled: true,
        },
        assetsReady: false,
        onFinish: noop,
      }),
    );
    expect(splashWaitingHtml).toContain('可可猫');
    expect(splashWaitingHtml).toContain('零号·白星');

    // 验证预取辅助函数对重复路径去重且全部进入共享缓存
    const sampleGlb = createMinimalValidGlbBuffer();
    let fetchHits = 0;
    globalThis.fetch = (async () => {
      fetchHits += 1;
      return new Response(sampleGlb.slice(0), { status: 200 });
    }) as typeof fetch;

    await prefetchModelFiles(
      ['keke.glb', '/models/keke.glb', resolveModelUrl('keke.glb'), 'bot_bobo.glb'],
      'high',
    );
    expect(fetchHits).toBe(2);
    cancelShowcasePrewarm();
  });

  it('全量 39 枚 GLB 体积预算、manifest 未决防抢跑、同源贴图零 CORS 重复下载与大师杯跨站续赛状态机校验', async () => {
    const { fs, path, rootDir } = await getFsAndRoot();
    const indexHtml = fs.readFileSync(path.resolve(rootDir, 'index.html'), 'utf-8');
    expect(
      indexHtml,
      'index.html 不应在 <head> 预加载 866KB 未压缩 .woff 字体以免阻塞首屏图片与脚本',
    ).not.toContain('as="font"');

    // 1. 校验全部 39 枚真实 GLB 已完成内嵌纹理瘦身（单文件 <= 800KB，总计 <= 16MB），从根源杜绝弱网 6.5s 超时回退老原型建模
    const modelsDir = path.resolve(rootDir, 'public/models');
    const manifestJson = JSON.parse(
      fs.readFileSync(path.join(modelsDir, 'manifest.json'), 'utf-8'),
    ) as Record<string, string>;
    const allGlbFiles = new Set<string>();
    for (const ch of Object.values(CHARACTER_ROSTER)) {
      allGlbFiles.add(ch.glbFileName);
    }
    for (const pad of Object.values(CORE_PADDLES)) {
      allGlbFiles.add(pad.glbFileName);
    }
    for (const [k, v] of Object.entries(manifestJson)) {
      if (k !== 'comment' && typeof v === 'string' && v.trim().endsWith('.glb')) {
        allGlbFiles.add(v.trim());
      }
    }
    expect(allGlbFiles.size).toBe(39);
    let totalBytes = 0;
    for (const file of allGlbFiles) {
      const raw = fs.readFileSync(path.join(modelsDir, file));
      totalBytes += raw.byteLength;
      expect(
        raw.byteLength,
        `${file} 单文件体积应控制在 800KB 以内以保障冷启动秒级进场`,
      ).toBeLessThanOrEqual(800 * 1024);
    }
    expect(totalBytes).toBeLessThanOrEqual(16 * 1024 * 1024);

    // 2. manifest.json 尚在网络请求途中（manifestConfigPending=true）或 pickleball 未挂载前，areActiveActorsReady 严禁提前返回 true
    const scene = new THREE.Scene();
    const playerRenderer = new PlayerRenderer(scene, 'player');
    const aiRenderer = new PlayerRenderer(scene, 'ai');
    const sampleGlb = createMinimalValidGlbBuffer();
    globalThis.fetch = (async () =>
      new Response(sampleGlb.slice(0), { status: 200 })) as typeof fetch;
    const dummyGltf = await fetchAndParseGlbUrl('/models/keke.glb', 'high');
    expect(dummyGltf).toBeTruthy();

    const dummyGroup = new THREE.Group();
    dummyGroup.add(dummyGltf!.scene.clone());
    (playerRenderer as unknown as { customAsset: unknown }).customAsset = {
      wrapper: dummyGroup,
    };
    playerRenderer.setCustomPaddleGroup(dummyGroup.clone());

    const mockEngCtx: Record<string, unknown> = {
      gameMode: 'training',
      playerCharId: 'keke',
      playerPaddleId: CHARACTER_ROSTER.keke.signaturePaddleId,
      aiCharId: 'bot_bobo',
      aiPaddleId: CHARACTER_ROSTER.bot_bobo.signaturePaddleId,
      playerRenderer,
      aiRenderer,
      manualCharOverride: { player: false, ai: false },
      manualPaddleOverride: { player: false, ai: false },
      loadedRosterCharId: { player: 'keke', ai: null },
      loadedRosterPaddleId: {
        player: CHARACTER_ROSTER.keke.signaturePaddleId,
        ai: null,
      },
      manifestConfigPending: true,
      manifestData: null,
      loadedManifestSlots: new Set<string>(),
    };
    Object.setPrototypeOf(mockEngCtx, GameEngine.prototype);
    const mockEng = mockEngCtx as unknown as GameEngine;
    expect(
      mockEng.areActiveActorsReady(),
      'manifest.json 未返回前严禁提前放行进场以免漏载发球机/匹克球',
    ).toBe(false);

    mockEngCtx.manifestConfigPending = false;
    mockEngCtx.manifestData = {
      pickleball: 'scene_pickleball.glb',
      machine: 'scene_machine.glb',
    };
    expect(
      mockEng.areActiveActorsReady(),
      'pickleball 与 machine 未挂载前严禁提前放行进场',
    ).toBe(false);
    (mockEngCtx.loadedManifestSlots as Set<string>).add('pickleball');
    expect(mockEng.areActiveActorsReady()).toBe(false);
    (mockEngCtx.loadedManifestSlots as Set<string>).add('machine');
    expect(mockEng.areActiveActorsReady()).toBe(true);

    // 3. 大师杯第 1 站获胜后返回赛程大厅：焦点自动推进至第 2 站「翠影·疾风号」，严禁第 1 站同时显示「已通关」与「进行中」
    const tm = new TournamentManager();
    tm.startTournament('masters', 'keke');
    tm.onMatchFinished(true);
    const tourAfterR1Win = tm.getSnapshot();
    expect(tourAfterR1Win.currentRound).toBe(0);
    expect(tourAfterR1Win.rounds[0].completed).toBe(true);

    const noop = () => {};
    const hubAfterR1Html = renderToStaticMarkup(
      React.createElement(TournamentHub, {
        campaignKind: 'masters',
        snapshot: {
          gameMode: 'tournament',
          campaignKind: 'masters',
          ruleVariant: 'surge',
          difficulty: 'easy',
          arenaTheme: 'sunshine_coast',
          dynamicCourtEnabled: true,
          playerCharId: 'keke',
          playerPaddleId: CHARACTER_ROSTER.keke.signaturePaddleId,
          aiCharId: 'bot_bobo',
          aiPaddleId: CHARACTER_ROSTER.bot_bobo.signaturePaddleId,
          paused: true,
          pauseReason: 'manual',
          muted: false,
          feedMode: 'drive',
          cameraLabel: '竞技高位视角',
          phase: 'idle',
          chargeButton: null,
          chargeRatio: 0,
          footworkStability: 1,
          stamina: 100,
          isSprinting: false,
          smashReady: false,
          beaconActive: false,
          playerSurge: 0,
          playerFlowActive: false,
          playerOverdriveArmed: false,
          playerGuard: 3,
          aiSurge: 0,
          aiOverdriveArmed: false,
          aiGuard: 3,
          windSpeedX: 0,
          rallyCount: 0,
          bestRally: 0,
          shotsAttempted: 0,
          shotsInCourt: 0,
          ballSpeedMps: 0,
          ballHeightM: 0,
          ballSpinRad: 0,
          fps: 60,
          physicsStepMs: 0,
          lastFeedback: null,
          statusBanner: '',
          match: {
            scoringMode: 'rally',
            playerScore: 11,
            aiScore: 4,
            server: 'player',
            serviceSideLabel: '右侧偶数区',
            phase: 'match_over',
            twoBounceStage: 'await_serve_bounce',
            lastPointReason: null,
            lastPointWinner: 'player',
            matchWinner: 'player',
            ralliesPlayed: 15,
          },
          stats: {
            maxBallSpeedKmh: 72,
            winnersByShot: {
              drive: 5,
              dink: 1,
              lob: 0,
              smash: 2,
              serve: 1,
              curve: 1,
              overdrive: 1,
            },
            playerUnforcedErrors: 2,
            aiErrors: 0,
            currentStreak: 3,
            landingMarks: [],
          },
          tournament: tourAfterR1Win,
          trial: null,
        },
        career: createDefaultCareerProfile(),
        hasActiveMatch: false,
        onResumeActiveMatch: noop,
        onBack: noop,
        onProceedToCharSelect: noop,
        onContinueActiveCampaign: noop,
        onOpenSettings: noop,
        onToggleMute: noop,
      }),
    );
    expect(hubAfterR1Html).toContain('迎战第 2 站 · 翠影·疾风号');
    expect(hubAfterR1Html).toContain('下一战');
    expect(hubAfterR1Html).not.toContain('继续第 1 站赛程');
    expect(hubAfterR1Html).toContain('选择出战英雄');
    expect(await loadSharedImageElement('/textures/qstyle/title_emblem.png')).toBeNull();

    // 4. 全新皇冠破界一体式立体封面主标志与独立站点徽章图标尺寸与挂载完整性校验
    expect(indexHtml).toContain('href="/textures/qstyle/app_crest_icon.png"');
    const titleLogoBytes = fs.readFileSync(
      path.resolve(rootDir, 'public/textures/qstyle/title_emblem.png'),
    );
    const crestIconBytes = fs.readFileSync(
      path.resolve(rootDir, 'public/textures/qstyle/app_crest_icon.png'),
    );
    expect(titleLogoBytes.byteLength).toBeGreaterThan(50 * 1024);
    expect(titleLogoBytes.byteLength).toBeLessThanOrEqual(200 * 1024);
    expect(crestIconBytes.byteLength).toBeGreaterThan(5 * 1024);
    expect(crestIconBytes.byteLength).toBeLessThanOrEqual(60 * 1024);

    const coverHtml = renderToStaticMarkup(
      React.createElement(TitleScreen, {
        muted: false,
        onStartGame: noop,
        onOpenSettings: noop,
        onToggleMute: noop,
      }),
    );
    expect(coverHtml).toContain('is-master-logo-lockup');
    expect(coverHtml).toContain('title_emblem.png');
    expect(coverHtml.toLowerCase()).toContain('fetchpriority="high"');
  });
});
