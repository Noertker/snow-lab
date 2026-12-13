import type {
  BearAgent,
  CliffBand,
  JerryAgent,
  JerryArchetype,
  KickerRamp,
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
 * Generates 6 dramatic Big-Mountain stepped granite cliff bands, each offering:
 *  - A steep narrow straightline snow couloir slicing through the cliff band
 *  - A clean cornice big-cliff drop zone (5.5m - 9.5m vertical drop!) with a powder landing apron below
 */
export function generateBigMountainCliffBands(isSteepChutes: boolean): CliffBand[] {
  const zSpots = [-125, -275, -430, -590, -755, -920];
  return zSpots.map((z, idx) => {
    const center = getTrailCenterX(z);
    const chuteSide = idx % 2 === 0 ? 1 : -1;
    const chuteX = Math.max(-24, Math.min(11, center + chuteSide * (7.5 + (idx % 2) * 3.5)));
    const dropZoneX = Math.max(-32, Math.min(10, center - chuteSide * (11.5 + (idx % 3) * 2.5)));
    return {
      id: idx,
      z,
      dropHeightM: (isSteepChutes ? 6.8 : 5.8) + (idx % 3) * 1.45,
      chuteX,
      chuteWidth: isSteepChutes ? 6.4 : 7.8,
      dropZoneX,
      dropZoneWidth: 12.5,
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

    // Detect snowy cornice lip right above the vertical drop
    if (chuteFactor < 0.25 && z <= lipZ + 2.4 && z >= lipZ - 1.6) {
      const dropMask = 1 - smoothstep(cb.dropZoneWidth * 0.45, cb.dropZoneWidth * 0.85, Math.abs(x - cb.dropZoneX));
      lipZone = Math.max(lipZone, 0.5 + dropMask * 0.5);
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
    baseDrop = RUN_LENGTH * slopeTan + clampedZ * 0.065;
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

  // On Big Mountain / Steep Chutes, the ENTIRE skiable mountain tilts continuously as ONE dramatic
  // steep alpine face sweeping down from the high +X chairlift ridge all the way across to the -X valley!
  const ridgeBlend = smoothstep(-1115, -1045, clampedZ) * smoothstep(26, -10, clampedZ);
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
): number {
  const t = Math.max(0, Math.min(1, (rail.zStart - z) / rail.length));
  const groundY = sampleMountainHeight(rail.x, z, config, kickers);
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

export function generateMountainWorld(
  config: MountainConfig,
  seed = 4207,
  rideStyle: RideStyle = "all_mountain",
): MountainWorld {
  const rng = mulberry32(seed);
  const isBigMountain = rideStyle !== "arcade";
  const kickers = isBigMountain ? [] : generateKickers();
  const cliffBands = isBigMountain ? generateBigMountainCliffBands(rideStyle === "chutes") : [];

  // ── 1. Giant Slalom Racing Gates (ARCADE MODE ONLY — skipped on Big Mountain / Steep Chutes!) ──
  const gates: RacingGate[] = [];
  if (!isBigMountain) {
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

  // ── 2. Terrain Park Rails & Fun-Boxes (ARCADE MODE ONLY!) ─────────────────
  const rails: ParkRail[] = [];
  if (!isBigMountain) {
    const railSpecs: { z: number; offsetX: number; length: number; style: ParkRail["style"]; color: string }[] = [
      { z: -72, offsetX: -5, length: 18, style: "box", color: "#38bdf8" },
      { z: -315, offsetX: 8, length: 20, style: "tube", color: "#facc15" },
      { z: -455, offsetX: -9, length: 22, style: "rainbow", color: "#ec4899" },
      { z: -560, offsetX: 6, length: 20, style: "box", color: "#22d3ee" },
      { z: -618, offsetX: -7, length: 22, style: "tube", color: "#fb923c" },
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
        heightOffset: rs.style === "box" ? 0.68 : 0.85,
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
    // Frame EVERY Big-Mountain Cliff Band with towering dark granite couloir walls & cliff-face rock outcrops!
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

      // Dramatic granite couloir rock walls pinching BOTH sides of the straightline snow chute!
      for (const side of [-1, 1] as const) {
        for (let step = 0; step < 3; step++) {
          const rz = 2.8 + rng() * 1.4;
          const rx = 2.4 + rng() * 1.3;
          const ry = 3.4 + rng() * 2.6;
          const bx = cb.chuteX + side * (cb.chuteWidth * 0.5 + rx * 0.85 + step * 0.35);
          const bz = cb.z - step * 6.8 + (rng() - 0.5) * 1.8;
          if (Math.abs(bx - LIFT_X) < 5.5) continue;
          rocks.push({
            id: rockId++,
            x: bx,
            z: bz,
            y: sampleMountainHeight(bx, bz, config, kickers, cliffBands),
            rx,
            ry,
            rz,
            rotY: rng() * Math.PI * 2,
            snowCap: step !== 1,
          });
        }
      }

      // Exposed granite cliff spires jutting out along the cliff band (leaving the Cornice Drop Zone wide open!)
      for (let bx = -38; bx <= 16; bx += 7.5) {
        if (Math.abs(bx - cb.chuteX) < cb.chuteWidth * 0.85 + 3.5) continue;
        if (Math.abs(bx - cb.dropZoneX) < cb.dropZoneWidth * 0.55) continue;
        if (Math.abs(bx - LIFT_X) < 6.0) continue;
        if (rng() > 0.72) continue;
        const rx = 2.6 + rng() * 1.8;
        const rz = 2.4 + rng() * 1.5;
        const ry = cb.dropHeightM * 0.55 + rng() * 2.2;
        const bz = cb.z - 1.5 + (rng() - 0.5) * 2.5;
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

      // Mid-apron granite island boulders between cliff bands to force S-turn line choice!
      const apronZ = cb.z - 72;
      if (apronZ > -1040) {
        const islandX = Math.max(-28, Math.min(10, getTrailCenterX(apronZ) + (i % 2 === 0 ? -5 : 5)));
        rocks.push({
          id: rockId++,
          x: islandX,
          z: apronZ,
          y: sampleMountainHeight(islandX, apronZ, config, kickers, cliffBands),
          rx: 3.0 + rng() * 1.2,
          ry: 2.8 + rng() * 1.8,
          rz: 3.2 + rng() * 1.4,
          rotY: rng() * Math.PI * 2,
          snowCap: true,
        });
      }
    }
  } else {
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

  // Interior glade islands (higher-alpine sparser trees on Big Mountain so the rock faces & cliffs dominate!)
  const interiorCount = Math.round((isBigMountain ? 72 : 135) * config.treeDensity);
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

  // ── 4. Jerrys (ARCADE MODE ONLY — skipped on Big Mountain / Steep Chutes!) ──
  const jerryCount = isBigMountain ? 0 : Math.round(26 * config.jerryDensity);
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
    });
  }

  // ── 5. Mountain Bears (Roaming the backcountry timberline aprons!) ────────
  const bearCount = Math.max(3, Math.round((isBigMountain ? 4 : 7) * config.bearActivity));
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
    });
  }

  // ── 6. Snowball Power-Up Orbs ─────────────────────────────────────────────
  const pickups: SnowballPickup[] = [];
  const pickupCount = isBigMountain ? 10 : 16;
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
    pickups,
    summitElevationM,
    baseElevationM,
  };
}
