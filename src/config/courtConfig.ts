import { Side, Vec3 } from '../types/gameTypes';

/**
 * 标准匹克球场地尺寸配置（单位：米，1 游戏世界单位 = 1 米）
 * 坐标系：X 横向（+X 为玩家右侧），Y 向上，Z 纵向（Z=0 为球网，玩家位于 Z>0）
 */
export const COURT_LENGTH = 13.4112; // 44 ft
export const COURT_HALF_LENGTH = COURT_LENGTH / 2; // 6.7056 m
export const COURT_WIDTH = 6.096; // 20 ft
export const COURT_HALF_WIDTH = COURT_WIDTH / 2; // 3.048 m
export const NVZ_DEPTH = 2.1336; // 7 ft（非截击区 Kitchen 深度）
export const LINE_WIDTH = 0.0508; // 2 inch 标准场线宽度
export const FOOT_RADIUS = 0.16; // 角色脚底碰撞半径（用于 Kitchen 踩线校验）

export const NET_CENTER_HEIGHT = 0.8636; // 34 inch
export const NET_SIDE_HEIGHT = 0.9144; // 36 inch
export const NET_HALF_WIDTH = 3.3528; // 22 ft 总网宽的一半

export const PLAYER_SPAWN_POS: Vec3 = { x: 0, y: 0, z: 6.45 };
export const AI_SPAWN_POS: Vec3 = { x: 0, y: 0, z: -6.45 };
export const SERVE_POS_RIGHT: Vec3 = { x: 1.5, y: 0, z: 6.95 };

/** 玩家活动边界（允许退到底线后方与边线外侧接球，限制不过网） */
export const PLAYER_BOUNDS = {
  minX: -4.9,
  maxX: 4.9,
  minZ: 0.42,
  maxZ: 9.4,
} as const;

/** AI 活动边界（位于 Z<0 半场，与玩家对称） */
export const AI_BOUNDS = {
  minX: -4.9,
  maxX: 4.9,
  minZ: -9.4,
  maxZ: -0.42,
} as const;

export interface CourtBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** 计算横坐标 x 处的标准球网高度（从中心 0.8636m 平滑过渡到两端 0.9144m） */
export function getNetHeightAtX(x: number): number {
  const ratio = Math.min(Math.abs(x) / NET_HALF_WIDTH, 1);
  return NET_CENTER_HEIGHT + (NET_SIDE_HEIGHT - NET_CENTER_HEIGHT) * ratio * ratio;
}

export interface ServePlacement {
  serverPos: Vec3;
  receiverPos: Vec3;
  serverSideSignX: 1 | -1;
  targetBoxSignX: 1 | -1;
  sideLabel: '右侧偶数区' | '左侧奇数区';
}

/**
 * 根据当前发球方与发球方得分，计算单打发球与接发站位（偶右奇左 + 对角发球区）
 */
export function getServePositions(server: Side, serverScore: number): ServePlacement {
  const isEven = serverScore % 2 === 0;
  const sideLabel: ServePlacement['sideLabel'] = isEven ? '右侧偶数区' : '左侧奇数区';

  if (server === 'player') {
    // 玩家面向 -Z：右侧为 +X，左侧为 -X；对角发球目标区 X 符号相反
    const serverSideSignX: 1 | -1 = isEven ? 1 : -1;
    const targetBoxSignX: 1 | -1 = isEven ? -1 : 1;
    return {
      serverPos: { x: serverSideSignX * 1.52, y: 0, z: 6.98 },
      receiverPos: { x: targetBoxSignX * 1.52, y: 0, z: -6.55 },
      serverSideSignX,
      targetBoxSignX,
      sideLabel,
    };
  }

  // AI 面向 +Z：其右侧为 -X，左侧为 +X
  const serverSideSignX: 1 | -1 = isEven ? -1 : 1;
  const targetBoxSignX: 1 | -1 = isEven ? 1 : -1;
  return {
    serverPos: { x: serverSideSignX * 1.52, y: 0, z: -6.98 },
    receiverPos: { x: targetBoxSignX * 1.52, y: 0, z: 6.55 },
    serverSideSignX,
    targetBoxSignX,
    sideLabel,
  };
}
