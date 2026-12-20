import { CharacterId, CorePaddleId } from '../types/gameTypes';

export type ArchetypeKind = 'power' | 'speed' | 'spin' | 'defense';

export type CharacterVisorStyle =
  | 'shiba_ears'
  | 'bun_ribbons'
  | 'otter_goggles'
  | 'panda_bamboo'
  | 'fox_headband'
  | 'cat_beanie'
  | 'bubble_bot'
  | 'egg_bot'
  | 'clock_bot'
  | 'crown_bot';

export interface CharacterVisualPalette {
  skinHex: string;
  jerseyHex: string;
  shortsHex: string;
  primaryHex: string;
  accentHex: string;
  hairHex: string;
  visorStyle: CharacterVisorStyle;
}

export interface CharacterProfile {
  id: CharacterId;
  name: string;
  title: string;
  archetype: ArchetypeKind;
  archetypeLabel: string;
  signaturePaddleId: CorePaddleId;
  portraitUrl: string;
  glbFileName: string;
  isHover: boolean;
  /** 是否为机器 BOSS 角色 */
  isRobot: boolean;
  /** 是否仅限破界大师杯作为对手出场（绝对不可被玩家选用） */
  mastersBossOnly: boolean;
  /** 四维手感微调倍率（保持竞技公平区间 0.92 ~ 1.13） */
  speedMult: number;
  powerMult: number;
  spinMult: number;
  reachMult: number;
  bio: string;
  palette: CharacterVisualPalette;
}

export interface CorePaddleProfile {
  id: CorePaddleId;
  name: string;
  skillName: string;
  skillTag: string;
  ownerId: CharacterId;
  portraitUrl: string;
  glbFileName: string;
  primaryHex: string;
  accentHex: string;
  trailHex: string;
  description: string;
  counterTip: string;
}

export const DEFAULT_PLAYER_CHAR_ID: CharacterId = 'momo';

/**
 * 10 位 3D 潮玩全明星与大师杯专属机器 BOSS 档案
 * （前 6 位为玩家可选全明星，后 4 位为破界大师杯专属机器 BOSS）
 * 配色全面采用高饱和纯色潮玩盲盒系列色板。
 */
export const CHARACTER_ROSTER: Record<CharacterId, CharacterProfile> = {
  momo: {
    id: 'momo',
    name: '糯米团',
    title: '冰蓝弧线潮玩柴犬',
    archetype: 'spin',
    archetypeLabel: '技巧弧线型',
    signaturePaddleId: 'cream_bubble',
    portraitUrl: '/textures/qstyle/char_momo.png',
    glbFileName: 'momo.glb',
    isHover: false,
    isRobot: false,
    mastersBossOnly: false,
    speedMult: 1.03,
    powerMult: 0.98,
    spinMult: 1.12,
    reachMult: 1.0,
    bio: '身着电光蓝白运动套装的技巧派柴犬王牌，擅长用凌厉的冰霜侧旋弧线撕开全场防线。',
    palette: {
      skinHex: '#FFD59E',
      jerseyHex: '#FFFFFF',
      shortsHex: '#0F1B35',
      primaryHex: '#0066FF',
      accentHex: '#C4FF0E',
      hairHex: '#FFAE00',
      visorStyle: 'shiba_ears',
    },
  },
  tangyuan: {
    id: 'tangyuan',
    name: '糖圆',
    title: '双星疾风速攻手',
    archetype: 'speed',
    archetypeLabel: '疾风敏捷型',
    signaturePaddleId: 'peach_prism',
    portraitUrl: '/textures/qstyle/char_tangyuan.png',
    glbFileName: 'tangyuan.glb',
    isHover: false,
    isRobot: false,
    mastersBossOnly: false,
    speedMult: 1.1,
    powerMult: 0.96,
    spinMult: 1.05,
    reachMult: 1.0,
    bio: '扎着双丸子头与亮青飘带的球场速攻新星，步法轻快凌厉，擅长网前高频连续封网。',
    palette: {
      skinHex: '#FFE5D6',
      jerseyHex: '#FF2A85',
      shortsHex: '#0F1B35',
      primaryHex: '#FF2A85',
      accentHex: '#00E5A0',
      hairHex: '#1E294B',
      visorStyle: 'bun_ribbons',
    },
  },
  baobao: {
    id: 'baobao',
    name: '泡泡海獭',
    title: '潮汐冲刺突进王',
    archetype: 'speed',
    archetypeLabel: '疾风突进型',
    signaturePaddleId: 'shell_wave',
    portraitUrl: '/textures/qstyle/char_baobao.png',
    glbFileName: 'baobao.glb',
    isHover: false,
    isRobot: false,
    mastersBossOnly: false,
    speedMult: 1.09,
    powerMult: 1.03,
    spinMult: 1.02,
    reachMult: 0.98,
    bio: '头戴炫彩运动泳镜的冲刺爆发球手，满场鱼跃飞扑极限救球与大回旋侧攻无人能挡。',
    palette: {
      skinHex: '#E09A64',
      jerseyHex: '#00D1FF',
      shortsHex: '#FF6B00',
      primaryHex: '#00D1FF',
      accentHex: '#FF6B00',
      hairHex: '#B86B35',
      visorStyle: 'otter_goggles',
    },
  },
  mantou: {
    id: 'mantou',
    name: '团团熊猫',
    title: '国潮太极铁壁宗师',
    archetype: 'defense',
    archetypeLabel: '铁壁宗师型',
    signaturePaddleId: 'bamboo_jade',
    portraitUrl: '/textures/qstyle/char_mantou.png',
    glbFileName: 'mantou.glb',
    isHover: false,
    isRobot: false,
    mastersBossOnly: false,
    speedMult: 0.95,
    powerMult: 1.06,
    spinMult: 1.06,
    reachMult: 1.1,
    bio: '头戴翠竹斗笠的国潮武道熊猫大师，下盘稳如磐石、护场范围极广，防守反击密不透风。',
    palette: {
      skinHex: '#FFFFFF',
      jerseyHex: '#0F1B35',
      shortsHex: '#0F1B35',
      primaryHex: '#00C968',
      accentHex: '#FFBE00',
      hairHex: '#0F1B35',
      visorStyle: 'panda_bamboo',
    },
  },
  huohuo: {
    id: 'huohuo',
    name: '小辣椒',
    title: '烈焰重炮赤狐王牌',
    archetype: 'power',
    archetypeLabel: '重炮强攻型',
    signaturePaddleId: 'flame_pop',
    portraitUrl: '/textures/qstyle/char_huohuo.png',
    glbFileName: 'huohuo.glb',
    isHover: false,
    isRobot: false,
    mastersBossOnly: false,
    speedMult: 1.02,
    powerMult: 1.11,
    spinMult: 0.98,
    reachMult: 1.0,
    bio: '系着纯白竞技发带的炽烈赤狐强攻手，每一记凌空跳扣都带着撕裂空气的重炮压迫感。',
    palette: {
      skinHex: '#FFCC99',
      jerseyHex: '#FF2E54',
      shortsHex: '#0F1B35',
      primaryHex: '#FF2E54',
      accentHex: '#FFBE00',
      hairHex: '#FF4500',
      visorStyle: 'fox_headband',
    },
  },
  keke: {
    id: 'keke',
    name: '可可猫',
    title: '电波猫耳诡旋高手',
    archetype: 'spin',
    archetypeLabel: '诡道切削型',
    signaturePaddleId: 'berry_spark',
    portraitUrl: '/textures/qstyle/char_keke.png',
    glbFileName: 'keke.glb',
    isHover: false,
    isRobot: false,
    mastersBossOnly: false,
    speedMult: 1.06,
    powerMult: 1.0,
    spinMult: 1.13,
    reachMult: 0.98,
    bio: '戴着电音紫猫耳针织帽的节奏控场手，诡谲刁钻的侧旋切削与触地折跃急拐防不胜防。',
    palette: {
      skinHex: '#FFE8E0',
      jerseyHex: '#FFFFFF',
      shortsHex: '#7B2FFF',
      primaryHex: '#7B2FFF',
      accentHex: '#00D1FF',
      hairHex: '#231651',
      visorStyle: 'cat_beanie',
    },
  },
  bot_bobo: {
    id: 'bot_bobo',
    name: '零号·白星',
    title: '大师杯首轮 · 星际磁浮守卫机',
    archetype: 'defense',
    archetypeLabel: '全能磁浮型',
    signaturePaddleId: 'cloud_core',
    portraitUrl: '/textures/qstyle/char_bot_bobo.png',
    glbFileName: 'bot_bobo.glb',
    isHover: true,
    isRobot: true,
    mastersBossOnly: true,
    speedMult: 1.04,
    powerMult: 1.0,
    spinMult: 1.02,
    reachMult: 1.06,
    bio: '破界大师杯首轮登场的星际磁浮守卫机，搭载反重力引擎无视常规步伐限制平滑巡航全场，并部署全息协防矩阵。',
    palette: {
      skinHex: '#0F1B35',
      jerseyHex: '#FFFFFF',
      shortsHex: '#0066FF',
      primaryHex: '#0066FF',
      accentHex: '#00D1FF',
      hairHex: '#FFFFFF',
      visorStyle: 'egg_bot',
    },
  },
  bot_papa: {
    id: 'bot_papa',
    name: '翠影·疾风号',
    title: '大师杯四强 · 翠翼疾风悬浮机',
    archetype: 'speed',
    archetypeLabel: '疾风快打型',
    signaturePaddleId: 'bubble_jet',
    portraitUrl: '/textures/qstyle/char_bot_papa.png',
    glbFileName: 'bot_papa.glb',
    isHover: true,
    isRobot: true,
    mastersBossOnly: true,
    speedMult: 1.07,
    powerMult: 0.99,
    spinMult: 1.04,
    reachMult: 1.01,
    bio: '破界大师杯四强守关的翡翠金翼悬浮机甲，对称后掠风翼与高频翠风推进赋予其闪电般的压场节奏。',
    palette: {
      skinHex: '#152822',
      jerseyHex: '#00C864',
      shortsHex: '#152822',
      primaryHex: '#00C864',
      accentHex: '#FFB000',
      hairHex: '#00C864',
      visorStyle: 'bubble_bot',
    },
  },
  bot_dudu: {
    id: 'bot_dudu',
    name: '星冕·薇拉',
    title: '大师杯半决赛 · 星穹律动浮空机偶',
    archetype: 'spin',
    archetypeLabel: '星轨控场型',
    signaturePaddleId: 'star_clock',
    portraitUrl: '/textures/qstyle/char_bot_dudu.png',
    glbFileName: 'bot_dudu.glb',
    isHover: true,
    isRobot: true,
    mastersBossOnly: true,
    speedMult: 1.05,
    powerMult: 0.99,
    spinMult: 1.12,
    reachMult: 1.03,
    bio: '精密优雅的星冕发条浮空机偶，擅长扭曲局部星轨重力场让回球过网后贴地沉坠。',
    palette: {
      skinHex: '#0F1B35',
      jerseyHex: '#FFFFFF',
      shortsHex: '#7B2FFF',
      primaryHex: '#7B2FFF',
      accentHex: '#FFBE00',
      hairHex: '#FFFFFF',
      visorStyle: 'clock_bot',
    },
  },
  bot_kaka: {
    id: 'bot_kaka',
    name: '曜星·V型',
    title: '大师杯总决赛 · 重装矢量魔王机甲',
    archetype: 'power',
    archetypeLabel: '霸体强袭型',
    signaturePaddleId: 'crown_hammer',
    portraitUrl: '/textures/qstyle/char_bot_kaka.png',
    glbFileName: 'bot_kaka.glb',
    isHover: true,
    isRobot: true,
    mastersBossOnly: true,
    speedMult: 1.01,
    powerMult: 1.12,
    spinMult: 1.0,
    reachMult: 1.04,
    bio: '破界大师杯镇守终局王座的重装矢量机甲，双肩高能推进器赋予其恐怖的高空制霸与震地重扣。',
    palette: {
      skinHex: '#0F1B35',
      jerseyHex: '#0F1B35',
      shortsHex: '#FF2E54',
      primaryHex: '#FF2E54',
      accentHex: '#00D1FF',
      hairHex: '#FFBE00',
      visorStyle: 'crown_bot',
    },
  },
};

/** 10 把高饱和纯色专属本命核心球拍档案 */
export const CORE_PADDLES: Record<CorePaddleId, CorePaddleProfile> = {
  cream_bubble: {
    id: 'cream_bubble',
    name: '奶油气泡拍',
    skillName: '冰霜滑滑球',
    skillTag: '冰面滑道',
    ownerId: 'momo',
    portraitUrl: '/textures/qstyle/paddle_momo.png',
    glbFileName: 'paddle_momo.glb',
    primaryHex: '#0066FF',
    accentHex: '#C4FF0E',
    trailHex: '#00D1FF',
    description: '破界绝技落点凝结半径 1.7m 高速冰霜滑道，对手踏入后急停变向大幅打滑。',
    counterTip: '按住 E 开启心流感知提前绕开冰面，或第 3 拍后上网凌空截击阻止滑道展开。',
  },
  peach_prism: {
    id: 'peach_prism',
    name: '蜜桃双星拍',
    skillName: '双生泡泡影',
    skillTag: '真假双球',
    ownerId: 'tangyuan',
    portraitUrl: '/textures/qstyle/paddle_tangyuan.png',
    glbFileName: 'paddle_tangyuan.glb',
    primaryHex: '#FF2A85',
    accentHex: '#00E5A0',
    trailHex: '#FF2A85',
    description: '破界绝技过网瞬间折射出横向偏移的幻影分身球，强势扰乱对手接球判断。',
    counterTip: '按住 E 开启心流感知即可识破半透明幻影虚影，精准锁定实体球回击。',
  },
  shell_wave: {
    id: 'shell_wave',
    name: '浪花贝壳拍',
    skillName: '碧浪大回旋',
    skillTag: '巨浪推斥',
    ownerId: 'baobao',
    portraitUrl: '/textures/qstyle/paddle_baobao.png',
    glbFileName: 'paddle_baobao.glb',
    primaryHex: '#00D1FF',
    accentHex: '#FFBE00',
    trailHex: '#00D1FF',
    description: '轰出超强侧旋巨浪弧线球，触地炸开高压浪环将附近对手横向推离击球甜点位。',
    counterTip: '稳住中路站位提前截击，或借势使用 Shift+Space 鱼跃飞扑救球。',
  },
  bamboo_jade: {
    id: 'bamboo_jade',
    name: '青竹太极拍',
    skillName: '太极旋涡阵',
    skillTag: '柔和牵引',
    ownerId: 'mantou',
    portraitUrl: '/textures/qstyle/paddle_mantou.png',
    glbFileName: 'paddle_mantou.glb',
    primaryHex: '#00C968',
    accentHex: '#FFBE00',
    trailHex: '#00C968',
    description: '落点展开高速旋转的翡翠太极引力阵，持续向阵心牵引对手并削减其冲刺体力。',
    counterTip: '使用 Shift+Space 鱼跃飞扑可瞬间挣脱旋涡牵引范围。',
  },
  flame_pop: {
    id: 'flame_pop',
    name: '爆米花烈焰拍',
    skillName: '炽焰重炮球',
    skillTag: '双倍破盾+火圈',
    ownerId: 'huohuo',
    portraitUrl: '/textures/qstyle/paddle_huohuo.png',
    glbFileName: 'paddle_huohuo.glb',
    primaryHex: '#FF2E54',
    accentHex: '#FFBE00',
    trailHex: '#FF2E54',
    description: '高爆发直线炽焰重炮，仓促硬接将直接击碎 2 格拍面定力护盾，并在落点残留减速火圈。',
    counterTip: '按住 E 开启心流感知抓准甜点绿区打出完美卸力弹反，即可无伤化解并反充聚能！',
  },
  berry_spark: {
    id: 'berry_spark',
    name: '莓果电波拍',
    skillName: '星电急拐球',
    skillTag: '触地急拐',
    ownerId: 'keke',
    portraitUrl: '/textures/qstyle/paddle_keke.png',
    glbFileName: 'paddle_keke.glb',
    primaryHex: '#7B2FFF',
    accentHex: '#00D1FF',
    trailHex: '#7B2FFF',
    description: '紫电切削球在触地反弹瞬间爆发横向电波脉冲，向边线骤然折跃变向。',
    counterTip: '第 3 拍后主动压近厨房线凌空截击，不给星电球触地急拐的机会。',
  },
  bubble_jet: {
    id: 'bubble_jet',
    name: '翠刃疾风拍',
    skillName: '翠风冲击波',
    skillTag: '浪涌推斥',
    ownerId: 'bot_papa',
    portraitUrl: '/textures/qstyle/paddle_bot_papa.png',
    glbFileName: 'paddle_bot_papa.glb',
    primaryHex: '#00C864',
    accentHex: '#FFB000',
    trailHex: '#00E676',
    description: '破界绝技高速喷射翡翠疾风弧线球，触地炸开高能翠风冲击环将附近对手横向推离甜点区。',
    counterTip: '抢占中路提前凌空截击，或顺势使用 Shift+Space 鱼跃飞扑化解推斥冲击。',
  },
  cloud_core: {
    id: 'cloud_core',
    name: '星环磁芯拍',
    skillName: '全息协防卫',
    skillTag: '残影协防',
    ownerId: 'bot_bobo',
    portraitUrl: '/textures/qstyle/paddle_bot_bobo.png',
    glbFileName: 'paddle_bot_bobo.glb',
    primaryHex: '#0066FF',
    accentHex: '#C4FF0E',
    trailHex: '#0066FF',
    description: '挥出磁浮脉冲球的同时在己方侧翼部署持续 6 秒的全息协防分身，自动拦截经过分身的来球。',
    counterTip: '长按右键挑出越顶高吊球，直接越过全息分身的拦截高度攻向底线。',
  },
  star_clock: {
    id: 'star_clock',
    name: '星冕星盘拍',
    skillName: '星穹沉坠场',
    skillTag: '超重贴地球',
    ownerId: 'bot_dudu',
    portraitUrl: '/textures/qstyle/paddle_bot_dudu.png',
    glbFileName: 'paddle_bot_dudu.glb',
    primaryHex: '#7B2FFF',
    accentHex: '#FFBE00',
    trailHex: '#7B2FFF',
    description: '施加星轨超重力场，来球越网后急速沉坠且触地几乎不弹起，化作贴地绝杀球。',
    counterTip: '提前前压抢在球落地前截击，或用鱼跃飞扑在二次触地前低位捞起。',
  },
  crown_hammer: {
    id: 'crown_hammer',
    name: '曜星矢量拍',
    skillName: '重装震地击',
    skillTag: '范围震晕',
    ownerId: 'bot_kaka',
    portraitUrl: '/textures/qstyle/paddle_bot_kaka.png',
    glbFileName: 'paddle_bot_kaka.glb',
    primaryHex: '#FF2E54',
    accentHex: '#00D1FF',
    trailHex: '#FF6B00',
    description: '重装高空坠击球，触地引发半径 2.15m 震荡冲击波，令地面未起跳的对手短暂失衡硬直。',
    counterTip: '球触地瞬间按 Space 起跳滞空，即可完美免疫地面震荡波并顺势空中反扣！',
  },
};

/** 全部 10 位角色 ID（前 6 位玩家可选全明星 + 后 4 位大师杯专属机器 BOSS，按 R1→R4 晋级顺序） */
export const CHARACTER_IDS: CharacterId[] = [
  'momo',
  'tangyuan',
  'baobao',
  'mantou',
  'huohuo',
  'keke',
  'bot_bobo',
  'bot_papa',
  'bot_dudu',
  'bot_kaka',
];

/** 仅玩家可选的 6 位全明星角色 ID（绝不含任何机器人） */
export const PLAYABLE_CHARACTER_IDS: CharacterId[] = [
  'momo',
  'tangyuan',
  'baobao',
  'mantou',
  'huohuo',
  'keke',
];

/** 仅在「破界大师杯」作为守关对手登场的 4 台机器 BOSS ID（R1 零号·白星 → R2 翠影·疾风号 → R3 星冕·薇拉 → R4 曜星·V型） */
export const MASTERS_ROBOT_IDS: CharacterId[] = [
  'bot_bobo',
  'bot_papa',
  'bot_dudu',
  'bot_kaka',
];

/** 全部 10 把专属本命核心球拍 ID */
export const CORE_PADDLE_IDS = Object.keys(CORE_PADDLES) as CorePaddleId[];

const LEGACY_CHAR_MAP: Record<string, CharacterId> = {
  lin_yin: 'momo',
  yao_yin: 'momo',
  xing_mian: 'tangyuan',
  hai_xia: 'baobao',
  zhu_ying: 'mantou',
  chi_yan: 'huohuo',
  ni_ying: 'keke',
  ling_bai: 'bot_bobo',
  wei_la: 'bot_dudu',
  yao_xing: 'bot_kaka',
};

/** 判断某角色 ID 是否为玩家可选的非机器人全明星 */
export function isPlayableCharacter(id: string | CharacterId): id is CharacterId {
  const prof = CHARACTER_ROSTER[id as CharacterId];
  return Boolean(prof && !prof.isRobot && !prof.mastersBossOnly);
}

/**
 * 将历史存档或未知字符串安全归一化为当前 10 位合法角色 ID；
 * 当 requirePlayable = true 时强制确保输出为前 6 位非机器人玩家可选角色（默认回退 'momo'）。
 */
export function normalizeLegacyCharacterId(
  rawId: unknown,
  requirePlayable = false,
): CharacterId {
  if (typeof rawId === 'string') {
    const direct = CHARACTER_ROSTER[rawId as CharacterId];
    if (direct) {
      if (requirePlayable && (direct.isRobot || direct.mastersBossOnly)) {
        return DEFAULT_PLAYER_CHAR_ID;
      }
      return direct.id;
    }
    const mapped = LEGACY_CHAR_MAP[rawId];
    if (mapped) {
      if (requirePlayable && !isPlayableCharacter(mapped)) {
        return DEFAULT_PLAYER_CHAR_ID;
      }
      return mapped;
    }
  }
  return DEFAULT_PLAYER_CHAR_ID;
}

/**
 * 为「世界巡回赛」安全选择非机器人对手：
 * 1. 绝不返回大师杯专属机器 BOSS；
 * 2. 若默认首选对手与玩家镜像撞车（或已在 excludeIds 中使用），自动从非机器人全明星中替补。
 */
export function getSafeTourOpponent(
  playerCharId: CharacterId,
  preferredId: CharacterId,
  excludeIds: CharacterId[] = [],
): CharacterId {
  const safePlayer = isPlayableCharacter(playerCharId)
    ? playerCharId
    : DEFAULT_PLAYER_CHAR_ID;
  const blocked = new Set<CharacterId>([safePlayer, ...excludeIds]);

  if (isPlayableCharacter(preferredId) && !blocked.has(preferredId)) {
    return preferredId;
  }

  for (const candidate of PLAYABLE_CHARACTER_IDS) {
    if (!blocked.has(candidate)) {
      return candidate;
    }
  }

  // 兜底：只要不与玩家镜像且非机器人即可
  return (
    PLAYABLE_CHARACTER_IDS.find((cid) => cid !== safePlayer) ??
    DEFAULT_PLAYER_CHAR_ID
  );
}

export function getCharacterProfile(id: CharacterId): CharacterProfile {
  return CHARACTER_ROSTER[id] ?? CHARACTER_ROSTER[DEFAULT_PLAYER_CHAR_ID];
}

export function getCorePaddleProfile(id: CorePaddleId): CorePaddleProfile {
  return CORE_PADDLES[id] ?? CORE_PADDLES.cream_bubble;
}

/** 根据选定角色直接获取其绑定的专属本命球拍档案 */
export function getSignaturePaddleProfile(charId: CharacterId): CorePaddleProfile {
  const prof = getCharacterProfile(charId);
  return getCorePaddleProfile(prof.signaturePaddleId);
}
