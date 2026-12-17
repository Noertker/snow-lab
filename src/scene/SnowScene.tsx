import { Component, type ReactNode, memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Canvas, Effects } from "@threegpu/fiber";
import { type Texture, Vector3 } from "three/webgpu";
import type {
  CameraMode,
  ControlInput,
  Difficulty,
  GearConfig,
  GraphicsQuality,
  HighlightClip,
  MountainConfig,
  ReplayCameraMode,
  ReplayMode,
  RideStyle,
  SnowSimState,
} from "../sim/types";
import { MOUNTAIN_PRESETS } from "../sim/mountainPresets";
import { sampleMountainHeight, setActiveTerrainShape } from "../sim/mountainField";
import {
  type SnowSimContext,
  applyReplayEntitiesAtTime,
  sampleReplayStateInto,
  stepSnowPhysics,
} from "../sim/snowPhysics";
import { SkyDome } from "./SkyDome";
import { MountainTerrain } from "./MountainTerrain";
import { SkiLiftSystem } from "./SkiLiftSystem";
import { RiderAndGear } from "./RiderAndGear";
import { MountainEntities } from "./MountainEntities";

interface SnowSceneProps {
  mountain: MountainConfig;
  gear: GearConfig;
  rideStyle: RideStyle;
  cameraMode: CameraMode;
  difficulty: Difficulty;
  graphicsQuality: GraphicsQuality;
  simPaused?: boolean;
  worldVersion: number;
  replayActive?: boolean;
  replayMode?: ReplayMode;
  replayClip?: HighlightClip | null;
  replayClipKey?: string;
  replayPaused?: boolean;
  replaySlowMo?: boolean;
  replaySpeed?: number;
  replayCamera?: ReplayCameraMode;
  replaySeekNonce?: number;
  replaySeekProgress?: number;
  onReplayTick?: (progress01: number, inSlowMo: boolean, currentTimeSec: number) => void;
  onReplayClipComplete?: () => void;
  simTimeRef: React.MutableRefObject<number>;
  simStateRef: React.MutableRefObject<SnowSimState>;
  simCtxRef: React.MutableRefObject<SnowSimContext>;
  inputRef: React.MutableRefObject<ControlInput>;
  onHudSync: (snapshot: SnowSimState) => void;
}

class WebGPUErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="webgpu-error">
          <h2>WebGPU Renderer Unavailable</h2>
          <p>{this.state.error.message}</p>
          <p>
            Snow Lab uses <strong>@threegpu/fiber</strong> WebGPU rendering. Open in Chrome, Edge,
            or Safari with WebGPU enabled.
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

const DPR_TIERS: Record<GraphicsQuality, [number, number]> = {
  low: [0.75, 1.0],
  high: [1.0, 1.85],
};

function AdaptiveResolution({ graphicsQuality }: { graphicsQuality: GraphicsQuality }) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const setDpr = useThree((s) => s.setDpr);

  const [tierMin, tierMax] = DPR_TIERS[graphicsQuality];
  const deviceMax = typeof window !== "undefined" ? Math.max(1, window.devicePixelRatio || 1) : 1;
  const maxDpr = Math.max(tierMin, Math.min(tierMax, deviceMax));
  const minDpr = Math.min(tierMin, maxDpr);

  const currentDprRef = useRef(maxDpr);
  const emaMsRef = useRef(16.67);
  const evalAccumRef = useRef(0);
  const warmupFramesRef = useRef(0);

  useEffect(() => {
    const startDpr = Math.min(maxDpr, Math.max(minDpr, graphicsQuality === "high" ? Math.min(maxDpr, 1.65) : maxDpr));
    currentDprRef.current = startDpr;
    emaMsRef.current = 16.67;
    evalAccumRef.current = 0;
    warmupFramesRef.current = 0;
    setDpr(startDpr);
  }, [graphicsQuality, minDpr, maxDpr, setDpr]);

  useEffect(() => {
    const syncSize = () => {
      const parent = gl.domElement?.parentElement;
      const rect = parent?.getBoundingClientRect();
      const w = Math.round(rect && rect.width > 320 ? rect.width : size.width > 320 ? size.width : window.innerWidth);
      const h = Math.round(rect && rect.height > 200 ? rect.height : size.height > 200 ? size.height : window.innerHeight);
      if (w > 0 && h > 0) {
        gl.setSize(w, h);
        if ("aspect" in camera && typeof camera.aspect === "number") {
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        }
      }
    };
    syncSize();
    const raf = window.requestAnimationFrame(syncSize);
    return () => window.cancelAnimationFrame(raf);
  }, [gl, camera, size.width, size.height]);

  useFrame((_, delta) => {
    if (warmupFramesRef.current < 24) {
      warmupFramesRef.current += 1;
      return;
    }
    const frameMs = Math.min(delta * 1000, 100);
    emaMsRef.current = emaMsRef.current * 0.9 + frameMs * 0.1;
    evalAccumRef.current += Math.min(delta, 0.1);
    if (evalAccumRef.current < 0.85) return;
    evalAccumRef.current = 0;

    const ema = emaMsRef.current;
    const cur = currentDprRef.current;
    let next = cur;
    if (ema > 19.5 && cur > minDpr + 0.01) {
      next = Math.max(minDpr, Math.round((cur - 0.08) * 100) / 100);
    } else if (ema < 14.5 && cur < maxDpr - 0.01) {
      next = Math.min(maxDpr, Math.round((cur + 0.05) * 100) / 100);
    }
    if (Math.abs(next - cur) >= 0.02) {
      currentDprRef.current = next;
      setDpr(next);
    }
  });

  return null;
}

const expDamp = (lambda: number, dt: number) => 1 - Math.exp(-lambda * dt);

function SimulationRig({
  mountain,
  gear,
  rideStyle,
  cameraMode,
  difficulty,
  simPaused = false,
  worldVersion,
  replayActive = false,
  replayMode = "highlights",
  replayClip = null,
  replayClipKey = "",
  replayPaused = false,
  replaySlowMo = true,
  replaySpeed = 1,
  replayCamera = "big_line",
  replaySeekNonce = 0,
  replaySeekProgress = 0,
  onReplayTick,
  onReplayClipComplete,
  simTimeRef,
  simStateRef,
  simCtxRef,
  inputRef,
  onHudSync,
}: Omit<SnowSceneProps, "graphicsQuality">) {
  const { camera } = useThree();
  const hudAccum = useRef(0);
  const replayHudAccum = useRef(0);
  const replayTimeRef = useRef(0);
  const lastReplayKeyRef = useRef("");
  const lastSeekNonceRef = useRef(0);
  const clipCompletedSentRef = useRef(false);
  const desiredPos = useMemo(() => new Vector3(), []);
  const desiredLook = useMemo(() => new Vector3(), []);
  const smoothMountain = useMemo(() => ({ ...mountain, mogulIntensity: 0 }), [mountain]);
  const emptyKickers = useMemo(() => [], []);
  const currentLook = useRef(new Vector3(18, 340, 0));
  const initializedCamRef = useRef(false);
  const lastWorldVersionRef = useRef(worldVersion);
  const prevEffectiveCamRef = useRef<Exclude<CameraMode, "auto">>("chase");
  const camTransitionTimerRef = useRef(0);

  const orbitOffset = useRef({ yaw: 0, pitch: 0, dragging: false, lastX: 0, lastY: 0 });

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement)?.tagName !== "CANVAS") return;
      orbitOffset.current.dragging = true;
      orbitOffset.current.lastX = e.clientX;
      orbitOffset.current.lastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!orbitOffset.current.dragging) return;
      const dx = e.clientX - orbitOffset.current.lastX;
      const dy = e.clientY - orbitOffset.current.lastY;
      orbitOffset.current.lastX = e.clientX;
      orbitOffset.current.lastY = e.clientY;
      orbitOffset.current.yaw = Math.max(-1.4, Math.min(1.4, orbitOffset.current.yaw - dx * 0.0045));
      orbitOffset.current.pitch = Math.max(-0.35, Math.min(0.55, orbitOffset.current.pitch + dy * 0.0038));
    };
    const onPointerUp = () => {
      orbitOffset.current.dragging = false;
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  useEffect(() => {
    orbitOffset.current.yaw = 0;
    orbitOffset.current.pitch = 0;
  }, [cameraMode]);

  // Priority -1: physics & camera step FIRST every frame (zero 1-frame rider jitter!)
  useFrame((_, delta) => {
    setActiveTerrainShape(simCtxRef.current.world.terrainShape);
    const dt = Math.min(delta, 0.08);
    let s = simStateRef.current;
    let snapReplayCamera = false;
    let replayClipProgress = 0;

    if (replayActive && replayClip && simCtxRef.current.replayFrames.length > 0) {
      // ── HIGHLIGHT REEL & FULL RUN REPLAY PLAYBACK (LIVE 3D WEBGPU KEYFRAME REPLAY!) ──
      const span = Math.max(0.2, replayClip.endTime - replayClip.startTime);
      if (lastReplayKeyRef.current !== replayClipKey) {
        lastReplayKeyRef.current = replayClipKey;
        replayTimeRef.current = replayClip.startTime;
        clipCompletedSentRef.current = false;
        snapReplayCamera = true;
        orbitOffset.current.yaw = 0;
        orbitOffset.current.pitch = 0;
      }

      if (lastSeekNonceRef.current !== replaySeekNonce) {
        lastSeekNonceRef.current = replaySeekNonce;
        replayTimeRef.current =
          replayClip.startTime + Math.max(0, Math.min(1, replaySeekProgress)) * span;
        clipCompletedSentRef.current = false;
        snapReplayCamera = true;
      }

      const isFullReplay = replayMode === "full";
      const distToPeak = Math.abs(replayTimeRef.current - replayClip.peakTime);
      const inSlowMoZone = !isFullReplay && replaySlowMo && distToPeak < 0.78;
      if (!replayPaused) {
        // Highlights: auto slow-mo at trick/freeze peak; Full Replay: user-selectable speed (0.5×–2×)!
        const rate = isFullReplay
          ? replaySpeed
          : replaySlowMo
            ? distToPeak < 0.55
              ? 0.42
              : distToPeak < 1.15
                ? 0.42 + ((distToPeak - 0.55) / 0.6) * 0.53
                : 0.95
            : 1.0;
        replayTimeRef.current += dt * rate;
        if (replayTimeRef.current >= replayClip.endTime) {
          if (isFullReplay) {
            replayTimeRef.current = replayClip.startTime;
            snapReplayCamera = true;
          } else {
            replayTimeRef.current = replayClip.endTime;
            if (!clipCompletedSentRef.current) {
              clipCompletedSentRef.current = true;
              onReplayClipComplete?.();
            }
          }
        }
      }

      sampleReplayStateInto(s, simCtxRef.current.replayFrames, replayTimeRef.current);
      applyReplayEntitiesAtTime(simCtxRef.current, mountain, replayTimeRef.current);
      replayClipProgress = Math.max(0, Math.min(1, (replayTimeRef.current - replayClip.startTime) / span));

      replayHudAccum.current += dt;
      if (replayHudAccum.current >= 0.055 || snapReplayCamera) {
        replayHudAccum.current = 0;
        onReplayTick?.(replayClipProgress, inSlowMoZone, replayTimeRef.current);
      }
    } else {
      lastReplayKeyRef.current = "";
      if (!simPaused) {
        simTimeRef.current += dt;
        s = stepSnowPhysics(
          simStateRef.current,
          inputRef.current,
          dt,
          simTimeRef.current,
          mountain,
          gear,
          difficulty,
          simCtxRef.current,
          rideStyle,
          false,
        );
      }
    }

    const { yaw, pitch } = orbitOffset.current;
    const riderY = s.y + s.airHeightM;
    // Smooth macro slope elevation (follows big-mountain cliff steps smoothly without mogul bobbing!)
    const cliffBands = simCtxRef.current.world.cliffBands;
    const smoothSlopeY = sampleMountainHeight(s.x, s.z, smoothMountain, emptyKickers, cliffBands);

    // Big Mountain Auto-View: Chase cam normally, smoothly sweeps out to Big Line when dropping cliffs!
    const effectiveCamMode: Exclude<CameraMode, "auto"> =
      cameraMode === "auto"
        ? s.inCliffDrop || (s.cliffCamHoldTimer ?? 0) > 0
          ? "big_line"
          : "chase"
        : cameraMode;

    if (prevEffectiveCamRef.current !== effectiveCamMode) {
      prevEffectiveCamRef.current = effectiveCamMode;
      camTransitionTimerRef.current = 0.95;
    } else if (camTransitionTimerRef.current > 0) {
      camTransitionTimerRef.current = Math.max(0, camTransitionTimerRef.current - dt);
    }

    if (replayActive && replayClip && replayCamera === "big_line") {
      // ── CINEMATIC BIG LINE CAMERA: FRONT-OF-FACE SWEEP SHOWING TRICKS, RAILS & SNOWBALLS! ──
      const sweepAzimuth =
        replayMode === "full"
          ? -0.52 + Math.sin(replayClipProgress * Math.PI * 3) * 0.16 + yaw
          : -0.58 + (replayClipProgress - 0.5) * 0.26 + yaw;
      const dist = replayMode === "full" ? 36.0 : 34.0;
      const camX = s.x + Math.sin(sweepAzimuth) * dist;
      const camZ = s.z - Math.cos(sweepAzimuth) * dist;
      const camGroundY = sampleMountainHeight(camX, camZ, smoothMountain, emptyKickers, cliffBands);
      const lookZ = s.z - 4.5;
      const lookSnowY = sampleMountainHeight(s.x, lookZ, smoothMountain, emptyKickers, cliffBands);
      const camY = Math.max(camGroundY + 7.5, lookSnowY + 3.2 + pitch * 10);

      desiredPos.set(camX, camY, camZ);
      desiredLook.set(s.x, riderY + 0.65, s.z - 2.5);
    } else if (s.phase === "lift_load") {
      // Scenic Base Chairlift boarding & ride-up angle from the open side (clear of terminal & snow!)
      desiredPos.set(s.x - 11.5, riderY + 4.4, s.z + 11.5);
      desiredLook.set(s.x, riderY + 1.4, s.z + 1.5);
    } else if (effectiveCamMode === "pov") {
      // Optional First-Person GoPro POV
      const fwdX = Math.sin(s.headingRad);
      const fwdZ = -Math.cos(s.headingRad);
      const eyeH = 1.62 - s.crouchDepth * 0.34;
      desiredPos.set(s.x + fwdX * 0.18, riderY + eyeH, s.z + fwdZ * 0.18);
      const lookYaw = s.headingRad + yaw;
      desiredLook.set(
        s.x + Math.sin(lookYaw) * 24,
        riderY + eyeH - 5.5 + pitch * 10,
        s.z - Math.cos(lookYaw) * 24,
      );
    } else if (effectiveCamMode === "big_line") {
      // ── BIG LINE CAMERA: WIDE FRONT-OF-FACE VIEW SHOWING THE STEEP WALL & SLOPE BELOW! ──
      // Pulled out wide across the valley looking up-and-across the face so you see the full
      // cliff band width, drop lips, couloir chutes, and the steep landing slope below the skier!
      const isAutoCliffCam = cameraMode === "auto";
      const baseAzimuth = (isAutoCliffCam ? -0.58 : -0.54) + yaw;
      const dist = isAutoCliffCam ? 42.0 : 52.0;
      const camX = s.x + Math.sin(baseAzimuth) * dist;
      const camZ = s.z - Math.cos(baseAzimuth) * dist;
      const camGroundY = sampleMountainHeight(camX, camZ, smoothMountain, emptyKickers, cliffBands);
      const lookZ = s.z - (isAutoCliffCam ? 9.0 : 16.0);
      const lookSnowY = sampleMountainHeight(s.x, lookZ, smoothMountain, emptyKickers, cliffBands);
      const camY = Math.max(
        camGroundY + (isAutoCliffCam ? 9.5 : 11.5),
        lookSnowY + (isAutoCliffCam ? 4.2 : 3.5) + pitch * 12,
      );

      desiredPos.set(camX, camY, camZ);
      // Aim cleanly at the cliff-dropping skier + landing slope below!
      desiredLook.set(
        s.x + (isAutoCliffCam ? 1.0 : 2.0),
        isAutoCliffCam ? riderY * 0.58 + lookSnowY * 0.42 : (smoothSlopeY + lookSnowY) * 0.5 - 2.0,
        lookZ,
      );
    } else {
      // Rock-Steady Straight-Downhill Scenic / Wide Camera — tilted cleanly DOWN the steep slope!
      const isWide = effectiveCamMode === "wide";
      const backDist = isWide ? 22.0 : 15.5;
      const camHeight = isWide ? 15.5 : 11.4;
      const lookAheadZ = isWide ? 34.0 : 26.0;

      const camX = s.x - Math.sin(yaw) * backDist;
      const camZ = s.z + Math.cos(yaw) * backDist;
      const camGroundY = sampleMountainHeight(camX, camZ, smoothMountain, emptyKickers, cliffBands);
      const camY = Math.max(camGroundY + 4.5, smoothSlopeY + camHeight + pitch * 9);
      const lookSnowY = sampleMountainHeight(s.x, s.z - lookAheadZ, smoothMountain, emptyKickers, cliffBands);

      desiredPos.set(camX, camY, camZ);
      // Point directly down the steep snow plane so you have full vertical sightline of cliffs & landings below!
      desiredLook.set(
        s.x,
        lookSnowY - (isWide ? 2.5 : 1.8),
        s.z - lookAheadZ,
      );
    }

    const worldReset = lastWorldVersionRef.current !== worldVersion;
    if (snapReplayCamera) {
      camera.position.copy(desiredPos);
      currentLook.current.copy(desiredLook);
      camera.lookAt(currentLook.current);
      initializedCamRef.current = true;
    } else if (!initializedCamRef.current || worldReset) {
      lastWorldVersionRef.current = worldVersion;
      // Start behind & high above the summit chairlift looking cleanly DOWN the mountain face!
      camera.position.set(desiredPos.x, desiredPos.y + 24, desiredPos.z + 18);
      currentLook.current.copy(desiredLook);
      camera.lookAt(currentLook.current);
      initializedCamRef.current = true;
    } else {
      // Silky-smooth low-frequency scene glide (extra-silky sweep when Auto-View transitions chase <-> big_line!)
      const inCamSweep = camTransitionTimerRef.current > 0;
      const posLerp =
        effectiveCamMode === "pov" ? expDamp(18, dt) : expDamp(inCamSweep ? 3.5 : 4.8, dt);
      const lookLerp =
        effectiveCamMode === "pov" ? expDamp(16, dt) : expDamp(inCamSweep ? 4.2 : 5.2, dt);
      if (effectiveCamMode !== "pov" && s.phase !== "lift_load") {
        camera.position.x += (desiredPos.x - camera.position.x) * expDamp(inCamSweep ? 3.0 : 2.8, dt);
        camera.position.y += (desiredPos.y - camera.position.y) * posLerp;
        camera.position.z += (desiredPos.z - camera.position.z) * expDamp(inCamSweep ? 3.8 : 7.5, dt);
        currentLook.current.x += (desiredLook.x - currentLook.current.x) * expDamp(inCamSweep ? 4.0 : 3.2, dt);
        currentLook.current.y += (desiredLook.y - currentLook.current.y) * lookLerp;
        currentLook.current.z += (desiredLook.z - currentLook.current.z) * expDamp(inCamSweep ? 4.5 : 7.5, dt);
      } else {
        camera.position.lerp(desiredPos, posLerp);
        currentLook.current.lerp(desiredLook, lookLerp);
      }
      // Guarantee camera ALWAYS stays cleanly above the snow surface during every transition!
      if (effectiveCamMode !== "pov") {
        const camFloorY =
          sampleMountainHeight(camera.position.x, camera.position.z, smoothMountain, emptyKickers, cliffBands) + 3.8;
        if (camera.position.y < camFloorY) {
          camera.position.y = camFloorY;
        }
      }
      camera.lookAt(currentLook.current);
    }

    // Locked constant FOV (smooth transition between Auto Chase & Big Line!)
    if ("fov" in camera && typeof camera.fov === "number") {
      const targetFov = replayActive
        ? 56
        : effectiveCamMode === "pov"
          ? 78
          : effectiveCamMode === "wide"
            ? 64
            : effectiveCamMode === "big_line"
              ? 64
              : 60;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov += (targetFov - camera.fov) * expDamp(5.0, dt);
        camera.updateProjectionMatrix();
      }
    }

    hudAccum.current += dt;
    if (hudAccum.current >= 0.05) {
      hudAccum.current = 0;
      onHudSync({ ...s });
    }
  }, -1);

  return null;
}

const CANVAS_CAMERA = { position: [24, 360, 32] as [number, number, number], fov: 58, near: 0.2, far: 2600 };
const CANVAS_DPR: [number, number] = [1, 1.85];
const CANVAS_STYLE = { width: "100%", height: "100%", display: "block" } as const;
const HIGH_BLOOM = { strength: 0.18, radius: 0.38, threshold: 1.32 } as const;

let latestSceneProps: SnowSceneProps | null = null;
const scenePropListeners = new Set<() => void>();
function notifySceneProps() {
  for (const fn of scenePropListeners) fn();
}
function subscribeSceneProps(fn: () => void) {
  scenePropListeners.add(fn);
  return () => {
    scenePropListeners.delete(fn);
  };
}
function getScenePropsSnapshot(): SnowSceneProps {
  return latestSceneProps!;
}

function SceneBridge() {
  const props = useSyncExternalStore(subscribeSceneProps, getScenePropsSnapshot);
  const preset = MOUNTAIN_PRESETS[props.mountain.preset];
  const [_skyEnv, setSkyEnv] = useState<Texture | null>(null);

  const sunPos = useMemo<[number, number, number]>(
    () => [preset.sky.sunDir[0] * 180, preset.sky.sunDir[1] * 180, preset.sky.sunDir[2] * 180],
    [preset],
  );

  return (
    <>
      <AdaptiveResolution graphicsQuality={props.graphicsQuality} />
      <fog attach="fog" args={[preset.sky.fogColor, preset.sky.fogNear, preset.sky.fogFar]} />

      <SkyDome
        sunPosition={sunPos}
        turbidity={preset.sky.turbidity}
        rayleigh={preset.sky.rayleigh}
        exposure={preset.sky.exposure}
        horizonCompress={preset.sky.horizonCompress}
        cloudCoverage={preset.sky.cloudCoverage}
        cloudDensity={preset.sky.cloudDensity}
        cloudShadowColor={preset.sky.cloudShadowColor}
        cloudLightColor={preset.sky.cloudLightColor}
        groundBounceColor={preset.sky.groundBounceColor}
        environment
        onEnvironmentReady={setSkyEnv}
      />

      <ambientLight intensity={preset.sky.ambIntensity} />
      <directionalLight
        position={sunPos}
        intensity={preset.sky.dirIntensity}
        color={preset.sky.dirColor}
      />

      {/* Displaced Alpine Mountain Terrain + 700+ Instanced Pine Trees + Snowfall */}
      <MountainTerrain
        key={`terrain-${props.worldVersion}`}
        config={props.mountain}
        world={props.simCtxRef.current.world}
        graphicsQuality={props.graphicsQuality}
        simStateRef={props.simStateRef}
      />

      {/* Summit Chairlift Exit + 14 Towers + 26 Moving Chairs + Base Ski Lift Entrance & Lodge */}
      <SkiLiftSystem
        key={`lifts-${props.worldVersion}`}
        config={props.mountain}
        world={props.simCtxRef.current.world}
        simStateRef={props.simStateRef}
        simPaused={props.simPaused}
      />

      {/* Racing Gates, Park Rails, Jerrys, Lift Jerrys, Bears, Moose, Snowmobile & Snowballs */}
      <MountainEntities
        key={`entities-${props.worldVersion}`}
        config={props.mountain}
        simCtxRef={props.simCtxRef}
        simStateRef={props.simStateRef}
      />

      {/* 3D Articulated Skier / Custom-Shape Snowboarder + Spray + Frost Shield */}
      <RiderAndGear
        gear={props.gear}
        simStateRef={props.simStateRef}
        hideRiderBody={props.cameraMode === "pov"}
      />

      {/* Physics Step + Smooth Skier / Big Line Highlight Replay Camera Rig (Priority -1) */}
      <SimulationRig
        mountain={props.mountain}
        gear={props.gear}
        rideStyle={props.rideStyle}
        cameraMode={props.cameraMode}
        difficulty={props.difficulty}
        simPaused={props.simPaused}
        worldVersion={props.worldVersion}
        replayActive={props.replayActive}
        replayMode={props.replayMode}
        replayClip={props.replayClip}
        replayClipKey={props.replayClipKey}
        replayPaused={props.replayPaused}
        replaySlowMo={props.replaySlowMo}
        replaySpeed={props.replaySpeed}
        replayCamera={props.replayCamera}
        replaySeekNonce={props.replaySeekNonce}
        replaySeekProgress={props.replaySeekProgress}
        onReplayTick={props.onReplayTick}
        onReplayClipComplete={props.onReplayClipComplete}
        simTimeRef={props.simTimeRef}
        simStateRef={props.simStateRef}
        simCtxRef={props.simCtxRef}
        inputRef={props.inputRef}
        onHudSync={props.onHudSync}
      />

      {props.graphicsQuality === "high" && <Effects bloom={HIGH_BLOOM} />}
    </>
  );
}

const StaticWebGPUCanvas = memo(function StaticWebGPUCanvas() {
  return (
    <Canvas
      camera={CANVAS_CAMERA}
      dpr={CANVAS_DPR}
      style={CANVAS_STYLE}
      onCreated={(state: {
        gl: { setSize: (w: number, h: number) => void };
        camera: { aspect?: number; updateProjectionMatrix?: () => void };
        size: { width: number; height: number };
      }) => {
        const w = state.size.width > 320 ? state.size.width : window.innerWidth;
        const h = state.size.height > 200 ? state.size.height : window.innerHeight;
        state.gl.setSize(w, h);
        if (typeof state.camera.aspect === "number") {
          state.camera.aspect = w / h;
          state.camera.updateProjectionMatrix?.();
        }
      }}
    >
      <SceneBridge />
    </Canvas>
  );
});

export function SnowScene(props: SnowSceneProps) {
  latestSceneProps = props;
  useEffect(() => {
    notifySceneProps();
  });

  return (
    <WebGPUErrorBoundary>
      <StaticWebGPUCanvas />
    </WebGPUErrorBoundary>
  );
}
