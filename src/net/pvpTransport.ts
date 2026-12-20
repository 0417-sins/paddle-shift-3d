import {
  ArenaThemeId,
  CharacterId,
  RuleVariant,
  ScoringMode,
} from '../types/gameTypes';
import {
  PvpChatMessage,
  PvpConnectionStatus,
  PvpInputPacket,
  PvpPublicRoomItem,
  PvpRole,
  PvpRoomState,
  PvpStatePacket,
  PvpTransportMode,
  PvpVfxEvent,
} from './pvpTypes';

export interface PvpTransportCallbacks {
  onStatusChange?: (
    status: PvpConnectionStatus,
    mode: PvpTransportMode,
    detail?: string,
  ) => void;
  onPing?: (pingMs: number) => void;
  onRoomList?: (rooms: PvpPublicRoomItem[]) => void;
  onRoomState?: (room: PvpRoomState | null, role: PvpRole | null) => void;
  onMatchStart?: (room: PvpRoomState, role: PvpRole) => void;
  onReturnedToLobby?: (room: PvpRoomState, role: PvpRole) => void;
  onPeerLeft?: (reason: string) => void;
  onError?: (message: string) => void;
  onChat?: (msg: PvpChatMessage) => void;
  onGuestInput?: (input: PvpInputPacket) => void;
  onHostState?: (state: PvpStatePacket) => void;
  onHostEvent?: (event: PvpVfxEvent) => void;
}

const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.miwifi.com:3478' },
  { urls: 'stun:stun.qq.com:3478' },
];

export function resolveDefaultWsUrl(): string {
  if (typeof window === 'undefined') return 'ws://127.0.0.1:5173/ws-pvp';
  const saved = window.localStorage.getItem('paddle_shift_pvp_ws_url');
  if (saved && /^wss?:\/\//i.test(saved.trim())) {
    return saved.trim();
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws-pvp`;
}

export function saveCustomWsUrl(url: string): void {
  if (typeof window === 'undefined') return;
  const clean = url.trim();
  if (!clean) {
    window.localStorage.removeItem('paddle_shift_pvp_ws_url');
  } else {
    window.localStorage.setItem('paddle_shift_pvp_ws_url', clean);
  }
}

function encodeSignalToken(payload: object): string {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function decodeSignalToken<T>(token: string): T {
  const clean = token.trim().replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

async function waitIceGatheringComplete(
  pc: RTCPeerConnection,
  timeoutMs = 2600,
): Promise<void> {
  if (pc.iceGatheringState === 'complete') return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      pc.removeEventListener('icegatheringstatechange', onState);
      window.clearTimeout(timer);
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onState);
  });
}

/**
 * 三通道统一联机客户端：
 * 1. ws（首选）：连接同域或自定义联机房间服务器 `/ws-pvp`，支持 6 位房间号、公开大厅列表、局域网/公网实时双人对战；
 * 2. local（自动兜底）：纯静态部署且无房间服时通过浏览器 BroadcastChannel 支持同机双窗口零配置即刻联机；
 * 3. webrtc（跨网免服直连）：通过房主邀请码/客队应答码直接建立浏览器点对点低延迟数据通道，零服务器也能跨网约战。
 */
export class PvpClient {
  private callbacks: PvpTransportCallbacks = {};
  private mode: PvpTransportMode = 'ws';
  private status: PvpConnectionStatus = 'disconnected';
  private ws: WebSocket | null = null;
  private wsUrl = resolveDefaultWsUrl();
  private pingTimer: number | null = null;
  private pingMs = 0;

  private role: PvpRole | null = null;
  private room: PvpRoomState | null = null;

  // 同机双窗口 BroadcastChannel 兜底通道
  private bc: BroadcastChannel | null = null;
  private localClientId = `p_${Math.random().toString(36).slice(2, 10)}`;
  private localPublicRooms = new Map<string, PvpPublicRoomItem>();

  // 跨网免服务器 WebRTC 点对点直连通道
  private rtcPc: RTCPeerConnection | null = null;
  private rtcDc: RTCDataChannel | null = null;

  public setCallbacks(cbs: PvpTransportCallbacks): void {
    this.callbacks = cbs;
  }

  public getMode(): PvpTransportMode {
    return this.mode;
  }

  public getStatus(): PvpConnectionStatus {
    return this.status;
  }

  public getRole(): PvpRole | null {
    return this.role;
  }

  public getRoom(): PvpRoomState | null {
    return this.room;
  }

  public getPingMs(): number {
    return this.pingMs;
  }

  public getWsUrl(): string {
    return this.wsUrl;
  }

  private setStatus(
    status: PvpConnectionStatus,
    mode: PvpTransportMode,
    detail?: string,
  ): void {
    this.status = status;
    this.mode = mode;
    this.callbacks.onStatusChange?.(status, mode, detail);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      const now = performance.now();
      if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ping', ts: now }));
      } else if (this.mode === 'webrtc' && this.rtcDc?.readyState === 'open') {
        this.rtcDc.send(JSON.stringify({ type: 'p2p_ping', ts: now }));
      } else if (this.mode === 'local') {
        this.pingMs = 1;
        this.callbacks.onPing?.(1);
      }
    }, 2200);
  }

  /** 连接实时房间服务器；若当前为纯静态页面无房间服，则自动无缝回退至同机双窗口极速通道 */
  public connectRoomServer(customUrl?: string): void {
    this.closeWebRtc();
    this.closeBroadcast();
    this.closeWebSocket();
    if (customUrl !== undefined) {
      this.wsUrl = customUrl.trim() || resolveDefaultWsUrl();
    } else {
      this.wsUrl = resolveDefaultWsUrl();
    }

    if (typeof WebSocket === 'undefined') {
      this.enableLocalFallback('当前环境无网络套接字，已切至同机双窗口直连模式');
      return;
    }

    this.setStatus('connecting', 'ws', '正在连接实时联机房间服...');
    let opened = false;
    let settled = false;

    const connectTimeout = window.setTimeout(() => {
      if (!opened && !settled) {
        settled = true;
        this.closeWebSocket();
        this.enableLocalFallback('未检测到房间服，已自动开启同机双窗口直连（跨网可使用免服直连）');
      }
    }, 2600);

    try {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        opened = true;
        settled = true;
        window.clearTimeout(connectTimeout);
        this.setStatus('connected', 'ws', '已连接实时联机大厅');
        this.startPing();
        ws.send(JSON.stringify({ type: 'ping', ts: performance.now() }));
      };

      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return;
        this.handleServerMessage(ev.data);
      };

      ws.onerror = () => {
        if (!opened && !settled) {
          settled = true;
          window.clearTimeout(connectTimeout);
          this.closeWebSocket();
          this.enableLocalFallback('未检测到房间服，已自动开启同机双窗口直连（跨网可使用免服直连）');
        }
      };

      ws.onclose = () => {
        window.clearTimeout(connectTimeout);
        this.stopPing();
        if (opened && this.mode === 'ws') {
          this.setStatus('disconnected', 'ws', '联机连接已断开');
          if (this.room?.inMatch) {
            this.callbacks.onPeerLeft?.('与联机服务器断开连接');
          }
        }
      };
    } catch {
      window.clearTimeout(connectTimeout);
      this.enableLocalFallback('已自动开启同机双窗口直连（跨网可使用免服直连）');
    }
  }

  private enableLocalFallback(detail: string): void {
    this.closeBroadcast();
    if (typeof BroadcastChannel === 'undefined') {
      this.setStatus('error', 'ws', '当前浏览器不支持联机通道');
      return;
    }
    const bc = new BroadcastChannel('paddle-shift-pvp-v1');
    this.bc = bc;
    bc.onmessage = (ev) => {
      this.handleLocalBroadcast(ev.data);
    };
    this.setStatus('connected', 'local', detail);
    this.pingMs = 1;
    this.callbacks.onPing?.(1);
    this.startPing();
    bc.postMessage({ sender: this.localClientId, type: 'bc_discover' });
  }

  private closeWebSocket(): void {
    this.stopPing();
    if (this.ws) {
      const target = this.ws;
      this.ws = null;
      target.onopen = null;
      target.onmessage = null;
      target.onerror = null;
      target.onclose = null;
      try {
        target.close();
      } catch {
        // 忽略关闭异常
      }
    }
  }

  private closeBroadcast(): void {
    if (this.bc) {
      try {
        if (this.room && this.role) {
          this.bc.postMessage({
            sender: this.localClientId,
            roomCode: this.room.roomCode,
            type: 'bc_leave',
            role: this.role,
          });
        }
        this.bc.close();
      } catch {
        // 忽略关闭异常
      }
      this.bc = null;
    }
  }

  private closeWebRtc(): void {
    this.stopPing();
    if (this.rtcDc) {
      this.rtcDc.onopen = null;
      this.rtcDc.onmessage = null;
      this.rtcDc.onclose = null;
      try {
        this.rtcDc.close();
      } catch {
        // 忽略关闭异常
      }
      this.rtcDc = null;
    }
    if (this.rtcPc) {
      this.rtcPc.onconnectionstatechange = null;
      try {
        this.rtcPc.close();
      } catch {
        // 忽略关闭异常
      }
      this.rtcPc = null;
    }
  }

  public dispose(): void {
    this.leaveRoom();
    this.closeWebSocket();
    this.closeBroadcast();
    this.closeWebRtc();
  }

  // ==================== 房间操作 ====================

  public requestRoomList(): void {
    if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'list_rooms' }));
    } else if (this.mode === 'local' && this.bc) {
      this.localPublicRooms.clear();
      this.bc.postMessage({ sender: this.localClientId, type: 'bc_discover' });
      this.callbacks.onRoomList?.(Array.from(this.localPublicRooms.values()));
    }
  }

  public createRoom(opts: {
    name: string;
    charId: CharacterId;
    arenaTheme: ArenaThemeId;
    ruleVariant: RuleVariant;
    scoringMode: ScoringMode;
    dynamicCourtEnabled: boolean;
    isPublic?: boolean;
  }): void {
    if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'create_room', ...opts }));
      return;
    }
    if (this.mode === 'local' && this.bc) {
      const code = String(100000 + Math.floor(Math.random() * 900000));
      this.role = 'host';
      this.room = {
        roomCode: code,
        inMatch: false,
        isPublic: opts.isPublic !== false,
        arenaTheme: opts.arenaTheme,
        ruleVariant: opts.ruleVariant,
        scoringMode: opts.scoringMode,
        dynamicCourtEnabled: opts.dynamicCourtEnabled,
        host: { name: opts.name || '房主球手', charId: opts.charId, ready: true },
        guest: null,
        rematchHost: false,
        rematchGuest: false,
      };
      this.callbacks.onRoomState?.(this.room, 'host');
      this.bc.postMessage({
        sender: this.localClientId,
        type: 'bc_announce_room',
        room: this.room,
      });
    }
  }

  public joinRoom(roomCode: string, name: string, charId: CharacterId): void {
    const cleanCode = roomCode.trim();
    if (!cleanCode) {
      this.callbacks.onError?.('请输入 6 位房间号');
      return;
    }
    if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({ type: 'join_room', roomCode: cleanCode, name, charId }),
      );
      return;
    }
    if (this.mode === 'local' && this.bc) {
      this.bc.postMessage({
        sender: this.localClientId,
        type: 'bc_join_req',
        roomCode: cleanCode,
        name: name || '客队球手',
        charId,
      });
    }
  }

  public leaveRoom(): void {
    if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'leave_room' }));
    } else if (this.mode === 'local' && this.bc && this.room) {
      this.bc.postMessage({
        sender: this.localClientId,
        roomCode: this.room.roomCode,
        type: 'bc_leave',
        role: this.role,
      });
    } else if (this.mode === 'webrtc') {
      if (this.rtcDc?.readyState === 'open') {
        this.rtcDc.send(
          JSON.stringify({ type: 'peer_left', reason: '对手主动退出了房间' }),
        );
      }
      this.closeWebRtc();
    }
    this.role = null;
    this.room = null;
    this.callbacks.onRoomState?.(null, null);
  }

  public updateLobby(patch: {
    name?: string;
    charId?: CharacterId;
    ready?: boolean;
    arenaTheme?: ArenaThemeId;
    ruleVariant?: RuleVariant;
    scoringMode?: ScoringMode;
    dynamicCourtEnabled?: boolean;
    isPublic?: boolean;
  }): void {
    if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'update_lobby', ...patch }));
      return;
    }
    if (!this.room || !this.role) return;

    if (this.role === 'host') {
      const nextHost = this.room.host
        ? {
            ...this.room.host,
            name: patch.name !== undefined ? patch.name : this.room.host.name,
            charId: patch.charId !== undefined ? patch.charId : this.room.host.charId,
          }
        : null;
      this.room = {
        ...this.room,
        host: nextHost,
        arenaTheme: patch.arenaTheme ?? this.room.arenaTheme,
        ruleVariant: patch.ruleVariant ?? this.room.ruleVariant,
        scoringMode: patch.scoringMode ?? this.room.scoringMode,
        dynamicCourtEnabled:
          patch.dynamicCourtEnabled ?? this.room.dynamicCourtEnabled,
        isPublic: patch.isPublic ?? this.room.isPublic,
      };
      this.callbacks.onRoomState?.(this.room, 'host');
      this.sendPeerMessage({ type: 'room_state', room: this.room });
    } else {
      this.sendPeerMessage({ type: 'guest_update', ...patch });
    }
  }

  public startMatch(): void {
    if (this.role !== 'host' || !this.room?.guest) return;
    if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'start_match' }));
      return;
    }
    this.room = {
      ...this.room,
      inMatch: true,
      rematchHost: false,
      rematchGuest: false,
    };
    this.sendPeerMessage({ type: 'match_start', room: this.room });
    this.callbacks.onMatchStart?.(this.room, 'host');
  }

  public returnToLobby(): void {
    if (!this.room || !this.role) return;
    if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'return_to_lobby' }));
      return;
    }
    this.room = {
      ...this.room,
      inMatch: false,
      rematchHost: false,
      rematchGuest: false,
    };
    this.sendPeerMessage({ type: 'returned_to_lobby', room: this.room });
    this.callbacks.onReturnedToLobby?.(this.room, this.role);
  }

  public voteRematch(): void {
    if (!this.room || !this.role) return;
    if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'rematch_vote' }));
      return;
    }
    if (this.role === 'host') {
      this.room = { ...this.room, rematchHost: true };
      this.callbacks.onRoomState?.(this.room, 'host');
      this.sendPeerMessage({ type: 'room_state', room: this.room });
      if (this.room.rematchHost && this.room.rematchGuest) {
        this.startMatch();
      }
    } else {
      this.sendPeerMessage({ type: 'rematch_vote_guest' });
    }
  }

  public sendChat(text: string): void {
    const clean = text.trim().slice(0, 40);
    if (!clean || !this.room || !this.role) return;
    if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'pvp_chat', text: clean }));
      return;
    }
    const senderName =
      this.role === 'host'
        ? this.room.host?.name ?? '房主'
        : this.room.guest?.name ?? '客队';
    const msg: PvpChatMessage = {
      from: this.role,
      senderName,
      text: clean,
      ts: Date.now(),
    };
    this.callbacks.onChat?.(msg);
    this.sendPeerMessage({ type: 'pvp_chat', ...msg });
  }

  public sendGuestInput(input: PvpInputPacket): void {
    if (this.role !== 'guest') return;
    const payload = { type: 'pvp_input', input };
    if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    } else {
      this.sendPeerMessage(payload);
    }
  }

  public sendHostState(state: PvpStatePacket): void {
    if (this.role !== 'host') return;
    const payload = { type: 'pvp_state', state };
    if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    } else {
      this.sendPeerMessage(payload);
    }
  }

  public sendHostEvent(event: PvpVfxEvent): void {
    if (this.role !== 'host') return;
    const payload = { type: 'pvp_event', event };
    if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    } else {
      this.sendPeerMessage(payload);
    }
  }

  // ==================== 跨网免服务器 WebRTC 点对点口令直连 ====================

  public async createWebRtcHostOffer(opts: {
    name: string;
    charId: CharacterId;
    arenaTheme: ArenaThemeId;
    ruleVariant: RuleVariant;
    scoringMode: ScoringMode;
    dynamicCourtEnabled: boolean;
  }): Promise<string> {
    this.closeWebSocket();
    this.closeBroadcast();
    this.closeWebRtc();

    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('当前浏览器不支持免服务器点对点直连');
    }

    const code = `P2P-${String(1000 + Math.floor(Math.random() * 9000))}`;
    this.role = 'host';
    this.room = {
      roomCode: code,
      inMatch: false,
      isPublic: false,
      arenaTheme: opts.arenaTheme,
      ruleVariant: opts.ruleVariant,
      scoringMode: opts.scoringMode,
      dynamicCourtEnabled: opts.dynamicCourtEnabled,
      host: { name: opts.name || '房主球手', charId: opts.charId, ready: true },
      guest: null,
      rematchHost: false,
      rematchGuest: false,
    };

    const pc = new RTCPeerConnection({ iceServers: DEFAULT_STUN_SERVERS });
    this.rtcPc = pc;
    const dc = pc.createDataChannel('paddle-pvp', { ordered: true });
    this.bindRtcChannel(dc, 'host');

    this.setStatus('connecting', 'webrtc', '正在生成跨网点对点邀请口令...');
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitIceGatheringComplete(pc, 2600);
    if (!pc.localDescription) {
      throw new Error('生成直连邀请口令失败');
    }

    this.callbacks.onRoomState?.(this.room, 'host');
    this.setStatus('connecting', 'webrtc', '邀请口令已生成，请发给好友并填入对方应答口令');
    return encodeSignalToken({
      v: 1,
      roomCode: code,
      sdp: pc.localDescription,
      host: this.room.host,
    });
  }

  public async acceptWebRtcHostOffer(
    offerToken: string,
    guestName: string,
    guestCharId: CharacterId,
  ): Promise<string> {
    this.closeWebSocket();
    this.closeBroadcast();
    this.closeWebRtc();

    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('当前浏览器不支持免服务器点对点直连');
    }

    const decoded = decodeSignalToken<{
      v: number;
      roomCode: string;
      sdp: RTCSessionDescriptionInit;
    }>(offerToken);
    if (!decoded?.sdp?.sdp) {
      throw new Error('邀请口令格式无效，请完整复制房主发来的口令');
    }

    const pc = new RTCPeerConnection({ iceServers: DEFAULT_STUN_SERVERS });
    this.rtcPc = pc;
    this.role = 'guest';

    pc.ondatachannel = (ev) => {
      this.bindRtcChannel(ev.channel, 'guest', {
        guestName: guestName || '客队球手',
        guestCharId,
      });
    };

    this.setStatus('connecting', 'webrtc', '正在生成客队应答口令...');
    await pc.setRemoteDescription(new RTCSessionDescription(decoded.sdp));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitIceGatheringComplete(pc, 2600);
    if (!pc.localDescription) {
      throw new Error('生成应答口令失败');
    }

    this.setStatus('connecting', 'webrtc', '应答口令已生成，请回传给房主完成握手');
    return encodeSignalToken({
      v: 1,
      roomCode: decoded.roomCode,
      sdp: pc.localDescription,
      guest: { name: guestName || '客队球手', charId: guestCharId },
    });
  }

  public async completeWebRtcHostAnswer(answerToken: string): Promise<void> {
    if (!this.rtcPc || this.role !== 'host') {
      throw new Error('请先生成房主邀请口令');
    }
    const decoded = decodeSignalToken<{
      v: number;
      sdp: RTCSessionDescriptionInit;
      guest?: { name: string; charId: CharacterId };
    }>(answerToken);
    if (!decoded?.sdp?.sdp) {
      throw new Error('应答口令格式无效，请完整复制好友发回的口令');
    }
    if (this.room && decoded.guest) {
      this.room = {
        ...this.room,
        guest: {
          name: decoded.guest.name || '客队球手',
          charId: decoded.guest.charId || 'baobao',
          ready: true,
        },
      };
    }
    await this.rtcPc.setRemoteDescription(new RTCSessionDescription(decoded.sdp));
  }

  private bindRtcChannel(
    dc: RTCDataChannel,
    boundRole: PvpRole,
    guestInit?: { guestName: string; guestCharId: CharacterId },
  ): void {
    this.rtcDc = dc;
    dc.onopen = () => {
      this.setStatus('connected', 'webrtc', '跨网点对点直连已建立！');
      this.startPing();
      if (boundRole === 'host' && this.room) {
        this.callbacks.onRoomState?.(this.room, 'host');
        this.sendPeerMessage({ type: 'room_state', room: this.room });
      } else if (boundRole === 'guest' && guestInit) {
        this.sendPeerMessage({
          type: 'guest_hello',
          name: guestInit.guestName,
          charId: guestInit.guestCharId,
        });
      }
    };
    dc.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      try {
        const msg = JSON.parse(ev.data) as Record<string, unknown>;
        this.handlePeerPacket(msg);
      } catch {
        // 忽略非法数据帧
      }
    };
    dc.onclose = () => {
      this.stopPing();
      if (this.mode === 'webrtc') {
        this.setStatus('disconnected', 'webrtc', '点对点直连已断开');
        this.callbacks.onPeerLeft?.('跨网直连通道已断开');
      }
    };
  }

  private sendPeerMessage(msg: Record<string, unknown>): void {
    if (this.mode === 'webrtc' && this.rtcDc?.readyState === 'open') {
      this.rtcDc.send(JSON.stringify(msg));
    } else if (this.mode === 'local' && this.bc && this.room) {
      this.bc.postMessage({
        sender: this.localClientId,
        roomCode: this.room.roomCode,
        type: 'bc_relay',
        payload: msg,
      });
    }
  }

  // ==================== 消息分发 ====================

  private handleServerMessage(raw: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'welcome':
      case 'room_list': {
        this.callbacks.onRoomList?.((msg.rooms as PvpPublicRoomItem[]) ?? []);
        break;
      }
      case 'pong': {
        const ts = typeof msg.ts === 'number' ? msg.ts : 0;
        if (ts > 0) {
          this.pingMs = Math.max(1, Math.round(performance.now() - ts));
          this.callbacks.onPing?.(this.pingMs);
        }
        break;
      }
      case 'room_joined':
      case 'role_promoted': {
        this.role = msg.role as PvpRole;
        this.room = msg.room as PvpRoomState;
        this.callbacks.onRoomState?.(this.room, this.role);
        break;
      }
      case 'room_state': {
        this.room = msg.room as PvpRoomState;
        this.callbacks.onRoomState?.(this.room, this.role);
        break;
      }
      case 'left_room': {
        this.role = null;
        this.room = null;
        this.callbacks.onRoomState?.(null, null);
        this.callbacks.onRoomList?.((msg.rooms as PvpPublicRoomItem[]) ?? []);
        break;
      }
      case 'match_start': {
        this.room = msg.room as PvpRoomState;
        if (this.role) {
          this.callbacks.onMatchStart?.(this.room, this.role);
        }
        break;
      }
      case 'returned_to_lobby': {
        this.room = msg.room as PvpRoomState;
        if (this.role) {
          this.callbacks.onReturnedToLobby?.(this.room, this.role);
        }
        break;
      }
      case 'peer_left': {
        this.callbacks.onPeerLeft?.(
          typeof msg.reason === 'string' ? msg.reason : '对手已断开连接',
        );
        break;
      }
      case 'error': {
        this.callbacks.onError?.(
          typeof msg.message === 'string' ? msg.message : '联机操作失败',
        );
        break;
      }
      case 'pvp_chat': {
        this.callbacks.onChat?.({
          from: msg.from as PvpRole,
          senderName: String(msg.senderName ?? ''),
          text: String(msg.text ?? ''),
          ts: Number(msg.ts ?? Date.now()),
        });
        break;
      }
      case 'pvp_input': {
        this.callbacks.onGuestInput?.(msg.input as PvpInputPacket);
        break;
      }
      case 'pvp_state': {
        this.callbacks.onHostState?.(msg.state as PvpStatePacket);
        break;
      }
      case 'pvp_event': {
        this.callbacks.onHostEvent?.(msg.event as PvpVfxEvent);
        break;
      }
      default:
        break;
    }
  }

  private handleLocalBroadcast(data: Record<string, unknown>): void {
    if (!data || data.sender === this.localClientId) return;

    if (data.type === 'bc_discover') {
      if (this.role === 'host' && this.room && !this.room.inMatch && !this.room.guest && this.room.isPublic) {
        this.bc?.postMessage({
          sender: this.localClientId,
          type: 'bc_announce_room',
          room: this.room,
        });
      }
      return;
    }

    if (data.type === 'bc_announce_room') {
      const rm = data.room as PvpRoomState | undefined;
      if (rm && rm.host && !rm.guest && !rm.inMatch && rm.isPublic) {
        this.localPublicRooms.set(rm.roomCode, {
          roomCode: rm.roomCode,
          hostName: rm.host.name,
          hostCharId: rm.host.charId,
          arenaTheme: rm.arenaTheme,
          ruleVariant: rm.ruleVariant,
          createdAt: Date.now(),
        });
        this.callbacks.onRoomList?.(Array.from(this.localPublicRooms.values()));
      }
      return;
    }

    if (data.type === 'bc_join_req') {
      if (
        this.role === 'host' &&
        this.room &&
        this.room.roomCode === data.roomCode &&
        !this.room.guest &&
        !this.room.inMatch
      ) {
        this.room = {
          ...this.room,
          guest: {
            name: String(data.name || '客队球手'),
            charId: (data.charId as CharacterId) || 'baobao',
            ready: true,
          },
        };
        this.callbacks.onRoomState?.(this.room, 'host');
        this.bc?.postMessage({
          sender: this.localClientId,
          roomCode: this.room.roomCode,
          type: 'bc_join_ack',
          target: data.sender,
          room: this.room,
        });
      }
      return;
    }

    if (data.type === 'bc_join_ack' && data.target === this.localClientId) {
      this.role = 'guest';
      this.room = data.room as PvpRoomState;
      this.callbacks.onRoomState?.(this.room, 'guest');
      return;
    }

    if (data.type === 'bc_leave' && this.room && data.roomCode === this.room.roomCode) {
      if (this.role === 'host' && data.role === 'guest') {
        const wasInMatch = this.room.inMatch;
        this.room = {
          ...this.room,
          guest: null,
          inMatch: false,
          rematchHost: false,
          rematchGuest: false,
        };
        this.callbacks.onRoomState?.(this.room, 'host');
        if (wasInMatch) {
          this.callbacks.onPeerLeft?.('客队选手已退出对战房间');
        }
      } else if (this.role === 'guest' && data.role === 'host') {
        this.role = null;
        this.room = null;
        this.callbacks.onRoomState?.(null, null);
        this.callbacks.onPeerLeft?.('房主已解散或离开房间');
      }
      return;
    }

    if (data.type === 'bc_relay' && this.room && data.roomCode === this.room.roomCode) {
      this.handlePeerPacket(data.payload as Record<string, unknown>);
    }
  }

  private handlePeerPacket(msg: Record<string, unknown>): void {
    switch (msg.type) {
      case 'p2p_ping': {
        this.sendPeerMessage({ type: 'p2p_pong', ts: msg.ts });
        break;
      }
      case 'p2p_pong': {
        const ts = typeof msg.ts === 'number' ? msg.ts : 0;
        if (ts > 0) {
          this.pingMs = Math.max(1, Math.round(performance.now() - ts));
          this.callbacks.onPing?.(this.pingMs);
        }
        break;
      }
      case 'guest_hello': {
        if (this.role === 'host' && this.room) {
          this.room = {
            ...this.room,
            guest: {
              name: String(msg.name || '客队球手'),
              charId: (msg.charId as CharacterId) || 'baobao',
              ready: true,
            },
          };
          this.callbacks.onRoomState?.(this.room, 'host');
          this.sendPeerMessage({ type: 'room_state', room: this.room });
        }
        break;
      }
      case 'guest_update': {
        if (this.role === 'host' && this.room?.guest) {
          this.room = {
            ...this.room,
            guest: {
              name:
                typeof msg.name === 'string' && msg.name.trim()
                  ? msg.name.trim().slice(0, 16)
                  : this.room.guest.name,
              charId: (msg.charId as CharacterId) ?? this.room.guest.charId,
              ready:
                typeof msg.ready === 'boolean' ? msg.ready : this.room.guest.ready,
            },
          };
          this.callbacks.onRoomState?.(this.room, 'host');
          this.sendPeerMessage({ type: 'room_state', room: this.room });
        }
        break;
      }
      case 'rematch_vote_guest': {
        if (this.role === 'host' && this.room) {
          this.room = { ...this.room, rematchGuest: true };
          this.callbacks.onRoomState?.(this.room, 'host');
          this.sendPeerMessage({ type: 'room_state', room: this.room });
          if (this.room.rematchHost && this.room.rematchGuest) {
            this.startMatch();
          }
        }
        break;
      }
      case 'room_state': {
        this.room = msg.room as PvpRoomState;
        this.callbacks.onRoomState?.(this.room, this.role);
        break;
      }
      case 'match_start': {
        this.room = msg.room as PvpRoomState;
        if (this.role) {
          this.callbacks.onMatchStart?.(this.room, this.role);
        }
        break;
      }
      case 'returned_to_lobby': {
        this.room = msg.room as PvpRoomState;
        if (this.role) {
          this.callbacks.onReturnedToLobby?.(this.room, this.role);
        }
        break;
      }
      case 'peer_left': {
        this.callbacks.onPeerLeft?.(
          typeof msg.reason === 'string' ? msg.reason : '对手已断开连接',
        );
        break;
      }
      case 'pvp_chat': {
        this.callbacks.onChat?.({
          from: msg.from as PvpRole,
          senderName: String(msg.senderName ?? ''),
          text: String(msg.text ?? ''),
          ts: Number(msg.ts ?? Date.now()),
        });
        break;
      }
      case 'pvp_input': {
        this.callbacks.onGuestInput?.(msg.input as PvpInputPacket);
        break;
      }
      case 'pvp_state': {
        this.callbacks.onHostState?.(msg.state as PvpStatePacket);
        break;
      }
      case 'pvp_event': {
        this.callbacks.onHostEvent?.(msg.event as PvpVfxEvent);
        break;
      }
      default:
        break;
    }
  }
}
