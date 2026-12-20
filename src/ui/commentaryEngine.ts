import { ARENA_THEMES } from '../config/arenaConfig';
import {
  CHARACTER_ROSTER,
  getSignaturePaddleProfile,
} from '../config/rosterConfig';
import {
  FeedMode,
  HudSnapshot,
  ShotType,
  TwoBounceStage,
} from '../types/gameTypes';
import { UI_TEXTURES } from './uiTextureAssets';

export type CommentaryTone = 'normal' | 'hype' | 'warning' | 'victory';

export interface CommentaryEntry {
  id: number;
  text: string;
  tone: CommentaryTone;
  tag?: string;
}

export interface CommentaryState {
  leftFeed: CommentaryEntry[];
  rightFeed: CommentaryEntry[];
  nextId: number;
  lastShotCount: number;
  lastRallyMilestone: number;
  lastPointSignature: string;
  lastServeSignature: string;
  lastTwoBounce: TwoBounceStage | null;
  lastAiArmed: boolean;
  lastPlayerSurgeFull: boolean;
  lastBeaconActive: boolean;
  lastPlayerGuard: number;
  lastAiGuard: number;
  lastWindDirection: number;
  lastFeedMode: FeedMode;
  lastMatchOver: boolean;
}

export const COMMENTATORS = {
  left: {
    name: '团子主播',
    role: '热血主讲',
    avatarUrl: UI_TEXTURES.commentatorLeft,
  },
  right: {
    name: '糯米分析官',
    role: '战术点评',
    avatarUrl: UI_TEXTURES.commentatorRight,
  },
} as const;

const MAX_FEED_ITEMS = 4;

const SHOT_DISPLAY_NAME: Record<ShotType, string> = {
  drive: '上旋平抽',
  dink: '网前轻吊',
  lob: '越顶高吊',
  smash: '凌空重扣',
  serve: '精准发球',
  curve: '香蕉侧旋',
  overdrive: '破界绝技',
};

const FEED_MODE_LABEL: Record<FeedMode, string> = {
  drive: '底线抽球',
  dink: '网前轻吊',
  lob: '高球扣杀',
  heavy: '重炮弹反',
  mixed: '综合随机',
};

function getSafeNames(snapshot: HudSnapshot): {
  playerName: string;
  playerSkill: string;
  playerPaddle: string;
  aiName: string;
  aiSkill: string;
  aiCounterTip: string;
  arenaName: string;
} {
  const rosterValues = Object.values(CHARACTER_ROSTER);
  const pChar = CHARACTER_ROSTER[snapshot.playerCharId] ?? rosterValues[0];
  const aChar = CHARACTER_ROSTER[snapshot.aiCharId] ?? rosterValues[0];
  const pPad = getSignaturePaddleProfile(pChar.id);
  const aPad = getSignaturePaddleProfile(aChar.id);
  const arena = ARENA_THEMES[snapshot.arenaTheme] ?? ARENA_THEMES.sunshine_coast;

  return {
    playerName: pChar.name,
    playerSkill: pPad.skillName,
    playerPaddle: pPad.name,
    aiName: aChar.name,
    aiSkill: aPad.skillName,
    aiCounterTip: aPad.counterTip,
    arenaName: arena.name,
  };
}

function appendEntry(
  feed: CommentaryEntry[],
  nextId: number,
  text: string,
  tone: CommentaryTone,
  tag?: string,
): { feed: CommentaryEntry[]; nextId: number } {
  const latest = feed[feed.length - 1];
  if (latest && latest.text === text) {
    return { feed, nextId };
  }
  const next = [...feed, { id: nextId, text, tone, tag }];
  if (next.length > MAX_FEED_ITEMS) {
    next.splice(0, next.length - MAX_FEED_ITEMS);
  }
  return { feed: next, nextId: nextId + 1 };
}

/** 初始化进入赛场/训练馆时的首轮双解说员开场播报 */
export function createInitialCommentaryState(
  snapshot: HudSnapshot,
): CommentaryState {
  const names = getSafeNames(snapshot);
  const isTraining = snapshot.gameMode === 'training';
  const isSurge = snapshot.ruleVariant === 'surge';

  const leftText = isTraining
    ? `欢迎来到${names.arenaName}训练馆！${names.playerName}手持「${names.playerPaddle}」热身开练啦！`
    : `欢迎来到${names.arenaName}！${names.playerName}迎战${names.aiName}，观众席掌声响起！`;

  const rightText = isTraining
    ? `当前球路：${FEED_MODE_LABEL[snapshot.feedMode]}。站稳脚步再蓄力，脚下绿区会明显变宽哦。`
    : isSurge
      ? `破界超频赛提示：提防对手「${names.aiSkill}」，按住 E 心流可零伤弹反重球。`
      : `标准匹克球巡回赛开打：严守两跳规则与网前厨房区，拼的就是步法与甜点落点！`;

  return {
    leftFeed: [{ id: 1, text: leftText, tone: 'normal', tag: '开场' }],
    rightFeed: [{ id: 2, text: rightText, tone: 'normal', tag: '赛前' }],
    nextId: 3,
    lastShotCount: snapshot.shotsAttempted,
    lastRallyMilestone: 0,
    lastPointSignature: '',
    lastServeSignature: '',
    lastTwoBounce: snapshot.match.twoBounceStage,
    lastAiArmed: snapshot.aiOverdriveArmed,
    lastPlayerSurgeFull: snapshot.playerSurge >= 100,
    lastBeaconActive: snapshot.beaconActive,
    lastPlayerGuard: snapshot.playerGuard,
    lastAiGuard: snapshot.aiGuard,
    lastWindDirection: Math.sign(
      Math.abs(snapshot.windSpeedX) > 0.25 ? snapshot.windSpeedX : 0,
    ),
    lastFeedMode: snapshot.feedMode,
    lastMatchOver: snapshot.match.phase === 'match_over',
  };
}

/**
 * 纯函数状态推进器：对比前后 HudSnapshot 变化，实时为左右双解说员生成生动滚动台词。
 * 仅在关键事件发生变化时压入带唯一自增 ID 的新条目，驱动前端平滑滚屏动画。
 */
export function advanceCommentaryState(
  prev: CommentaryState,
  nextSnap: HudSnapshot,
): CommentaryState {
  const names = getSafeNames(nextSnap);
  const isTraining = nextSnap.gameMode === 'training';
  const isSurge = nextSnap.ruleVariant === 'surge';
  const m = nextSnap.match;

  let leftFeed = prev.leftFeed;
  let rightFeed = prev.rightFeed;
  let nextId = prev.nextId;

  const pushLeft = (text: string, tone: CommentaryTone = 'normal', tag?: string): void => {
    const res = appendEntry(leftFeed, nextId, text, tone, tag);
    leftFeed = res.feed;
    nextId = res.nextId;
  };

  const pushRight = (text: string, tone: CommentaryTone = 'normal', tag?: string): void => {
    const res = appendEntry(rightFeed, nextId, text, tone, tag);
    rightFeed = res.feed;
    nextId = res.nextId;
  };

  let lastShotCount = prev.lastShotCount;
  let lastRallyMilestone = prev.lastRallyMilestone;
  let lastPointSignature = prev.lastPointSignature;
  let lastServeSignature = prev.lastServeSignature;
  let lastTwoBounce = prev.lastTwoBounce;
  let lastAiArmed = prev.lastAiArmed;
  let lastPlayerSurgeFull = prev.lastPlayerSurgeFull;
  let lastBeaconActive = prev.lastBeaconActive;
  let lastPlayerGuard = prev.lastPlayerGuard;
  let lastAiGuard = prev.lastAiGuard;
  let lastWindDirection = prev.lastWindDirection;
  let lastFeedMode = prev.lastFeedMode;
  let lastMatchOver = prev.lastMatchOver;

  // 若重新开局（挥拍计数清零），重置追踪基准
  if (nextSnap.shotsAttempted < lastShotCount) {
    lastShotCount = nextSnap.shotsAttempted;
    lastRallyMilestone = 0;
    lastPointSignature = '';
    lastServeSignature = '';
  }

  // 1. 比赛结束高光播报
  const isNowMatchOver = !isTraining && m.phase === 'match_over';
  if (isNowMatchOver && !lastMatchOver) {
    lastMatchOver = true;
    const playerWon =
      nextSnap.gameMode === 'trials'
        ? Boolean(nextSnap.trial?.completed)
        : m.matchWinner === 'player';

    if (playerWon) {
      pushLeft(
        `全场比赛结束！恭喜${names.playerName}锁定胜局，全场观众起立欢呼啦！`,
        'victory',
        '获胜',
      );
      pushRight(
        `赛后速评：本场极速 ${nextSnap.stats.maxBallSpeedKmh} km/h、最长 ${nextSnap.bestRally} 拍，完胜对手！`,
        'victory',
        '复盘',
      );
    } else {
      pushLeft(
        `终场哨响！${names.aiName}拿下本局，${names.playerName}打得非常顽强！`,
        'warning',
        '终场',
      );
      pushRight(
        `战术复盘：注意提前就位站稳扩宽甜点绿区，下一局一定能扳回来！`,
        'normal',
        '复盘',
      );
    }
  } else if (!isNowMatchOver) {
    lastMatchOver = false;
  }

  // 2. 训练馆切换发球机球路
  if (isTraining && nextSnap.feedMode !== lastFeedMode) {
    lastFeedMode = nextSnap.feedMode;
    pushLeft(
      `发球机切换至【${FEED_MODE_LABEL[nextSnap.feedMode]}】，准备好迎接新球路！`,
      'normal',
      '换球路',
    );
    const drillTip: Record<FeedMode, string> = {
      drive: '底线来球节奏快，站定脚步迎前平抽最容易命中绿区甜点。',
      dink: '网前柔和球别急着抡大拍，短按右键轻搓落进对方橙区即可。',
      lob: '高球下落时按 Space 跃起再点左键，狠狠打出一记凌空暴扣！',
      heavy: '重炮球来袭！提前按住 E 进入心流慢放，绿区松手就能零伤弹反。',
      mixed: '综合随机球路最考验临场步法，盯紧地面落点圈及时微调站位。',
    };
    pushRight(drillTip[nextSnap.feedMode], 'normal', '要点');
  }

  // 3. 准备发球播报（仅在比分/发球方切换时触发一次）
  if (!isTraining && m.phase === 'serve_ready') {
    const serveSig = `${m.playerScore}-${m.aiScore}-${m.server}-${m.serviceSideLabel}`;
    if (serveSig !== lastServeSignature) {
      lastServeSignature = serveSig;
      lastRallyMilestone = 0;

      const targetScore =
        nextSnap.gameMode === 'trials' && nextSnap.trial?.missionId === 5 ? 5 : 11;
      const isDeuce =
        targetScore === 11 &&
        m.playerScore >= 10 &&
        m.aiScore >= 10 &&
        m.playerScore === m.aiScore;
      const pMatchPt =
        m.playerScore >= targetScore - 1 &&
        m.playerScore - m.aiScore >= (targetScore === 11 ? 1 : 0) &&
        !isDeuce;
      const aMatchPt =
        m.aiScore >= targetScore - 1 &&
        m.aiScore - m.playerScore >= (targetScore === 11 ? 1 : 0) &&
        !isDeuce;

      if (isDeuce) {
        pushLeft(
          `平分 ${m.playerScore}:${m.aiScore}！必须净胜 2 分，气氛拉到顶点！`,
          'hype',
          '平分',
        );
        pushRight('平分拉锯战别冒险打边角，先保稳态绿区把回合拖入己方节奏！', 'warning', '关键');
      } else if (pMatchPt) {
        pushLeft(
          `决胜赛点！${names.playerName} 只要再拿 1 分就赢下比赛！`,
          'victory',
          '赛点',
        );
        pushRight('手握赛点稳扎稳打，发深区对角压迫对手反手最为稳妥。', 'hype', '赛点');
      } else if (aMatchPt) {
        pushLeft(
          `危急时刻！${names.aiName} 拿到赛点，看 ${names.playerName} 能否顶住！`,
          'warning',
          '危机',
        );
        pushRight('对手赛点局！守住中路别轻易丢定力，抓一次甜点反击就能翻盘！', 'warning', '防守');
      } else {
        const serverName = m.server === 'player' ? names.playerName : names.aiName;
        pushLeft(
          `${serverName} 在${m.serviceSideLabel}准备发球，比分 ${m.playerScore}:${m.aiScore}。`,
          'normal',
          '发球',
        );
      }
    }
  }

  // 4. 单球挥拍实时播报（左解说员主讲动作与速度）
  if (nextSnap.shotsAttempted > lastShotCount && nextSnap.lastFeedback) {
    lastShotCount = nextSnap.shotsAttempted;
    const fb = nextSnap.lastFeedback;
    const kmh = Math.round(fb.speedMps * 3.6);
    const shotLabel = SHOT_DISPLAY_NAME[fb.shotType];

    if (fb.shotType === 'overdrive') {
      pushLeft(
        `哇塞！${names.playerName} 发动破界绝技【${names.playerSkill}】，球速飙到 ${kmh} km/h！`,
        'hype',
        '绝技',
      );
      pushRight(
        `满能释放时机漂亮！对手定力护盾承压极大，顺势前压准备补扣！`,
        'hype',
        '进攻',
      );
    } else if (fb.isParry) {
      pushLeft(
        `太神啦！心流完美弹反化解重炮，顺手回出一记 ${kmh} km/h 反杀！`,
        'hype',
        '弹反',
      );
      pushRight('零损耗护盾弹反成功！不仅化解破防危机，还把主动权抢了回来。', 'hype', '反制');
    } else if (fb.isTrickDive) {
      pushLeft(
        `不可思议的鱼跃飞扑！${names.playerName} 极限把远角球救回来啦！`,
        'hype',
        '救险',
      );
      pushRight('救球后快回中路补位，防止对手紧接着放网前短球！', 'warning', '回位');
    } else if (fb.sweetSpotHit || fb.timing === 'PERFECT') {
      pushLeft(
        `啪！精准命中甜点绿区，一记${shotLabel}直奔 ${kmh} km/h！`,
        'hype',
        '甜点',
      );
    } else if (fb.chargeRatio > 0.92) {
      pushLeft(
        `哎呀这拍蓄力稍微过了点，${shotLabel}带了点散射偏移！`,
        'warning',
        '过蓄',
      );
      pushRight('蓄力超过红线容易出界，松手盯紧脚下箭头的翠绿区间更稳！', 'warning', '提示');
    } else if (fb.shotType === 'curve') {
      pushLeft(
        `好刁钻的香蕉侧旋！球在空中划出大弧线拐向边线！`,
        'normal',
        '弧线',
      );
    } else if (fb.shotType === 'smash') {
      pushLeft(
        `高高跃起凌空重扣！${kmh} km/h 砸向对方半场！`,
        'hype',
        '重扣',
      );
    } else if (fb.shotType === 'dink') {
      pushLeft(
        `轻巧的网前放短！小球柔柔地坠向对方厨房区！`,
        'normal',
        '轻吊',
      );
    } else if (fb.shotType === 'lob') {
      pushLeft(`一记越顶高吊挑向深区，逼退网前的${names.aiName}！`, 'normal', '高吊');
    }
  }

  // 5. 多拍拉锯里程碑
  if (nextSnap.rallyCount === 0) {
    lastRallyMilestone = 0;
  } else {
    const milestone =
      nextSnap.rallyCount >= 12
        ? 12
        : nextSnap.rallyCount >= 8
          ? 8
          : nextSnap.rallyCount >= 4
            ? 4
            : 0;
    if (milestone > lastRallyMilestone) {
      lastRallyMilestone = milestone;
      if (milestone === 4) {
        pushLeft(`双方连续对拉 ${nextSnap.rallyCount} 拍，攻防节奏越来越快啦！`, 'normal', '多拍');
      } else if (milestone === 8) {
        pushLeft(`惊人的 ${nextSnap.rallyCount} 拍拉锯战！观众席都要沸腾了！`, 'hype', '拉锯');
        pushRight('多拍消耗下注意体力与稳态，可用短球变节奏打乱对手重心！', 'normal', '节奏');
      } else if (milestone === 12) {
        pushLeft(`超燃 ${nextSnap.rallyCount} 拍神仙对决！谁先眨眼谁就输啦！`, 'hype', '神仙球');
      }
    }
  }

  // 6. 单分结算播报
  if (!isTraining && m.phase === 'point_over' && m.lastPointWinner) {
    const ptSig = `${m.playerScore}-${m.aiScore}-${m.ralliesPlayed}-${m.lastPointWinner}`;
    if (ptSig !== lastPointSignature) {
      lastPointSignature = ptSig;
      const reason = m.lastPointReason ? `（${m.lastPointReason}）` : '';
      if (m.lastPointWinner === 'player') {
        const streakNote =
          nextSnap.stats.currentStreak >= 2
            ? `达成 ${nextSnap.stats.currentStreak} 连击！`
            : '';
        pushLeft(
          `漂亮！${names.playerName} 拿下本分${reason}${streakNote}`,
          'victory',
          '得分',
        );
        if (m.playerScore - m.aiScore >= 3) {
          pushRight(
            `领先 ${m.playerScore - m.aiScore} 分走势大好！继续保持高上台率稳稳压制！`,
            'victory',
            '优势',
          );
        } else {
          pushRight(
            `这一分打得很聪明！目前 ${m.playerScore}:${m.aiScore}，乘胜追击！`,
            'normal',
            '分析',
          );
        }
      } else {
        pushLeft(
          `${names.aiName} 拿下一分${reason}，比分来到 ${m.playerScore}:${m.aiScore}。`,
          'warning',
          '失分',
        );
        if (m.lastPointReason?.includes('厨房')) {
          pushRight('踩进橙色非截击厨房区不能凌空截击，等球落地弹起再回击哦！', 'warning', '规则');
        } else if (m.lastPointReason?.includes('两跳')) {
          pushRight('记住两跳铁律：发球和接发后的前两拍必须先等球落地一次！', 'warning', '规则');
        } else {
          pushRight(
            `别慌，${names.playerName} 调整呼吸，稳住下一发把主动权拿回来！`,
            'normal',
            '调整',
          );
        }
      }
    }
  }

  // 7. 右解说员战术态势播报（两跳、绝技预警、护盾破防、破绽信标、清风）
  if (!isTraining && m.phase === 'in_play' && m.twoBounceStage !== lastTwoBounce) {
    lastTwoBounce = m.twoBounceStage;
    if (m.twoBounceStage === 'await_return_bounce') {
      pushRight('两跳规则提醒：第三拍仍须等球落地弹起，切勿提前截击！', 'normal', '两跳');
    } else if (m.twoBounceStage === 'open_volley') {
      pushRight('已进入自由截击阶段！可以压上网前，但脚别踩进橙色厨房区。', 'normal', '网前');
    }
  } else if (m.phase !== 'in_play') {
    lastTwoBounce = m.twoBounceStage;
  }

  if (isSurge) {
    if (nextSnap.aiOverdriveArmed && !lastAiArmed) {
      pushRight(
        `高能警报！${names.aiName}【${names.aiSkill}】已上膛！准备按住 E 心流弹反！`,
        'warning',
        '预警',
      );
    }
    lastAiArmed = nextSnap.aiOverdriveArmed;

    const pFull = nextSnap.playerSurge >= 100;
    if (pFull && !lastPlayerSurgeFull && !nextSnap.playerOverdriveArmed) {
      pushRight(
        `聚能槽 100% 满格！随时按 F 上膛释放【${names.playerSkill}】！`,
        'hype',
        '就绪',
      );
    }
    lastPlayerSurgeFull = pFull;

    if (nextSnap.playerGuard === 1 && lastPlayerGuard > 1) {
      pushRight(
        `定力护盾只剩 1 格！千万别硬扛重球，用 E 心流弹反保盾！`,
        'warning',
        '危险',
      );
    }
    lastPlayerGuard = nextSnap.playerGuard;

    if (nextSnap.aiGuard === 1 && lastAiGuard > 1) {
      pushRight(
        `${names.aiName} 护盾仅剩 1 格！一记跳扣或绝技就能直接破防得分！`,
        'hype',
        '破防',
      );
    }
    lastAiGuard = nextSnap.aiGuard;
  }

  if (nextSnap.beaconActive && !lastBeaconActive) {
    pushRight('金色破绽信标出现！冲进光圈按 Space+左键打出暴击重扣！', 'hype', '信标');
  }
  lastBeaconActive = nextSnap.beaconActive;

  const windDir = Math.sign(
    Math.abs(nextSnap.windSpeedX) > 0.25 ? nextSnap.windSpeedX : 0,
  );
  if (windDir !== 0 && windDir !== lastWindDirection && m.phase === 'in_play') {
    const dirTxt = windDir > 0 ? '向右' : '向左';
    pushRight(
      `庭院起风啦（${dirTxt} ${Math.abs(nextSnap.windSpeedX).toFixed(1)}m/s），高吊和侧旋记得逆风微调准星！`,
      'normal',
      '风向',
    );
  }
  lastWindDirection = windDir;

  return {
    leftFeed,
    rightFeed,
    nextId,
    lastShotCount,
    lastRallyMilestone,
    lastPointSignature,
    lastServeSignature,
    lastTwoBounce,
    lastAiArmed,
    lastPlayerSurgeFull,
    lastBeaconActive,
    lastPlayerGuard,
    lastAiGuard,
    lastWindDirection,
    lastFeedMode,
    lastMatchOver,
  };
}
