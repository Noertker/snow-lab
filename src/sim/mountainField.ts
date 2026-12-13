import type {
  BearAgent,
  CliffBand,
  JerryAgent,
  JerryArchetype,
  KickerRamp,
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

export interface MountainWorld {
  seed: number;
  rideStyle: RideStyle;
  trees: TreeObstacle[];
  rocks: RockObstacle[];
  chutes: RockChute[];
  cliffBands: CliffBand[];
  kickers: KickerRamp[];
  gates: RacingGate[];
  rails: ParkRail[];
  jerrys: JerryAgent[];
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

/**
 * Natural meandering centerline of the groomed main run
 */
export function getTrailCenterX(z: number): number {
  const summitBlend = smoothstep(-75, 16, z);
  const baseBlend = smoothstep(-980, -1125, z);
  const meander =
    Math.sin(z * 0.0085) * 11.5 +
    Math.sin(z * 0.019 + 1.3) * 4.5;
  return meander * (1 - summitBlend) * (1 - baseBlend) + LIFT_X * (summitBlend * 0.72 + baseBlend * 0.96);
}

/**
 * Secondary winding backcountry tree-glade corridor for deliberate line-finding!
 */
export function getGladeCorridorX(z: number): number {
  const main = getTrailCenterX(z);
  const side = Math.sin(z * 0.0062 + 1.1) >= 0 ? -1 : 1;
  return Math.max(-38, Math.min(12, main + side * (16 + Math.sin(z * 0.017) * 5.5)));
}

/**
 * Sculpted Big-Air Park Kickers & Side Hits down the mountain
 */
export function generateKickers(): KickerRamp[] {
  const zSpots = [-95, -240, -405, -525, -645, -795, -945];
  return zSpots.map((z, idx) => {
    const center = getTrailCenterX(z);
    const side = idx % 2 === 0 ? -1 : 1;
    const x = Math.max(-30, Math.min(14, center + side * (7.5 + (idx % 3) * 3.0)));
    return {
      id: idx,
      x,
      z,
      width: 7.2,
      length: 9.2,
      height: 1.45 + (idx % 2) * 0.32,
    };
  });
}

const DEFAULT_KICKERS = generateKickers();
const EMPTY_CLIFFS: CliffBand[] = [];

/**
 * Generates 8 dramatic Big-Mountain stepped granite cliff bands, each offering:
 *  - TWO wide jumpable snowy cornice cliff drops (left & right/center flanks!)
 *  - A steep narrow straightline snow couloir slicing cleanly through the cliff band
 */
export function generateBigMountainCliffBands(isSteepChutes: boolean): CliffBand[] {
  const zSpots = [-95, -215, -340, -470, -605, -740, -875, -1005];
  return zSpots.map((z, idx) => {
    const center = getTrailCenterX(z);
    const chuteSide = idx % 2 === 0 ? 1 : -1;
    const chuteX = Math.max(-22, Math.min(10, center + chuteSide * (5.5 + (idx % 2) * 3.0)));
    const dropZoneX = Math.max(-34, Math.min(12, chuteX - chuteSide * 16.5));
    const altDropZoneX = Math.max(-36, Math.min(13, chuteX + chuteSide * 14.5));
    return {
      id: idx,
      z,
      dropHeightM: (isSteepChutes ? 6.6 : 5.6) + (idx % 3) * 1.4,
      chuteX,
      chuteWidth: isSteepChutes ? 6.8 : 8.2,
      dropZoneX,
      dropZoneWidth: 16.0,
      altDropZoneX,
      altDropZoneWidth: 13.5,
      dropped: false,
    };
  });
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
    const edgeWiggle = Math.sin(x * 0.11 + cb.id * 2.1) * 2.2 * (1 - chuteFactor);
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
  let baseDrop: number;
  if (clampedZ > 0) {
    baseDrop = RUN_LENGTH * slopeTan + clampedZ * 0.18;
  } else if (clampedZ < RUN_END_Z) {
    const past = RUN_END_Z - clampedZ;
    baseDrop = -Math.min(past, 26) * 0.075 + Math.max(0, past - 26) * 0.02;
  } else {
    const distFromBase = clampedZ - RUN_END_Z;
    const midPitch = Math.sin((distFromBase / RUN_LENGTH) * Math.PI * 2.0) * 5.5;
    baseDrop = distFromBase * slopeTan + midPitch;
  }

  const runMask = smoothstep(8, -22, clampedZ) * smoothstep(-1118, -1065, clampedZ);

  const rollers =
    (Math.sin(clampedZ * 0.052) * 1.45 +
      Math.sin(clampedZ * 0.115 + 0.9) * 0.55) *
    runMask;

  const centerX = getTrailCenterX(clampedZ);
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

  // Big-mountain diagonal snow spines & deep alpine wall faces when cliffBands are active!
  const bigWallSpines = isBigMtn
    ? (Math.sin(x * 0.065 + clampedZ * 0.024) * 3.4 +
        Math.cos(x * 0.11 - clampedZ * 0.036) * 1.5) *
      runMask
    : 0;

  const undulation =
    (Math.sin(x * 0.075 + clampedZ * 0.031) * 0.85 +
      Math.cos(x * 0.14 - clampedZ * 0.048) * 0.38) *
    runMask;

  const kicker = sampleKickerOffset(x, clampedZ, kickers);
  const cliff = sampleCliffBandsOffset(x, clampedZ, cliffBands);
  const mogul = sampleMogulWave(x, clampedZ, centerX, runMask, config);
  const mogulEffective =
    kicker.dy > 0.12 || cliff.lipZone > 0.15
      ? mogul.dy * Math.max(0, 1 - Math.max(kicker.dy * 0.9, cliff.lipZone))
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
    mogulEffective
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

  const rollerWave = Math.cos(z * 0.052) * 0.65 + Math.cos(z * 0.115 + 0.9) * 0.35;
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
 * Sample vertical height offset of a rail (rainbow arch vs flat-down tube/box)
 */
export function sampleRailSurfaceY(
  rail: ParkRail,
  z: number,
  config: MountainConfig,
  kickers: KickerRamp[],
  cliffBands: CliffBand[] = EMPTY_CLIFFS,
): number {
  const t = Math.max(0, Math.min(1, (rail.zStart - z) / rail.length));
  const groundY = sampleMountainHeight(rail.x, z, config, kickers, cliffBands);
  const arch = rail.style === "rainbow" ? Math.sin(t * Math.PI) * 1.15 : 0;
  return groundY + rail.heightOffset + arch;
}

const JERRY_OUTFITS: { suit: string; accent: string }[] = [
  { suit: "#ec4899", accent: "#facc15" },
  { suit: "#84cc16", accent: "#06b6d4" },
  { suit: "#2563eb", accent: "#f97316" },
  { suit: "#a855f7", accent: "#fde047" },
  { suit: "#f97316", accent: "#22d3ee" },
  { suit: "#ef4444", accent: "#f8fafc" },
];

export function generateParkCourse(): {
  kickers: KickerRamp[];
  rails: ParkRail[];
} {
  // Gnarshmallow-style Slopestyle Park:
  // Flowing alternating Big-Air Jump Line + Jib Rail / Fun-Box / Rainbow Line!
  const jumpSpecs: {
    z: number;
    offsetX: number;
    width: number;
    length: number;
    height: number;
    gapM: number;
    landingLenM: number;
  }[] = [
    { z: -65, offsetX: -5, width: 10.6, length: 12.6, height: 2.15, gapM: 13.5, landingLenM: 20.0 },
    { z: -185, offsetX: 5, width: 11.0, length: 13.2, height: 2.3, gapM: 14.5, landingLenM: 21.0 },
    { z: -310, offsetX: -6, width: 11.4, length: 13.6, height: 2.45, gapM: 15.5, landingLenM: 22.0 },
    { z: -435, offsetX: 6, width: 11.2, length: 13.4, height: 2.4, gapM: 15.0, landingLenM: 21.5 },
    { z: -560, offsetX: -6, width: 11.6, length: 14.0, height: 2.55, gapM: 16.5, landingLenM: 22.5 },
    { z: -688, offsetX: 5, width: 11.4, length: 13.8, height: 2.5, gapM: 16.0, landingLenM: 22.0 },
    { z: -815, offsetX: -7, width: 11.8, length: 14.2, height: 2.65, gapM: 17.0, landingLenM: 23.0 },
    { z: -942, offsetX: 4, width: 12.0, length: 14.5, height: 2.7, gapM: 17.5, landingLenM: 23.0 },
  ];

  const kickers: KickerRamp[] = jumpSpecs.map((js, idx) => {
    const x = Math.max(-24, Math.min(12, getTrailCenterX(js.z) + js.offsetX));
    const lipZ = js.z - js.length;
    return {
      id: 200 + idx,
      x,
      z: js.z,
      width: js.width,
      length: js.length,
      height: js.height,
      landingZStart: lipZ - js.gapM,
      landingZEnd: lipZ - js.gapM - js.landingLenM,
      isParkJump: true,
    };
  });

  // 22 Park Rails, Fun-Boxes & Rainbow Rails flowing down dual jib lanes & rhythm link sections!
  const railSpecs: {
    z: number;
    offsetX: number;
    length: number;
    style: ParkRail["style"];
    color: string;
  }[] = [
    { z: -48, offsetX: 8, length: 20, style: "box", color: "#38bdf8" },
    { z: -86, offsetX: 11, length: 22, style: "tube", color: "#facc15" },
    { z: -124, offsetX: -6, length: 22, style: "tube", color: "#fb923c" },
    { z: -148, offsetX: 10, length: 20, style: "box", color: "#34d399" },
    { z: -176, offsetX: -12, length: 24, style: "rainbow", color: "#ec4899" },
    { z: -228, offsetX: 8, length: 22, style: "box", color: "#22d3ee" },
    { z: -260, offsetX: -10, length: 22, style: "tube", color: "#facc15" },
    { z: -292, offsetX: 11, length: 24, style: "rainbow", color: "#a855f7" },
    { z: -344, offsetX: -8, length: 24, style: "rainbow", color: "#ec4899" },
    { z: -376, offsetX: 9, length: 22, style: "box", color: "#38bdf8" },
    { z: -414, offsetX: -11, length: 24, style: "tube", color: "#fb923c" },
    { z: -468, offsetX: 7, length: 22, style: "box", color: "#34d399" },
    { z: -508, offsetX: 12, length: 25, style: "tube", color: "#facc15" },
    { z: -544, offsetX: -12, length: 22, style: "box", color: "#22d3ee" },
    { z: -582, offsetX: 9, length: 24, style: "rainbow", color: "#ec4899" },
    { z: -630, offsetX: -7, length: 22, style: "tube", color: "#fb923c" },
    { z: -678, offsetX: 10, length: 24, style: "box", color: "#38bdf8" },
    { z: -726, offsetX: -10, length: 24, style: "rainbow", color: "#a855f7" },
    { z: -778, offsetX: 8, length: 22, style: "tube", color: "#facc15" },
    { z: -832, offsetX: 11, length: 24, style: "box", color: "#34d399" },
    { z: -886, offsetX: -8, length: 24, style: "rainbow", color: "#ec4899" },
    { z: -938, offsetX: 10, length: 22, style: "tube", color: "#fb923c" },
  ];

  const rails: ParkRail[] = railSpecs.map((rs, idx) => {
    const rx = Math.max(-28, Math.min(14, getTrailCenterX(rs.z) + rs.offsetX));
    return {
      id: 50 + idx,
      x: rx,
      zStart: rs.z,
      zEnd: rs.z - rs.length,
      length: rs.length,
      heightOffset: rs.style === "box" ? 0.56 : 0.68,
      style: rs.style,
      color: rs.color,
      grinded: false,
    };
  });

  return { kickers, rails };
}

export function generateBigMountainWindLips(): KickerRamp[] {
  // Natural alpine wind-lip jumps positioned cleanly on open snow aprons between cliff bands!
  const zSpots = [-195, -352, -512, -675, -838];
  return zSpots.map((z, idx) => {
    const center = getTrailCenterX(z);
    const side = idx % 2 === 0 ? -1 : 1;
    const x = Math.max(-28, Math.min(8, center + side * (8.0 + (idx % 2) * 3.5)));
    return {
      id: 100 + idx,
      x,
      z,
      width: 8.6,
      length: 10.2,
      height: 2.05 + (idx % 2) * 0.35,
    };
  });
}

export function generateMountainWorld(
  config: MountainConfig,
  seed = 4207,
  rideStyle: RideStyle = "big_mtn",
): MountainWorld {
  const rng = mulberry32(seed);
  const isBigMountain = rideStyle === "big_mtn";
  const isPark = rideStyle === "park";
  const parkCourse = isPark ? generateParkCourse() : null;
  const kickers = isBigMountain
    ? generateBigMountainWindLips()
    : isPark
      ? parkCourse!.kickers
      : generateKickers();
  const cliffBands = isBigMountain ? generateBigMountainCliffBands(true) : [];

  // ── 1. Giant Slalom Racing Gates (ARCADE MODE ONLY!) ──
  const gates: RacingGate[] = [];
  if (rideStyle === "arcade") {
    let gateId = 0;
    const gateSections = [
      { startZ: -135, count: 7, spacing: 34, sway: 9.5 },
      { startZ: -710, count: 7, spacing: 36, sway: 10.5 },
    ];
    for (const sec of gateSections) {
      for (let i = 0; i < sec.count; i++) {
        const z = sec.startZ - i * sec.spacing;
        const center = getTrailCenterX(z);
        const side = i % 2 === 0 ? -1 : 1;
        const gx = Math.max(-28, Math.min(14, center + side * sec.sway));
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

  // ── 2. Terrain Park Rails, Fun-Boxes & Big Mtn Fallen Timber Logs! ───────────
  const rails: ParkRail[] = isPark ? [...parkCourse!.rails] : [];
  if (isBigMountain) {
    // 5 Big Fallen Timber Logs placed directly in the landing aprons of the Big Mtn kickers (kicker -> log slide!)
    let logId = 300;
    kickers.forEach((k, idx) => {
      const lipZ = k.z - k.length;
      const logZStart = lipZ - 11.5;
      const logLen = 18 + (idx % 2) * 3;
      const logX = Math.max(-30, Math.min(10, k.x + (idx % 2 === 0 ? 0.6 : -0.6)));
      rails.push({
        id: logId++,
        x: logX,
        zStart: logZStart,
        zEnd: logZStart - logLen,
        length: logLen,
        heightOffset: 0.56,
        style: "log",
        color: "#6b4423",
        grinded: false,
      });
    });
    // Plus 3 standalone natural fallen backcountry logs on open snow aprons between cliff bands!
    const standaloneLogs = [
      { z: -142, offsetX: -4, length: 19 },
      { z: -420, offsetX: 5, length: 20 },
      { z: -768, offsetX: -6, length: 19 },
    ];
    standaloneLogs.forEach((sl) => {
      const lx = Math.max(-30, Math.min(10, getTrailCenterX(sl.z) + sl.offsetX));
      rails.push({
        id: logId++,
        x: lx,
        zStart: sl.z,
        zEnd: sl.z - sl.length,
        length: sl.length,
        heightOffset: 0.54,
        style: "log",
        color: "#5c3a21",
        grinded: false,
      });
    });
  } else if (rideStyle === "arcade") {
    const railSpecs: { z: number; offsetX: number; length: number; style: ParkRail["style"]; color: string }[] = [
      { z: -72, offsetX: -5, length: 18, style: "box", color: "#38bdf8" },
      { z: -156, offsetX: 9, length: 20, style: "tube", color: "#facc15" },
      { z: -235, offsetX: -8, length: 20, style: "box", color: "#34d399" },
      { z: -315, offsetX: 8, length: 20, style: "tube", color: "#facc15" },
      { z: -390, offsetX: 10, length: 22, style: "rainbow", color: "#a855f7" },
      { z: -455, offsetX: -9, length: 22, style: "rainbow", color: "#ec4899" },
      { z: -560, offsetX: 6, length: 20, style: "box", color: "#22d3ee" },
      { z: -618, offsetX: -7, length: 22, style: "tube", color: "#fb923c" },
      { z: -725, offsetX: 9, length: 20, style: "box", color: "#38bdf8" },
      { z: -805, offsetX: -9, length: 22, style: "tube", color: "#facc15" },
      { z: -870, offsetX: -12, length: 21, style: "rainbow", color: "#a855f7" },
      { z: -992, offsetX: 4, length: 19, style: "box", color: "#34d399" },
    ];
    railSpecs.forEach((rs, idx) => {
      const rx = Math.max(-30, Math.min(14, getTrailCenterX(rs.z) + rs.offsetX));
      rails.push({
        id: idx,
        x: rx,
        zStart: rs.z,
        zEnd: rs.z - rs.length,
        length: rs.length,
        heightOffset: rs.style === "box" ? 0.56 : 0.68,
        style: rs.style,
        color: rs.color,
        grinded: false,
      });
    });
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
    // Arcade mode keeps classic granite rock chutes
    const isChutesPreset = config.preset === "chutes";
    const chuteZSpots = isChutesPreset
      ? [-85, -185, -285, -390, -495, -605, -715, -830, -955]
      : [-110, -255, -385, -515, -660, -815, -965];

    for (let i = 0; i < chuteZSpots.length; i++) {
      const z = chuteZSpots[i];
      const center = getTrailCenterX(z);
      const offset = (i % 2 === 0 ? -1 : 1) * (6.5 + (i % 3) * 2.8);
      const chuteX = Math.max(-28, Math.min(11, center + offset));
      const corridorW = isChutesPreset ? 7.6 + (i % 2) * 1.4 : 9.2 + (i % 2) * 1.8;

      chutes.push({
        id: i,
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
        if (Math.abs(bx - LIFT_X) < 5.5) continue;
        rocks.push({
          id: rockId++,
          x: bx,
          z: z + (rng() - 0.5) * 2.4,
          y: sampleMountainHeight(bx, z, config, kickers, cliffBands),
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

  // ── 5. Mountain Bears (Roaming timberline aprons — skipped in manicured Terrain Park!) ──
  const bearCount = isPark ? 0 : Math.max(3, Math.round((isBigMountain ? 4 : 7) * config.bearActivity));
  const bears: BearAgent[] = [];
  for (let i = 0; i < bearCount; i++) {
    const t = (i + 0.65) / bearCount;
    const z = -175 - t * 840 + (rng() - 0.5) * 24;
    const center = getTrailCenterX(z);
    const side: 1 | -1 = i % 2 === 0 ? -1 : 1;
    const homeX = Math.max(-42, Math.min(40, center + side * (22 + rng() * 11)));
    const isGrizzly = i % 3 !== 0;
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
    const t = (i + 0.38) / mooseCount;
    const z = -120 - t * 860 + (rng() - 0.5) * 18;
    const center = getTrailCenterX(z);
    const side: 1 | -1 = i % 2 === 0 ? 1 : -1;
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
      stridePhase: rng() * Math.PI * 2,
      scale: 1.05 + rng() * 0.18,
      dodged: false,
    });
  }

  // ── 6. Snowball Power-Up Orbs (Arcade & Big Mtn) ──────────────────────────
  const pickups: SnowballPickup[] = [];
  const pickupCount = isPark ? 0 : isBigMountain ? 8 : 16;
  for (let i = 0; i < pickupCount; i++) {
    const t = (i + 0.45) / pickupCount;
    const z = -65 - t * 970;
    const center = getTrailCenterX(z);
    const side = i % 2 === 0 ? -1 : 1;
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
    trees,
    rocks,
    chutes,
    cliffBands,
    kickers,
    gates,
    rails,
    jerrys,
    bears,
    moose,
    pickups,
    summitElevationM,
    baseElevationM,
  };
}
