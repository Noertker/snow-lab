import type {
  ControlInput,
  Difficulty,
  Discipline,
  GearConfig,
  GrabType,
  HighlightCategory,
  HighlightClip,
  MountainConfig,
  ReplayFrame,
  ReplayJerryFreezeEvent,
  ReplaySnowballRecord,
  RideStyle,
  RunScoreBreakdown,
  SnowBurstEvent,
  SnowSimState,
  SnowballProjectile,
} from "./types";
import {
  BASE_LIFT_Z,
  LIFT_CORRAL_HALF_WIDTH,
  LIFT_X,
  RUN_END_Z,
  RUN_LENGTH,
  SUMMIT_LIFT_Z,
  TRAIL_HALF_WIDTH,
  type MountainWorld,
  getTrailCenterX,
  getUphillChairWorldPos,
  sampleMountain,
  sampleMountainHeight,
  sampleRailSurfaceY,
  setActiveCreeks,
  setActiveTerrainShape,
} from "./mountainField";

const SNOWBALL_MILESTONE_PTS = 1200;

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}
const GRAVITY = 9.81;

export interface SnowSimContext {
  world: MountainWorld;
  projectiles: SnowballProjectile[];
  bursts: SnowBurstEvent[];
  nextProjectileId: number;
  replayFrames: ReplayFrame[];
  highlightClips: HighlightClip[];
  replaySnowballs: ReplaySnowballRecord[];
  replayJerryFreezes: ReplayJerryFreezeEvent[];
  snowballThrowTimes: number[];
  jerryFreezeTimes: number[];
  lastReplayRecordT: number;
  nextHighlightId: number;
}

export interface GearHandlingProfile {
  speedMult: number;
  carveTurnMult: number;
  powderFloatMult: number;
  spinAgilityMult: number;
  railMagnetBonus: number;
  pumpPopMult: number;
  brakeGripMult: number;
}

/**
 * Computes real physics handling modifiers from the user's custom Board Shape or Ski Shape!
 */
export function computeGearHandling(gear: GearConfig): GearHandlingProfile {
  if (gear.discipline === "snowboard") {
    const b = gear.boardShape;
    const lenNorm = (b.lengthCm - 156) / 14; // -1 (short 142) .. +1.14 (long 172)
    const widthNorm = (b.waistWidthCm - 25.5) / 2.5; // -0.8 .. +1.2
    const rocker = b.rocker; // 0.15 .. 1.0
    const isSwallow = b.tailShape === "swallow";
    const isBlunt = b.tailShape === "blunt";
    const isPin = b.tailShape === "pin";

    return {
      speedMult: 1.0 + lenNorm * 0.09 - rocker * 0.05 + (isPin ? 0.04 : 0),
      carveTurnMult: 1.0 + (1 - rocker) * 0.14 - widthNorm * 0.05 + (isPin ? 0.06 : 0),
      powderFloatMult:
        1.0 + widthNorm * 0.24 + rocker * 0.22 + (b.noseWidthScale - 1.0) * 0.35 + (isSwallow ? 0.24 : 0),
      spinAgilityMult: 1.0 - lenNorm * 0.22 + rocker * 0.16 + (isBlunt ? 0.12 : 0),
      railMagnetBonus: (isBlunt ? 0.28 : 0.1) + Math.max(0, -lenNorm) * 0.22 + rocker * 0.16,
      pumpPopMult: 1.0 + (isSwallow ? 0.14 : 0) + (1 - rocker) * 0.12,
      brakeGripMult: 1.0 + (1 - rocker) * 0.16 + lenNorm * 0.06,
    };
  }

  const sk = gear.skiShape;
  const lenNorm = (sk.lengthCm - 178) / 14;
  const waistNorm = (sk.waistWidthMm - 94) / 24;
  const rocker = sk.rocker;

  return {
    speedMult: 1.0 + lenNorm * 0.09 - waistNorm * 0.05 - rocker * 0.04,
    carveTurnMult: 1.0 - waistNorm * 0.12 + (1 - rocker) * 0.15,
    powderFloatMult: 1.0 + waistNorm * 0.32 + rocker * 0.24,
    spinAgilityMult: 1.0 - lenNorm * 0.2 + rocker * 0.18,
    railMagnetBonus: Math.max(0, -lenNorm) * 0.2 + rocker * 0.18,
    pumpPopMult: 1.0 + (1 - rocker) * 0.1,
    brakeGripMult: 1.0 - waistNorm * 0.08 + (1 - rocker) * 0.15,
  };
}

interface RideStyleParams {
  slopeGravityMult: number;
  maxCruiseMs: number;
  boostMaxBonusMs: number;
  minCruiseMs: number;
  minBrakeMs: number;
  maxHeadingRad: number;
  turnRateMult: number;
  edgeRespMult: number;
  crossSlopeScrub: number; // speed naturally shed by carving across the fall line!
  carveDragMult: number;
  brakeDragMult: number;
  boostKickScale: number;
  boostAccelScale: number;
  boostTurnSnap: number;
  overSpeedThresholdMs: number; // above this while straight-lining -> chatter!
  chatterEnabled: boolean;
  defaultKickMult: number; // per-mode baseline jump kick multiplier (Park = 1.5x!)
}

const RIDE_STYLE_PARAMS: Record<RideStyle, RideStyleParams> = {
  big_mtn: {
    slopeGravityMult: 1.24,
    maxCruiseMs: 29.2, // ~105 km/h fast freeride Big Mountain speed (32.5° face!)
    boostMaxBonusMs: 2.8,
    minCruiseMs: 7.0,
    minBrakeMs: 1.5,
    maxHeadingRad: 2.25, // allows carving all the way back up the hill (up to ~39° uphill!)
    turnRateMult: 1.24,
    edgeRespMult: 1.2,
    crossSlopeScrub: 0.36,
    carveDragMult: 0.2,
    brakeDragMult: 3.4,
    boostKickScale: 0.45,
    boostAccelScale: 0.4,
    boostTurnSnap: 1.2,
    overSpeedThresholdMs: 27.5,
    chatterEnabled: true,
    defaultKickMult: 1.12,
  },
  park: {
    slopeGravityMult: 1.52, // ~1.5x+ stronger acceleration on the 17° groomed park slope!
    maxCruiseMs: 28.5, // ~103 km/h fast slopestyle in-run speed to send big park booters!
    boostMaxBonusMs: 2.8,
    minCruiseMs: 7.5,
    minBrakeMs: 1.8,
    maxHeadingRad: 2.25,
    turnRateMult: 1.22,
    edgeRespMult: 1.26,
    crossSlopeScrub: 0.2,
    carveDragMult: 0.15,
    brakeDragMult: 3.2,
    boostKickScale: 0.5,
    boostAccelScale: 0.45,
    boostTurnSnap: 1.2,
    overSpeedThresholdMs: 99,
    chatterEnabled: false,
    defaultKickMult: 1.5, // 1.5x default Park jump kick!
  },
  arcade: {
    slopeGravityMult: 1.58,
    maxCruiseMs: 31.0, // ~112 km/h high-speed arcade rip with punchy jumps & rails!
    boostMaxBonusMs: 4.5,
    minCruiseMs: 7.4,
    minBrakeMs: 1.6,
    maxHeadingRad: 2.25,
    turnRateMult: 1.08,
    edgeRespMult: 1.06,
    crossSlopeScrub: 0.11,
    carveDragMult: 0.15,
    brakeDragMult: 2.9,
    boostKickScale: 0.85,
    boostAccelScale: 0.85,
    boostTurnSnap: 1.22,
    overSpeedThresholdMs: 99,
    chatterEnabled: false,
    defaultKickMult: 1.38,
  },
};

export function createSnowSimContext(world: MountainWorld): SnowSimContext {
  return {
    world,
    projectiles: [],
    bursts: [],
    nextProjectileId: 1,
    replayFrames: [],
    highlightClips: [],
    replaySnowballs: [],
    replayJerryFreezes: [],
    snowballThrowTimes: [],
    jerryFreezeTimes: [],
    lastReplayRecordT: -1,
    nextHighlightId: 1,
  };
}

const MAX_REPLAY_FRAMES = 5400; // ~3 minutes @ 30 Hz

function recordReplayFrame(s: SnowSimState, ctx: SnowSimContext) {
  if (s.phase !== "riding") return;
  if (ctx.replayFrames.length >= MAX_REPLAY_FRAMES) return;
  if (ctx.lastReplayRecordT >= 0 && s.runTimeSec - ctx.lastReplayRecordT < 1 / 30) return;
  ctx.lastReplayRecordT = s.runTimeSec;
  ctx.replayFrames.push({
    t: s.runTimeSec,
    x: s.x,
    y: s.y,
    z: s.z,
    headingRad: s.headingRad,
    edgeLean: s.edgeLean,
    pitchRad: s.pitchRad,
    rollRad: s.rollRad,
    speedKmh: s.speedKmh,
    speedCheckBlend: s.speedCheckBlend,
    speedCheckDir: s.speedCheckDir,
    isSwitch: s.isSwitch,
    airHeightM: s.airHeightM,
    airSpinRad: s.airSpinRad,
    airPitchTweak: s.airPitchTweak,
    activeGrab: s.activeGrab,
    onRail: s.onRail,
    railTweakYaw: s.railTweakYaw,
    crouchDepth: s.crouchDepth,
    pumpPulse: s.pumpPulse,
    mogulAbsorbPose: s.mogulAbsorbPose,
    sprayIntensity: s.sprayIntensity,
    immunityTimer: s.immunityTimer,
    throwAnimTimer: s.throwAnimTimer,
  });
}

function recordHighlightCandidate(
  ctx: SnowSimContext,
  category: HighlightCategory,
  title: string,
  subtitle: string,
  points: number,
  scoreWeight: number,
  startTime: number,
  peakTime: number,
  endTime: number,
) {
  ctx.highlightClips.push({
    id: ctx.nextHighlightId++,
    category,
    title,
    subtitle,
    points,
    scoreWeight,
    startTime: Math.max(0.15, startTime),
    peakTime: Math.max(0.3, peakTime),
    endTime,
  });
}

/**
 * Builds a single Full-Run Replay clip spanning the entire recorded run from summit to base.
 */
export function buildFullReplayClip(ctx: SnowSimContext): HighlightClip | null {
  const frames = ctx.replayFrames;
  if (frames.length < 15) return null;
  const startTime = frames[0].t;
  const endTime = frames[frames.length - 1].t;
  return {
    id: 0,
    category: "speed",
    title: "🎥 FULL RUN REPLAY",
    subtitle: `${Math.max(1, Math.round(endTime - startTime))}s SUMMIT TO BASE`,
    points: 0,
    scoreWeight: 0,
    startTime,
    peakTime: (startTime + endTime) * 0.5,
    endTime,
  };
}

/**
 * Selects up to 5 non-overlapping highlights with guaranteed variety across Jumps, Rails,
 * Cliff Drops, Snowball Barrages, and Jerry Freezes (especially rewarding snowball sprees
 * & Jerry freezes in Arcade mode!), sorted chronologically down the mountain.
 */
export function buildHighlightReel(
  ctx: SnowSimContext,
  rideStyle: RideStyle = "big_mtn",
): HighlightClip[] {
  const frames = ctx.replayFrames;
  if (frames.length < 15) return [];

  const minT = frames[0].t;
  const maxT = frames[frames.length - 1].t;
  const allCandidates: HighlightClip[] = [...ctx.highlightClips];
  let synthId = ctx.nextHighlightId + 1000;

  // ── 1) Detect High-Volume Snowball Barrages (e.g. 3+ throws in 7s, or 2+ in Arcade!) ──
  const throws = ctx.snowballThrowTimes;
  const freezes = ctx.jerryFreezeTimes;
  const minBarrageThrows = rideStyle === "arcade" ? 2 : 3;
  if (throws.length >= minBarrageThrows) {
    let bestStartIdx = 0;
    let bestEndIdx = 0;
    let bestScore = -1;
    for (let i = 0; i < throws.length; i++) {
      let j = i;
      while (j + 1 < throws.length && throws[j + 1] - throws[i] <= 7.0) {
        j++;
      }
      const count = j - i + 1;
      if (count < minBarrageThrows) continue;
      const winStart = throws[i] - 0.5;
      const winEnd = throws[j] + 1.4;
      const freezesInWin = freezes.filter((ft) => ft >= winStart && ft <= winEnd).length;
      const score = count * 280 + freezesInWin * 520;
      if (score > bestScore) {
        bestScore = score;
        bestStartIdx = i;
        bestEndIdx = j;
      }
    }
    if (bestScore > 0) {
      const tFirst = throws[bestStartIdx];
      const tLast = throws[bestEndIdx];
      const count = bestEndIdx - bestStartIdx + 1;
      const freezesInWin = freezes.filter((ft) => ft >= tFirst - 0.5 && ft <= tLast + 1.5).length;
      const arcadeBonus = rideStyle === "arcade" ? 520 : 240;
      const isFreezeSpree = freezesInWin >= 2;
      allCandidates.push({
        id: synthId++,
        category: isFreezeSpree ? "jerry_freeze" : "snowball",
        title: isFreezeSpree
          ? `🥶 ${freezesInWin}× JERRY DEEP FREEZE!`
          : `❄️ ${count}-BALL SNOWBALL BARRAGE!`,
        subtitle:
          freezesInWin > 0
            ? `${count} SNOWBALLS THROWN · ${freezesInWin} ${freezesInWin === 1 ? "JERRY" : "JERRYS"} FROZEN SOLID`
            : `${count} RAPID-FIRE SNOWBALLS LAUNCHED`,
        points: freezesInWin * 600 + count * 100,
        scoreWeight: 980 + count * 260 + freezesInWin * 520 + arcadeBonus,
        startTime: Math.max(minT, tFirst - 1.15),
        peakTime: (tFirst + tLast) * 0.5 + 0.25,
        endTime: Math.min(maxT, tLast + 1.65),
      });
    }
  }

  // ── 2) Detect Multi-Jerry Freeze Sprees (2+ Jerrys frozen within 8.5s) ──
  if (freezes.length >= 2) {
    let bestI = 0;
    let bestJ = 0;
    let bestCount = 0;
    for (let i = 0; i < freezes.length; i++) {
      let j = i;
      while (j + 1 < freezes.length && freezes[j + 1] - freezes[i] <= 8.5) {
        j++;
      }
      const c = j - i + 1;
      if (c > bestCount) {
        bestCount = c;
        bestI = i;
        bestJ = j;
      }
    }
    if (bestCount >= 2) {
      const tFirst = freezes[bestI];
      const tLast = freezes[bestJ];
      allCandidates.push({
        id: synthId++,
        category: "jerry_freeze",
        title: `🥶 JERRY FREEZE SPREE (${bestCount}×)`,
        subtitle: `${bestCount} JERRYS FROZEN IN ICE · FROST SHIELD`,
        points: bestCount * 600,
        scoreWeight: 1250 + bestCount * 460 + (rideStyle === "arcade" ? 420 : 180),
        startTime: Math.max(minT, tFirst - 1.35),
        peakTime: (tFirst + tLast) * 0.5,
        endTime: Math.min(maxT, tLast + 1.65),
      });
    }
  }

  const clampClip = (cand: HighlightClip): HighlightClip => {
    const startTime = clamp(cand.startTime, minT, Math.max(minT, maxT - 1.2));
    const endTime = clamp(cand.endTime, Math.min(maxT, startTime + 1.4), maxT);
    const peakTime = clamp(
      cand.peakTime,
      startTime + 0.35,
      Math.max(startTime + 0.35, endTime - 0.35),
    );
    return { ...cand, startTime, peakTime, endTime };
  };

  const overlapsExisting = (cand: HighlightClip, list: HighlightClip[]) =>
    list.some(
      (p) =>
        Math.abs(cand.peakTime - p.peakTime) < 2.2 ||
        (cand.startTime < p.endTime - 0.5 && cand.endTime > p.startTime + 0.5),
    );

  const MAX_CLIPS = 5;
  const picked: HighlightClip[] = [];
  const ranked = [...allCandidates].sort((a, b) => b.scoreWeight - a.scoreWeight);

  // ── PASS 1: Guaranteed Variety Across Categories (Jumps, Rails, Snowballs, Jerry Freezes, Cliffs!) ──
  const categoryOrder: HighlightCategory[] =
    rideStyle === "arcade"
      ? ["jerry_freeze", "snowball", "jump", "rail", "cliff"]
      : rideStyle === "park"
        ? ["jump", "rail", "jerry_freeze", "snowball", "cliff"]
        : ["cliff", "jump", "rail", "jerry_freeze", "snowball"];

  for (const cat of categoryOrder) {
    if (picked.length >= MAX_CLIPS) break;
    const bestForCat = ranked.find(
      (cand) => cand.category === cat && !overlapsExisting(cand, picked),
    );
    if (bestForCat) {
      picked.push(clampClip(bestForCat));
    }
  }

  // ── PASS 2: Fill Remaining Slots with Highest-Weighted Non-Overlapping Action ──
  for (const cand of ranked) {
    if (picked.length >= MAX_CLIPS) break;
    if (overlapsExisting(cand, picked)) continue;
    const sameCatCount = picked.filter((p) => p.category === cand.category).length;
    if (sameCatCount >= 2 && ranked.some((o) => o.category !== cand.category && !overlapsExisting(o, picked))) {
      continue;
    }
    picked.push(clampClip(cand));
  }

  // Fallback highlight if rider straightlined without trick callouts: pick their fastest carve section!
  if (picked.length === 0) {
    let bestFrame = frames[Math.floor(frames.length * 0.5)];
    for (let i = 0; i < frames.length; i++) {
      if (frames[i].speedKmh > bestFrame.speedKmh) bestFrame = frames[i];
    }
    const peakTime = bestFrame.t;
    const startTime = clamp(peakTime - 2.0, minT, Math.max(minT, maxT - 2.2));
    const endTime = clamp(peakTime + 2.0, Math.min(maxT, startTime + 2.2), maxT);
    picked.push({
      id: 1,
      category: "speed",
      title: `⚡ TOP SPEED LINE`,
      subtitle: `${Math.round(bestFrame.speedKmh)} KM/H FULL SEND`,
      points: 0,
      scoreWeight: 100,
      startTime,
      peakTime: clamp(peakTime, startTime + 0.4, Math.max(startTime + 0.4, endTime - 0.4)),
      endTime,
    });
  }

  return picked.sort((a, b) => a.startTime - b.startTime);
}

function lerpAngle(a: number, b: number, u: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * u;
}

/**
 * Smoothly interpolates recorded 30 Hz telemetry into SnowSimState for live 3D WebGPU Highlight Replay!
 */
export function sampleReplayStateInto(
  s: SnowSimState,
  frames: ReplayFrame[],
  t: number,
): void {
  if (frames.length === 0) return;

  let lo = 0;
  let hi = frames.length - 1;
  if (t <= frames[0].t) {
    hi = 0;
  } else if (t >= frames[hi].t) {
    lo = hi;
  } else {
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (frames[mid].t <= t) lo = mid;
      else hi = mid;
    }
  }

  const a = frames[lo];
  const b = frames[hi];
  const span = b.t - a.t;
  const u = span > 1e-5 ? clamp((t - a.t) / span, 0, 1) : 0;

  s.phase = "riding";
  s.x = a.x + (b.x - a.x) * u;
  s.y = a.y + (b.y - a.y) * u;
  s.z = a.z + (b.z - a.z) * u;
  s.headingRad = lerpAngle(a.headingRad, b.headingRad, u);
  s.edgeLean = a.edgeLean + (b.edgeLean - a.edgeLean) * u;
  s.pitchRad = a.pitchRad + (b.pitchRad - a.pitchRad) * u;
  s.rollRad = a.rollRad + (b.rollRad - a.rollRad) * u;
  s.speedKmh = a.speedKmh + (b.speedKmh - a.speedKmh) * u;
  s.speedMs = s.speedKmh / 3.6;
  s.speedCheckBlend = a.speedCheckBlend + (b.speedCheckBlend - a.speedCheckBlend) * u;
  s.speedCheckDir = u < 0.5 ? a.speedCheckDir : b.speedCheckDir;
  s.isSwitch = u < 0.5 ? a.isSwitch : b.isSwitch;
  s.airHeightM = a.airHeightM + (b.airHeightM - a.airHeightM) * u;
  // Avoid wrapping jump if a landing resets airSpinRad to 0 between frames
  s.airSpinRad = Math.abs(b.airSpinRad - a.airSpinRad) > 2.2 ? (u < 0.5 ? a.airSpinRad : b.airSpinRad) : a.airSpinRad + (b.airSpinRad - a.airSpinRad) * u;
  s.airPitchTweak = Math.abs(b.airPitchTweak - a.airPitchTweak) > 2.2 ? (u < 0.5 ? a.airPitchTweak : b.airPitchTweak) : a.airPitchTweak + (b.airPitchTweak - a.airPitchTweak) * u;
  s.activeGrab = u < 0.5 ? a.activeGrab : b.activeGrab;
  s.onRail = u < 0.5 ? a.onRail : b.onRail;
  s.railTweakYaw = Math.abs(b.railTweakYaw - a.railTweakYaw) > 2.2 ? (u < 0.5 ? a.railTweakYaw : b.railTweakYaw) : a.railTweakYaw + (b.railTweakYaw - a.railTweakYaw) * u;
  s.crouchDepth = a.crouchDepth + (b.crouchDepth - a.crouchDepth) * u;
  s.pumpPulse = a.pumpPulse + (b.pumpPulse - a.pumpPulse) * u;
  s.mogulAbsorbPose = a.mogulAbsorbPose + (b.mogulAbsorbPose - a.mogulAbsorbPose) * u;
  s.sprayIntensity = a.sprayIntensity + (b.sprayIntensity - a.sprayIntensity) * u;
  s.immunityTimer = a.immunityTimer + (b.immunityTimer - a.immunityTimer) * u;
  s.polePlantTimer = 0;
  s.throwAnimTimer = a.throwAnimTimer + (b.throwAnimTimer - a.throwAnimTimer) * u;
  s.wipeoutTimer = 0;
  s.bumpChatter = 0;
  s.overSpeedChatter = 0;
  s.ridingAnimalKind = "none";
  s.ridingAnimalId = -1;
  s.ridingAnimalTimer = 0;
  s.porcupineRescue.active = false;
  s.porcupineRescue.phase = "idle";
}

/**
 * Reconstructs flying snowballs, frost impact bursts, and Jerry freeze states at exact replay timestamp `t`
 * so snowball barrages and frozen Jerrys play back faithfully at any scrubbed time or slow-mo speed!
 */
export function applyReplayEntitiesAtTime(
  ctx: SnowSimContext,
  config: MountainConfig,
  t: number,
): void {
  setActiveTerrainShape(ctx.world.terrainShape);
  setActiveCreeks(ctx.world.creeks);
  // 1) Reconstruct flying snowballs & their impact frost bursts
  ctx.projectiles.length = 0;
  ctx.bursts.length = 0;
  const gSnow = GRAVITY * 0.42;

  for (let i = 0; i < ctx.replaySnowballs.length; i++) {
    const rec = ctx.replaySnowballs[i];
    if (t >= rec.spawnTime && t <= rec.endTime) {
      const dt = t - rec.spawnTime;
      ctx.projectiles.push({
        id: rec.id,
        active: true,
        x: rec.x0 + rec.vx * dt,
        y: rec.y0 + rec.vy * dt - 0.5 * gSnow * dt * dt,
        z: rec.z0 + rec.vz * dt,
        vx: rec.vx,
        vy: rec.vy - gSnow * dt,
        vz: rec.vz,
        life: Math.max(0.05, rec.endTime - t),
      });
    }
    if (
      rec.hitX !== undefined &&
      rec.hitY !== undefined &&
      rec.hitZ !== undefined &&
      t >= rec.endTime &&
      t <= rec.endTime + 0.72
    ) {
      ctx.bursts.push({
        x: rec.hitX,
        y: rec.hitY,
        z: rec.hitZ,
        age: t - rec.endTime,
        color: rec.hitColor ?? "#7dd3fc",
        intensity: 1.55,
      });
    }
  }

  // 2) Reconstruct frozen Jerry trajectories (skiing smoothly before hit -> frozen ice-block tumble on impact!)
  for (let i = 0; i < ctx.replayJerryFreezes.length; i++) {
    const ev = ctx.replayJerryFreezes[i];
    const j = ctx.world.jerrys.find((jr) => jr.id === ev.jerryId);
    if (!j) continue;

    if (t < ev.hitTime) {
      // Extrapolate Jerry cleanly uphill/pre-impact so you watch them weave right into your snowball!
      const dtBefore = clamp(ev.hitTime - t, 0, 5.0);
      j.bonked = false;
      j.bonkTimer = 0;
      j.grabbedByBearId = -1;
      j.x = ev.hitX - ev.preVx * dtBefore;
      j.z = ev.hitZ - ev.preVz * dtBefore;
      j.y = sampleMountainHeight(j.x, j.z, config, ctx.world.kickers, ctx.world.cliffBands);
      j.headingRad = ev.headingRad;
    } else {
      const dtAfter = t - ev.hitTime;
      j.bonked = true;
      j.grabbedByBearId = -1;
      j.bonkTimer = Math.max(0, 2.6 - dtAfter);
      if (dtAfter < 2.6) {
        const gBonk = GRAVITY * 1.15;
        j.x = ev.hitX + ev.bonkVx * dtAfter;
        j.z = ev.hitZ + ev.bonkVz * dtAfter;
        const groundY = sampleMountainHeight(j.x, j.z, config, ctx.world.kickers, ctx.world.cliffBands);
        j.y = Math.max(groundY, ev.hitY + ev.bonkVy * dtAfter - 0.5 * gBonk * dtAfter * dtAfter);
      }
    }
  }
}

export function createInitialSnowState(
  config: MountainConfig,
  discipline: Discipline,
  world: MountainWorld,
  bestScore = 0,
  rideStyle: RideStyle = "big_mtn",
): SnowSimState {
  setActiveTerrainShape(world.terrainShape);
  setActiveCreeks(world.creeks);
  const startX = LIFT_X;
  const startZ = SUMMIT_LIFT_Z - 4;
  const startY = sampleMountainHeight(startX, startZ, config, world.kickers, world.cliffBands);

  return {
    phase: "lift_unload",
    discipline,
    x: startX,
    y: startY,
    z: startZ,
    vx: -1.8,
    vz: -6.5,
    headingRad: -0.28,
    edgeLean: 0,
    pitchRad: -0.08,
    rollRad: 0,
    speedMs: 6.7,
    speedKmh: 24.1,

    speedCheckBlend: 0,
    speedCheckDir: 1,

    isSwitch: false,
    switchLaunch: false,

    airHeightM: 0,
    airVy: 0,
    airSpinRad: 0,
    airSpinTotalRad: 0,
    airPitchTweak: 0,
    airPeakHeightM: 0,
    airCooldown: 0,
    wasAirborne: false,
    activeGrab: "none",
    grabHoldSec: 0,
    grabNameEarned: "",
    lipPopBufferSec: 0,
    lipAlignment: 1,
    onJumpRamp: false,
    activeLaunchKickerId: -1,
    lastLaunchQuality: "none",
    sweetSpotsLanded: 0,

    onRail: false,
    activeRailId: -1,
    railTweakYaw: 0,
    railGrindSec: 0,
    railGrindPts: 0,
    railCooldown: 0,
    railVx: 0,
    lastRailId: -1,
    lastRailExitTimer: 0,
    railTransferCombo: 0,

    ridingAnimalKind: "none",
    ridingAnimalId: -1,
    ridingAnimalTimer: 0,
    porcupineCharges: 0,
    porcupineNextMilestonePts: rideStyle === "arcade" ? 2500 : 4000,
    porcupineRescue: {
      active: false,
      phase: "idle",
      x: 0,
      y: 0,
      z: 0,
      headingRad: 0,
      timer: 0,
      duration: 13,
      treadPhase: 0,
    },

    liftPhase: 0,
    cliffCamHoldTimer: 0,

    liftProgress: 0,
    liftChairIndex: 0,
    caughtBaseLift: false,

    polePlantTimer: 0,
    polePlantSide: 1,
    polePlantWindowSec: 0,
    polePlantPreBufferSec: 0,
    polePlantReady: false,
    polePlantQuality: "none",
    polePlantPos: [startX, startY, startZ],

    crouchDepth: 0,
    crouchCharge: 0,
    pumpPulse: 0,
    onRollerBoostZone: false,

    boostTimer: 0,
    boostStrength: 0,
    flowStreak: 0,
    bestStreak: 0,
    flowDecayTimer: 0,
    lastTurnSign: 0,
    carveHoldSec: 0,
    gateCombo: 0,

    snowballs: 2,
    maxSnowballs: 6,
    snowballChargePts: 0,
    immunityTimer: 0,
    immunityDuration: 4.0,
    throwAnimTimer: 0,

    wipeoutTimer: 0,
    wipeoutDuration: 1.45,
    wipeoutCause: "none",
    crashes: 0,

    rideStyle,
    overSpeedChatter: 0,
    carvePeakHeading: 0,
    shapedTurns: 0,
    chutesThreaded: 0,
    lineControlState: "controlled",
    chuteExitCheckTimer: 0,
    airLaunchY: startY,
    inCliffDrop: false,
    cliffsDropped: 0,
    biggestCliffM: 0,

    mogulGroove: 0,
    bumpChatter: 0,
    mogulAbsorbPose: 0,
    inMogulGroove: false,
    mogulGrooveSec: 0,

    bearThreat: 0,
    nearestBearDistM: 999,

    runTimeSec: 0,
    verticalDropM: 0,
    progressPct: 0,
    maxSpeedKmh: 0,
    runScore: 0,
    bestScore,
    perfectBoosts: 0,
    gatesCleared: 0,
    railsGrinded: 0,
    grabsLanded: 0,
    jerrysBonked: 0,
    jerrysDodged: 0,
    treesThreaded: 0,
    bearsEvaded: 0,
    bearsFrozen: 0,
    jerrysRescued: 0,
    animalsRidden: 0,
    liftJerrysKnocked: 0,
    railTransfers: 0,
    creekLogsGrinded: 0,
    airsLanded: 0,
    sprayIntensity: 0,

    banner: "🚡 UNLOADING SUMMIT CHAIRLIFT — TIPS UP!",
    bannerTone: "lift",
    bannerTimer: 2.2,
    feedbackNote:
      discipline === "ski"
        ? "←/→ Carve · ↓ Speed Check · SPACE Pole Plant (Grab in Air) · A Jump · F Snowball"
        : "←/→ Carve · ↓ Speed Check · SPACE Crouch Pump (Grab in Air) · A Jump · F Snowball",

    lastSpacePressCount: 0,
    lastSpaceReleaseCount: 0,
    lastSnowballTriggerCount: 0,
    lastJumpTriggerCount: 0,
    lastPorcupineTriggerCount: 0,

    lastCompletedRunId: 0,
    lastCompletedRun: null,
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function expDamp(lambda: number, dt: number): number {
  return 1 - Math.exp(-lambda * dt);
}

function setBanner(
  s: SnowSimState,
  text: string,
  tone: SnowSimState["bannerTone"],
  duration = 1.6,
  note?: string,
) {
  s.banner = text;
  s.bannerTone = tone;
  s.bannerTimer = duration;
  if (note !== undefined) s.feedbackNote = note;
}

function awardPoints(s: SnowSimState, pts: number, chargeSnowball = true) {
  const whole = Math.round(pts);
  s.runScore += whole;
  if (s.runScore > s.bestScore) s.bestScore = s.runScore;
  if (chargeSnowball) {
    s.snowballChargePts += whole;
    while (s.snowballChargePts >= SNOWBALL_MILESTONE_PTS) {
      s.snowballChargePts -= SNOWBALL_MILESTONE_PTS;
      if (s.snowballs < s.maxSnowballs) {
        s.snowballs += 1;
        setBanner(s, `❄️ +1 SNOWBALL EARNED! (${s.snowballs} READY)`, "power", 1.7);
      }
    }
  }
  if (s.phase === "riding") {
    while (s.runScore >= s.porcupineNextMilestonePts) {
      s.porcupineCharges += 1;
      s.porcupineNextMilestonePts += s.rideStyle === "arcade" ? 3000 : 4500;
      setBanner(s, "🦔 PORCUPINE SNOWMOBILE READY! Press [P]!", "power", 2.0);
    }
  }
}

function dismountRiddenAnimal(
  s: SnowSimState,
  ctx: SnowSimContext,
  popJump: boolean,
  config: MountainConfig,
) {
  if (s.ridingAnimalKind === "bear") {
    const bear = ctx.world.bears.find((b) => b.id === s.ridingAnimalId);
    if (bear) {
      bear.state = "stunned";
      bear.stateTimer = 2.0;
      bear.riddenTimer = 0;
    }
  } else if (s.ridingAnimalKind === "moose") {
    const moose = ctx.world.moose.find((m) => m.id === s.ridingAnimalId);
    if (moose) {
      moose.state = "stunned";
      moose.stateTimer = 2.0;
      moose.riddenTimer = 0;
    }
  }

  s.ridingAnimalKind = "none";
  s.ridingAnimalId = -1;
  s.ridingAnimalTimer = 0;
  s.immunityTimer = Math.max(s.immunityTimer, 1.35);
  s.immunityDuration = Math.max(s.immunityDuration, 1.35);

  const groundY = sampleMountainHeight(s.x, s.z, config, ctx.world.kickers, ctx.world.cliffBands);
  s.y = groundY;
  if (popJump) {
    s.airVy = 7.8;
    s.airHeightM = 1.25;
    s.airPeakHeightM = 1.25;
    s.airLaunchY = groundY + 1.25;
    s.wasAirborne = true;
    s.inCliffDrop = false;
    s.activeLaunchKickerId = -1;
    s.airSpinRad = 0;
    s.airSpinTotalRad = 0;
    s.airPitchTweak = 0;
    s.airCooldown = 0.35;
    s.crouchCharge = 0;
    spawnBurst(ctx, s.x, groundY + 1.0, s.z, "#facc15", 1.35);
    setBanner(s, "🚀 DISMOUNT POP! ←/→ SPIN · ↑/↓ FLIP!", "boost", 1.45);
  } else {
    s.airVy = 2.6;
    s.airHeightM = 0.55;
    s.airPeakHeightM = 0.55;
    s.airLaunchY = groundY + 0.55;
    s.wasAirborne = true;
    s.inCliffDrop = false;
    s.activeLaunchKickerId = -1;
    s.airCooldown = 0.35;
    spawnBurst(ctx, s.x, groundY + 0.6, s.z, "#e0f2fe", 1.0);
  }
}

function triggerPorcupineRescue(
  s: SnowSimState,
  ctx: SnowSimContext,
  config: MountainConfig,
  autoSaved = false,
) {
  if (s.porcupineCharges <= 0 || s.porcupineRescue.active) return;
  s.porcupineCharges -= 1;

  if (s.ridingAnimalKind !== "none") {
    dismountRiddenAnimal(s, ctx, false, config);
  }
  s.onRail = false;
  s.activeRailId = -1;

  const spawnX = clamp(s.x + 14, -TRAIL_HALF_WIDTH + 2, TRAIL_HALF_WIDTH - 2);
  const spawnZ = s.z + 5;
  const spawnY = sampleMountainHeight(spawnX, spawnZ, config, ctx.world.kickers, ctx.world.cliffBands);
  s.porcupineRescue = {
    active: true,
    phase: "approaching",
    x: spawnX,
    y: spawnY,
    z: spawnZ,
    headingRad: Math.atan2(s.x - spawnX, -(s.z - spawnZ)),
    timer: 0.55,
    duration: 13.0,
    treadPhase: 0,
  };
  s.immunityTimer = Math.max(s.immunityTimer, 1.5);
  s.immunityDuration = Math.max(s.immunityDuration, 1.5);
  spawnBurst(ctx, spawnX, spawnY + 0.9, spawnZ, "#fde047", 1.4);
  setBanner(
    s,
    autoSaved
      ? "🦔 PORCUPINE RESCUE! SAVED FROM THE BEAR! HOP ON!"
      : "🦔 PORCUPINES INCOMING! HOP ON!",
    "power",
    2.1,
  );
}

function resolveWildlifeObstacleCollision(
  entity: { x: number; z: number; vx?: number; vz?: number },
  radius: number,
  world: MountainWorld,
): void {
  // 1. Solid Granite Rocks — push out along minimum penetration axis & deflect velocity
  for (let i = 0; i < world.rocks.length; i++) {
    const rk = world.rocks[i];
    const padX = rk.rx + radius;
    const padZ = rk.rz + radius;
    const dx = entity.x - rk.x;
    if (Math.abs(dx) >= padX) continue;
    const dz = entity.z - rk.z;
    if (Math.abs(dz) >= padZ) continue;

    const penX = padX - Math.abs(dx);
    const penZ = padZ - Math.abs(dz);
    if (penX <= penZ) {
      const dirX = dx >= 0 ? 1 : -1;
      entity.x = rk.x + dirX * (padX + 0.05);
      if (entity.vx !== undefined && entity.vx * dirX < 0) {
        entity.vx = dirX * Math.abs(entity.vx) * 0.65;
      }
    } else {
      const dirZ = dz >= 0 ? 1 : -1;
      entity.z = rk.z + dirZ * (padZ + 0.05);
      if (entity.vz !== undefined && entity.vz * dirZ < 0) {
        entity.vz = dirZ * Math.abs(entity.vz) * 0.65;
      }
    }
  }

  // 2. Park Rails & Fallen Logs — push cleanly sideways off the rail!
  for (let i = 0; i < world.rails.length; i++) {
    const r = world.rails[i];
    if (entity.z <= r.zStart + 0.8 && entity.z >= r.zEnd - 0.8) {
      const dx = entity.x - r.x;
      const minSep = 1.15 + radius;
      if (Math.abs(dx) < minSep) {
        const dirX = dx >= 0 ? 1 : -1;
        entity.x = r.x + dirX * (minSep + 0.04);
        if (entity.vx !== undefined && entity.vx * dirX < 0) {
          entity.vx = dirX * Math.abs(entity.vx) * 0.6;
        }
      }
    }
  }

  // 3. Keep wildlife clear of deep creek canyon water!
  for (let i = 0; i < world.creeks.length; i++) {
    const c = world.creeks[i];
    const dz = entity.z - c.zCenter;
    const safeHalfZ = c.widthZ * 0.48 + radius * 0.4;
    if (Math.abs(dz) < safeHalfZ) {
      const dirZ = dz >= 0 ? 1 : -1;
      entity.z = c.zCenter + dirZ * (safeHalfZ + 0.06);
      if (entity.vz !== undefined && entity.vz * dirZ < 0) {
        entity.vz = dirZ * Math.abs(entity.vz) * 0.5;
      }
    }
  }
}

function spawnBurst(
  ctx: SnowSimContext,
  x: number,
  y: number,
  z: number,
  color: string,
  intensity = 1.0,
) {
  ctx.bursts.push({ x, y, z, color, intensity, age: 0 });
  if (ctx.bursts.length > 28) ctx.bursts.shift();
}

const GRAB_LABELS: Record<GrabType, string> = {
  none: "",
  indy: "INDY GRAB",
  method: "METHOD AIR",
  melon: "MELON GRAB",
  tail: "TAIL GRAB",
  mute: "MUTE GRAB",
  japan: "JAPAN AIR",
  iron_cross: "IRON CROSS",
};

function selectGrabType(discipline: Discipline, input: ControlInput): GrabType {
  if (discipline === "snowboard") {
    if (input.left || input.right) return "method";
    if (input.down) return "tail";
    if (input.up) return "melon";
    return "indy";
  }
  if (input.left || input.right) return "japan";
  if (input.down) return "tail";
  if (input.up) return "mute";
  return "iron_cross";
}

function launchSnowball(s: SnowSimState, ctx: SnowSimContext, config: MountainConfig) {
  if (s.snowballs <= 0) {
    setBanner(s, "❄️ NO SNOWBALLS — GRAB ORBS OR CHAIN BOOSTS!", "neutral", 1.3);
    return;
  }

  s.snowballs -= 1;
  s.throwAnimTimer = 0.34;
  s.immunityTimer = Math.max(s.immunityTimer, 1.05);
  s.immunityDuration = Math.max(s.immunityDuration, 1.05);

  // Fire in the EXACT direction the rider is visually facing (including uphill turns, Switch stance, air spins & rails!)
  const railYaw = s.onRail ? s.railTweakYaw : 0;
  const switchYaw = s.isSwitch ? Math.PI : 0;
  const visualYaw = -s.headingRad - s.airSpinRad - railYaw + switchYaw;
  const fwdX = -Math.sin(visualYaw);
  const fwdZ = -Math.cos(visualYaw);

  // Account for rider velocity component along throw direction so uphill/Switch throws still fly fast!
  const speedAlongThrow = Math.max(0, s.vx * fwdX + s.vz * fwdZ);
  const launchSpeed = Math.max(30, speedAlongThrow + 26);

  // Pitch throw slightly along the terrain slope in the facing direction so uphill shots climb the hill!
  const hereY = sampleMountainHeight(s.x, s.z, config, ctx.world.kickers, ctx.world.cliffBands);
  const aheadY = sampleMountainHeight(
    s.x + fwdX * 4.0,
    s.z + fwdZ * 4.0,
    config,
    ctx.world.kickers,
    ctx.world.cliffBands,
  );
  const slopeRatio = clamp((aheadY - hereY) / 4.0, -0.55, 0.72);

  let vx = fwdX * launchSpeed;
  let vz = fwdZ * launchSpeed;
  let vy = slopeRatio * launchSpeed + 2.6;

  let bestDist = 54;
  let targetX: number | null = null;
  let targetY: number | null = null;
  let targetZ: number | null = null;
  let targetIsLiftJerry = false;

  for (const j of ctx.world.jerrys) {
    if (j.bonked || j.grabbedByBearId >= 0) continue;
    const dx = j.x - s.x;
    const dz = j.z - s.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.0 || dist > bestDist) continue;
    const dot = (dx * fwdX + dz * fwdZ) / dist;
    if (dot > 0.8) {
      bestDist = dist;
      const tFlight = dist / launchSpeed;
      targetX = j.x + j.vx * tFlight * 0.75;
      targetY = j.y + 1.1;
      targetZ = j.z + j.vz * tFlight * 0.75;
      targetIsLiftJerry = false;
    }
  }
  for (const b of ctx.world.bears) {
    if (b.state === "frozen" || b.state === "disappeared" || b.state === "ridden") continue;
    const dx = b.x - s.x;
    const dz = b.z - s.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.2 || dist > bestDist) continue;
    const dot = (dx * fwdX + dz * fwdZ) / dist;
    const minDot = b.grabbedJerryId >= 0 ? 0.72 : 0.8;
    if (dot > minDot) {
      bestDist = dist;
      const tFlight = dist / launchSpeed;
      targetX = b.x + b.vx * tFlight * 0.65;
      targetY = b.y + 1.2;
      targetZ = b.z + b.vz * tFlight * 0.65;
      targetIsLiftJerry = false;
    }
  }

  for (const m of ctx.world.moose) {
    if (m.state === "stunned" || m.state === "ridden") continue;
    const dx = m.x - s.x;
    const dz = m.z - s.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.2 || dist > bestDist) continue;
    const dot = (dx * fwdX + dz * fwdZ) / dist;
    if (dot > 0.8) {
      bestDist = dist;
      const tFlight = dist / launchSpeed;
      targetX = m.x + m.vx * tFlight * 0.6;
      targetY = m.y + 1.5;
      targetZ = m.z + m.vz * tFlight * 0.6;
      targetIsLiftJerry = false;
    }
  }

  // Helpful upward aim-assist for Arcade Chairlift Jerrys within 34m!
  if (s.rideStyle === "arcade" && ctx.world.liftJerrys.length > 0) {
    let bestLiftDist = targetX === null ? 34 : Math.min(34, bestDist);
    const chairUphillSpeedZ = (SUMMIT_LIFT_Z - BASE_LIFT_Z) * 0.0085;
    for (const lj of ctx.world.liftJerrys) {
      if (lj.state !== "riding") continue;
      const dx = lj.x - s.x;
      const dz = lj.z - s.z;
      const horizDist = Math.hypot(dx, dz);
      if (horizDist < 1.5 || horizDist > bestLiftDist) continue;
      const dot = (dx * fwdX + dz * fwdZ) / horizDist;
      if (dot > 0.36) {
        bestLiftDist = horizDist;
        const d3Approx = Math.hypot(dx, lj.y + 0.85 - (s.y + s.airHeightM + 1.35), dz);
        const tFlight = d3Approx / launchSpeed;
        targetX = lj.x;
        targetY = lj.y + 0.85;
        targetZ = lj.z + chairUphillSpeedZ * tFlight * 0.85;
        targetIsLiftJerry = true;
      }
    }
  }

  if (targetX !== null && targetY !== null && targetZ !== null) {
    const dx = targetX - s.x;
    const dy = targetY - (s.y + s.airHeightM + 1.35);
    const dz = targetZ - s.z;
    const d3 = Math.max(0.01, Math.hypot(dx, dy, dz));
    const tFlight = d3 / launchSpeed;
    vx = (dx / d3) * launchSpeed;
    vy = targetIsLiftJerry
      ? dy / Math.max(0.08, tFlight) + 0.5 * (GRAVITY * 0.42) * tFlight
      : (dy / d3) * launchSpeed + 1.8;
    vz = (dz / d3) * launchSpeed;
  }

  const projId = ctx.nextProjectileId++;
  const spawnX = s.x + fwdX * 0.85;
  const spawnY = s.y + s.airHeightM + 1.35;
  const spawnZ = s.z + fwdZ * 0.85;
  ctx.projectiles.push({
    id: projId,
    active: true,
    x: spawnX,
    y: spawnY,
    z: spawnZ,
    vx,
    vy,
    vz,
    life: 2.1,
  });
  ctx.replaySnowballs.push({
    id: projId,
    spawnTime: s.runTimeSec,
    endTime: s.runTimeSec + 2.1,
    x0: spawnX,
    y0: spawnY,
    z0: spawnZ,
    vx,
    vy,
    vz,
  });
  ctx.snowballThrowTimes.push(s.runTimeSec);

  setBanner(s, `❄️ SNOWBALL LAUNCHED! (${s.snowballs} LEFT)`, "power", 0.95);
}

function finalizeRun(
  s: SnowSimState,
  config: MountainConfig,
  caughtLift: boolean,
): RunScoreBreakdown {
  if (caughtLift) {
    s.caughtBaseLift = true;
    awardPoints(s, 1500, false);
  }
  // Faster descent earns a clear Speed Time Bonus (52s = max bonus, 108s+ = 0)
  const timeNorm = clamp((108 - s.runTimeSec) / (108 - 52), 0, 1);
  const timeBonus = Math.round(timeNorm * 1400);
  awardPoints(s, timeBonus, false);

  // Judges' Rating (0.0 – 10.0):
  //   • Base: 2.2
  //   • Points (up to 3.5, scales smoothly up to 29,000 pts)
  //   • Freestyle Tricks & Features (up to 2.8 — rewards grabs, rails/logs, cliffs, sweet spots, chutes & gates)
  //   • Fast Run Time (up to 1.8 — 52s = 1.8, 80s = 0.9, 108s+ = 0)
  //   • Base Chairlift Finish: +0.3
  //   • Crash Deductions: -0.44 for each of first 4 crashes, -0.22 per extra crash (capped at -3.4)
  const pointsScore = Math.min(3.5, (s.runScore / 29000) * 3.5);
  const trickScore = Math.min(
    2.8,
    s.airsLanded * 0.08 +
      s.grabsLanded * 0.22 +
      s.railsGrinded * 0.3 +
      s.cliffsDropped * 0.42 +
      s.sweetSpotsLanded * 0.34 +
      s.chutesThreaded * 0.25 +
      s.gatesCleared * 0.12 +
      s.jerrysBonked * 0.14,
  );
  const speedTimeScore = timeNorm * 1.8;
  const liftFinishBonus = caughtLift ? 0.3 : 0;
  const crashDeduction = Math.min(
    3.4,
    Math.min(4, s.crashes) * 0.44 + Math.max(0, s.crashes - 4) * 0.22,
  );

  const rawJudge = 2.2 + pointsScore + trickScore + speedTimeScore + liftFinishBonus - crashDeduction;
  const judgeRating = Number(clamp(rawJudge, 1.0, 10.0).toFixed(1));

  let highlight = "Clean Alpine Run!";
  if (s.cliffsDropped >= 2 && s.chutesThreaded >= 2) {
    highlight = `🦅 Big Mountain Legend — ${s.cliffsDropped} Cliff Drops & ${s.chutesThreaded} Couloirs!`;
  } else if (s.cliffsDropped >= 2) {
    highlight = `🦅 Big Cliff Sender — Dropped ${s.cliffsDropped} Cliffs!`;
  } else if (s.chutesThreaded >= 3) {
    highlight = `🪨 Couloir Master — Straightlined ${s.chutesThreaded} Steep Chutes!`;
  } else if (s.grabsLanded >= 2) {
    highlight = `🏔️ Big-Air Style — Stomped ${s.grabsLanded} Grab Tricks!`;
  } else if (s.railsGrinded >= 2) {
    highlight = `🛹 Terrain Park Boss — Grinded ${s.railsGrinded} Rails!`;
  } else if (s.gatesCleared >= 5) {
    highlight = `🏁 GS Race Precision — Threaded ${s.gatesCleared} Slalom Gates!`;
  } else if (caughtLift) {
    highlight = "🚡 Threaded the Base Lift Entrance (+1,500)!";
  }

  const breakdown: RunScoreBreakdown = {
    runNumber: 1,
    discipline: s.discipline,
    presetId: config.preset,
    totalPoints: Math.round(s.runScore),
    judgeRating,
    runTimeSec: Number(s.runTimeSec.toFixed(1)),
    verticalDropM: Math.round(s.verticalDropM),
    maxSpeedKmh: Math.round(s.maxSpeedKmh),
    perfectBoosts: s.perfectBoosts,
    bestStreak: s.bestStreak,
    gatesCleared: s.gatesCleared,
    chutesThreaded: s.chutesThreaded,
    cliffsDropped: s.cliffsDropped,
    biggestCliffM: Number(s.biggestCliffM.toFixed(1)),
    shapedTurns: s.shapedTurns,
    railsGrinded: s.railsGrinded,
    grabsLanded: s.grabsLanded,
    jerrysBonked: s.jerrysBonked,
    jerrysDodged: s.jerrysDodged,
    treesThreaded: s.treesThreaded,
    bearsEvaded: s.bearsEvaded,
    airsLanded: s.airsLanded,
    crashes: s.crashes,
    caughtBaseLift: caughtLift,
    highlight,
  };

  s.lastCompletedRun = breakdown;
  s.lastCompletedRunId += 1;
  return breakdown;
}

export function stepSnowPhysics(
  s: SnowSimState,
  input: ControlInput,
  dt: number,
  simTime: number,
  config: MountainConfig,
  gear: GearConfig,
  difficulty: Difficulty,
  ctx: SnowSimContext,
  rideStyle: RideStyle = "big_mtn",
  invertSteerForUpwardCam = false,
): SnowSimState {
  s.discipline = gear.discipline;
  s.rideStyle = rideStyle;
  setActiveTerrainShape(ctx.world.terrainShape);
  setActiveCreeks(ctx.world.creeks);
  const styleP = RIDE_STYLE_PARAMS[rideStyle];
  const handling = computeGearHandling(gear);

  // Consume input edges cleanly
  const spacePressed = input.spacePressCount > s.lastSpacePressCount;
  const spaceReleased = input.spaceReleaseCount > s.lastSpaceReleaseCount;
  const snowballTriggered = input.snowballTriggerCount > s.lastSnowballTriggerCount;
  const jumpTriggered = input.jumpTriggerCount > s.lastJumpTriggerCount;
  const porcupineTriggered = input.porcupineTriggerCount > s.lastPorcupineTriggerCount;
  s.lastSpacePressCount = input.spacePressCount;
  s.lastSpaceReleaseCount = input.spaceReleaseCount;
  s.lastSnowballTriggerCount = input.snowballTriggerCount;
  s.lastJumpTriggerCount = input.jumpTriggerCount;
  s.lastPorcupineTriggerCount = input.porcupineTriggerCount;

  // Tick timers
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt);
  if (s.polePlantTimer > 0) s.polePlantTimer = Math.max(0, s.polePlantTimer - dt);
  if (s.polePlantWindowSec > 0) s.polePlantWindowSec = Math.max(0, s.polePlantWindowSec - dt);
  if (s.polePlantPreBufferSec > 0) s.polePlantPreBufferSec = Math.max(0, s.polePlantPreBufferSec - dt);
  if (s.pumpPulse > 0) s.pumpPulse = Math.max(0, s.pumpPulse - dt * 2.2);
  if (s.boostTimer > 0) s.boostTimer = Math.max(0, s.boostTimer - dt);
  if (s.immunityTimer > 0) s.immunityTimer = Math.max(0, s.immunityTimer - dt);
  if (s.throwAnimTimer > 0) s.throwAnimTimer = Math.max(0, s.throwAnimTimer - dt);
  if (s.airCooldown > 0) s.airCooldown = Math.max(0, s.airCooldown - dt);
  if (s.railCooldown > 0) s.railCooldown = Math.max(0, s.railCooldown - dt);
  if (s.lastRailExitTimer > 0) s.lastRailExitTimer = Math.max(0, s.lastRailExitTimer - dt);
  if (s.lastRailExitTimer <= 0 && !s.onRail) s.railTransferCombo = 0;
  if (s.lipPopBufferSec > 0) s.lipPopBufferSec = Math.max(0, s.lipPopBufferSec - dt);
  if (s.chuteExitCheckTimer > 0) s.chuteExitCheckTimer = Math.max(0, s.chuteExitCheckTimer - dt);
  if (s.flowDecayTimer > 0) {
    s.flowDecayTimer = Math.max(0, s.flowDecayTimer - dt);
    if (s.flowDecayTimer === 0) s.flowStreak = 0;
  }

  for (let i = ctx.bursts.length - 1; i >= 0; i--) {
    ctx.bursts[i].age += dt;
    if (ctx.bursts[i].age > 0.9) ctx.bursts.splice(i, 1);
  }

  // ── 1. SUMMIT CHAIRLIFT UNLOAD PHASE ────────────────────────────────────
  if (s.phase === "lift_unload") {
    const accelRate = input.up || spacePressed ? 1.45 : 0.62;
    s.liftProgress = Math.min(1, s.liftProgress + dt * accelRate);
    const t = s.liftProgress;
    const ease = t * t * (3 - 2 * t);

    s.z = 20 - ease * 19;
    s.x = LIFT_X - ease * 6.5;
    s.y = sampleMountainHeight(s.x, s.z, config, ctx.world.kickers, ctx.world.cliffBands);
    s.headingRad = -0.34 * ease;
    s.speedMs = 6.5 + ease * 4.5;
    s.speedKmh = s.speedMs * 3.6;
    s.vx = Math.sin(s.headingRad) * s.speedMs;
    s.vz = -Math.cos(s.headingRad) * s.speedMs;
    s.edgeLean = -0.15 * Math.sin(t * Math.PI);
    s.rollRad = s.edgeLean * 0.25;
    s.pitchRad = -0.12;
    s.sprayIntensity = 0.15;

    if (s.liftProgress >= 1) {
      s.phase = "riding";
      const isBigMtn = rideStyle === "big_mtn";
      const isPark = rideStyle === "park";
      const isMogulRun = (config.mogulIntensity ?? 0) >= 0.5;
      setBanner(
        s,
        isPark
          ? "🛹 SLOPESTYLE PARK! HOLD [SPACE] TO TUCK & RELEASE AT LIP · HIT RAILS!"
          : isBigMtn
            ? "🏔️ BIG MOUNTAIN! HOLD [SPACE] TO TUCK · RELEASE TO POP OVER CLIFFS!"
            : isMogulRun
              ? "⛰️ MOGUL BUMPS! CARVE TROUGHS & HOLD [SPACE] TO ABSORB CRESTS!"
              : "⚡ ARCADE RUN! CARVE GATES, RAILS & HOLD/RELEASE [SPACE] TO JUMP!",
        "boost",
        2.5,
      );
    }
    return s;
  }

  // ── 2. BASE CHAIRLIFT LOAD / RIDE-UP PHASE ──────────────────────────────
  if (s.phase === "lift_load") {
    s.isSwitch = false;
    s.liftProgress = Math.min(1, s.liftProgress + dt * 0.34);
    const t = s.liftProgress;
    const boardX = LIFT_X + 1.65; // right under the uphill haul cable!
    const boardZ = BASE_LIFT_Z + 4.8; // cleanly IN FRONT of the terminal concrete pillar!
    const spanZ = SUMMIT_LIFT_Z - BASE_LIFT_Z;

    if (t < 0.35) {
      // Glide onto the blue Loading Magic Carpet & pivot around to wait for the chair!
      const u = t / 0.35;
      s.x += (boardX - s.x) * expDamp(8, dt);
      s.z += (boardZ - s.z) * expDamp(7, dt);
      s.y = sampleMountainHeight(s.x, s.z, config, ctx.world.kickers, ctx.world.cliffBands);
      s.headingRad += (Math.PI - s.headingRad) * expDamp(6, dt);
      s.speedMs = Math.max(0, s.speedMs * (1 - dt * 3.5));
      s.speedKmh = s.speedMs * 3.6;
      s.edgeLean *= 0.85;
      s.rollRad *= 0.85;
      s.pitchRad *= 0.85;
      s.speedCheckBlend *= 0.85;
      s.sprayIntensity = 0.2 * (1 - u);
    } else {
      // Seated cleanly ON the physical 3D chairlift bench rising up the overhead haul rope cable!
      const u = (t - 0.35) / 0.65;
      s.x = boardX;
      s.z = boardZ + u * 36;
      const groundY = sampleMountainHeight(LIFT_X, s.z, config, ctx.world.kickers, ctx.world.cliffBands);
      const cableT = clamp((s.z - BASE_LIFT_Z) / spanZ, 0, 1);
      const terminalDip = Math.min(1, Math.min(cableT * 18, (1 - cableT) * 18));
      const cableY = groundY + 4.8 + terminalDip * (7.4 - 4.8);
      const benchY = cableY - 2.3;
      // Smoothly lift rider's seat from snow height right onto the moving blue chairlift bench!
      const liftBlend = Math.min(1, u * 4.5);
      const seatedY = benchY - 0.56;
      s.y = groundY * (1 - liftBlend) + seatedY * liftBlend;
      s.headingRad = Math.PI;
      s.speedMs = 5.4;
      s.speedKmh = 19.4;
      s.edgeLean = 0;
      s.rollRad = Math.sin(simTime * 2.2) * 0.03;
      s.pitchRad = 0;
      s.sprayIntensity = 0;
    }

    if (s.liftProgress >= 1) {
      s.phase = "finished";
      finalizeRun(s, config, true);
    }
    return s;
  }

  if (s.phase === "finished") {
    s.speedMs = Math.max(0, s.speedMs * (1 - dt * 2.5));
    s.speedKmh = s.speedMs * 3.6;
    s.sprayIntensity = 0;
    return s;
  }

  s.runTimeSec += dt;

  // ── 3. WIPEOUT RECOVERY PHASE ───────────────────────────────────────────
  if (s.phase === "wipeout") {
    s.liftPhase = (s.liftPhase + dt * 0.0085) % 1;
    s.onRail = false;
    s.activeRailId = -1;
    s.activeGrab = "none";
    s.speedCheckBlend = 0;
    s.wipeoutTimer = Math.max(0, s.wipeoutTimer - dt);
    s.speedMs = Math.max(0, s.speedMs * (1 - dt * 3.2));
    s.speedKmh = s.speedMs * 3.6;
    s.vx = Math.sin(s.headingRad) * s.speedMs;
    s.vz = -Math.cos(s.headingRad) * s.speedMs;
    s.x = clamp(s.x + s.vx * dt, -TRAIL_HALF_WIDTH + 2, TRAIL_HALF_WIDTH - 2);
    s.z = clamp(s.z + s.vz * dt, BASE_LIFT_Z + 12, 0);
    s.y = sampleMountainHeight(s.x, s.z, config, ctx.world.kickers, ctx.world.cliffBands);
    s.airHeightM = 0;
    s.sprayIntensity = s.wipeoutTimer > 0.7 ? 0.85 : 0.1;

    if (s.wipeoutTimer <= 0) {
      s.phase = "riding";
      s.wipeoutCause = "none";
      s.isSwitch = false;
      s.switchLaunch = false;
      s.speedMs = 8.5;
      s.headingRad *= 0.35;
      s.edgeLean = 0;
      s.crouchDepth = 0;
      s.crouchCharge = 0;
      s.immunityTimer = 2.0;
      s.immunityDuration = 2.0;
      setBanner(s, "BACK ON YOUR EDGES — KEEP SHREDDING!", "neutral", 1.3);
    }
    stepWorldEntities(s, dt, simTime, config, difficulty, handling, ctx);
    return s;
  }

  // ── 4. ACTIVE RIDING PHYSICS ────────────────────────────────────────────
  s.liftPhase = (s.liftPhase + dt * 0.0085) % 1;
  const terrain = sampleMountain(s.x, s.z, config, ctx.world.kickers, ctx.world.cliffBands);
  const prevRiderWorldY = s.y + s.airHeightM;
  const isSki = gear.discipline === "ski";
  const rawSteer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  // When Big Line camera looks UP at the skier coming down the mountain, align ←/→ with screen left/right!
  const steerInput = invertSteerForUpwardCam ? -rawSteer : rawSteer;
  const tucking = input.up;
  const speedChecking = input.down && s.airHeightM <= 0.12 && !s.onRail;

  if (snowballTriggered) {
    launchSnowball(s, ctx, config);
  }

  // Manual Porcupine Snowmobile Rescue Trigger ([P])
  if (porcupineTriggered && s.porcupineCharges > 0 && !s.porcupineRescue.active) {
    triggerPorcupineRescue(s, ctx, config, false);
  }

  // Update approaching / departing Porcupine Snowmobile phases
  if (s.porcupineRescue.active && s.porcupineRescue.phase === "approaching") {
    const pr = s.porcupineRescue;
    pr.timer = Math.max(0, pr.timer - dt);
    pr.treadPhase += dt * 18;
    pr.x += (s.x - pr.x) * expDamp(14, dt);
    pr.z += (s.z - pr.z) * expDamp(14, dt);
    pr.y = sampleMountainHeight(pr.x, pr.z, config, ctx.world.kickers, ctx.world.cliffBands);
    pr.headingRad = Math.atan2(s.x - pr.x, -(s.z - pr.z));
    s.immunityTimer = Math.max(s.immunityTimer, 0.5);

    // Scare away all bears within 16m!
    for (const b of ctx.world.bears) {
      if (b.state === "frozen" || b.state === "disappeared" || b.state === "ridden") continue;
      if (Math.hypot(b.x - s.x, b.z - s.z) < 16 || Math.hypot(b.x - pr.x, b.z - pr.z) < 16) {
        b.state = "stunned";
        b.stateTimer = Math.max(b.stateTimer, 3.5);
      }
    }

    if (pr.timer <= 0) {
      pr.phase = "driving";
      pr.timer = pr.duration;
      pr.x = s.x;
      pr.y = s.y;
      pr.z = s.z;
      pr.headingRad = s.headingRad;
      s.airHeightM = 0;
      s.airVy = 0;
      s.wasAirborne = false;
      s.onRail = false;
      s.activeRailId = -1;
      s.isSwitch = false;
      spawnBurst(ctx, s.x, s.y + 0.9, s.z, "#facc15", 1.5);
      setBanner(
        s,
        "🛷 DRIVING PORCUPINE SNOWMOBILE! ←/→ Steer · ↑ Boost · SPACE Jump!",
        "power",
        2.4,
      );
    }
  } else if (s.porcupineRescue.active && s.porcupineRescue.phase === "departing") {
    const pr = s.porcupineRescue;
    pr.timer = Math.max(0, pr.timer - dt);
    pr.treadPhase += dt * 22;
    pr.x += 18 * dt;
    pr.z -= 12 * dt;
    pr.headingRad = 0.95;
    pr.y = sampleMountainHeight(pr.x, pr.z, config, ctx.world.kickers, ctx.world.cliffBands);
    if (pr.timer <= 0) {
      pr.active = false;
      pr.phase = "idle";
      pr.timer = 0;
    }
  }

  // ── 4-SNOWMOBILE. DRIVING PORCUPINE SNOWMOBILE MODE ─────────────────────
  if (s.porcupineRescue.active && s.porcupineRescue.phase === "driving") {
    const pr = s.porcupineRescue;
    pr.timer = Math.max(0, pr.timer - dt);
    s.isSwitch = false;
    s.speedCheckBlend = 0;
    s.overSpeedChatter = 0;

    // Full 360° steering + turbo throttle!
    s.edgeLean += (steerInput - s.edgeLean) * expDamp(8.5, dt);
    s.headingRad = wrapAngle(s.headingRad + s.edgeLean * 2.25 * dt);

    const targetSpeed = input.up ? 36.0 : input.down ? 14.0 : 28.5;
    s.speedMs += (targetSpeed - s.speedMs) * expDamp(4.2, dt);
    s.speedMs = clamp(s.speedMs, 12.0, 36.0);
    s.speedKmh = s.speedMs * 3.6;
    if (s.speedKmh > s.maxSpeedKmh) s.maxSpeedKmh = s.speedKmh;

    s.vx = Math.sin(s.headingRad) * s.speedMs;
    s.vz = -Math.cos(s.headingRad) * s.speedMs;
    s.x = clamp(s.x + s.vx * dt, -TRAIL_HALF_WIDTH + 2, TRAIL_HALF_WIDTH - 2);
    s.z += s.vz * dt;

    const smTerrain = sampleMountain(s.x, s.z, config, ctx.world.kickers, ctx.world.cliffBands);
    const tangentVy = -(smTerrain.nx * s.vx + smTerrain.nz * s.vz) / Math.max(0.25, smTerrain.ny);

    // SPACE on ground = Big Snowmobile Jump; second SPACE while mid-air = stylish hop-off!
    let hoppedOffEarly = false;
    if ((spacePressed || jumpTriggered) && s.airHeightM <= 0.14 && s.airCooldown <= 0) {
      s.airVy = Math.max(6.4, tangentVy + 7.4);
      s.airHeightM = 0.22;
      s.airPeakHeightM = 0.22;
      s.airLaunchY = smTerrain.height + 0.22;
      s.wasAirborne = true;
      spawnBurst(ctx, s.x, smTerrain.height + 0.4, s.z, "#fde047", 1.2);
    } else if (spacePressed && s.airHeightM > 0.35) {
      hoppedOffEarly = true;
    }

    if (s.airHeightM > 0 || s.airVy > 0) {
      s.airVy -= GRAVITY * 1.42 * dt;
      const nextWorldY = prevRiderWorldY + s.airVy * dt;
      s.airHeightM = nextWorldY - smTerrain.height;
      if (s.airHeightM <= 0) {
        s.airHeightM = 0;
        s.airVy = 0;
        s.wasAirborne = false;
        s.airCooldown = 0.28;
        spawnBurst(ctx, s.x, smTerrain.height + 0.35, s.z, "#e0f2fe", 1.1);
      }
    }

    s.y = smTerrain.height;
    const fwdX = Math.sin(s.headingRad);
    const fwdZ = -Math.cos(s.headingRad);
    const forwardSlope = -(smTerrain.nx * fwdX + smTerrain.nz * fwdZ) / Math.max(0.22, smTerrain.ny);
    s.pitchRad += (clamp(Math.atan(forwardSlope) * 0.85, -0.55, 0.45) - s.pitchRad) * expDamp(14, dt);
    s.rollRad += (s.edgeLean * 0.42 - s.rollRad) * expDamp(10, dt);
    s.sprayIntensity = s.airHeightM > 0.2 ? 0 : 1.15;

    pr.x = s.x;
    pr.y = s.y + s.airHeightM;
    pr.z = s.z;
    pr.headingRad = s.headingRad;
    pr.treadPhase += dt * (12 + s.speedMs * 0.65);

    // Scare bears away on proximity!
    for (const b of ctx.world.bears) {
      if (b.state === "frozen" || b.state === "disappeared" || b.state === "ridden") continue;
      if (Math.hypot(b.x - s.x, b.z - s.z) < 18) {
        b.state = "stunned";
        b.stateTimer = Math.max(b.stateTimer, 3.5);
      }
    }

    if (pr.timer <= 0 || hoppedOffEarly) {
      pr.phase = "departing";
      pr.timer = 1.2;
      s.immunityTimer = Math.max(s.immunityTimer, 1.5);
      s.immunityDuration = Math.max(s.immunityDuration, 1.5);
      if (hoppedOffEarly) {
        s.airVy = Math.max(s.airVy, 6.2);
        setBanner(s, "🚀 HOPPED OFF SNOWMOBILE! PORCUPINES WAVING GOODBYE!", "boost", 1.7);
      } else {
        setBanner(s, "🦔 PORCUPINES WAVING GOODBYE! BACK ON YOUR EDGES!", "boost", 1.7);
      }
    }

    if (s.cliffCamHoldTimer > 0) s.cliffCamHoldTimer = Math.max(0, s.cliffCamHoldTimer - dt);
    s.verticalDropM = Math.max(0, ctx.world.summitElevationM - s.y);
    s.progressPct = clamp((-s.z / RUN_LENGTH) * 100, 0, 100);
    stepWorldEntities(s, dt, simTime, config, difficulty, handling, ctx, steerInput);
    recordReplayFrame(s, ctx);

    if (s.z <= BASE_LIFT_Z + 14 && Math.abs(s.x - LIFT_X) <= LIFT_CORRAL_HALF_WIDTH) {
      pr.active = false;
      pr.phase = "idle";
      s.phase = "lift_load";
      s.liftProgress = 0;
      s.airHeightM = 0;
      setBanner(s, "🚡 LIFT CAUGHT! +1,500 — HOPPING ON CHAIRLIFT!", "lift", 3.0);
      spawnBurst(ctx, s.x, s.y + 0.5, s.z, "#38bdf8", 1.1);
    } else if (s.z <= BASE_LIFT_Z - 4) {
      pr.active = false;
      pr.phase = "idle";
      s.phase = "finished";
      setBanner(s, "🏔️ BASE LODGE FINISH!", "lift", 2.8);
      finalizeRun(s, config, false);
    }
    return s;
  }

  // ── 4-ANIMAL. RIDING A BEAR OR MOOSE MODE ───────────────────────────────
  if (s.ridingAnimalKind !== "none") {
    s.ridingAnimalTimer = Math.max(0, s.ridingAnimalTimer - dt);
    s.isSwitch = false;
    s.speedCheckBlend = 0;
    s.overSpeedChatter = 0;

    s.edgeLean += (steerInput - s.edgeLean) * expDamp(8.5, dt);
    s.headingRad = wrapAngle(s.headingRad + s.edgeLean * 2.15 * dt);

    const targetAnimalSpeed = input.up ? 32.0 : input.down ? 22.0 : 28.0;
    s.speedMs += (targetAnimalSpeed - s.speedMs) * expDamp(4.5, dt);
    s.speedMs = clamp(s.speedMs, 20.0, 32.0);
    s.speedKmh = s.speedMs * 3.6;
    if (s.speedKmh > s.maxSpeedKmh) s.maxSpeedKmh = s.speedKmh;

    s.vx = Math.sin(s.headingRad) * s.speedMs;
    s.vz = -Math.cos(s.headingRad) * s.speedMs;
    s.x = clamp(s.x + s.vx * dt, -TRAIL_HALF_WIDTH + 2, TRAIL_HALF_WIDTH - 2);
    s.z += s.vz * dt;

    const rideTerrain = sampleMountain(s.x, s.z, config, ctx.world.kickers, ctx.world.cliffBands);
    s.y = rideTerrain.height;
    s.airHeightM = 0;
    s.airVy = 0;
    const fwdX = Math.sin(s.headingRad);
    const fwdZ = -Math.cos(s.headingRad);
    const forwardSlope = -(rideTerrain.nx * fwdX + rideTerrain.nz * fwdZ) / Math.max(0.22, rideTerrain.ny);
    s.pitchRad += (clamp(Math.atan(forwardSlope) * 0.85, -0.55, 0.45) - s.pitchRad) * expDamp(14, dt);
    s.rollRad += (s.edgeLean * 0.35 - s.rollRad) * expDamp(10, dt);
    s.sprayIntensity = 0.95;

    // Sync the ridden bear or moose directly under the rider!
    if (s.ridingAnimalKind === "bear") {
      const bear = ctx.world.bears.find((b) => b.id === s.ridingAnimalId);
      if (bear) {
        bear.x = s.x;
        bear.y = s.y;
        bear.z = s.z;
        bear.vx = s.vx;
        bear.vz = s.vz;
        bear.headingRad = s.headingRad;
        bear.stridePhase += dt * (10 + s.speedMs * 0.35);
        bear.riddenTimer = s.ridingAnimalTimer;
      }
    } else if (s.ridingAnimalKind === "moose") {
      const moose = ctx.world.moose.find((m) => m.id === s.ridingAnimalId);
      if (moose) {
        moose.x = s.x;
        moose.y = s.y;
        moose.z = s.z;
        moose.vx = s.vx;
        moose.vz = s.vz;
        moose.headingRad = s.headingRad;
        moose.stridePhase += dt * (10 + s.speedMs * 0.35);
        moose.riddenTimer = s.ridingAnimalTimer;
      }
    }

    let dismountedNow = false;
    if (spacePressed || jumpTriggered) {
      dismountRiddenAnimal(s, ctx, true, config);
      dismountedNow = true;
    } else if (s.ridingAnimalTimer <= 0) {
      dismountRiddenAnimal(s, ctx, false, config);
      dismountedNow = true;
      setBanner(s, "🐾 DISMOUNTED CLEANLY! KEEP SHREDDING!", "boost", 1.35);
    }

    if (s.cliffCamHoldTimer > 0) s.cliffCamHoldTimer = Math.max(0, s.cliffCamHoldTimer - dt);
    s.verticalDropM = Math.max(0, ctx.world.summitElevationM - s.y);
    s.progressPct = clamp((-s.z / RUN_LENGTH) * 100, 0, 100);
    stepWorldEntities(s, dt, simTime, config, difficulty, handling, ctx, steerInput);
    recordReplayFrame(s, ctx);

    if (s.z <= BASE_LIFT_Z + 14 && Math.abs(s.x - LIFT_X) <= LIFT_CORRAL_HALF_WIDTH) {
      if (!dismountedNow) dismountRiddenAnimal(s, ctx, false, config);
      s.phase = "lift_load";
      s.liftProgress = 0;
      s.airHeightM = 0;
      setBanner(s, "🚡 LIFT CAUGHT! +1,500 — HOPPING ON CHAIRLIFT!", "lift", 3.0);
      spawnBurst(ctx, s.x, s.y + 0.5, s.z, "#38bdf8", 1.1);
    } else if (s.z <= BASE_LIFT_Z - 4) {
      if (!dismountedNow) dismountRiddenAnimal(s, ctx, false, config);
      s.phase = "finished";
      setBanner(s, "🏔️ BASE LODGE FINISH!", "lift", 2.8);
      finalizeRun(s, config, false);
    }
    return s;
  }

  // ── 4A. PARK RAIL & BACKCOUNTRY LOG SLIDING MODE (SMOOTH SPINNING + LATERAL DRIFT!) ──
  if (s.onRail) {
    const rail = ctx.world.rails.find((r) => r.id === s.activeRailId);
    const isLog = rail?.style === "log";
    const railY = rail
      ? sampleRailSurfaceY(rail, s.z, config, ctx.world.kickers, ctx.world.cliffBands)
      : s.y;
    const groundY = sampleMountainHeight(s.x, s.z, config, ctx.world.kickers, ctx.world.cliffBands);

    if (!rail || s.z <= rail.zEnd) {
      // Smooth exit off the end of the rail/log, preserving exact spin angle seamlessly into the air!
      const exitedRailId = rail ? rail.id : -1;
      s.onRail = false;
      s.activeRailId = -1;
      s.lastRailId = exitedRailId;
      s.lastRailExitTimer = 1.65;
      s.railCooldown = 0.55;
      const railSlopeVy = rail
        ? ((sampleRailSurfaceY(rail, s.z - 0.5, config, ctx.world.kickers, ctx.world.cliffBands) - railY) / 0.5) *
          s.speedMs
        : -s.speedMs * 0.3;
      const transferLipBoost = rail?.transferGroupId !== undefined ? 2.6 : 0.8;
      s.airVy = railSlopeVy + transferLipBoost;
      s.airHeightM = Math.max(0.45, rail ? rail.heightOffset : 0.7);
      s.airLaunchY = groundY + s.airHeightM;
      s.switchLaunch = s.isSwitch;
      s.airPeakHeightM = s.airHeightM;
      // Seamless handoff from rail spin angle into mid-air spin!
      s.airSpinRad = s.railTweakYaw;
      s.airSpinTotalRad = Math.abs(s.railTweakYaw);
      s.wasAirborne = true;
      const finishBonus = 340 + Math.round(s.railGrindPts);
      awardPoints(s, finishBonus, true);
      if (rail && !rail.grinded) {
        rail.grinded = true;
        s.railsGrinded += 1;
      }
      spawnBurst(ctx, s.x, s.y + 0.4, s.z, isLog ? "#d6b48c" : rail?.color ?? "#38bdf8", 1.1);
      if (s.railGrindSec >= 0.42) {
        const grindLen = s.railGrindSec;
        recordHighlightCandidate(
          ctx,
          "rail",
          isLog ? "🪵 BACKCOUNTRY LOG SLIDE" : "🛹 PARK RAIL SLIDE",
          `${grindLen.toFixed(1)}s SLIDE · CLEAN EXIT`,
          finishBonus,
          finishBonus + (isLog ? 320 : 180) + grindLen * 180,
          s.runTimeSec - grindLen - 1.25,
          s.runTimeSec - grindLen * 0.45,
          s.runTimeSec + 1.25,
        );
      }
      setBanner(
        s,
        isLog ? `🪵 CLEAN LOG SLIDE EXIT! +${finishBonus}` : `🛹 CLEAN RAIL EXIT! +${finishBonus}`,
        "boost",
        1.45,
      );
      s.railTweakYaw = 0;
      s.railGrindSec = 0;
      s.railGrindPts = 0;
    } else {
      // Natural steel rail / timber log slide: stay right where you touched down, damp residual lateral entry momentum,
      // spin freely at mid-air speed, and slip naturally off the edge if you came in with too much horizontal speed!
      s.railGrindSec += dt;
      s.speedMs = clamp(s.speedMs + 0.9 * dt, 9.5, 22);
      s.speedKmh = s.speedMs * 3.6;
      if (s.speedKmh > s.maxSpeedKmh) s.maxSpeedKmh = s.speedKmh;

      // Lateral momentum from your jump-on approach slides naturally across the rail/log and damps with edge friction!
      s.x += s.railVx * dt;
      s.railVx *= Math.exp(-3.2 * dt);
      // Very subtle gentle groove settling only once lateral drift is nearly damped (zero snap!)
      const offsetFromCenter = rail.x - s.x;
      if (Math.abs(s.railVx) < 0.45 && Math.abs(offsetFromCenter) < 0.55) {
        s.x += offsetFromCenter * expDamp(1.2, dt);
      }
      s.z -= s.speedMs * dt;
      s.headingRad += (0 - s.headingRad) * expDamp(8, dt);
      s.speedCheckBlend = 0;

      // Smooth velocity-damped spinning at exact mid-air spin speed (6.4–6.9 rad/s), unclamped for 90°/180°/270°/360°!
      s.edgeLean += (steerInput - s.edgeLean) * expDamp(7.0, dt);
      const railSpinRate = s.edgeLean * (isSki ? 6.4 : 6.9) * handling.spinAgilityMult;
      s.railTweakYaw += railSpinRate * dt;
      s.rollRad = s.edgeLean * 0.16 + clamp(s.railVx * 0.08, -0.22, 0.22);

      const nextRailY = sampleRailSurfaceY(rail, s.z, config, ctx.world.kickers, ctx.world.cliffBands);
      const nextGroundY = sampleMountainHeight(s.x, s.z, config, ctx.world.kickers, ctx.world.cliffBands);
      s.y = nextGroundY;
      s.airHeightM = Math.max(0.15, nextRailY - nextGroundY);
      s.pitchRad = -0.18;
      s.sprayIntensity = 0.68;

      const spinModPi = Math.abs(s.railTweakYaw) % Math.PI;
      const isSideways = Math.min(spinModPi, Math.PI - spinModPi) > 0.55;
      const styleMult = isSideways ? 1.55 : 1.0;
      s.railGrindPts += dt * 360 * styleMult;

      // Periodic grind spark / snow-bark burst!
      if (Math.floor(s.railGrindSec * 10) !== Math.floor((s.railGrindSec - dt) * 10)) {
        spawnBurst(ctx, s.x, nextRailY + 0.05, s.z, isLog ? "#e7d4b5" : "#fde047", 0.35);
      }

      // Hold SPACE to crouch on the rail/log; release SPACE (or tap A) to POP cleanly off!
      if (input.spaceDown) {
        s.crouchDepth += (0.88 - s.crouchDepth) * expDamp(12, dt);
        s.crouchCharge = Math.min(1.0, s.crouchCharge + dt * 2.4);
      } else {
        s.crouchDepth += (0.25 - s.crouchDepth) * expDamp(10, dt);
      }

      const slipHalfW = rail.style === "box" ? 0.96 : isLog ? 0.86 : 0.72;
      const slippedOffEdge = Math.abs(s.x - rail.x) > slipHalfW;
      const poppedOff = spaceReleased || jumpTriggered;

      if (poppedOff || slippedOffEdge) {
        s.onRail = false;
        s.activeRailId = -1;
        s.lastRailId = rail.id;
        s.lastRailExitTimer = 1.65;
        s.railCooldown = 0.6;
        const railSlopeVy =
          ((sampleRailSurfaceY(rail, s.z - 0.5, config, ctx.world.kickers, ctx.world.cliffBands) - nextRailY) / 0.5) *
          s.speedMs;
        const slopeRelativePop = poppedOff
          ? Math.max(6.2, (5.8 + s.crouchCharge * 1.8) * handling.pumpPopMult)
          : 0;
        s.airVy = railSlopeVy + slopeRelativePop;
        s.switchLaunch = s.isSwitch;
        if (poppedOff && steerInput !== 0) {
          s.headingRad = clamp(steerInput * 0.36, -0.5, 0.5);
          s.x += steerInput * 0.25;
        } else if (slippedOffEdge) {
          // Preserve residual lateral slip direction naturally off the rail edge!
          const slipDir = Math.sign(s.x - rail.x) || 1;
          s.headingRad = clamp(Math.atan2(s.railVx || slipDir * 2.5, s.speedMs), -0.65, 0.65);
        }
        s.wasAirborne = true;
        s.inCliffDrop = false;
        s.activeLaunchKickerId = -1;
        s.airLaunchY = nextGroundY + s.airHeightM;
        s.airPeakHeightM = s.airHeightM;
        // Seamless continuation of spin angle out of the rail!
        s.airSpinRad = s.railTweakYaw;
        s.airSpinTotalRad = Math.abs(s.railTweakYaw);
        s.crouchCharge = 0;
        s.railVx = 0;
        s.pumpPulse = poppedOff ? 1.0 : 0.25;
        if (s.railGrindSec > 0.18) {
          const popBonus = (poppedOff ? 240 : 110) + Math.round(s.railGrindPts);
          awardPoints(s, popBonus, true);
          if (!rail.grinded) {
            rail.grinded = true;
            s.railsGrinded += 1;
          }
          if (s.railGrindSec >= 0.48 && poppedOff) {
            const grindLen = s.railGrindSec;
            recordHighlightCandidate(
              ctx,
              "rail",
              isLog ? "🪵 LOG SLIDE POP-OUT" : "🛹 RAIL POP-OUT",
              `${grindLen.toFixed(1)}s GRIND · STYLISH POP`,
              popBonus,
              popBonus + (isLog ? 260 : 160) + grindLen * 160,
              s.runTimeSec - grindLen - 1.2,
              s.runTimeSec - grindLen * 0.4,
              s.runTimeSec + 1.35,
            );
          }
          setBanner(
            s,
            poppedOff
              ? isLog
                ? `🪵 LOG POP-OUT! +${popBonus} — SPIN & LAND!`
                : `🛹 RAIL POP-OUT! +${popBonus} — SPIN & LAND!`
              : isLog
                ? `↗️ SLIPPED OFF LOG! +${popBonus}`
                : `↗️ SLIPPED OFF RAIL! +${popBonus}`,
            poppedOff ? "boost" : "neutral",
            1.25,
          );
        }
        s.railTweakYaw = 0;
        s.railGrindSec = 0;
        s.railGrindPts = 0;
      }

      s.verticalDropM = Math.max(0, ctx.world.summitElevationM - s.y);
      s.progressPct = clamp((-s.z / RUN_LENGTH) * 100, 0, 100);
      stepWorldEntities(s, dt, simTime, config, difficulty, handling, ctx, steerInput);
      recordReplayFrame(s, ctx);
      return s;
    }
  }

  // ── 4B. SPEED CHECK / HOCKEY-STOP BRAKING (DOWN / S) ────────────────────
  if (speedChecking) {
    if (s.speedCheckBlend < 0.15) {
      s.speedCheckDir = steerInput !== 0 ? (steerInput > 0 ? 1 : -1) : s.edgeLean >= 0 ? 1 : -1;
    }
    s.speedCheckBlend += (1.0 - s.speedCheckBlend) * expDamp(14, dt);
    // Reward cutting speed cleanly right after blasting out of a steep couloir chute!
    if (s.chuteExitCheckTimer > 0 && s.speedCheckBlend > 0.35) {
      s.chuteExitCheckTimer = 0;
      s.overSpeedChatter = 0;
      awardPoints(s, 260, true);
      spawnBurst(ctx, s.x, s.y + 0.3, s.z, "#f0f9ff", 1.1);
      setBanner(s, "🛑 CLEAN COULOIR EXIT CHECK! +260", "boost", 1.4);
    } else if (s.bannerTimer <= 0.1 && s.speedMs > 10) {
      setBanner(s, "🛑 SPEED CHECK — SCRUBBING SPEED!", "neutral", 0.55);
    }
  } else {
    s.speedCheckBlend += (0 - s.speedCheckBlend) * expDamp(12, dt);
  }

  // Track turn direction changes for Skiing Pole Plant Timing Window
  const prevTurnSign = s.lastTurnSign;
  const switchedTurn =
    steerInput !== 0 &&
    ((prevTurnSign !== 0 && steerInput !== prevTurnSign) ||
      (prevTurnSign === 0 && Math.abs(s.edgeLean) < 0.24));

  if (switchedTurn) {
    s.polePlantWindowSec = 0.44;
    // Reward completing a real rounded C-turn across the fall line before linking into the next turn!
    if (s.carvePeakHeading >= 0.56 && s.airHeightM <= 0.15) {
      s.shapedTurns += 1;
      s.overSpeedChatter = Math.max(0, s.overSpeedChatter - 0.35);
      if (rideStyle === "big_mtn") {
        const turnPts = 75;
        awardPoints(s, turnPts, true);
        if (s.bannerTimer <= 0.15) {
          setBanner(s, `⛷️ SHAPED CARVE! +${turnPts}`, "boost", 0.95);
        }
      }
    }
    s.carvePeakHeading = 0;

    // Rhythmic edge-to-edge turn transitions in the mogul troughs build your Bump Groove!
    if (terrain.mogulMask > 0.22 && s.airHeightM <= 0.15) {
      const troughBonus = terrain.mogulPhase < 0.25 ? 0.18 : 0.09;
      s.mogulGroove = clamp(s.mogulGroove + troughBonus * terrain.mogulMask, 0, 1);
      s.bumpChatter = Math.max(0, s.bumpChatter - 0.24);
    }
  }
  s.carvePeakHeading = Math.max(s.carvePeakHeading, Math.abs(s.headingRad));

  if (steerInput !== 0) {
    s.lastTurnSign = steerInput > 0 ? 1 : -1;
    s.carveHoldSec = Math.min(2.0, s.carveHoldSec + dt);
  } else {
    s.carveHoldSec = Math.max(0, s.carveHoldSec - dt * 1.4);
  }

  // ── 4C. HOLD [SPACE] TO CROUCH & TUCK → RELEASE [SPACE] TO JUMP / POP! ──
  const isAirborne = s.airHeightM > 0.24;
  let activeRamp: { kicker: (typeof ctx.world.kickers)[number]; t: number } | null = null;
  for (let i = 0; i < ctx.world.kickers.length; i++) {
    const k = ctx.world.kickers[i];
    const dz = k.z - s.z;
    if (dz >= -1.2 && dz <= k.length + 0.8 && Math.abs(s.x - k.x) <= k.width * 0.56) {
      activeRamp = { kicker: k, t: clamp(dz / k.length, 0, 1) };
      break;
    }
  }
  s.onJumpRamp = !isAirborne && activeRamp !== null;
  s.lipAlignment = clamp(
    1 - Math.abs(s.headingRad) / 0.62 - s.speedCheckBlend * 0.65,
    0,
    1,
  );
  s.polePlantReady = false;
  s.onRollerBoostZone = false;

  let releaseJumpCharge = 0;
  let triggeredReleaseJump = false;

  if (!isAirborne) {
    s.activeGrab = "none";
    if (input.spaceDown) {
      // Push & hold SPACE -> drop into aerodynamic crouch/tuck and charge jump spring!
      s.crouchDepth += (1.0 - s.crouchDepth) * expDamp(13, dt);
      s.crouchCharge = Math.min(1.0, s.crouchCharge + dt * 2.4);
    } else {
      if (spaceReleased || jumpTriggered) {
        releaseJumpCharge = Math.max(0.32, s.crouchCharge);
        triggeredReleaseJump = true;
        s.lipPopBufferSec = 0.48; // generous pre-lip buffer so releasing just before a lip NEVER gets dropped!
        s.pumpPulse = 1.0;
        if (terrain.mogulMask > 0.22) {
          s.mogulGroove = clamp(s.mogulGroove + 0.16 * terrain.mogulMask, 0, 1);
          s.bumpChatter = Math.max(0, s.bumpChatter - 0.35);
        }
      }
      s.crouchDepth += ((tucking ? 0.55 : speedChecking ? 0.38 : 0) - s.crouchDepth) * expDamp(10, dt);
      if (s.lipPopBufferSec <= 0) {
        s.crouchCharge = Math.max(0, s.crouchCharge - dt * 3.8);
      }
    }
  } else {
    // ── 4D. MID-AIR GRABS, SPINS & TWEAKS! ────────────────────────────────
    const holdingGrab = input.grabDown || input.spaceDown;
    if (holdingGrab) {
      if (s.activeGrab === "none") {
        s.activeGrab = selectGrabType(gear.discipline, input);
        s.grabNameEarned = GRAB_LABELS[s.activeGrab];
      }
      s.grabHoldSec += dt;
      s.crouchDepth += (0.85 - s.crouchDepth) * expDamp(14, dt);
      if (s.bannerTimer <= 0.15) {
        setBanner(s, `✋ ${GRAB_LABELS[s.activeGrab]}!`, "power", 0.55);
      }
    } else {
      s.activeGrab = "none";
      s.crouchDepth += (0.35 - s.crouchDepth) * expDamp(10, dt);
    }
  }

  // ── 4E-MOGUL. BUMP GROOVE, KNEE ABSORPTION & MOGUL BUCKING! ────────────
  const onMoguls = terrain.mogulMask > 0.22 && !isAirborne && !s.onRail;
  if (onMoguls) {
    const carving = Math.abs(s.edgeLean) > 0.26;
    const absorbing = s.crouchDepth > 0.32 || s.polePlantTimer > 0 || s.speedCheckBlend > 0.22 || s.boostTimer > 0;
    const inTrough = terrain.mogulPhase < 0.15;
    const onCrest = terrain.mogulPhase > 0.36;
    const controlledSpeed = s.speedMs >= 7.5 && s.speedMs <= 21.5;

    // Knee suspension compresses smoothly over bump crests and extends into troughs when absorbing or in groove!
    const targetAbsorb =
      s.inMogulGroove || absorbing || carving
        ? clamp((terrain.mogulPhase + 0.85) * 0.55, 0, 1) * terrain.mogulMask
        : 0;
    s.mogulAbsorbPose += (targetAbsorb - s.mogulAbsorbPose) * expDamp(14, dt);

    if ((carving && inTrough) || (absorbing && controlledSpeed)) {
      const grooveGain = (inTrough ? 0.22 : 0.12) * (absorbing ? 1.35 : 1.0) * terrain.mogulMask;
      s.mogulGroove = clamp(s.mogulGroove + grooveGain * dt, 0, 1);
      s.bumpChatter = Math.max(0, s.bumpChatter - dt * 0.55);
    } else if (onCrest && s.speedMs > 13.8 && !absorbing && !s.inMogulGroove) {
      // Blasting stiff-legged straight over mogul crests bucks you & builds chatter!
      const overSpeed = Math.max(0, s.speedMs - 13.5);
      const chatterRate = (0.58 + overSpeed * 0.085) * terrain.mogulMask;
      s.bumpChatter = clamp(s.bumpChatter + chatterRate * dt, 0, 1.15);
      s.mogulGroove = Math.max(0, s.mogulGroove - dt * 0.35);

      // Rough mini-buck off a steep mogul crest when going way too fast & stiff!
      if (s.speedMs > 18.8 && terrain.mogulPhase > 0.58 && s.airCooldown <= 0 && !carving) {
        s.airVy = 2.5 + Math.min(1.4, overSpeed * 0.12);
        s.airHeightM = 0.08;
        s.airPeakHeightM = 0.08;
        s.airSpinRad = (Math.sin(simTime * 17) >= 0 ? 1 : -1) * 0.32;
        s.airSpinTotalRad = 0;
        s.wasAirborne = true;
        setBanner(s, "⚠️ BUCKED BY A BUMP! SPEED CHECK [↓] & CARVE TROUGHS!", "warn", 1.15);
      }

      if (s.bumpChatter >= 1.0) {
        s.bumpChatter = 0;
        s.mogulGroove = 0;
        triggerWipeout(
          s,
          ctx,
          "mogul",
          difficulty,
          "⛰️ BUCKED BY THE MOGULS! SPEED CHECK [↓], CARVE TROUGHS & ABSORB [SPACE]!",
        );
      }
    } else {
      // Gentle decay when coasting flat without rhythm
      s.mogulGroove = Math.max(0, s.mogulGroove - dt * 0.08);
      s.bumpChatter = Math.max(0, s.bumpChatter - dt * 0.28);
    }

    const wasGrooved = s.inMogulGroove;
    s.inMogulGroove = s.mogulGroove >= 0.62;
    if (s.inMogulGroove) {
      s.mogulGrooveSec += dt;
      // Smooth steady Bump Groove flow points & rhythmic suspension glide!
      awardPoints(s, dt * 78, true);
      if (!wasGrooved) {
        setBanner(
          s,
          "⛰️ LOCKED IN THE BUMP GROOVE! FLOWING THE ZIPPER LINE!",
          "boost",
          1.6,
          "Keep carving troughs & absorbing crests to hold your groove!",
        );
      }
    }
  } else {
    s.mogulAbsorbPose += (0 - s.mogulAbsorbPose) * expDamp(10, dt);
    s.bumpChatter = Math.max(0, s.bumpChatter - dt * 0.6);
    if ((config.mogulIntensity ?? 0) < 0.2) {
      s.mogulGroove = 0;
      s.inMogulGroove = false;
    }
  }

  // ── 4E. EDGE CARVING, FALL-LINE SPEED CONTROL & OVER-SPEED CHATTER ──────
  const grooveAgility = s.inMogulGroove ? 1.2 : 1.0;
  const edgeResponsiveness =
    (isSki ? 7.8 + gear.edgeStiffness * 3.5 : 6.2 + gear.edgeStiffness * 2.8) *
    handling.carveTurnMult *
    grooveAgility *
    styleP.edgeRespMult;
  const targetEdge = steerInput !== 0 ? steerInput : 0;
  s.edgeLean += (targetEdge - s.edgeLean) * expDamp(edgeResponsiveness, dt);

  const boostCarveBonus = s.boostTimer > 0 ? styleP.boostTurnSnap : 1.0;
  const powderFloatPenalty = Math.max(0, 1 - (terrain.powderMask * 0.14) / handling.powderFloatMult);
  // Slight edge washout if straight-lining way too hot in technical modes (teaches shaping turns!)
  const chatterTurnPenalty = 1 - s.overSpeedChatter * 0.28;
  const baseTurnRate =
    (isSki ? 1.82 : 1.64) *
    (0.82 + gear.edgeStiffness * 0.34) *
    handling.carveTurnMult *
    grooveAgility *
    styleP.turnRateMult *
    chatterTurnPenalty *
    (1 - s.speedCheckBlend * 0.18);

  if (!isAirborne) {
    s.headingRad = wrapAngle(
      s.headingRad + s.edgeLean * baseTurnRate * boostCarveBonus * powderFloatPenalty * dt,
    );
    // Never unwind a completed flip during the final 0.24m right before touchdown!
    if (!s.wasAirborne) {
      s.airPitchTweak += (0 - s.airPitchTweak) * expDamp(12, dt);
    }
  } else {
    // Mid-air spins & Gnarshmallow-style Backflips / Frontflips (`↓` pull back = backflip, `↑` tuck forward = frontflip!)
    const spinRate = steerInput * (isSki ? 6.4 : 6.9) * handling.spinAgilityMult;
    s.airSpinRad += spinRate * dt;
    s.airSpinTotalRad += Math.abs(spinRate * dt);

    // Pull ↓ = positive X rotation (head tilts back = true Backflip), Push ↑ = negative X rotation (head tucks forward = true Frontflip)
    const flipInput = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    if (flipInput !== 0) {
      s.airPitchTweak += flipInput * (7.6 * handling.spinAgilityMult) * dt;
    } else if (Math.abs(s.airPitchTweak) > 0.15) {
      // Natural "spot the landing" open-up: once you release ↑/↓ within ~55° of upright (0°/360°/720°),
      // gently pull skis parallel to the landing slope — NEVER unwind a completed flip back toward 0!
      const nearestFullTurn = Math.round(s.airPitchTweak / (Math.PI * 2)) * (Math.PI * 2);
      const errToUpright = nearestFullTurn - s.airPitchTweak;
      if (Math.abs(errToUpright) < 0.98) {
        s.airPitchTweak += errToUpright * expDamp(8.5, dt);
      }
    }
  }

  // Gravity & real Fall-Line Carve Speed Control (ONLY on snow! Mid-air preserves true ballistic momentum!)
  const cosHead = Math.cos(s.headingRad);
  const sinHead = Math.sin(s.headingRad);
  const paceScale = clamp(config.speedScale ?? 1.0, 0.55, 1.5);
  const waxFactor = (0.88 + gear.waxSpeed * 0.24) * handling.speedMult;
  const couloirCapBonus = terrain.inCouloirChute ? 2.8 : 0;
  const maxSpeedMs =
    (styleP.maxCruiseMs * waxFactor + (s.boostTimer > 0 ? styleP.boostMaxBonusMs : 0) + couloirCapBonus) *
    paceScale;
  const minCruiseMs = (speedChecking ? styleP.minBrakeMs : styleP.minCruiseMs) * Math.min(1.0, paceScale);

  const inFlight = s.wasAirborne || s.airHeightM > 0.08;
  if (!inFlight) {
    const localSlopeRad = (terrain.slopeDeg * Math.PI) / 180;
    const goingUphill = cosHead < 0;
    // Inside a narrow steep couloir chute, pointing straight down accelerates you fast — then cut speed at exit!
    const couloirBoost = terrain.inCouloirChute && Math.abs(s.headingRad) < 0.42 ? 1.32 : 1.0;
    // True signed fall-line gravity: accelerates downhill (cosHead > 0), naturally decelerates when carving back UPHILL (cosHead < 0)!
    const slopeAccel =
      GRAVITY *
      Math.sin(localSlopeRad) *
      cosHead *
      styleP.slopeGravityMult *
      paceScale *
      (goingUphill ? 1.35 : couloirBoost);

    const boostAccel =
      s.boostTimer > 0 ? (6.4 + s.boostStrength * 5.8) * styleP.boostAccelScale : 0;
    // Holding SPACE crouches into an aerodynamic tuck too, giving a subtle natural glide into jumps!
    const isTuckingNow = (tucking || input.spaceDown) && !speedChecking && !goingUphill;
    const tuckAccel = isTuckingNow
      ? (rideStyle === "arcade" ? 1.35 : rideStyle === "park" ? 1.05 : 0.85) *
        paceScale *
        Math.max(0.25, cosHead)
      : 0;

    const effectivePowDrag = (terrain.powderMask * (isSki ? 0.014 : 0.008)) / handling.powderFloatMult;
    const snowDrag = (0.014 + effectivePowDrag) / waxFactor;
    const aeroDrag = tucking || s.crouchDepth > 0.5 ? 0.0052 : 0.0078;
    // Cross-slope edge pressure sheds speed cleanly as you turn your skis across the fall line!
    const crossSlopeBrake = sinHead * sinHead * styleP.crossSlopeScrub * (0.65 + Math.abs(s.edgeLean) * 0.55);
    const carveDrag = Math.abs(s.edgeLean) * (s.boostTimer > 0 ? styleP.carveDragMult * 0.35 : styleP.carveDragMult);
    // Crisp, responsive Speed Check / Hockey-Stop braking!
    const brakeDrag = s.speedCheckBlend * styleP.brakeDragMult * handling.brakeGripMult;

    // Over-Speed Chatter when straight-lining past controlled speed in Big Mtn!
    if (styleP.chatterEnabled) {
      const straightLining = Math.abs(s.headingRad) < 0.34 && Math.abs(s.edgeLean) < 0.3 && s.speedCheckBlend < 0.2;
      if (s.speedMs > styleP.overSpeedThresholdMs * paceScale && straightLining) {
        const excess = s.speedMs - styleP.overSpeedThresholdMs * paceScale;
        s.overSpeedChatter = clamp(s.overSpeedChatter + dt * (0.38 + excess * 0.16), 0, 1);
        s.lineControlState = "too_hot";
        if (s.overSpeedChatter > 0.52 && s.bannerTimer <= 0.15) {
          setBanner(s, "⚠️ TOO HOT! CARVE ACROSS THE FALL LINE OR SPEED CHECK [↓]!", "warn", 1.1);
        }
      } else {
        s.overSpeedChatter = Math.max(0, s.overSpeedChatter - dt * (0.85 + Math.abs(sinHead) * 1.4));
        s.lineControlState =
          s.speedMs > styleP.overSpeedThresholdMs * paceScale * 0.88 ? "charging" : "controlled";
      }
    } else {
      s.overSpeedChatter = 0;
      s.lineControlState = "controlled";
    }

    // Slight extra bump-chatter drag when out of groove, vs smooth butter glide when locked in groove!
    const mogulDrag = onMoguls && !s.inMogulGroove ? s.bumpChatter * 0.28 : 0;
    const targetSpeedDelta =
      (slopeAccel +
        boostAccel +
        tuckAccel -
        s.speedMs *
          (snowDrag * s.speedMs * 0.12 +
            aeroDrag * s.speedMs * 0.08 +
            crossSlopeBrake +
            carveDrag +
            brakeDrag +
            mogulDrag)) *
      dt;

    const effectiveMinMs = goingUphill ? 0.65 : minCruiseMs;
    s.speedMs = clamp(s.speedMs + targetSpeedDelta, effectiveMinMs, maxSpeedMs);

    // If you carve uphill until your momentum stalls near a stop, naturally let gravity pivot your tips back down the fall line!
    if (goingUphill && s.speedMs < 1.8 && Math.abs(steerInput) < 0.1) {
      const targetDown = Math.sign(s.headingRad) * 1.15;
      s.headingRad += (targetDown - s.headingRad) * expDamp(3.5, dt);
    }
  } else {
    // True 3D aerodynamic drag in flight (upright catches more wind than tucked in a grab!)
    s.overSpeedChatter = 0;
    const airDragCoeff = s.activeGrab !== "none" ? 0.0068 : 0.0108;
    const airSpeed = Math.hypot(s.speedMs, s.airVy);
    const horizDragDecel = airDragCoeff * airSpeed * s.speedMs * dt;
    s.speedMs = Math.max(2.0, s.speedMs - horizDragDecel);
  }

  s.speedKmh = s.speedMs * 3.6;
  if (s.speedKmh > s.maxSpeedKmh) s.maxSpeedKmh = s.speedKmh;

  s.vx = Math.sin(s.headingRad) * s.speedMs;
  s.vz = -Math.cos(s.headingRad) * s.speedMs;
  s.x += s.vx * dt;
  s.z += s.vz * dt;

  const maxX = TRAIL_HALF_WIDTH - 1.5;
  if (s.x < -maxX) {
    s.x = -maxX;
    s.headingRad = Math.max(s.headingRad, 0.22);
  } else if (s.x > maxX) {
    s.x = maxX;
    s.headingRad = Math.min(s.headingRad, -0.22);
  }

  // ── 4F. BIG-MOUNTAIN CLIFF DROPS, PARK LIP TRAJECTORY, FLIPS & LANDINGS ──
  const newTerrain = sampleMountain(s.x, s.z, config, ctx.world.kickers, ctx.world.cliffBands);
  const kickScale = clamp(config.jumpKickScale ?? 1.0, 0.6, 1.8) * styleP.defaultKickMult;
  const wantPop = (triggeredReleaseJump || s.lipPopBufferSec > 0) && s.airHeightM <= 0.08 && s.airCooldown <= 0;

  if (s.airHeightM <= 0.05) {
    // Detect skiing straight off a real sheer Big-Mountain Cliff Band cornice lip (ignore gentle snow rolls!)
    const suddenDropM = prevRiderWorldY - newTerrain.height;
    const launchedOffCliff =
      ctx.world.cliffBands.length > 0 &&
      (suddenDropM > 0.72 || (newTerrain.isCliffRock && suddenDropM > 0.38 && s.speedMs > 5.0)) &&
      s.airCooldown <= 0;

    const hitRampLip =
      (newTerrain.kickerSlopeBoost > 0.48 ||
        (terrain.kickerSlopeBoost > 0.22 && newTerrain.kickerSlopeBoost < 0.14) ||
        (activeRamp !== null && activeRamp.t >= 0.84) ||
        (triggeredReleaseJump && activeRamp !== null && activeRamp.t >= 0.45)) &&
      s.speedMs > 4.2 &&
      s.airCooldown <= 0;

    if (launchedOffCliff) {
      // Pure ballistic cliff takeoff: exact snow-surface tangent velocity (vx, vy, vz) from pre-edge terrain!
      const tangentVy = -(terrain.nx * s.vx + terrain.nz * s.vz) / Math.max(0.25, terrain.ny);
      const legPop = wantPop
        ? (1.1 + Math.max(0.25, s.crouchCharge) * 1.1) * handling.pumpPopMult * kickScale
        : 0;
      s.airLaunchY = prevRiderWorldY;
      s.inCliffDrop = true;
      s.switchLaunch = s.isSwitch;
      s.activeLaunchKickerId = -1;
      s.lastLaunchQuality = wantPop ? "perfect" : "clean";
      s.airVy = tangentVy + legPop;
      s.airHeightM = Math.max(0.35, prevRiderWorldY - newTerrain.height);
      s.airPeakHeightM = s.airHeightM;
      s.airSpinRad = 0;
      s.airSpinTotalRad = 0;
      s.airPitchTweak = 0;
      s.grabHoldSec = 0;
      s.grabNameEarned = "";
      s.activeGrab = "none";
      s.wasAirborne = true;
      s.lipPopBufferSec = 0;
      s.crouchCharge = 0;
      setBanner(s, "🦅 CLEARING CLIFF! ←/→ SPIN · ↑/↓ FLIP · HOLD [SPACE] GRAB!", "boost", 1.35);
    } else if (hitRampLip) {
      // PURE PHYSICS LAUNCH: exact 3D ramp surface tangent velocity × takeoff speed + scaled kick & leg pop!
      // Sample strictly on the ramp deck (0.65m uphill of sharp lip edge) so normal = true ramp pitch!
      const lipSampleZ = activeRamp
        ? Math.max(s.z, activeRamp.kicker.z - activeRamp.kicker.length + 0.65)
        : s.z + 0.65;
      const rampSample = sampleMountain(
        s.x,
        lipSampleZ,
        config,
        ctx.world.kickers,
        ctx.world.cliffBands,
      );
      // Natural transition compression scrubs a touch of speed through the curved kicker lip
      s.speedMs = Math.max(4.5, s.speedMs * 0.93);
      s.vx = Math.sin(s.headingRad) * s.speedMs;
      s.vz = -Math.cos(s.headingRad) * s.speedMs;
      const rampTangentVy =
        -(rampSample.nx * s.vx + rampSample.nz * s.vz) / Math.max(0.25, rampSample.ny);
      // Apply user's live Jump Kick slider purely to the upward ramp kick delta above the base slope!
      const effSlopeDeg =
        ctx.world.cliffBands.length > 0 ? Math.max(31, config.slopeDeg + 5.5) : config.slopeDeg;
      const baseSlopeVy =
        -Math.tan((Math.min(36, effSlopeDeg) * Math.PI) / 180) * Math.max(0, -s.vz);
      const rampKickDelta = Math.max(0, rampTangentVy - baseSlopeVy);
      const scaledRampVy = baseSlopeVy + rampKickDelta * kickScale;

      const alignErr = Math.abs(s.headingRad);
      const isSquaredUp = alignErr < 0.24 && s.speedCheckBlend < 0.2;
      const isSlightlyOff = alignErr < 0.48 && s.speedCheckBlend < 0.35;
      const timedPop = wantPop;
      const popCharge = Math.max(0.35, releaseJumpCharge || s.crouchCharge);
      // Default slight natural lip pop even if you don't manually release SPACE in time (extra pop when timed!)
      const legPop = timedPop
        ? (1.25 + popCharge * 1.15) * handling.pumpPopMult * kickScale * (isSquaredUp ? 1.0 : 0.68)
        : 0.85 * handling.pumpPopMult * kickScale * (isSquaredUp ? 1.0 : 0.72);

      let launchQuality: SnowSimState["lastLaunchQuality"] = "clean";
      let offAxisNudge = 0;
      let launchBanner = "🏔️ AIR! ←/→ SPIN · HOLD [SPACE] GRAB · LAND STRAIGHT!";
      let launchTone: SnowSimState["bannerTone"] = "boost";

      if (rideStyle === "park") {
        if (isSquaredUp && timedPop) {
          launchQuality = "perfect";
          launchBanner = "🎯 PERFECT LIP POP! ←/→ SPIN · ↑/↓ FLIP · HOLD [SPACE] GRAB!";
        } else if (isSquaredUp) {
          launchQuality = "clean";
          launchBanner = "🏔️ CLEAN TAKEOFF! RELEASE [SPACE] AT LIP FOR EXTRA POP";
        } else if (isSlightlyOff) {
          launchQuality = "skewed";
          offAxisNudge = Math.sign(s.headingRad) * 0.28;
          launchBanner = "↗️ OFF-AXIS LIP! SQUARE UP YOUR APPROACH!";
          launchTone = "neutral";
        } else {
          launchQuality = "knuckled";
          offAxisNudge = Math.sign(s.headingRad) * 0.52;
          launchBanner = "⚠️ CROOKED OFF THE LIP — LINE UP STRAIGHT!";
          launchTone = "warn";
        }
      } else if (timedPop) {
        launchQuality = isSquaredUp ? "perfect" : "clean";
        launchBanner = "🚀 POPPED OFF LIP! ←/→ SPIN · ↑/↓ FLIP · HOLD [SPACE] GRAB!";
      }

      const launchY = Math.max(prevRiderWorldY, newTerrain.height);
      s.airLaunchY = launchY;
      s.inCliffDrop = false;
      s.switchLaunch = s.isSwitch;
      s.activeLaunchKickerId = activeRamp ? activeRamp.kicker.id : -1;
      s.lastLaunchQuality = launchQuality;
      s.airVy = scaledRampVy + legPop;
      s.airHeightM = Math.max(0.14, launchY - newTerrain.height + 0.08);
      s.airPeakHeightM = s.airHeightM;
      s.airSpinRad = offAxisNudge;
      s.airSpinTotalRad = 0;
      s.airPitchTweak = 0;
      s.grabHoldSec = 0;
      s.grabNameEarned = "";
      s.activeGrab = "none";
      s.wasAirborne = true;
      s.lipPopBufferSec = 0;
      s.crouchCharge = 0;
      if (timedPop) {
        spawnBurst(ctx, s.x, launchY + 0.1, s.z, "#e0f2fe", 0.9);
      }
      setBanner(s, launchBanner, launchTone, 1.25);
    } else if (triggeredReleaseJump && (!activeRamp || activeRamp.t < 0.45)) {
      // Pure physics Ollie on snow (never swallowed on ramp approach or right before a cliff lip!)
      const tangentVy =
        -(newTerrain.nx * s.vx + newTerrain.nz * s.vz) / Math.max(0.25, newTerrain.ny);
      const onRailLip = ctx.world.rails.some(
        (r) => s.z <= r.zStart + 5.2 && s.z >= r.zStart - 0.8 && Math.abs(s.x - r.x) < 2.2,
      );
      const legPop =
        ((onRailLip ? 4.4 : 3.4) + releaseJumpCharge * 1.5) * handling.pumpPopMult * (0.65 + kickScale * 0.35);
      s.airLaunchY = newTerrain.height;
      s.inCliffDrop = false;
      s.switchLaunch = s.isSwitch;
      s.activeLaunchKickerId = -1;
      s.lastLaunchQuality = "clean";
      s.airVy = tangentVy + legPop;
      s.airHeightM = 0.16;
      s.airPeakHeightM = 0.16;
      s.airSpinRad = 0;
      s.airSpinTotalRad = 0;
      s.airPitchTweak = 0;
      s.grabHoldSec = 0;
      s.grabNameEarned = "";
      s.activeGrab = "none";
      s.wasAirborne = true;
      s.lipPopBufferSec = 0;
      s.crouchCharge = 0;
      spawnBurst(ctx, s.x, newTerrain.height + 0.1, s.z, "#f0f9ff", 0.65);
    }
  }

  if (s.airHeightM > 0 || s.airVy > 0) {
    // Weighty ballistic gravity (1.42 × g) + real vertical aerodynamic drag!
    const airDragCoeff = s.activeGrab !== "none" ? 0.0068 : 0.0108;
    const airSpeed = Math.hypot(s.speedMs, s.airVy);
    s.airVy -= (GRAVITY * 1.42 + airDragCoeff * airSpeed * s.airVy) * dt;
    const nextWorldY = prevRiderWorldY + s.airVy * dt;
    s.airHeightM = nextWorldY - newTerrain.height;
    if (s.airHeightM > s.airPeakHeightM) s.airPeakHeightM = s.airHeightM;

    if (s.airHeightM <= 0) {
      s.airHeightM = 0;
      s.airVy = 0;
      s.airCooldown = s.inCliffDrop ? 0.68 : 0.42;

      const verticalCliffDropM = Math.max(0, s.airLaunchY - newTerrain.height);
      const isRealCliffDrop = s.inCliffDrop && verticalCliffDropM >= 3.2;

      if (s.wasAirborne && (s.airPeakHeightM > 0.32 || isRealCliffDrop)) {
        // Check BOTH yaw alignment (0°/180°/360°) AND full-flip upright alignment (0°/360°)!
        const modPi = ((s.airSpinRad % Math.PI) + Math.PI) % Math.PI;
        const yawMisalignRad = Math.min(modPi, Math.PI - modPi);
        const mod2Pi = ((s.airPitchTweak % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const pitchMisalignRad = Math.min(mod2Pi, Math.PI * 2 - mod2Pi);

        const maxSafeRad =
          difficulty === "pro" ? 0.55 : difficulty === "mid" ? 0.72 : 0.92;
        const maxSafePitchRad =
          difficulty === "pro" ? 0.74 : difficulty === "mid" ? 0.94 : 1.18;
        const landedSideways = yawMisalignRad > maxSafeRad;
        const landedMidFlip =
          Math.abs(s.airPitchTweak) > 0.5 && pitchMisalignRad > maxSafePitchRad;

        const launchKicker =
          s.activeLaunchKickerId >= 0
            ? ctx.world.kickers.find((k) => k.id === s.activeLaunchKickerId)
            : undefined;
        const isParkLanding =
          rideStyle === "park" &&
          launchKicker?.isParkJump &&
          launchKicker.landingZStart !== undefined &&
          launchKicker.landingZEnd !== undefined;
        const hitSweetSpot =
          isParkLanding &&
          s.z <= launchKicker.landingZStart! &&
          s.z >= launchKicker.landingZEnd! &&
          Math.abs(s.x - launchKicker.x) <= launchKicker.width * 1.25;
        const knuckledShort = isParkLanding && s.z > launchKicker.landingZStart!;
        const overshotDeep = isParkLanding && s.z < launchKicker.landingZEnd!;
        const harshKnuckleCrash =
          knuckledShort &&
          difficulty !== "easy" &&
          (s.lastLaunchQuality === "knuckled" || yawMisalignRad > 0.36);

        if (landedSideways || (landedMidFlip && difficulty !== "easy") || harshKnuckleCrash) {
          const degOff = Math.round((Math.max(yawMisalignRad, pitchMisalignRad) * 180) / Math.PI);
          const fallPenalty = difficulty === "pro" ? 500 : difficulty === "easy" ? 200 : 350;
          s.runScore = Math.max(0, s.runScore - fallPenalty);
          s.phase = "wipeout";
          s.wipeoutCause = "landing";
          s.wipeoutDuration = 1.45;
          s.wipeoutTimer = s.wipeoutDuration;
          s.crashes += 1;
          s.flowStreak = 0;
          s.gateCombo = 0;
          s.crouchCharge = 0;
          s.boostTimer = 0;
          spawnBurst(ctx, s.x, newTerrain.height + 0.45, s.z, "#ffffff", 1.5);
          setBanner(
            s,
            harshKnuckleCrash
              ? `💥 KNUCKLED SHORT! -${fallPenalty} PTS · SQUARE UP & RELEASE [SPACE] AT LIP!`
              : landedMidFlip
                ? `💥 LANDED MID-FLIP (${degOff}° OFF)! -${fallPenalty} PTS`
                : `💥 CAUGHT AN EDGE (${degOff}° OFF)! -${fallPenalty} PTS`,
            "warn",
            1.9,
          );
        } else {
          // Determine net half-turns (180°/360°/540°/720°): odd 180° flips you cleanly into/out of SWITCH!
          const netHalfTurns = Math.round(s.airSpinRad / Math.PI);
          const toggledSwitch = Math.abs(netHalfTurns) % 2 === 1;
          const startedSwitch = s.switchLaunch;
          if (toggledSwitch) {
            s.isSwitch = !s.isSwitch;
          }

          const spins180 = Math.round(s.airSpinTotalRad / Math.PI);
          const flips360 = Math.round(Math.abs(s.airPitchTweak) / (Math.PI * 2));
          const hasGrab = s.grabHoldSec >= 0.12;
          const bigTrick = isRealCliffDrop || s.airPeakHeightM > 0.55 || hasGrab || isParkLanding || spins180 >= 1 || flips360 >= 1;

          if (bigTrick) {
            const grabPts = hasGrab ? Math.round(280 + s.grabHoldSec * 220) : 0;
            const spinPts = spins180 * 240;
            const flipPts = flips360 * 420;
            const cliffPts = isRealCliffDrop ? Math.round(350 + verticalCliffDropM * 75) : 0;
            const sweetSpotPts = hitSweetSpot ? 450 : 0;
            const rawAirPts =
              (isRealCliffDrop ? cliffPts : 160 + Math.round(s.airPeakHeightM * 90)) +
              spinPts +
              flipPts +
              grabPts +
              sweetSpotPts;
            // Switch takeoffs & landings earn a +25% freestyle style bonus!
            const airPts = Math.round(rawAirPts * (startedSwitch || s.isSwitch ? 1.25 : 1.0));

            s.airsLanded += 1;
            if (hasGrab) s.grabsLanded += 1;
            if (hitSweetSpot) {
              s.sweetSpotsLanded += 1;
              s.speedMs = Math.min(styleP.maxCruiseMs + 1.5, s.speedMs + 1.6);
            } else if (knuckledShort) {
              s.speedMs = Math.max(styleP.minCruiseMs, s.speedMs * 0.74);
            } else if (overshotDeep) {
              s.speedMs = Math.max(styleP.minCruiseMs, s.speedMs * 0.86);
            }
            if (isRealCliffDrop) {
              s.cliffsDropped += 1;
              if (verticalCliffDropM > s.biggestCliffM) s.biggestCliffM = verticalCliffDropM;
            }
            awardPoints(s, airPts, true);
            spawnBurst(
              ctx,
              s.x,
              newTerrain.height + 0.25,
              s.z,
              hitSweetSpot ? "#10b981" : isRealCliffDrop ? "#38bdf8" : "#f0f9ff",
              hitSweetSpot || isRealCliffDrop ? 1.55 : 0.95,
            );

            const switchPrefix = startedSwitch ? "SWITCH " : "";
            const toSwitchTag = toggledSwitch && s.isSwitch ? " → SWITCH" : "";
            const flipStr = flips360 >= 1 ? (s.airPitchTweak > 0 ? "BACKFLIP " : "FRONTFLIP ") : "";
            const spinStr = spins180 >= 1 ? `${spins180 * 180}° ` : "";
            const grabStr = hasGrab && s.grabNameEarned ? `${s.grabNameEarned} ` : "";

            // Record stomped big tricks & cliff drops for the post-run Big Line Highlight Reel!
            if (!knuckledShort) {
              const approxAirSec = clamp(0.75 + Math.sqrt(Math.max(0.5, s.airPeakHeightM)) * 0.65, 0.9, 2.8);
              const hlTitle = isRealCliffDrop
                ? `🦅 ${switchPrefix}CLIFF ${flipStr}${spinStr}${grabStr}`.trim()
                : `${hasGrab ? "✋" : flips360 >= 1 ? "🌀" : "🏔️"} ${switchPrefix}${flipStr}${spinStr}${grabStr || "BIG AIR"}`.trim();
              const hlSub = [
                hitSweetSpot ? "🎯 SWEET SPOT" : isRealCliffDrop ? `${verticalCliffDropM.toFixed(1)}m CLIFF DROP` : `${s.airPeakHeightM.toFixed(1)}m AIR`,
                toSwitchTag ? "LANDED SWITCH" : "",
              ]
                .filter(Boolean)
                .join(" · ");
              const weight =
                airPts +
                (flips360 > 0 ? 520 : 0) +
                (isRealCliffDrop ? 540 : 0) +
                (hasGrab ? 280 : 0) +
                (hitSweetSpot ? 260 : 0) +
                s.airPeakHeightM * 75;
              recordHighlightCandidate(
                ctx,
                isRealCliffDrop ? "cliff" : "jump",
                hlTitle,
                hlSub,
                airPts,
                weight,
                s.runTimeSec - approxAirSec - 1.35,
                s.runTimeSec - approxAirSec * 0.52,
                s.runTimeSec + 1.3,
              );
            }

            setBanner(
              s,
              isRealCliffDrop
                ? `🦅 STOMPED ${switchPrefix}CLIFF ${flipStr}${spinStr}${grabStr}${toSwitchTag}! +${airPts}`
                : hitSweetSpot
                  ? `🎯 SWEET SPOT! ${switchPrefix}${flipStr}${spinStr}${grabStr}${toSwitchTag} +${airPts}`
                  : knuckledShort
                    ? `⚠️ KNUCKLED SHORT — POP [SPACE] AT LIP NEXT JUMP! +${airPts}`
                    : overshotDeep
                      ? `🔥 DEEP TO FLAT! ${switchPrefix}${flipStr}${spinStr}${grabStr}+${airPts}`
                      : `🏔️ STOMPED ${switchPrefix}${flipStr}${spinStr}${grabStr || "AIR"}${toSwitchTag}! +${airPts}`,
              knuckledShort ? "warn" : "boost",
              1.85,
            );
          }
        }
      }
      s.inCliffDrop = false;
      s.switchLaunch = false;
      s.activeLaunchKickerId = -1;
      s.lastLaunchQuality = "none";
      s.airSpinRad = 0;
      s.airSpinTotalRad = 0;
      s.airPitchTweak = 0;
      s.airPeakHeightM = 0;
      s.grabHoldSec = 0;
      s.grabNameEarned = "";
      s.activeGrab = "none";
      s.wasAirborne = false;
      s.railTransferCombo = 0;
    }
  }

  // Big Mountain Auto-View Hold Timer (#9)
  if (s.inCliffDrop) {
    s.cliffCamHoldTimer = 1.6;
  } else if (s.cliffCamHoldTimer > 0) {
    s.cliffCamHoldTimer = Math.max(0, s.cliffCamHoldTimer - dt);
  }

  s.y = newTerrain.height;
  // Signed directional pitch along rider travel direction so skis/board tilt UP with jump ramps
  // instead of stabbing nose-down through kickers or absorbing steep cross-slope angles!
  const fwdX = Math.sin(s.headingRad);
  const fwdZ = -Math.cos(s.headingRad);
  const forwardSlope =
    -(newTerrain.nx * fwdX + newTerrain.nz * fwdZ) / Math.max(0.22, newTerrain.ny);
  const targetPitch =
    s.airHeightM > 0.12
      ? clamp(Math.atan2(s.airVy, Math.max(4, s.speedMs)) * 0.45, -0.45, 0.35)
      : clamp(Math.atan(forwardSlope) * 0.92, -0.72, 0.52);
  s.pitchRad += (targetPitch - s.pitchRad) * expDamp(15, dt);
  const targetRoll = s.edgeLean * (isSki ? 0.58 : 0.72) * (0.6 + Math.min(0.5, s.speedMs / 30));
  s.rollRad += (targetRoll - s.rollRad) * expDamp(10, dt);

  const carveSpray = Math.abs(s.edgeLean) * Math.min(1, s.speedMs / 18);
  const brakeSpray = s.speedCheckBlend * Math.min(1.25, s.speedMs / 10);
  const powBonus = 0.65 + newTerrain.powderMask * 0.75;
  s.sprayIntensity =
    s.airHeightM > 0.2
      ? 0
      : clamp((carveSpray * 0.85 + brakeSpray + (s.boostTimer > 0 ? 0.35 : 0)) * powBonus, 0, 1.45);

  s.verticalDropM = Math.max(0, ctx.world.summitElevationM - s.y);
  s.progressPct = clamp((-s.z / RUN_LENGTH) * 100, 0, 100);

  if (Math.abs(s.edgeLean) > 0.32 && s.speedMs > 12) {
    awardPoints(s, dt * (28 + s.speedMs * 1.4), true);
  }

  if (s.z < -1025 && s.z > -1060 && s.bannerTimer <= 0.1) {
    setBanner(
      s,
      "🚡 BASE SKI LIFT ENTRANCE AHEAD — SPEED CHECK [↓] & AIM RIGHT!",
      "lift",
      2.2,
    );
  }

      // ── 5. STEP GATES, RAILS, PICKUPS, TREES, JERRYS & BEARS ────────────────
  stepWorldEntities(s, dt, simTime, config, difficulty, handling, ctx, steerInput);
  recordReplayFrame(s, ctx);

  // ── 6. BASE LIFT ENTRANCE / FINISH CHECK ────────────────────────────────
  if (s.z <= BASE_LIFT_Z + 14 && Math.abs(s.x - LIFT_X) <= LIFT_CORRAL_HALF_WIDTH) {
    s.porcupineRescue.active = false;
    s.porcupineRescue.phase = "idle";
    s.phase = "lift_load";
    s.liftProgress = 0;
    s.airHeightM = 0;
    s.onRail = false;
    s.isSwitch = false;
    setBanner(s, "🚡 LIFT CAUGHT! +1,500 — HOPPING ON CHAIRLIFT!", "lift", 3.0);
    spawnBurst(ctx, s.x, s.y + 0.5, s.z, "#38bdf8", 1.1);
  } else if (s.z <= BASE_LIFT_Z - 4) {
    s.porcupineRescue.active = false;
    s.porcupineRescue.phase = "idle";
    s.phase = "finished";
    setBanner(s, "🏔️ BASE LODGE FINISH!", "lift", 2.8);
    finalizeRun(s, config, false);
  }

  return s;
}

function triggerWipeout(
  s: SnowSimState,
  ctx: SnowSimContext,
  cause: SnowSimState["wipeoutCause"],
  difficulty: Difficulty,
  msg: string,
) {
  if (s.immunityTimer > 0) {
    spawnBurst(ctx, s.x, s.y + 0.8, s.z, "#38bdf8", 1.0);
    return;
  }

  if (cause === "bear") {
    s.snowballs = 0;
    s.snowballChargePts = 0;
  }

  if (difficulty === "easy") {
    const closePenalty = 150;
    s.runScore = Math.max(0, s.runScore - closePenalty);
    s.speedMs = Math.max(7.5, s.speedMs * 0.68);
    spawnBurst(ctx, s.x, s.y + 0.6, s.z, "#e0f2fe", 0.8);
    setBanner(
      s,
      cause === "bear"
        ? "🐻 BEAR ATE YOU & STOLE YOUR SNOWBALLS!"
        : `😅 CLOSE CALL (${cause.toUpperCase()}) · -${closePenalty} PTS`,
      "warn",
      cause === "bear" ? 2.2 : 1.25,
    );
    return;
  }

  const basePenalty = cause === "bear" || cause === "moose" ? 500 : 400;
  const fallPenalty = difficulty === "pro" ? basePenalty + 150 : basePenalty;
  s.runScore = Math.max(0, s.runScore - fallPenalty);
  s.phase = "wipeout";
  s.wipeoutCause = cause;
  s.wipeoutDuration = cause === "bear" ? 1.8 : 1.4;
  s.wipeoutTimer = s.wipeoutDuration;
  s.crashes += 1;
  s.flowStreak = 0;
  s.gateCombo = 0;
  s.crouchCharge = 0;
  s.boostTimer = 0;
  spawnBurst(ctx, s.x, s.y + 0.7, s.z, "#ffffff", 1.4);
  setBanner(
    s,
    cause === "bear"
      ? "🐻 BEAR ATE YOU & STOLE YOUR SNOWBALLS!"
      : `${msg} (-${fallPenalty} PTS)`,
    "warn",
    cause === "bear" ? 2.2 : 1.9,
  );
}

function stepWorldEntities(
  s: SnowSimState,
  dt: number,
  simTime: number,
  config: MountainConfig,
  difficulty: Difficulty,
  handling: GearHandlingProfile,
  ctx: SnowSimContext,
  steerInput = 0,
) {
  const { world, projectiles } = ctx;
  const ridingActive = s.phase === "riding";
  const vehicleInvincible =
    s.ridingAnimalKind !== "none" ||
    (s.porcupineRescue.active && s.porcupineRescue.phase === "driving");

  // ── A. Park Rail & Fallen Timber Log Engagement + Solid Collision! ──
  if (ridingActive && !s.onRail && !vehicleInvincible) {
    const riderWorldY = s.y + s.airHeightM;
    for (const r of world.rails) {
      if (s.z <= r.zStart + 0.9 && s.z >= r.zEnd - 0.3) {
        const dx = s.x - r.x;
        const absDx = Math.abs(dx);
        const isLog = r.style === "log";
        const isPotentialTransfer =
          s.lastRailExitTimer > 0 && s.lastRailId >= 0 && r.id !== s.lastRailId;
        const topHalfW =
          (r.style === "box" ? 0.96 : isLog ? 0.94 : 0.76) +
          (isPotentialTransfer ? 0.34 : 0) +
          (r.isCreekLog ? 0.22 : 0);
        const solidHalfW = r.style === "box" ? 0.82 : isLog ? 0.56 : 0.44;
        if (absDx >= topHalfW) continue;

        const railY = sampleRailSurfaceY(
          r,
          clamp(s.z, r.zEnd, r.zStart),
          config,
          world.kickers,
          world.cliffBands,
        );
        const heightOverRail = riderWorldY - railY;

        // 1. Cleanly jumped or landed from a kicker/rail onto the TOP surface of the rail / fallen timber log!
        const sameRailCooldown = s.railCooldown > 0 && r.id === s.lastRailId;
        const maxTopBand = (isLog ? 0.85 : 0.65) + (isPotentialTransfer ? 0.35 : 0);
        if (
          !sameRailCooldown &&
          s.z >= r.zEnd + 1.2 &&
          s.airHeightM >= 0.16 &&
          heightOverRail >= -0.4 &&
          heightOverRail <= maxTopBand
        ) {
          if (s.airVy > 2.2 && heightOverRail > 0.12 && !isPotentialTransfer) continue;

          const fromKicker = s.activeLaunchKickerId >= 0;
          // Seamlessly preserve your exact touch-down X position, lateral momentum & mid-air spin angle!
          s.onRail = true;
          s.activeRailId = r.id;
          s.railGrindSec = 0;
          s.railGrindPts = fromKicker && isLog ? 380 : 0;
          s.railTweakYaw = s.airSpinRad;
          s.railVx = clamp(s.vx * (isPotentialTransfer ? 0.25 : 0.45), -4.2, 4.2);
          s.edgeLean = steerInput * 0.6;
          s.headingRad = 0;
          s.airVy = 0;
          s.airSpinRad = 0;
          s.activeLaunchKickerId = -1;
          s.wasAirborne = false;
          s.activeGrab = "none";
          spawnBurst(
            ctx,
            s.x,
            railY + 0.08,
            s.z,
            isPotentialTransfer ? "#facc15" : isLog ? "#e7d4b5" : "#fde047",
            isPotentialTransfer ? 1.4 : isLog ? 1.0 : 0.8,
          );

          if (r.isCreekLog) {
            s.creekLogsGrinded += 1;
            awardPoints(s, 500, true);
            recordHighlightCandidate(
              ctx,
              "rail",
              "🪵 CREEK CANYON LOG GRIND!",
              "BRIDGED THE CANYON · +500",
              500,
              1120,
              s.runTimeSec - 1.5,
              s.runTimeSec,
              s.runTimeSec + 1.5,
            );
          }

          if (isPotentialTransfer) {
            s.railTransferCombo += 1;
            s.railTransfers += 1;
            s.lastRailExitTimer = 0;
            const bonus = 750 * s.railTransferCombo;
            awardPoints(s, bonus, true);
            recordHighlightCandidate(
              ctx,
              "rail",
              `⚡ RAIL TRANSFER ×${s.railTransferCombo}!`,
              `RAIL-TO-RAIL COMBO · +${bonus}`,
              bonus,
              bonus + 560,
              s.runTimeSec - 1.8,
              s.runTimeSec,
              s.runTimeSec + 1.5,
            );
            setBanner(
              s,
              `⚡ RAIL-TO-RAIL TRANSFER x${s.railTransferCombo}! +${bonus}`,
              "power",
              1.85,
            );
          } else if (r.isCreekLog) {
            setBanner(s, "🪵 LOG GRIND OVER CREEK! +500", "boost", 1.75);
          } else {
            setBanner(
              s,
              isLog
                ? fromKicker
                  ? "🪵🔥 KICKER TO LOG SLIDE! +380 · ←/→ SPIN · RELEASE [SPACE] POP!"
                  : "🪵 LOG SLIDE! ←/→ SPIN · RELEASE [SPACE] POP OFF!"
                : "🛹 ON THE RAIL! ←/→ SPIN · RELEASE [SPACE] POP OFF!",
              "boost",
              1.45,
            );
          }
          break;
        }

        // 2. Solid physical collision if skiing on snow (or too low) straight into the rail/box/log!
        if (s.z <= r.zStart + 0.35 && absDx < solidHalfW && heightOverRail < -0.14) {
          const pushSide = dx >= 0 ? 1 : -1;
          s.x = r.x + pushSide * (solidHalfW + 0.28);
          s.vx = pushSide * Math.max(2.5, Math.abs(s.vx));
          s.headingRad = clamp(pushSide * 0.38, -0.65, 0.65);
          spawnBurst(ctx, r.x + pushSide * solidHalfW, railY - 0.15, s.z, isLog ? "#d6b48c" : "#fde047", 0.9);

          const headOnHit = absDx < solidHalfW * 0.68 && s.speedMs > 8.0;
          if (headOnHit && s.immunityTimer <= 0) {
            s.speedMs = Math.min(s.speedMs, 3.2);
            triggerWipeout(
              s,
              ctx,
              "rock",
              difficulty,
              isLog
                ? "🪵 SLAMMED INTO A FALLEN LOG! JUMP [SPACE] ONTO IT!"
                : "💥 SLAMMED INTO THE RAIL! RELEASE [SPACE] TO JUMP ONTO IT!",
            );
          } else {
            s.speedMs = Math.max(4.5, s.speedMs * 0.74);
            if (s.bannerTimer <= 0.2) {
              setBanner(
                s,
                isLog ? "🪵 BUMPED THE LOG — JUMP [SPACE] TO GRIND IT!" : "🛹 BUMPED THE RAIL — JUMP [SPACE] ONTO IT!",
                "warn",
                1.1,
              );
            }
          }
          break;
        }
      }
    }
  }

  // ── B. Giant Slalom Racing Gates! ───────────────────────────────────────
  if (ridingActive) {
    for (const g of world.gates) {
      if (g.passed || g.clipped) continue;
      // Check when rider crosses the gate's Z plane
      if (s.z <= g.z + 0.6 && s.z >= g.z - 2.8) {
        const dx = Math.abs(s.x - g.x);
        const halfW = g.width * 0.5;
        if (dx <= halfW - 0.55) {
          // Cleanly threaded the racing gate!
          g.passed = true;
          s.gatesCleared += 1;
          s.gateCombo = Math.min(8, s.gateCombo + 1);
          const pts = 300 + s.gateCombo * 120;
          awardPoints(s, pts, true);
          spawnBurst(ctx, g.x, g.y + 1.2, g.z, g.color === "red" ? "#f43f5e" : "#38bdf8", 0.85);
          setBanner(
            s,
            `🏁 GATE #${g.number} CLEARED ×${s.gateCombo}! +${pts}`,
            "boost",
            1.25,
          );
        } else if (Math.abs(dx - halfW) <= 0.85 && s.airHeightM < 2.2) {
          // Clipped the slalom gate post!
          g.clipped = true;
          s.gateCombo = 0;
          spawnBurst(ctx, s.x, s.y + 1.0, g.z, g.color === "red" ? "#fb7185" : "#60a5fa", 0.95);
          if (s.immunityTimer <= 0 && difficulty !== "easy") {
            s.speedMs = Math.max(7.5, s.speedMs * 0.74);
            setBanner(s, "🚩 CLIPPED RACING GATE! USE [↓] SPEED CHECK TO LINE UP!", "warn", 1.45);
          } else {
            setBanner(s, "🚩 BRUSHED GATE POLE — KEEP CARVING!", "neutral", 1.0);
          }
        }
      } else if (s.z < g.z - 3.5 && !g.passed) {
        // Missed gate resets gate combo silently
        if (Math.abs(s.x - g.x) < 26) {
          s.gateCombo = 0;
        }
      }
    }
  }

  // ── C. Snowball Power-Up Pickups ────────────────────────────────────────
  for (const p of world.pickups) {
    if (p.collected) continue;
    p.spinPhase += dt * 2.6;
    if (!ridingActive) continue;
    const dx = p.x - s.x;
    const dz = p.z - s.z;
    if (dx * dx + dz * dz < 8.4) {
      p.collected = true;
      const gained = Math.min(2, s.maxSnowballs - s.snowballs);
      s.snowballs = Math.min(s.maxSnowballs, s.snowballs + 2);
      awardPoints(s, 250, false);
      spawnBurst(ctx, p.x, p.y, p.z, "#38bdf8", 1.15);
      setBanner(
        s,
        gained > 0
          ? `❄️ +${gained} SNOWBALLS! (${s.snowballs} READY · PRESS F)`
          : "❄️ SNOWBALL PACK FULL! +250 PTS",
        "power",
        1.5,
      );
    }
  }

  // ── D. Active Snowball Projectiles ──────────────────────────────────────
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const pr = projectiles[i];
    if (!pr.active) {
      projectiles.splice(i, 1);
      continue;
    }
    pr.life -= dt;
    pr.vy -= GRAVITY * 0.42 * dt;
    pr.x += pr.vx * dt;
    pr.y += pr.vy * dt;
    pr.z += pr.vz * dt;

    let hitSomething = false;

    for (const j of world.jerrys) {
      if (j.bonked) continue;
      const dx = pr.x - j.x;
      const dz = pr.z - j.z;
      if (dx * dx + dz * dz < 5.6) {
        const preVx = j.vx;
        const preVz = j.vz;
        j.bonked = true;
        j.bonkTimer = 2.6;
        const sideKick = j.x >= s.x ? 1 : -1;
        j.bonkVx = sideKick * 10.5 + pr.vx * 0.25;
        j.bonkVy = 6.2;
        j.bonkVz = pr.vz * 0.28;
        s.jerrysBonked += 1;
        s.immunityTimer = 4.0;
        s.immunityDuration = 4.0;
        awardPoints(s, 600, false);
        spawnBurst(ctx, j.x, j.y + 1.1, j.z, "#7dd3fc", 1.5);
        const sbRec = ctx.replaySnowballs.find((r) => r.id === pr.id);
        if (sbRec) {
          sbRec.endTime = s.runTimeSec;
          sbRec.hitX = j.x;
          sbRec.hitY = j.y + 1.1;
          sbRec.hitZ = j.z;
          sbRec.hitColor = "#7dd3fc";
        }
        ctx.replayJerryFreezes.push({
          jerryId: j.id,
          hitTime: s.runTimeSec,
          hitX: j.x,
          hitY: j.y,
          hitZ: j.z,
          bonkVx: j.bonkVx,
          bonkVy: j.bonkVy,
          bonkVz: j.bonkVz,
          preVx,
          preVz,
          headingRad: j.headingRad,
        });
        ctx.jerryFreezeTimes.push(s.runTimeSec);
        recordHighlightCandidate(
          ctx,
          "jerry_freeze",
          "🥶 JERRY FROZEN SOLID!",
          "DIRECT SNOWBALL HIT · FROST SHIELD",
          600,
          960 + s.jerrysBonked * 90,
          s.runTimeSec - 1.55,
          s.runTimeSec,
          s.runTimeSec + 1.65,
        );
        setBanner(
          s,
          "🥶 JERRY FROZEN! +600 · FROST IMMUNITY ACTIVE!",
          "power",
          1.9,
          "You're shielded from crashing while your Frost Aura glows!",
        );
        hitSomething = true;
        break;
      }
    }

    if (!hitSomething && world.liftJerrys.length > 0) {
      for (const lj of world.liftJerrys) {
        if (lj.state !== "riding") continue;
        const dx = pr.x - lj.x;
        const dy = pr.y - (lj.y + 0.8);
        const dz = pr.z - lj.z;
        if (Math.hypot(dx, dy, dz) < 2.4) {
          lj.state = "falling";
          lj.vy = 2.5;
          lj.vx = -3.5;
          lj.vz = pr.vz * 0.15;
          lj.fallTimer = 0;
          s.liftJerrysKnocked += 1;
          awardPoints(s, 400, false);
          spawnBurst(ctx, lj.x, lj.y + 0.8, lj.z, "#7dd3fc", 1.6);
          const sbRec = ctx.replaySnowballs.find((r) => r.id === pr.id);
          if (sbRec) {
            sbRec.endTime = s.runTimeSec;
            sbRec.hitX = lj.x;
            sbRec.hitY = lj.y + 0.8;
            sbRec.hitZ = lj.z;
            sbRec.hitColor = "#7dd3fc";
          }
          recordHighlightCandidate(
            ctx,
            "jerry_freeze",
            "🎯 CHAIRLIFT JERRY SNIPE!",
            "KNOCKED OFF THE LIFT · +400",
            400,
            1240,
            s.runTimeSec - 1.5,
            s.runTimeSec,
            s.runTimeSec + 1.8,
          );
          setBanner(s, "🎯 KNOCKED JERRY OFF THE CHAIRLIFT! +400", "power", 2.0);
          hitSomething = true;
          break;
        }
      }
    }

    if (!hitSomething) {
      for (const b of world.bears) {
        if (b.state === "frozen" || b.state === "disappeared" || b.state === "ridden") continue;
        const dx = pr.x - b.x;
        const dz = pr.z - b.z;
        if (dx * dx + dz * dz < 7.8) {
          const hadJerry = b.grabbedJerryId >= 0;
          if (hadJerry) {
            const gj = world.jerrys.find((jr) => jr.id === b.grabbedJerryId);
            if (gj) {
              gj.grabbedByBearId = -1;
              gj.bonked = false;
              gj.bonkTimer = 0;
              const toTrail = Math.sign(getTrailCenterX(gj.z) - gj.x) || 1;
              gj.x = clamp(gj.x + toTrail * 2.4, -TRAIL_HALF_WIDTH + 4, TRAIL_HALF_WIDTH - 4);
              gj.y = sampleMountainHeight(gj.x, gj.z, config, world.kickers, world.cliffBands);
            }
            b.grabbedJerryId = -1;
            s.jerrysRescued += 1;
          }
          b.state = "frozen";
          b.freezeTimer = 1.35;
          b.vx = 0;
          b.vz = 0;
          s.bearsFrozen += 1;
          s.bearsEvaded += 1;
          s.immunityTimer = Math.max(s.immunityTimer, 4.0);
          s.immunityDuration = Math.max(s.immunityDuration, 4.0);
          const pts = hadJerry ? 750 : 450;
          awardPoints(s, pts, false);
          spawnBurst(ctx, b.x, b.y + 1.2, b.z, "#22d3ee", 1.75);
          spawnBurst(ctx, b.x, b.y + 1.5, b.z, "#bae6fd", 1.35);
          const sbRec = ctx.replaySnowballs.find((r) => r.id === pr.id);
          if (sbRec) {
            sbRec.endTime = s.runTimeSec;
            sbRec.hitX = b.x;
            sbRec.hitY = b.y + 1.3;
            sbRec.hitZ = b.z;
            sbRec.hitColor = "#22d3ee";
          }
          recordHighlightCandidate(
            ctx,
            "snowball",
            hadJerry ? "🦸 JERRY RESCUED FROM BEAR!" : "🧊 BEAR FROZEN!",
            hadJerry ? "BEAR FROZEN · JERRY FREED · +750" : "DIRECT SNOWBALL FREEZE · +450",
            pts,
            pts + 420,
            s.runTimeSec - 1.5,
            s.runTimeSec,
            s.runTimeSec + 1.6,
          );
          setBanner(
            s,
            hadJerry ? "🦸 JERRY RESCUED FROM BEAR! +750" : "🧊 BEAR FROZEN! +450",
            "power",
            2.1,
          );
          hitSomething = true;
          break;
        }
      }
    }

    if (!hitSomething) {
      for (const m of world.moose) {
        if (m.state === "stunned") continue;
        const dx = pr.x - m.x;
        const dz = pr.z - m.z;
        if (dx * dx + dz * dz < 8.4) {
          m.state = "stunned";
          m.stateTimer = 5.0;
          s.immunityTimer = 4.0;
          s.immunityDuration = 4.0;
          awardPoints(s, 750, false);
          spawnBurst(ctx, m.x, m.y + 1.6, m.z, "#bae6fd", 1.65);
          const sbRec = ctx.replaySnowballs.find((r) => r.id === pr.id);
          if (sbRec) {
            sbRec.endTime = s.runTimeSec;
            sbRec.hitX = m.x;
            sbRec.hitY = m.y + 1.6;
            sbRec.hitZ = m.z;
            sbRec.hitColor = "#bae6fd";
          }
          recordHighlightCandidate(
            ctx,
            "snowball",
            "🫎❄️ MOOSE SNOWBALL SNIPE!",
            "BULL MOOSE FROZEN · FROST IMMUNITY",
            750,
            1020,
            s.runTimeSec - 1.5,
            s.runTimeSec,
            s.runTimeSec + 1.55,
          );
          setBanner(s, "🫎❄️ MOOSE SNOWBALLED! +750 · FROST IMMUNITY ACTIVE!", "power", 2.0);
          hitSomething = true;
          break;
        }
      }
    }

    const groundY = sampleMountainHeight(pr.x, pr.z, config, world.kickers, world.cliffBands);
    if (hitSomething || pr.life <= 0 || pr.y < groundY - 0.2) {
      if (!hitSomething) {
        const impactY = Math.max(groundY + 0.1, pr.y);
        spawnBurst(ctx, pr.x, impactY, pr.z, "#e0f2fe", 0.55);
        const sbRec = ctx.replaySnowballs.find((r) => r.id === pr.id);
        if (sbRec) {
          sbRec.endTime = s.runTimeSec;
          sbRec.hitX = pr.x;
          sbRec.hitY = impactY;
          sbRec.hitZ = pr.z;
          sbRec.hitColor = "#e0f2fe";
        }
      }
      projectiles.splice(i, 1);
    }
  }

  // ── E. Granite Rock Outcrops & Chute Threading! ─────────────────────────
  if (ridingActive && !s.onRail) {
    for (const c of world.chutes) {
      if (c.passed) continue;
      if (s.z <= c.z + 0.8 && s.z >= c.z - 4.0) {
        if (Math.abs(s.x - c.x) <= c.width * 0.56) {
          c.passed = true;
          s.chutesThreaded += 1;
          s.chuteExitCheckTimer = 2.6; // Reward cutting speed cleanly right after exiting the couloir!
          const straightBonus = Math.abs(s.headingRad) < 0.32 ? 520 : 400;
          awardPoints(s, straightBonus, true);
          spawnBurst(ctx, c.x, s.y + 0.7, c.z, "#38bdf8", 1.0);
          setBanner(
            s,
            `🪨 COULOIR STRAIGHTLINED! +${straightBonus} — CUT SPEED [↓] NOW!`,
            "boost",
            1.65,
          );
        }
      }
    }

    for (const rk of world.rocks) {
      const dz = Math.abs(rk.z - s.z);
      if (dz > rk.rz + 2.0) continue;
      const dx = Math.abs(rk.x - s.x);
      if (dx > rk.rx + 2.0) continue;
      if (dx < rk.rx + 0.35 && dz < rk.rz + 0.35 && s.airHeightM < rk.ry * 0.68) {
        if (s.immunityTimer > 0 || vehicleInvincible) {
          const pushX = s.x >= rk.x ? 1 : -1;
          s.x = rk.x + pushX * (rk.rx + 0.6);
          spawnBurst(ctx, rk.x, rk.y + 1.0, rk.z, "#7dd3fc", 0.9);
        } else {
          triggerWipeout(
            s,
            ctx,
            "rock",
            difficulty,
            "🪨 CLIPPED A GRANITE BOULDER! READ YOUR LINE & CARVE THROUGH THE CHUTE!",
          );
          break;
        }
      }
    }
  }

  // ── E2. Trees (Solid cone-matched collision — impossible to ski or fly through pine trees!) ──
  if (ridingActive && !s.onRail) {
    for (const t of world.trees) {
      const dz = s.z - t.z;
      if (Math.abs(dz) > 5.5) continue;
      const dx = s.x - t.x;
      if (Math.abs(dx) > 5.5) continue;
      const dist = Math.hypot(dx, dz);

      const treeHeight = 7.4 * t.scale;
      const riderCenterH = s.airHeightM + 0.9;
      if (riderCenterH < treeHeight) {
        // Match the actual 3D pine bough cone radius (tapers naturally from wide lower boughs up to crown)
        const heightFrac = clamp((riderCenterH - 1.1 * t.scale) / (6.3 * t.scale), 0, 1);
        const visualTreeRadius = Math.max(0.55 * t.scale, 1.85 * t.scale * (1 - heightFrac * 0.68));
        const hitRadius = visualTreeRadius + 0.34;

        if (dist < hitRadius) {
          // ALWAYS push the skier cleanly OUTSIDE the solid tree so they never ghost through it!
          const nx = dist > 0.01 ? dx / dist : s.x >= t.x ? 1 : -1;
          const nz = dist > 0.01 ? dz / dist : 1;
          const safeDist = hitRadius + 0.25;
          s.x = t.x + nx * safeDist;
          s.z = t.z + nz * safeDist;

          if (s.immunityTimer > 0 || vehicleInvincible) {
            s.speedMs = Math.max(5.5, s.speedMs * 0.88);
            s.headingRad = clamp(nx * 0.45, -0.8, 0.8);
            spawnBurst(ctx, t.x, t.y + 1.4, t.z, "#7dd3fc", 0.9);
          } else {
            s.speedMs = Math.min(s.speedMs, 2.8);
            s.vx = nx * 2.4;
            s.vz = nz * 2.4;
            s.headingRad = clamp(nx * 0.55, -0.9, 0.9);
            triggerWipeout(s, ctx, "tree", difficulty, "🌲 YARD SALE! HIT AN ALPINE PINE!");
            break;
          }
        } else if (!t.nearMissed && dist < hitRadius + 1.75 && s.speedMs > 10.5 && s.z < t.z) {
          t.nearMissed = true;
          s.treesThreaded += 1;
          awardPoints(s, 180, true);
          if (s.bannerTimer <= 0.15) {
            setBanner(s, "🌲 TREE THREAD! +180", "boost", 1.0);
          }
        }
      }
    }
  }

  // ── F. Jerrys ───────────────────────────────────────────────────────────
  const jerrySpeedScale = difficulty === "pro" ? 1.22 : difficulty === "mid" ? 1.0 : 0.78;
  for (const j of world.jerrys) {
    // If a bear grabbed this Jerry, the bear carries them off into the woods!
    if (j.grabbedByBearId >= 0) continue;

    if (j.bonked) {
      j.bonkTimer = Math.max(0, j.bonkTimer - dt);
      j.bonkVy -= GRAVITY * 1.4 * dt;
      j.x += j.bonkVx * dt;
      j.z += j.bonkVz * dt;
      const gy = sampleMountainHeight(j.x, j.z, config, world.kickers);
      j.y = Math.max(gy, j.y + j.bonkVy * dt);
      if (j.y <= gy + 0.05) {
        j.bonkVx *= Math.max(0, 1 - dt * 3.5);
        j.bonkVz *= Math.max(0, 1 - dt * 3.5);
      }
      continue;
    }

    const relZ = s.z - j.z;
    if (Math.abs(relZ) > 135) continue;

    if (j.archetype === "pizza_weaver") {
      j.z += j.vz * jerrySpeedScale * dt;
      const sway = Math.sin(simTime * j.swayFreq + j.phase) * j.swayAmp;
      const targetX = clamp(
        getTrailCenterX(j.z) + (j.baseX - getTrailCenterX(j.z)) * 0.4 + sway,
        -38,
        34,
      );
      j.vx = (targetX - j.x) * 2.2;
      j.x += j.vx * dt;
      j.headingRad = Math.atan2(j.vx, -j.vz);
    } else if (j.archetype === "sideslip_scraper") {
      j.z += j.vz * 0.72 * jerrySpeedScale * dt;
      const sway = Math.sin(simTime * j.swayFreq * 1.15 + j.phase) * j.swayAmp;
      let targetX = j.baseX + sway;
      if (relZ > 6 && relZ < 36 && Math.abs(s.x - j.x) < 16) {
        targetX = targetX * 0.55 + s.x * 0.45;
      }
      targetX = clamp(targetX, -36, 32);
      j.vx = (targetX - j.x) * 2.4;
      j.x += j.vx * dt;
      j.headingRad = Math.atan2(j.vx, -Math.min(-1.5, j.vz));
    } else {
      j.vx = Math.sin(simTime * 2.2 + j.phase) * 0.35;
      j.x += j.vx * dt;
      j.headingRad = Math.sin(simTime * 1.1 + j.phase) * 0.3;
    }

    if (j.z < RUN_END_Z + 25) {
      j.z = RUN_END_Z + 25;
      j.vz = 0;
    }
    resolveWildlifeObstacleCollision(j, 0.55, world);
    j.y = sampleMountainHeight(j.x, j.z, config, world.kickers, world.cliffBands);

    if (!ridingActive) continue;
    const dx = j.x - s.x;
    const dz = j.z - s.z;
    const dist = Math.hypot(dx, dz);

    if (dist < (vehicleInvincible ? 2.15 : 1.65) && s.airHeightM < 1.8) {
      if (vehicleInvincible || s.immunityTimer > 0 || s.onRail) {
        j.bonked = true;
        j.bonkTimer = 2.4;
        j.bonkVx = (j.x >= s.x ? 1 : -1) * 11.5;
        j.bonkVy = 5.8;
        j.bonkVz = s.vz * 0.35;
        s.jerrysBonked += 1;
        awardPoints(s, 450, false);
        spawnBurst(ctx, j.x, j.y + 1.0, j.z, vehicleInvincible ? "#fde047" : "#38bdf8", 1.35);
        setBanner(
          s,
          s.porcupineRescue.active && s.porcupineRescue.phase === "driving"
            ? "🛷 SNOWMOBILE SMASHED JERRY ASIDE! +450"
            : s.ridingAnimalKind !== "none"
              ? "🐾 ANIMAL MOUNT KNOCKED JERRY ASIDE! +450"
              : "🛡️ FROST SHIELD SMASHED JERRY! +450",
          "power",
          1.4,
        );
      } else {
        j.bonked = true;
        j.bonkTimer = 2.0;
        j.bonkVx = (j.x >= s.x ? 1 : -1) * 6.5;
        j.bonkVy = 3.5;
        j.bonkVz = s.vz * 0.25;
        triggerWipeout(
          s,
          ctx,
          "jerry",
          difficulty,
          "🤡 JERRY CUT YOU OFF! LAUNCH SNOWBALLS [F] NEXT TIME!",
        );
      }
    } else if (!j.nearMissed && dist < 4.4 && s.z < j.z - 0.6) {
      j.nearMissed = true;
      s.jerrysDodged += 1;
      awardPoints(s, 220, true);
      if (s.bannerTimer <= 0.15) {
        setBanner(s, "😎 JERRY DODGED! +220", "boost", 1.0);
      }
    }
  }

  // ── F2. Arcade Chairlift Jerrys (Synced with s.liftPhase, tumble when sniped!) ──
  for (const lj of world.liftJerrys) {
    if (lj.state === "riding") {
      const pos = getUphillChairWorldPos(
        lj.chairIndex,
        s.liftPhase,
        config,
        world.kickers,
        world.cliffBands,
      );
      lj.x = pos.x;
      lj.y = pos.y;
      lj.z = pos.z;
    } else if (lj.state === "falling") {
      lj.fallTimer += dt;
      lj.vy -= 18 * dt;
      lj.x += lj.vx * dt;
      lj.y += lj.vy * dt;
      lj.z += lj.vz * dt;
      lj.tumbleRad += 9.5 * dt;
      const groundY = sampleMountainHeight(lj.x, lj.z, config, world.kickers, world.cliffBands);
      if (lj.y <= groundY) {
        lj.y = groundY;
        lj.vx = 0;
        lj.vy = 0;
        lj.vz = 0;
        lj.state = "fallen";
        spawnBurst(ctx, lj.x, lj.y + 0.5, lj.z, "#f0f9ff", 1.35);
      }
    }
  }

  // ── G. Mountain Bears (Always grounded on snow, visibly spot you, then CHASE downhill!) ──
  let maxBearThreat = 0;
  let nearestBear = 999;
  const bearAggroDist =
    (difficulty === "pro" ? 64 : difficulty === "mid" ? 56 : 44) * Math.sqrt(config.bearActivity);
  const bearChaseSpeed =
    (difficulty === "pro" ? 16.5 : difficulty === "mid" ? 14.5 : 11.2) *
    (0.88 + config.bearActivity * 0.12);

  for (const b of world.bears) {
    if (b.state === "disappeared" || b.state === "ridden") continue;

    if (b.state === "frozen") {
      b.freezeTimer -= dt;
      b.vx = 0;
      b.vz = 0;
      b.y = sampleMountainHeight(b.x, b.z, config, world.kickers, world.cliffBands);
      if (b.freezeTimer <= 0) {
        spawnBurst(ctx, b.x, b.y + 1.0, b.z, "#67e8f9", 2.0);
        spawnBurst(ctx, b.x, b.y + 1.3, b.z, "#e0f2fe", 1.5);
        b.state = "disappeared";
      }
      continue;
    }

    const dx = s.x - b.x;
    const dz = s.z - b.z;
    const dist = Math.hypot(dx, dz);
    if (dist < nearestBear) nearestBear = dist;

    if (b.state === "stunned") {
      b.stateTimer = Math.max(0, b.stateTimer - dt);
      const retX = b.homeX - b.x;
      const retZ = b.homeZ - b.z;
      const rLen = Math.max(0.1, Math.hypot(retX, retZ));
      b.vx = (retX / rLen) * 5.2;
      b.vz = (retZ / rLen) * 5.2;
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      resolveWildlifeObstacleCollision(b, 1.0 * b.scale, world);
      b.headingRad = Math.atan2(b.vx, -b.vz);
      b.stridePhase += dt * 7;
      b.y = sampleMountainHeight(b.x, b.z, config, world.kickers, world.cliffBands);
      if (b.stateTimer <= 0) b.state = "patrol";
      continue;
    }

    if (dist > 165) {
      b.y = sampleMountainHeight(b.x, b.z, config, world.kickers, world.cliffBands);
      continue;
    }

    if (b.state === "carry_jerry") {
      // Comedic Bear-Kidnaps-Jerry Sprint! Bear hoists the kicking Jerry and lugs them toward the forest edge!
      b.stateTimer -= dt;
      b.stridePhase += dt * 13.5;
      const fleeSide = b.homeX >= 0 ? 1 : -1;
      const fleeTargetX = fleeSide * (TRAIL_HALF_WIDTH + 14);
      const fdx = fleeTargetX - b.x;
      const fdz = b.homeZ - b.z;
      const fLen = Math.max(0.1, Math.hypot(fdx, fdz));
      b.vx = (fdx / fLen) * 8.8;
      b.vz = (fdz / fLen) * 3.5;
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      resolveWildlifeObstacleCollision(b, 1.0 * b.scale, world);
      b.headingRad = Math.atan2(b.vx, -b.vz);
      b.y = sampleMountainHeight(b.x, b.z, config, world.kickers, world.cliffBands);

      const gj = world.jerrys.find((jr) => jr.id === b.grabbedJerryId);
      if (gj) {
        // Position the kicking Jerry hoisted right in front of the galloping bear's paws!
        gj.x = b.x + Math.sin(b.headingRad) * (1.25 * b.scale);
        gj.z = b.z - Math.cos(b.headingRad) * (1.25 * b.scale);
        gj.y = b.y + 1.45 * b.scale + Math.abs(Math.sin(b.stridePhase)) * 0.22;
        gj.headingRad = b.headingRad;
      }

      if (b.stateTimer <= 0 || Math.abs(b.x) > TRAIL_HALF_WIDTH + 10) {
        if (gj) {
          gj.grabbedByBearId = -1;
          gj.bonked = true;
          gj.bonkTimer = 0.01; // Carried away into the woods!
        }
        b.grabbedJerryId = -1;
        b.state = "stunned";
        b.stateTimer = 4.0;
      }
      continue;
    }

    if (b.state === "patrol") {
      b.stridePhase += dt * 3.8;
      const patrolOffset = Math.sin(simTime * 0.45 + b.id * 1.9) * 8.5;
      const targetX = clamp(b.homeX + patrolOffset * b.patrolDir, -45, 44);
      b.vx = (targetX - b.x) * 1.2;
      b.vz = 0;
      b.x += b.vx * dt;
      b.headingRad = b.vx >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;

      // Reliably spot & grab a nearby free Jerry to lug them sideways into the forest!
      let grabbedJerryNow = false;
      if (world.jerrys.length > 0 && dist < 120) {
        for (const j of world.jerrys) {
          if (j.bonked || j.grabbedByBearId >= 0) continue;
          const jDist = Math.hypot(j.x - b.x, j.z - b.z);
          if (jDist < 9.5) {
            b.state = "carry_jerry";
            b.stateTimer = 8.5;
            b.grabbedJerryId = j.id;
            j.grabbedByBearId = b.id;
            spawnBurst(ctx, j.x, j.y + 1.1, j.z, "#fef08a", 1.3);
            if (dist < 95) {
              setBanner(
                s,
                "🐻🤡 BEAR CARRYING JERRY INTO THE WOODS! SNOWBALL [F] TO RESCUE!",
                "power",
                2.5,
              );
            }
            grabbedJerryNow = true;
            break;
          } else if (jDist < 24 && (b.id + j.id) % 2 === 0) {
            const jdx = j.x - b.x;
            const jdz = j.z - b.z;
            b.vx = (jdx / Math.max(0.1, jDist)) * 12.0;
            b.vz = (jdz / Math.max(0.1, jDist)) * 12.0;
            b.x += b.vx * dt;
            b.z += b.vz * dt;
            b.headingRad = Math.atan2(b.vx, -b.vz);
            b.stridePhase += dt * 10;
            grabbedJerryNow = true;
            break;
          }
        }
      }

      // Spot the skier from the trees as they ski into range (give clear reaction window, never blindside!)
      if (
        !grabbedJerryNow &&
        ridingActive &&
        !vehicleInvincible &&
        dist < bearAggroDist &&
        s.z <= b.z + 24 &&
        s.z >= b.z - 18
      ) {
        b.state = "alert";
        b.stateTimer = 0.78;
        b.y = sampleMountainHeight(b.x, b.z, config, world.kickers, world.cliffBands);
        spawnBurst(ctx, b.x, b.y + 1.1, b.z, "#fef3c7", 0.85);
        setBanner(s, "🐻 BEAR SPOTTED YOU! HOLD [SPACE] TO TUCK & OUTRUN OR [F] SNOWBALL!", "warn", 1.8);
      }
    } else if (b.state === "alert") {
      // Visibly turns toward the skier and roars before launching the chase!
      b.stateTimer -= dt;
      b.vx *= Math.max(0, 1 - dt * 5);
      b.vz *= Math.max(0, 1 - dt * 5);
      b.headingRad = Math.atan2(dx, -dz);
      b.stridePhase += dt * 5.5;
      maxBearThreat = Math.max(maxBearThreat, 0.48);
      if (b.stateTimer <= 0) {
        b.state = "charge";
        b.stateTimer = 6.5;
      }
    } else if (b.state === "charge") {
      // Genuine downhill pursuit: bear accelerates smoothly out of the treeline & chases behind you!
      b.stateTimer -= dt;
      const chaseElapsed = 6.5 - b.stateTimer;
      const rampFrac = clamp(0.35 + chaseElapsed * 0.55, 0.35, 1.0);
      const curSpeed = bearChaseSpeed * rampFrac;
      b.stridePhase += dt * (9 + rampFrac * 6.5);

      // Aim directly at rider's position (never cheap head-on teleport intercept ahead of you!)
      const cLen = Math.max(0.01, Math.hypot(dx, dz));
      const desiredVx = (dx / cLen) * curSpeed;
      const desiredVz = Math.min(2.0, (dz / cLen) * curSpeed);
      b.vx += (desiredVx - b.vx) * expDamp(4.5, dt);
      b.vz += (desiredVz - b.vz) * expDamp(4.5, dt);
      b.x = clamp(b.x + b.vx * dt, -TRAIL_HALF_WIDTH, TRAIL_HALF_WIDTH);
      b.z = clamp(b.z + b.vz * dt, RUN_END_Z + 30, -20);
      b.headingRad = Math.atan2(b.vx, -b.vz);

      const threat = clamp(1 - dist / 46, 0.25, 1.0);
      maxBearThreat = Math.max(maxBearThreat, threat);

      // If a charging bear bumps right into an oblivious Jerry along the chase, ~50% chance it grabs the Jerry instead!
      if (world.jerrys.length > 0 && b.id % 2 === 0) {
        for (const j of world.jerrys) {
          if (j.bonked || j.grabbedByBearId >= 0) continue;
          if (Math.hypot(j.x - b.x, j.z - b.z) < 2.8) {
            b.state = "carry_jerry";
            b.stateTimer = 8.5;
            b.grabbedJerryId = j.id;
            j.grabbedByBearId = b.id;
            spawnBurst(ctx, j.x, j.y + 1.1, j.z, "#fef08a", 1.35);
            setBanner(s, "🐻🤡 BEAR GRABBED A JERRY! SNOWBALL [F] TO RESCUE!", "power", 2.4);
            break;
          }
        }
      }

      if (b.state === "charge" && (s.z < b.z - 28 || b.stateTimer <= 0)) {
        b.state = "stunned";
        b.stateTimer = 3.6;
        if (s.z < b.z - 24 && ridingActive) {
          s.bearsEvaded += 1;
          awardPoints(s, 450, true);
          setBanner(s, "🐻 BEAR OUTRUN! +450", "boost", 1.35);
        }
      }
    }

    resolveWildlifeObstacleCollision(b, 1.0 * b.scale, world);
    // CRITICAL: Always include world.cliffBands so bears ride cleanly ON TOP of Big Mountain snow!
    b.y = sampleMountainHeight(b.x, b.z, config, world.kickers, world.cliffBands);

    // Mount & Ride Bear when descending cleanly onto its back from mid-air!
    if (
      ridingActive &&
      !vehicleInvincible &&
      !s.onRail &&
      s.airHeightM > 0.25 &&
      s.airHeightM < 2.8 &&
      s.airVy <= 1.5 &&
      dist < 2.3
    ) {
      if (b.grabbedJerryId >= 0) {
        const gj = world.jerrys.find((jr) => jr.id === b.grabbedJerryId);
        if (gj) gj.grabbedByBearId = -1;
        b.grabbedJerryId = -1;
      }
      s.ridingAnimalKind = "bear";
      s.ridingAnimalId = b.id;
      s.ridingAnimalTimer = 8.0;
      b.state = "ridden";
      b.riddenTimer = 8.0;
      s.airHeightM = 0;
      s.airVy = 0;
      s.wasAirborne = false;
      s.inCliffDrop = false;
      s.activeGrab = "none";
      s.airSpinRad = 0;
      s.airPitchTweak = 0;
      s.animalsRidden += 1;
      awardPoints(s, 600, true);
      spawnBurst(ctx, b.x, b.y + 1.2, b.z, "#fbbf24", 1.5);
      recordHighlightCandidate(
        ctx,
        "speed",
        "🐻 BEAR RIDER!",
        "MOUNTED A GRIZZLY MID-AIR · +600",
        600,
        1420,
        s.runTimeSec - 1.4,
        s.runTimeSec,
        s.runTimeSec + 2.2,
      );
      setBanner(s, "🐻 RIDING A BEAR! +600", "power", 2.3);
      continue;
    }

    if (vehicleInvincible && dist < 14) {
      b.state = "stunned";
      b.stateTimer = Math.max(b.stateTimer, 3.5);
      continue;
    }

    if (ridingActive && b.state === "charge" && dist < 2.0 * b.scale && s.airHeightM < 1.9) {
      if (s.immunityTimer > 0) {
        b.state = "stunned";
        b.stateTimer = 4.0;
        s.bearsEvaded += 1;
        awardPoints(s, 650, false);
        spawnBurst(ctx, b.x, b.y + 1.2, b.z, "#38bdf8", 1.4);
        setBanner(s, "🛡️ FROST SHIELD REPELLED THE BEAR! +650", "power", 1.6);
      } else if (s.porcupineCharges > 0 && !s.porcupineRescue.active) {
        // Auto-trigger Porcupine Snowmobile Rescue right before the bear eats you!
        b.state = "stunned";
        b.stateTimer = 4.0;
        triggerPorcupineRescue(s, ctx, config, true);
      } else {
        b.state = "stunned";
        b.stateTimer = 3.2;
        triggerWipeout(
          s,
          ctx,
          "bear",
          difficulty,
          "🐻 BEAR ATE YOU & STOLE YOUR SNOWBALLS!",
        );
      }
    }
  }

  s.bearThreat = maxBearThreat;
  s.nearestBearDistM = nearestBear;

  // ── H. Stubborn Alpine Bull Moose (Actively steps laterally RIGHT into your lane ahead of you!) ──
  const mooseSpeed = difficulty === "pro" ? 8.6 : difficulty === "mid" ? 7.2 : 5.4;
  for (const m of world.moose) {
    if (m.state === "ridden") continue;

    const dx = s.x - m.x;
    const dz = s.z - m.z;
    const dist = Math.hypot(dx, dz);

    if (m.state === "stunned") {
      m.stateTimer = Math.max(0, m.stateTimer - dt);
      const fleeSide = m.homeX >= 0 ? 1 : -1;
      const targetX = clamp(m.homeX + fleeSide * 18, -46, 44);
      m.vx = (targetX - m.x) * 1.4;
      m.vz = 0;
      m.x += m.vx * dt;
      resolveWildlifeObstacleCollision(m, 1.1 * m.scale, world);
      m.headingRad = m.vx >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      m.stridePhase += dt * 7.5;
      m.y = sampleMountainHeight(m.x, m.z, config, world.kickers, world.cliffBands);
      if (m.stateTimer <= 0) m.state = "graze";
      continue;
    }

    if (dist > 140) {
      m.y = sampleMountainHeight(m.x, m.z, config, world.kickers, world.cliffBands);
      continue;
    }

    // Rider approaching uphill of the moose (`s.z > m.z`): moose stubbornly trots into your projected X path!
    if (ridingActive && !vehicleInvincible && dz > 5 && dz < 72 && Math.abs(dx) < 34) {
      if (m.state !== "block") {
        m.state = "block";
        m.stateTimer = 5.0;
        if (s.bannerTimer <= 0.25) {
          setBanner(s, "🫎 BULL MOOSE STEPPING INTO YOUR LINE! CARVE WIDE OR [F] SNOWBALL!", "warn", 1.7);
        }
      }
      // Predict rider's X position ~0.6s ahead and trot laterally right across their path!
      const interceptX = clamp(s.x + s.vx * 0.55, -TRAIL_HALF_WIDTH + 4, LIFT_X - 6);
      const errX = interceptX - m.x;
      if (Math.abs(errX) > 0.7) {
        const dir = Math.sign(errX);
        m.vx += (dir * mooseSpeed - m.vx) * expDamp(4.5, dt);
        m.stridePhase += dt * 9.5;
        m.headingRad = dir >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      } else {
        // Planted stubbornly right in your path facing uphill toward you!
        m.vx *= Math.max(0, 1 - dt * 6);
        m.headingRad = Math.PI;
        m.stridePhase += dt * 2.5;
      }
      m.x = clamp(m.x + m.vx * dt, -TRAIL_HALF_WIDTH + 3, LIFT_X - 5);
    } else {
      m.state = "graze";
      const wanderX = m.homeX + Math.sin(simTime * 0.35 + m.id * 2.3) * 5.5;
      m.vx = (wanderX - m.x) * 0.9;
      m.x += m.vx * dt;
      m.stridePhase += dt * 3.0;
      m.headingRad = m.vx >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    }

    resolveWildlifeObstacleCollision(m, 1.1 * m.scale, world);
    m.y = sampleMountainHeight(m.x, m.z, config, world.kickers, world.cliffBands);

    if (!ridingActive) continue;

    // Mount & Ride Moose when descending cleanly onto its back from mid-air!
    if (
      !vehicleInvincible &&
      !s.onRail &&
      s.airHeightM > 0.25 &&
      s.airHeightM < 2.8 &&
      s.airVy <= 1.5 &&
      dist < 2.3
    ) {
      s.ridingAnimalKind = "moose";
      s.ridingAnimalId = m.id;
      s.ridingAnimalTimer = 8.0;
      m.state = "ridden";
      m.riddenTimer = 8.0;
      s.airHeightM = 0;
      s.airVy = 0;
      s.wasAirborne = false;
      s.inCliffDrop = false;
      s.activeGrab = "none";
      s.airSpinRad = 0;
      s.airPitchTweak = 0;
      s.animalsRidden += 1;
      awardPoints(s, 600, true);
      spawnBurst(ctx, m.x, m.y + 1.4, m.z, "#fbbf24", 1.5);
      recordHighlightCandidate(
        ctx,
        "speed",
        "🦌 MOOSE RIDER!",
        "MOUNTED A BULL MOOSE MID-AIR · +600",
        600,
        1420,
        s.runTimeSec - 1.4,
        s.runTimeSec,
        s.runTimeSec + 2.2,
      );
      setBanner(s, "🦌 RIDING A MOOSE! +600", "power", 2.3);
      continue;
    }

    // Solid physical moose collision!
    const hitRadius = 1.95 * m.scale;
    if (dist < hitRadius && s.airHeightM < 2.25) {
      const nx = dist > 0.01 ? dx / dist : 1;
      const nz = dist > 0.01 ? dz / dist : 1;
      s.x = m.x + nx * (hitRadius + 0.35);
      s.z = m.z + nz * (hitRadius + 0.35);

      if (vehicleInvincible || s.immunityTimer > 0) {
        m.state = "stunned";
        m.stateTimer = 4.5;
        awardPoints(s, 550, false);
        spawnBurst(ctx, m.x, m.y + 1.5, m.z, vehicleInvincible ? "#fde047" : "#38bdf8", 1.35);
        setBanner(
          s,
          vehicleInvincible ? "🐾 BOUNCED THE MOOSE ASIDE! +550" : "🛡️ FROST SHIELD BOUNCED THE MOOSE! +550",
          "power",
          1.5,
        );
      } else {
        m.state = "stunned";
        m.stateTimer = 3.2;
        s.speedMs = Math.min(s.speedMs, 2.5);
        triggerWipeout(
          s,
          ctx,
          "moose",
          difficulty,
          "🫎 ANTLERED BY A BULL MOOSE! CARVE WIDE OR SNOWBALL IT [F]!",
        );
      }
    } else if (!m.dodged && dist < 7.5 && s.z < m.z - 2.0) {
      m.dodged = true;
      awardPoints(s, 300, true);
      if (s.bannerTimer <= 0.15) {
        setBanner(s, "🫎 MOOSE DODGED! +300", "boost", 1.15);
      }
    }
  }
}
