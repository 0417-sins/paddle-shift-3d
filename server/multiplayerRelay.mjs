import crypto from 'node:crypto';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/**
 * 极简零依赖 RFC 6455 WebSocket 连接封装（仅依赖 Node 内置模块，兼容 Vite 开发服与生产独立服）
 */
class MiniWebSocket {
  constructor(socket) {
    this.socket = socket;
    this.closed = false;
    this.recvBuf = Buffer.alloc(0);
    this.fragOpcode = 0;
    this.fragChunks = [];
    this.onMessage = null;
    this.onClose = null;

    socket.setNoDelay(true);
    socket.on('data', (chunk) => this._handleData(chunk));
    socket.on('close', () => this._emitClose());
    socket.on('error', () => this._emitClose());
    socket.on('end', () => this._emitClose());
  }

  _emitClose() {
    if (this.closed) return;
    this.closed = true;
    try {
      this.socket.destroy();
    } catch {
      // 忽略关闭异常
    }
    if (this.onClose) this.onClose();
  }

  _handleData(chunk) {
    if (this.closed) return;
    this.recvBuf = this.recvBuf.length === 0 ? chunk : Buffer.concat([this.recvBuf, chunk]);

    while (this.recvBuf.length >= 2) {
      const b0 = this.recvBuf[0];
      const b1 = this.recvBuf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.recvBuf.length < 4) return;
        payloadLen = this.recvBuf.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.recvBuf.length < 10) return;
        const high = this.recvBuf.readUInt32BE(2);
        const low = this.recvBuf.readUInt32BE(6);
        payloadLen = high * 4294967296 + low;
        offset = 10;
      }

      // 防恶意超大帧攻击（单帧上限 256 KB，远超实时同步数据包需求）
      if (payloadLen > 262144) {
        this.close(1009);
        return;
      }

      const maskLen = masked ? 4 : 0;
      const frameEnd = offset + maskLen + payloadLen;
      if (this.recvBuf.length < frameEnd) return;

      const payload = Buffer.allocUnsafe(payloadLen);
      if (masked) {
        const m0 = this.recvBuf[offset];
        const m1 = this.recvBuf[offset + 1];
        const m2 = this.recvBuf[offset + 2];
        const m3 = this.recvBuf[offset + 3];
        const mask = [m0, m1, m2, m3];
        const dataStart = offset + 4;
        for (let i = 0; i < payloadLen; i += 1) {
          payload[i] = this.recvBuf[dataStart + i] ^ mask[i & 3];
        }
      } else {
        this.recvBuf.copy(payload, 0, offset, frameEnd);
      }

      this.recvBuf =
        frameEnd === this.recvBuf.length
          ? Buffer.alloc(0)
          : this.recvBuf.subarray(frameEnd);

      if (opcode === 0x8) {
        this.close(1000);
        return;
      }
      if (opcode === 0x9) {
        this._sendFrame(0x0a, payload);
        continue;
      }
      if (opcode === 0x0a) {
        continue;
      }

      if (opcode === 0x1 || opcode === 0x2) {
        if (fin) {
          if (opcode === 0x1 && this.onMessage) {
            this.onMessage(payload.toString('utf8'));
          }
        } else {
          this.fragOpcode = opcode;
          this.fragChunks = [payload];
        }
      } else if (opcode === 0x0 && this.fragChunks.length > 0) {
        this.fragChunks.push(payload);
        if (fin) {
          const full = Buffer.concat(this.fragChunks);
          const origOp = this.fragOpcode;
          this.fragChunks = [];
          this.fragOpcode = 0;
          if (origOp === 0x1 && this.onMessage) {
            this.onMessage(full.toString('utf8'));
          }
        }
      }
    }
  }

  _sendFrame(opcode, payloadBuf) {
    if (this.closed || !this.socket.writable) return;
    const len = payloadBuf.length;
    let header;
    if (len < 126) {
      header = Buffer.allocUnsafe(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
    } else if (len <= 65535) {
      header = Buffer.allocUnsafe(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.allocUnsafe(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeUInt32BE(Math.floor(len / 4294967296), 2);
      header.writeUInt32BE(len >>> 0, 6);
    }
    try {
      this.socket.write(Buffer.concat([header, payloadBuf]));
    } catch {
      this._emitClose();
    }
  }

  sendJson(obj) {
    if (this.closed) return;
    const raw = Buffer.from(JSON.stringify(obj), 'utf8');
    this._sendFrame(0x1, raw);
  }

  close(code = 1000) {
    if (this.closed) return;
    const buf = Buffer.allocUnsafe(2);
    buf.writeUInt16BE(code, 0);
    this._sendFrame(0x8, buf);
    this._emitClose();
  }
}

const VALID_PLAYABLE_CHARS = new Set([
  'momo',
  'tangyuan',
  'baobao',
  'mantou',
  'huohuo',
  'keke',
]);
const VALID_ARENAS = new Set([
  'sunshine_coast',
  'bamboo_courtyard',
  'crimson_arena',
  'cyber_rooftop',
]);

function sanitizeName(name, fallback) {
  if (typeof name !== 'string') return fallback;
  const clean = name.trim().slice(0, 16);
  return clean || fallback;
}

function sanitizeChar(charId, fallback = 'momo') {
  return typeof charId === 'string' && VALID_PLAYABLE_CHARS.has(charId)
    ? charId
    : fallback;
}

function sanitizeArena(arenaId, fallback = 'sunshine_coast') {
  return typeof arenaId === 'string' && VALID_ARENAS.has(arenaId)
    ? arenaId
    : fallback;
}

/**
 * 将「破界匹克球」实时双人联机对战房间中继挂载到任意 Node HTTP Server（/ws-pvp）：
 * - 支持 6 位房间号创建/加入、公开大厅房间列表发现、选角与规则实时同步、局内 60Hz 操作与状态低延迟转发、再战投票与断线通知。
 */
export function attachPvpRelayServer(httpServer, pathOrOpts = '/ws-pvp') {
  const pathPrefix =
    typeof pathOrOpts === 'string'
      ? pathOrOpts
      : typeof pathOrOpts?.path === 'string'
        ? pathOrOpts.path
        : '/ws-pvp';
  const rooms = new Map();
  const clients = new Set();

  const genRoomCode = () => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const code = String(100000 + Math.floor(Math.random() * 900000));
      if (!rooms.has(code)) return code;
    }
    return String(Date.now()).slice(-6);
  };

  const serializeRoom = (room) => ({
    roomCode: room.code,
    inMatch: room.inMatch,
    isPublic: room.isPublic,
    arenaTheme: room.arenaTheme,
    ruleVariant: room.ruleVariant,
    scoringMode: room.scoringMode,
    dynamicCourtEnabled: room.dynamicCourtEnabled,
    host: room.host
      ? {
          name: room.host.name,
          charId: room.host.charId,
          ready: true,
        }
      : null,
    guest: room.guest
      ? {
          name: room.guest.name,
          charId: room.guest.charId,
          ready: room.guest.ready,
        }
      : null,
    rematchHost: room.rematchHost,
    rematchGuest: room.rematchGuest,
  });

  const buildPublicList = () => {
    const list = [];
    for (const room of rooms.values()) {
      if (!room.isPublic || room.inMatch || !room.host || room.guest) continue;
      list.push({
        roomCode: room.code,
        hostName: room.host.name,
        hostCharId: room.host.charId,
        arenaTheme: room.arenaTheme,
        ruleVariant: room.ruleVariant,
        createdAt: room.createdAt,
      });
    }
    list.sort((a, b) => b.createdAt - a.createdAt);
    return list.slice(0, 20);
  };

  const broadcastRoomState = (room) => {
    const payload = { type: 'room_state', room: serializeRoom(room) };
    if (room.host) room.host.ws.sendJson(payload);
    if (room.guest) room.guest.ws.sendJson(payload);
  };

  const broadcastRoomListToIdle = () => {
    const payload = { type: 'room_list', rooms: buildPublicList() };
    for (const c of clients) {
      if (!c.roomCode) {
        c.ws.sendJson(payload);
      }
    }
  };

  const leaveCurrentRoom = (client) => {
    const code = client.roomCode;
    if (!code) return;
    client.roomCode = null;
    client.role = null;
    const room = rooms.get(code);
    if (!room) return;

    if (room.host === client) {
      if (room.guest) {
        // 房主离开：若在备战大厅则平滑移交房主，若在局内则通知对手断线
        if (!room.inMatch) {
          room.host = room.guest;
          room.host.role = 'host';
          room.host.ready = true;
          room.guest = null;
          room.rematchHost = false;
          room.rematchGuest = false;
          room.host.ws.sendJson({
            type: 'role_promoted',
            role: 'host',
            room: serializeRoom(room),
          });
          broadcastRoomState(room);
        } else {
          room.guest.ws.sendJson({ type: 'peer_left', reason: '房主已离开对战房间' });
          room.guest.roomCode = null;
          room.guest.role = null;
          rooms.delete(code);
        }
      } else {
        rooms.delete(code);
      }
    } else if (room.guest === client) {
      room.guest = null;
      room.rematchHost = false;
      room.rematchGuest = false;
      if (room.host) {
        if (room.inMatch) {
          room.inMatch = false;
          room.host.ws.sendJson({ type: 'peer_left', reason: '客队选手已离开对战房间' });
        }
        broadcastRoomState(room);
      } else {
        rooms.delete(code);
      }
    }
    broadcastRoomListToIdle();
  };

  const handleUpgrade = (req, socket, head) => {
    const reqUrl = req.url || '';
    if (!reqUrl.startsWith(pathPrefix)) {
      return;
    }
    const wsKey = req.headers['sec-websocket-key'];
    if (!wsKey || typeof wsKey !== 'string') {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = crypto
      .createHash('sha1')
      .update(wsKey + WS_GUID)
      .digest('base64');
    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '',
        '',
      ].join('\r\n'),
    );

    const ws = new MiniWebSocket(socket);
    const client = {
      ws,
      roomCode: null,
      role: null,
      name: '破界球手',
      charId: 'momo',
      ready: false,
    };
    clients.add(client);

    if (head && head.length > 0) {
      ws._handleData(head);
    }

    ws.sendJson({ type: 'welcome', rooms: buildPublicList() });

    ws.onClose = () => {
      clients.delete(client);
      leaveCurrentRoom(client);
    };

    ws.onMessage = (text) => {
      let msg;
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'ping': {
          ws.sendJson({ type: 'pong', ts: msg.ts });
          break;
        }
        case 'list_rooms': {
          ws.sendJson({ type: 'room_list', rooms: buildPublicList() });
          break;
        }
        case 'create_room': {
          leaveCurrentRoom(client);
          const code = genRoomCode();
          client.name = sanitizeName(msg.name, '房主球手');
          client.charId = sanitizeChar(msg.charId, 'momo');
          client.ready = true;
          client.roomCode = code;
          client.role = 'host';
          const room = {
            code,
            createdAt: Date.now(),
            inMatch: false,
            isPublic: msg.isPublic !== false,
            arenaTheme: sanitizeArena(msg.arenaTheme, 'sunshine_coast'),
            ruleVariant: msg.ruleVariant === 'classic' ? 'classic' : 'surge',
            scoringMode: msg.scoringMode === 'sideout' ? 'sideout' : 'rally',
            dynamicCourtEnabled: msg.dynamicCourtEnabled !== false,
            host: client,
            guest: null,
            rematchHost: false,
            rematchGuest: false,
          };
          rooms.set(code, room);
          ws.sendJson({ type: 'room_joined', role: 'host', room: serializeRoom(room) });
          broadcastRoomListToIdle();
          break;
        }
        case 'join_room': {
          const targetCode = String(msg.roomCode || '').trim();
          const room = rooms.get(targetCode);
          if (!room || !room.host) {
            ws.sendJson({ type: 'error', message: `未找到房间 ${targetCode}，请核对 6 位房间号` });
            return;
          }
          if (room.guest) {
            ws.sendJson({ type: 'error', message: `房间 ${targetCode} 已满员（2/2）` });
            return;
          }
          if (room.inMatch) {
            ws.sendJson({ type: 'error', message: `房间 ${targetCode} 正在对局中` });
            return;
          }
          leaveCurrentRoom(client);
          client.name = sanitizeName(msg.name, '客队球手');
          client.charId = sanitizeChar(
            msg.charId,
            room.host.charId === 'baobao' ? 'tangyuan' : 'baobao',
          );
          client.ready = true;
          client.roomCode = targetCode;
          client.role = 'guest';
          room.guest = client;
          ws.sendJson({ type: 'room_joined', role: 'guest', room: serializeRoom(room) });
          broadcastRoomState(room);
          broadcastRoomListToIdle();
          break;
        }
        case 'leave_room': {
          leaveCurrentRoom(client);
          ws.sendJson({ type: 'left_room', rooms: buildPublicList() });
          break;
        }
        case 'update_lobby': {
          const room = client.roomCode ? rooms.get(client.roomCode) : null;
          if (!room) return;
          if (msg.name !== undefined) {
            client.name = sanitizeName(msg.name, client.name);
          }
          if (msg.charId !== undefined) {
            client.charId = sanitizeChar(msg.charId, client.charId);
          }
          if (client.role === 'guest' && typeof msg.ready === 'boolean') {
            client.ready = msg.ready;
          }
          if (client.role === 'host') {
            if (msg.arenaTheme !== undefined) {
              room.arenaTheme = sanitizeArena(msg.arenaTheme, room.arenaTheme);
            }
            if (msg.ruleVariant === 'surge' || msg.ruleVariant === 'classic') {
              room.ruleVariant = msg.ruleVariant;
            }
            if (msg.scoringMode === 'rally' || msg.scoringMode === 'sideout') {
              room.scoringMode = msg.scoringMode;
            }
            if (typeof msg.dynamicCourtEnabled === 'boolean') {
              room.dynamicCourtEnabled = msg.dynamicCourtEnabled;
            }
            if (typeof msg.isPublic === 'boolean') {
              room.isPublic = msg.isPublic;
            }
          }
          broadcastRoomState(room);
          broadcastRoomListToIdle();
          break;
        }
        case 'start_match': {
          const room = client.roomCode ? rooms.get(client.roomCode) : null;
          if (!room || client.role !== 'host' || !room.guest) return;
          room.inMatch = true;
          room.rematchHost = false;
          room.rematchGuest = false;
          const payload = { type: 'match_start', room: serializeRoom(room) };
          room.host.ws.sendJson(payload);
          room.guest.ws.sendJson(payload);
          broadcastRoomListToIdle();
          break;
        }
        case 'return_to_lobby': {
          const room = client.roomCode ? rooms.get(client.roomCode) : null;
          if (!room) return;
          room.inMatch = false;
          room.rematchHost = false;
          room.rematchGuest = false;
          const payload = { type: 'returned_to_lobby', room: serializeRoom(room) };
          if (room.host) room.host.ws.sendJson(payload);
          if (room.guest) room.guest.ws.sendJson(payload);
          broadcastRoomListToIdle();
          break;
        }
        case 'rematch_vote': {
          const room = client.roomCode ? rooms.get(client.roomCode) : null;
          if (!room || !room.host || !room.guest) return;
          if (client.role === 'host') room.rematchHost = true;
          if (client.role === 'guest') room.rematchGuest = true;
          broadcastRoomState(room);
          if (room.rematchHost && room.rematchGuest) {
            room.rematchHost = false;
            room.rematchGuest = false;
            room.inMatch = true;
            const payload = { type: 'match_start', room: serializeRoom(room) };
            room.host.ws.sendJson(payload);
            room.guest.ws.sendJson(payload);
          }
          break;
        }
        case 'pvp_chat': {
          const room = client.roomCode ? rooms.get(client.roomCode) : null;
          if (!room) return;
          const textClean = typeof msg.text === 'string' ? msg.text.trim().slice(0, 40) : '';
          if (!textClean) return;
          const chatPayload = {
            type: 'pvp_chat',
            from: client.role,
            senderName: client.name,
            text: textClean,
            ts: Date.now(),
          };
          if (room.host) room.host.ws.sendJson(chatPayload);
          if (room.guest) room.guest.ws.sendJson(chatPayload);
          break;
        }
        case 'pvp_input': {
          const room = client.roomCode ? rooms.get(client.roomCode) : null;
          if (!room || client.role !== 'guest' || !room.host) return;
          room.host.ws.sendJson(msg);
          break;
        }
        case 'pvp_state':
        case 'pvp_event': {
          const room = client.roomCode ? rooms.get(client.roomCode) : null;
          if (!room || client.role !== 'host' || !room.guest) return;
          room.guest.ws.sendJson(msg);
          break;
        }
        default:
          break;
      }
    };
  };

  httpServer.on('upgrade', handleUpgrade);

  return {
    getRoomCount: () => rooms.size,
    close: () => {
      httpServer.off('upgrade', handleUpgrade);
      for (const c of clients) {
        c.ws.close(1001);
      }
      clients.clear();
      rooms.clear();
    },
  };
}
