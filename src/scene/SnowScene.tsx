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
  MountainConfig,
  RideStyle,
  SnowSimState,
} from "../sim/types";
import { MOUNTAIN_PRESETS } from "../sim/mountainPresets";
import { sampleMountainHeight } from "../sim/mountainField";
import { type SnowSimContext, stepSnowPhysics } from "../sim/snowPhysics";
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
  simTimeRef,
  simStateRef,
  simCtxRef,
  inputRef,
  onHudSync,
}: Omit<SnowSceneProps, "graphicsQuality" | "worldVersion">) {
  const { camera } = useThree();
  const hudAccum = useRef(0);
  const desiredPos = useMemo(() => new Vector3(), []);
  const desiredLook = useMemo(() => new Vector3(), []);
  const smoothMountain = useMemo(() => ({ ...mountain, mogulIntensity: 0 }), [mountain]);
  const emptyKickers = useMemo(() => [], []);
  const currentLook = useRef(new Vector3(18, 340, 0));
  const initializedCamRef = useRef(false);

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
    const dt = Math.min(delta, 0.08);
    let s = simStateRef.current;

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
        cameraMode === "big_line",
      );
    }

    const { yaw, pitch } = orbitOffset.current;
    const riderY = s.y + s.airHeightM;
    // Smooth macro slope elevation (follows big-mountain cliff steps smoothly without mogul bobbing!)
    const cliffBands = simCtxRef.current.world.cliffBands;
    const smoothSlopeY = sampleMountainHeight(s.x, s.z, smoothMountain, emptyKickers, cliffBands);

    if (s.phase === "lift_load") {
      // Scenic Base Chairlift boarding & ride-up angle!
      desiredPos.set(s.x - 10.5, riderY + 4.8, s.z + 9.5);
      desiredLook.set(s.x, riderY + 1.2, s.z - 2.0);
    } else if (cameraMode === "pov") {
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
    } else if (cameraMode === "big_line") {
      // ── BIG LINE CAMERA: DOWNHILL LOOKING UP AT THE SKIER ON THE STEEP ALPINE WALL! ──
      // Matches iconic Freeride World Tour / Gnarshmallow / big-mountain ski photography:
      // The camera sits downhill & out in the valley looking UP at the towering steep face,
      // with the chairlift ridge sloping from upper-left to lower-right and the skier carving
      // down the steep wall, cliff bands & couloirs right toward you! (100% steady, zero motion sickness!)
      const baseAzimuth = -0.58 + yaw; // downhill (-Z) & valley side (-X) looking UP the steep face!
      const dist = 36.0;
      const camX = s.x + Math.sin(baseAzimuth) * dist;
      const camZ = s.z - Math.cos(baseAzimuth) * dist; // NEGATIVE Z = DOWNHILL of the skier!
      const camGroundY = sampleMountainHeight(camX, camZ, smoothMountain, emptyKickers, cliffBands);
      // Sit comfortably above the lower snow apron while STILL well below the skier up on the steep face!
      const camY = Math.max(camGroundY + 7.5, smoothSlopeY - 9.5 + pitch * 10);

      desiredPos.set(camX, camY, camZ);
      // Frame the skier in the upper-middle of the towering steep face, with cliffs & chutes visible below!
      desiredLook.set(
        s.x + 2.5,
        smoothSlopeY - 2.2,
        s.z - 4.5,
      );
    } else {
      // Rock-Steady Straight-Downhill Scenic / Wide Alpine Camera (ZERO heading swing or FOV warping!)
      const isWide = cameraMode === "wide";
      const backDist = isWide ? 19.5 : 13.8;
      const camHeight = isWide ? 10.8 : 7.4;
      const lookAheadZ = isWide ? 24.0 : 18.0;

      const camX = s.x - Math.sin(yaw) * backDist;
      const camZ = s.z + Math.cos(yaw) * backDist;
      const camGroundY = sampleMountainHeight(camX, camZ, smoothMountain, emptyKickers, cliffBands);
      const camY = Math.max(camGroundY + 3.2, smoothSlopeY + camHeight + pitch * 8);

      desiredPos.set(camX, camY, camZ);
      desiredLook.set(
        s.x,
        smoothSlopeY - (isWide ? 4.4 : 3.2),
        s.z - lookAheadZ,
      );
    }

    if (!initializedCamRef.current) {
      camera.position.copy(desiredPos);
      currentLook.current.copy(desiredLook);
      camera.lookAt(currentLook.current);
      initializedCamRef.current = true;
    } else {
      // Silky-smooth low-frequency scene glide (lateral X damped gently so carving across the slope feels like a stage!)
      const posLerp = cameraMode === "pov" ? expDamp(18, dt) : expDamp(4.8, dt);
      const lookLerp = cameraMode === "pov" ? expDamp(16, dt) : expDamp(5.2, dt);
      if (cameraMode !== "pov" && s.phase !== "lift_load") {
        camera.position.x += (desiredPos.x - camera.position.x) * expDamp(2.8, dt);
        camera.position.y += (desiredPos.y - camera.position.y) * posLerp;
        camera.position.z += (desiredPos.z - camera.position.z) * expDamp(7.5, dt);
        currentLook.current.x += (desiredLook.x - currentLook.current.x) * expDamp(3.2, dt);
        currentLook.current.y += (desiredLook.y - currentLook.current.y) * lookLerp;
        currentLook.current.z += (desiredLook.z - currentLook.current.z) * expDamp(7.5, dt);
      } else {
        camera.position.lerp(desiredPos, posLerp);
        currentLook.current.lerp(desiredLook, lookLerp);
      }
      camera.lookAt(currentLook.current);
    }

    // Locked constant FOV (zero speed-warping or boost-zoom pulsing!)
    if ("fov" in camera && typeof camera.fov === "number") {
      const targetFov =
        cameraMode === "pov"
          ? 78
          : cameraMode === "wide"
            ? 60
            : cameraMode === "big_line"
              ? 52
              : 56;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov += (targetFov - camera.fov) * expDamp(6.0, dt);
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
        simPaused={props.simPaused}
      />

      {/* Racing Gates, Park Rails, Jerrys, Bears, Snowball Orbs & Flying Snowballs */}
      <MountainEntities
        key={`entities-${props.worldVersion}`}
        config={props.mountain}
        simCtxRef={props.simCtxRef}
      />

      {/* 3D Articulated Skier / Custom-Shape Snowboarder + Spray + Frost Shield */}
      <RiderAndGear
        gear={props.gear}
        simStateRef={props.simStateRef}
        hideRiderBody={props.cameraMode === "pov"}
      />

      {/* Physics Step + Smooth Chase/Wide/POV Camera Rig (Priority -1) */}
      <SimulationRig
        mountain={props.mountain}
        gear={props.gear}
        rideStyle={props.rideStyle}
        cameraMode={props.cameraMode}
        difficulty={props.difficulty}
        simPaused={props.simPaused}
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
