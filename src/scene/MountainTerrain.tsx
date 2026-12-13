import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
} from "three/webgpu";
import type { GraphicsQuality, MountainConfig, SnowSimState } from "../sim/types";
import {
  BASE_LIFT_Z,
  LIFT_X,
  TRAIL_HALF_WIDTH,
  type MountainWorld,
  getTrailCenterX,
  sampleMountain,
  sampleMountainHeight,
} from "../sim/mountainField";
import { MOUNTAIN_PRESETS } from "../sim/mountainPresets";

interface MountainTerrainProps {
  config: MountainConfig;
  world: MountainWorld;
  graphicsQuality: GraphicsQuality;
  simStateRef: React.MutableRefObject<SnowSimState>;
}

const SNOWFLAKE_COUNT_HIGH = 360;
const SNOWFLAKE_COUNT_LOW = 120;

export function MountainTerrain({
  config,
  world,
  graphicsQuality,
  simStateRef,
}: MountainTerrainProps) {
  const preset = MOUNTAIN_PRESETS[config.preset];

  // ── 1. Displaced Alpine Snow Terrain Geometry with Groomed Corduroy, Moguls & Big-Mountain Cliff Faces ──
  const terrainGeo = useMemo(() => {
    const hasMoguls = (config.mogulIntensity ?? 0) > 0.15;
    const hasCliffs = world.cliffBands.length > 0;
    const segX = graphicsQuality === "high" ? (hasMoguls || hasCliffs ? 116 : 96) : hasMoguls || hasCliffs ? 82 : 64;
    const segZ = graphicsQuality === "high" ? (hasCliffs ? 380 : hasMoguls ? 360 : 260) : hasCliffs || hasMoguls ? 250 : 170;
    const minX = -112;
    const maxX = 112;
    const maxZ = 50;
    const minZ = -1185;

    const vertCount = (segX + 1) * (segZ + 1);
    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const indices: number[] = [];

    const snowBase = new Color(preset.sky.snowTint);
    const shadowCol = new Color(preset.sky.shadowTint);
    const groomCol = new Color(preset.sky.snowTint).lerp(new Color("#ffffff"), 0.35);
    const mogulTroughCol = new Color("#8abce2");
    const cliffRockCol = new Color("#47423e");
    const cliffGraniteCol = new Color("#59626e");
    const rockCol = new Color("#556475");
    const liftLaneCol = new Color("#bae6fd");
    const tmp = new Color();

    let ptr = 0;
    for (let iz = 0; iz <= segZ; iz++) {
      const tz = iz / segZ;
      const z = maxZ + (minZ - maxZ) * tz;
      const centerX = getTrailCenterX(z);

      for (let ix = 0; ix <= segX; ix++) {
        const tx = ix / segX;
        const x = minX + (maxX - minX) * tx;
        const sample = sampleMountain(x, z, config, world.kickers, world.cliffBands);
        const y = sample.height;

        positions[ptr * 3] = x;
        positions[ptr * 3 + 1] = y;
        positions[ptr * 3 + 2] = z;

        const distCenter = Math.abs(x - centerX);
        const isGroomed =
          !hasCliffs && distCenter < 20 && z < 18 && z > BASE_LIFT_Z - 15 && sample.mogulMask < 0.25;
        const corduroy = isGroomed ? Math.sin((x - centerX) * 2.4) * 0.035 : 0;
        const sunShade = Math.max(0, Math.min(1, sample.nx * 0.45 + sample.ny * 0.72));

        tmp.copy(shadowCol).lerp(isGroomed ? groomCol : snowBase, 0.46 + sunShade * 0.54);
        if (corduroy > 0) {
          tmp.offsetHSL(0, 0, corduroy);
        }

        // Exposed Near-Vertical Granite Cliff Band Faces + Bright Snowy Cornice Lips!
        if (sample.isCliffRock) {
          const cliffBlend = Math.min(1, (sample.slopeDeg - 42) / 16);
          const cragVar = 0.5 + 0.5 * Math.sin(x * 0.65 + z * 0.45);
          tmp.lerp(cragVar > 0.5 ? cliffRockCol : cliffGraniteCol, cliffBlend * 0.92);
        } else if (sample.cliffLipZone > 0.25) {
          // Crisp bright overhanging snow cornice lip signaling a clean Big Cliff Drop!
          tmp.lerp(new Color("#ffffff"), sample.cliffLipZone * 0.52);
        } else if (sample.inCouloirChute) {
          // Subtle powder-blue shadow lining the steep straightline snow couloir
          tmp.lerp(new Color("#cfe6f9"), 0.28);
        }

        // High-readability mogul crest-vs-trough shading so players can visually read the zipper-line groove!
        if (sample.mogulMask > 0.08) {
          const troughDepth = Math.max(0, -sample.mogulPhase) * sample.mogulMask;
          const crestTop = Math.max(0, sample.mogulPhase) * sample.mogulMask;
          if (troughDepth > 0.04) {
            tmp.lerp(mogulTroughCol, troughDepth * 0.46);
          } else if (crestTop > 0.04) {
            tmp.lerp(new Color("#ffffff"), crestTop * 0.32);
          }
        }

        // Exposed dark alpine rock crag patches along the steep +X chairlift ridge face (classic big-mountain couloir look!)
        const ridgeFaceMask =
          x > 13 && x < 42 && z < -28 && z > -1060
            ? Math.min(1, (x - 13) / 10) * Math.min(1, (42 - x) / 10)
            : 0;
        if (ridgeFaceMask > 0.05) {
          const rockPatch =
            Math.sin(x * 0.42 + z * 0.13) * Math.cos(z * 0.21 - x * 0.19) +
            Math.sin(x * 0.85 - z * 0.37) * 0.45;
          const threshold = config.preset === "chutes" ? 0.24 : 0.46;
          if (rockPatch > threshold) {
            const blend = Math.min(1, (rockPatch - threshold) * 2.6) * ridgeFaceMask;
            // Warm dark alpine granite & ochre-brown crags peeking through snow!
            tmp.lerp(new Color("#4c433c"), blend * 0.85);
          }
        }

        // Gentle exposed alpine granite accents on outer flanks (no grid banding)
        const wallRock = Math.max(0, Math.min(1, (Math.abs(x) - (TRAIL_HALF_WIDTH + 24)) / 34));
        if (wallRock > 0.05) {
          tmp.lerp(rockCol, wallRock * 0.35);
        }

        // Subtle icy-blue snow tint guiding right into the Base Lift Entrance lane!
        if (z < -1045 && z > BASE_LIFT_Z - 6 && Math.abs(x - LIFT_X) < 10.5) {
          const pulse = 0.5 + 0.5 * Math.sin(z * 0.45);
          tmp.lerp(liftLaneCol, 0.25 + pulse * 0.22);
        }

        // Bright snowy highlight on kicker takeoff lips
        if (sample.kickerSlopeBoost > 0.15) {
          tmp.lerp(new Color("#ffffff"), sample.kickerSlopeBoost * 0.45);
        }

        colors[ptr * 3] = tmp.r;
        colors[ptr * 3 + 1] = tmp.g;
        colors[ptr * 3 + 2] = tmp.b;
        ptr++;
      }
    }

    const row = segX + 1;
    for (let iz = 0; iz < segZ; iz++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = iz * row + ix;
        const b = a + 1;
        const c = (iz + 1) * row + ix;
        const d = c + 1;
        indices.push(a, b, c);
        indices.push(b, d, c);
      }
    }

    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }, [config, world.kickers, world.cliffBands, graphicsQuality, preset.sky.snowTint, preset.sky.shadowTint]);

  useEffect(() => {
    return () => terrainGeo.dispose();
  }, [terrainGeo]);

  // ── 2. Instanced Snow-Laden Alpine Pine Forest (4 draw calls for 700+ trees!) ──
  const trunkRef = useRef<InstancedMesh>(null);
  const tier1Ref = useRef<InstancedMesh>(null);
  const tier2Ref = useRef<InstancedMesh>(null);
  const snowCapRef = useRef<InstancedMesh>(null);

  useEffect(() => {
    const trees = world.trees;
    const count = trees.length;
    if (!trunkRef.current || !tier1Ref.current || !tier2Ref.current || !snowCapRef.current) return;

    const mat = new Matrix4();
    const pos = new Vector3();
    const quat = new Quaternion();
    const scl = new Vector3();

    for (let i = 0; i < count; i++) {
      const t = trees[i];
      const s = t.scale;

      // Trunk
      pos.set(t.x, t.y + 1.15 * s, t.z);
      scl.set(s, s, s);
      mat.compose(pos, quat, scl);
      trunkRef.current.setMatrixAt(i, mat);

      // Lower bough cone
      pos.set(t.x, t.y + 3.2 * s, t.z);
      scl.set(s * (1.0 + t.variant * 0.08), s, s * (1.0 + t.variant * 0.08));
      mat.compose(pos, quat, scl);
      tier1Ref.current.setMatrixAt(i, mat);

      // Upper bough cone
      pos.set(t.x, t.y + 5.55 * s, t.z);
      scl.set(s * 0.78, s * 0.85, s * 0.78);
      mat.compose(pos, quat, scl);
      tier2Ref.current.setMatrixAt(i, mat);

      // Snow-frosted crown cap
      pos.set(t.x, t.y + 6.9 * s, t.z);
      scl.set(s * 0.56, s * 0.52, s * 0.56);
      mat.compose(pos, quat, scl);
      snowCapRef.current.setMatrixAt(i, mat);
    }

    trunkRef.current.instanceMatrix.needsUpdate = true;
    tier1Ref.current.instanceMatrix.needsUpdate = true;
    tier2Ref.current.instanceMatrix.needsUpdate = true;
    snowCapRef.current.instanceMatrix.needsUpdate = true;
  }, [world.trees]);

  // ── 3. Trail Boundary Markers (Arcade mode only — untamed open face on Big Mountain!) ──
  const trailMarkers = useMemo(() => {
    if (world.cliffBands.length > 0) return [];
    const poles: { x: number; y: number; z: number; color: string }[] = [];
    for (let z = -30; z >= -1060; z -= 55) {
      const cx = getTrailCenterX(z);
      const lx = Math.max(-44, cx - 22);
      const rx = Math.min(18, cx + 22);
      poles.push({ x: lx, y: sampleMountainHeight(lx, z, config, world.kickers, world.cliffBands), z, color: "#0284c7" });
      poles.push({ x: rx, y: sampleMountainHeight(rx, z, config, world.kickers, world.cliffBands), z, color: "#f97316" });
    }
    return poles;
  }, [config, world.kickers, world.cliffBands]);

  // ── 4. Distant Dramatic Snow-Capped Alpine Peaks Backdrop ──
  const distantPeaks = useMemo(() => {
    const summitY = world.summitElevationM;
    const baseY = world.baseElevationM;
    return [
      { x: -290, y: baseY - 30, z: -1480, rx: 195, ry: 270, rz: 175 },
      { x: -70, y: baseY - 40, z: -1560, rx: 220, ry: 310, rz: 185 },
      { x: 180, y: baseY - 35, z: -1520, rx: 210, ry: 295, rz: 180 },
      { x: 400, y: baseY - 20, z: -1360, rx: 185, ry: 255, rz: 165 },
      { x: -340, y: (summitY + baseY) * 0.45, z: -650, rx: 170, ry: 240, rz: 190 },
      { x: 340, y: (summitY + baseY) * 0.48, z: -610, rx: 175, ry: 250, rz: 195 },
    ];
  }, [world.summitElevationM, world.baseElevationM]);

  // ── 5. Dynamic Falling Snow Particles around the Rider ──
  const snowCount = graphicsQuality === "high" ? SNOWFLAKE_COUNT_HIGH : SNOWFLAKE_COUNT_LOW;
  const snowMeshRef = useRef<InstancedMesh>(null);
  const flakes = useMemo(
    () =>
      Array.from({ length: SNOWFLAKE_COUNT_HIGH }, (_, i) => ({
        ox: (((i * 73.13) % 1) - 0.5) * 62,
        oy: (((i * 19.37) % 1)) * 28,
        oz: (((i * 41.71) % 1) - 0.6) * 68,
        speed: 2.2 + ((i * 13.7) % 2.4),
        drift: ((i * 29.1) % 6.28),
        size: 0.05 + ((i * 7.3) % 0.065),
      })),
    [],
  );
  const dummyMat = useMemo(() => new Matrix4(), []);
  const dummyPos = useMemo(() => new Vector3(), []);
  const dummyQuat = useMemo(() => new Quaternion(), []);
  const dummyScale = useMemo(() => new Vector3(), []);

  useFrame(({ clock }, delta) => {
    const mesh = snowMeshRef.current;
    if (!mesh) return;
    const dt = Math.min(delta, 0.06);
    const s = simStateRef.current;
    const intensity = preset.sky.snowFallIntensity;
    const activeCount = Math.round(snowCount * Math.max(0.18, intensity));
    const t = clock.elapsedTime;

    for (let i = 0; i < snowCount; i++) {
      if (i >= activeCount) {
        dummyScale.set(0, 0, 0);
        dummyMat.compose(dummyPos.set(0, -500, 0), dummyQuat, dummyScale);
        mesh.setMatrixAt(i, dummyMat);
        continue;
      }
      const f = flakes[i];
      f.oy -= f.speed * (0.7 + intensity * 0.9) * dt;
      if (f.oy < -4) f.oy += 30;
      const wx = s.x + f.ox + Math.sin(t * 1.4 + f.drift) * 1.6;
      const wy = s.y + f.oy;
      const wz = s.z + f.oz;
      dummyPos.set(wx, wy, wz);
      dummyScale.setScalar(f.size * (0.85 + intensity * 0.55));
      dummyMat.compose(dummyPos, dummyQuat, dummyScale);
      mesh.setMatrixAt(i, dummyMat);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  const treeCount = world.trees.length;

  return (
    <group>
      {/* Main Displaced Alpine Mountain Slope */}
      <mesh geometry={terrainGeo} receiveShadow>
        <meshStandardMaterial
          vertexColors
          roughness={0.78}
          metalness={0.04}
        />
      </mesh>

      {/* Instanced Alpine Pine Trees (700+ snow-dusted evergreens!) */}
      <instancedMesh ref={trunkRef} args={[undefined, undefined, treeCount]} frustumCulled={false}>
        <cylinderGeometry args={[0.24, 0.36, 2.3, 6]} />
        <meshStandardMaterial color="#4a3222" roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={tier1Ref} args={[undefined, undefined, treeCount]} frustumCulled={false}>
        <coneGeometry args={[2.15, 4.1, 7]} />
        <meshStandardMaterial color="#184231" roughness={0.86} />
      </instancedMesh>
      <instancedMesh ref={tier2Ref} args={[undefined, undefined, treeCount]} frustumCulled={false}>
        <coneGeometry args={[1.6, 3.4, 7]} />
        <meshStandardMaterial color="#1f533e" roughness={0.84} />
      </instancedMesh>
      <instancedMesh ref={snowCapRef} args={[undefined, undefined, treeCount]} frustumCulled={false}>
        <coneGeometry args={[1.18, 1.85, 7]} />
        <meshStandardMaterial color="#e8f3ff" roughness={0.72} />
      </instancedMesh>

      {/* Groomed Trail Edge Poles */}
      {trailMarkers.map((p, idx) => (
        <group key={idx} position={[p.x, p.y, p.z]}>
          <mesh position={[0, 1.15, 0]}>
            <cylinderGeometry args={[0.05, 0.05, 2.3, 6]} />
            <meshStandardMaterial color={p.color} roughness={0.45} />
          </mesh>
          <mesh position={[0, 2.1, 0]}>
            <boxGeometry args={[0.32, 0.24, 0.06]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.4} />
          </mesh>
        </group>
      ))}

      {/* Snow Kicker Lip Warning Pennants */}
      {world.kickers.map((k) => {
        const lipZ = k.z - k.length;
        const leftY = sampleMountainHeight(k.x - k.width * 0.5, lipZ, config, world.kickers);
        const rightY = sampleMountainHeight(k.x + k.width * 0.5, lipZ, config, world.kickers);
        return (
          <group key={k.id}>
            <mesh position={[k.x - k.width * 0.5, leftY + 0.9, lipZ]}>
              <cylinderGeometry args={[0.045, 0.045, 1.8, 6]} />
              <meshStandardMaterial color="#f59e0b" />
            </mesh>
            <mesh position={[k.x + k.width * 0.5, rightY + 0.9, lipZ]}>
              <cylinderGeometry args={[0.045, 0.045, 1.8, 6]} />
              <meshStandardMaterial color="#f59e0b" />
            </mesh>
          </group>
        );
      })}

      {/* Distant Jagged Alpine Mountain Peaks */}
      {distantPeaks.map((pk, idx) => (
        <group key={idx} position={[pk.x, pk.y, pk.z]}>
          <mesh position={[0, pk.ry * 0.48, 0]} scale={[pk.rx, pk.ry, pk.rz]}>
            <coneGeometry args={[1, 1, 5]} />
            <meshStandardMaterial color="#6e86a3" roughness={0.92} />
          </mesh>
          <mesh position={[0, pk.ry * 0.78, 0]} scale={[pk.rx * 0.44, pk.ry * 0.42, pk.rz * 0.44]}>
            <coneGeometry args={[1, 1, 5]} />
            <meshStandardMaterial color={preset.sky.snowTint} roughness={0.78} />
          </mesh>
        </group>
      ))}

      {/* Dynamic Falling Snowflakes */}
      <instancedMesh
        ref={snowMeshRef}
        args={[undefined, undefined, snowCount]}
        frustumCulled={false}
      >
        <dodecahedronGeometry args={[1, 0]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.82} />
      </instancedMesh>
    </group>
  );
}
