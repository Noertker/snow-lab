import type {
  BearAgent,
  CliffBand,
  CreekCanyon,
  JerryAgent,
  JerryArchetype,
  KickerRamp,
  LiftJerryAgent,
  MooseAgent,
  MountainConfig,
  ParkRail,
  RacingGate,
  RideStyle,
  RockChute,
  RockObstacle,
  SnowballPickup,
  TreeObstacle,
} from "./types";

export const RUN_START_Z = 0;
export const RUN_END_Z = -1100;
export const RUN_LENGTH = 1100;
export const TRAIL_HALF_WIDTH = 48;
export const LIFT_X = 24;
export const SUMMIT_LIFT_Z = 24;
export const BASE_LIFT_Z = -1134;
export const LIFT_CORRAL_HALF_WIDTH = 10.5;
export const LIFT_CABLE_HALF_SPAN = 1.65;
export const LIFT_CABLE_CLEARANCE = 7.4;
export const LIFT_CHAIR_COUNT = 26;

export interface TerrainSample {
  height: number;
  nx: number;
  ny: number;
  nz: number;
  slopeDeg: number;
  rollerCompression: number;
  powderMask: number;
  kickerSlopeBoost: number;
  /** -1 = deep mogul trough groove, +1 = top of mogul bump crest */
  mogulPhase: number;
  /** 0..1 active mogul bump field strength at this location */
  mogulMask: number;
  /** True when directly on a near-vertical exposed granite cliff wall */
  isCliffRock: boolean;
  /** Non-zero when approaching/on a snowy cliff cornice drop lip */
  cliffLipZone: number;
  /** True when inside a steep straightline couloir chute */
  inCouloirChute: boolean;
}

export interface TerrainShape {
  meanderFreq1: number;
  meanderPhase1: number;
  meanderAmp1: number;
  meanderFreq2: number;
  meanderPhase2: number;
  meanderAmp2: number;
  gladeFreq: number;
  gladePhase: number;
  midPitchPhase: number;
  midPitchAmp: number;
  rollerFreq1: number;
  rollerPhase1: number;
  rollerAmp1: number;
  rollerFreq2: number;
  rollerPhase2: number;
  rollerAmp2: number;
  spinePhase1: number;
  spinePhase2: number;
  spineAmp1: number;
  spineAmp2: number;
  spineDir: number;
  undulPhase1: number;
  undulPhase2: number;
}

export interface MountainWorld {
  seed: number;
  rideStyle: RideStyle;
  terrainShape: TerrainShape;
  trees: TreeObstacle[];
  rocks: RockObstacle[];
  chutes: RockChute[];
  cliffBands: CliffBand[];
  kickers: KickerRamp[];
  gates: RacingGate[];
  rails: ParkRail[];
  creeks: CreekCanyon[];
  jerrys: JerryAgent[];
  liftJerrys: LiftJerryAgent[];
  bears: BearAgent[];
  moose: MooseAgent[];
  pickups: SnowballPickup[];
  summitElevationM: number;
  baseElevationM: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function createTerrainShape(rng: () => number): TerrainShape {
  return {
    meanderFreq1: 0.0068 + rng() * 0.0034,
    meanderPhase1: rng() * Math.PI * 2,
    meanderAmp1: 8.5 + rng() * 6.0,
    meanderFreq2: 0.015 + rng() * 0.008,
    meanderPhase2: rng() * Math.PI * 2,
    meanderAmp2: 3.0 + rng() * 3.2,
    gladeFreq: 0.0052 + rng() * 0.0028,
    gladePhase: rng() * Math.PI * 2,
    midPitchPhase: rng() * Math.PI * 2,
    midPitchAmp: 3.5 + rng() * 4.0,
    rollerFreq1: 0.044 + rng() * 0.018,
    rollerPhase1: rng() * Math.PI * 2,
    rollerAmp1: 0.95 + rng() * 1.1,
    rollerFreq2: 0.095 + rng() * 0.036,
    rollerPhase2: rng() * Math.PI * 2,
    rollerAmp2: 0.35 + rng() * 0.5,
    spinePhase1: rng() * Math.PI * 2,
    spinePhase2: rng() * Math.PI * 2,
    spineAmp1: 2.4 + rng() * 2.2,
    spineAmp2: 1.0 + rng() * 1.2,
    spineDir: rng() < 0.5 ? 1 : -1,
    undulPhase1: rng() * Math.PI * 2,
    undulPhase2: rng() * Math.PI * 2,
  };
}

let activeTerrainShape: TerrainShape = createTerrainShape(mulberry32(4207));
let activeCreeks: CreekCanyon[] = [];

export function setActiveTerrainShape(shape?: TerrainShape): void {
  if (shape) {
    activeTerrainShape = shape;
  }
}

export function setActiveCreeks(creeks: CreekCanyon[] = []): void {
  activeCreeks = creeks;
}

/**
 * Natural meandering centerline of the groomed main run (randomized per seed!)
 */
export function getTrailCenterX(z: number, shape: TerrainShape = activeTerrainShape): number {
  const summitBlend = smoothstep(-75, 16, z);
  const baseBlend = smoothstep(-980, -1125, z);
  const meander =
    Math.sin(z * shape.meanderFreq1 + shape.meanderPhase1) * shape.meanderAmp1 +
    Math.sin(z * shape.meanderFreq2 + shape.meanderPhase2) * shape.meanderAmp2;
  return meander * (1 - summitBlend) * (1 - baseBlend) + LIFT_X * (summitBlend * 0.72 + baseBlend * 0.96);
}

/**
 * Secondary winding backcountry tree-glade corridor for deliberate line-finding (randomized per seed!)
 */
export function getGladeCorridorX(z: number, shape: TerrainShape = activeTerrainShape): number {
  const main = getTrailCenterX(z, shape);
  const side = Math.sin(z * shape.gladeFreq + shape.gladePhase) >= 0 ? -1 : 1;
  return Math.max(-38, Math.min(12, main + side * (16 + Math.sin(z * 0.017 + shape.gladePhase) * 5.5)));
}

const PARK_RAIL_COLORS = ["#38bdf8", "#facc15", "#fb923c", "#34d399", "#ec4899", "#22d3ee", "#a855f7"];

function pickRailStyle(rng: () => number): ParkRail["style"] {
  const r = rng();
  if (r < 0.35) return "box";
  if (r < 0.74) return "tube";
  return "rainbow";
}

function overlapsKickerZone(
  x: number,
  zStart: number,
  zEnd: number,
  kickers: KickerRamp[],
  padX = 4.6,
  padUp = 6,
  padDown = 16,
): boolean {
  for (const k of kickers) {
    const kTop = k.z + padUp;
    const kBot = (k.landingZEnd ?? k.z - k.length - padDown) - 4;
    if (zEnd <= kTop && zStart >= kBot && Math.abs(x - k.x) < k.width * 0.5 + padX) {
      return true;
    }
  }
  return false;
}

function overlapsRailZone(
  x: number,
  zStart: number,
  zEnd: number,
  rails: ParkRail[],
  padX = 5.4,
  padZ = 8,
): boolean {
  for (const r of rails) {
    if (zEnd <= r.zStart + padZ && zStart >= r.zEnd - padZ && Math.abs(x - r.x) < padX) {
      return true;
    }
  }
  return false;
}

function overlapsCliffZone(
  zStart: number,
  zEnd: number,
  cliffBands: CliffBand[],
  padUp = 10,
  padDown = 26,
): boolean {
  for (const cb of cliffBands) {
    if (zEnd <= cb.z + padUp && zStart >= cb.z - padDown) {
      return true;
    }
  }
  return false;
}

function overlapsCreekZone(
  zStart: number,
  zEnd: number,
  creeks: CreekCanyon[],
  pad = 7.5,
): boolean {
  for (const c of creeks) {
    const half = c.widthZ * 0.5 + pad;
    if (zEnd <= c.zCenter + half && zStart >= c.zCenter - half) {
      return true;
    }
  }
  return false;
}

/**
 * Sculpted Big-Air Arcade Kickers & Side Hits down the mountain (13-16 randomized jumps!)
 */
export function generateKickers(rng: () => number = mulberry32(4207)): KickerRamp[] {
  const count = 13 + Math.floor(rng() * 4);
  const startZ = -56 - rng() * 14;
  const endZ = -996 - rng() * 20;
  const stepZ = (endZ - startZ) / (count - 1);
  let side = rng() < 0.5 ? -1 : 1;

  const kickers: KickerRamp[] = [];
  for (let idx = 0; idx < count; idx++) {
    const z = startZ + idx * stepZ + (rng() - 0.5) * 20;
    const center = getTrailCenterX(z);
    // Natural alternating rhythm with occasional surprise double-side hits
    if (idx > 0 && rng() < 0.74) side = -side;
    const offset = side * (4.0 + rng() * 11.5);
    const x = Math.max(-30, Math.min(13, center + offset));
    const width = 7.8 + rng() * 2.2;
    const length = 9.8 + rng() * 2.4;
    const height = 1.82 + rng() * 0.76;
    kickers.push({
      id: idx,
      x,
      z,
      width,
      length,
      height,
    });
  }
  return kickers;
}

const DEFAULT_KICKERS = generateKickers();
const EMPTY_CLIFFS: CliffBand[] = [];

/**
 * Generates 7-9 dramatic Big-Mountain stepped granite cliff bands (procedurally randomized per seed!), each offering:
 *  - TWO wide jumpable snowy cornice cliff drops (left & right/center flanks!)
 *  - A steep narrow straightline snow couloir slicing cleanly through the cliff band
 */
export function generateBigMountainCliffBands(
  isSteepChutes: boolean,
  rng: () => number = mulberry32(4207),
): CliffBand[] {
  const count = 7 + Math.floor(rng() * 3); // 7, 8, or 9 cliff bands per mountain!
  const startZ = -88 - rng() * 22;
  const endZ = -988 - rng() * 26;
  const stepZ = (endZ - startZ) / (count - 1);
  let chuteSide = rng() < 0.5 ? 1 : -1;

  const bands: CliffBand[] = [];
  for (let idx = 0; idx < count; idx++) {
    const z = startZ + idx * stepZ + (rng() - 0.5) * 28;
    const center = getTrailCenterX(z);
    if (idx > 0 && rng() < 0.72) chuteSide = -chuteSide;
    // Allow couloirs to slice near-center OR dramatically out on left/right flanks
    const chuteOffset = rng() < 0.25 ? (rng() - 0.5) * 6 : chuteSide * (4.0 + rng() * 9.0);
    const chuteX = Math.max(-23, Math.min(10, center + chuteOffset));
    const dropZoneX = Math.max(-35, Math.min(12, chuteX - chuteSide * (14.0 + rng() * 5.0)));
    const altDropZoneX = Math.max(-36, Math.min(13, chuteX + chuteSide * (12.0 + rng() * 4.5)));
    bands.push({
      id: idx,
      z,
      dropHeightM: (isSteepChutes ? 5.8 : 5.2) + rng() * 4.4,
      chuteX,
      chuteWidth: (isSteepChutes ? 6.0 : 7.4) + rng() * 2.2,
      dropZoneX,
      dropZoneWidth: 13.5 + rng() * 4.0,
      altDropZoneX,
      altDropZoneWidth: 12.0 + rng() * 3.2,
      wigglePhase: rng() * Math.PI * 2,
      dropped: false,
    });
  }
  return bands;
}

function sampleCliffBandsOffset(
  x: number,
  z: number,
  cliffBands: CliffBand[],
): { dy: number; lipZone: number; inCouloir: boolean } {
  if (cliffBands.length === 0) return { dy: 0, lipZone: 0, inCouloir: false };
  let totalDy = 0;
  let lipZone = 0;
  let inCouloir = false;

  for (let i = 0; i < cliffBands.length; i++) {
    const cb = cliffBands[i];
    // Smoothly carve a steep skiable snow ramp through the cliff band at cb.chuteX!
    const distChute = Math.abs(x - cb.chuteX);
    const chuteFactor = 1 - smoothstep(cb.chuteWidth * 0.42, cb.chuteWidth * 0.78, distChute);
    if (chuteFactor > 0.35 && z <= cb.z + 4 && z >= cb.z - 22) {
      inCouloir = true;
    }

    // Ramp length: steep 22m skiable snow couloir inside the chute, vs sheer 2.8m vertical rock cliff drop outside!
    const rampLen = 2.8 + chuteFactor * 20.5;
    // Slight organic serpentine curve along the cliff band edge so it looks like a natural alpine rock face
    const edgeWiggle = Math.sin(x * 0.11 + (cb.wigglePhase ?? cb.id * 2.1)) * 2.2 * (1 - chuteFactor);
    const lipZ = cb.z + edgeWiggle;
    const step = smoothstep(lipZ - rampLen, lipZ, z); // 1 uphill of cliff .. 0 below cliff!
    totalDy += step * cb.dropHeightM;

    // Detect snowy cornice lip right above the vertical drop (both primary & secondary drop zones!)
    if (chuteFactor < 0.25 && z <= lipZ + 2.4 && z >= lipZ - 1.6) {
      const drop1 = 1 - smoothstep(cb.dropZoneWidth * 0.45, cb.dropZoneWidth * 0.85, Math.abs(x - cb.dropZoneX));
      const drop2 = 1 - smoothstep(cb.altDropZoneWidth * 0.45, cb.altDropZoneWidth * 0.85, Math.abs(x - cb.altDropZoneX));
      lipZone = Math.max(lipZone, 0.5 + Math.max(drop1, drop2) * 0.5);
    }
  }
  return { dy: totalDy, lipZone, inCouloir };
}

function sampleKickerOffset(x: number, z: number, kickers: KickerRamp[]): { dy: number; lip: number } {
  let maxDy = 0;
  let maxLip = 0;
  for (let i = 0; i < kickers.length; i++) {
    const k = kickers[i];
    const dz = k.z - z; // 0 at ramp entry (uphill), k.length at ramp lip (downhill)
    if (dz < -1.5 || dz > k.length + 2.2) continue;
    const dx = Math.abs(x - k.x);
    if (dx > k.width * 0.5 + 1.8) continue;

    const lateral = 1 - smoothstep(k.width * 0.34, k.width * 0.5 + 1.4, dx);
    if (dz >= 0 && dz <= k.length) {
      const t = dz / k.length;
      const profile = Math.pow(t, 1.55) * k.height;
      const dy = profile * lateral;
      if (dy > maxDy) maxDy = dy;
      if (t > 0.7) {
        maxLip = Math.max(maxLip, lateral * ((t - 0.7) / 0.3));
      }
    } else if (dz > k.length && dz <= k.length + 2.2) {
      const falloff = 1 - (dz - k.length) / 2.2;
      const dy = k.height * falloff * falloff * lateral;
      if (dy > maxDy) maxDy = dy;
    }
  }
  return { dy: maxDy, lip: maxLip };
}

function sampleMogulWave(
  x: number,
  z: number,
  centerX: number,
  runMask: number,
  config: MountainConfig,
): { dy: number; phase: number; mask: number } {
  const intensity = config.mogulIntensity ?? 0;
  if (intensity <= 0.02 || runMask <= 0.01) {
    return { dy: 0, phase: 0, mask: 0 };
  }
  const relX = x - centerX;
  const corridorMask = 1 - smoothstep(26, 40, Math.abs(relX));
  const mask = runMask * corridorMask * intensity;
  if (mask <= 0.01) {
    return { dy: 0, phase: 0, mask: 0 };
  }

  // Authentic staggered checkerboard mogul field with diagonal zipper-line troughs!
  // Downhill bump spacing ~10.4m, lateral spacing ~6.6m with gentle organic wander
  const wx = relX * 0.94 + Math.sin(z * 0.045) * 0.65;
  const wz = z * 0.60 + Math.cos(relX * 0.14) * 0.42;
  const primary = Math.sin(wx) * Math.cos(wz);
  const secondary = Math.cos(wx * 0.52 + wz * 0.85) * 0.28;
  const raw = Math.max(-1, Math.min(1, primary * 0.86 + secondary));

  // Rounded pillow crests + carved trough grooves
  const crestShape = raw >= 0 ? Math.pow(raw, 0.82) : -Math.pow(-raw, 1.15);
  const dy = crestShape * 0.64 * mask;
  return { dy, phase: raw, mask };
}

/**
 * Pure analytical mountain height Y at world (x, z).
 * Downhill is -Z: summit at z = +24 is highest, base plaza at z = -1140 is near Y = 0.
 */
export function sampleMountainHeight(
  x: number,
  z: number,
  config: MountainConfig,
  kickers: KickerRamp[] = DEFAULT_KICKERS,
  cliffBands: CliffBand[] = EMPTY_CLIFFS,
): number {
  const isBigMtn = cliffBands.length > 0;
  // On Big Mountain / Steep Chutes, boost pitch dramatically so you ski a true 32°–38° steep alpine face!
  const effectiveSlopeDeg = isBigMtn ? Math.max(31, config.slopeDeg + 5.5) : config.slopeDeg;
  const slopeTan = Math.tan((effectiveSlopeDeg * Math.PI) / 180);

  const clampedZ = Math.max(-1180, Math.min(55, z));
  const shape = activeTerrainShape;
  let baseDrop: number;
  if (clampedZ > 0) {
    baseDrop = RUN_LENGTH * slopeTan + clampedZ * 0.18;
  } else if (clampedZ < RUN_END_Z) {
    const past = RUN_END_Z - clampedZ;
    baseDrop = -Math.min(past, 26) * 0.075 + Math.max(0, past - 26) * 0.02;
  } else {
    const distFromBase = clampedZ - RUN_END_Z;
    const midPitch =
      Math.sin((distFromBase / RUN_LENGTH) * Math.PI * 2.0 + shape.midPitchPhase) * shape.midPitchAmp;
    baseDrop = distFromBase * slopeTan + midPitch;
  }

  const runMask = smoothstep(8, -22, clampedZ) * smoothstep(-1118, -1065, clampedZ);

  const rollers =
    (Math.sin(clampedZ * shape.rollerFreq1 + shape.rollerPhase1) * shape.rollerAmp1 +
      Math.sin(clampedZ * shape.rollerFreq2 + shape.rollerPhase2) * shape.rollerAmp2) *
    runMask;

  const centerX = getTrailCenterX(clampedZ, shape);
  const relX = x - centerX;
  const absRelX = Math.abs(relX);
  const softBowl = isBigMtn ? 0 : Math.pow(Math.max(0, absRelX - 18) / 36, 2.0) * 5.8 * runMask;

  // On Big Mountain, the ENTIRE skiable mountain tilts continuously from the summit all the way down
  // (keep ridgeBlend = 1.0 at the summit so the chairlift unload ramp ALWAYS slopes cleanly DOWNHILL!)
  const baseFade = smoothstep(-1115, -1045, clampedZ);
  const ridgeBlend = isBigMtn ? baseFade : baseFade * smoothstep(26, -10, clampedZ);
  const bigFaceCrossSlope = isBigMtn
    ? ((x + 36) * 0.44 + smoothstep(16, 48, x) * 14.0) * ridgeBlend
    : smoothstep(10, 44, x) * 18.5 * ridgeBlend;
  const farLeftWall = isBigMtn
    ? 0
    : Math.pow(Math.max(0, -x - (TRAIL_HALF_WIDTH + 8)) / 30, 1.55) * 9.5;
  const farRightWall =
    Math.pow(Math.max(0, x - (TRAIL_HALF_WIDTH + 6)) / 28, 1.45) * (isBigMtn ? 22.0 : 14.0);
  const mountainWalls = bigFaceCrossSlope + farLeftWall + farRightWall;

  // Big-mountain diagonal snow spines & deep alpine wall faces when cliffBands are active (randomized per seed!)
  const bigWallSpines = isBigMtn
    ? (Math.sin(x * 0.065 * shape.spineDir + clampedZ * 0.024 + shape.spinePhase1) * shape.spineAmp1 +
        Math.cos(x * 0.11 - clampedZ * 0.036 * shape.spineDir + shape.spinePhase2) * shape.spineAmp2) *
      runMask
    : 0;

  const undulation =
    (Math.sin(x * 0.075 + clampedZ * 0.031 + shape.undulPhase1) * 0.85 +
      Math.cos(x * 0.14 - clampedZ * 0.048 + shape.undulPhase2) * 0.38) *
    runMask;

  const kicker = sampleKickerOffset(x, clampedZ, kickers);
  const cliff = sampleCliffBandsOffset(x, clampedZ, cliffBands);
  let creekDrop = 0;
  for (let i = 0; i < activeCreeks.length; i++) {
    const c = activeCreeks[i];
    const u = (clampedZ - c.zCenter) / (c.widthZ * 0.42);
    if (Math.abs(u) < 3.6) {
      creekDrop += c.depthM * Math.exp(-(u * u));
    }
  }

  const mogul = sampleMogulWave(x, clampedZ, centerX, runMask, config);
  const mogulSuppress = Math.max(kicker.dy * 0.9, cliff.lipZone, creekDrop * 0.55);
  const mogulEffective =
    mogulSuppress > 0.12
      ? mogul.dy * Math.max(0, 1 - mogulSuppress)
      : mogul.dy;

  return (
    baseDrop +
    rollers +
    softBowl +
    mountainWalls +
    bigWallSpines +
    undulation +
    kicker.dy +
    cliff.dy +
    mogulEffective -
    creekDrop
  );
}

export function sampleMountain(
  x: number,
  z: number,
  config: MountainConfig,
  kickers: KickerRamp[] = DEFAULT_KICKERS,
  cliffBands: CliffBand[] = EMPTY_CLIFFS,
): TerrainSample {
  const eps = 0.6;
  const h = sampleMountainHeight(x, z, config, kickers, cliffBands);
  const hx =
    sampleMountainHeight(x + eps, z, config, kickers, cliffBands) -
    sampleMountainHeight(x - eps, z, config, kickers, cliffBands);
  const hz =
    sampleMountainHeight(x, z + eps, config, kickers, cliffBands) -
    sampleMountainHeight(x, z - eps, config, kickers, cliffBands);

  const dhdx = hx / (2 * eps);
  const dhdz = hz / (2 * eps);
  const invLen = 1 / Math.hypot(dhdx, 1, dhdz);
  const nx = -dhdx * invLen;
  const ny = invLen;
  const nz = -dhdz * invLen;

  const slopeRad = Math.acos(Math.max(-1, Math.min(1, ny)));
  const slopeDeg = (slopeRad * 180) / Math.PI;

  const shape = activeTerrainShape;
  const rollerWave =
    Math.cos(z * shape.rollerFreq1 + shape.rollerPhase1) * 0.65 +
    Math.cos(z * shape.rollerFreq2 + shape.rollerPhase2) * 0.35;
  const rollerCompression = Math.max(0, Math.min(1, 0.5 + rollerWave * 0.5));

  const centerX = getTrailCenterX(z);
  const distFromCenter = Math.abs(x - centerX);
  const groomMask = smoothstep(14, 29, distFromCenter);
  const powderMask = Math.max(
    0,
    Math.min(1, config.powderDepth * 0.45 + groomMask * (0.55 + config.powderDepth * 0.45)),
  );

  const kicker = sampleKickerOffset(x, z, kickers);
  const cliff = sampleCliffBandsOffset(x, z, cliffBands);
  const runMask = smoothstep(8, -22, z) * smoothstep(-1118, -1065, z);
  const mogul = sampleMogulWave(x, z, centerX, runMask, config);

  return {
    height: h,
    nx,
    ny,
    nz,
    slopeDeg,
    rollerCompression,
    powderMask,
    kickerSlopeBoost: kicker.lip,
    mogulPhase: mogul.phase,
    mogulMask: mogul.mask,
    isCliffRock: cliffBands.length > 0 && slopeDeg > 48 && !cliff.inCouloir,
    cliffLipZone: cliff.lipZone,
    inCouloirChute: cliff.inCouloir,
  };
}

/**
 * Sample vertical height offset of a rail (rainbow arch vs flat-down tube/box vs straight creek bridge log)
 */
export function sampleRailSurfaceY(
  rail: ParkRail,
  z: number,
  config: MountainConfig,
  kickers: KickerRamp[],
  cliffBands: CliffBand[] = EMPTY_CLIFFS,
): number {
  const t = Math.max(0, Math.min(1, (rail.zStart - z) / Math.max(0.01, rail.length)));
  if (rail.isCreekLog) {
    const yStart = sampleMountainHeight(rail.x, rail.zStart, config, kickers, cliffBands);
    const yEnd = sampleMountainHeight(rail.x, rail.zEnd, config, kickers, cliffBands);
    return yStart + (yEnd - yStart) * t + rail.heightOffset;
  }
  const groundY = sampleMountainHeight(rail.x, z, config, kickers, cliffBands);
  const arch = rail.style === "rainbow" ? Math.sin(t * Math.PI) * 1.15 : 0;
  return groundY + rail.heightOffset + arch;
}

/**
 * Computes the exact 3D world position of an uphill chairlift seat (matches SkiLiftSystem.tsx!)
 */
export function getUphillChairWorldPos(
  chairIndex: number,
  liftPhase: number,
  config: MountainConfig,
  kickers: KickerRamp[],
  cliffBands: CliffBand[] = EMPTY_CLIFFS,
): { x: number; y: number; z: number } {
  const halfCount = LIFT_CHAIR_COUNT / 2;
  const rawT = (chairIndex / halfCount + liftPhase) % 1;
  const t = rawT < 0 ? rawT + 1 : rawT;
  const z = BASE_LIFT_Z + (SUMMIT_LIFT_Z - BASE_LIFT_Z) * t;
  const groundY = sampleMountainHeight(LIFT_X, z, config, kickers, cliffBands);
  const terminalDip = Math.min(1, Math.min(t * 18, (1 - t) * 18));
  const cableY = groundY + 4.8 + terminalDip * (LIFT_CABLE_CLEARANCE - 4.8);
  return {
    x: LIFT_X + LIFT_CABLE_HALF_SPAN,
    y: cableY - 2.35,
    z,
  };
}

const JERRY_OUTFITS: { suit: string; accent: string }[] = [
  { suit: "#ec4899", accent: "#facc15" },
  { suit: "#84cc16", accent: "#06b6d4" },
  { suit: "#2563eb", accent: "#f97316" },
  { suit: "#a855f7", accent: "#fde047" },
  { suit: "#f97316", accent: "#22d3ee" },
  { suit: "#ef4444", accent: "#f8fafc" },
];

export function generateParkCourse(rng: () => number = mulberry32(4207)): {
  kickers: KickerRamp[];
  rails: ParkRail[];
} {
  // Gnarshmallow-style Slopestyle Park (procedurally randomized every run!):
  // Flowing alternating Big-Air Jump Line (7-9 jumps) + 20-24 Jib Rail / Fun-Box / Rainbow Features!
  const jumpCount = 7 + Math.floor(rng() * 3);
  const jumpStartZ = -58 - rng() * 18;
  const jumpEndZ = -930 - rng() * 28;
  const jumpStepZ = (jumpEndZ - jumpStartZ) / (jumpCount - 1);
  let jumpSide = rng() < 0.5 ? -1 : 1;

  const kickers: KickerRamp[] = [];
  for (let idx = 0; idx < jumpCount; idx++) {
    const z = jumpStartZ + idx * jumpStepZ + (rng() - 0.5) * 26;
    if (idx > 0 && rng() < 0.72) jumpSide = -jumpSide;
    const offsetX = jumpSide * (3.5 + rng() * 6.5);
    const x = Math.max(-24, Math.min(12, getTrailCenterX(z) + offsetX));
    const prog = idx / (jumpCount - 1);
    const width = 10.4 + prog * 1.1 + rng() * 1.2;
    const length = 12.4 + prog * 1.4 + rng() * 1.2;
    const height = 2.15 + prog * 0.45 + rng() * 0.32;
    const gapM = 13.5 + prog * 3.5 + rng() * 2.0;
    const landingLenM = 20.0 + prog * 2.5 + rng() * 1.8;
    const lipZ = z - length;
    kickers.push({
      id: 200 + idx,
      x,
      z,
      width,
      length,
      height,
      landingZStart: lipZ - gapM,
      landingZEnd: lipZ - gapM - landingLenM,
      isParkJump: true,
    });
  }

  // 20-24 Randomized Park Rails, Fun-Boxes & Rainbow Rails flowing down dual jib lanes!
  const railCount = 20 + Math.floor(rng() * 5);
  const railStartZ = -44 - rng() * 10;
  const railEndZ = -965 - rng() * 20;
  const railStepZ = (railEndZ - railStartZ) / (railCount - 1);
  const rails: ParkRail[] = [];

  for (let idx = 0; idx < railCount; idx++) {
    const z = railStartZ + idx * railStepZ + (rng() - 0.5) * 16;
    const length = 20 + Math.round(rng() * 6);
    const zEnd = z - length;
    const center = getTrailCenterX(z);

    // Bias jib rail to the opposite lane from the nearest kicker so jump & jib lines run smoothly side-by-side
    let nearestKickerX = center;
    let bestDistZ = Infinity;
    for (const k of kickers) {
      const dz = Math.abs(k.z - z);
      if (dz < bestDistZ) {
        bestDistZ = dz;
        nearestKickerX = k.x;
      }
    }
    const preferredSide = nearestKickerX > center ? -1 : 1;

    let chosenX: number | null = null;
    for (let attempt = 0; attempt < 10; attempt++) {
      const side = attempt < 5 ? preferredSide : attempt % 2 === 0 ? -preferredSide : preferredSide;
      const candidateX = Math.max(-28, Math.min(14, center + side * (5.5 + rng() * 9.5)));
      if (Math.abs(candidateX - LIFT_X) < 7.5) continue;
      if (overlapsKickerZone(candidateX, z, zEnd, kickers, 4.2, 5, 10)) continue;
      if (overlapsRailZone(candidateX, z, zEnd, rails, 5.2, 7)) continue;
      chosenX = candidateX;
      break;
    }
    if (chosenX === null) continue;

    const style = pickRailStyle(rng);
    const color = PARK_RAIL_COLORS[Math.floor(rng() * PARK_RAIL_COLORS.length)];
    rails.push({
      id: 50 + rails.length,
      x: chosenX,
      zStart: z,
      zEnd,
      length,
      heightOffset: style === "box" ? 0.56 : 0.68,
      style,
      color,
      grinded: false,
    });
  }

  return { kickers, rails };
}

export function generateBigMountainWindLips(
  cliffBands: CliffBand[],
  rng: () => number = mulberry32(4207),
): KickerRamp[] {
  // 6 Natural alpine wind-lip kickers placed cleanly on open snow aprons BETWEEN consecutive cliff bands!
  const kickers: KickerRamp[] = [];
  const gapIndices = Array.from({ length: Math.max(0, cliffBands.length - 1) }, (_, i) => i);
  // Shuffle gap order slightly or pick 6 of the 7 inter-cliff snow aprons
  const skipIdx = gapIndices.length > 6 ? Math.floor(rng() * gapIndices.length) : -1;
  let side = rng() < 0.5 ? -1 : 1;

  for (let i = 0; i < gapIndices.length; i++) {
    if (i === skipIdx) continue;
    const upper = cliffBands[i];
    const lower = cliffBands[i + 1];
    // Safe open snow apron window: below upper cliff landing (upper.z - 28) and high enough above lower cliff lip for a kicker + fallen log landing!
    const minZ = lower.z + 44;
    const maxZ = upper.z - 28;
    if (maxZ <= minZ + 6) continue;

    const z = minZ + (maxZ - minZ) * (0.45 + rng() * 0.45);
    const center = getTrailCenterX(z);
    if (kickers.length > 0 && rng() < 0.78) side = -side;
    const x = Math.max(-28, Math.min(8, center + side * (5.5 + rng() * 8.5)));
    kickers.push({
      id: 100 + kickers.length,
      x,
      z,
      width: 8.2 + rng() * 1.4,
      length: 9.8 + rng() * 1.4,
      height: 2.05 + rng() * 0.52,
    });
  }
  return kickers;
}

export function generateMountainWorld(
  config: MountainConfig,
  seed = 4207,
  rideStyle: RideStyle = "big_mtn",
): MountainWorld {
  const rng = mulberry32(seed);
  // Randomize the entire mountain's sweeping S-curves, pitch headwalls, snow rollers & alpine spines!
  const terrainShape = createTerrainShape(rng);
  activeTerrainShape = terrainShape;
  activeCreeks = [];

  const isBigMountain = rideStyle === "big_mtn";
  const isPark = rideStyle === "park";
  const cliffBands = isBigMountain ? generateBigMountainCliffBands(true, rng) : [];
  const parkCourse = isPark ? generateParkCourse(rng) : null;
  const kickers = isBigMountain
    ? generateBigMountainWindLips(cliffBands, rng)
    : isPark
      ? parkCourse!.kickers
      : generateKickers(rng);

  // ── 0. Mountain Creeks / Mini-Canyons with Grindable Fallen Bridge Logs! ──
  const creeks: CreekCanyon[] = [];
  const creekTargets = isPark ? [-480, -820] : [-245, -595, -845];
  const creekOffsets = [0, 18, -18, 34, -34, 52, -52, 70, -70];
  let creekRailId = 700;

  const overlapsKickerZRange = (zStart: number, zEnd: number): boolean => {
    for (const k of kickers) {
      const kTop = k.z + 8;
      const kBot = (k.landingZEnd ?? k.z - k.length - 16) - 4;
      if (zEnd <= kTop && zStart >= kBot) return true;
    }
    return false;
  };

  for (let cIdx = 0; cIdx < creekTargets.length; cIdx++) {
    const baseZ = creekTargets[cIdx] + (rng() - 0.5) * 16;
    const widthZ = 10;
    const depthM = 4.5;
    let chosenZ = baseZ;
    let bestScore = -Infinity;

    for (const off of creekOffsets) {
      const candZ = baseZ + off;
      if (candZ > -110 || candZ < -940) continue;
      if (overlapsCreekZone(candZ + widthZ, candZ - widthZ, creeks, 35)) continue;
      const hitsCliff = overlapsCliffZone(candZ + 12, candZ - 12, cliffBands, 14, 28);
      const hitsKicker = overlapsKickerZRange(candZ + 8, candZ - 8);
      if (!hitsCliff && !hitsKicker) {
        chosenZ = candZ;
        bestScore = 1000;
        break;
      }
      const score = (hitsCliff ? -500 : 0) + (hitsKicker ? -100 : 0) - Math.abs(off);
      if (score > bestScore) {
        bestScore = score;
        chosenZ = candZ;
      }
    }

    let logX = Math.max(-24, Math.min(12, getTrailCenterX(chosenZ) + (rng() - 0.5) * 6));
    if (Math.abs(logX - LIFT_X) < 8) logX = LIFT_X - 10;
    const railId = creekRailId++;
    creeks.push({
      id: cIdx,
      zCenter: chosenZ,
      widthZ,
      depthM,
      logX,
      logWidth: 1.5,
      railId,
      waterColor: "#0ea5e9",
    });
  }
  activeCreeks = creeks;

  // ── 1. Terrain Park Rails, Fun-Boxes, Rail-to-Rail Transfers, Creek Logs & Big Mtn Logs! ──
  const rails: ParkRail[] = isPark
    ? parkCourse!.rails.filter((r) => !overlapsCreekZone(r.zStart, r.zEnd, creeks, 6))
    : [];

  // Add sturdy fallen wooden bridge log over every mountain creek canyon!
  for (const c of creeks) {
    const zStart = c.zCenter + c.widthZ * 0.65;
    const zEnd = c.zCenter - c.widthZ * 0.65;
    rails.push({
      id: c.railId,
      x: c.logX,
      zStart,
      zEnd,
      length: zStart - zEnd,
      heightOffset: 0.75,
      style: "log",
      color: "#7c4a26",
      grinded: false,
      isCreekLog: true,
    });
  }

  // Build 3 signature Rail-to-Rail Transition Lines (Stage 0 -> Stage 1 -> Stage 2) in Park & Arcade!
  if (isPark || rideStyle === "arcade") {
    let transferRailId = 500;
    const transferAnchorZs = isPark ? [-165, -355, -675] : [-145, -395, -705];
    const transferStageStyles: [ParkRail["style"], ParkRail["style"], ParkRail["style"]][] = [
      ["box", "rainbow", "tube"],
      ["tube", "box", "rainbow"],
      ["box", "tube", "tube"],
    ];
    const transferStageColors: [string, string, string][] = [
      ["#38bdf8", "#facc15", "#ec4899"],
      ["#34d399", "#fb923c", "#a855f7"],
      ["#22d3ee", "#facc15", "#38bdf8"],
    ];

    for (let gIdx = 0; gIdx < transferAnchorZs.length; gIdx++) {
      const baseAnchorZ = transferAnchorZs[gIdx] + (rng() - 0.5) * 18;
      const lens = [17, 19, 19];
      const gaps = [5.2 + rng() * 1.4, 5.2 + rng() * 1.4];
      const totalSpan = lens[0] + gaps[0] + lens[1] + gaps[1] + lens[2];
      const zOffsets = [0, 24, -24, 48, -48];

      let placed = false;
      for (const zOff of zOffsets) {
        const z0Start = baseAnchorZ + zOff;
        const z2End = z0Start - totalSpan;
        if (z0Start > -52 || z2End < -960) continue;
        if (overlapsCreekZone(z0Start, z2End, creeks, 6.5)) continue;

        const center = getTrailCenterX(z0Start - totalSpan * 0.5);
        const stepDir = gIdx % 2 === 0 ? 1 : -1;
        const step1 = stepDir * (2.0 + rng() * 1.0);
        const step2 = (rng() < 0.65 ? stepDir : -stepDir) * (2.0 + rng() * 1.0);

        for (let attempt = 0; attempt < 8; attempt++) {
          const laneSign = attempt % 2 === 0 ? -stepDir : stepDir;
          const x0 = Math.max(-24, Math.min(9, center + laneSign * (4.5 + rng() * 7.0)));
          const x1 = Math.max(-26, Math.min(11, x0 + step1));
          const x2 = Math.max(-26, Math.min(11, x1 + step2));
          if (
            Math.abs(x0 - LIFT_X) < 8 ||
            Math.abs(x1 - LIFT_X) < 8 ||
            Math.abs(x2 - LIFT_X) < 8
          ) {
            continue;
          }

          const z0End = z0Start - lens[0];
          const z1Start = z0End - gaps[0];
          const z1End = z1Start - lens[1];
          const z2Start = z1End - gaps[1];
          const stages = [
            { x: x0, zStart: z0Start, zEnd: z0End, length: lens[0] },
            { x: x1, zStart: z1Start, zEnd: z1End, length: lens[1] },
            { x: x2, zStart: z2Start, zEnd: z2End, length: lens[2] },
          ];

          const hitsKicker = stages.some((st) =>
            overlapsKickerZone(st.x, st.zStart, st.zEnd, kickers, 4.4, 5, 11),
          );
          if (hitsKicker) continue;

          // Clear any overlapping non-transfer, non-creek random rails so this signature transfer line is pristine
          for (let ri = rails.length - 1; ri >= 0; ri--) {
            const existing = rails[ri];
            if (existing.isCreekLog || existing.transferGroupId !== undefined) continue;
            const overlapsAny = stages.some(
              (st) =>
                st.zEnd <= existing.zStart + 7 &&
                st.zStart >= existing.zEnd - 7 &&
                Math.abs(st.x - existing.x) < 5.2,
            );
            if (overlapsAny) rails.splice(ri, 1);
          }

          const styles = transferStageStyles[gIdx % transferStageStyles.length];
          const colors = transferStageColors[gIdx % transferStageColors.length];
          for (let stageIdx = 0; stageIdx < 3; stageIdx++) {
            const st = stages[stageIdx];
            const style = styles[stageIdx];
            rails.push({
              id: transferRailId++,
              x: st.x,
              zStart: st.zStart,
              zEnd: st.zEnd,
              length: st.length,
              heightOffset: style === "box" ? 0.56 : 0.68,
              style,
              color: colors[stageIdx],
              grinded: false,
              transferGroupId: gIdx + 1,
              transferStage: stageIdx,
            });
          }
          placed = true;
          break;
        }
        if (placed) break;
      }
    }
  }

  if (isBigMountain) {
    // Fallen Timber Logs placed directly in the landing aprons of the Big Mtn kickers (kicker -> log slide!)
    let logId = 300;
    kickers.forEach((k) => {
      const lipZ = k.z - k.length;
      const logZStart = lipZ - (10.5 + rng() * 2.5);
      const logLen = 17 + Math.round(rng() * 5);
      const logZEnd = logZStart - logLen;
      // Don't hang a fallen tree right across a sheer vertical cliff face or creek
      if (overlapsCliffZone(logZStart, logZEnd, cliffBands, 6, 18)) return;
      if (overlapsCreekZone(logZStart, logZEnd, creeks, 5)) return;
      const logX = Math.max(-30, Math.min(10, k.x + (rng() - 0.5) * 1.8));
      rails.push({
        id: logId++,
        x: logX,
        zStart: logZStart,
        zEnd: logZEnd,
        length: logLen,
        heightOffset: 0.56,
        style: "log",
        color: "#6b4423",
        grinded: false,
      });
    });

    // Plus 3-4 standalone natural fallen backcountry logs on open snow aprons between cliff bands!
    const standaloneTarget = 3 + (rng() < 0.5 ? 1 : 0);
    for (let sIdx = 0; sIdx < standaloneTarget; sIdx++) {
      for (let attempt = 0; attempt < 14; attempt++) {
        const z = -125 - rng() * 820;
        const length = 18 + Math.round(rng() * 5);
        const zEnd = z - length;
        if (overlapsCliffZone(z, zEnd, cliffBands, 12, 24)) continue;
        if (overlapsCreekZone(z, zEnd, creeks, 6)) continue;
        const lx = Math.max(-30, Math.min(10, getTrailCenterX(z) + (rng() - 0.5) * 24));
        if (overlapsKickerZone(lx, z, zEnd, kickers, 5.5, 8, 22)) continue;
        if (overlapsRailZone(lx, z, zEnd, rails, 6.5, 10)) continue;
        rails.push({
          id: logId++,
          x: lx,
          zStart: z,
          zEnd,
          length,
          heightOffset: 0.54,
          style: "log",
          color: "#5c3a21",
          grinded: false,
        });
        break;
      }
    }
  } else if (rideStyle === "arcade") {
    // 14-18 Additional Randomized Arcade Rails, Fun-Boxes & Rainbow Rails (on top of the 3 signature transfer lines!)
    let arcadeRailId = 800;
    const railCount = 15 + Math.floor(rng() * 4);
    const railStartZ = -48 - rng() * 12;
    const railEndZ = -1008 - rng() * 18;
    const railStepZ = (railEndZ - railStartZ) / (railCount - 1);
    for (let idx = 0; idx < railCount; idx++) {
      const z = railStartZ + idx * railStepZ + (rng() - 0.5) * 18;
      const length = 18 + Math.round(rng() * 7);
      const zEnd = z - length;
      if (overlapsCreekZone(z, zEnd, creeks, 6)) continue;
      const center = getTrailCenterX(z);

      let chosenX: number | null = null;
      for (let attempt = 0; attempt < 10; attempt++) {
        const candidateX = Math.max(-30, Math.min(14, center + (rng() * 2 - 1) * 15));
        if (Math.abs(candidateX - LIFT_X) < 7.5) continue;
        if (overlapsKickerZone(candidateX, z, zEnd, kickers, 4.6, 6, 16)) continue;
        if (overlapsRailZone(candidateX, z, zEnd, rails, 5.4, 8)) continue;
        chosenX = candidateX;
        break;
      }
      if (chosenX === null) continue;

      const style = pickRailStyle(rng);
      const color = PARK_RAIL_COLORS[Math.floor(rng() * PARK_RAIL_COLORS.length)];
      rails.push({
        id: arcadeRailId++,
        x: chosenX,
        zStart: z,
        zEnd,
        length,
        heightOffset: style === "box" ? 0.56 : 0.68,
        style,
        color,
        grinded: false,
      });
    }
  }

  // ── 2. Giant Slalom Racing Gates (ARCADE MODE ONLY — randomized sections & clean clearance!) ──
  const gates: RacingGate[] = [];
  if (rideStyle === "arcade") {
    let gateId = 0;
    const gateSections = [
      {
        startZ: -115 - rng() * 45,
        count: 7,
        spacing: 32 + rng() * 6,
        sway: 8.5 + rng() * 3.0,
        startSide: rng() < 0.5 ? -1 : 1,
      },
      {
        startZ: -645 - rng() * 65,
        count: 7,
        spacing: 33 + rng() * 6,
        sway: 9.0 + rng() * 3.0,
        startSide: rng() < 0.5 ? -1 : 1,
      },
    ];
    for (const sec of gateSections) {
      for (let i = 0; i < sec.count; i++) {
        const z = sec.startZ - i * sec.spacing;
        if (z < -1035) continue;
        if (overlapsCreekZone(z + 4, z - 4, creeks, 6)) continue;
        const center = getTrailCenterX(z);
        const side = i % 2 === 0 ? sec.startSide : -sec.startSide;
        let gx = Math.max(-26, Math.min(9.5, center + side * sec.sway));
        // Nudge gate gently sideways if it collides with a kicker or rail!
        if (
          overlapsKickerZone(gx, z + 4, z - 4, kickers, 6.0, 5, 10) ||
          overlapsRailZone(gx, z + 4, z - 4, rails, 6.0, 5)
        ) {
          const altX = Math.max(-26, Math.min(9.5, center - side * (sec.sway * 0.7)));
          if (
            !overlapsKickerZone(altX, z + 4, z - 4, kickers, 6.0, 5, 10) &&
            !overlapsRailZone(altX, z + 4, z - 4, rails, 6.0, 5)
          ) {
            gx = altX;
          } else {
            continue;
          }
        }
        gates.push({
          id: gateId,
          x: gx,
          z,
          y: sampleMountainHeight(gx, z, config, kickers, cliffBands),
          width: 7.4,
          color: i % 2 === 0 ? "red" : "blue",
          number: gateId + 1,
          passed: false,
          clipped: false,
        });
        gateId++;
      }
    }
  }

  // ── 2B. Granite Rock Walls, Big-Mountain Couloir Chutes & Cliff Band Spires! ──
  const rocks: RockObstacle[] = [];
  const chutes: RockChute[] = [];
  let rockId = 0;

  if (isBigMountain) {
    // Keep blocking granite collision rocks minimal so you can send cliffs freely without snagging!
    // Just 1 clean pair of couloir framing spires per cliff band (leaving all cliff drop lips wide open!)
    for (let i = 0; i < cliffBands.length; i++) {
      const cb = cliffBands[i];
      chutes.push({
        id: i,
        x: cb.chuteX,
        z: cb.z - 8,
        width: cb.chuteWidth,
        passed: false,
        exitChecked: false,
      });

      for (const side of [-1, 1] as const) {
        const rx = 2.0 + rng() * 0.8;
        const rz = 2.4 + rng() * 0.9;
        const ry = 3.2 + rng() * 1.8;
        const bx = cb.chuteX + side * (cb.chuteWidth * 0.5 + rx * 0.92);
        const bz = cb.z - 2.0;
        if (Math.abs(bx - LIFT_X) < 5.5) continue;
        // Never block a cliff drop lip!
        if (Math.abs(bx - cb.dropZoneX) < cb.dropZoneWidth * 0.46) continue;
        if (Math.abs(bx - cb.altDropZoneX) < cb.altDropZoneWidth * 0.46) continue;
        rocks.push({
          id: rockId++,
          x: bx,
          z: bz,
          y: sampleMountainHeight(bx, bz, config, kickers, cliffBands),
          rx,
          ry,
          rz,
          rotY: rng() * Math.PI * 2,
          snowCap: true,
        });
      }
    }
  } else if (rideStyle === "arcade") {
    // Arcade mode keeps randomized granite rock chutes — strictly clear of kickers, rails & gates!
    const isChutesPreset = config.preset === "chutes";
    const chuteCount = isChutesPreset ? 8 : 6;
    const chuteStartZ = -105;
    const chuteEndZ = -955;
    const chuteStepZ = (chuteEndZ - chuteStartZ) / (chuteCount - 1);

    for (let i = 0; i < chuteCount; i++) {
      const z = chuteStartZ + i * chuteStepZ + (rng() - 0.5) * 32;
      if (overlapsCreekZone(z + 6, z - 6, creeks, 6)) continue;
      const center = getTrailCenterX(z);
      const corridorW = isChutesPreset ? 8.0 + rng() * 1.6 : 9.4 + rng() * 2.0;

      let chuteX: number | null = null;
      for (let attempt = 0; attempt < 8; attempt++) {
        const side = rng() < 0.5 ? -1 : 1;
        const candidateX = Math.max(-28, Math.min(11, center + side * (5.0 + rng() * 9.5)));
        if (overlapsKickerZone(candidateX, z + 6, z - 6, kickers, corridorW * 0.5 + 4, 6, 14)) continue;
        if (overlapsRailZone(candidateX, z + 6, z - 6, rails, corridorW * 0.5 + 4, 6)) continue;
        chuteX = candidateX;
        break;
      }
      if (chuteX === null) continue;

      chutes.push({
        id: chutes.length,
        x: chuteX,
        z,
        width: corridorW,
        passed: false,
      });

      for (const side of [-1, 1] as const) {
        const rx = 2.6 + rng() * 1.4;
        const rz = 3.0 + rng() * 1.7;
        const ry = 2.5 + rng() * 2.2;
        const bx = chuteX + side * (corridorW * 0.5 + rx * 0.88);
        const bz = z + (rng() - 0.5) * 2.4;
        if (Math.abs(bx - LIFT_X) < 5.5) continue;
        if (overlapsKickerZone(bx, bz + rz, bz - rz, kickers, rx + 2.5, 4, 12)) continue;
        if (overlapsRailZone(bx, bz + rz, bz - rz, rails, rx + 2.5, 4)) continue;
        rocks.push({
          id: rockId++,
          x: bx,
          z: bz,
          y: sampleMountainHeight(bx, bz, config, kickers, cliffBands),
          rx,
          ry,
          rz,
          rotY: rng() * Math.PI * 2,
          snowCap: true,
        });
      }
    }
  }

  // ── 3. Alpine Pine Forest (Sculpted Glade Corridors & Clean Feature Clearances!) ──
  const trees: TreeObstacle[] = [];
  let treeId = 0;

  const isClearZone = (x: number, z: number): boolean => {
    if (z > -22) return true;
    if (z < -1078) return true;
    if (Math.abs(x - LIFT_X) < 6.8) return true;
    // Carve a readable winding main snow corridor (~11m wide) AND a tighter backcountry glade lane (~7.5m wide)!
    const mainX = getTrailCenterX(z);
    if (Math.abs(x - mainX) < 5.4) return true;
    const gladeX = getGladeCorridorX(z);
    if (Math.abs(x - gladeX) < 4.0) return true;

    for (const cb of cliffBands) {
      // Keep cliff drop lips, landing aprons & couloirs clear of trees!
      if (z <= cb.z + 10 && z >= cb.z - 28) {
        return true;
      }
    }
    for (const c of chutes) {
      if (Math.abs(x - c.x) < c.width * 0.62 + 3.2 && Math.abs(z - c.z) < 12) {
        return true;
      }
    }
    for (const rk of rocks) {
      if (Math.abs(x - rk.x) < rk.rx + 2.4 && Math.abs(z - rk.z) < rk.rz + 2.4) {
        return true;
      }
    }
    for (const k of kickers) {
      if (Math.abs(x - k.x) < k.width * 0.9 + 5 && z <= k.z + 9 && z >= k.z - k.length - 20) {
        return true;
      }
    }
    for (const g of gates) {
      if (Math.abs(x - g.x) < g.width * 0.85 + 5.5 && Math.abs(z - g.z) < 11) {
        return true;
      }
    }
    for (const r of rails) {
      if (Math.abs(x - r.x) < 6.5 && z <= r.zStart + 10 && z >= r.zEnd - 12) {
        return true;
      }
    }
    for (const cr of creeks) {
      if (Math.abs(z - cr.zCenter) < cr.widthZ * 0.85 + 3.5) {
        return true;
      }
    }
    return false;
  };

  // Dense outer timberline forest (keep -X valley side open on Big Mountain so foreground trees never block the Big Line camera!)
  for (let z = -10; z >= -1135; z -= 8.5) {
    for (const side of [-1, 1] as const) {
      for (let r = 0; r < 3; r++) {
        if (isBigMountain && side === -1 && r < 2) continue;
        const edgeX = side * (TRAIL_HALF_WIDTH - 2 + r * 9.5 + rng() * 6.5);
        const tz = z + (rng() - 0.5) * 6.5;
        if (Math.abs(edgeX - LIFT_X) < 6.5) continue;
        const scale = 0.85 + rng() * 0.72;
        trees.push({
          id: treeId++,
          x: edgeX,
          z: tz,
          y: sampleMountainHeight(edgeX, tz, config, kickers, cliffBands),
          scale,
          radius: 1.05 * scale,
          variant: Math.floor(rng() * 3) as 0 | 1 | 2,
          nearMissed: false,
        });
      }
    }
  }

  // Interior glade islands (Park stays wide-open groomed slopestyle; Big Mtn sparse alpine; Arcade full glades!)
  const interiorCount = isPark
    ? 0
    : Math.round((isBigMountain ? 72 : 135) * config.treeDensity);
  let attempts = 0;
  while (trees.length < interiorCount + 680 && attempts < interiorCount * 8) {
    attempts++;
    const z = -28 - rng() * 1035;
    const center = getTrailCenterX(z);
    const u = rng();
    let x: number;
    if (u < 0.66) {
      const side = rng() < 0.5 ? -1 : 1;
      x = center + side * (14 + rng() * 30);
    } else {
      x = (rng() * 2 - 1) * (TRAIL_HALF_WIDTH - 6);
    }
    if (Math.abs(x) > TRAIL_HALF_WIDTH - 4) continue;
    if (isClearZone(x, z)) continue;

    let tooClose = false;
    for (let i = Math.max(0, trees.length - 160); i < trees.length; i++) {
      const t = trees[i];
      const dx = t.x - x;
      const dz = t.z - z;
      if (dx * dx + dz * dz < 33) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const scale = 0.78 + rng() * 0.62;
    trees.push({
      id: treeId++,
      x,
      z,
      y: sampleMountainHeight(x, z, config, kickers, cliffBands),
      scale,
      radius: 0.98 * scale,
      variant: Math.floor(rng() * 3) as 0 | 1 | 2,
      nearMissed: false,
    });
  }

  // ── 4. Jerrys (ARCADE MODE ONLY — skipped on Big Mountain & Park!) ──
  const jerryCount = rideStyle === "arcade" ? Math.round(26 * config.jerryDensity) : 0;
  const jerrys: JerryAgent[] = [];
  const archetypes: JerryArchetype[] = ["pizza_weaver", "sideslip_scraper", "trail_stopper"];
  for (let i = 0; i < jerryCount; i++) {
    const t = (i + 0.5) / jerryCount;
    const z = -48 - t * 995 + (rng() - 0.5) * 18;
    const center = getTrailCenterX(z);
    const baseX = Math.max(-30, Math.min(18, center + (rng() - 0.5) * 26));
    const archetype = archetypes[i % archetypes.length];
    const outfit = JERRY_OUTFITS[i % JERRY_OUTFITS.length];
    const swayAmp =
      archetype === "pizza_weaver"
        ? 8.5 + rng() * 7.5
        : archetype === "sideslip_scraper"
          ? 6.0 + rng() * 6.0
          : 1.4;
    const swayFreq =
      archetype === "pizza_weaver"
        ? 0.65 + rng() * 0.45
        : archetype === "sideslip_scraper"
          ? 0.9 + rng() * 0.55
          : 0.35;
    jerrys.push({
      id: i,
      archetype,
      x: baseX,
      y: sampleMountainHeight(baseX, z, config, kickers, cliffBands),
      z,
      vx: 0,
      vz: archetype === "trail_stopper" ? 0 : -(3.2 + rng() * 2.8),
      headingRad: 0,
      baseX,
      swayAmp,
      swayFreq,
      phase: rng() * Math.PI * 2,
      suitColor: outfit.suit,
      accentColor: outfit.accent,
      isBoarder: archetype === "sideslip_scraper" || rng() < 0.35,
      bonked: false,
      bonkTimer: 0,
      bonkVx: 0,
      bonkVy: 0,
      bonkVz: 0,
      nearMissed: false,
      grabbedByBearId: -1,
    });
  }

  // ── 4B. Arcade Chairlift Jerrys (8 colorful Jerrys riding uphill chairs!) ──
  const liftJerrys: LiftJerryAgent[] = [];
  if (rideStyle === "arcade") {
    const chairSlots = [0, 2, 3, 5, 7, 8, 10, 12];
    for (let i = 0; i < chairSlots.length; i++) {
      const chairIndex = chairSlots[i];
      const outfit = JERRY_OUTFITS[(i + 2) % JERRY_OUTFITS.length];
      const pos = getUphillChairWorldPos(chairIndex, 0, config, kickers, cliffBands);
      liftJerrys.push({
        id: i,
        chairIndex,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        suitColor: outfit.suit,
        accentColor: outfit.accent,
        state: "riding",
        vx: 0,
        vy: 0,
        vz: 0,
        tumbleRad: 0,
        fallTimer: 0,
      });
    }
  }

  // ── 5. Mountain Bears (Roaming timberline aprons — skipped in manicured Terrain Park!) ──
  const bearCount = isPark ? 0 : Math.max(3, Math.round((isBigMountain ? 4 : 7) * config.bearActivity));
  const bears: BearAgent[] = [];
  for (let i = 0; i < bearCount; i++) {
    const t = (i + 0.4 + rng() * 0.35) / bearCount;
    const z = -170 - t * 840 + (rng() - 0.5) * 28;
    const center = getTrailCenterX(z);
    const side: 1 | -1 = rng() < 0.5 ? -1 : 1;
    const homeX = Math.max(-42, Math.min(40, center + side * (22 + rng() * 11)));
    const isGrizzly = rng() < 0.65;
    bears.push({
      id: i,
      x: homeX,
      y: sampleMountainHeight(homeX, z, config, kickers, cliffBands),
      z,
      vx: 0,
      vz: 0,
      headingRad: side === -1 ? Math.PI * 0.45 : -Math.PI * 0.45,
      homeX,
      homeZ: z,
      patrolDir: side === -1 ? 1 : -1,
      state: "patrol",
      stateTimer: 0,
      freezeTimer: 0,
      riddenTimer: 0,
      stridePhase: rng() * Math.PI * 2,
      furColor: isGrizzly ? "#5c3a21" : "#262322",
      scale: isGrizzly ? 1.18 : 1.0,
      grabbedJerryId: -1,
    });
  }

  // ── 5B. Stubborn Alpine Bull Moose (Steps right into your lane ahead of you!) ──
  const mooseCount = isPark ? 0 : isBigMountain ? 4 : 6;
  const moose: MooseAgent[] = [];
  for (let i = 0; i < mooseCount; i++) {
    const t = (i + 0.3 + rng() * 0.35) / mooseCount;
    const z = -120 - t * 860 + (rng() - 0.5) * 24;
    const center = getTrailCenterX(z);
    const side: 1 | -1 = rng() < 0.5 ? -1 : 1;
    const homeX = Math.max(-34, Math.min(18, center + side * (11 + rng() * 9)));
    moose.push({
      id: i,
      x: homeX,
      y: sampleMountainHeight(homeX, z, config, kickers, cliffBands),
      z,
      vx: 0,
      vz: 0,
      headingRad: side === 1 ? -Math.PI * 0.5 : Math.PI * 0.5,
      homeX,
      homeZ: z,
      state: "graze",
      stateTimer: 0,
      riddenTimer: 0,
      stridePhase: rng() * Math.PI * 2,
      scale: 1.05 + rng() * 0.18,
      dodged: false,
    });
  }

  // ── 6. Snowball Power-Up Orbs (Arcade & Big Mtn) ──────────────────────────
  const pickups: SnowballPickup[] = [];
  const pickupCount = isPark ? 0 : isBigMountain ? 8 : 16;
  for (let i = 0; i < pickupCount; i++) {
    const t = (i + 0.3 + rng() * 0.4) / pickupCount;
    const z = -65 - t * 970;
    const center = getTrailCenterX(z);
    const side = rng() < 0.5 ? -1 : 1;
    const x = Math.max(-34, Math.min(26, center + side * (7 + rng() * 14)));
    pickups.push({
      id: i,
      x,
      y: sampleMountainHeight(x, z, config, kickers, cliffBands) + 1.15,
      z,
      collected: false,
      spinPhase: rng() * Math.PI * 2,
    });
  }

  const summitElevationM = sampleMountainHeight(LIFT_X, 0, config, kickers, cliffBands);
  const baseElevationM = sampleMountainHeight(LIFT_X, RUN_END_Z, config, kickers, cliffBands);

  return {
    seed,
    rideStyle,
    terrainShape,
    trees,
    rocks,
    chutes,
    cliffBands,
    kickers,
    gates,
    rails,
    creeks,
    jerrys,
    liftJerrys,
    bears,
    moose,
    pickups,
    summitElevationM,
    baseElevationM,
  };
}
