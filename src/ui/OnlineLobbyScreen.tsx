import React, { useMemo, useState } from 'react';
import { ARENA_THEMES, ARENA_THEME_IDS } from '../config/arenaConfig';
import {
  PLAYABLE_CHARACTER_IDS,
  getCharacterProfile,
  getSignaturePaddleProfile,
} from '../config/rosterConfig';
import {
  PvpChatMessage,
  PvpConnectionStatus,
  PvpPublicRoomItem,
  PvpRole,
  PvpRoomState,
  PvpTransportMode,
} from '../net/pvpTypes';
import {
  ArenaThemeId,
  CharacterId,
  RuleVariant,
  ScoringMode,
} from '../types/gameTypes';
import { CutoutImg } from './cutoutImage';
import { GlobalTopBar } from './GlobalTopBar';
import { getArenaBannerUrl } from './uiTextureAssets';
import { BoltIcon, ShieldIcon, StadiumIcon } from './UiIcons';

export interface OnlineLobbyScreenProps {
  muted: boolean;
  hasActiveMatch: boolean;
  onResumeActiveMatch: () => void;
  onBack: () => void;
  onOpenSettings: () => void;
  onToggleMute: () => void;
  onHoverSound?: () => void;
  onClickSound?: () => void;

  connectionStatus: PvpConnectionStatus;
  connectionMode: PvpTransportMode;
  connectionDetail: string;
  pingMs: number;
  wsUrl: string;
  onReconnectServer: (customUrl: string) => void;

  playerName: string;
  onChangePlayerName: (name: string) => void;
  selectedCharId: CharacterId;
  onSelectChar: (charId: CharacterId) => void;

  room: PvpRoomState | null;
  role: PvpRole | null;
  publicRooms: PvpPublicRoomItem[];
  chatMessages: PvpChatMessage[];
  errorMessage: string | null;

  onRefreshRooms: () => void;
  onCreateRoom: (opts: {
    arenaTheme: ArenaThemeId;
    ruleVariant: RuleVariant;
    scoringMode: ScoringMode;
    dynamicCourtEnabled: boolean;
    isPublic: boolean;
  }) => void;
  onJoinRoom: (roomCode: string) => void;
  onLeaveRoom: () => void;
  onUpdateRoomConfig: (patch: {
    arenaTheme?: ArenaThemeId;
    ruleVariant?: RuleVariant;
    scoringMode?: ScoringMode;
    dynamicCourtEnabled?: boolean;
    isPublic?: boolean;
    ready?: boolean;
  }) => void;
  onStartMatch: () => void;
  onSendChat: (text: string) => void;

  // 免服务器跨网直连口令操作
  onCreateP2pOffer: (opts: {
    arenaTheme: ArenaThemeId;
    ruleVariant: RuleVariant;
    scoringMode: ScoringMode;
    dynamicCourtEnabled: boolean;
  }) => Promise<string>;
  onAcceptP2pOffer: (offerToken: string) => Promise<string>;
  onCompleteP2pAnswer: (answerToken: string) => Promise<void>;
}

const QUICK_CHATS = [
  '请多指教，来场爽快对决！',
  '我已经准备就绪，随时开球！',
  '准备好接我破界大招了吗？',
  '这局我们打 11 分决胜负！',
];

export const OnlineLobbyScreen: React.FC<OnlineLobbyScreenProps> = ({
  muted,
  hasActiveMatch,
  onResumeActiveMatch,
  onBack,
  onOpenSettings,
  onToggleMute,
  onHoverSound,
  onClickSound,
  connectionStatus,
  connectionMode,
  connectionDetail,
  pingMs,
  wsUrl,
  onReconnectServer,
  playerName,
  onChangePlayerName,
  selectedCharId,
  onSelectChar,
  room,
  role,
  publicRooms,
  chatMessages,
  errorMessage,
  onRefreshRooms,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onUpdateRoomConfig,
  onStartMatch,
  onSendChat,
  onCreateP2pOffer,
  onAcceptP2pOffer,
  onCompleteP2pAnswer,
}) => {
  const [connectTab, setConnectTab] = useState<'room' | 'p2p'>('room');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [copiedFlag, setCopiedFlag] = useState<string | null>(null);
  const [serverEditorOpen, setServerEditorOpen] = useState(false);
  const [customServerUrl, setCustomServerUrl] = useState(wsUrl);

  // 创建房间前的默认配置
  const [draftArena, setDraftArena] = useState<ArenaThemeId>('sunshine_coast');
  const [draftRule, setDraftRule] = useState<RuleVariant>('surge');
  const [draftScoring, setDraftScoring] = useState<ScoringMode>('rally');
  const [draftDynamic, setDraftDynamic] = useState(true);
  const [draftPublic, setDraftPublic] = useState(true);

  // 跨网免服直连口令状态
  const [p2pBusy, setP2pBusy] = useState(false);
  const [p2pLocalError, setP2pLocalError] = useState<string | null>(null);
  const [hostOfferOut, setHostOfferOut] = useState('');
  const [hostAnswerIn, setHostAnswerIn] = useState('');
  const [guestOfferIn, setGuestOfferIn] = useState('');
  const [guestAnswerOut, setGuestAnswerOut] = useState('');

  const activeArenaId = room?.arenaTheme ?? draftArena;
  const activeArena = ARENA_THEMES[activeArenaId] ?? ARENA_THEMES.sunshine_coast;
  const activeRule = room?.ruleVariant ?? draftRule;
  const activeScoring = room?.scoringMode ?? draftScoring;
  const activeDynamic = room?.dynamicCourtEnabled ?? draftDynamic;

  const isHost = role === 'host';
  const isGuest = role === 'guest';
  const hostProfile = useMemo(
    () => (room?.host ? getCharacterProfile(room.host.charId) : null),
    [room?.host],
  );
  const hostPaddle = useMemo(
    () => (room?.host ? getSignaturePaddleProfile(room.host.charId) : null),
    [room?.host],
  );
  const guestProfile = useMemo(
    () => (room?.guest ? getCharacterProfile(room.guest.charId) : null),
    [room?.guest],
  );
  const guestPaddle = useMemo(
    () => (room?.guest ? getSignaturePaddleProfile(room.guest.charId) : null),
    [room?.guest],
  );

  const copyText = (text: string, label: string): void => {
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedFlag(label);
    window.setTimeout(() => setCopiedFlag(null), 1800);
  };

  const statusText =
    connectionStatus === 'connected'
      ? connectionMode === 'ws'
        ? `实时房间服已连接 · 延迟 ${pingMs || 1} 毫秒`
        : connectionMode === 'webrtc'
          ? `跨网免服直连已连通 · 延迟 ${pingMs || 1} 毫秒`
          : '同机双窗口极速通道已就绪（局域网/公网可切房服或免服直连）'
      : connectionStatus === 'connecting'
        ? connectionDetail || '正在建立联机通道...'
        : connectionDetail || '联机未连接';

  return (
    <div
      className="pop-stage-shell online-lobby-stage"
      style={
        {
          '--online-arena-tex': `url(${getArenaBannerUrl(activeArenaId)})`,
        } as React.CSSProperties
      }
    >
      <GlobalTopBar
        currentSection="联机对战大厅"
        canGoBack
        onBack={() => {
          if (room) onLeaveRoom();
          onBack();
        }}
        hasActiveMatch={hasActiveMatch}
        onResumeActiveMatch={onResumeActiveMatch}
        muted={muted}
        onOpenSettings={onOpenSettings}
        onToggleMute={onToggleMute}
        onHoverSound={onHoverSound}
      />

      <div className="online-lobby-body">
        {/* 顶部实时网络状态横条 */}
        <section className="online-status-strip">
          <div className="online-status-left">
            <span
              className={`online-dot ${
                connectionStatus === 'connected'
                  ? 'is-ok'
                  : connectionStatus === 'connecting'
                    ? 'is-wait'
                    : 'is-err'
              }`}
            />
            <strong>{statusText}</strong>
          </div>
          <div className="online-status-right">
            <label className="online-nick-box">
              <span>球手昵称</span>
              <input
                type="text"
                maxLength={14}
                value={playerName}
                onChange={(e) => onChangePlayerName(e.target.value)}
                placeholder="输入你的对战昵称"
              />
            </label>
            <button
              type="button"
              className="online-ghost-btn"
              onClick={() => setServerEditorOpen((v) => !v)}
            >
              {serverEditorOpen ? '收起服务器地址' : '自定义联机服'}
            </button>
          </div>
        </section>

        {serverEditorOpen && (
          <div className="online-server-drawer">
            <span>联机房间服务地址（支持部署到自建公网/阿里云服务器）</span>
            <input
              type="text"
              value={customServerUrl}
              onChange={(e) => setCustomServerUrl(e.target.value)}
              placeholder="例如：ws://你的服务器地址:5173/ws-pvp"
            />
            <button
              type="button"
              className="online-primary-sm"
              onClick={() => {
                onClickSound?.();
                onReconnectServer(customServerUrl);
              }}
            >
              保存并重连
            </button>
          </div>
        )}

        {(errorMessage || p2pLocalError) && (
          <div className="online-error-banner" role="alert">
            {errorMessage || p2pLocalError}
          </div>
        )}

        {/* 主体双栏区：未进房显示「创建/加入房间 + 公开大厅」，进房后显示「双人备战席 + 选角与赛场配置」 */}
        {!room ? (
          <div className="online-pre-grid">
            {/* 左栏：创建房间 / 房间号加入 / 免服直连 */}
            <section className="online-card online-entry-card">
              <div className="online-mode-tabs">
                <button
                  type="button"
                  className={connectTab === 'room' ? 'is-active' : ''}
                  onClick={() => {
                    onClickSound?.();
                    setConnectTab('room');
                    setP2pLocalError(null);
                  }}
                >
                  房间号极速联机
                </button>
                <button
                  type="button"
                  className={connectTab === 'p2p' ? 'is-active' : ''}
                  onClick={() => {
                    onClickSound?.();
                    setConnectTab('p2p');
                    setP2pLocalError(null);
                  }}
                >
                  跨网免服直连
                </button>
              </div>

              {connectTab === 'room' ? (
                <div className="online-room-actions">
                  <div className="online-subpanel">
                    <h3>创建双人房间</h3>
                    <p>生成六位专属房间号，支持局域网、自建服与同机双窗口秒速开打。</p>
                    <div className="online-inline-toggles">
                      <label className="online-check-pill">
                        <input
                          type="checkbox"
                          checked={draftPublic}
                          onChange={(e) => setDraftPublic(e.target.checked)}
                        />
                        <span>在公开大厅展示房间</span>
                      </label>
                    </div>
                    <button
                      type="button"
                      className="online-cta-orange"
                      onMouseEnter={onHoverSound}
                      onClick={() => {
                        onClickSound?.();
                        onCreateRoom({
                          arenaTheme: draftArena,
                          ruleVariant: draftRule,
                          scoringMode: draftScoring,
                          dynamicCourtEnabled: draftDynamic,
                          isPublic: draftPublic,
                        });
                      }}
                    >
                      立即创建对战房间
                    </button>
                  </div>

                  <div className="online-subpanel">
                    <h3>输入房间号加入</h3>
                    <div className="online-join-row">
                      <input
                        type="text"
                        maxLength={8}
                        value={joinCodeInput}
                        onChange={(e) => setJoinCodeInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && joinCodeInput.trim()) {
                            onClickSound?.();
                            onJoinRoom(joinCodeInput.trim());
                          }
                        }}
                        placeholder="输入 6 位房间号"
                      />
                      <button
                        type="button"
                        className="online-cta-blue"
                        onMouseEnter={onHoverSound}
                        onClick={() => {
                          onClickSound?.();
                          onJoinRoom(joinCodeInput.trim());
                        }}
                      >
                        加入房间
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="online-p2p-flow">
                  <p className="online-p2p-hint">
                    无需部署联机服务器：房主生成邀请口令发给好友，好友回传应答口令即可跨网直连对决！
                  </p>
                  <div className="online-p2p-col">
                    <strong>我是房主（发起直连）</strong>
                    <button
                      type="button"
                      className="online-cta-orange"
                      disabled={p2pBusy}
                      onClick={async () => {
                        onClickSound?.();
                        setP2pBusy(true);
                        setP2pLocalError(null);
                        try {
                          const token = await onCreateP2pOffer({
                            arenaTheme: draftArena,
                            ruleVariant: draftRule,
                            scoringMode: draftScoring,
                            dynamicCourtEnabled: draftDynamic,
                          });
                          setHostOfferOut(token);
                        } catch (err) {
                          setP2pLocalError(
                            err instanceof Error ? err.message : '生成邀请口令失败',
                          );
                        } finally {
                          setP2pBusy(false);
                        }
                      }}
                    >
                      {p2pBusy ? '正在生成口令...' : '第一步：生成房主邀请口令'}
                    </button>
                    {hostOfferOut && (
                      <div className="online-token-row">
                        <input type="text" readOnly value={hostOfferOut} />
                        <button
                          type="button"
                          className="online-primary-sm"
                          onClick={() => copyText(hostOfferOut, 'offer')}
                        >
                          {copiedFlag === 'offer' ? '已复制' : '复制'}
                        </button>
                      </div>
                    )}
                    <div className="online-token-row">
                      <input
                        type="text"
                        value={hostAnswerIn}
                        onChange={(e) => setHostAnswerIn(e.target.value)}
                        placeholder="粘贴好友发回的应答口令"
                      />
                      <button
                        type="button"
                        className="online-cta-blue"
                        disabled={!hostAnswerIn.trim() || p2pBusy}
                        onClick={async () => {
                          onClickSound?.();
                          setP2pBusy(true);
                          setP2pLocalError(null);
                          try {
                            await onCompleteP2pAnswer(hostAnswerIn);
                          } catch (err) {
                            setP2pLocalError(
                              err instanceof Error ? err.message : '完成握手失败',
                            );
                          } finally {
                            setP2pBusy(false);
                          }
                        }}
                      >
                        建立直连
                      </button>
                    </div>
                  </div>

                  <div className="online-p2p-col">
                    <strong>我是客队（接受邀请）</strong>
                    <div className="online-token-row">
                      <input
                        type="text"
                        value={guestOfferIn}
                        onChange={(e) => setGuestOfferIn(e.target.value)}
                        placeholder="粘贴房主发来的邀请口令"
                      />
                      <button
                        type="button"
                        className="online-cta-blue"
                        disabled={!guestOfferIn.trim() || p2pBusy}
                        onClick={async () => {
                          onClickSound?.();
                          setP2pBusy(true);
                          setP2pLocalError(null);
                          try {
                            const ans = await onAcceptP2pOffer(guestOfferIn);
                            setGuestAnswerOut(ans);
                          } catch (err) {
                            setP2pLocalError(
                              err instanceof Error ? err.message : '解析邀请口令失败',
                            );
                          } finally {
                            setP2pBusy(false);
                          }
                        }}
                      >
                        生成应答口令
                      </button>
                    </div>
                    {guestAnswerOut && (
                      <div className="online-token-row">
                        <input type="text" readOnly value={guestAnswerOut} />
                        <button
                          type="button"
                          className="online-primary-sm"
                          onClick={() => copyText(guestAnswerOut, 'answer')}
                        >
                          {copiedFlag === 'answer' ? '已复制' : '复制回传'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* 右栏：公开大厅实时房间列表 + 出战英雄快选 */}
            <section className="online-card online-hall-card">
              <div className="online-card-head">
                <div>
                  <h3>公开对战大厅</h3>
                  <span>发现当前在线等待切磋的球友房间，点击即可秒速入座</span>
                </div>
                <button
                  type="button"
                  className="online-ghost-btn"
                  onClick={() => {
                    onClickSound?.();
                    onRefreshRooms();
                  }}
                >
                  刷新列表
                </button>
              </div>

              <div className="online-room-list">
                {publicRooms.length === 0 ? (
                  <div className="online-empty-list">
                    <strong>暂无等待中的公开房间</strong>
                    <span>
                      点击左侧「立即创建对战房间」，或新开一个浏览器窗口输入房间号即可双人实时切磋！
                    </span>
                  </div>
                ) : (
                  publicRooms.map((item) => {
                    const hostChar = getCharacterProfile(item.hostCharId);
                    const arenaInfo = ARENA_THEMES[item.arenaTheme];
                    return (
                      <div key={item.roomCode} className="online-room-row">
                        <div className="orr-avatar">
                          <CutoutImg src={hostChar.portraitUrl} alt={hostChar.name} />
                        </div>
                        <div className="orr-info">
                          <strong>
                            {item.hostName}
                            <em>房间 {item.roomCode}</em>
                          </strong>
                          <span>
                            {arenaInfo.name} ·{' '}
                            {item.ruleVariant === 'surge' ? '破界超频赛' : '标准匹克球'}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="online-cta-blue"
                          onClick={() => {
                            onClickSound?.();
                            onJoinRoom(item.roomCode);
                          }}
                        >
                          加入切磋
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="online-hero-quick">
                <div className="online-quick-label">预设我的出战英雄</div>
                <div className="online-hero-strip">
                  {PLAYABLE_CHARACTER_IDS.map((cid) => {
                    const ch = getCharacterProfile(cid);
                    return (
                      <button
                        key={cid}
                        type="button"
                        className={`online-hero-chip ${selectedCharId === cid ? 'is-selected' : ''}`}
                        onMouseEnter={onHoverSound}
                        onClick={() => {
                          onClickSound?.();
                          onSelectChar(cid);
                        }}
                      >
                        <CutoutImg src={ch.portraitUrl} alt={ch.name} />
                        <span>{ch.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          </div>
        ) : (
          /* 已进入联机房间：双人备战席 + 选角 + 赛场规则 + 快捷对话 + 开始按钮 */
          <div className="online-room-workspace">
            <section className="online-card online-vs-arena-card">
              <div className="online-room-banner">
                <div className="orb-code-box">
                  <span>房间号</span>
                  <strong>{room.roomCode}</strong>
                  <button
                    type="button"
                    className="online-primary-sm"
                    onClick={() => copyText(room.roomCode, 'code')}
                  >
                    {copiedFlag === 'code' ? '已复制房号' : '复制房号'}
                  </button>
                </div>
                <div className="orb-meta">
                  <span>
                    <StadiumIcon size={14} /> {activeArena.name}
                  </span>
                  <span>
                    <BoltIcon size={14} />{' '}
                    {activeRule === 'surge' ? '破界超频赛' : '纯粹标准赛'}
                  </span>
                  <span>
                    <ShieldIcon size={14} />{' '}
                    {activeScoring === 'rally' ? '11分每球得分' : '11分发球方得分'}
                  </span>
                </div>
                <button
                  type="button"
                  className="online-danger-ghost"
                  onClick={() => {
                    onClickSound?.();
                    onLeaveRoom();
                  }}
                >
                  退出房间
                </button>
              </div>

              {/* 双人对阵席 */}
              <div className="online-seats-pair">
                <div className={`online-seat-panel is-host ${isHost ? 'is-self' : ''}`}>
                  <div className="osp-role-row">
                    <span className="osp-role-badge p1">
                      房主 · 南侧视角 {isHost ? '（我）' : ''}
                    </span>
                    <span className="osp-ready-tag is-ready">已就位</span>
                  </div>
                  {hostProfile && hostPaddle && (
                    <div className="osp-fighter">
                      <div className="osp-portrait">
                        <CutoutImg src={hostProfile.portraitUrl} alt={hostProfile.name} />
                      </div>
                      <div className="osp-detail">
                        <h3>{room.host?.name}</h3>
                        <strong>
                          {hostProfile.name} · {hostProfile.archetypeLabel}
                        </strong>
                        <p>
                          本命拍：{hostPaddle.name}
                          {activeRule === 'surge' ? ` · 【${hostPaddle.skillName}】` : ''}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="online-vs-divider">对决</div>

                <div className={`online-seat-panel is-guest ${isGuest ? 'is-self' : ''}`}>
                  <div className="osp-role-row">
                    <span className="osp-role-badge p2">
                      客队 · 北侧镜像视角 {isGuest ? '（我）' : ''}
                    </span>
                    {room.guest ? (
                      <span
                        className={`osp-ready-tag ${room.guest.ready ? 'is-ready' : 'is-wait'}`}
                      >
                        {room.guest.ready ? '已准备就绪' : '选角备战中'}
                      </span>
                    ) : (
                      <span className="osp-ready-tag is-wait">等待加入...</span>
                    )}
                  </div>
                  {room.guest && guestProfile && guestPaddle ? (
                    <div className="osp-fighter">
                      <div className="osp-portrait">
                        <CutoutImg src={guestProfile.portraitUrl} alt={guestProfile.name} />
                      </div>
                      <div className="osp-detail">
                        <h3>{room.guest.name}</h3>
                        <strong>
                          {guestProfile.name} · {guestProfile.archetypeLabel}
                        </strong>
                        <p>
                          本命拍：{guestPaddle.name}
                          {activeRule === 'surge' ? ` · 【${guestPaddle.skillName}】` : ''}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="osp-waiting-box">
                      <strong>等待好友输入房间号「{room.roomCode}」加入</strong>
                      <span>
                        同一电脑测试时，可再打开一个浏览器标签页访问当前地址并输入上方房间号
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* 房间内六大英雄自由切换 */}
              <div className="online-hero-quick">
                <div className="online-quick-label">
                  切换我的出战英雄（自动携带专属本命球拍）
                </div>
                <div className="online-hero-strip">
                  {PLAYABLE_CHARACTER_IDS.map((cid) => {
                    const ch = getCharacterProfile(cid);
                    return (
                      <button
                        key={cid}
                        type="button"
                        className={`online-hero-chip ${selectedCharId === cid ? 'is-selected' : ''}`}
                        onMouseEnter={onHoverSound}
                        onClick={() => {
                          onClickSound?.();
                          onSelectChar(cid);
                        }}
                      >
                        <CutoutImg src={ch.portraitUrl} alt={ch.name} />
                        <span>{ch.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* 右侧：赛场与规则设置（房主可调，客队实时同步浏览） + 快捷喊话 + 开战按钮 */}
            <section className="online-card online-config-card">
              <div className="online-config-group">
                <h4>比赛场馆 {!isHost && <em>（由房主设定）</em>}</h4>
                <div className="online-arena-grid">
                  {ARENA_THEME_IDS.map((aid) => {
                    const a = ARENA_THEMES[aid];
                    return (
                      <button
                        key={aid}
                        type="button"
                        disabled={!isHost}
                        className={`online-arena-pill ${activeArenaId === aid ? 'is-selected' : ''}`}
                        onClick={() => {
                          onClickSound?.();
                          setDraftArena(aid);
                          onUpdateRoomConfig({ arenaTheme: aid });
                        }}
                      >
                        <strong>{a.name}</strong>
                        <span>{a.dynamicMechanicTitle}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="online-config-group">
                <h4>竞技模式与计分</h4>
                <div className="online-pill-row">
                  <button
                    type="button"
                    disabled={!isHost}
                    className={activeRule === 'surge' ? 'is-selected' : ''}
                    onClick={() => {
                      onClickSound?.();
                      setDraftRule('surge');
                      onUpdateRoomConfig({ ruleVariant: 'surge' });
                    }}
                  >
                    破界超频赛
                  </button>
                  <button
                    type="button"
                    disabled={!isHost}
                    className={activeRule === 'classic' ? 'is-selected' : ''}
                    onClick={() => {
                      onClickSound?.();
                      setDraftRule('classic');
                      onUpdateRoomConfig({ ruleVariant: 'classic' });
                    }}
                  >
                    纯粹标准赛
                  </button>
                </div>
                <div className="online-pill-row">
                  <button
                    type="button"
                    disabled={!isHost}
                    className={activeScoring === 'rally' ? 'is-selected' : ''}
                    onClick={() => {
                      onClickSound?.();
                      setDraftScoring('rally');
                      onUpdateRoomConfig({ scoringMode: 'rally' });
                    }}
                  >
                    11分每球得分
                  </button>
                  <button
                    type="button"
                    disabled={!isHost}
                    className={activeScoring === 'sideout' ? 'is-selected' : ''}
                    onClick={() => {
                      onClickSound?.();
                      setDraftScoring('sideout');
                      onUpdateRoomConfig({ scoringMode: 'sideout' });
                    }}
                  >
                    11分发球方得分
                  </button>
                </div>
                {activeRule === 'surge' && (
                  <label className="online-check-pill">
                    <input
                      type="checkbox"
                      disabled={!isHost}
                      checked={activeDynamic}
                      onChange={(e) => {
                        setDraftDynamic(e.target.checked);
                        onUpdateRoomConfig({ dynamicCourtEnabled: e.target.checked });
                      }}
                    />
                    <span>开启赛场动态机关（海风/竹风/热浪/赛博加速环）</span>
                  </label>
                )}
              </div>

              {/* 房间快捷互动喊话 */}
              <div className="online-chat-box">
                <div className="online-chat-log">
                  {chatMessages.length === 0 ? (
                    <span className="online-chat-empty">
                      点击下方快捷语与对手赛前致意
                    </span>
                  ) : (
                    chatMessages.slice(-4).map((m, idx) => (
                      <div key={`${m.ts}-${idx}`} className="online-chat-line">
                        <strong>{m.senderName}：</strong>
                        <span>{m.text}</span>
                      </div>
                    ))
                  )}
                </div>
                <div className="online-quick-chats">
                  {QUICK_CHATS.map((phrase) => (
                    <button
                      key={phrase}
                      type="button"
                      onClick={() => {
                        onClickSound?.();
                        onSendChat(phrase);
                      }}
                    >
                      {phrase}
                    </button>
                  ))}
                </div>
              </div>

              {/* 底部主操作按钮 */}
              <div className="online-launch-footer">
                {isHost ? (
                  <button
                    type="button"
                    className="online-cta-orange online-cta-lg"
                    disabled={!room.guest}
                    onMouseEnter={onHoverSound}
                    onClick={() => {
                      onClickSound?.();
                      onStartMatch();
                    }}
                  >
                    {room.guest ? '开始双人联机对决' : '等待客队加入后即可开战'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className={
                      room.guest?.ready
                        ? 'online-cta-blue online-cta-lg'
                        : 'online-cta-orange online-cta-lg'
                    }
                    onMouseEnter={onHoverSound}
                    onClick={() => {
                      onClickSound?.();
                      onUpdateRoomConfig({ ready: !room.guest?.ready });
                    }}
                  >
                    {room.guest?.ready ? '已准备就绪（等待房主开球）' : '点击准备就绪'}
                  </button>
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
