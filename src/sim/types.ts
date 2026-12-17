export type Discipline = "ski" | "snowboard";

export type RideStyle = "big_mtn" | "park" | "arcade";

export type MountainPresetId = "bluebird" | "moguls" | "chutes" | "powder" | "alpenglow" | "blizzard";

export type CameraMode = "auto" | "big_line" | "chase" | "wide" | "pov";

export type Difficulty = "easy" | "mid" | "pro";

export type GraphicsQuality = "low" | "high";

export type GameMode = "free" | "comp";

export type GameScreen = "menu" | "ready" | "playing" | "run_summary" | "replay" | "podium";

export type RiderPhase =
  | "lift_unload"
  | "riding"
  | "wipeout"
  | "lift_load"
  | "finished";

export type BoardShapePresetId =
  | "twin_park"
  | "directional_freeride"
  | "swallowtail_pow"
  | "alpine_carve"
  | "jib_noodle";

export type BoardTailShape = "round" | "blunt" | "swallow" | "pin";

export type SkiShapePresetId =
  | "all_mountain"
  | "gs_race"
  | "fat_powder"
  | "park_twin";

export interface BoardShapeConfig {
  presetId: BoardShapePresetId;
  /** Snowboard length in cm (142 - 172) */
  lengthCm: number;
  /** Waist width in cm (23.5 - 28.5) */
  waistWidthCm: number;
  /** Nose fullness 0.6 (pointy) .. 1.25 (wide floaty surf nose) */
  noseWidthScale: number;
  /** Tail taper 0.65 (narrow tapered) .. 1.1 (full twin tail) */
  tailWidthScale: number;
  /** Nose/tail rocker tip curl 0.15 (flat race camber) .. 1.0 (deep banana/pow rocker) */
  rocker: number;
  /** Tail cutout geometry */
  tailShape: BoardTailShape;
}

export interface SkiShapeConfig {
  presetId: SkiShapePresetId;
  /** Ski length in cm (162 - 194) */
  lengthCm: number;
  /** Underfoot waist width in mm (68 - 122) */
  waistWidthMm: number;
  /** Tip/tail rocker 0.1 (race camber) .. 1.0 (deep twin pow rocker) */
  rocker: number;
}

export interface MountainConfig {
  preset: MountainPresetId;
  /** Average slope pitch in degrees (13 - 25) */
  slopeDeg: number;
  /** Snow softness / powder depth 0 (crisp corduroy) .. 1 (deep blower pow) */
  powderDepth: number;
  /** Mogul bump field intensity 0 (groomed) .. 1 (full zipper-line bumps run!) */
  mogulIntensity: number;
  /** Optional live ride speed / pace scale multiplier (0.55 - 1.50, default 1.0) */
  speedScale?: number;
  /** Optional live jump lip kick & pop multiplier (0.60 - 1.80, default 1.0) */
  jumpKickScale?: number;
  /** Tree density multiplier (0.5 - 1.5) */
  treeDensity: number;
  /** Jerry density multiplier (0.4 - 1.6) */
  jerryDensity: number;
  /** Bear aggressiveness / count multiplier (0.4 - 1.6) */
  bearActivity: number;
}

export interface GearConfig {
  discipline: Discipline;
  /** Ski/board carve agility & edge stiffness (0.3 - 1.0) */
  edgeStiffness: number;
  /** Wax speed tune (0.0 - 1.0) */
  waxSpeed: number;
  /** Primary jacket color hex */
  jacketColor: string;
  /** Primary ski/snowboard topsheet color hex */
  gearColor: string;
  /** Accent stripe / helmet color hex */
  accentColor: string;
  /** Custom Snowboard shape geometry & handling */
  boardShape: BoardShapeConfig;
  /** Custom Ski shape geometry & handling */
  skiShape: SkiShapeConfig;
}

export interface MountainPreset {
  id: MountainPresetId;
  name: string;
  icon: string;
  subtitle: string;
  verticalLabel: string;
  config: MountainConfig;
  sky: {
    sunDir: [number, number, number];
    turbidity: number;
    rayleigh: number;
    exposure: number;
    horizonCompress: number;
    cloudCoverage: number;
    cloudDensity: number;
    cloudShadowColor: string;
    cloudLightColor: string;
    groundBounceColor: string;
    dirColor: string;
    dirIntensity: number;
    ambIntensity: number;
    fogColor: string;
    fogNear: number;
    fogFar: number;
    snowFallIntensity: number;
    snowTint: string;
    shadowTint: string;
  };
}

export interface ControlInput {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  spaceDown: boolean;
  spacePressCount: number;
  spaceReleaseCount: number;
  spacePressTimeMs: number;
  spaceReleaseTimeMs: number;
  grabDown: boolean;
  snowballTriggerCount: number;
  jumpTriggerCount: number;
  porcupineTriggerCount: number;
}

export interface RockObstacle {
  id: number;
  x: number;
  z: number;
  y: number;
  rx: number; // half-width X
  ry: number; // height Y
  rz: number; // half-depth Z
  rotY: number;
  snowCap: boolean;
}

export interface RockChute {
  id: number;
  x: number; // center of navigable snow corridor
  z: number;
  width: number; // corridor width between rock walls
  passed: boolean;
  exitChecked?: boolean;
}

export interface CliffBand {
  id: number;
  z: number; // cliff cornice lip Z
  dropHeightM: number; // vertical cliff face drop (5.0 - 9.8m)
  chuteX: number; // narrow straightline couloir slicing through this cliff band
  chuteWidth: number;
  dropZoneX: number; // primary wide cornice launch lip with powder landing below!
  dropZoneWidth: number;
  altDropZoneX: number; // secondary jumpable cornice drop lip on the opposite flank!
  altDropZoneWidth: number;
  wigglePhase?: number; // per-seed serpentine cliff face contour phase
  dropped: boolean;
}

export interface TreeObstacle {
  id: number;
  x: number;
  z: number;
  y: number;
  scale: number;
  radius: number;
  variant: 0 | 1 | 2;
  nearMissed: boolean;
}

export interface KickerRamp {
  id: number;
  x: number;
  z: number;
  width: number;
  length: number;
  height: number;
  /** Optional Park tabletop sweet-spot landing zone (downhill Z bounds) */
  landingZStart?: number;
  landingZEnd?: number;
  isParkJump?: boolean;
}

export interface RacingGate {
  id: number;
  x: number;
  z: number;
  y: number;
  width: number;
  color: "red" | "blue";
  number: number;
  passed: boolean;
  clipped: boolean;
}

export interface ParkRail {
  id: number;
  x: number;
  zStart: number; // uphill entry Z
  zEnd: number; // downhill exit Z (more negative)
  length: number;
  heightOffset: number; // height above snow surface
  style: "tube" | "box" | "rainbow" | "log";
  color: string;
  grinded: boolean;
  /** Optional rail-to-rail transfer line metadata */
  transferGroupId?: number;
  transferStage?: number;
  /** Optional creek canyon bridge flag */
  isCreekLog?: boolean;
}

export interface CreekCanyon {
  id: number;
  zCenter: number;
  widthZ: number;
  depthM: number;
  logX: number;
  logWidth: number;
  railId: number;
  waterColor: string;
}

export interface LiftJerryAgent {
  id: number;
  chairIndex: number;
  x: number;
  y: number;
  z: number;
  suitColor: string;
  accentColor: string;
  state: "riding" | "falling" | "fallen";
  vx: number;
  vy: number;
  vz: number;
  tumbleRad: number;
  fallTimer: number;
}

export interface PorcupineSnowmobileState {
  active: boolean;
  phase: "idle" | "approaching" | "driving" | "departing";
  x: number;
  y: number;
  z: number;
  headingRad: number;
  timer: number;
  duration: number;
  treadPhase: number;
}

export type JerryArchetype = "pizza_weaver" | "sideslip_scraper" | "trail_stopper";

export interface JerryAgent {
  id: number;
  archetype: JerryArchetype;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  headingRad: number;
  baseX: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  suitColor: string;
  accentColor: string;
  isBoarder: boolean;
  bonked: boolean;
  bonkTimer: number;
  bonkVx: number;
  bonkVy: number;
  bonkVz: number;
  nearMissed: boolean;
  grabbedByBearId: number; // -1 if free, otherwise carried off by that Bear!
}

export interface BearAgent {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  headingRad: number;
  homeX: number;
  homeZ: number;
  patrolDir: 1 | -1;
  state: "patrol" | "alert" | "charge" | "carry_jerry" | "stunned" | "frozen" | "disappeared" | "ridden";
  stateTimer: number;
  freezeTimer: number;
  riddenTimer: number;
  stridePhase: number;
  furColor: string;
  scale: number;
  grabbedJerryId: number; // -1 if not carrying a Jerry
}

export interface MooseAgent {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  headingRad: number;
  homeX: number;
  homeZ: number;
  state: "graze" | "block" | "stunned" | "ridden";
  stateTimer: number;
  riddenTimer: number;
  stridePhase: number;
  scale: number;
  dodged: boolean;
}

export interface SnowballPickup {
  id: number;
  x: number;
  y: number;
  z: number;
  collected: boolean;
  spinPhase: number;
}

export interface SnowballProjectile {
  id: number;
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  hitPos?: [number, number, number];
}

export interface SnowBurstEvent {
  x: number;
  y: number;
  z: number;
  color: string;
  intensity: number;
  age: number;
}

export interface RunScoreBreakdown {
  runNumber: number;
  discipline: Discipline;
  presetId: MountainPresetId;
  totalPoints: number;
  judgeRating: number; // 0.0 - 10.0
  runTimeSec: number;
  verticalDropM: number;
  maxSpeedKmh: number;
  perfectBoosts: number;
  bestStreak: number;
  gatesCleared: number;
  chutesThreaded: number;
  cliffsDropped: number;
  biggestCliffM: number;
  shapedTurns: number;
  railsGrinded: number;
  grabsLanded: number;
  jerrysBonked: number;
  jerrysDodged: number;
  treesThreaded: number;
  bearsEvaded: number;
  airsLanded: number;
  crashes: number;
  caughtBaseLift: boolean;
  highlight: string;
}

export interface CompPlayer {
  id: number;
  name: string;
  color: string;
  discipline: Discipline;
  runs: RunScoreBreakdown[];
}

export type GrabType = "none" | "indy" | "method" | "melon" | "tail" | "mute" | "japan" | "iron_cross";

export interface SnowSimState {
  phase: RiderPhase;
  discipline: Discipline;

  // World position & kinematics (downhill = -Z, screen right = +X)
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  headingRad: number; // 0 = straight downhill (-Z), + = right (+X), - = left (-X)
  edgeLean: number; // -1 left carve .. +1 right carve
  pitchRad: number;
  rollRad: number;
  speedMs: number;
  speedKmh: number;

  // Speed Check / Hockey Stop Braking (Down / S)
  speedCheckBlend: number; // 0..1 sideways skid brake stance!
  speedCheckDir: -1 | 1;

  // Switch Stance (skiing/riding backwards after 180°/540° spins!)
  isSwitch: boolean;
  switchLaunch: boolean;

  // Air, Spins & Grabs
  airHeightM: number;
  airVy: number;
  airSpinRad: number;
  airSpinTotalRad: number;
  airPitchTweak: number;
  airPeakHeightM: number;
  airCooldown: number;
  wasAirborne: boolean;
  activeGrab: GrabType;
  grabHoldSec: number;
  grabNameEarned: string;
  lipPopBufferSec: number;
  lipAlignment: number;
  onJumpRamp: boolean;
  activeLaunchKickerId: number;
  lastLaunchQuality: "none" | "perfect" | "clean" | "skewed" | "knuckled";
  sweetSpotsLanded: number;

  // Park Rail Grinding & Rail-to-Rail Transitions
  onRail: boolean;
  activeRailId: number;
  railTweakYaw: number; // 0 = 50-50, ±1.4 = boardslide/lipslide
  railGrindSec: number;
  railGrindPts: number;
  railCooldown: number;
  railVx: number;
  lastRailId: number;
  lastRailExitTimer: number;
  railTransferCombo: number;

  // Riding Bears / Moose & Porcupine Snowmobile Rescue
  ridingAnimalKind: "none" | "bear" | "moose";
  ridingAnimalId: number;
  ridingAnimalTimer: number;
  porcupineCharges: number;
  porcupineNextMilestonePts: number;
  porcupineRescue: PorcupineSnowmobileState;

  // Shared deterministic chairlift phase (synced with SkiLiftSystem & Arcade Lift Jerrys)
  liftPhase: number;
  cliffCamHoldTimer: number;

  // Lift unload / load sequence
  liftProgress: number; // 0..1 during lift_unload or lift_load
  liftChairIndex: number;
  caughtBaseLift: boolean;

  // Skiing: Pole Plant Timing Boost
  polePlantTimer: number;
  polePlantSide: -1 | 1;
  polePlantWindowSec: number;
  polePlantPreBufferSec: number;
  polePlantReady: boolean;
  polePlantQuality: "none" | "perfect" | "good" | "early";
  polePlantPos: [number, number, number];

  // Snowboarding: Crouch Pump
  crouchDepth: number; // 0..1 current visual crouch
  crouchCharge: number; // 0..1 stored camber spring charge
  pumpPulse: number; // 0..1 spring extension pulse
  onRollerBoostZone: boolean;

  // Shared Boost & Flow Rhythm
  boostTimer: number;
  boostStrength: number;
  flowStreak: number;
  bestStreak: number;
  flowDecayTimer: number;
  lastTurnSign: -1 | 0 | 1;
  carveHoldSec: number;
  gateCombo: number;

  // Snowballs & Frost Immunity Shield
  snowballs: number;
  maxSnowballs: number;
  snowballChargePts: number;
  immunityTimer: number;
  immunityDuration: number;
  throwAnimTimer: number;

  // Crash / Wipeout
  wipeoutTimer: number;
  wipeoutDuration: number;
  wipeoutCause: "none" | "tree" | "rock" | "jerry" | "bear" | "moose" | "gate" | "landing" | "mogul";
  crashes: number;

  // Technical Line-Finding, Cliff Drops & Couloir Straightlines
  rideStyle: RideStyle;
  overSpeedChatter: number;
  carvePeakHeading: number;
  lineControlState: "controlled" | "charging" | "too_hot";
  chuteExitCheckTimer: number; // >0 right after exiting a couloir: cut speed for Exit Check bonus!
  airLaunchY: number; // world Y where rider left snow (tracks true vertical cliff drop height!)
  inCliffDrop: boolean;

  // Mogul Bumps Groove System
  mogulGroove: number; // 0..1 locked-in zipper-line rhythm!
  bumpChatter: number; // 0..1 instability from hitting crests unabsorbed
  mogulAbsorbPose: number; // 0..1 knee-absorption suspension animation
  inMogulGroove: boolean;
  mogulGrooveSec: number;

  // Bear Proximity Alert
  bearThreat: number;
  nearestBearDistM: number;

  // Telemetry & Run Scoring
  runTimeSec: number;
  verticalDropM: number;
  progressPct: number;
  maxSpeedKmh: number;
  runScore: number;
  bestScore: number;
  perfectBoosts: number;
  gatesCleared: number;
  chutesThreaded: number;
  cliffsDropped: number;
  biggestCliffM: number;
  shapedTurns: number;
  railsGrinded: number;
  grabsLanded: number;
  jerrysBonked: number;
  jerrysDodged: number;
  treesThreaded: number;
  bearsEvaded: number;
  bearsFrozen: number;
  jerrysRescued: number;
  animalsRidden: number;
  liftJerrysKnocked: number;
  railTransfers: number;
  creekLogsGrinded: number;
  airsLanded: number;
  sprayIntensity: number;

  // Live Feedback Banners
  banner: string;
  bannerTone: "neutral" | "boost" | "power" | "warn" | "lift";
  bannerTimer: number;
  feedbackNote: string;

  // Internal input edge counters
  lastSpacePressCount: number;
  lastSpaceReleaseCount: number;
  lastSnowballTriggerCount: number;
  lastJumpTriggerCount: number;
  lastPorcupineTriggerCount: number;

  // Completed run handshake
  lastCompletedRunId: number;
  lastCompletedRun: RunScoreBreakdown | null;
}

export interface ReplayFrame {
  t: number;
  x: number;
  y: number;
  z: number;
  headingRad: number;
  edgeLean: number;
  pitchRad: number;
  rollRad: number;
  speedKmh: number;
  speedCheckBlend: number;
  speedCheckDir: 1 | -1;
  isSwitch: boolean;
  airHeightM: number;
  airSpinRad: number;
  airPitchTweak: number;
  activeGrab: GrabType;
  onRail: boolean;
  railTweakYaw: number;
  crouchDepth: number;
  pumpPulse: number;
  mogulAbsorbPose: number;
  sprayIntensity: number;
  immunityTimer: number;
  throwAnimTimer: number;
}

export type HighlightCategory =
  | "jump"
  | "rail"
  | "cliff"
  | "snowball"
  | "jerry_freeze"
  | "speed";

export type ReplayMode = "highlights" | "full";

export type ReplayCameraMode = "big_line" | "chase";

export interface ReplaySnowballRecord {
  id: number;
  spawnTime: number;
  endTime: number;
  x0: number;
  y0: number;
  z0: number;
  vx: number;
  vy: number;
  vz: number;
  hitX?: number;
  hitY?: number;
  hitZ?: number;
  hitColor?: string;
}

export interface ReplayJerryFreezeEvent {
  jerryId: number;
  hitTime: number;
  hitX: number;
  hitY: number;
  hitZ: number;
  bonkVx: number;
  bonkVy: number;
  bonkVz: number;
  preVx: number;
  preVz: number;
  headingRad: number;
}

export interface HighlightClip {
  id: number;
  category: HighlightCategory;
  title: string;
  subtitle: string;
  points: number;
  scoreWeight: number;
  startTime: number;
  peakTime: number;
  endTime: number;
}
