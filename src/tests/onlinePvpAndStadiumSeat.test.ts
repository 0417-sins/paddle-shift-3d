import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CameraController } from '../render/cameraController';
import { CourtRenderer } from '../render/courtRenderer';
import {
  extractInstancedModelParts,
  extractSpectatorPoseParts,
  parseGlbBuffer,
} from '../render/gltfModelAdapter';
import { MatchRules } from '../rules/matchRules';
import { HudSnapshot } from '../types/gameTypes';
import { HudOverlay } from '../ui/HudOverlay';
import { MainHub } from '../ui/MainHub';
import { OnlineLobbyScreen } from '../ui/OnlineLobbyScreen';
import { PvpRoomState } from '../net/pvpTypes';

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

async function loadLocalGlb(fileName: string) {
  await MeshoptDecoder.ready;
  const fsMod = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as {
    existsSync(p: string): boolean;
    readFileSync(p: string): Uint8Array;
    readFileSync(p: string, enc: 'utf-8'): string;
  };
  const pathMod = (await import(/* @vite-ignore */ ['node', 'path'].join(':'))) as {
    resolve(...segs: string[]): string;
    join(...segs: string[]): string;
  };
  const cwd = (globalThis as unknown as { process: { cwd(): string } }).process.cwd();
  const fullPath = pathMod.join(pathMod.resolve(cwd, 'public/models'), fileName);
  expect(fsMod.existsSync(fullPath), `${fileName} 应存在于 public/models`).toBe(true);
  const bytes = fsMod.readFileSync(fullPath);
  const copied = new Uint8Array(bytes.byteLength);
  copied.set(bytes);
  return parseGlbBuffer(copied.buffer);
}

function makeOnlineSnapshot(overrides: Partial<HudSnapshot> = {}): HudSnapshot {
  return {
    gameMode: 'online_pvp',
    ruleVariant: 'surge',
    difficulty: 'normal',
    arenaTheme: 'sunshine_coast',
    dynamicCourtEnabled: true,
    playerCharId: 'momo',
    playerPaddleId: 'cream_bubble',
    aiCharId: 'baobao',
    aiPaddleId: 'shell_wave',
    paused: false,
    pauseReason: null,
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
    playerSurge: 60,
    playerFlowActive: false,
    playerOverdriveArmed: false,
    playerGuard: 3,
    aiSurge: 45,
    aiOverdriveArmed: false,
    aiGuard: 3,
    windSpeedX: 0,
    rallyCount: 3,
    bestRally: 5,
    shotsAttempted: 8,
    shotsInCourt: 7,
    ballSpeedMps: 14,
    ballHeightM: 1.1,
    ballSpinRad: 0,
    fps: 60,
    physicsStepMs: 0.4,
    lastFeedback: null,
    statusBanner: '双人实时联机对决',
    online: {
      roomCode: '688520',
      role: 'guest',
      localName: '北侧小王',
      opponentName: '南侧老李',
      pingMs: 12,
      connected: true,
      peerDisconnected: false,
      rematchLocalReady: false,
      rematchPeerReady: true,
    },
    match: {
      scoringMode: 'rally',
      playerScore: 8,
      aiScore: 6,
      server: 'player',
      serviceSideLabel: '右侧偶数区',
      phase: 'in_play',
      twoBounceStage: 'open_volley',
      lastPointReason: null,
      lastPointWinner: null,
      matchWinner: null,
      ralliesPlayed: 14,
    },
    stats: {
      maxBallSpeedKmh: 76,
      winnersByShot: {
        drive: 3,
        dink: 1,
        lob: 0,
        smash: 2,
        serve: 1,
        curve: 1,
        overdrive: 0,
      },
      playerUnforcedErrors: 1,
      aiErrors: 2,
      currentStreak: 2,
      landingMarks: [],
    },
    tournament: {
      active: false,
      campaignKind: 'masters',
      currentRound: 0,
      championWon: false,
      eliminated: false,
      rounds: [],
    },
    trial: null,
    ...overrides,
  };
}

describe('独立看台座椅 3D 模型与观众法线校准', () => {
  it('scene_stadium_seat.glb 已注册清单、脚底贴地且开口朝前无前挡板，可批量装载至 168 看台席位', async () => {
    const fsMod = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as {
      readFileSync(p: string, enc: 'utf-8'): string;
    };
    const pathMod = (await import(/* @vite-ignore */ ['node', 'path'].join(':'))) as {
      resolve(...segs: string[]): string;
    };
    const cwd = (globalThis as unknown as { process: { cwd(): string } }).process.cwd();
    const manifest = JSON.parse(
      fsMod.readFileSync(pathMod.resolve(cwd, 'public/models/manifest.json'), 'utf-8'),
    ) as Record<string, string>;
    expect(manifest.stadiumSeat).toBe('scene_stadium_seat.glb');

    const seatGltf = await loadLocalGlb('scene_stadium_seat.glb');
    const parts = extractInstancedModelParts(seatGltf, 0.78, -Math.PI / 2);
    expect(parts.length).toBeGreaterThan(0);

    const bounds = new THREE.Box3();
    let upperZSum = 0;
    let upperCount = 0;
    let seatZSum = 0;
    let seatCount = 0;
    for (const p of parts) {
      p.geometry.computeBoundingBox();
      if (p.geometry.boundingBox) bounds.union(p.geometry.boundingBox);
      const pos = p.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i += 1) {
        const y = pos.getY(i);
        const z = pos.getZ(i);
        if (y > 0.52) {
          upperZSum += z;
          upperCount += 1;
        } else if (y > 0.28 && y < 0.42) {
          seatZSum += z;
          seatCount += 1;
        }
      }
    }
    const size = new THREE.Vector3();
    bounds.getSize(size);
    expect(Math.abs(bounds.min.y)).toBeLessThan(0.02);
    expect(size.y).toBeGreaterThan(0.73);
    expect(size.y).toBeLessThan(0.83);
    expect(upperZSum / Math.max(1, upperCount)).toBeLessThan(-0.1);
    expect(seatZSum / Math.max(1, seatCount)).toBeGreaterThan(0);

    const scene = new THREE.Scene();
    const court = new CourtRenderer(scene);
    const totalSeats = court.getSpectatorCount();
    expect(totalSeats).toBeGreaterThanOrEqual(140);
    court.setCustomStadiumSeatModel(seatGltf);

    const seatInstancedMeshes: THREE.InstancedMesh[] = [];
    scene.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh && obj.visible && obj.count === totalSeats) {
        seatInstancedMeshes.push(obj);
      }
    });
    expect(seatInstancedMeshes.length).toBeGreaterThanOrEqual(1);
    court.setCustomStadiumSeatModel(null);
  });

  it('观众坐姿烘焙几何体保留 Float32 单位法线，且三款观众落座新看台椅严格零穿模零悬空', async () => {
    const seatGltf = await loadLocalGlb('scene_stadium_seat.glb');
    const chairParts = extractInstancedModelParts(seatGltf, 0.72, -Math.PI / 2);
    const chairMeshes: THREE.Mesh[] = [];
    const chairBox = new THREE.Box3();
    let flatSeatTopY = 0;
    for (const p of chairParts) {
      p.geometry.scale(1.06, 1.0, 0.68);
      p.geometry.computeBoundingBox();
      chairBox.union(p.geometry.boundingBox!);
      const pos = p.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i += 1) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        if (Math.abs(vx) < 0.16 && vz > 0 && vz < chairBox.max.z - 0.01 && vy > 0.2 && vy < 0.35) {
          if (vy > flatSeatTopY) flatSeatTopY = vy;
        }
      }
      const mesh = new THREE.Mesh(
        p.geometry,
        new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
      );
      mesh.updateMatrixWorld(true);
      chairMeshes.push(mesh);
    }

    const raycaster = new THREE.Raycaster();
    const rayDirs = [
      new THREE.Vector3(0.31, 0.77, 0.55).normalize(),
      new THREE.Vector3(-0.63, 0.29, 0.72).normalize(),
      new THREE.Vector3(0.42, -0.51, -0.75).normalize(),
    ];
    const isInsideChair = (pt: THREE.Vector3): boolean => {
      if (!chairBox.containsPoint(pt)) return false;
      let votes = 0;
      for (const dir of rayDirs) {
        raycaster.set(pt, dir);
        if (raycaster.intersectObjects(chairMeshes, false).length % 2 === 1) votes += 1;
      }
      return votes >= 2;
    };

    for (const fileName of ['spectator_a.glb', 'spectator_b.glb', 'spectator_c.glb']) {
      const specGltf = await loadLocalGlb(fileName);
      const poseParts = extractSpectatorPoseParts(specGltf, 1.16, 0.319, 0.186);
      expect(poseParts.seated.length).toBeGreaterThan(0);

      let insideVerts = 0;
      let buttMinY = Infinity;
      let footMinY = Infinity;
      const pt = new THREE.Vector3();
      for (const part of poseParts.seated) {
        const norm = part.geometry.getAttribute('normal');
        expect(norm).toBeTruthy();
        expect(norm.array instanceof Float32Array).toBe(true);
        let nonZero = 0;
        const sampleCount = Math.min(norm.count, 120);
        for (let i = 0; i < sampleCount; i += 1) {
          const len = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
          if (len > 0.85) nonZero += 1;
        }
        expect(nonZero / sampleCount).toBeGreaterThan(0.95);

        const pos = part.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i += 1) {
          pt.set(pos.getX(i), pos.getY(i), pos.getZ(i));
          if (pt.y < footMinY) footMinY = pt.y;
          if (Math.abs(pt.x) < 0.18 && pt.z > -0.05 && pt.z < chairBox.max.z - 0.01 && pt.y < buttMinY) {
            buttMinY = pt.y;
          }
          if (i % 2 === 0 && isInsideChair(pt)) {
            insideVerts += 1;
          }
        }
      }

      expect(insideVerts, `${fileName} 不得穿入实心看台座椅`).toBe(0);
      expect(buttMinY - flatSeatTopY, `${fileName} 臀部需紧贴蓝坐垫不可悬空`).toBeLessThan(0.02);
      expect(buttMinY, `${fileName} 臀部不得沉入坐垫`).toBeGreaterThanOrEqual(flatSeatTopY - 0.008);
      expect(footMinY, `${fileName} 双脚应自然垂落椅面前缘下方`).toBeLessThan(flatSeatTopY - 0.025);
    }
  }, 30000);
});

describe('双人实时联机引擎、镜像视角与大厅组件', () => {
  it('客队北侧镜像机位与南侧房主机位水平方向严格互为镜像', () => {
    const cam = new CameraController(16 / 9);
    cam.setViewSide('south');
    cam.update(0.5);
    const southBasis = cam.getBasisXZ();
    expect(southBasis.forwardXZ.z).toBeLessThan(-0.8);
    expect(southBasis.rightXZ.x).toBeGreaterThan(0.8);

    cam.setViewSide('north');
    cam.update(0.5);
    const northBasis = cam.getBasisXZ();
    expect(northBasis.forwardXZ.z).toBeGreaterThan(0.8);
    expect(northBasis.rightXZ.x).toBeLessThan(-0.8);

    cam.setViewSide('south');
    expect(cam.getViewSide()).toBe('south');
  });

  it('MatchRules.applySyncedSnapshot 可精准同步房主比分与发球状态', () => {
    const rules = new MatchRules();
    rules.applySyncedSnapshot({
      scoringMode: 'sideout',
      playerScore: 9,
      aiScore: 7,
      server: 'ai',
      serviceSideLabel: '左侧奇数区',
      phase: 'in_play',
      twoBounceStage: 'open_volley',
      lastPointReason: '房主制胜分',
      lastPointWinner: 'player',
      matchWinner: null,
      ralliesPlayed: 16,
    });
    const snap = rules.getSnapshot();
    expect(snap.scoringMode).toBe('sideout');
    expect(snap.playerScore).toBe(9);
    expect(snap.aiScore).toBe(7);
    expect(snap.server).toBe('ai');
    expect(snap.twoBounceStage).toBe('open_volley');
  });

  it('MainHub 五入口与 OnlineLobbyScreen / HudOverlay 联机界面完整渲染且屏蔽机器 BOSS', () => {
    const hubHtml = renderToStaticMarkup(
      React.createElement(MainHub, {
        muted: false,
        hasActiveMatch: false,
        onResumeActiveMatch: () => {},
        onOpenMasters: () => {},
        onOpenWorldTour: () => {},
        onOpenOnlinePvp: () => {},
        onOpenTrainingHub: () => {},
        onOpenCodex: () => {},
        onOpenSettings: () => {},
        onToggleMute: () => {},
      }),
    );
    expect(hubHtml).toContain('has-five-portals');
    expect(hubHtml).toContain('联机对战');

    const mockRoom: PvpRoomState = {
      roomCode: '688520',
      inMatch: false,
      isPublic: true,
      arenaTheme: 'cyber_rooftop',
      ruleVariant: 'surge',
      scoringMode: 'rally',
      dynamicCourtEnabled: true,
      host: { name: '南侧老李', charId: 'momo', ready: true },
      guest: { name: '北侧小王', charId: 'baobao', ready: true },
      rematchHost: false,
      rematchGuest: false,
    };

    const lobbyHtml = renderToStaticMarkup(
      React.createElement(OnlineLobbyScreen, {
        muted: false,
        hasActiveMatch: false,
        onResumeActiveMatch: () => {},
        onBack: () => {},
        onOpenSettings: () => {},
        onToggleMute: () => {},
        connectionStatus: 'connected',
        connectionMode: 'ws',
        connectionDetail: '已连接',
        pingMs: 12,
        wsUrl: 'ws://127.0.0.1:5173/ws-pvp',
        onReconnectServer: () => {},
        playerName: '南侧老李',
        onChangePlayerName: () => {},
        selectedCharId: 'momo',
        onSelectChar: () => {},
        room: mockRoom,
        role: 'host',
        publicRooms: [],
        chatMessages: [{ from: 'guest', senderName: '北侧小王', text: '来一场！', ts: 1 }],
        errorMessage: null,
        onRefreshRooms: () => {},
        onCreateRoom: () => {},
        onJoinRoom: () => {},
        onLeaveRoom: () => {},
        onUpdateRoomConfig: () => {},
        onStartMatch: () => {},
        onSendChat: () => {},
        onCreateP2pOffer: async () => '',
        onAcceptP2pOffer: async () => '',
        onCompleteP2pAnswer: async () => {},
      }),
    );
    expect(lobbyHtml).toContain('688520');
    expect(lobbyHtml).toContain('开始双人联机对决');
    expect(lobbyHtml).toContain('北侧小王');
    expect(lobbyHtml).not.toContain('零号·白星');
    expect(lobbyHtml).not.toContain('极光·哨兵');

    const hudHtml = renderToStaticMarkup(
      React.createElement(HudOverlay, {
        visible: true,
        snapshot: makeOnlineSnapshot({
          match: {
            ...makeOnlineSnapshot().match,
            playerScore: 11,
            aiScore: 8,
            phase: 'match_over',
            matchWinner: 'player',
          },
        }),
        settlementOutcome: null,
        toastAchievements: [],
        showAnnouncementCallouts: true,
        labOpen: false,
        statsOpen: false,
        onReturnToMainHub: () => {},
        onReturnToCampaignOrHub: () => {},
        onOpenSettings: () => {},
        onToggleStats: () => {},
        onCycleArena: () => {},
        onSelectDifficulty: () => {},
        onSelectFeedMode: () => {},
        onManualFeed: () => {},
        onServeReady: () => {},
        onRestartMatch: () => {},
        onAdvanceTournament: () => {},
        onStartTrialMission: () => {},
        onCycleCamera: () => {},
        onToggleLab: () => {},
        onToggleMute: () => {},
        onResume: () => {},
        onTogglePause: () => {},
        onOnlineRematch: () => {},
        onReturnToOnlineLobby: () => {},
      }),
    );
    expect(hudHtml).toContain('联机房间 688520');
    expect(hudHtml).toContain('对手邀请再来一局');
    expect(hudHtml).toContain('返回联机房间');
  });

  it('零依赖 WebSocket 房间中继服务器支持建房、公开列表、入房、同步、聊天与双人重赛投票', async () => {
    interface NodeHttpServerLike {
      listen(port: number, host: string, cb: () => void): void;
      address(): { port: number } | string | null;
      close(cb: () => void): void;
    }
    interface NodeHttpModLike {
      createServer(
        handler: (req: unknown, res: { writeHead(code: number): void; end(body: string): void }) => void,
      ): NodeHttpServerLike;
    }
    const httpMod = (await import(/* @vite-ignore */ ['node', 'http'].join(':'))) as unknown as NodeHttpModLike;
    const relaySpec = ['..', '..', 'server', 'multiplayerRelay.mjs'].join('/');
    const relayMod = (await import(/* @vite-ignore */ relaySpec)) as unknown as {
      attachPvpRelayServer: (server: NodeHttpServerLike, pathPrefix?: string) => {
        close: () => void;
      };
    };

    const server = httpMod.createServer((_req, res) => {
      res.writeHead(200);
      res.end('ok');
    });
    const relay = relayMod.attachPvpRelayServer(server, '/ws-pvp');

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    expect(port).toBeGreaterThan(0);

    const openClient = async () => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws-pvp`);
      const queue: Array<Record<string, unknown>> = [];
      const waiters: Array<(msg: Record<string, unknown>) => void> = [];
      ws.addEventListener('message', (ev) => {
        const parsed = JSON.parse(String(ev.data)) as Record<string, unknown>;
        const nextWaiter = waiters.shift();
        if (nextWaiter) nextWaiter(parsed);
        else queue.push(parsed);
      });
      await new Promise<void>((resolve, reject) => {
        ws.addEventListener('open', () => resolve());
        ws.addEventListener('error', (e) => reject(e));
      });
      const nextMsg = async (typeFilter?: string): Promise<Record<string, unknown>> => {
        const deadline = Date.now() + 3000;
        while (Date.now() < deadline) {
          if (queue.length > 0) {
            const m = queue.shift()!;
            if (!typeFilter || m.type === typeFilter) return m;
            continue;
          }
          const m = await new Promise<Record<string, unknown>>((resolve, reject) => {
            const t = setTimeout(() => reject(new Error(`等待消息超时: ${typeFilter ?? 'any'}`)), 2500);
            waiters.push((msg) => {
              clearTimeout(t);
              resolve(msg);
            });
          });
          if (!typeFilter || m.type === typeFilter) return m;
        }
        throw new Error(`未收到预期消息: ${typeFilter}`);
      };
      return { ws, nextMsg };
    };

    const host = await openClient();
    const guest = await openClient();

    try {
      const w1 = await host.nextMsg('welcome');
      expect(Array.isArray(w1.rooms)).toBe(true);
      await guest.nextMsg('welcome');

      // 1. 房主建房（测试非法机器人角色会被自动兜底为合规角色）
      host.ws.send(
        JSON.stringify({
          type: 'create_room',
          name: '房主测试',
          charId: 'bot_bobo',
          arenaTheme: 'bamboo_zen',
          ruleVariant: 'surge',
          scoringMode: 'rally',
          dynamicCourtEnabled: true,
          isPublic: true,
        }),
      );
      const joined = await host.nextMsg('room_joined');
      const room = joined.room as PvpRoomState;
      expect(room.roomCode).toMatch(/^\d{6}$/);
      expect(room.host?.charId).not.toBe('bot_bobo');

      // 2. 客队查询公开房间列表并加入
      guest.ws.send(JSON.stringify({ type: 'list_rooms' }));
      const listMsg = await guest.nextMsg('room_list');
      const rooms = listMsg.rooms as Array<{ roomCode: string }>;
      expect(rooms.some((r) => r.roomCode === room.roomCode)).toBe(true);

      guest.ws.send(
        JSON.stringify({
          type: 'join_room',
          roomCode: room.roomCode,
          name: '客队测试',
          charId: 'tangyuan',
        }),
      );
      const guestJoined = await guest.nextMsg('room_joined');
      expect(guestJoined.role).toBe('guest');
      const hostUpdated = await host.nextMsg('room_state');
      expect((hostUpdated.room as PvpRoomState).guest?.name).toBe('客队测试');

      // 3. 聊天广播
      guest.ws.send(JSON.stringify({ type: 'pvp_chat', text: '准备开球！' }));
      const chatHost = await host.nextMsg('pvp_chat');
      expect(chatHost.text).toBe('准备开球！');

      // 4. 房主开赛 + 双向帧同步中继
      host.ws.send(JSON.stringify({ type: 'start_match' }));
      const msHost = await host.nextMsg('match_start');
      const msGuest = await guest.nextMsg('match_start');
      expect((msHost.room as PvpRoomState).inMatch).toBe(true);
      expect((msGuest.room as PvpRoomState).inMatch).toBe(true);

      guest.ws.send(
        JSON.stringify({
          type: 'pvp_input',
          input: { seq: 42, worldMoveX: 1, worldMoveZ: 0 },
        }),
      );
      const gotInput = await host.nextMsg('pvp_input');
      expect((gotInput.input as { seq: number }).seq).toBe(42);

      host.ws.send(
        JSON.stringify({
          type: 'pvp_state',
          state: { seq: 99, rallyCount: 5 },
        }),
      );
      const gotState = await guest.nextMsg('pvp_state');
      expect((gotState.state as { seq: number }).seq).toBe(99);

      // 5. 双方重赛投票自动重新开局
      host.ws.send(JSON.stringify({ type: 'rematch_vote' }));
      guest.ws.send(JSON.stringify({ type: 'rematch_vote' }));
      const rematchHost = await host.nextMsg('match_start');
      const rematchGuest = await guest.nextMsg('match_start');
      expect((rematchHost.room as PvpRoomState).inMatch).toBe(true);
      expect((rematchGuest.room as PvpRoomState).inMatch).toBe(true);
    } finally {
      host.ws.close();
      guest.ws.close();
      relay.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
