import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  COURT_HALF_LENGTH,
  COURT_HALF_WIDTH,
  COURT_LENGTH,
  COURT_WIDTH,
  LINE_WIDTH,
  NET_CENTER_HEIGHT,
  NET_HALF_WIDTH,
  NET_SIDE_HEIGHT,
  NVZ_DEPTH,
  getNetHeightAtX,
} from '../config/courtConfig';
import {
  ArenaThemeId,
  BreakBeacon,
  CourtHazardZone,
  Vec3,
} from '../types/gameTypes';
import {
  ArenaExtraPropSlot,
  InstancedModelPart,
  NormalizedCharacterAsset,
  ScenePropSlot,
  disposeObject3DResources,
  extractInstancedModelParts,
  extractSpectatorPoseParts,
} from './gltfModelAdapter';
import {
  ArenaTextureBundle,
  getArenaTextureBundle,
} from './proceduralCourtTextures';

export type CrowdMood = 'idle' | 'point_cheer' | 'victory_cheer';

interface PropSlotPair {
  procedural: THREE.Group;
  custom: THREE.Group;
}

interface ExtraPropSlotPair extends PropSlotPair {
  /** 可选自定义缩放（如南侧低围挡控高防遮挡） */
  customScale?: [number, number, number];
  /** 可选水平平铺跨度（米）：用于沿围挡长边自动多块等距拼接 LED 广告牌，拒绝拉扁变形 */
  tileSpan?: number;
}

interface WindParticle {
  mesh: THREE.Mesh;
  speedScale: number;
  bobOffset: number;
}

interface SpectatorSeat {
  x: number;
  y: number;
  z: number;
  baseYaw: number;
  phase: number;
  waveOrder: number;
  scale: number;
  headRadius: number;
}

interface ConfettiPiece {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  swayPhase: number;
}

interface StadiumPalette {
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
  barrierTrimHex: string;
  stadiumWallHex: string;
  stadiumSeatHex: string;
  stadiumTrimHex: string;
  stadiumRoofHex: string;
  stadiumPillarHex: string;
  lightColumnHex: string;
  parasolHexA: string;
  parasolHexB: string;
  treeTrunkHex: string;
  treeLeafDarkHex: string;
  treeLeafLightHex: string;
}

/** 高饱和纯色系列三大主题体育馆色板（纯粹明快、丝缎高级质感，拒绝灰脏淡彩与儿童绘本感） */
const STADIUM_PALETTES: Record<ArenaThemeId, StadiumPalette> = {
  sunshine_coast: {
    skyBgHex: '#59C7FF',
    fogNear: 42,
    fogFar: 98,
    hemiSkyHex: '#FFFFFF',
    hemiGroundHex: '#C7E2FF',
    hemiIntensity: 1.06,
    sunHex: '#FFFDF4',
    sunIntensity: 1.28,
    outerGroundHex: '#00C46A',
    deckHex: '#F3F7FD',
    apronHex: '#18A0FB',
    courtHex: '#0B57D0',
    kitchenHex: '#FF542E',
    lineHex: '#FFFFFF',
    barrierTrimHex: '#FFBE2E',
    stadiumWallHex: '#F8FBFF',
    stadiumSeatHex: '#155EEF',
    stadiumTrimHex: '#00C2FF',
    stadiumRoofHex: '#FFFFFF',
    stadiumPillarHex: '#E6F0FF',
    lightColumnHex: '#FFBE00',
    parasolHexA: '#FF3B5C',
    parasolHexB: '#0B57D0',
    treeTrunkHex: '#7A4B2A',
    treeLeafDarkHex: '#00B85C',
    treeLeafLightHex: '#00E676',
  },
  bamboo_courtyard: {
    skyBgHex: '#8AEBC4',
    fogNear: 40,
    fogFar: 96,
    hemiSkyHex: '#FFFFFF',
    hemiGroundHex: '#B2F5D8',
    hemiIntensity: 1.04,
    sunHex: '#FFF8DE',
    sunIntensity: 1.2,
    outerGroundHex: '#009E60',
    deckHex: '#EDF7F1',
    apronHex: '#008C60',
    courtHex: '#00A86B',
    kitchenHex: '#FFAD00',
    lineHex: '#FFFFFF',
    barrierTrimHex: '#FFBE00',
    stadiumWallHex: '#F7FCF9',
    stadiumSeatHex: '#00C968',
    stadiumTrimHex: '#FFBE00',
    stadiumRoofHex: '#0F1B35',
    stadiumPillarHex: '#009E60',
    lightColumnHex: '#FFBE00',
    parasolHexA: '#FF2E54',
    parasolHexB: '#00C968',
    treeTrunkHex: '#00854A',
    treeLeafDarkHex: '#00A859',
    treeLeafLightHex: '#25E680',
  },
  crimson_arena: {
    skyBgHex: '#FFD5A8',
    fogNear: 42,
    fogFar: 98,
    hemiSkyHex: '#FFFFFF',
    hemiGroundHex: '#FFBA82',
    hemiIntensity: 1.06,
    sunHex: '#FFF6D8',
    sunIntensity: 1.26,
    outerGroundHex: '#C93822',
    deckHex: '#FFF6EC',
    apronHex: '#0055FF',
    courtHex: '#E8452A',
    kitchenHex: '#FFBE00',
    lineHex: '#FFFFFF',
    barrierTrimHex: '#FFBE00',
    stadiumWallHex: '#FFFFFF',
    stadiumSeatHex: '#E8452A',
    stadiumTrimHex: '#FFBE00',
    stadiumRoofHex: '#FFFFFF',
    stadiumPillarHex: '#FFF2E0',
    lightColumnHex: '#FFBE00',
    parasolHexA: '#E8452A',
    parasolHexB: '#FFBE00',
    treeTrunkHex: '#7A4928',
    treeLeafDarkHex: '#00A859',
    treeLeafLightHex: '#25E680',
  },
  cyber_rooftop: {
    skyBgHex: '#151B4D',
    fogNear: 38,
    fogFar: 94,
    hemiSkyHex: '#B8C4FF',
    hemiGroundHex: '#251D6B',
    hemiIntensity: 1.02,
    sunHex: '#E8F6FF',
    sunIntensity: 1.18,
    outerGroundHex: '#0F1B35',
    deckHex: '#142347',
    apronHex: '#1B2A6B',
    courtHex: '#1548EB',
    kitchenHex: '#FF1E6E',
    lineHex: '#FFFFFF',
    barrierTrimHex: '#00D1FF',
    stadiumWallHex: '#16254A',
    stadiumSeatHex: '#7B2FFF',
    stadiumTrimHex: '#00D1FF',
    stadiumRoofHex: '#0F1B35',
    stadiumPillarHex: '#24366B',
    lightColumnHex: '#00D1FF',
    parasolHexA: '#7B2FFF',
    parasolHexB: '#00D1FF',
    treeTrunkHex: '#2C3F70',
    treeLeafDarkHex: '#0099FF',
    treeLeafLightHex: '#7B2FFF',
  },
};

/** 观众高饱和纯色系列潮流运动应援服 */
const SPECTATOR_SHIRT_COLORS = [
  '#0066FF',
  '#FF2E54',
  '#FFBE00',
  '#00C968',
  '#00D1FF',
  '#7B2FFF',
  '#FF6B00',
  '#C4FF0E',
  '#FFFFFF',
  '#FF1E8E',
];

const SPECTATOR_SKIN_COLORS = [
  '#FFE4D2',
  '#FFD8BE',
  '#FFECE0',
  '#F2C6A8',
  '#FFFFFF',
  '#FAD7C0',
];

/** 观众手中高饱和纯色荧光应援棒 & 胜利礼花纯色序列 */
const SPECTATOR_PROP_COLORS = [
  '#C4FF0E',
  '#00D1FF',
  '#FF2E54',
  '#FFBE00',
  '#7B2FFF',
  '#00E676',
];

/**
 * 360° 环抱式高饱和纯色潮玩体育馆与欢呼观众席渲染器
 * - 四面多层阶梯围合大看台（北侧主看台 + 电竞级 LED 计分大屏 + 弧形顶棚与光束、东西对称看台与四角观赛塔楼、南侧低矮通透环廊看台确保竞技视角零遮挡）；
 * - 168 名高性能 InstancedMesh 潮玩应援观众，支持 idle 呼吸观赛、point_cheer 兴奋拍手弹跳、victory_cheer 全场起立(+0.38m)同步波浪蹦跳 + 高举挥舞荧光棒 + 120 片高饱和纯色庆典礼花；
 * - 支持阳光海滨、竹韵国潮、星霓电音三大高饱和纯色丝缎主题实时换肤。
 */
export class CourtRenderer {
  private readonly scene: THREE.Scene;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly dirLight: THREE.DirectionalLight;

  // 丝缎哑光潮玩共用材质（roughness 0.50~0.85, metalness 0.02~0.14，拒绝油腻塑料反光）
  private readonly parkLawnMat: THREE.MeshStandardMaterial;
  private readonly sandstoneDeckMat: THREE.MeshStandardMaterial;
  private readonly apronMat: THREE.MeshStandardMaterial;
  private readonly courtMat: THREE.MeshStandardMaterial;
  private readonly kitchenMat: THREE.MeshStandardMaterial;
  private readonly lineMat: THREE.MeshBasicMaterial;
  private readonly barrierWallMat: THREE.MeshStandardMaterial;
  private readonly barrierTrimMat: THREE.MeshStandardMaterial;
  private readonly stadiumWallMat: THREE.MeshStandardMaterial;
  private readonly stadiumSeatMat: THREE.MeshStandardMaterial;
  private readonly stadiumTrimMat: THREE.MeshStandardMaterial;
  private readonly stadiumRoofMat: THREE.MeshStandardMaterial;
  private readonly stadiumPillarMat: THREE.MeshStandardMaterial;
  private readonly scoreboardScreenMat: THREE.MeshBasicMaterial;
  private readonly warmLightColumnMat: THREE.MeshBasicMaterial;
  private readonly parasolMatA: THREE.MeshStandardMaterial;
  private readonly parasolMatB: THREE.MeshStandardMaterial;
  private readonly treeTrunkMat: THREE.MeshStandardMaterial;
  private readonly treeLeafDarkMat: THREE.MeshStandardMaterial;
  private readonly treeLeafLightMat: THREE.MeshStandardMaterial;
  private readonly plazaRingMat: THREE.MeshBasicMaterial;
  private readonly skyDomeMat: THREE.MeshBasicMaterial;

  // 四大主题专属装饰组
  private readonly coastDecorGroup = new THREE.Group();
  private readonly bambooDecorGroup = new THREE.Group();
  private readonly crimsonDecorGroup = new THREE.Group();
  private readonly cyberDecorGroup = new THREE.Group();
  private readonly buntingMeshes: THREE.Object3D[] = [];
  private readonly lanternMeshes: THREE.Object3D[] = [];
  private readonly crimsonTorches: THREE.Object3D[] = [];
  private readonly starArchRings: THREE.Object3D[] = [];
  private readonly cyberDrones: THREE.Object3D[] = [];

  // 168 名高密度实例化潮玩观众席 + 120 片高饱和纯色庆典礼花系统
  private readonly crowdSeats: SpectatorSeat[] = [];
  private crowdHeadInst!: THREE.InstancedMesh;
  private crowdEyeLInst!: THREE.InstancedMesh;
  private crowdEyeRInst!: THREE.InstancedMesh;
  private crowdBodyInst!: THREE.InstancedMesh;
  private crowdArmLInst!: THREE.InstancedMesh;
  private crowdArmRInst!: THREE.InstancedMesh;
  private crowdPropInst!: THREE.InstancedMesh;

  // 支持 3 种外部 3D 观众 GLB 变体高性能实例化（离线烘焙真实屈膝端坐姿 + 夺冠起立举臂欢呼姿，自动均分 168 席位）
  private readonly customSpectatorParts: Array<InstancedModelPart[] | null> = [
    null,
    null,
    null,
  ];
  private readonly customSpectatorStandingParts: Array<InstancedModelPart[] | null> = [
    null,
    null,
    null,
  ];
  private readonly customSpectatorMeshes: Array<THREE.InstancedMesh[] | null> = [
    null,
    null,
    null,
  ];
  private readonly customSpectatorStandingMeshes: Array<THREE.InstancedMesh[] | null> = [
    null,
    null,
    null,
  ];
  private readonly customSpectatorSeatIndices: Array<number[]> = [[], [], []];
  // 168 张看台实体座椅：默认采用四脚镂空简洁程序座椅，挂载 scene_stadium_seat.glb 后自动切换为独立建模三维座椅
  private readonly proceduralStadiumSeatsGroup = new THREE.Group();
  private customStadiumSeatParts: InstancedModelPart[] | null = null;
  private customStadiumSeatMeshes: THREE.InstancedMesh[] | null = null;

  private readonly confettiPieces: ConfettiPiece[] = [];
  private confettiInst!: THREE.InstancedMesh;
  private readonly tempDummy = new THREE.Object3D();

  private crowdState: CrowdMood = 'idle';
  private crowdAnimTime = 0;
  private crowdStandBlend = 0;
  private pointCheerTimer = 0;
  private crowdTickedViaUpdate = false;
  private umpireTickedThisFrame = false;
  private lastBallPos: Vec3 | undefined;
  private currentThemeId: ArenaThemeId = 'sunshine_coast';
  private activeTexBundle: ArenaTextureBundle | null = null;

  // 动态赛场覆盖物与设施
  private readonly hazardsRoot = new THREE.Group();
  private readonly hazardVisuals = new Map<number, THREE.Group>();
  private readonly beaconGroup = new THREE.Group();
  private readonly portalRingGroup = new THREE.Group();
  private readonly windGroup = new THREE.Group();
  private readonly windParticles: WindParticle[] = [];
  private readonly podiumGroup = new THREE.Group();
  private readonly trophyCupGroup = new THREE.Group();

  private readonly machineGroup: THREE.Group;
  private readonly machineHead: THREE.Mesh;
  private readonly serviceHighlightMesh: THREE.Mesh;

  private readonly umpireBodyGroup = new THREE.Group();
  private readonly umpireHeadPivot = new THREE.Group();
  private umpireGoodArm = new THREE.Group();
  private umpireFaultArm = new THREE.Group();
  private customUmpireAsset: NormalizedCharacterAsset | null = null;
  private hasCustomChair = false;
  private readonly umpireRigPose: Record<string, [number, number, number]> = {};
  private readonly tempUmpireEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tempUmpireDeltaQuat = new THREE.Quaternion();
  private readonly tempUmpireLocalQuat = new THREE.Quaternion();

  private readonly propSlots: Record<ScenePropSlot, PropSlotPair[]> = {
    umpire: [],
    chair: [],
    machine: [],
    bench: [],
    parasol: [],
    tree: [],
  };

  private readonly extraPropSlots: Record<
    ArenaExtraPropSlot,
    ExtraPropSlotPair[]
  > = {
    billboard: [],
    trophy: [],
    podium: [],
    scoreboard: [],
    lantern: [],
    palm: [],
    torch: [],
    neonRing: [],
  };

  private pulseTime = 0;
  private callKind: 'good' | 'fault' | null = null;
  private callTimer = 0;
  private targetHeadYaw = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    const initPal = STADIUM_PALETTES.sunshine_coast;

    // 1. 清透高饱和天光、全景天空穹顶与阴影主光源
    scene.background = new THREE.Color(initPal.skyBgHex);
    scene.fog = new THREE.Fog(
      initPal.skyBgHex,
      initPal.fogNear,
      initPal.fogFar,
    );

    this.skyDomeMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(76, 40, 24),
      this.skyDomeMat,
    );
    skyDome.renderOrder = -10;
    scene.add(skyDome);

    this.hemiLight = new THREE.HemisphereLight(
      initPal.hemiSkyHex,
      initPal.hemiGroundHex,
      initPal.hemiIntensity,
    );
    this.hemiLight.position.set(0, 20, 0);
    scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(
      initPal.sunHex,
      initPal.sunIntensity,
    );
    this.dirLight.position.set(10, 19, 12);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(1024, 1024);
    this.dirLight.shadow.camera.near = 1;
    this.dirLight.shadow.camera.far = 52;
    this.dirLight.shadow.camera.left = -15;
    this.dirLight.shadow.camera.right = 15;
    this.dirLight.shadow.camera.top = 16;
    this.dirLight.shadow.camera.bottom = -16;
    this.dirLight.shadow.bias = -0.0006;
    scene.add(this.dirLight);

    // 2. 高饱和纯色锦标赛地面层级
    this.parkLawnMat = new THREE.MeshStandardMaterial({
      color: initPal.outerGroundHex,
      roughness: 0.85,
      metalness: 0.02,
    });
    const parkLawn = new THREE.Mesh(
      new THREE.PlaneGeometry(100, 100),
      this.parkLawnMat,
    );
    parkLawn.rotation.x = -Math.PI / 2;
    parkLawn.position.y = -0.018;
    parkLawn.receiveShadow = true;
    scene.add(parkLawn);

    this.sandstoneDeckMat = new THREE.MeshStandardMaterial({
      color: initPal.deckHex,
      roughness: 0.72,
      metalness: 0.04,
    });
    const sandstoneDeck = new THREE.Mesh(
      new THREE.PlaneGeometry(32, 36),
      this.sandstoneDeckMat,
    );
    sandstoneDeck.rotation.x = -Math.PI / 2;
    sandstoneDeck.position.y = -0.006;
    sandstoneDeck.receiveShadow = true;
    scene.add(sandstoneDeck);

    this.plazaRingMat = new THREE.MeshBasicMaterial({
      color: initPal.stadiumTrimHex,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const innerRing = new THREE.Mesh(
      new THREE.RingGeometry(17.5, 18.2, 64),
      this.plazaRingMat,
    );
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = -0.012;
    scene.add(innerRing);

    this.apronMat = new THREE.MeshStandardMaterial({
      color: initPal.apronHex,
      roughness: 0.72,
      metalness: 0.04,
    });
    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(14.8, 21.4),
      this.apronMat,
    );
    apron.rotation.x = -Math.PI / 2;
    apron.receiveShadow = true;
    scene.add(apron);

    this.courtMat = new THREE.MeshStandardMaterial({
      color: initPal.courtHex,
      roughness: 0.66,
      metalness: 0.05,
    });
    const courtMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(COURT_WIDTH, COURT_LENGTH),
      this.courtMat,
    );
    courtMesh.rotation.x = -Math.PI / 2;
    courtMesh.position.y = 0.001;
    courtMesh.receiveShadow = true;
    scene.add(courtMesh);

    this.kitchenMat = new THREE.MeshStandardMaterial({
      color: initPal.kitchenHex,
      roughness: 0.66,
      metalness: 0.05,
    });
    const kitchenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(COURT_WIDTH, NVZ_DEPTH * 2),
      this.kitchenMat,
    );
    kitchenMesh.rotation.x = -Math.PI / 2;
    kitchenMesh.position.y = 0.002;
    kitchenMesh.receiveShadow = true;
    scene.add(kitchenMesh);

    // 3. 纯白标准米制球场线
    this.lineMat = new THREE.MeshBasicMaterial({ color: initPal.lineHex });
    const addLine = (w: number, d: number, x: number, z: number): void => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), this.lineMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, 0.004, z);
      scene.add(mesh);
    };

    addLine(LINE_WIDTH, COURT_LENGTH + LINE_WIDTH, -COURT_HALF_WIDTH, 0);
    addLine(LINE_WIDTH, COURT_LENGTH + LINE_WIDTH, COURT_HALF_WIDTH, 0);
    addLine(COURT_WIDTH + LINE_WIDTH, LINE_WIDTH, 0, -COURT_HALF_LENGTH);
    addLine(COURT_WIDTH + LINE_WIDTH, LINE_WIDTH, 0, COURT_HALF_LENGTH);
    addLine(COURT_WIDTH, LINE_WIDTH, 0, -NVZ_DEPTH);
    addLine(COURT_WIDTH, LINE_WIDTH, 0, NVZ_DEPTH);

    const serviceLen = COURT_HALF_LENGTH - NVZ_DEPTH;
    const serviceMidZ = NVZ_DEPTH + serviceLen / 2;
    addLine(LINE_WIDTH, serviceLen, 0, -serviceMidZ);
    addLine(LINE_WIDTH, serviceLen, 0, serviceMidZ);

    this.serviceHighlightMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(
        COURT_HALF_WIDTH - LINE_WIDTH,
        serviceLen - LINE_WIDTH,
      ),
      new THREE.MeshBasicMaterial({
        color: '#C4FF0E',
        transparent: true,
        opacity: 0.34,
      }),
    );
    this.serviceHighlightMesh.rotation.x = -Math.PI / 2;
    this.serviceHighlightMesh.position.set(
      -COURT_HALF_WIDTH / 2,
      0.003,
      -serviceMidZ,
    );
    this.serviceHighlightMesh.visible = false;
    scene.add(this.serviceHighlightMesh);

    // 4. 初始化全馆顺滑丝缎潮玩材质（roughness 0.50~0.68, metalness 0.04~0.14）
    this.barrierWallMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.56,
      metalness: 0.06,
    });
    this.barrierTrimMat = new THREE.MeshStandardMaterial({
      color: initPal.barrierTrimHex,
      roughness: 0.5,
      metalness: 0.08,
    });
    this.stadiumWallMat = new THREE.MeshStandardMaterial({
      color: initPal.stadiumWallHex,
      roughness: 0.58,
      metalness: 0.05,
    });
    this.stadiumSeatMat = new THREE.MeshStandardMaterial({
      color: initPal.stadiumSeatHex,
      roughness: 0.54,
      metalness: 0.06,
    });
    this.stadiumTrimMat = new THREE.MeshStandardMaterial({
      color: initPal.stadiumTrimHex,
      roughness: 0.5,
      metalness: 0.1,
    });
    this.stadiumRoofMat = new THREE.MeshStandardMaterial({
      color: initPal.stadiumRoofHex,
      roughness: 0.56,
      metalness: 0.05,
    });
    this.stadiumPillarMat = new THREE.MeshStandardMaterial({
      color: initPal.stadiumPillarHex,
      roughness: 0.56,
      metalness: 0.08,
    });
    this.scoreboardScreenMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
    });
    this.warmLightColumnMat = new THREE.MeshBasicMaterial({
      color: initPal.lightColumnHex,
      transparent: true,
      opacity: 0.15,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.parasolMatA = new THREE.MeshStandardMaterial({
      color: initPal.parasolHexA,
      roughness: 0.56,
      metalness: 0.05,
    });
    this.parasolMatB = new THREE.MeshStandardMaterial({
      color: initPal.parasolHexB,
      roughness: 0.56,
      metalness: 0.05,
    });
    this.treeTrunkMat = new THREE.MeshStandardMaterial({
      color: initPal.treeTrunkHex,
      roughness: 0.72,
      metalness: 0.03,
    });
    this.treeLeafDarkMat = new THREE.MeshStandardMaterial({
      color: initPal.treeLeafDarkHex,
      roughness: 0.62,
      metalness: 0.04,
    });
    this.treeLeafLightMat = new THREE.MeshStandardMaterial({
      color: initPal.treeLeafLightHex,
      roughness: 0.58,
      metalness: 0.04,
    });

    // 5. 建造球网、内场广告围挡、360°环抱大体育馆、168名应援观众席、礼花、三大主题置景与场边设施
    this.buildNet(scene);
    this.buildPerimeterBarriers(scene);
    this.buildStadiumBowl(scene);
    this.buildInstancedCrowd(scene);
    this.buildVictoryConfetti(scene);
    this.buildParkProps(scene);
    this.buildThemeExclusiveDecor(scene);
    this.buildUmpire(scene);
    this.buildDynamicOverlays(scene);

    // 6. 潮玩竞技发球机
    this.machineGroup = new THREE.Group();
    this.machineGroup.position.set(0, 0, -6.1);
    const procMachine = new THREE.Group();
    const customMachine = new THREE.Group();
    const machineNavyMat = new THREE.MeshStandardMaterial({
      color: '#0F1B35',
      roughness: 0.52,
      metalness: 0.12,
    });
    const machineCyanMat = new THREE.MeshStandardMaterial({
      color: '#00D1FF',
      roughness: 0.5,
      metalness: 0.1,
    });
    const machineLimeMat = new THREE.MeshStandardMaterial({
      color: '#C4FF0E',
      roughness: 0.5,
      metalness: 0.08,
    });
    const baseBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.34, 0.68, 20),
      machineNavyMat,
    );
    baseBody.position.y = 0.34;
    baseBody.castShadow = true;
    procMachine.add(baseBody);

    const domeTop = new THREE.Mesh(
      new THREE.SphereGeometry(0.3, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
      machineCyanMat,
    );
    domeTop.position.y = 0.66;
    procMachine.add(domeTop);

    const trimRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.305, 0.032, 10, 24),
      machineLimeMat,
    );
    trimRing.rotation.x = Math.PI / 2;
    trimRing.position.y = 0.64;
    procMachine.add(trimRing);

    this.machineHead = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.17, 0.42, 16),
      machineLimeMat,
    );
    this.machineHead.rotation.x = Math.PI * 0.36;
    this.machineHead.position.set(0, 0.84, 0.16);
    this.machineHead.castShadow = true;
    procMachine.add(this.machineHead);

    this.machineGroup.add(procMachine, customMachine);
    this.propSlots.machine.push({
      procedural: procMachine,
      custom: customMachine,
    });
    scene.add(this.machineGroup);

    this.setArenaTheme('sunshine_coast');
    this.updateCrowdTransforms(0);
  }

  /**
   * 设置体育馆全场观众情绪状态：
   * - 'idle': 落座轻柔摇摆呼吸并随球转头；
   * - 'point_cheer': 兴奋拍手弹跳约 1.65s 后平滑回落；
   * - 'victory_cheer': 全场起立(+0.38m) + 同步波浪式高频蹦跳 + 高举挥舞荧光棒 + 120 片纯色庆典礼花飘洒 + LED 大屏切换冠军庆典！
   */
  public setCrowdState(mood: CrowdMood): void {
    const prev = this.crowdState;
    this.crowdState = mood;
    if (mood === 'point_cheer') {
      this.pointCheerTimer = 1.65;
    } else if (mood === 'idle') {
      this.pointCheerTimer = 0;
    }
    if (mood === 'victory_cheer' && prev !== 'victory_cheer') {
      this.resetConfettiBurst();
    }
    this.confettiInst.visible = mood === 'victory_cheer';
    this.syncScoreboardTexture();
  }

  public getCrowdState(): CrowdMood {
    return this.crowdState;
  }

  /**
   * 实时驱动体育馆观众动画、庆典礼花与彩旗/灯笼微风动效（兼容 1/2/3 参数调用）
   */
  public update(
    dt: number,
    windSpeedXOrBallPos?: number | Vec3,
    ballPos?: Vec3,
  ): void {
    let windSpeedX = 0;
    let resolvedBallPos = ballPos;
    if (typeof windSpeedXOrBallPos === 'number') {
      windSpeedX = windSpeedXOrBallPos;
    } else if (windSpeedXOrBallPos) {
      resolvedBallPos = windSpeedXOrBallPos;
    }
    if (resolvedBallPos) {
      this.lastBallPos = resolvedBallPos;
    }
    this.crowdTickedViaUpdate = true;
    this.stepCrowdAndConfetti(dt, this.lastBallPos);
    this.stepStadiumDecor(dt, windSpeedX);
    if (!this.umpireTickedThisFrame) {
      this.pulseMachine(dt, this.lastBallPos);
    }
    this.umpireTickedThisFrame = false;
  }

  private syncScoreboardTexture(): void {
    if (!this.activeTexBundle) return;
    this.scoreboardScreenMat.map =
      this.crowdState === 'victory_cheer'
        ? this.activeTexBundle.scoreboardVictoryTex
        : this.activeTexBundle.scoreboardTex;
    this.scoreboardScreenMat.needsUpdate = true;
  }

  /**
   * 实时切换三大高饱和纯色潮玩体育馆（阳光海滨蓝 / 竹韵翡翠金 / 星霓电音紫）
   */
  public setArenaTheme(themeId: ArenaThemeId): void {
    this.currentThemeId = themeId;
    const pal = STADIUM_PALETTES[themeId];
    this.scene.background = new THREE.Color(pal.skyBgHex);
    this.scene.fog = new THREE.Fog(pal.skyBgHex, pal.fogNear, pal.fogFar);

    this.hemiLight.color.set(pal.hemiSkyHex);
    this.hemiLight.groundColor.set(pal.hemiGroundHex);
    this.hemiLight.intensity = pal.hemiIntensity;

    this.dirLight.color.set(pal.sunHex);
    this.dirLight.intensity = pal.sunIntensity;

    const texBundle = getArenaTextureBundle(themeId);
    this.activeTexBundle = texBundle;
    if (texBundle) {
      this.skyDomeMat.map = texBundle.skyDomeTex;
      this.skyDomeMat.color.set('#FFFFFF');
      this.skyDomeMat.needsUpdate = true;

      this.parkLawnMat.map = texBundle.outerGroundTex;
      this.parkLawnMat.color.set('#FFFFFF');
      this.parkLawnMat.needsUpdate = true;

      this.sandstoneDeckMat.map = texBundle.deckTex;
      this.sandstoneDeckMat.color.set('#FFFFFF');
      this.sandstoneDeckMat.needsUpdate = true;

      this.apronMat.map = texBundle.apronTex;
      this.apronMat.color.set('#FFFFFF');
      this.apronMat.needsUpdate = true;

      this.courtMat.map = texBundle.courtTex;
      this.courtMat.bumpMap = texBundle.courtBumpTex;
      this.courtMat.bumpScale = 0.01;
      this.courtMat.color.set('#FFFFFF');
      this.courtMat.needsUpdate = true;

      this.kitchenMat.map = texBundle.kitchenTex;
      this.kitchenMat.bumpMap = texBundle.courtBumpTex;
      this.kitchenMat.bumpScale = 0.01;
      this.kitchenMat.color.set('#FFFFFF');
      this.kitchenMat.needsUpdate = true;

      this.barrierWallMat.map = texBundle.barrierAdTex;
      this.barrierWallMat.color.set('#FFFFFF');
      this.barrierWallMat.needsUpdate = true;

      this.stadiumWallMat.map = texBundle.stadiumWallTex;
      this.stadiumWallMat.color.set('#FFFFFF');
      this.stadiumWallMat.needsUpdate = true;

      this.syncScoreboardTexture();
    } else {
      this.skyDomeMat.color.set(pal.skyBgHex);
      this.parkLawnMat.color.set(pal.outerGroundHex);
      this.sandstoneDeckMat.color.set(pal.deckHex);
      this.apronMat.color.set(pal.apronHex);
      this.courtMat.color.set(pal.courtHex);
      this.kitchenMat.color.set(pal.kitchenHex);
      this.barrierWallMat.color.set(pal.stadiumWallHex);
      this.stadiumWallMat.color.set(pal.stadiumWallHex);
    }

    this.lineMat.color.set(pal.lineHex);
    this.barrierTrimMat.color.set(pal.barrierTrimHex);
    this.stadiumSeatMat.color.set(pal.stadiumSeatHex);
    this.stadiumTrimMat.color.set(pal.stadiumTrimHex);
    this.stadiumRoofMat.color.set(pal.stadiumRoofHex);
    this.stadiumPillarMat.color.set(pal.stadiumPillarHex);
    this.warmLightColumnMat.color.set(pal.lightColumnHex);
    this.warmLightColumnMat.opacity = themeId === 'cyber_rooftop' ? 0.2 : 0.12;
    this.parasolMatA.color.set(pal.parasolHexA);
    this.parasolMatB.color.set(pal.parasolHexB);
    this.treeTrunkMat.color.set(pal.treeTrunkHex);
    this.treeLeafDarkMat.color.set(pal.treeLeafDarkHex);
    this.treeLeafLightMat.color.set(pal.treeLeafLightHex);
    this.plazaRingMat.color.set(pal.stadiumTrimHex);

    this.coastDecorGroup.visible = themeId === 'sunshine_coast';
    this.bambooDecorGroup.visible = themeId === 'bamboo_courtyard';
    this.crimsonDecorGroup.visible = themeId === 'crimson_arena';
    this.cyberDecorGroup.visible = themeId === 'cyber_rooftop';
  }

  /**
   * 建造 360° 环抱式大圆角多层阶梯专业潮玩体育馆
   * - 北侧主看台 (z < -10.5m)：4 层阶梯 + 巨型 LED 计分屏 + 弧形顶棚与光柱
   * - 东/西侧看台 (|x| > 7.8m)：对称 4 层阶梯 + 弧形顶棚 + 四角圆弧观赛塔楼
   * - 南侧后方低矮环廊看台 (z > 11.2m)：严格压低 <= 2.0m 且中央视窗低至 0.70m，确保竞技视角零像素遮挡！
   */
  private buildStadiumBowl(scene: THREE.Scene): void {
    const bowl = new THREE.Group();

    const addRoundedRail = (
      x: number,
      y: number,
      z: number,
      length: number,
      alongZ: boolean,
      radius = 0.09,
    ): void => {
      const rail = new THREE.Mesh(
        new THREE.CapsuleGeometry(radius, Math.max(0.1, length - radius * 2), 6, 12),
        this.stadiumTrimMat,
      );
      if (alongZ) {
        rail.rotation.x = Math.PI / 2;
      } else {
        rail.rotation.z = Math.PI / 2;
      }
      rail.position.set(x, y, z);
      bowl.add(rail);
    };

    const addLightLampWithBeam = (x: number, y: number, z: number): void => {
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 12, 10),
        new THREE.MeshBasicMaterial({ color: '#FFFFFF' }),
      );
      lamp.position.set(x, y, z);
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.32, 0.16, 12),
        this.stadiumTrimMat,
      );
      cap.position.set(x, y + 0.18, z);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 1.35, 3.6, 14, 1, true),
        this.warmLightColumnMat,
      );
      beam.position.set(x, y - 1.85, z);
      bowl.add(lamp, cap, beam);
    };

    // ---------------- A. 北侧远端主看台 (z < -10.5m) ----------------
    const northWidth = 17.0;
    const northFrontWall = new THREE.Mesh(
      new THREE.BoxGeometry(northWidth, 0.94, 0.42),
      this.stadiumWallMat,
    );
    northFrontWall.position.set(0, 0.47, -10.65);
    northFrontWall.receiveShadow = true;
    bowl.add(northFrontWall);
    addRoundedRail(0, 0.98, -10.65, northWidth + 0.2, false, 0.1);

    for (let r = 0; r < 4; r++) {
      const rowZ = -11.4 - r * 1.2;
      const tierTopY = 0.72 + r * 0.76;
      const riser = new THREE.Mesh(
        new THREE.BoxGeometry(northWidth + r * 0.7, tierTopY, 1.18),
        this.stadiumWallMat,
      );
      riser.position.set(0, tierTopY / 2, rowZ);
      riser.receiveShadow = true;
      bowl.add(riser);

      const cols = 15;
      const spanX = 14.4 + r * 0.45;
      for (let c = 0; c < cols; c++) {
        const sx = -spanX / 2 + (c / (cols - 1)) * spanX;
        this.crowdSeats.push({
          x: sx,
          y: tierTopY,
          z: rowZ - 0.14,
          baseYaw: 0,
          phase: r * 1.13 + c * 0.47,
          waveOrder: c * 0.28 + r * 0.18,
          scale: 0.92 + ((r * 7 + c * 13) % 5) * 0.04,
          headRadius: 0.22,
        });
      }
    }

    const northBackWall = new THREE.Mesh(
      new THREE.BoxGeometry(20.6, 4.15, 0.55),
      this.stadiumWallMat,
    );
    northBackWall.position.set(0, 2.075, -15.85);
    northBackWall.receiveShadow = true;
    bowl.add(northBackWall);
    addRoundedRail(0, 4.2, -15.85, 20.8, false, 0.14);

    for (const px of [-8.2, -5.0, -2.4, 2.4, 5.0, 8.2]) {
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.26, 6.7, 14),
        this.stadiumPillarMat,
      );
      pillar.position.set(px, 3.35, -15.95);
      bowl.add(pillar);
    }

    for (const sx of [-1, 1]) {
      const canopyWing = new THREE.Mesh(
        new THREE.BoxGeometry(6.8, 0.34, 3.3),
        this.stadiumRoofMat,
      );
      canopyWing.position.set(sx * 6.5, 6.65, -14.75);
      canopyWing.rotation.x = 0.14;
      bowl.add(canopyWing);

      addRoundedRail(sx * 6.5, 6.45, -13.15, 6.9, false, 0.14);
      addLightLampWithBeam(sx * 5.2, 6.1, -13.75);
      addLightLampWithBeam(sx * 8.1, 6.1, -13.75);
    }

    // 北侧巨型圆角电竞 LED 计分大屏（支持 scoreboard 槽位替换为 3D 定制大屏）
    const boardGroup = new THREE.Group();
    boardGroup.position.set(0, 5.85, -15.75);
    const procBoard = new THREE.Group();
    const customBoard = new THREE.Group();
    // 外部大屏归一化高度 3.60m 且底部在 y=0，下移半高使几何中心与原屏重合
    customBoard.position.set(0, -1.75, 0);

    const frameBack = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 3.45, 0.55),
      new THREE.MeshStandardMaterial({
        color: '#0F1B35',
        roughness: 0.52,
        metalness: 0.12,
      }),
    );
    frameBack.castShadow = true;
    procBoard.add(frameBack);

    const topEdge = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.18, 7.1, 8, 12),
      this.stadiumTrimMat,
    );
    topEdge.rotation.z = Math.PI / 2;
    topEdge.position.set(0, 1.74, 0.12);
    const botEdge = topEdge.clone();
    botEdge.position.set(0, -1.74, 0.12);
    const leftEdge = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.18, 3.35, 8, 12),
      this.stadiumTrimMat,
    );
    leftEdge.position.set(-3.62, 0, 0.12);
    const rightEdge = leftEdge.clone();
    rightEdge.position.set(3.62, 0, 0.12);
    procBoard.add(topEdge, botEdge, leftEdge, rightEdge);

    const screenPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(6.68, 3.04),
      this.scoreboardScreenMat,
    );
    screenPlane.position.set(0, 0, 0.31);
    procBoard.add(screenPlane);

    const crestOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 16, 14),
      new THREE.MeshStandardMaterial({
        color: '#C4FF0E',
        roughness: 0.5,
        metalness: 0.08,
      }),
    );
    crestOrb.position.set(0, 2.2, 0.12);
    procBoard.add(crestOrb);
    for (const sx of [-2.4, 2.4]) {
      const miniGlobe = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 12, 10),
        new THREE.MeshBasicMaterial({ color: '#00D1FF' }),
      );
      miniGlobe.position.set(sx, 2.08, 0.16);
      procBoard.add(miniGlobe);
    }
    boardGroup.add(procBoard, customBoard);
    this.extraPropSlots.scoreboard.push({
      procedural: procBoard,
      custom: customBoard,
    });
    bowl.add(boardGroup);

    // ---------------- B. 东侧与西侧对称多层阶梯看台 (|x| > 7.8m) ----------------
    const sideLenZ = 21.4;
    for (const sideSign of [-1, 1] as const) {
      const frontX = sideSign * 8.25;
      const sideFrontWall = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.9, sideLenZ),
        this.stadiumWallMat,
      );
      sideFrontWall.position.set(frontX, 0.45, 0.1);
      sideFrontWall.receiveShadow = true;
      bowl.add(sideFrontWall);
      addRoundedRail(frontX, 0.94, 0.1, sideLenZ + 0.2, true, 0.1);

      for (let r = 0; r < 4; r++) {
        const rowX = sideSign * (9.0 + r * 1.18);
        const tierTopY = 0.64 + r * 0.72;
        const rowLen = sideLenZ + r * 0.6;
        const riser = new THREE.Mesh(
          new THREE.BoxGeometry(1.16, tierTopY, rowLen),
          this.stadiumWallMat,
        );
        riser.position.set(rowX, tierTopY / 2, 0.1);
        riser.receiveShadow = true;
        bowl.add(riser);

        const cols = 11;
        const spanZ = 18.0;
        for (let c = 0; c < cols; c++) {
          const sz = -spanZ / 2 + (c / (cols - 1)) * spanZ;
          this.crowdSeats.push({
            x: rowX + sideSign * 0.14,
            y: tierTopY,
            z: sz,
            baseYaw: sideSign > 0 ? -Math.PI / 2 : Math.PI / 2,
            phase: r * 1.27 + c * 0.53 + (sideSign > 0 ? 1.5 : 0),
            waveOrder: (sideSign > 0 ? c : cols - c) * 0.3 + r * 0.2,
            scale: 0.92 + ((r * 11 + c * 5) % 5) * 0.04,
            headRadius: 0.22,
          });
        }
      }

      const backX = sideSign * 13.55;
      const sideBackWall = new THREE.Mesh(
        new THREE.BoxGeometry(0.54, 3.85, sideLenZ + 3.2),
        this.stadiumWallMat,
      );
      sideBackWall.position.set(backX, 1.925, 0.1);
      sideBackWall.receiveShadow = true;
      bowl.add(sideBackWall);
      addRoundedRail(backX, 3.9, 0.1, sideLenZ + 3.4, true, 0.13);

      for (const pz of [-9.2, -4.6, 0, 4.6, 9.2]) {
        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.2, 0.24, 6.45, 12),
          this.stadiumPillarMat,
        );
        pillar.position.set(sideSign * 13.65, 3.225, pz);
        bowl.add(pillar);
      }

      const sideCanopy = new THREE.Mesh(
        new THREE.BoxGeometry(2.55, 0.3, sideLenZ + 2.4),
        this.stadiumRoofMat,
      );
      sideCanopy.position.set(sideSign * 13.05, 6.42, 0.1);
      sideCanopy.rotation.z = sideSign * 0.14;
      bowl.add(sideCanopy);
      addRoundedRail(sideSign * 11.82, 6.24, 0.1, sideLenZ + 2.5, true, 0.13);

      for (const lz of [-7.0, 0, 7.0]) {
        addLightLampWithBeam(sideSign * 12.25, 5.88, lz);
      }
    }

    // ---------------- C. 四角圆弧观赛塔楼（无缝连接四面看台） ----------------
    const cornerSpecs: Array<[number, number, number, boolean]> = [
      [-11.8, -14.2, 5.5, true],
      [11.8, -14.2, 5.5, true],
      [-11.6, 13.2, 3.1, false],
      [11.6, 13.2, 3.1, false],
    ];
    for (const [cx, cz, towerH, isNorth] of cornerSpecs) {
      const tower = new THREE.Group();
      tower.position.set(cx, 0, cz);

      const drum = new THREE.Mesh(
        new THREE.CylinderGeometry(2.35, 2.55, towerH, 24),
        this.stadiumWallMat,
      );
      drum.position.y = towerH / 2;
      drum.castShadow = true;
      drum.receiveShadow = true;
      tower.add(drum);

      const belt = new THREE.Mesh(
        new THREE.TorusGeometry(2.44, 0.14, 10, 28),
        this.stadiumTrimMat,
      );
      belt.rotation.x = Math.PI / 2;
      belt.position.y = towerH - 0.15;
      tower.add(belt);

      const domeRoof = new THREE.Mesh(
        new THREE.SphereGeometry(
          isNorth ? 2.55 : 2.32,
          22,
          14,
          0,
          Math.PI * 2,
          0,
          Math.PI * 0.52,
        ),
        this.stadiumRoofMat,
      );
      domeRoof.scale.y = isNorth ? 0.72 : 0.45;
      domeRoof.position.y = towerH - 0.05;
      domeRoof.castShadow = true;
      tower.add(domeRoof);

      const spireOrb = new THREE.Mesh(
        new THREE.SphereGeometry(0.36, 14, 12),
        this.stadiumTrimMat,
      );
      spireOrb.position.y = towerH + (isNorth ? 1.85 : 1.05);
      tower.add(spireOrb);

      bowl.add(tower);
    }

    // ---------------- D. 南侧后方低矮环廊看台 (z > 11.2m，严格 <= 2.0m 且中央通透零遮挡!) ----------------
    const southWidth = 17.0;
    const southCenterCurb = new THREE.Mesh(
      new THREE.BoxGeometry(10.6, 0.66, 0.38),
      this.stadiumWallMat,
    );
    southCenterCurb.position.set(0, 0.33, 11.38);
    southCenterCurb.receiveShadow = true;
    bowl.add(southCenterCurb);
    addRoundedRail(0, 0.7, 11.38, 10.8, false, 0.085);

    for (const sx of [-1, 1]) {
      const wingCurb = new THREE.Mesh(
        new THREE.BoxGeometry(3.4, 0.84, 0.4),
        this.stadiumWallMat,
      );
      wingCurb.position.set(sx * 6.9, 0.42, 11.38);
      wingCurb.receiveShadow = true;
      bowl.add(wingCurb);
      addRoundedRail(sx * 6.9, 0.88, 11.38, 3.5, false, 0.09);
    }

    for (let r = 0; r < 2; r++) {
      const rowZ = 12.22 + r * 1.15;
      const tierTopY = 0.46 + r * 0.56;
      const riser = new THREE.Mesh(
        new THREE.BoxGeometry(southWidth + r * 0.6, tierTopY, 1.12),
        this.stadiumWallMat,
      );
      riser.position.set(0, tierTopY / 2, rowZ);
      riser.receiveShadow = true;
      bowl.add(riser);

      const sideOffsets = [-7.1, -5.7, -4.3, -2.9, -1.55, 1.55, 2.9, 4.3, 5.7, 7.1];
      for (let c = 0; c < sideOffsets.length; c++) {
        this.crowdSeats.push({
          x: sideOffsets[c],
          y: tierTopY,
          z: rowZ + 0.14,
          baseYaw: Math.PI,
          phase: r * 1.41 + c * 0.61 + 2.2,
          waveOrder: c * 0.32 + r * 0.22,
          scale: 0.9 + ((r * 3 + c * 7) % 4) * 0.04,
          headRadius: 0.22,
        });
      }
    }

    const southOuterWall = new THREE.Mesh(
      new THREE.BoxGeometry(19.2, 1.88, 0.44),
      this.stadiumWallMat,
    );
    southOuterWall.position.set(0, 0.94, 14.15);
    southOuterWall.receiveShadow = true;
    bowl.add(southOuterWall);
    addRoundedRail(0, 1.94, 14.15, 19.4, false, 0.11);

    // ---------------- E. 168 张独立 3D 体育馆实体靠背座椅（合并为 3 组静态网格，0 帧率损耗） ----------------
    this.buildStadiumBucketSeats(bowl);

    scene.add(bowl);
  }

  /**
   * 为全馆 168 个看台席位批量建造带底座、坐垫、微倾弧背、扶手与高亮顶饰条的 3D 体育馆实体座椅，
   * 合并进 3 组静态 BufferGeometry（底座 / 主体壳体 / 顶边装饰与扶手），极致轻量且随四场馆自动换色。
   */
  private buildStadiumBucketSeats(bowl: THREE.Group): void {
    const seatCount = this.crowdSeats.length;
    if (seatCount === 0) return;

    const templateBox = new THREE.BoxGeometry(1, 1, 1);
    const tplPos = templateBox.getAttribute('position') as THREE.BufferAttribute;
    const tplNorm = templateBox.getAttribute('normal') as THREE.BufferAttribute;
    const tplIdx = templateBox.getIndex()!;
    const vPerBox = tplPos.count;
    const iPerBox = tplIdx.count;

    type BoxPiece = {
      sx: number;
      sy: number;
      sz: number;
      px: number;
      py: number;
      pz: number;
      rx?: number;
    };

    const buildMergedSeats = (
      pieces: BoxPiece[],
      material: THREE.Material,
    ): THREE.Mesh => {
      const totalBoxes = seatCount * pieces.length;
      const positions = new Float32Array(totalBoxes * vPerBox * 3);
      const normals = new Float32Array(totalBoxes * vPerBox * 3);
      const indices = new Uint32Array(totalBoxes * iPerBox);

      const seatMat = new THREE.Matrix4();
      const pieceMat = new THREE.Matrix4();
      const worldMat = new THREE.Matrix4();
      const normMat = new THREE.Matrix3();
      const qSeat = new THREE.Quaternion();
      const qPiece = new THREE.Quaternion();
      const euler = new THREE.Euler(0, 0, 0, 'YXZ');
      const vTmp = new THREE.Vector3();
      const nTmp = new THREE.Vector3();
      const sVec = new THREE.Vector3();
      const pVec = new THREE.Vector3();
      const oneVec = new THREE.Vector3(1, 1, 1);

      let boxOffset = 0;
      for (let s = 0; s < seatCount; s += 1) {
        const seat = this.crowdSeats[s];
        euler.set(0, seat.baseYaw, 0);
        qSeat.setFromEuler(euler);
        pVec.set(seat.x, seat.y, seat.z);
        seatMat.compose(pVec, qSeat, oneVec);

        for (const piece of pieces) {
          euler.set(piece.rx ?? 0, 0, 0);
          qPiece.setFromEuler(euler);
          pVec.set(piece.px, piece.py, piece.pz);
          sVec.set(piece.sx, piece.sy, piece.sz);
          pieceMat.compose(pVec, qPiece, sVec);
          worldMat.multiplyMatrices(seatMat, pieceMat);
          normMat.getNormalMatrix(worldMat);

          const vBase = boxOffset * vPerBox;
          const iBase = boxOffset * iPerBox;

          for (let vi = 0; vi < vPerBox; vi += 1) {
            vTmp.fromBufferAttribute(tplPos, vi).applyMatrix4(worldMat);
            nTmp.fromBufferAttribute(tplNorm, vi).applyMatrix3(normMat).normalize();
            const o = (vBase + vi) * 3;
            positions[o] = vTmp.x;
            positions[o + 1] = vTmp.y;
            positions[o + 2] = vTmp.z;
            normals[o] = nTmp.x;
            normals[o + 1] = nTmp.y;
            normals[o + 2] = nTmp.z;
          }
          for (let ii = 0; ii < iPerBox; ii += 1) {
            indices[iBase + ii] = vBase + tplIdx.getX(ii);
          }
          boxOffset += 1;
        }
      }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      geom.setIndex(new THREE.BufferAttribute(indices, 1));
      geom.computeBoundingSphere();

      const mesh = new THREE.Mesh(geom, material);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      return mesh;
    };

    const legMat = new THREE.MeshStandardMaterial({
      color: '#F1F5F9',
      roughness: 0.42,
      metalness: 0.12,
    });

    // 1. 双立柱银白钢架底座 + 螺栓地脚板（与独立建模看台椅完全等比：高 0.72m、座面 0.319m、前缘 0.186m，前方敞开无挡板）
    const legsMesh = buildMergedSeats(
      [
        { sx: 0.055, sy: 0.28, sz: 0.055, px: -0.14, py: 0.14, pz: -0.02 },
        { sx: 0.055, sy: 0.28, sz: 0.055, px: 0.14, py: 0.14, pz: -0.02 },
        { sx: 0.095, sy: 0.022, sz: 0.12, px: -0.14, py: 0.011, pz: -0.02 },
        { sx: 0.095, sy: 0.022, sz: 0.12, px: 0.14, py: 0.011, pz: -0.02 },
        { sx: 0.34, sy: 0.04, sz: 0.055, px: 0, py: 0.26, pz: -0.02 },
      ],
      legMat,
    );

    // 2. 一体成型体育场弧面坐垫（顶面 y = 0.319m，前缘 z = +0.186m）+ 微仰桶形靠背（高至 y = 0.72m）
    const shellMesh = buildMergedSeats(
      [
        { sx: 0.52, sy: 0.068, sz: 0.34, px: 0, py: 0.285, pz: 0.015 },
        { sx: 0.5, sy: 0.42, sz: 0.065, px: 0, py: 0.51, pz: -0.145, rx: -0.12 },
      ],
      this.stadiumSeatMat,
    );

    // 3. 坐垫前缘与靠背顶边天蓝亮色饰条
    const trimMesh = buildMergedSeats(
      [
        { sx: 0.52, sy: 0.028, sz: 0.032, px: 0, py: 0.285, pz: 0.184 },
        { sx: 0.5, sy: 0.034, sz: 0.07, px: 0, py: 0.715, pz: -0.168, rx: -0.12 },
      ],
      this.stadiumTrimMat,
    );

    templateBox.dispose();
    this.proceduralStadiumSeatsGroup.add(legsMesh, shellMesh, trimMesh);
    bowl.add(this.proceduralStadiumSeatsGroup);
  }

  /**
   * 挂载独立建模的 3D 看台座椅模型（scene_stadium_seat.glb）：
   * 以高性能 GPU InstancedMesh 覆盖全部 168 席位，椅面高度精准对齐 y=0.31m，前方完全敞开无挡板！
   */
  public setCustomStadiumSeatModel(gltf: GLTF | null): void {
    if (this.customStadiumSeatMeshes) {
      for (const inst of this.customStadiumSeatMeshes) {
        this.scene.remove(inst);
        inst.dispose();
      }
      this.customStadiumSeatMeshes = null;
    }
    if (this.customStadiumSeatParts) {
      for (const p of this.customStadiumSeatParts) {
        p.geometry.dispose();
        p.material.dispose();
      }
      this.customStadiumSeatParts = null;
    }

    if (!gltf) {
      this.proceduralStadiumSeatsGroup.visible = true;
      return;
    }

    const parts = extractInstancedModelParts(gltf, 0.72, -Math.PI / 2);
    // 校准为适配 Q 版观众身材的现代体育场桶形椅比例（宽 0.536m × 高 0.72m × 深 0.372m，坐面 0.319m，前缘 +0.186m），确保坐姿双腿完全越过前缘零穿模！
    for (const part of parts) {
      part.geometry.scale(1.06, 1.0, 0.68);
      part.geometry.computeBoundingBox();
      part.geometry.computeBoundingSphere();
    }
    this.customStadiumSeatParts = parts;
    this.proceduralStadiumSeatsGroup.visible = false;

    const count = this.crowdSeats.length;
    const created: THREE.InstancedMesh[] = [];
    const d = this.tempDummy;
    for (const part of parts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, count);
      inst.frustumCulled = false;
      inst.castShadow = false;
      inst.receiveShadow = true;
      for (let i = 0; i < count; i += 1) {
        const seat = this.crowdSeats[i];
        d.position.set(seat.x, seat.y, seat.z);
        d.rotation.set(0, seat.baseYaw, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        inst.setMatrixAt(i, d.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.scene.add(inst);
      created.push(inst);
    }
    this.customStadiumSeatMeshes = created;
  }

  /**
   * 使用 THREE.InstancedMesh 渲染 168 名高饱和纯色潮玩观众（鲜艳纯色球衣 + 精致潮玩比例 + 荧光应援棒）
   */
  private buildInstancedCrowd(scene: THREE.Scene): void {
    const count = this.crowdSeats.length;
    const headMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.56,
      metalness: 0.04,
    });
    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.54,
      metalness: 0.06,
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: '#0F1B35' });
    const propMat = new THREE.MeshBasicMaterial({ color: '#FFFFFF' });

    this.crowdHeadInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.21, 12, 10),
      headMat,
      count,
    );
    this.crowdEyeLInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.028, 6, 6),
      eyeMat,
      count,
    );
    this.crowdEyeRInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.028, 6, 6),
      eyeMat,
      count,
    );
    this.crowdBodyInst = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(0.18, 0.22, 6, 10),
      bodyMat,
      count,
    );
    this.crowdArmLInst = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(0.052, 0.15, 4, 8),
      bodyMat,
      count,
    );
    this.crowdArmRInst = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(0.052, 0.15, 4, 8),
      bodyMat,
      count,
    );
    this.crowdPropInst = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(0.032, 0.26, 4, 8),
      propMat,
      count,
    );

    this.crowdHeadInst.castShadow = false;
    this.crowdBodyInst.castShadow = false;

    const color = new THREE.Color();
    for (let i = 0; i < count; i++) {
      color.set(SPECTATOR_SKIN_COLORS[(i * 5 + 1) % SPECTATOR_SKIN_COLORS.length]);
      this.crowdHeadInst.setColorAt(i, color);

      color.set(SPECTATOR_SHIRT_COLORS[(i * 7 + 3) % SPECTATOR_SHIRT_COLORS.length]);
      this.crowdBodyInst.setColorAt(i, color);
      this.crowdArmLInst.setColorAt(i, color);
      this.crowdArmRInst.setColorAt(i, color);

      color.set(SPECTATOR_PROP_COLORS[(i * 3 + 2) % SPECTATOR_PROP_COLORS.length]);
      this.crowdPropInst.setColorAt(i, color);
    }

    for (const inst of [
      this.crowdHeadInst,
      this.crowdEyeLInst,
      this.crowdEyeRInst,
      this.crowdBodyInst,
      this.crowdArmLInst,
      this.crowdArmRInst,
      this.crowdPropInst,
    ]) {
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.frustumCulled = false;
      scene.add(inst);
    }
  }

  /** 建造 120 片高饱和纯色庆典纸屑礼花（获胜欢呼时漫天飘洒！） */
  private buildVictoryConfetti(scene: THREE.Scene): void {
    const count = 120;
    const geo = new THREE.PlaneGeometry(0.24, 0.14);
    const mat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      side: THREE.DoubleSide,
    });
    this.confettiInst = new THREE.InstancedMesh(geo, mat, count);
    this.confettiInst.frustumCulled = false;
    this.confettiInst.visible = false;

    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      c.set(SPECTATOR_PROP_COLORS[i % SPECTATOR_PROP_COLORS.length]);
      this.confettiInst.setColorAt(i, c);
      this.confettiPieces.push({
        x: 0,
        y: 6,
        z: 0,
        vx: 0,
        vy: -1.5,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vrx: 3,
        vry: 4,
        vrz: 2,
        swayPhase: i * 0.57,
      });
    }
    if (this.confettiInst.instanceColor) {
      this.confettiInst.instanceColor.needsUpdate = true;
    }
    this.resetConfettiBurst();
    scene.add(this.confettiInst);
  }

  private resetConfettiBurst(): void {
    let seed = 7331;
    const rand = (): number => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (const p of this.confettiPieces) {
      p.x = (rand() - 0.5) * 18;
      p.y = 4.2 + rand() * 5.8;
      p.z = (rand() - 0.5) * 20;
      p.vx = (rand() - 0.5) * 1.1;
      p.vy = -(0.95 + rand() * 1.35);
      p.vz = (rand() - 0.5) * 1.1;
      p.rx = rand() * Math.PI * 2;
      p.ry = rand() * Math.PI * 2;
      p.rz = rand() * Math.PI * 2;
      p.vrx = (rand() - 0.5) * 7;
      p.vry = (rand() - 0.5) * 7;
      p.vrz = (rand() - 0.5) * 6;
    }
  }

  private stepCrowdAndConfetti(dt: number, ballPos?: Vec3): void {
    const safeDt = Math.min(0.1, Math.max(0, dt));
    this.crowdAnimTime += safeDt;

    if (this.crowdState === 'point_cheer' && this.pointCheerTimer > 0) {
      this.pointCheerTimer = Math.max(0, this.pointCheerTimer - safeDt);
      if (this.pointCheerTimer === 0) {
        this.crowdState = 'idle';
      }
    }

    const targetStand = this.crowdState === 'victory_cheer' ? 1 : 0;
    const blendStep = Math.min(1, safeDt * 4.5);
    this.crowdStandBlend += (targetStand - this.crowdStandBlend) * blendStep;

    this.updateCrowdTransforms(safeDt, ballPos);

    if (this.crowdState === 'victory_cheer') {
      this.confettiInst.visible = true;
      const d = this.tempDummy;
      for (let i = 0; i < this.confettiPieces.length; i++) {
        const p = this.confettiPieces[i];
        p.x += (p.vx + Math.sin(this.crowdAnimTime * 2.4 + p.swayPhase) * 0.75) * safeDt;
        p.y += p.vy * safeDt;
        p.z += (p.vz + Math.cos(this.crowdAnimTime * 2.1 + p.swayPhase) * 0.65) * safeDt;
        p.rx += p.vrx * safeDt;
        p.ry += p.vry * safeDt;
        p.rz += p.vrz * safeDt;

        if (p.y < 0.2) {
          p.y = 8.4 + ((i * 19) % 10) * 0.28;
          p.x = ((i * 53) % 18) - 9;
          p.z = ((i * 41) % 20) - 10;
        }
        d.position.set(p.x, p.y, p.z);
        d.rotation.set(p.rx, p.ry, p.rz);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.confettiInst.setMatrixAt(i, d.matrix);
      }
      this.confettiInst.instanceMatrix.needsUpdate = true;
    } else {
      this.confettiInst.visible = false;
    }
  }

  private getProceduralCrowdMeshes(): THREE.InstancedMesh[] {
    return [
      this.crowdHeadInst,
      this.crowdEyeLInst,
      this.crowdEyeRInst,
      this.crowdBodyInst,
      this.crowdArmLInst,
      this.crowdArmRInst,
      this.crowdPropInst,
    ];
  }

  private clearCustomSpectatorMeshes(): void {
    for (let v = 0; v < 3; v++) {
      for (const pool of [
        this.customSpectatorMeshes,
        this.customSpectatorStandingMeshes,
      ]) {
        const meshes = pool[v];
        if (!meshes) continue;
        for (const inst of meshes) {
          this.scene.remove(inst);
          inst.dispose();
        }
        pool[v] = null;
      }
    }
  }

  private disposeCustomSpectatorParts(variantIndex: 0 | 1 | 2): void {
    for (const pool of [
      this.customSpectatorParts,
      this.customSpectatorStandingParts,
    ]) {
      const parts = pool[variantIndex];
      if (!parts) continue;
      for (const part of parts) {
        part.geometry.dispose();
        part.material.dispose();
      }
      pool[variantIndex] = null;
    }
  }

  private rebuildCustomSpectatorInstancedMeshes(): void {
    this.clearCustomSpectatorMeshes();
    this.customSpectatorSeatIndices[0] = [];
    this.customSpectatorSeatIndices[1] = [];
    this.customSpectatorSeatIndices[2] = [];

    const activeVariants: Array<0 | 1 | 2> = [];
    for (const v of [0, 1, 2] as const) {
      if (this.customSpectatorParts[v] && this.customSpectatorParts[v]!.length > 0) {
        activeVariants.push(v);
      }
    }

    const useCustom = activeVariants.length > 0;
    for (const procInst of this.getProceduralCrowdMeshes()) {
      procInst.visible = !useCustom;
    }

    if (!useCustom) {
      this.updateCrowdTransforms(0, this.lastBallPos);
      return;
    }

    for (let seatIdx = 0; seatIdx < this.crowdSeats.length; seatIdx++) {
      const v = activeVariants[seatIdx % activeVariants.length];
      this.customSpectatorSeatIndices[v].push(seatIdx);
    }

    for (const v of activeVariants) {
      const seatIndices = this.customSpectatorSeatIndices[v];
      const parts = this.customSpectatorParts[v];
      if (!parts || seatIndices.length === 0) continue;
      const created: THREE.InstancedMesh[] = [];
      for (const part of parts) {
        const inst = new THREE.InstancedMesh(
          part.geometry,
          part.material,
          seatIndices.length,
        );
        inst.frustumCulled = false;
        inst.castShadow = false;
        inst.receiveShadow = true;
        this.scene.add(inst);
        created.push(inst);
      }
      this.customSpectatorMeshes[v] = created;

      const standingParts = this.customSpectatorStandingParts[v];
      if (standingParts && standingParts.length > 0) {
        const createdStanding: THREE.InstancedMesh[] = [];
        for (const part of standingParts) {
          const inst = new THREE.InstancedMesh(
            part.geometry,
            part.material,
            seatIndices.length,
          );
          inst.frustumCulled = false;
          inst.castShadow = false;
          inst.receiveShadow = true;
          inst.visible = false;
          this.scene.add(inst);
          createdStanding.push(inst);
        }
        this.customSpectatorStandingMeshes[v] = createdStanding;
      }
    }

    this.updateCrowdTransforms(0, this.lastBallPos);
  }

  /**
   * 挂载或卸载 3D 观众变体（0=spectatorA, 1=spectatorB, 2=spectatorC）：
   * 自动绑骨烘焙「屈膝端坐于看台实体座椅」与「夺冠起立高举双臂欢呼」两套实例化网格，
   * 1~3 个活跃变体自动均分全部 168 席位。
   */
  public setCustomSpectatorVariant(
    variantIndex: 0 | 1 | 2,
    gltf: GLTF | null,
  ): void {
    const posed = gltf ? extractSpectatorPoseParts(gltf, 1.16, 0.319, 0.186) : null;
    this.clearCustomSpectatorMeshes();
    this.disposeCustomSpectatorParts(variantIndex);
    this.customSpectatorParts[variantIndex] = posed ? posed.seated : null;
    this.customSpectatorStandingParts[variantIndex] = posed ? posed.standing : null;
    this.rebuildCustomSpectatorInstancedMeshes();
  }

  public hasCustomSpectators(): boolean {
    return (
      this.customSpectatorMeshes[0] !== null ||
      this.customSpectatorMeshes[1] !== null ||
      this.customSpectatorMeshes[2] !== null
    );
  }

  private updateCrowdTransforms(_dt: number, ballPos?: Vec3): void {
    const t = this.crowdAnimTime;
    const isVictory = this.crowdState === 'victory_cheer';
    const isPointCheer = this.crowdState === 'point_cheer';
    const standBlend = this.crowdStandBlend;
    const d = this.tempDummy;

    if (this.hasCustomSpectators()) {
      const showStandingPose = isVictory || standBlend >= 0.35;
      for (let v = 0; v < 3; v++) {
        const meshes = this.customSpectatorMeshes[v];
        const standingMeshes = this.customSpectatorStandingMeshes[v];
        const seatIndices = this.customSpectatorSeatIndices[v];
        if (!meshes || seatIndices.length === 0) continue;

        const hasStandingRig = Boolean(standingMeshes && standingMeshes.length > 0);
        for (const inst of meshes) {
          inst.visible = !(showStandingPose && hasStandingRig);
        }
        if (standingMeshes) {
          for (const inst of standingMeshes) {
            inst.visible = showStandingPose;
          }
        }

        for (let localIdx = 0; localIdx < seatIndices.length; localIdx++) {
          const seat = this.crowdSeats[seatIndices[localIdx]];
          const sc = seat.scale;

          // 常规对局：稳坐于 3D 实体看台座椅上轻柔呼吸转头观赛；单球得分时前倾欢呼；夺冠起立高举双臂掀全场人浪！
          const standLift = standBlend * 0.34;
          let bounceY = 0;
          let bodyTiltZ = Math.sin(t * 1.7 + seat.phase) * 0.018;
          // 端坐时仅允许微微前倾观赛（>= 0），严禁绕脚底原点后仰穿入实心椅背！
          let cheerPitchX = Math.max(0, Math.sin(t * 2.0 + seat.phase)) * 0.016;

          if (isVictory || standBlend > 0.05) {
            const waveVal = Math.sin(t * 8.6 - seat.waveOrder);
            const activeWeight = Math.max(standBlend, isVictory ? 1 : 0);
            bounceY = Math.max(0, waveVal) * 0.22 * activeWeight;
            bodyTiltZ = Math.sin(t * 7.2 + seat.phase) * 0.12 * activeWeight;
            cheerPitchX = Math.max(0, Math.sin(t * 8.6 - seat.waveOrder)) * 0.06 * activeWeight;
          } else if (isPointCheer) {
            const cheerEnv = Math.min(1, this.pointCheerTimer / 0.35);
            bounceY = Math.abs(Math.sin(t * 9.0 + seat.phase)) * 0.04 * cheerEnv;
            bodyTiltZ = Math.sin(t * 8.0 + seat.phase) * 0.06 * cheerEnv;
            cheerPitchX = 0.075 * cheerEnv;
          }

          let lookOffsetYaw = 0;
          if (ballPos && !isVictory) {
            const desiredYaw = Math.atan2(ballPos.x - seat.x, ballPos.z - seat.z);
            let diff = desiredYaw - seat.baseYaw;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            lookOffsetYaw = Math.max(-0.12, Math.min(0.12, diff * 0.22));
          }

          // 端坐高度缩放严格锁定为 1.0，杜绝小比例观众臀部下沉穿入宝蓝坐垫！
          const seatedWidthScale = 0.97 + (sc - 0.92) * 0.35;
          const baseY = seat.y + standLift + bounceY;
          d.position.set(seat.x, baseY, seat.z);
          d.rotation.set(cheerPitchX, seat.baseYaw + lookOffsetYaw, bodyTiltZ);
          d.scale.set(
            seatedWidthScale,
            1 + standBlend * 0.05 + Math.max(0, bounceY) * 0.06,
            seatedWidthScale,
          );
          d.updateMatrix();

          for (const inst of meshes) {
            inst.setMatrixAt(localIdx, d.matrix);
          }

          if (standingMeshes) {
            // 起立欢呼姿态脚底紧贴看台踏面并随人浪欢跃
            d.position.set(seat.x, seat.y + Math.max(0, bounceY), seat.z);
            d.rotation.set(cheerPitchX, seat.baseYaw + lookOffsetYaw, bodyTiltZ);
            d.scale.set(sc, sc * (1 + Math.max(0, bounceY) * 0.1), sc);
            d.updateMatrix();
            for (const inst of standingMeshes) {
              inst.setMatrixAt(localIdx, d.matrix);
            }
          }
        }

        for (const inst of meshes) {
          inst.instanceMatrix.needsUpdate = true;
        }
        if (standingMeshes) {
          for (const inst of standingMeshes) {
            inst.instanceMatrix.needsUpdate = true;
          }
        }
      }
      return;
    }

    for (let i = 0; i < this.crowdSeats.length; i++) {
      const seat = this.crowdSeats[i];
      const sc = seat.scale;

      // 观众在看台站立观赛，获胜时集体高跃欢呼并高举挥舞荧光棒
      const standLift = standBlend * 0.34;
      let bounceY = Math.sin(t * 2.2 + seat.phase) * 0.02;
      let bodyTiltZ = Math.sin(t * 1.9 + seat.phase) * 0.055;
      let armRaise = 0.25;
      let armWave = Math.sin(t * 2.4 + seat.phase) * 0.1;

      if (isVictory || standBlend > 0.05) {
        const waveVal = Math.sin(t * 8.6 - seat.waveOrder);
        const victoryHop = Math.max(0, waveVal) * 0.24 * Math.max(standBlend, isVictory ? 1 : 0);
        bounceY = victoryHop;
        bodyTiltZ = Math.sin(t * 7.2 + seat.phase) * 0.14;
        armRaise = 2.75 * Math.max(standBlend, isVictory ? 1 : 0);
        armWave = Math.sin(t * 13.5 + seat.phase) * 0.42;
      } else if (isPointCheer) {
        const cheerEnv = Math.min(1, this.pointCheerTimer / 0.35);
        bounceY = Math.abs(Math.sin(t * 9.5 + seat.phase)) * 0.15 * cheerEnv;
        bodyTiltZ = Math.sin(t * 8.0 + seat.phase) * 0.11 * cheerEnv;
        armRaise = 1.95 * cheerEnv;
        armWave = Math.sin(t * 11.5 + seat.phase) * 0.35 * cheerEnv;
      }

      let lookOffsetYaw = 0;
      if (ballPos && !isVictory) {
        const desiredYaw = Math.atan2(ballPos.x - seat.x, ballPos.z - seat.z);
        let diff = desiredYaw - seat.baseYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        lookOffsetYaw = Math.max(-0.45, Math.min(0.45, diff * 0.65));
      }

      const yaw = seat.baseYaw;
      const headYaw = yaw + lookOffsetYaw;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosH = Math.cos(headYaw);
      const sinH = Math.sin(headYaw);

      const baseY = seat.y + standLift + bounceY;
      const bodyY = baseY + 0.3 * sc;
      const headY = baseY + 0.7 * sc;

      d.position.set(seat.x, bodyY, seat.z);
      d.rotation.set(0, yaw, bodyTiltZ);
      d.scale.set(sc, sc * (1 + standBlend * 0.14), sc);
      d.updateMatrix();
      this.crowdBodyInst.setMatrixAt(i, d.matrix);

      d.position.set(seat.x, headY, seat.z);
      d.rotation.set(0, headYaw, bodyTiltZ * 0.6);
      d.scale.set(sc, sc, sc);
      d.updateMatrix();
      this.crowdHeadInst.setMatrixAt(i, d.matrix);

      const eyeFwd = 0.188 * sc;
      const eyeSide = 0.07 * sc;
      const eyeY = headY + 0.01 * sc;

      d.position.set(
        seat.x + sinH * eyeFwd - cosH * eyeSide,
        eyeY,
        seat.z + cosH * eyeFwd + sinH * eyeSide,
      );
      d.rotation.set(0, headYaw, 0);
      d.scale.set(sc, sc * 1.2, sc * 0.7);
      d.updateMatrix();
      this.crowdEyeLInst.setMatrixAt(i, d.matrix);

      d.position.set(
        seat.x + sinH * eyeFwd + cosH * eyeSide,
        eyeY,
        seat.z + cosH * eyeFwd - sinH * eyeSide,
      );
      d.updateMatrix();
      this.crowdEyeRInst.setMatrixAt(i, d.matrix);

      const shoulderY = baseY + (0.38 + (armRaise > 1.0 ? 0.14 : 0)) * sc;
      const armOut = 0.23 * sc;
      const armUpOffset = armRaise > 1.0 ? 0.16 * sc : -0.02 * sc;

      d.position.set(
        seat.x - cosY * armOut,
        shoulderY + armUpOffset,
        seat.z + sinY * armOut,
      );
      d.rotation.set(-armRaise * 0.2, yaw, 0.35 + armRaise * 0.85 + armWave);
      d.scale.set(sc, sc, sc);
      d.updateMatrix();
      this.crowdArmLInst.setMatrixAt(i, d.matrix);

      const rightHandX = seat.x + cosY * armOut;
      const rightHandZ = seat.z - sinY * armOut;
      const rightHandY = shoulderY + armUpOffset;
      d.position.set(rightHandX, rightHandY, rightHandZ);
      d.rotation.set(-armRaise * 0.2, yaw, -(0.35 + armRaise * 0.85) + armWave);
      d.scale.set(sc, sc, sc);
      d.updateMatrix();
      this.crowdArmRInst.setMatrixAt(i, d.matrix);

      const propLift = armRaise > 1.0 ? 0.34 * sc : 0.09 * sc;
      const propFwd = 0.14 * sc;
      d.position.set(
        rightHandX + sinY * propFwd + cosY * 0.04 * sc,
        rightHandY + propLift,
        rightHandZ + cosY * propFwd - sinY * 0.04 * sc,
      );
      d.rotation.set(0.18, yaw, -0.35 + armWave * 1.4);
      const propScale = isVictory ? sc * 1.2 : isPointCheer ? sc * 1.08 : sc * 0.86;
      d.scale.set(propScale, propScale, propScale);
      d.updateMatrix();
      this.crowdPropInst.setMatrixAt(i, d.matrix);
    }

    this.crowdHeadInst.instanceMatrix.needsUpdate = true;
    this.crowdEyeLInst.instanceMatrix.needsUpdate = true;
    this.crowdEyeRInst.instanceMatrix.needsUpdate = true;
    this.crowdBodyInst.instanceMatrix.needsUpdate = true;
    this.crowdArmLInst.instanceMatrix.needsUpdate = true;
    this.crowdArmRInst.instanceMatrix.needsUpdate = true;
    this.crowdPropInst.instanceMatrix.needsUpdate = true;
  }

  private stepStadiumDecor(dt: number, windSpeedX = 0): void {
    const safeDt = Math.min(0.1, Math.max(0, dt));
    const t = this.crowdAnimTime;
    const windBias = Math.max(-0.35, Math.min(0.35, windSpeedX * 0.08));

    if (this.coastDecorGroup.visible) {
      for (let i = 0; i < this.buntingMeshes.length; i++) {
        this.buntingMeshes[i].rotation.x = Math.sin(t * 3.2 + i * 0.6) * 0.16 + windBias;
      }
    }
    if (this.bambooDecorGroup.visible) {
      for (let i = 0; i < this.lanternMeshes.length; i++) {
        this.lanternMeshes[i].rotation.z = Math.sin(t * 2.1 + i * 0.8) * 0.1 + windBias;
      }
    }
    if (this.crimsonDecorGroup.visible) {
      for (let i = 0; i < this.crimsonTorches.length; i++) {
        const torch = this.crimsonTorches[i];
        torch.rotation.y += safeDt * 1.4;
        const s = 0.94 + Math.sin(t * 6.5 + i * 1.4) * 0.12;
        torch.scale.set(1, s, 1);
      }
    }
    if (this.cyberDecorGroup.visible) {
      for (let i = 0; i < this.starArchRings.length; i++) {
        this.starArchRings[i].rotation.z += safeDt * (i % 2 === 0 ? 0.55 : -0.55);
      }
      for (let i = 0; i < this.cyberDrones.length; i++) {
        const dr = this.cyberDrones[i];
        dr.position.y = 3.2 + Math.sin(t * 2.4 + i * 2.1) * 0.22;
        dr.rotation.y += safeDt * 1.1;
      }
    }
  }

  private buildThemeExclusiveDecor(scene: THREE.Scene): void {
    // 1. 阳光海滨公开赛馆：高饱和纯色三角赛事彩旗 + 晴空顺流光带
    const breezeMat = new THREE.MeshBasicMaterial({
      color: '#00D1FF',
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
    });
    for (const sx of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 13.2), breezeMat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(sx * 4.05, 0.002, 0);
      this.coastDecorGroup.add(strip);
    }

    const flagGeo = new THREE.ConeGeometry(0.24, 0.44, 3);
    const flagColors = ['#0066FF', '#C4FF0E', '#FF2E54', '#FFBE00', '#00D1FF'];
    const addBuntingRow = (
      x1: number,
      z1: number,
      x2: number,
      z2: number,
      y: number,
      count: number,
    ): void => {
      for (let i = 0; i < count; i++) {
        const f = (i + 0.5) / count;
        const flag = new THREE.Mesh(
          flagGeo,
          new THREE.MeshStandardMaterial({
            color: flagColors[i % flagColors.length],
            roughness: 0.54,
            metalness: 0.05,
          }),
        );
        flag.rotation.x = Math.PI;
        flag.position.set(x1 + (x2 - x1) * f, y - Math.sin(f * Math.PI) * 0.28, z1 + (z2 - z1) * f);
        this.coastDecorGroup.add(flag);
        this.buntingMeshes.push(flag);
      }
    };
    addBuntingRow(-11.7, -10.5, -11.7, 10.5, 5.95, 18);
    addBuntingRow(11.7, -10.5, 11.7, 10.5, 5.95, 18);
    addBuntingRow(-9.5, -13.1, -3.8, -13.1, 6.15, 7);
    addBuntingRow(3.8, -13.1, 9.5, -13.1, 6.15, 7);

    // 阳光海滨馆外围 6 处热带棕榈树观景角（支持 palm 槽位替换为 3D 海滨椰树，位于看台外沿零遮挡相机）
    const palmTrunkMat = new THREE.MeshStandardMaterial({
      color: '#C68642',
      roughness: 0.62,
      metalness: 0.04,
    });
    const palmFrondMat = new THREE.MeshStandardMaterial({
      color: '#00C968',
      roughness: 0.54,
      metalness: 0.05,
    });
    const palmSpots: Array<[number, number, number]> = [
      [-14.6, -14.6, 0.45],
      [14.6, -14.6, -0.45],
      [-15.2, -3.0, 1.35],
      [15.2, -3.0, -1.35],
      [-14.6, 14.0, 2.35],
      [14.6, 14.0, -2.35],
    ];
    for (const [px, pz, pyaw] of palmSpots) {
      const palmAnchor = new THREE.Group();
      palmAnchor.position.set(px, 0, pz);
      palmAnchor.rotation.y = pyaw;
      const procPalm = new THREE.Group();
      const customPalm = new THREE.Group();

      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.24, 2.75, 10),
        palmTrunkMat,
      );
      trunk.position.y = 1.38;
      trunk.rotation.z = 0.06;
      trunk.castShadow = true;
      procPalm.add(trunk);

      const crownHub = new THREE.Group();
      crownHub.position.set(-0.08, 2.75, 0);
      for (let f = 0; f < 6; f++) {
        const frond = new THREE.Mesh(
          new THREE.ConeGeometry(0.28, 1.35, 6),
          palmFrondMat,
        );
        const ang = (f / 6) * Math.PI * 2;
        frond.position.set(Math.cos(ang) * 0.58, 0.08, Math.sin(ang) * 0.58);
        frond.rotation.order = 'YXZ';
        frond.rotation.y = -ang;
        frond.rotation.z = -1.18;
        frond.scale.set(1, 1, 0.42);
        crownHub.add(frond);
      }
      procPalm.add(crownHub);

      palmAnchor.add(procPalm, customPalm);
      this.coastDecorGroup.add(palmAnchor);
      this.extraPropSlots.palm.push({
        procedural: procPalm,
        custom: customPalm,
      });
    }
    scene.add(this.coastDecorGroup);

    // 2. 竹韵国潮竞技馆：烈焰朱红与阳光金国潮灯笼 + 鲜翠修竹
    const stoneMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.66,
      metalness: 0.06,
    });
    const lanternGlowMat = new THREE.MeshStandardMaterial({
      color: '#FFBE00',
      emissive: '#FF9800',
      emissiveIntensity: 0.55,
      roughness: 0.54,
      metalness: 0.04,
    });
    const lanternCapMat = new THREE.MeshStandardMaterial({
      color: '#FF2E54',
      roughness: 0.52,
      metalness: 0.06,
    });
    const bambooStalkMat = new THREE.MeshStandardMaterial({
      color: '#00C968',
      roughness: 0.54,
      metalness: 0.05,
    });

    const addHangingLantern = (x: number, y: number, z: number): void => {
      const grp = new THREE.Group();
      grp.position.set(x, y, z);
      const cord = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.02, 0.42, 6),
        lanternCapMat,
      );
      cord.position.y = -0.21;
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 14, 12),
        lanternGlowMat,
      );
      bulb.scale.set(1.08, 0.9, 1.08);
      bulb.position.y = -0.58;
      const topRim = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.2, 0.08, 12),
        lanternCapMat,
      );
      topRim.position.y = -0.32;
      const botRim = topRim.clone();
      botRim.position.y = -0.84;
      grp.add(cord, bulb, topRim, botRim);
      this.bambooDecorGroup.add(grp);
      this.lanternMeshes.push(grp);
    };

    for (const lz of [-8.8, -4.4, 0, 4.4, 8.8]) {
      addHangingLantern(-11.75, 6.1, lz);
      addHangingLantern(11.75, 6.1, lz);
    }
    for (const lx of [-8.5, -5.5, 5.5, 8.5]) {
      addHangingLantern(lx, 6.3, -13.15);
    }

    for (const [lx, lz] of [
      [-6.8, -9.2],
      [6.8, -9.2],
      [-6.8, 9.5],
      [6.8, 9.5],
    ]) {
      const lanternAnchor = new THREE.Group();
      lanternAnchor.position.set(lx, 0, lz);
      lanternAnchor.rotation.y = Math.atan2(-lx, -lz);
      const procLantern = new THREE.Group();
      const customLantern = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.24, 8), stoneMat);
      base.position.y = 0.12;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.82, 8), stoneMat);
      post.position.y = 0.62;
      const lampBox = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), lanternGlowMat);
      lampBox.position.y = 1.2;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.44, 0.24, 8), stoneMat);
      roof.position.y = 1.5;
      procLantern.add(base, post, lampBox, roof);
      lanternAnchor.add(procLantern, customLantern);
      this.bambooDecorGroup.add(lanternAnchor);
      this.extraPropSlots.lantern.push({
        procedural: procLantern,
        custom: customLantern,
      });

      for (let k = 0; k < 3; k++) {
        const stalk = new THREE.Mesh(
          new THREE.CylinderGeometry(0.045, 0.055, 2.4 + (k % 2) * 0.55, 8),
          bambooStalkMat,
        );
        stalk.position.set(
          lx + (lx > 0 ? 0.55 : -0.55) + (k - 1) * 0.16,
          1.2,
          lz + (k % 2 === 0 ? 0.18 : -0.18),
        );
        stalk.rotation.z = (k - 1) * 0.04;
        this.bambooDecorGroup.add(stalk);
      }
    }
    this.bambooDecorGroup.visible = false;
    scene.add(this.bambooDecorGroup);

    // 2.5. 炽阳红土大满贯馆：金色圆弧大满贯穹顶拱梁 + 烈阳热风涡底线光带 + 四角冠军火炬塔
    const goldDomeMat = new THREE.MeshStandardMaterial({
      color: '#FFBE00',
      roughness: 0.5,
      metalness: 0.14,
    });
    const crimsonBannerMat = new THREE.MeshStandardMaterial({
      color: '#E8452A',
      roughness: 0.52,
      metalness: 0.06,
    });
    const heatVortexMat = new THREE.MeshBasicMaterial({
      color: '#FFBE00',
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
    });
    // 底线「烈阳热风涡」黄金能量带
    for (const sz of [-1, 1]) {
      const heatStrip = new THREE.Mesh(
        new THREE.PlaneGeometry(6.4, 1.35),
        heatVortexMat,
      );
      heatStrip.rotation.x = -Math.PI / 2;
      heatStrip.position.set(0, 0.0025, sz * 7.65);
      this.crimsonDecorGroup.add(heatStrip);
    }
    // 北侧巨型金色圆弧大满贯双穹顶拱梁（完全位于北外墙后方，零遮挡）
    const northGoldArch = new THREE.Mesh(
      new THREE.TorusGeometry(11.8, 0.28, 12, 48, Math.PI),
      goldDomeMat,
    );
    northGoldArch.position.set(0, 4.2, -16.15);
    const northCrimsonArch = new THREE.Mesh(
      new THREE.TorusGeometry(10.8, 0.16, 10, 44, Math.PI),
      crimsonBannerMat,
    );
    northCrimsonArch.position.set(0, 4.2, -16.0);
    this.crimsonDecorGroup.add(northGoldArch, northCrimsonArch);

    // 东/西外沿对称大满贯金色圆弧穹顶肋拱（位于 |x|=13.85m 外墙上方，绝不挡镜头）
    for (const sx of [-1, 1]) {
      const sideArch = new THREE.Mesh(
        new THREE.TorusGeometry(10.6, 0.22, 10, 44, Math.PI),
        goldDomeMat,
      );
      sideArch.rotation.y = Math.PI / 2;
      sideArch.position.set(sx * 13.85, 4.0, 0.1);
      this.crimsonDecorGroup.add(sideArch);
    }

    // 四角塔顶红金大满贯火炬灯杯
    const flameMat = new THREE.MeshBasicMaterial({ color: '#FFBE00' });
    const flameCoreMat = new THREE.MeshBasicMaterial({ color: '#FF4426' });
    for (const [tx, ty, tz] of [
      [-11.8, 7.6, -14.2],
      [11.8, 7.6, -14.2],
      [-11.6, 4.35, 13.2],
      [11.6, 4.35, 13.2],
    ] as [number, number, number][]) {
      const urn = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.28, 0.45, 16),
        goldDomeMat,
      );
      urn.position.set(tx, ty, tz);
      const flameGroup = new THREE.Group();
      flameGroup.position.set(tx, ty + 0.55, tz);
      const outerFlame = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.42, 0),
        flameMat,
      );
      outerFlame.scale.set(0.85, 1.45, 0.85);
      const innerFlame = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.24, 0),
        flameCoreMat,
      );
      innerFlame.scale.set(0.8, 1.3, 0.8);
      flameGroup.add(outerFlame, innerFlame);
      this.crimsonDecorGroup.add(urn, flameGroup);
      this.crimsonTorches.push(flameGroup);
    }

    // 炽阳红土馆内围四角冠军圣火柱（支持 torch 槽位替换为 3D 圣火柱，与竹韵石灯笼同位零遮挡相机）
    for (const [tx, tz] of [
      [-6.8, -9.2],
      [6.8, -9.2],
      [-6.8, 9.5],
      [6.8, 9.5],
    ]) {
      const torchAnchor = new THREE.Group();
      torchAnchor.position.set(tx, 0, tz);
      torchAnchor.rotation.y = Math.atan2(-tx, -tz);
      const procTorch = new THREE.Group();
      const customTorch = new THREE.Group();

      const plinth = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.36, 0.32, 12),
        crimsonBannerMat,
      );
      plinth.position.y = 0.16;
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.18, 1.55, 12),
        crimsonBannerMat,
      );
      pillar.position.y = 1.05;
      const bowl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.38, 0.18, 0.34, 14),
        goldDomeMat,
      );
      bowl.position.y = 1.98;
      const flamePivot = new THREE.Group();
      flamePivot.position.y = 2.38;
      const outerF = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), flameMat);
      outerF.scale.set(0.85, 1.45, 0.85);
      const innerF = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), flameCoreMat);
      innerF.scale.set(0.8, 1.3, 0.8);
      flamePivot.add(outerF, innerF);
      this.crimsonTorches.push(flamePivot);

      procTorch.add(plinth, pillar, bowl, flamePivot);
      torchAnchor.add(procTorch, customTorch);
      this.crimsonDecorGroup.add(torchAnchor);
      this.extraPropSlots.torch.push({
        procedural: procTorch,
        custom: customTorch,
      });
    }
    this.crimsonDecorGroup.visible = false;
    scene.add(this.crimsonDecorGroup);

    // 3. 星霓电音穹顶体育馆：纯电光青 + 电音紫 + 烈焰玫红巨型星环拱门与悬浮直播无人机
    const cyanArchMat = new THREE.MeshStandardMaterial({
      color: '#00D1FF',
      emissive: '#00A8FF',
      emissiveIntensity: 0.45,
      roughness: 0.5,
      metalness: 0.1,
    });
    const magentaArchMat = new THREE.MeshStandardMaterial({
      color: '#FF2E54',
      emissive: '#FF1E6E',
      emissiveIntensity: 0.45,
      roughness: 0.5,
      metalness: 0.1,
    });
    const limeStarMat = new THREE.MeshStandardMaterial({
      color: '#C4FF0E',
      emissive: '#A8E600',
      emissiveIntensity: 0.48,
      roughness: 0.5,
      metalness: 0.08,
    });

    const grandArch = new THREE.Mesh(
      new THREE.TorusGeometry(11.6, 0.24, 12, 48, Math.PI),
      cyanArchMat,
    );
    grandArch.position.set(0, 4.2, -16.2);
    this.cyberDecorGroup.add(grandArch);

    const innerArch = new THREE.Mesh(
      new THREE.TorusGeometry(10.6, 0.16, 10, 44, Math.PI),
      magentaArchMat,
    );
    innerArch.position.set(0, 4.2, -16.0);
    this.cyberDecorGroup.add(innerArch);

    for (const [cx, cy, cz, isMagenta] of [
      [-11.8, 7.6, -14.2, false],
      [11.8, 7.6, -14.2, true],
      [-11.6, 4.4, 13.2, true],
      [11.6, 4.4, 13.2, false],
    ] as [number, number, number, boolean][]) {
      const halo = new THREE.Group();
      halo.position.set(cx, cy, cz);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.15, 0.09, 10, 28),
        isMagenta ? magentaArchMat : cyanArchMat,
      );
      ring.rotation.x = Math.PI * 0.35;
      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.28, 0),
        limeStarMat,
      );
      star.position.y = 0.65;
      halo.add(ring, star);
      this.cyberDecorGroup.add(halo);
      this.starArchRings.push(halo);
    }

    const droneShellMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.52,
      metalness: 0.1,
    });
    for (const sx of [-7.1, 7.1]) {
      const drone = new THREE.Group();
      drone.position.set(sx, 3.2, -1.2);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 14), droneShellMat);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.38, 0.036, 8, 24),
        sx < 0 ? cyanArchMat : magentaArchMat,
      );
      ring.rotation.x = Math.PI / 2;
      drone.add(core, ring);
      this.cyberDecorGroup.add(drone);
      this.cyberDrones.push(drone);
    }
    this.cyberDecorGroup.visible = false;
    scene.add(this.cyberDecorGroup);
  }

  private buildDynamicOverlays(scene: THREE.Scene): void {
    scene.add(this.hazardsRoot);

    const beaconOuter = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.12, 36),
      new THREE.MeshBasicMaterial({
        color: '#FFBE00',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      }),
    );
    beaconOuter.rotation.x = -Math.PI / 2;
    const beaconInner = new THREE.Mesh(
      new THREE.CircleGeometry(0.88, 32),
      new THREE.MeshBasicMaterial({
        color: '#C4FF0E',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.24,
      }),
    );
    beaconInner.rotation.x = -Math.PI / 2;
    this.beaconGroup.add(beaconInner, beaconOuter);
    this.beaconGroup.position.y = 0.016;
    this.beaconGroup.visible = false;
    scene.add(this.beaconGroup);

    const procPortal = new THREE.Group();
    const customPortal = new THREE.Group();
    // 外部星环归一化高度 1.90m 底部在 y=0，下移半高使旋转中心与星门原点严格重合
    customPortal.position.set(0, -0.95, 0);
    const outerPortal = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.046, 12, 36),
      new THREE.MeshBasicMaterial({ color: '#00D1FF' }),
    );
    const innerPortal = new THREE.Mesh(
      new THREE.TorusGeometry(0.54, 0.028, 10, 32),
      new THREE.MeshBasicMaterial({ color: '#FF2E54' }),
    );
    const portalFill = new THREE.Mesh(
      new THREE.CircleGeometry(0.52, 28),
      new THREE.MeshBasicMaterial({
        color: '#00D1FF',
        transparent: true,
        opacity: 0.2,
        side: THREE.DoubleSide,
      }),
    );
    procPortal.add(outerPortal, innerPortal, portalFill);
    this.portalRingGroup.add(procPortal, customPortal);
    this.extraPropSlots.neonRing.push({
      procedural: procPortal,
      custom: customPortal,
    });
    this.portalRingGroup.visible = false;
    scene.add(this.portalRingGroup);

    const leafGeo = new THREE.PlaneGeometry(0.16, 0.07);
    const leafMat = new THREE.MeshBasicMaterial({
      color: '#00E676',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
    });
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(leafGeo, leafMat);
      m.position.set(
        (Math.random() - 0.5) * 9,
        0.5 + Math.random() * 2.1,
        (Math.random() - 0.5) * 14,
      );
      m.rotation.set(Math.random(), Math.random(), Math.random());
      this.windGroup.add(m);
      this.windParticles.push({
        mesh: m,
        speedScale: 0.8 + Math.random() * 0.65,
        bobOffset: Math.random() * Math.PI * 2,
      });
    }
    this.windGroup.visible = false;
    scene.add(this.windGroup);

    // 冠军纯白与阳光金三阶领奖台 + 旋转奖杯（分别支持 podium 与 trophy 槽位替换）
    this.podiumGroup.position.set(0, 0, 2.2);
    const procPodium = new THREE.Group();
    const customPodium = new THREE.Group();
    const podiumWhite = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.52,
      metalness: 0.06,
    });
    const podiumGold = new THREE.MeshStandardMaterial({
      color: '#FFBE00',
      roughness: 0.5,
      metalness: 0.14,
    });
    const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.76, 0.54, 24), podiumWhite);
    tier1.position.set(0, 0.27, 0);
    tier1.castShadow = true;
    const tier1Trim = new THREE.Mesh(new THREE.TorusGeometry(0.73, 0.045, 10, 28), podiumGold);
    tier1Trim.rotation.x = Math.PI / 2;
    tier1Trim.position.set(0, 0.53, 0);
    const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.62, 0.36, 22), podiumWhite);
    tier2.position.set(-1.18, 0.18, 0.08);
    tier2.castShadow = true;
    const tier3 = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.6, 0.26, 22), podiumWhite);
    tier3.position.set(1.18, 0.13, 0.08);
    tier3.castShadow = true;
    procPodium.add(tier1, tier1Trim, tier2, tier3);
    this.extraPropSlots.podium.push({
      procedural: procPodium,
      custom: customPodium,
    });

    this.trophyCupGroup.position.set(0.42, 0.94, 0.14);
    const procTrophy = new THREE.Group();
    const customTrophy = new THREE.Group();
    customTrophy.position.set(0, -0.34, 0);
    const cupBase = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.14, 16), podiumGold);
    cupBase.position.y = -0.22;
    const cupStem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.22, 12), podiumGold);
    cupStem.position.y = -0.06;
    const cupBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.1, 0.28, 18), podiumGold);
    cupBowl.position.y = 0.15;
    const cupStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), podiumGold);
    cupStar.position.y = 0.4;
    procTrophy.add(cupBase, cupStem, cupBowl, cupStar);
    this.trophyCupGroup.add(procTrophy, customTrophy);
    this.extraPropSlots.trophy.push({
      procedural: procTrophy,
      custom: customTrophy,
    });

    this.podiumGroup.add(procPodium, customPodium, this.trophyCupGroup);
    this.podiumGroup.visible = false;
    scene.add(this.podiumGroup);
  }

  private createHazardMeshGroup(hz: CourtHazardZone): THREE.Group {
    const grp = new THREE.Group();
    grp.position.set(hz.pos.x, 0.018, hz.pos.z);

    if (hz.kind === 'ice_sheet') {
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(hz.radius * 1.12, 36),
        new THREE.MeshBasicMaterial({
          color: '#38E8FF',
          transparent: true,
          opacity: 0.44,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      disc.rotation.x = -Math.PI / 2;
      const rim = new THREE.Mesh(
        new THREE.RingGeometry(hz.radius * 0.94, hz.radius * 1.14, 36),
        new THREE.MeshBasicMaterial({
          color: '#FFFFFF',
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      rim.rotation.x = -Math.PI / 2;
      const frostCurtain = new THREE.Mesh(
        new THREE.CylinderGeometry(hz.radius * 1.05, hz.radius * 1.12, 1.35, 24, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#7CF3FF',
          transparent: true,
          opacity: 0.24,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      frostCurtain.position.y = 0.68;
      grp.add(disc, rim, frostCurtain);
      // 环绕立体冰晶尖柱（大幅放大绝招视觉规模！）
      const crystalGeo = new THREE.ConeGeometry(0.16, 0.78, 5);
      const crystalMat = new THREE.MeshBasicMaterial({
        color: '#CFFAFE',
        transparent: true,
        opacity: 0.86,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const spire = new THREE.Mesh(crystalGeo, crystalMat);
        spire.position.set(Math.cos(a) * hz.radius * 0.96, 0.36, Math.sin(a) * hz.radius * 0.96);
        spire.rotation.z = -Math.cos(a) * 0.28;
        spire.rotation.x = Math.sin(a) * 0.28;
        grp.add(spire);
      }
    } else if (hz.kind === 'blaze_ring') {
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(hz.radius * 1.15, 36),
        new THREE.MeshBasicMaterial({
          color: '#FF3B30',
          transparent: true,
          opacity: 0.42,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      disc.rotation.x = -Math.PI / 2;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(hz.radius * 0.88, hz.radius * 1.18, 36),
        new THREE.MeshBasicMaterial({
          color: '#FFB800',
          transparent: true,
          opacity: 0.95,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      const flameWall = new THREE.Mesh(
        new THREE.CylinderGeometry(hz.radius * 1.16, hz.radius * 0.98, 1.75, 24, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#FF6B00',
          transparent: true,
          opacity: 0.32,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      flameWall.position.y = 0.88;
      const upperRing = new THREE.Mesh(
        new THREE.TorusGeometry(hz.radius * 0.98, 0.06, 8, 32),
        new THREE.MeshBasicMaterial({
          color: '#FFE066',
          transparent: true,
          opacity: 0.88,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      upperRing.rotation.x = Math.PI / 2;
      upperRing.position.y = 1.05;
      grp.add(disc, ring, flameWall, upperRing);
    } else if (hz.kind === 'forest_grove') {
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(hz.radius * 1.14, 36),
        new THREE.MeshBasicMaterial({
          color: '#00E676',
          transparent: true,
          opacity: 0.36,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      disc.rotation.x = -Math.PI / 2;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(hz.radius * 0.92, hz.radius * 1.16, 36),
        new THREE.MeshBasicMaterial({
          color: '#FFE066',
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      const bambooAura = new THREE.Mesh(
        new THREE.CylinderGeometry(hz.radius * 1.08, hz.radius * 0.95, 1.6, 24, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#22E58B',
          transparent: true,
          opacity: 0.25,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      bambooAura.position.y = 0.8;
      grp.add(disc, ring, bambooAura);
    } else if (hz.kind === 'tidal_wave') {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(hz.radius * 0.35, hz.radius * 1.18, 36),
        new THREE.MeshBasicMaterial({
          color: '#00E5FF',
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      const waveCrown = new THREE.Mesh(
        new THREE.CylinderGeometry(hz.radius * 1.25, hz.radius * 0.85, 1.35, 24, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#38BDF8',
          transparent: true,
          opacity: 0.34,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      waveCrown.position.y = 0.68;
      grp.add(ring, waveCrown);
    } else if (hz.kind === 'taichi_vortex') {
      const halfA = new THREE.Mesh(
        new THREE.RingGeometry(0.2, hz.radius * 1.15, 28, 1, 0, Math.PI),
        new THREE.MeshBasicMaterial({
          color: '#00E676',
          transparent: true,
          opacity: 0.58,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      halfA.rotation.x = -Math.PI / 2;
      const halfB = new THREE.Mesh(
        new THREE.RingGeometry(0.2, hz.radius * 1.15, 28, 1, Math.PI, Math.PI),
        new THREE.MeshBasicMaterial({
          color: '#FFBE00',
          transparent: true,
          opacity: 0.58,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      halfB.rotation.x = -Math.PI / 2;
      const vortexWall = new THREE.Mesh(
        new THREE.CylinderGeometry(hz.radius * 1.2, hz.radius * 0.65, 1.8, 24, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#34D399',
          transparent: true,
          opacity: 0.26,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      vortexWall.position.y = 0.9;
      grp.add(halfA, halfB, vortexWall);
    } else if (hz.kind === 'holo_clone') {
      const holoMat = new THREE.MeshBasicMaterial({
        color: '#00E5FF',
        transparent: true,
        opacity: 0.66,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const body = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.26, 0.54, 8, 14),
        holoMat,
      );
      body.position.y = 0.72;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), holoMat);
      head.position.y = 1.3;
      const baseRing = new THREE.Mesh(
        new THREE.RingGeometry(hz.radius * 0.85, hz.radius * 1.15, 36),
        holoMat,
      );
      baseRing.rotation.x = -Math.PI / 2;
      const shieldWall = new THREE.Mesh(
        new THREE.CylinderGeometry(hz.radius * 0.96, hz.radius * 1.05, 1.55, 24, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#38BDF8',
          transparent: true,
          opacity: 0.24,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      shieldWall.position.y = 0.78;
      grp.add(body, head, baseRing, shieldWall);
    }

    return grp;
  }

  public syncArenaDynamics(params: {
    hazards: CourtHazardZone[];
    beacon: BreakBeacon | null;
    portalRing: { x: number; y: number; radius: number } | null;
    windSpeedX: number;
    showPodium: boolean;
    dt: number;
    ballPos?: Vec3;
  }): void {
    const { hazards, beacon, portalRing, windSpeedX, showPodium, dt, ballPos } = params;
    if (ballPos) {
      this.lastBallPos = ballPos;
    }

    const activeIds = new Set<number>();
    for (const hz of hazards) {
      activeIds.add(hz.id);
      let vis = this.hazardVisuals.get(hz.id);
      if (!vis) {
        vis = this.createHazardMeshGroup(hz);
        this.hazardVisuals.set(hz.id, vis);
        this.hazardsRoot.add(vis);
      }
      vis.position.set(hz.pos.x, 0.015, hz.pos.z);
      if (hz.kind === 'taichi_vortex' || hz.kind === 'holo_clone') {
        vis.rotation.y += dt * 2.6;
      } else if (hz.kind === 'tidal_wave') {
        const expand = 1.15 - (hz.remainingSec / Math.max(0.1, hz.maxSec)) * 0.65;
        vis.scale.setScalar(expand);
      }
    }
    for (const [id, vis] of this.hazardVisuals.entries()) {
      if (!activeIds.has(id)) {
        this.hazardsRoot.remove(vis);
        this.hazardVisuals.delete(id);
      }
    }

    if (beacon && beacon.remainingSec > 0) {
      this.beaconGroup.visible = true;
      this.beaconGroup.position.set(beacon.pos.x, 0.016, beacon.pos.z);
      this.beaconGroup.rotation.y += dt * 2.4;
      const pulse = 0.94 + Math.sin(this.pulseTime * 8) * 0.08;
      this.beaconGroup.scale.set(pulse, 1, pulse);
    } else {
      this.beaconGroup.visible = false;
    }

    if (portalRing) {
      this.portalRingGroup.visible = true;
      this.portalRingGroup.position.set(portalRing.x, portalRing.y, 0);
      this.portalRingGroup.rotation.z += dt * 2.2;
    } else {
      this.portalRingGroup.visible = false;
    }

    if (Math.abs(windSpeedX) > 0.12) {
      this.windGroup.visible = true;
      for (const wp of this.windParticles) {
        wp.mesh.position.x += windSpeedX * wp.speedScale * dt * 1.65;
        wp.mesh.position.y += Math.sin(this.pulseTime * 3 + wp.bobOffset) * dt * 0.25;
        wp.mesh.rotation.x += dt * 2.5;
        wp.mesh.rotation.y += dt * 3.1;
        if (wp.mesh.position.x > 6.5) wp.mesh.position.x = -6.5;
        if (wp.mesh.position.x < -6.5) wp.mesh.position.x = 6.5;
      }
    } else {
      this.windGroup.visible = false;
    }

    this.podiumGroup.visible = showPodium;
    if (showPodium) {
      this.trophyCupGroup.rotation.y += dt * 1.8;
      this.trophyCupGroup.position.y = 0.94 + Math.sin(this.pulseTime * 3.2) * 0.05;
    }

    if (!this.crowdTickedViaUpdate) {
      this.stepCrowdAndConfetti(dt, this.lastBallPos);
      this.stepStadiumDecor(dt, windSpeedX);
    }
    this.crowdTickedViaUpdate = false;
  }

  private buildNet(scene: THREE.Scene): void {
    const netGroup = new THREE.Group();
    const segs = 24;
    const netGeo = new THREE.PlaneGeometry(NET_HALF_WIDTH * 2, 1, segs, 1);
    const posAttr = netGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const yNorm = posAttr.getY(i);
      const topH = getNetHeightAtX(x);
      const bottomH = 0.06;
      posAttr.setY(i, yNorm > 0 ? topH : bottomH);
    }
    netGeo.computeVertexNormals();

    const netMesh = new THREE.Mesh(
      netGeo,
      new THREE.MeshStandardMaterial({
        color: '#0F1B35',
        roughness: 0.82,
        metalness: 0.04,
        transparent: true,
        opacity: 0.76,
        side: THREE.DoubleSide,
      }),
    );
    netMesh.castShadow = true;
    netGroup.add(netMesh);

    const tapePoints: THREE.Vector3[] = [];
    for (let i = 0; i <= segs; i++) {
      const x = -NET_HALF_WIDTH + (i / segs) * NET_HALF_WIDTH * 2;
      tapePoints.push(new THREE.Vector3(x, getNetHeightAtX(x), 0));
    }
    const tapeCurve = new THREE.CatmullRomCurve3(tapePoints);
    const tapeMesh = new THREE.Mesh(
      new THREE.TubeGeometry(tapeCurve, 28, 0.025, 8, false),
      new THREE.MeshStandardMaterial({
        color: '#FFFFFF',
        roughness: 0.56,
        metalness: 0.04,
      }),
    );
    tapeMesh.castShadow = true;
    netGroup.add(tapeMesh);

    const postGeo = new THREE.CylinderGeometry(
      0.052,
      0.058,
      NET_SIDE_HEIGHT + 0.06,
      14,
    );
    const postMat = new THREE.MeshStandardMaterial({
      color: '#0F1B35',
      roughness: 0.54,
      metalness: 0.1,
    });
    const postCapMat = new THREE.MeshStandardMaterial({
      color: '#C4FF0E',
      roughness: 0.5,
      metalness: 0.08,
    });
    for (const sign of [-1, 1] as const) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(sign * NET_HALF_WIDTH, (NET_SIDE_HEIGHT + 0.06) / 2, 0);
      post.castShadow = true;
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.066, 12, 10),
        postCapMat,
      );
      cap.position.set(sign * NET_HALF_WIDTH, NET_SIDE_HEIGHT + 0.08, 0);
      netGroup.add(post, cap);
    }

    const centerStrap = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, NET_CENTER_HEIGHT, 0.03),
      new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.58 }),
    );
    centerStrap.position.set(0, NET_CENTER_HEIGHT / 2, 0);
    netGroup.add(centerStrap);
    scene.add(netGroup);
  }

  private buildPerimeterBarriers(scene: THREE.Scene): void {
    const barrierGroup = new THREE.Group();
    const postMat = new THREE.MeshStandardMaterial({
      color: '#0F1B35',
      roughness: 0.54,
      metalness: 0.1,
    });

    const addWallSegment = (
      x: number,
      z: number,
      lenX: number,
      lenZ: number,
      height = 0.44,
      faceYaw = 0,
      customScaleY = 0.72,
    ): void => {
      const segAnchor = new THREE.Group();
      segAnchor.position.set(x, 0, z);
      const procSeg = new THREE.Group();
      const customSeg = new THREE.Group();
      customSeg.rotation.y = faceYaw;

      const body = new THREE.Mesh(
        new THREE.BoxGeometry(lenX, height, lenZ),
        this.barrierWallMat,
      );
      body.position.set(0, height / 2, 0);
      body.castShadow = true;
      body.receiveShadow = true;

      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(lenX + 0.04, 0.06, lenZ + 0.04),
        this.barrierTrimMat,
      );
      rail.position.set(0, height + 0.03, 0);
      procSeg.add(body, rail);
      segAnchor.add(procSeg, customSeg);
      barrierGroup.add(segAnchor);
      this.extraPropSlots.billboard.push({
        procedural: procSeg,
        custom: customSeg,
        customScale: [1, customScaleY, 1],
        tileSpan: Math.max(lenX, lenZ),
      });
    };

    // 北侧主广告围挡（面朝 +Z 球场）
    addWallSegment(0, -9.65, 11.2, 0.2, 0.48, 0, 0.72);
    // 南侧低矮护栏（面朝 -Z 球场，严格压低高度确保 Preset 0/1 镜头零遮挡）
    addWallSegment(-3.4, 9.65, 4.4, 0.2, 0.36, Math.PI, 0.48);
    addWallSegment(3.4, 9.65, 4.4, 0.2, 0.36, Math.PI, 0.48);

    // 西/东两侧边线赛事围挡（分别面朝 +X / -X 球场内侧）
    addWallSegment(-5.6, -5.85, 0.2, 7.6, 0.44, Math.PI / 2, 0.72);
    addWallSegment(-5.6, 5.85, 0.2, 7.6, 0.44, Math.PI / 2, 0.72);
    addWallSegment(5.6, -6.1, 0.2, 7.1, 0.44, -Math.PI / 2, 0.72);
    addWallSegment(5.6, 6.1, 0.2, 7.1, 0.44, -Math.PI / 2, 0.72);

    const cornerPostGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.56, 14);
    for (const [cx, cz] of [
      [-5.6, -9.65],
      [5.6, -9.65],
      [-5.6, 9.65],
      [5.6, 9.65],
    ]) {
      const post = new THREE.Mesh(cornerPostGeo, postMat);
      post.position.set(cx, 0.28, cz);
      post.castShadow = true;
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.15, 12, 10),
        this.barrierTrimMat,
      );
      cap.position.set(cx, 0.56, cz);
      barrierGroup.add(post, cap);
    }

    scene.add(barrierGroup);
  }

  private buildParkProps(scene: THREE.Scene): void {
    const propsGroup = new THREE.Group();

    const benchTopMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.56,
      metalness: 0.05,
    });
    const legMat = new THREE.MeshStandardMaterial({
      color: '#0F1B35',
      roughness: 0.54,
      metalness: 0.1,
    });
    const addBench = (x: number, z: number, bottleColor: string): void => {
      const anchor = new THREE.Group();
      anchor.position.set(x, 0, z);
      const bench = new THREE.Group();
      const customBench = new THREE.Group();
      const seat = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.07, 1.65),
        benchTopMat,
      );
      seat.position.y = 0.4;
      seat.castShadow = true;
      seat.receiveShadow = true;
      bench.add(seat);

      for (const lz of [-0.62, 0.62]) {
        const leg = new THREE.Mesh(
          new THREE.BoxGeometry(0.4, 0.4, 0.09),
          legMat,
        );
        leg.position.set(0, 0.2, lz);
        leg.castShadow = true;
        bench.add(leg);
      }

      const bottle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.058, 0.058, 0.22, 12),
        new THREE.MeshStandardMaterial({
          color: bottleColor,
          roughness: 0.52,
          metalness: 0.06,
        }),
      );
      bottle.position.set(-0.05, 0.54, 0.45);
      bottle.castShadow = true;
      bench.add(bottle);

      anchor.add(bench, customBench);
      this.propSlots.bench.push({ procedural: bench, custom: customBench });
      propsGroup.add(anchor);
    };
    addBench(4.55, -3.1, '#FF2E54');
    addBench(4.55, 3.1, '#00D1FF');

    const poleMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.54,
      metalness: 0.08,
    });
    const addParasol = (
      x: number,
      z: number,
      canopyMat: THREE.MeshStandardMaterial,
    ): void => {
      const anchor = new THREE.Group();
      anchor.position.set(x, 0, z);
      const parasol = new THREE.Group();
      const customParasol = new THREE.Group();

      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.34, 0.09, 14),
        legMat,
      );
      base.position.y = 0.045;
      parasol.add(base);

      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.038, 0.042, 2.32, 10),
        poleMat,
      );
      pole.position.y = 1.16;
      pole.castShadow = true;
      parasol.add(pole);

      const canopy = new THREE.Group();
      canopy.position.y = 2.3;
      canopy.rotation.z = 0.1;
      const mainCone = new THREE.Mesh(
        new THREE.ConeGeometry(1.16, 0.46, 10),
        canopyMat,
      );
      mainCone.castShadow = true;
      const topCap = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 10, 8),
        new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.54 }),
      );
      topCap.position.y = 0.25;
      canopy.add(mainCone, topCap);
      parasol.add(canopy);

      anchor.add(parasol, customParasol);
      this.propSlots.parasol.push({
        procedural: parasol,
        custom: customParasol,
      });
      propsGroup.add(anchor);
    };
    addParasol(6.4, -4.8, this.parasolMatA);
    addParasol(6.4, 4.8, this.parasolMatB);

    const addToyTree = (x: number, z: number, scale = 1): void => {
      const anchor = new THREE.Group();
      anchor.position.set(x, 0, z);
      anchor.scale.setScalar(scale);
      const tree = new THREE.Group();
      const customTree = new THREE.Group();

      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.32, 1.85, 12),
        this.treeTrunkMat,
      );
      trunk.position.y = 0.92;
      trunk.castShadow = true;
      tree.add(trunk);

      const lowerCrown = new THREE.Mesh(
        new THREE.SphereGeometry(1.15, 16, 14),
        this.treeLeafDarkMat,
      );
      lowerCrown.position.y = 2.3;
      lowerCrown.scale.set(1.1, 0.9, 1.1);
      lowerCrown.castShadow = true;

      const upperCrown = new THREE.Mesh(
        new THREE.SphereGeometry(0.84, 14, 12),
        this.treeLeafLightMat,
      );
      upperCrown.position.set(0.16, 3.15, -0.1);
      upperCrown.castShadow = true;

      tree.add(lowerCrown, upperCrown);
      anchor.add(tree, customTree);
      this.propSlots.tree.push({ procedural: tree, custom: customTree });
      propsGroup.add(anchor);
    };

    addToyTree(-16.2, -16.8, 1.3);
    addToyTree(16.2, -16.8, 1.25);
    addToyTree(-16.6, -3.6, 1.15);
    addToyTree(16.6, -1.8, 1.18);
    addToyTree(-16.2, 15.6, 1.1);
    addToyTree(16.2, 15.6, 1.08);

    scene.add(propsGroup);
  }

  private buildUmpire(scene: THREE.Scene): void {
    const chairGroup = new THREE.Group();
    chairGroup.position.set(-4.35, 0, 0);
    chairGroup.rotation.y = Math.PI / 2;

    const frameMat = new THREE.MeshStandardMaterial({
      color: '#0F1B35',
      roughness: 0.54,
      metalness: 0.1,
    });
    const seatMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.54,
      metalness: 0.05,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: '#FFE5D3',
      roughness: 0.58,
      metalness: 0.03,
    });
    const darkStripeMat = new THREE.MeshStandardMaterial({
      color: '#0F1B35',
      roughness: 0.56,
      metalness: 0.06,
    });
    const visorMat = new THREE.MeshStandardMaterial({
      color: '#FFBE00',
      roughness: 0.5,
      metalness: 0.08,
    });

    const procChair = new THREE.Group();
    const customChair = new THREE.Group();
    for (const [lx, lz] of [
      [-0.28, -0.26],
      [0.28, -0.26],
      [-0.24, 0.24],
      [0.24, 0.24],
    ]) {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.034, 0.04, 1.32, 10),
        frameMat,
      );
      leg.position.set(lx, 0.66, lz);
      leg.castShadow = true;
      procChair.add(leg);
    }
    const footRest = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.05, 0.14),
      frameMat,
    );
    footRest.position.set(0, 0.74, 0.28);
    const seat = new THREE.Mesh(
      new THREE.BoxGeometry(0.64, 0.08, 0.56),
      seatMat,
    );
    seat.position.set(0, 1.32, 0);
    seat.castShadow = true;
    const backrest = new THREE.Mesh(
      new THREE.BoxGeometry(0.6, 0.46, 0.07),
      frameMat,
    );
    backrest.position.set(0, 1.58, -0.24);
    backrest.castShadow = true;
    procChair.add(footRest, seat, backrest);
    chairGroup.add(procChair, customChair);
    this.propSlots.chair.push({ procedural: procChair, custom: customChair });

    // 精致潮玩风赛事主裁
    this.umpireBodyGroup.position.set(0, 1.36, 0.02);
    const procUmpire = new THREE.Group();
    const customUmpire = new THREE.Group();
    const torsoLower = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.2, 0.16, 16),
      darkStripeMat,
    );
    torsoLower.position.y = 0.14;
    const torsoMid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.195, 0.19, 0.14, 16),
      seatMat,
    );
    torsoMid.position.y = 0.29;
    const torsoTop = new THREE.Mesh(
      new THREE.SphereGeometry(0.195, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      darkStripeMat,
    );
    torsoTop.position.y = 0.35;
    procUmpire.add(torsoLower, torsoMid, torsoTop);

    for (const sx of [-0.1, 0.1]) {
      const shoe = new THREE.Mesh(
        new THREE.SphereGeometry(0.075, 10, 8),
        darkStripeMat,
      );
      shoe.scale.set(0.92, 0.68, 1.3);
      shoe.position.set(sx, -0.26, 0.24);
      procUmpire.add(shoe);
    }

    this.umpireHeadPivot.position.set(0, 0.62, 0);
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 18, 16),
      skinMat,
    );
    head.castShadow = true;
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.228, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.45),
      visorMat,
    );
    cap.position.y = 0.02;
    const brim = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.032, 0.16),
      visorMat,
    );
    brim.position.set(0, 0.05, 0.2);

    const eyeGeo = new THREE.SphereGeometry(0.025, 8, 8);
    const leftEye = new THREE.Mesh(eyeGeo, darkStripeMat);
    leftEye.position.set(-0.07, -0.01, 0.2);
    const rightEye = leftEye.clone();
    rightEye.position.x = 0.07;

    this.umpireHeadPivot.add(head, cap, brim, leftEye, rightEye);
    procUmpire.add(this.umpireHeadPivot);
    this.umpireBodyGroup.add(procUmpire, customUmpire);
    this.propSlots.umpire.push({
      procedural: procUmpire,
      custom: customUmpire,
    });

    const makeSignalArm = (sideX: number, paddleHex: string): THREE.Group => {
      const pivot = new THREE.Group();
      pivot.position.set(sideX, 0.36, 0.04);
      const arm = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.048, 0.2, 6, 8),
        skinMat,
      );
      arm.position.set(0, -0.12, 0.06);
      arm.rotation.x = 0.45;
      const signHandle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.016, 0.016, 0.14, 8),
        frameMat,
      );
      signHandle.position.set(0, -0.24, 0.14);
      signHandle.rotation.x = Math.PI * 0.35;
      const signFace = new THREE.Mesh(
        new THREE.CylinderGeometry(0.115, 0.115, 0.024, 16),
        new THREE.MeshStandardMaterial({
          color: paddleHex,
          roughness: 0.52,
          metalness: 0.06,
        }),
      );
      signFace.rotation.z = Math.PI / 2;
      signFace.position.set(0, -0.32, 0.22);
      pivot.add(arm, signHandle, signFace);
      return pivot;
    };

    this.umpireGoodArm = makeSignalArm(0.23, '#00C968');
    this.umpireFaultArm = makeSignalArm(-0.23, '#FF2E54');
    this.umpireBodyGroup.add(this.umpireGoodArm, this.umpireFaultArm);

    chairGroup.add(this.umpireBodyGroup);
    scene.add(chairGroup);
  }

  public setMachineVisible(visible: boolean): void {
    this.machineGroup.visible = visible;
  }

  public setCustomSceneProp(
    slot: ScenePropSlot,
    protoGroup: THREE.Group | null,
  ): void {
    const entries = this.propSlots[slot];
    for (const entry of entries) {
      for (const prev of entry.custom.children) {
        disposeObject3DResources(prev);
      }
      entry.custom.clear();
      if (protoGroup) {
        entry.procedural.visible = false;
        entry.custom.add(protoGroup.clone(true));
      } else {
        entry.procedural.visible = true;
      }
    }
    if (slot === 'chair') {
      this.hasCustomChair = Boolean(protoGroup);
      this.umpireBodyGroup.position.y = this.hasCustomChair ? 1.18 : 1.36;
    }
    if (slot === 'umpire') {
      this.customUmpireAsset = null;
      for (const k of Object.keys(this.umpireRigPose)) {
        delete this.umpireRigPose[k];
      }
      // 挂载 3D 定制主裁模型时隐藏程序化信号手臂，避免胶囊臂穿模
      this.umpireGoodArm.visible = !protoGroup;
      this.umpireFaultArm.visible = !protoGroup;
    }
  }

  /**
   * 挂载已绑骨的 3D 裁判员模型：自动屈膝端坐于高脚裁判椅座面上（头顶位于遮阳棚下方），
   * 并实时驱动转头追球、得分/犯规举臂判罚与获胜鼓掌欢呼动画。
   */
  public setCustomUmpireAsset(asset: NormalizedCharacterAsset | null): void {
    const entries = this.propSlots.umpire;
    for (const entry of entries) {
      for (const prev of entry.custom.children) {
        disposeObject3DResources(prev);
      }
      entry.custom.clear();
    }
    this.customUmpireAsset = asset;
    for (const k of Object.keys(this.umpireRigPose)) {
      delete this.umpireRigPose[k];
    }

    if (asset && entries[0]) {
      entries[0].procedural.visible = false;
      const seatedAnchor = new THREE.Group();
      // 角色标准局部前向为 -Z，旋转 180° 映射至裁判椅局部前向 +Z（面向球场正中）
      seatedAnchor.rotation.y = Math.PI;
      // 下沉臀部并后移对齐裁判椅实测座垫中心（dx ≈ -0.12m），使背部贴靠椅背、双腿自然垂于椅前
      seatedAnchor.position.set(0, -0.24, -0.14);
      seatedAnchor.add(asset.wrapper);
      entries[0].custom.add(seatedAnchor);
      this.umpireGoodArm.visible = false;
      this.umpireFaultArm.visible = false;
      this.driveCustomUmpireBones(1, 0, false, false, false);
    } else if (entries[0]) {
      entries[0].procedural.visible = true;
      this.umpireGoodArm.visible = true;
      this.umpireFaultArm.visible = true;
    }
  }

  private driveCustomUmpireBones(
    blend: number,
    headYaw: number,
    signalGood: boolean,
    signalFault: boolean,
    isVictoryCheer: boolean,
  ): void {
    const asset = this.customUmpireAsset;
    if (!asset) return;

    const frames = asset.rigFrames;
    const applyBone = (
      key: keyof NormalizedCharacterAsset['bones'],
      tx: number,
      ty: number,
      tz: number,
    ): void => {
      const frame = frames?.[key];
      const bone = frame?.bone ?? asset.bones[key];
      if (!bone) return;
      let cur = this.umpireRigPose[key];
      if (!cur) {
        cur = [tx, ty, tz];
        this.umpireRigPose[key] = cur;
      } else {
        cur[0] += (tx - cur[0]) * blend;
        cur[1] += (ty - cur[1]) * blend;
        cur[2] += (tz - cur[2]) * blend;
      }
      if (frame) {
        this.tempUmpireEuler.set(cur[0], cur[1], cur[2], 'YXZ');
        this.tempUmpireDeltaQuat.setFromEuler(this.tempUmpireEuler);
        this.tempUmpireLocalQuat
          .copy(frame.restParentCharQuatInv)
          .multiply(this.tempUmpireDeltaQuat)
          .multiply(frame.restParentCharQuat)
          .multiply(frame.restLocalQuat);
        bone.quaternion.copy(this.tempUmpireLocalQuat);
      } else {
        bone.rotation.set(cur[0], cur[1], cur[2]);
      }
    };

    const wave = Math.sin(this.pulseTime * 14) * 0.16;
    const breath = Math.sin(this.pulseTime * 2.4) * 0.03;

    // 端坐屈膝姿势：大腿平伸向前(+1.42)，小腿垂直下垂(-1.42)，双脚微展
    const footTap = isVictoryCheer ? Math.sin(this.pulseTime * 11) * 0.16 : 0;
    applyBone('leftLeg', 1.42, 0, -0.1);
    applyBone('leftLowerLeg', -1.42 + footTap, 0, 0);
    applyBone('rightLeg', 1.42, 0, 0.1);
    applyBone('rightLowerLeg', -1.42 - footTap, 0, 0);

    // 专注观赛微倾躯干 + 实时转头追球
    applyBone('spine', 0.08 + breath, headYaw * 0.22, 0);
    applyBone('head', 0.06, headYaw, 0);

    // 手臂：平时轻搭扶手，好球举右臂，出界/犯规举左臂，夺冠双臂高举欢呼
    let rArmX = 0.62;
    let rArmZ = 0.14;
    let rForeX = 0.78;
    let lArmX = 0.62;
    let lArmZ = -0.14;
    let lForeX = 0.78;

    if (isVictoryCheer) {
      rArmX = 2.38 + wave;
      rArmZ = 0.34;
      rForeX = 0.28;
      lArmX = 2.38 - wave;
      lArmZ = -0.34;
      lForeX = 0.28;
    } else if (signalGood) {
      rArmX = 2.35 + wave;
      rArmZ = 0.22;
      rForeX = 0.18;
    } else if (signalFault) {
      lArmX = 2.35 + wave;
      lArmZ = -0.22;
      lForeX = 0.18;
    }

    applyBone('rightArm', rArmX, 0, rArmZ);
    applyBone('rightForearm', rForeX, 0, 0);
    applyBone('leftArm', lArmX, 0, lArmZ);
    applyBone('leftForearm', lForeX, 0, 0);
  }

  /**
   * 替换或恢复 8 大场馆扩展地标/赛事道具槽位：
   * billboard / trophy / podium / scoreboard / lantern / palm / torch / neonRing
   */
  public setCustomArenaExtraProp(
    slot: ArenaExtraPropSlot,
    protoGroup: THREE.Group | null,
  ): void {
    const entries = this.extraPropSlots[slot];
    let protoWidthX = 1.2;
    if (protoGroup) {
      protoGroup.updateMatrixWorld(true);
      const pBox = new THREE.Box3().setFromObject(protoGroup);
      const pSize = new THREE.Vector3();
      pBox.getSize(pSize);
      if (Number.isFinite(pSize.x) && pSize.x > 0.1) {
        protoWidthX = pSize.x;
      }
    }
    for (const entry of entries) {
      for (const prev of entry.custom.children) {
        disposeObject3DResources(prev);
      }
      entry.custom.clear();
      if (protoGroup) {
        entry.procedural.visible = false;
        if (entry.tileSpan && entry.tileSpan > protoWidthX * 1.45) {
          const sx = entry.customScale ? entry.customScale[0] : 1;
          const sy = entry.customScale ? entry.customScale[1] : 1;
          const sz = entry.customScale ? entry.customScale[2] : 1;
          const unitW = Math.max(0.55, protoWidthX * sx);
          const count = Math.max(
            1,
            Math.floor(entry.tileSpan / (unitW * 1.06)),
          );
          const step = entry.tileSpan / count;
          const startX = -entry.tileSpan * 0.5 + step * 0.5;
          for (let i = 0; i < count; i += 1) {
            const inst = protoGroup.clone(true);
            inst.scale.set(
              inst.scale.x * sx,
              inst.scale.y * sy,
              inst.scale.z * sz,
            );
            inst.position.x = startX + i * step;
            entry.custom.add(inst);
          }
        } else {
          const inst = protoGroup.clone(true);
          if (entry.customScale) {
            inst.scale.set(
              inst.scale.x * entry.customScale[0],
              inst.scale.y * entry.customScale[1],
              inst.scale.z * entry.customScale[2],
            );
          }
          entry.custom.add(inst);
        }
      } else {
        entry.procedural.visible = true;
      }
    }
  }

  public hasCustomArenaExtraProp(slot: ArenaExtraPropSlot): boolean {
    return this.extraPropSlots[slot].some((e) => e.custom.children.length > 0);
  }

  public rotateScenePropYaw(slot: ScenePropSlot, stepRad = Math.PI / 2): void {
    for (const entry of this.propSlots[slot]) {
      entry.custom.rotation.y += stepRad;
    }
  }

  public resetCustomSceneProps(): void {
    for (const slot of Object.keys(this.propSlots) as ScenePropSlot[]) {
      this.setCustomSceneProp(slot, null);
    }
    for (const extraSlot of Object.keys(
      this.extraPropSlots,
    ) as ArenaExtraPropSlot[]) {
      this.setCustomArenaExtraProp(extraSlot, null);
    }
    this.setCustomSpectatorVariant(0, null);
    this.setCustomSpectatorVariant(1, null);
    this.setCustomSpectatorVariant(2, null);
    this.setCustomStadiumSeatModel(null);
  }

  public setServiceTargetHighlight(
    sideSignX: 1 | -1 | null,
    receiverSide: 'ai' | 'player' = 'ai',
  ): void {
    if (sideSignX === null) {
      this.serviceHighlightMesh.visible = false;
      return;
    }
    const serviceLen = COURT_HALF_LENGTH - NVZ_DEPTH;
    const serviceMidZ = NVZ_DEPTH + serviceLen / 2;
    this.serviceHighlightMesh.position.set(
      sideSignX * (COURT_HALF_WIDTH / 2),
      0.003,
      receiverSide === 'ai' ? -serviceMidZ : serviceMidZ,
    );
    this.serviceHighlightMesh.visible = true;
  }

  public triggerRefereeCall(kind: 'good' | 'fault'): void {
    this.callKind = kind;
    this.callTimer = 1.15;
  }

  public pulseMachine(dt: number, ballPos?: Vec3): void {
    this.umpireTickedThisFrame = true;
    this.pulseTime += dt;
    if (ballPos) {
      this.lastBallPos = ballPos;
    }
    if (this.machineGroup.visible) {
      const s = 1 + Math.sin(this.pulseTime * 3) * 0.025;
      this.machineHead.scale.set(s, 1, s);
    }

    if (ballPos) {
      const rawYaw = Math.atan2(-ballPos.z, Math.max(2.2, ballPos.x + 4.35));
      this.targetHeadYaw = Math.max(-0.68, Math.min(0.68, rawYaw));
    }
    const smooth = Math.min(1, dt * 10);
    const seatBaseY = this.hasCustomChair ? 1.18 : 1.36;
    let umpireYawOut = this.targetHeadYaw;
    let signalGood = false;
    let signalFault = false;

    if (this.callTimer > 0) {
      this.callTimer = Math.max(0, this.callTimer - dt);
      const wave = Math.sin(this.pulseTime * 15) * 0.08;
      if (this.callKind === 'good') {
        signalGood = true;
        this.umpireGoodArm.rotation.x +=
          (-2.35 + wave - this.umpireGoodArm.rotation.x) * smooth;
        this.umpireFaultArm.rotation.x +=
          (0 - this.umpireFaultArm.rotation.x) * smooth;
        this.umpireBodyGroup.position.y =
          seatBaseY + Math.abs(Math.sin(this.pulseTime * 9)) * 0.035;
        this.umpireHeadPivot.rotation.y +=
          (this.targetHeadYaw - this.umpireHeadPivot.rotation.y) * smooth;
      } else {
        signalFault = true;
        this.umpireFaultArm.rotation.x +=
          (-2.35 + wave - this.umpireFaultArm.rotation.x) * smooth;
        this.umpireGoodArm.rotation.x +=
          (0 - this.umpireGoodArm.rotation.x) * smooth;
        this.umpireBodyGroup.position.y = seatBaseY;
        umpireYawOut = Math.sin(this.pulseTime * 18) * 0.24;
        this.umpireHeadPivot.rotation.y = umpireYawOut;
      }
      if (this.callTimer <= 0) {
        this.callKind = null;
      }
    } else {
      this.umpireGoodArm.rotation.x +=
        (0 - this.umpireGoodArm.rotation.x) * smooth;
      this.umpireFaultArm.rotation.x +=
        (0 - this.umpireFaultArm.rotation.x) * smooth;
      this.umpireBodyGroup.position.y =
        seatBaseY + Math.sin(this.pulseTime * 2.2) * 0.01;
      this.umpireHeadPivot.rotation.y +=
        (this.targetHeadYaw - this.umpireHeadPivot.rotation.y) * smooth;
    }

    if (this.customUmpireAsset) {
      this.driveCustomUmpireBones(
        smooth,
        umpireYawOut,
        signalGood,
        signalFault,
        this.crowdState === 'victory_cheer',
      );
    }
  }

  public getSpectatorCount(): number {
    return this.crowdSeats.length;
  }

  public getArenaTheme(): ArenaThemeId {
    return this.currentThemeId;
  }
}
