/**
 * 球体与环境物理参数（集中管理，禁止散落在业务代码中）
 * 所有动力学参数均为初始可调近似，可在物理实验室实时调整并隔离保存。
 */
export interface PhysicsConfig {
  /** 物理固定步长（秒），默认 1/120s */
  fixedDt: number;
  /** 重力加速度（m/s^2） */
  gravity: number;
  /** 球体半径（m），74mm 直径对应 0.037m */
  ballRadius: number;
  /** 球体质量（kg），约 24g */
  ballMass: number;
  /** 空气密度（kg/m^3） */
  airDensity: number;
  /** 多孔塑料球二次方空气阻力系数 */
  dragCoefficient: number;
  /** 马格努斯旋转气动升力近似系数 */
  magnusCoeff: number;
  /** 地面法向弹性恢复系数 */
  groundRestitution: number;
  /** 地面切向速度阻尼（摩擦系数近似） */
  groundFriction: number;
  /** 旋转在地面弹跳时转化为切向速度的耦合系数 */
  spinBounceCoupling: number;
  /** 球网主体碰撞后的 Z 轴反弹保留系数 */
  netDampingZ: number;
  /** 擦网顶部白边带后的速度保留系数 */
  netTapeDamping: number;
  /** 竖直反弹停止阈值（m/s） */
  restBounceThreshold: number;
  /** 落地滚动减速（m/s^2） */
  rollingFriction: number;
}

export const DEFAULT_PHYSICS_CONFIG: PhysicsConfig = {
  fixedDt: 1 / 120,
  gravity: 9.81,
  ballRadius: 0.037,
  ballMass: 0.024,
  airDensity: 1.225,
  dragCoefficient: 0.52,
  magnusCoeff: 0.00055,
  groundRestitution: 0.64,
  groundFriction: 0.18,
  spinBounceCoupling: 0.02,
  netDampingZ: 0.22,
  netTapeDamping: 0.72,
  restBounceThreshold: 0.28,
  rollingFriction: 1.8,
};

export function clonePhysicsConfig(cfg: PhysicsConfig = DEFAULT_PHYSICS_CONFIG): PhysicsConfig {
  return { ...cfg };
}
