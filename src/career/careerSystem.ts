import { ARENA_THEME_IDS } from '../config/arenaConfig';
import {
  CHARACTER_IDS,
  DEFAULT_PLAYER_CHAR_ID,
  normalizeLegacyCharacterId,
} from '../config/rosterConfig';
import {
  ArenaThemeId,
  CharacterId,
  GameMode,
  HudSnapshot,
  RuleVariant,
} from '../types/gameTypes';

export type MatchGrade = 'SSS' | 'SS' | 'S' | 'A' | 'B';

export type RankTierId = 'rookie' | 'rising' | 'ace' | 'master' | 'legend';

export interface RankTierInfo {
  id: RankTierId;
  name: string;
  enName: string;
  minXp: number;
  primaryHex: string;
  accentHex: string;
}

export const RANK_TIERS: RankTierInfo[] = [
  {
    id: 'rookie',
    name: '新秀拍手',
    enName: '初阶新秀',
    minXp: 0,
    primaryHex: '#0F1B35',
    accentHex: '#00D1FF',
  },
  {
    id: 'rising',
    name: '破界新星',
    enName: '进阶新星',
    minXp: 320,
    primaryHex: '#00C968',
    accentHex: '#C4FF0E',
  },
  {
    id: 'ace',
    name: '霓虹王牌',
    enName: '赛区王牌',
    minXp: 850,
    primaryHex: '#0066FF',
    accentHex: '#00D1FF',
  },
  {
    id: 'master',
    name: '宗师拍神',
    enName: '殿堂宗师',
    minXp: 1650,
    primaryHex: '#7B2FFF',
    accentHex: '#FF2A85',
  },
  {
    id: 'legend',
    name: '破界传奇',
    enName: '巅峰传奇',
    minXp: 2800,
    primaryHex: '#FFBE00',
    accentHex: '#FF2E54',
  },
];

export type AchievementRarity = 'rare' | 'epic' | 'legendary';

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  rewardTitle: string;
  xpBonus: number;
  rarity: AchievementRarity;
}

export const ACHIEVEMENT_DEFS: AchievementDefinition[] = [
  {
    id: 'first_match',
    title: '初踏赛场',
    description: '完成首场正式竞技比赛或战术试炼挑战',
    rewardTitle: '初鸣球手',
    xpBonus: 50,
    rarity: 'rare',
  },
  {
    id: 'first_win',
    title: '破界首胜',
    description: '赢得生涯第一场竞技对决胜利',
    rewardTitle: '破界先锋',
    xpBonus: 80,
    rarity: 'rare',
  },
  {
    id: 'shutout_win',
    title: '零封铁壁',
    description: '在世界巡回赛或破界大师杯中以零失分（对手 0 分）完胜整局',
    rewardTitle: '不败金身',
    xpBonus: 180,
    rarity: 'legendary',
  },
  {
    id: 'hard_victor',
    title: '强敌克星',
    description: '在【困难】对抗强度下击败对手赢下整局',
    rewardTitle: '高压猎手',
    xpBonus: 150,
    rarity: 'epic',
  },
  {
    id: 'speed_85',
    title: '音速轰击',
    description: '单局打出最高球速达到 85 km/h 以上的重炮击球',
    rewardTitle: '超音速重炮',
    xpBonus: 100,
    rarity: 'rare',
  },
  {
    id: 'rally_12',
    title: '多拍大师',
    description: '在单回合交锋中连续对拉达到 12 拍或以上',
    rewardTitle: '太极粘球手',
    xpBonus: 110,
    rarity: 'epic',
  },
  {
    id: 'overdrive_slayer',
    title: '超频觉醒',
    description: '单场比赛通过「破界绝技」直接斩获至少 2 分制胜分',
    rewardTitle: '超频主宰',
    xpBonus: 120,
    rarity: 'epic',
  },
  {
    id: 'curve_artist',
    title: '弧线魔术师',
    description: '单场比赛通过「香蕉侧旋」直接斩获至少 2 分制胜分',
    rewardTitle: '诡道弧光',
    xpBonus: 110,
    rarity: 'rare',
  },
  {
    id: 'smash_king',
    title: '苍穹制霸',
    description: '单场比赛通过「凌空重扣」直接斩获至少 3 分制胜分',
    rewardTitle: '禁区空霸',
    xpBonus: 130,
    rarity: 'epic',
  },
  {
    id: 'precision_sniper',
    title: '甜点狙击手',
    description: '单场挥拍不少于 8 次且有效上台率达到 85% 以上',
    rewardTitle: '绿区甜点师',
    xpBonus: 120,
    rarity: 'epic',
  },
  {
    id: 'grade_sss',
    title: '无瑕神迹',
    description: '在任意竞技对局或试炼结算中斩获最高【SSS】评级',
    rewardTitle: '无瑕拍神',
    xpBonus: 200,
    rarity: 'legendary',
  },
  {
    id: 'cup_finalist',
    title: '王座叩门',
    description: '在「破界大师杯」连闯三关机甲 BOSS 晋级总决赛，直面曜星·V型',
    rewardTitle: '王座挑战者',
    xpBonus: 140,
    rarity: 'epic',
  },
  {
    id: 'cup_champion',
    title: '破界总冠军',
    description: '击败终极机甲 BOSS「曜星·V型」，全胜夺得破界大师杯总冠军金杯',
    rewardTitle: '大师杯总冠军',
    xpBonus: 280,
    rarity: 'legendary',
  },
  {
    id: 'dual_crown',
    title: '双星加冕',
    description: '使用至少 2 位不同的全明星选手夺得破界大师杯或世界巡回赛总冠军',
    rewardTitle: '全能双冠王',
    xpBonus: 260,
    rarity: 'legendary',
  },
  {
    id: 'trial_first',
    title: '试炼破壁',
    description: '成功通关「试炼与训练」任意一层专项试炼挑战',
    rewardTitle: '试炼破壁者',
    xpBonus: 90,
    rarity: 'rare',
  },
  {
    id: 'trial_all_clear',
    title: '五层镇塔',
    description: '通关「试炼与训练」全部 5 层专项试炼挑战（含小辣椒抢五决战）',
    rewardTitle: '镇塔宗师',
    xpBonus: 260,
    rarity: 'legendary',
  },
  {
    id: 'trial_12_stars',
    title: '星耀满贯',
    description: '在「试炼与训练」累计点亮 12 颗或以上试炼之星',
    rewardTitle: '满星战术家',
    xpBonus: 220,
    rarity: 'legendary',
  },
  {
    id: 'roster_explorer',
    title: '全明星召集',
    description: '累计使用至少 5 位不同的全明星选手完成正式比赛',
    rewardTitle: '全明星领队',
    xpBonus: 150,
    rarity: 'epic',
  },
];

export interface CharacterCareerUsage {
  matches: number;
  wins: number;
  cupCrowns: number;
}

export interface MatchHistoryEntry {
  id: string;
  timestamp: number;
  mode: GameMode;
  ruleVariant: RuleVariant;
  arena: ArenaThemeId;
  playerCharId: CharacterId;
  aiCharId: CharacterId;
  playerScore: number;
  aiScore: number;
  won: boolean;
  grade: MatchGrade;
  xpEarned: number;
}

export interface CareerProfile {
  playerName: string;
  avatarCharId: CharacterId;
  equippedTitle: string;
  unlockedTitles: string[];
  totalXp: number;
  matchesPlayed: number;
  matchesWon: number;
  cupChampionships: number;
  worldTourChampionships?: number;
  bestSpeedKmh: number;
  longestRally: number;
  totalWinners: number;
  totalOverdriveWinners: number;
  /** 试炼塔各层最高星级 (1~5 -> 0~3) */
  trialStars: Record<number, number>;
  /** 各角色出战与夺冠履历 */
  characterUsage: Record<CharacterId, CharacterCareerUsage>;
  /** 已解锁成就 ID -> 解锁时间戳 */
  unlockedAchievements: Record<string, number>;
  /** 最近 12 场战绩记录 */
  recentMatches: MatchHistoryEntry[];
  /** 是否已完成首次新手引导提示 */
  tutorialSeen: boolean;
}

export type TouchControlsMode = 'auto' | 'on' | 'off';

export interface UserSettingsProfile {
  masterVolume: number;
  bgmEnabled: boolean;
  bgmVolume: number;
  uiSfxEnabled: boolean;
  cameraShakeEnabled: boolean;
  showAnnouncementCallouts: boolean;
  touchControlsMode?: TouchControlsMode;
}

export interface LevelProgressInfo {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPct: number;
  rank: RankTierInfo;
  nextRank: RankTierInfo | null;
}

export interface XpBreakdownItem {
  label: string;
  amount: number;
}

export interface MatchSettlementOutcome {
  updatedProfile: CareerProfile;
  grade: MatchGrade;
  xpGained: number;
  xpBreakdown: XpBreakdownItem[];
  prevLevelInfo: LevelProgressInfo;
  nextLevelInfo: LevelProgressInfo;
  leveledUp: boolean;
  rankPromoted: boolean;
  trialStarsEarned: number;
  isNewTrialStarRecord: boolean;
  newlyUnlockedAchievements: AchievementDefinition[];
}

const CAREER_STORAGE_KEY = 'paddle_shift_career_v2';
const SETTINGS_STORAGE_KEY = 'paddle_shift_settings_v1';

export function createEmptyCharacterUsage(): Record<
  CharacterId,
  CharacterCareerUsage
> {
  const map = {} as Record<CharacterId, CharacterCareerUsage>;
  for (const cid of CHARACTER_IDS) {
    map[cid] = { matches: 0, wins: 0, cupCrowns: 0 };
  }
  return map;
}

export function createDefaultCareerProfile(): CareerProfile {
  return {
    playerName: '破界挑战者',
    avatarCharId: DEFAULT_PLAYER_CHAR_ID,
    equippedTitle: '新锐破界者',
    unlockedTitles: ['新锐破界者'],
    totalXp: 0,
    matchesPlayed: 0,
    matchesWon: 0,
    cupChampionships: 0,
    worldTourChampionships: 0,
    bestSpeedKmh: 0,
    longestRally: 0,
    totalWinners: 0,
    totalOverdriveWinners: 0,
    trialStars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    characterUsage: createEmptyCharacterUsage(),
    unlockedAchievements: {},
    recentMatches: [],
    tutorialSeen: false,
  };
}

export function createDefaultUserSettings(): UserSettingsProfile {
  return {
    masterVolume: 0.78,
    bgmEnabled: true,
    bgmVolume: 0.42,
    uiSfxEnabled: true,
    cameraShakeEnabled: true,
    showAnnouncementCallouts: true,
    touchControlsMode: 'auto',
  };
}

/** 根据总经验计算当前等级、当前级进度与竞技段位 */
export function computeLevelInfo(totalXp: number): LevelProgressInfo {
  const safeXp = Math.max(0, Math.floor(totalXp));
  let level = 1;
  let remaining = safeXp;
  let needed = 180;

  while (remaining >= needed && level < 99) {
    remaining -= needed;
    level += 1;
    needed = 180 + (level - 1) * 45;
  }

  let rank = RANK_TIERS[0];
  let nextRank: RankTierInfo | null = null;
  for (let i = 0; i < RANK_TIERS.length; i++) {
    if (safeXp >= RANK_TIERS[i].minXp) {
      rank = RANK_TIERS[i];
      nextRank = RANK_TIERS[i + 1] ?? null;
    }
  }

  const progressPct = Math.min(100, Math.round((remaining / needed) * 100));
  return {
    level,
    currentLevelXp: remaining,
    nextLevelXp: needed,
    progressPct,
    rank,
    nextRank,
  };
}

export function getTotalTrialStars(profile: CareerProfile): number {
  return [1, 2, 3, 4, 5].reduce(
    (sum, id) => sum + Math.max(0, Math.min(3, profile.trialStars[id] ?? 0)),
    0,
  );
}

/** 评估本场竞技表现评级 (SSS ~ B) */
export function evaluateMatchGrade(snapshot: HudSnapshot): MatchGrade {
  const m = snapshot.match;
  const playerWon =
    snapshot.gameMode === 'trials'
      ? Boolean(snapshot.trial?.completed)
      : m.matchWinner === 'player';

  const totalWinners = Object.values(snapshot.stats.winnersByShot).reduce(
    (a, b) => a + b,
    0,
  );
  const accuracy =
    snapshot.shotsAttempted > 0
      ? snapshot.shotsInCourt / snapshot.shotsAttempted
      : 0.7;
  const margin = m.playerScore - m.aiScore;

  let score = playerWon ? 68 : 34;
  score += Math.max(-12, Math.min(20, margin * 2.2));
  score += Math.round(accuracy * 16);
  score += Math.min(12, totalWinners * 2);
  score -= Math.min(14, snapshot.stats.playerUnforcedErrors * 2.5);
  if (snapshot.difficulty === 'hard' && playerWon) score += 6;

  if (playerWon && score >= 96) return 'SSS';
  if (playerWon && score >= 86) return 'SS';
  if (score >= 72) return 'S';
  if (score >= 52) return 'A';
  return 'B';
}

/** 评估战术试炼塔单层星级 (0 ~ 3 星) */
export function evaluateTrialStars(snapshot: HudSnapshot): number {
  const trial = snapshot.trial;
  if (!trial || !trial.completed) return 0;

  let stars = 1; // 1星：达成核心试炼目标
  const aiScore = snapshot.match.aiScore;
  const accuracy =
    snapshot.shotsAttempted > 0
      ? snapshot.shotsInCourt / snapshot.shotsAttempted
      : 1;
  const totalWinners = Object.values(snapshot.stats.winnersByShot).reduce(
    (a, b) => a + b,
    0,
  );

  // 2星：失分不超过 2 分 或 有效上台率 >= 75%
  if (aiScore <= 2 || accuracy >= 0.75) {
    stars = 2;
  }
  // 3星：完美控场（零失分 或 失分<=1且有效上台率>=82% 或 直接制胜>=3且非受迫失误<=1）
  if (
    aiScore === 0 ||
    (aiScore <= 1 && accuracy >= 0.82) ||
    (totalWinners >= 3 && snapshot.stats.playerUnforcedErrors <= 1)
  ) {
    stars = 3;
  }
  return stars;
}

/**
 * 纯函数：在整局比赛（1V1 / 大师杯单轮 / 试炼塔单层）结束时结算经验、星级、成就与战绩。
 */
export function settleMatchCareer(
  prev: CareerProfile,
  snapshot: HudSnapshot,
  nowMs = Date.now(),
): MatchSettlementOutcome {
  const next: CareerProfile = {
    ...prev,
    unlockedTitles: [...prev.unlockedTitles],
    trialStars: { ...prev.trialStars },
    characterUsage: { ...prev.characterUsage },
    unlockedAchievements: { ...prev.unlockedAchievements },
    recentMatches: [...prev.recentMatches],
  };
  for (const cid of CHARACTER_IDS) {
    next.characterUsage[cid] = {
      ...(prev.characterUsage[cid] ?? { matches: 0, wins: 0, cupCrowns: 0 }),
    };
  }

  const prevLevelInfo = computeLevelInfo(prev.totalXp);
  const m = snapshot.match;
  const playerWon =
    snapshot.gameMode === 'trials'
      ? Boolean(snapshot.trial?.completed)
      : m.matchWinner === 'player';

  const grade = evaluateMatchGrade(snapshot);
  const totalWinners = Object.values(snapshot.stats.winnersByShot).reduce(
    (a, b) => a + b,
    0,
  );
  const overdriveWinners = snapshot.stats.winnersByShot.overdrive ?? 0;

  // 1. 组装本局经验明细
  const xpBreakdown: XpBreakdownItem[] = [
    {
      label: playerWon ? '对局胜利嘉奖' : '竞技完赛历练',
      amount: playerWon ? 110 : 45,
    },
  ];

  if (totalWinners > 0) {
    xpBreakdown.push({
      label: `直接制胜球 (${totalWinners})`,
      amount: Math.min(90, totalWinners * 10),
    });
  }

  if (snapshot.difficulty === 'hard' && playerWon) {
    xpBreakdown.push({ label: '困难高压对抗加成', amount: 55 });
  } else if (snapshot.difficulty === 'normal' && playerWon) {
    xpBreakdown.push({ label: '标准战术博弈加成', amount: 25 });
  }

  if (grade === 'SSS') {
    xpBreakdown.push({ label: 'SSS 无瑕评级礼遇', amount: 65 });
  } else if (grade === 'SS') {
    xpBreakdown.push({ label: 'SS 卓越评级礼遇', amount: 35 });
  }

  // 2. 模式专属更新（大师杯 / 试炼塔）
  let trialStarsEarned = 0;
  let isNewTrialStarRecord = false;

  if (snapshot.gameMode === 'trials' && snapshot.trial) {
    trialStarsEarned = evaluateTrialStars(snapshot);
    const mid = snapshot.trial.missionId;
    const oldStars = next.trialStars[mid] ?? 0;
    if (trialStarsEarned > oldStars) {
      isNewTrialStarRecord = true;
      const starDiff = trialStarsEarned - oldStars;
      next.trialStars[mid] = trialStarsEarned;
      xpBreakdown.push({
        label: `试炼塔新星突破 (+${starDiff}★)`,
        amount: starDiff * 45,
      });
    }
  }

  const safePlayerCharId = normalizeLegacyCharacterId(
    snapshot.playerCharId,
    true,
  );
  const safeAiCharId = normalizeLegacyCharacterId(snapshot.aiCharId, false);

  const wonChampionshipNow =
    snapshot.gameMode === 'tournament' &&
    snapshot.tournament.championWon &&
    playerWon;
  const wonWorldTourNow =
    snapshot.gameMode === 'world_tour' &&
    snapshot.tournament.championWon &&
    playerWon;

  if (wonChampionshipNow) {
    next.cupChampionships += 1;
    next.characterUsage[safePlayerCharId].cupCrowns += 1;
    xpBreakdown.push({ label: '破界大师杯总冠军加冕', amount: 220 });
  } else if (snapshot.gameMode === 'tournament' && playerWon) {
    xpBreakdown.push({
      label: `破界大师杯第 ${snapshot.tournament.currentRound + 1} 轮晋级`,
      amount: 50,
    });
  } else if (wonWorldTourNow) {
    next.worldTourChampionships = (next.worldTourChampionships ?? 0) + 1;
    next.characterUsage[safePlayerCharId].cupCrowns += 1;
    xpBreakdown.push({ label: '世界巡回赛总冠军加冕', amount: 200 });
  } else if (snapshot.gameMode === 'world_tour' && playerWon) {
    xpBreakdown.push({
      label: `世界巡回赛第 ${snapshot.tournament.currentRound + 1} 站晋级`,
      amount: 45,
    });
  }

  // 3. 累计生涯统计
  next.matchesPlayed += 1;
  if (playerWon) next.matchesWon += 1;
  next.bestSpeedKmh = Math.max(
    next.bestSpeedKmh,
    snapshot.stats.maxBallSpeedKmh,
  );
  next.longestRally = Math.max(next.longestRally, snapshot.bestRally);
  next.totalWinners += totalWinners;
  next.totalOverdriveWinners += overdriveWinners;

  const pUsage = next.characterUsage[safePlayerCharId];
  pUsage.matches += 1;
  if (playerWon) pUsage.wins += 1;

  // 4. 校验 18 项荣誉成就解锁
  const newlyUnlockedAchievements: AchievementDefinition[] = [];
  const tryUnlock = (id: string, condition: boolean): void => {
    if (!condition || next.unlockedAchievements[id]) return;
    const def = ACHIEVEMENT_DEFS.find((a) => a.id === id);
    if (!def) return;
    next.unlockedAchievements[id] = nowMs;
    if (!next.unlockedTitles.includes(def.rewardTitle)) {
      next.unlockedTitles.push(def.rewardTitle);
    }
    newlyUnlockedAchievements.push(def);
  };

  const accuracy =
    snapshot.shotsAttempted > 0
      ? snapshot.shotsInCourt / snapshot.shotsAttempted
      : 0;
  const distinctCharsPlayed = CHARACTER_IDS.filter(
    (cid) => next.characterUsage[cid].matches > 0,
  ).length;
  const distinctCupCrownChars = CHARACTER_IDS.filter(
    (cid) => next.characterUsage[cid].cupCrowns > 0,
  ).length;
  const allTrialsCleared = [1, 2, 3, 4, 5].every(
    (id) => (next.trialStars[id] ?? 0) >= 1,
  );
  const totalStarsNow = getTotalTrialStars(next);

  tryUnlock('first_match', next.matchesPlayed >= 1);
  tryUnlock('first_win', playerWon);
  tryUnlock(
    'shutout_win',
    snapshot.gameMode !== 'trials' &&
      playerWon &&
      m.playerScore >= 5 &&
      m.aiScore === 0,
  );
  tryUnlock('hard_victor', playerWon && snapshot.difficulty === 'hard');
  tryUnlock('speed_85', snapshot.stats.maxBallSpeedKmh >= 85);
  tryUnlock('rally_12', snapshot.bestRally >= 12);
  tryUnlock('overdrive_slayer', overdriveWinners >= 2);
  tryUnlock('curve_artist', (snapshot.stats.winnersByShot.curve ?? 0) >= 2);
  tryUnlock('smash_king', (snapshot.stats.winnersByShot.smash ?? 0) >= 3);
  tryUnlock(
    'precision_sniper',
    snapshot.shotsAttempted >= 8 && accuracy >= 0.85,
  );
  tryUnlock('grade_sss', grade === 'SSS');
  tryUnlock(
    'cup_finalist',
    snapshot.gameMode === 'tournament' &&
      ((snapshot.tournament.currentRound >= 2 && playerWon) ||
        snapshot.tournament.currentRound >= 3),
  );
  tryUnlock('cup_champion', wonChampionshipNow);
  tryUnlock('dual_crown', distinctCupCrownChars >= 2);
  tryUnlock(
    'trial_first',
    snapshot.gameMode === 'trials' && Boolean(snapshot.trial?.completed),
  );
  tryUnlock('trial_all_clear', allTrialsCleared);
  tryUnlock('trial_12_stars', totalStarsNow >= 12);
  tryUnlock('roster_explorer', distinctCharsPlayed >= 5);

  if (newlyUnlockedAchievements.length > 0) {
    const achXp = newlyUnlockedAchievements.reduce(
      (s, a) => s + a.xpBonus,
      0,
    );
    xpBreakdown.push({
      label: `新解锁成就勋章 (${newlyUnlockedAchievements.length})`,
      amount: achXp,
    });
  }

  const xpGained = xpBreakdown.reduce((s, item) => s + item.amount, 0);
  next.totalXp += xpGained;

  const historyItem: MatchHistoryEntry = {
    id: `m_${nowMs}_${next.matchesPlayed}`,
    timestamp: nowMs,
    mode: snapshot.gameMode,
    ruleVariant: snapshot.ruleVariant,
    arena: snapshot.arenaTheme,
    playerCharId: safePlayerCharId,
    aiCharId: safeAiCharId,
    playerScore: m.playerScore,
    aiScore: m.aiScore,
    won: playerWon,
    grade,
    xpEarned: xpGained,
  };
  next.recentMatches = [historyItem, ...next.recentMatches].slice(0, 12);

  const nextLevelInfo = computeLevelInfo(next.totalXp);

  return {
    updatedProfile: next,
    grade,
    xpGained,
    xpBreakdown,
    prevLevelInfo,
    nextLevelInfo,
    leveledUp: nextLevelInfo.level > prevLevelInfo.level,
    rankPromoted: nextLevelInfo.rank.id !== prevLevelInfo.rank.id,
    trialStarsEarned,
    isNewTrialStarRecord,
    newlyUnlockedAchievements,
  };
}

export function loadCareerProfile(): CareerProfile {
  const fallback = createDefaultCareerProfile();
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(CAREER_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<CareerProfile>;
    const usage = createEmptyCharacterUsage();
    if (parsed.characterUsage && typeof parsed.characterUsage === 'object') {
      for (const [rawKey, rawVal] of Object.entries(
        parsed.characterUsage as Record<string, Partial<CharacterCareerUsage>>,
      )) {
        if (!rawVal || typeof rawVal !== 'object') continue;
        const migratedId = normalizeLegacyCharacterId(rawKey, false);
        usage[migratedId] = {
          matches: usage[migratedId].matches + (Math.max(0, Number(rawVal.matches) || 0)),
          wins: usage[migratedId].wins + (Math.max(0, Number(rawVal.wins) || 0)),
          cupCrowns:
            usage[migratedId].cupCrowns + (Math.max(0, Number(rawVal.cupCrowns) || 0)),
        };
      }
    }
    const avatarCharId = normalizeLegacyCharacterId(
      parsed.avatarCharId ?? fallback.avatarCharId,
      true,
    );
    const unlockedTitles = Array.isArray(parsed.unlockedTitles)
      ? Array.from(new Set(['新锐破界者', ...parsed.unlockedTitles]))
      : fallback.unlockedTitles;

    return {
      ...fallback,
      ...parsed,
      avatarCharId,
      unlockedTitles,
      equippedTitle:
        parsed.equippedTitle && unlockedTitles.includes(parsed.equippedTitle)
          ? parsed.equippedTitle
          : unlockedTitles[0],
      totalXp: Math.max(0, Number(parsed.totalXp) || 0),
      matchesPlayed: Math.max(0, Number(parsed.matchesPlayed) || 0),
      matchesWon: Math.max(0, Number(parsed.matchesWon) || 0),
      cupChampionships: Math.max(0, Number(parsed.cupChampionships) || 0),
      worldTourChampionships: Math.max(
        0,
        Number(parsed.worldTourChampionships) || 0,
      ),
      bestSpeedKmh: Math.max(0, Number(parsed.bestSpeedKmh) || 0),
      longestRally: Math.max(0, Number(parsed.longestRally) || 0),
      totalWinners: Math.max(0, Number(parsed.totalWinners) || 0),
      totalOverdriveWinners: Math.max(
        0,
        Number(parsed.totalOverdriveWinners) || 0,
      ),
      trialStars: {
        ...fallback.trialStars,
        ...(parsed.trialStars ?? {}),
      },
      characterUsage: usage,
      unlockedAchievements:
        parsed.unlockedAchievements &&
        typeof parsed.unlockedAchievements === 'object'
          ? parsed.unlockedAchievements
          : {},
      recentMatches: Array.isArray(parsed.recentMatches)
        ? parsed.recentMatches
            .filter((entry): entry is MatchHistoryEntry => {
              if (!entry || typeof entry !== 'object') return false;
              const rec = entry as Partial<MatchHistoryEntry>;
              const validModes: GameMode[] = [
                'tournament',
                'world_tour',
                'online_pvp',
                'trials',
                'training',
                'match',
              ];
              const validGrades: MatchGrade[] = ['SSS', 'SS', 'S', 'A', 'B'];
              return (
                typeof rec.id === 'string' &&
                rec.id.length > 0 &&
                typeof rec.playerCharId === 'string' &&
                rec.playerCharId.length > 0 &&
                typeof rec.aiCharId === 'string' &&
                rec.aiCharId.length > 0 &&
                Boolean(rec.arena && ARENA_THEME_IDS.includes(rec.arena)) &&
                Boolean(rec.mode && validModes.includes(rec.mode)) &&
                Boolean(rec.grade && validGrades.includes(rec.grade)) &&
                Number.isFinite(rec.playerScore) &&
                Number.isFinite(rec.aiScore)
              );
            })
            .map((entry): MatchHistoryEntry => ({
              ...entry,
              playerCharId: normalizeLegacyCharacterId(entry.playerCharId, true),
              aiCharId: normalizeLegacyCharacterId(entry.aiCharId, false),
              timestamp: Number(entry.timestamp) || Date.now(),
              ruleVariant: entry.ruleVariant === 'classic' ? 'classic' : 'surge',
              playerScore: Math.max(0, Math.round(Number(entry.playerScore) || 0)),
              aiScore: Math.max(0, Math.round(Number(entry.aiScore) || 0)),
              won: Boolean(entry.won),
              xpEarned: Math.max(0, Math.round(Number(entry.xpEarned) || 0)),
            }))
            .slice(0, 12)
        : [],
      tutorialSeen: Boolean(parsed.tutorialSeen),
    };
  } catch {
    return fallback;
  }
}

export function saveCareerProfile(profile: CareerProfile): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CAREER_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // 忽略无痕模式或配额受限错误
  }
}

export function resetCareerProfile(): CareerProfile {
  const fresh = createDefaultCareerProfile();
  saveCareerProfile(fresh);
  return fresh;
}

export function loadUserSettings(): UserSettingsProfile {
  const fallback = createDefaultUserSettings();
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<UserSettingsProfile>;
    return {
      masterVolume:
        typeof parsed.masterVolume === 'number'
          ? Math.max(0, Math.min(1, parsed.masterVolume))
          : fallback.masterVolume,
      bgmEnabled:
        typeof parsed.bgmEnabled === 'boolean'
          ? parsed.bgmEnabled
          : fallback.bgmEnabled,
      bgmVolume:
        typeof parsed.bgmVolume === 'number'
          ? Math.max(0, Math.min(1, parsed.bgmVolume))
          : fallback.bgmVolume,
      uiSfxEnabled:
        typeof parsed.uiSfxEnabled === 'boolean'
          ? parsed.uiSfxEnabled
          : fallback.uiSfxEnabled,
      cameraShakeEnabled:
        typeof parsed.cameraShakeEnabled === 'boolean'
          ? parsed.cameraShakeEnabled
          : fallback.cameraShakeEnabled,
      showAnnouncementCallouts:
        typeof parsed.showAnnouncementCallouts === 'boolean'
          ? parsed.showAnnouncementCallouts
          : fallback.showAnnouncementCallouts,
      touchControlsMode:
        parsed.touchControlsMode === 'auto' ||
        parsed.touchControlsMode === 'on' ||
        parsed.touchControlsMode === 'off'
          ? parsed.touchControlsMode
          : fallback.touchControlsMode,
    };
  } catch {
    return fallback;
  }
}

export function saveUserSettings(settings: UserSettingsProfile): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // 忽略配额限制
  }
}
