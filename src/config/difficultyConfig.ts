export type DifficultyLevel = 'easy' | 'normal' | 'hard';

export interface DifficultyProfile {
  id: DifficultyLevel;
  label: string;
  description: string;
  /** 球体物理时间缩放（<1 降低球体实时飞行速度，不改变真实抛物线落点） */
  ballTimeScale: number;
  /** 玩家标准球拍接触水平半径（米，绿圈最佳回球半径） */
  standardReachRadius: number;
  /** 玩家极限扑救接触水平半径（米，黄圈极限救球半径） */
  scrambleReachRadius: number;
  /** 玩家失位碰球水平半径上限（米，红圈外沿；红圈内回球容易下网或出界，超出为 MISS） */
  redReachRadius: number;
  /** 有效击球高度上限（米） */
  maxContactY: number;
  /** 有效挥拍判定窗口倍率 */
  activeWindowScale: number;
  /** 球拍视觉放大倍率（仅辅助直观感知，接触按半径校验） */
  paddleVisualScale: number;
  /** 默认是否开启地面来球落点提示圈 */
  defaultShowLandingGuide: boolean;
  /** 是否在地面显示绿/黄/红三色同心落点范围圈（仅简单模式开启） */
  showZoneRings: boolean;
  /** 是否启用绿圈内回球辅助校准（仅简单模式开启，提升新手回球稳定度） */
  playerGreenAssist: boolean;
  /** AI 反应延迟（秒） */
  aiReactionDelaySec: number;
  /** AI 落点预判误差幅度（米） */
  aiPredictionNoiseM: number;
  /** AI 最高常规移动速度（m/s） */
  aiMaxWalkSpeed: number;
  /** AI 是否允许使用冲刺追球 */
  aiAllowSprint: boolean;
  /** AI 最小/最大蓄力比例 */
  aiMinCharge: number;
  aiMaxCharge: number;
  /** AI 允许主动规划使用的球种集合 */
  aiAllowedShots: ReadonlyArray<'drive' | 'dink' | 'lob' | 'curve' | 'smash' | 'overdrive'>;
  /** AI 在网前选择轻吊 Dink 的概率 */
  aiNetDinkProb: number;
  /** AI 是否允许抓高球扣杀 */
  aiAllowSmash: boolean;
  /** AI 打向对手空位的攻击倾角权重 (0~1) */
  aiCornerAggression: number;
  /** AI 回击后默认回位纵坐标（位于 Z<0 半场） */
  aiHomePostBounceZ: number;
}

export const DIFFICULTY_PROFILES: Record<DifficultyLevel, DifficultyProfile> = {
  easy: {
    id: 'easy',
    label: '简单',
    description: '明快易上手球速 · 更大拍面与容错 · 专属地面绿/黄/红三色提示 · 会喂高球也会抓失误扣杀',
    ballTimeScale: 0.78,
    standardReachRadius: 1.45,
    scrambleReachRadius: 2.1,
    redReachRadius: 2.75,
    maxContactY: 2.8,
    activeWindowScale: 1.65,
    paddleVisualScale: 1.32,
    defaultShowLandingGuide: true,
    showZoneRings: true,
    playerGreenAssist: true,
    aiReactionDelaySec: 0.22,
    aiPredictionNoiseM: 0.34,
    aiMaxWalkSpeed: 4.15,
    aiAllowSprint: false,
    aiMinCharge: 0.3,
    aiMaxCharge: 0.54,
    aiAllowedShots: ['drive', 'dink', 'lob', 'smash', 'overdrive'],
    aiNetDinkProb: 0.16,
    aiAllowSmash: true,
    aiCornerAggression: 0.22,
    aiHomePostBounceZ: -5.1,
  },
  normal: {
    id: 'normal',
    label: '普通',
    description: '高燃爽快标准球速 · 放大拍面易接球 · 会喂高球对攻且主动扣杀与大角度调动',
    ballTimeScale: 1.04,
    standardReachRadius: 1.28,
    scrambleReachRadius: 1.88,
    redReachRadius: 2.38,
    maxContactY: 2.55,
    activeWindowScale: 1.35,
    paddleVisualScale: 1.15,
    defaultShowLandingGuide: false,
    showZoneRings: false,
    playerGreenAssist: false,
    aiReactionDelaySec: 0.16,
    aiPredictionNoiseM: 0.22,
    aiMaxWalkSpeed: 4.55,
    aiAllowSprint: false,
    aiMinCharge: 0.36,
    aiMaxCharge: 0.68,
    aiAllowedShots: ['drive', 'dink', 'lob', 'curve', 'smash', 'overdrive'],
    aiNetDinkProb: 0.38,
    aiAllowSmash: true,
    aiCornerAggression: 0.56,
    aiHomePostBounceZ: -3.25,
  },
  hard: {
    id: 'hard',
    label: '困难',
    description: '高燃职业级对抗 · 极速反应、冲刺救险、大角度调动与凌空重扣压网',
    ballTimeScale: 1.04,
    standardReachRadius: 1.28,
    scrambleReachRadius: 1.88,
    redReachRadius: 2.38,
    maxContactY: 2.55,
    activeWindowScale: 1.35,
    paddleVisualScale: 1.15,
    defaultShowLandingGuide: false,
    showZoneRings: false,
    playerGreenAssist: false,
    aiReactionDelaySec: 0.04,
    aiPredictionNoiseM: 0.03,
    aiMaxWalkSpeed: 5.8,
    aiAllowSprint: true,
    aiMinCharge: 0.36,
    aiMaxCharge: 0.78,
    aiAllowedShots: ['drive', 'dink', 'lob', 'curve', 'smash', 'overdrive'],
    aiNetDinkProb: 0.68,
    aiAllowSmash: true,
    aiCornerAggression: 0.9,
    aiHomePostBounceZ: -2.45,
  },
};

export function getDifficultyProfile(level: DifficultyLevel): DifficultyProfile {
  return DIFFICULTY_PROFILES[level];
}
