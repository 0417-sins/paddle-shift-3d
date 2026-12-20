import { ArenaThemeId } from '../types/gameTypes';

export interface ArenaThemeConfig {
  id: ArenaThemeId;
  name: string;
  subtitle: string;
  dynamicMechanicTitle: string;
  dynamicMechanicDesc: string;
  skyBgHex: string;
  fogNear: number;
  fogFar: number;
  hemiSkyHex: string;
  hemiGroundHex: string;
  hemiIntensity: number;
  sunHex: string;
  sunIntensity: number;
  outerGroundHex: string;
  deckHex: string;
  apronHex: string;
  courtHex: string;
  kitchenHex: string;
  lineHex: string;
  barrierWallHex: string;
  barrierTrimHex: string;
  parasolHexA: string;
  parasolHexB: string;
  treeTrunkHex: string;
  treeLeafDarkHex: string;
  treeLeafLightHex: string;
}

export const ARENA_THEMES: Record<ArenaThemeId, ArenaThemeConfig> = {
  sunshine_coast: {
    id: 'sunshine_coast',
    name: '阳光海滨公园',
    subtitle: '晴空暖砂 · 标准赛事配色',
    dynamicMechanicTitle: '海风顺流带',
    dynamicMechanicDesc: '底线外沿涌起清爽海风气旋，经过侧翼顺流区时冲刺恢复速度提升 40%。',
    skyBgHex: '#E8F1FA',
    fogNear: 28,
    fogFar: 66,
    hemiSkyHex: '#FFFFFF',
    hemiGroundHex: '#CBD5E1',
    hemiIntensity: 0.96,
    sunHex: '#FFFDF7',
    sunIntensity: 1.32,
    outerGroundHex: '#CBE8C8',
    deckHex: '#EDE8DE',
    apronHex: '#DCE4EE',
    courtHex: '#2563EB',
    kitchenHex: '#FF6B4A',
    lineHex: '#F2F0E9',
    barrierWallHex: '#14263D',
    barrierTrimHex: '#D9FF43',
    parasolHexA: '#FF6B4A',
    parasolHexB: '#2563EB',
    treeTrunkHex: '#8B5A3C',
    treeLeafDarkHex: '#22C55E',
    treeLeafLightHex: '#4ADE80',
  },
  bamboo_courtyard: {
    id: 'bamboo_courtyard',
    name: '国潮竹韵庭院',
    subtitle: '青玉石坪 · 翠竹暖金灯影',
    dynamicMechanicTitle: '竹林流风阵',
    dynamicMechanicDesc: '庭院每隔数秒吹拂横向清风（竹叶粒子指示风向），真实改变高球与侧旋球飞行弧线！',
    skyBgHex: '#EDF5EC',
    fogNear: 26,
    fogFar: 64,
    hemiSkyHex: '#FFFBEB',
    hemiGroundHex: '#BBF7D0',
    hemiIntensity: 0.98,
    sunHex: '#FEF3C7',
    sunIntensity: 1.28,
    outerGroundHex: '#A7D7A9',
    deckHex: '#E6DEC8',
    apronHex: '#D6D3C9',
    courtHex: '#0F766E',
    kitchenHex: '#D97706',
    lineHex: '#FEFCE8',
    barrierWallHex: '#292524',
    barrierTrimHex: '#FBBF24',
    parasolHexA: '#B91C1C',
    parasolHexB: '#047857',
    treeTrunkHex: '#4D7C0F',
    treeLeafDarkHex: '#15803D',
    treeLeafLightHex: '#4ADE80',
  },
  crimson_arena: {
    id: 'crimson_arena',
    name: '炽阳红土大满贯馆',
    subtitle: '烈焰红土 · 大满贯黄金穹顶',
    dynamicMechanicTitle: '烈阳热风涡',
    dynamicMechanicDesc: '底线暖流气旋持续加速冲刺体力回复，甜点绿区精准回球额外获得 +25% 超频聚能！',
    skyBgHex: '#FFF1E6',
    fogNear: 28,
    fogFar: 66,
    hemiSkyHex: '#FFF8EC',
    hemiGroundHex: '#FDBA74',
    hemiIntensity: 1.0,
    sunHex: '#FFF6D8',
    sunIntensity: 1.38,
    outerGroundHex: '#B83227',
    deckHex: '#F7EFE6',
    apronHex: '#0055FF',
    courtHex: '#E04826',
    kitchenHex: '#FFBE00',
    lineHex: '#FFFFFF',
    barrierWallHex: '#8C1D24',
    barrierTrimHex: '#FFBE00',
    parasolHexA: '#FF2E54',
    parasolHexB: '#FFBE00',
    treeTrunkHex: '#7A4928',
    treeLeafDarkHex: '#00A859',
    treeLeafLightHex: '#34D399',
  },
  cyber_rooftop: {
    id: 'cyber_rooftop',
    name: '霓虹引力天台',
    subtitle: '暗夜电音 · 赛博全息赛场',
    dynamicMechanicTitle: '超频加速光环',
    dynamicMechanicDesc: '球网高空悬浮移动霓虹超频环，来球穿过光环瞬间球速飙升 +28% 并为击球方充能 +15！',
    skyBgHex: '#0F172A',
    fogNear: 24,
    fogFar: 60,
    hemiSkyHex: '#818CF8',
    hemiGroundHex: '#1E1B4B',
    hemiIntensity: 0.88,
    sunHex: '#E0F2FE',
    sunIntensity: 1.25,
    outerGroundHex: '#090D1A',
    deckHex: '#1E293B',
    apronHex: '#0F172A',
    courtHex: '#1D4ED8',
    kitchenHex: '#DB2777',
    lineHex: '#38BDF8',
    barrierWallHex: '#090D1A',
    barrierTrimHex: '#38BDF8',
    parasolHexA: '#9333EA',
    parasolHexB: '#06B6D4',
    treeTrunkHex: '#334155',
    treeLeafDarkHex: '#0284C7',
    treeLeafLightHex: '#A855F7',
  },
};

export const ARENA_THEME_IDS = Object.keys(ARENA_THEMES) as ArenaThemeId[];
