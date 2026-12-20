import { ShotType, TimingQuality } from '../types/gameTypes';

export interface ChargeConfig {
  /** 最大蓄力时间（秒），满力后保持不归零、不自动挥拍 */
  maxChargeTime: number;
  /** 挥拍输入缓冲窗口（秒） */
  inputBufferSeconds: number;
}

export const DEFAULT_CHARGE_CONFIG: ChargeConfig = {
  maxChargeTime: 0.65,
  inputBufferSeconds: 0.1,
};

/** 右键蓄力切换为越顶高吊（Lob）的蓄力阈值 */
export const LOB_CHARGE_THRESHOLD = 0.75;

/** 左键过蓄进入地面箭头红色失控警示区的蓄力阈值 */
export const OVERCHARGE_WARNING_THRESHOLD = 0.92;

/** 地面瞄准箭头动态步法甜点绿区窗口（渲染层与击球判定层共用单一事实来源） */
export interface FootworkSweetWindow {
  stability: number;
  sweetCenterRatio: number;
  sweetHalfSpan: number;
  sweetMinRatio: number;
  sweetMaxRatio: number;
}

/**
 * 根据角色当前步法稳态系数（0.4 ~ 1.0）计算地面箭头甜点绿区起止比例：
 * - 站稳蓄力（stability = 1.0）：绿区宽阔 [0.42, 0.82]；
 * - 急跑/冰面失位（stability = 0.4）：绿区收窄 [0.525, 0.715]。
 */
export function computeFootworkSweetWindow(
  footworkStability = 1,
): FootworkSweetWindow {
  const stability = Math.min(1, Math.max(0.4, footworkStability));
  const sweetCenterRatio = 0.62;
  const sweetHalfSpan = 0.095 + ((stability - 0.4) / 0.6) * 0.105;
  return {
    stability,
    sweetCenterRatio,
    sweetHalfSpan,
    sweetMinRatio: sweetCenterRatio - sweetHalfSpan,
    sweetMaxRatio: sweetCenterRatio + sweetHalfSpan,
  };
}

/** 判断给定蓄力比例是否落在当前步法稳态对应的地面箭头甜点绿区内 */
export function isChargeInSweetSpot(
  chargeRatio: number,
  footworkStability = 1,
): boolean {
  const win = computeFootworkSweetWindow(footworkStability);
  const clamped = Math.min(1, Math.max(0, chargeRatio));
  return clamped >= win.sweetMinRatio && clamped <= win.sweetMaxRatio;
}

export const SWING_TIMING = {
  windupDuration: 0.055,
  activeDuration: 0.15,
  recoveryDuration: 0.22,
  scrambleRecoveryDuration: 0.4,
  diveDuration: 0.24,
  diveRecoveryDuration: 0.28,
  staggerDuration: 0.38,
  overdriveWindupDuration: 0.22,
} as const;

export const PLAYER_MOVE_CONFIG = {
  walkSpeed: 5.2,
  sprintSpeed: 7.4,
  acceleration: 30,
  deceleration: 26,
  chargeSpeedMultiplier: 0.65,
  swingSpeedMultiplier: 0.28,
  staminaMax: 100,
  staminaDrainPerSec: 32,
  staminaRegenPerSec: 22,
  jumpVelocity: 6.3,
  jumpGravity: 16.2,
  jumpStaminaCost: 12,
  diveSpeed: 10.6,
  diveStaminaCost: 18,
  diveReachBonus: 1.15,
} as const;

export const REACH_CONFIG = {
  /** 标准挥拍有效水平半径（米） */
  standardReachRadius: 1.12,
  /** 极限滑步/扑救（Scramble）最大水平半径（米） */
  scrambleReachRadius: 1.68,
  /** 有效击球高度下限（米） */
  minContactY: 0.08,
  /** 有效击球高度上限（米） */
  maxContactY: 2.4,
  /** 触发扣杀 Smash 的最低来球高度（米，放宽以大幅提高扣球成功率与爽感） */
  smashMinBallY: 1.18,
  /** 触发扣杀 Smash 距球网的最大允许距离（米） */
  smashMaxDistanceToNet: 6.5,
} as const;

export interface ShotTuning {
  minSpeed: number;
  maxSpeed: number;
  baseElevationDeg: number;
  /** 正值为上旋（使球下坠），负值为下旋（略微抬升） */
  spinRate: number;
  chargeExponent: number;
  errorSpreadDeg: Record<Exclude<TimingQuality, 'MISS'>, number>;
}

export const SHOT_CONFIGS: Record<ShotType, ShotTuning> = {
  drive: {
    minSpeed: 8.8,
    maxSpeed: 26.2,
    baseElevationDeg: 13.6,
    spinRate: 34,
    chargeExponent: 0.88,
    errorSpreadDeg: {
      PERFECT: 0.55,
      GOOD: 1.65,
      EARLY: 3.9,
      LATE: 3.9,
    },
  },
  dink: {
    minSpeed: 5.2,
    maxSpeed: 11.4,
    baseElevationDeg: 50.0,
    spinRate: -34,
    chargeExponent: 0.92,
    errorSpreadDeg: {
      PERFECT: 0.5,
      GOOD: 1.3,
      EARLY: 2.8,
      LATE: 2.8,
    },
  },
  lob: {
    minSpeed: 10.2,
    maxSpeed: 16.4,
    baseElevationDeg: 55.0,
    spinRate: 10,
    chargeExponent: 0.95,
    errorSpreadDeg: {
      PERFECT: 0.6,
      GOOD: 1.5,
      EARLY: 3.2,
      LATE: 3.2,
    },
  },
  smash: {
    minSpeed: 20.4,
    maxSpeed: 29.2,
    baseElevationDeg: -10.5,
    spinRate: 42,
    chargeExponent: 0.82,
    errorSpreadDeg: {
      PERFECT: 0.45,
      GOOD: 1.25,
      EARLY: 2.6,
      LATE: 2.6,
    },
  },
  serve: {
    minSpeed: 10.2,
    maxSpeed: 19.6,
    baseElevationDeg: 21.4,
    spinRate: 14,
    chargeExponent: 0.9,
    errorSpreadDeg: {
      PERFECT: 0.6,
      GOOD: 1.6,
      EARLY: 3.6,
      LATE: 3.6,
    },
  },
  curve: {
    minSpeed: 10.2,
    maxSpeed: 21.4,
    baseElevationDeg: 13.8,
    spinRate: 70,
    chargeExponent: 0.9,
    errorSpreadDeg: {
      PERFECT: 0.5,
      GOOD: 1.5,
      EARLY: 3.4,
      LATE: 3.4,
    },
  },
  overdrive: {
    minSpeed: 23.5,
    maxSpeed: 30.2,
    baseElevationDeg: 9.2,
    spinRate: 40,
    chargeExponent: 0.78,
    errorSpreadDeg: {
      PERFECT: 0.28,
      GOOD: 0.85,
      EARLY: 2.0,
      LATE: 2.0,
    },
  },
};
