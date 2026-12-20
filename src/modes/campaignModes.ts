import {
  ArenaThemeId,
  CampaignKind,
  CharacterId,
  CorePaddleId,
  ShotType,
  TournamentRoundInfo,
  TournamentSnapshot,
  TrialMissionSnapshot,
} from '../types/gameTypes';
import { DifficultyLevel } from '../config/difficultyConfig';
import {
  DEFAULT_PLAYER_CHAR_ID,
  getCharacterProfile,
  getSafeTourOpponent,
} from '../config/rosterConfig';

/**
 * 破界大师杯（4轮超频特殊技能晋级赛）：
 * 固定对手不可自选，4 台专属科幻悬浮机甲 BOSS 依次镇守 4 座独立体育馆！
 */
export const GRAND_PRIX_TEMPLATE: Omit<TournamentRoundInfo, 'completed'>[] = [
  {
    roundIndex: 0,
    roundTitle: '八强赛 · 星际磁浮热身',
    opponentCharId: 'bot_bobo',
    opponentPaddleId: 'cloud_core',
    arenaId: 'sunshine_coast',
    difficulty: 'easy',
  },
  {
    roundIndex: 1,
    roundTitle: '四强赛 · 竹庭翠翼疾风',
    opponentCharId: 'bot_papa',
    opponentPaddleId: 'bubble_jet',
    arenaId: 'bamboo_courtyard',
    difficulty: 'normal',
  },
  {
    roundIndex: 2,
    roundTitle: '半决赛 · 炽阳星穹场',
    opponentCharId: 'bot_dudu',
    opponentPaddleId: 'star_clock',
    arenaId: 'crimson_arena',
    difficulty: 'normal',
  },
  {
    roundIndex: 3,
    roundTitle: '总决赛 · 曜星机甲王座',
    opponentCharId: 'bot_kaka',
    opponentPaddleId: 'crown_hammer',
    arenaId: 'cyber_rooftop',
    difficulty: 'hard',
  },
];

/**
 * 世界巡回赛（4站纯粹标准匹克球巡回赛）：
 * ruleVariant = 'classic'，无特殊技能、无场地机关、4 站依次造访 4 座独立体育馆、绝无机器人角色！
 */
export const WORLD_TOUR_TEMPLATE: Omit<TournamentRoundInfo, 'completed'>[] = [
  {
    roundIndex: 0,
    roundTitle: '阳光海滨公开站',
    opponentCharId: 'baobao',
    opponentPaddleId: 'shell_wave',
    arenaId: 'sunshine_coast',
    difficulty: 'easy',
  },
  {
    roundIndex: 1,
    roundTitle: '竹韵庭院邀请站',
    opponentCharId: 'mantou',
    opponentPaddleId: 'bamboo_jade',
    arenaId: 'bamboo_courtyard',
    difficulty: 'normal',
  },
  {
    roundIndex: 2,
    roundTitle: '炽阳红土大满贯站',
    opponentCharId: 'huohuo',
    opponentPaddleId: 'flame_pop',
    arenaId: 'crimson_arena',
    difficulty: 'normal',
  },
  {
    roundIndex: 3,
    roundTitle: '星霓穹顶总决赛站',
    opponentCharId: 'keke',
    opponentPaddleId: 'berry_spark',
    arenaId: 'cyber_rooftop',
    difficulty: 'hard',
  },
];

/** 构建破界大师杯完整 4 轮赛程 */
export function buildMastersRounds(): TournamentRoundInfo[] {
  return GRAND_PRIX_TEMPLATE.map((r) => ({ ...r, completed: false }));
}

/**
 * 构建世界巡回赛 4 站赛程：
 * 自动通过 getSafeTourOpponent 避开机器人并与玩家所选全明星去重（且 4 站对手互不重复）。
 */
export function buildWorldTourRounds(
  playerCharId: CharacterId = DEFAULT_PLAYER_CHAR_ID,
): TournamentRoundInfo[] {
  const used: CharacterId[] = [];
  const preferredPool = WORLD_TOUR_TEMPLATE.map((r) => r.opponentCharId);
  return WORLD_TOUR_TEMPLATE.map((r, idx) => {
    // 保留后续尚未出场的首选对手不被提前占用，优先从其余未上场全明星（如 momo / tangyuan）替补
    const futurePreferred = preferredPool.slice(idx + 1);
    const safeOpp = getSafeTourOpponent(
      playerCharId,
      r.opponentCharId,
      [...used, ...futurePreferred],
    );
    used.push(safeOpp);
    const oppProf = getCharacterProfile(safeOpp);
    return {
      ...r,
      opponentCharId: safeOpp,
      opponentPaddleId: oppProf.signaturePaddleId,
      completed: false,
    };
  });
}

/**
 * 巡回淘汰赛统一状态管理器（支持「破界大师杯 masters」与「世界巡回赛 world_tour」双赛种）
 */
export class TournamentManager {
  private active = false;
  private campaignKind: CampaignKind = 'masters';
  private currentRound = 0;
  private championWon = false;
  private eliminated = false;
  private rounds: TournamentRoundInfo[] = buildMastersRounds();

  public startTournament(
    kind: CampaignKind = 'masters',
    playerCharId: CharacterId = DEFAULT_PLAYER_CHAR_ID,
  ): TournamentRoundInfo {
    this.active = true;
    this.campaignKind = kind;
    this.currentRound = 0;
    this.championWon = false;
    this.eliminated = false;
    this.rounds =
      kind === 'world_tour'
        ? buildWorldTourRounds(playerCharId)
        : buildMastersRounds();
    return this.rounds[0];
  }

  public stopTournament(): void {
    this.active = false;
  }

  public isActive(): boolean {
    return this.active;
  }

  public getCampaignKind(): CampaignKind {
    return this.campaignKind;
  }

  public getCurrentRoundConfig(): TournamentRoundInfo {
    return this.rounds[Math.min(this.currentRound, this.rounds.length - 1)];
  }

  public onMatchFinished(
    playerWon: boolean,
  ): 'next_round' | 'champion' | 'eliminated' {
    if (!playerWon) {
      this.eliminated = true;
      return 'eliminated';
    }
    this.rounds[this.currentRound].completed = true;
    if (this.currentRound >= this.rounds.length - 1) {
      this.championWon = true;
      return 'champion';
    }
    return 'next_round';
  }

  public advanceToNextRound(): TournamentRoundInfo {
    this.currentRound = Math.min(this.rounds.length - 1, this.currentRound + 1);
    return this.rounds[this.currentRound];
  }

  public retryCurrentRound(): TournamentRoundInfo {
    this.eliminated = false;
    this.championWon = false;
    const idx = Math.min(this.currentRound, this.rounds.length - 1);
    this.rounds[idx].completed = false;
    return this.rounds[idx];
  }

  public getSnapshot(): TournamentSnapshot {
    return {
      active: this.active,
      campaignKind: this.campaignKind,
      currentRound: this.currentRound,
      championWon: this.championWon,
      eliminated: this.eliminated,
      rounds: this.rounds.map((r) => ({ ...r })),
    };
  }
}

export interface TrialMissionDefinition {
  id: number;
  title: string;
  objectiveText: string;
  target: number;
  opponentCharId: CharacterId;
  opponentPaddleId: CorePaddleId;
  arenaId: ArenaThemeId;
  difficulty: DifficultyLevel;
}

/**
 * 试炼与训练 · 5 关专项战术试炼（全部对手均为 6 位全明星，绝不含大师杯专属机器人）
 */
export const TRIAL_MISSIONS: TrialMissionDefinition[] = [
  {
    id: 1,
    title: '试炼一 · 香蕉侧旋破防',
    objectiveText: '使用 C 键/侧键打出 3 记有效过网入界的「香蕉侧旋球」',
    target: 3,
    opponentCharId: 'momo',
    opponentPaddleId: 'cream_bubble',
    arenaId: 'sunshine_coast',
    difficulty: 'easy',
  },
  {
    id: 2,
    title: '试炼二 · 竹林风场放短',
    objectiveText: '在竹林流风环境中，成功将 3 记右键放短球落入对方橙色禁区',
    target: 3,
    opponentCharId: 'mantou',
    opponentPaddleId: 'bamboo_jade',
    arenaId: 'bamboo_courtyard',
    difficulty: 'normal',
  },
  {
    id: 3,
    title: '试炼三 · 鱼跃极限救险',
    objectiveText: '使用 Shift+Space 鱼跃飞扑或完美甜点绿区时机完成 4 次高质量回球',
    target: 4,
    opponentCharId: 'baobao',
    opponentPaddleId: 'shell_wave',
    arenaId: 'sunshine_coast',
    difficulty: 'normal',
  },
  {
    id: 4,
    title: '试炼四 · 超频觉醒轰炸',
    objectiveText: '积满聚能槽按 F 释放 2 次「破界超频绝技」并赢下至少 3 分',
    target: 2,
    opponentCharId: 'keke',
    opponentPaddleId: 'berry_spark',
    arenaId: 'cyber_rooftop',
    difficulty: 'normal',
  },
  {
    id: 5,
    title: '试炼五 · 炽焰全明星决战',
    objectiveText: '在星霓穹顶抢五决胜局中先拿 5 分击败重炮全明星「小辣椒」',
    target: 5,
    opponentCharId: 'huohuo',
    opponentPaddleId: 'flame_pop',
    arenaId: 'cyber_rooftop',
    difficulty: 'hard',
  },
];

/**
 * 专项战术试炼（5关趣味挑战）状态管理器
 */
export class TrialsManager {
  private currentDef: TrialMissionDefinition = TRIAL_MISSIONS[0];
  private progress = 0;
  private overdriveCount = 0;
  private latestPlayerScore = 0;
  private countedOverdriveSeqs = new Set<number>();
  private nextFallbackSeq = -1;
  private completed = false;
  private failed = false;

  public startMission(missionId: number): TrialMissionDefinition {
    const found =
      TRIAL_MISSIONS.find((m) => m.id === missionId) ?? TRIAL_MISSIONS[0];
    this.currentDef = found;
    this.progress = 0;
    this.overdriveCount = 0;
    this.latestPlayerScore = 0;
    this.countedOverdriveSeqs.clear();
    this.nextFallbackSeq = -1;
    this.completed = false;
    this.failed = false;
    return found;
  }

  public getDefinition(): TrialMissionDefinition {
    return this.currentDef;
  }

  public recordEvent(event: {
    shotType?: ShotType;
    shotSeq?: number;
    inCourt?: boolean;
    inKitchen?: boolean;
    isTrickDive?: boolean;
    isPerfect?: boolean;
    playerScore?: number;
    aiScore?: number;
  }): void {
    if (this.completed || this.failed) return;
    const id = this.currentDef.id;

    if (typeof event.playerScore === 'number') {
      this.latestPlayerScore = event.playerScore;
    }
    const aiScore = event.aiScore ?? 0;

    if (id === 1 && event.shotType === 'curve' && event.inCourt) {
      this.progress += 1;
    } else if (id === 2 && event.shotType === 'dink' && event.inKitchen) {
      this.progress += 1;
    } else if (
      id === 3 &&
      event.inCourt &&
      (event.isTrickDive || event.isPerfect)
    ) {
      this.progress += 1;
    } else if (id === 4) {
      if (event.shotType === 'overdrive') {
        if (typeof event.shotSeq === 'number') {
          if (!this.countedOverdriveSeqs.has(event.shotSeq)) {
            this.countedOverdriveSeqs.add(event.shotSeq);
            this.overdriveCount += 1;
          }
        } else if (!event.inCourt) {
          // 兼容无序号调用：仅按出拍事件计次，忽略同拍落地回传
          const seq = this.nextFallbackSeq--;
          this.countedOverdriveSeqs.add(seq);
          this.overdriveCount += 1;
        }
      }
      this.progress = Math.min(this.currentDef.target, this.overdriveCount);
      if (this.overdriveCount >= 2 && this.latestPlayerScore >= 3) {
        this.progress = this.currentDef.target;
        this.completed = true;
      } else if (aiScore >= 11 && aiScore - this.latestPlayerScore >= 2) {
        this.failed = true;
      }
      return;
    } else if (id === 5 && typeof event.playerScore === 'number') {
      this.progress = event.playerScore;
      if (aiScore >= 5) {
        this.failed = true;
      }
    }

    if (id !== 5 && aiScore >= 11 && aiScore - this.latestPlayerScore >= 2) {
      this.failed = true;
      return;
    }

    if (this.progress >= this.currentDef.target) {
      this.progress = this.currentDef.target;
      this.completed = true;
    }
  }

  public getSnapshot(): TrialMissionSnapshot {
    return {
      missionId: this.currentDef.id,
      title: this.currentDef.title,
      objectiveText: this.currentDef.objectiveText,
      progress: this.progress,
      target: this.currentDef.target,
      completed: this.completed,
      failed: this.failed,
    };
  }
}
