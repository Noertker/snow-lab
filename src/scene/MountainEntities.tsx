import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
} from "three/webgpu";
import type { CliffBand, KickerRamp, MountainConfig, ParkRail, RacingGate } from "../sim/types";
import {
  LIFT_X,
  sampleMountainHeight,
  sampleRailSurfaceY,
  setActiveTerrainShape,
} from "../sim/mountainField";
import type { SnowSimContext } from "../sim/snowPhysics";

interface MountainEntitiesProps {
  config: MountainConfig;
  simCtxRef: React.MutableRefObject<SnowSimContext>;
}

const MAX_PROJECTILES = 12;
const MAX_BURSTS = 28;

function ParkRailMesh({
  rail,
  config,
  simCtxRef,
}: {
  rail: ParkRail;
  config: MountainConfig;
  simCtxRef: React.MutableRefObject<SnowSimContext>;
}) {
  const isLog = rail.style === "log";
  const segments = useMemo(() => {
    const kickers = simCtxRef.current.world.kickers;
    const cliffBands = simCtxRef.current.world.cliffBands;
    const steps = rail.style === "rainbow" ? 10 : isLog ? 8 : 6;
    const out: {
      midY: number;
      midZ: number;
      len: number;
      pitch: number;
      groundY: number;
    }[] = [];

    for (let i = 0; i < steps; i++) {
      const z0 = rail.zStart - (rail.length * i) / steps;
      const z1 = rail.zStart - (rail.length * (i + 1)) / steps;
      const y0 = sampleRailSurfaceY(rail, z0, config, kickers, cliffBands);
      const y1 = sampleRailSurfaceY(rail, z1, config, kickers, cliffBands);
      const dz = z1 - z0;
      const dy = y1 - y0;
      const len = Math.hypot(dz, dy);
      const pitch = Math.atan2(dy, -dz);
      const midZ = (z0 + z1) * 0.5;
      const midY = (y0 + y1) * 0.5;
      const groundY = sampleMountainHeight(rail.x, midZ, config, kickers, cliffBands);
      out.push({ midY, midZ, len, pitch, groundY });
    }
    return out;
  }, [rail, config, simCtxRef, isLog]);

  const entryLip = useMemo(() => {
    const kickers = simCtxRef.current.world.kickers;
    const cliffBands = simCtxRef.current.world.cliffBands;
    const zTop = rail.zStart + 3.4;
    const zBot = rail.zStart + 0.35;
    const yTop = sampleMountainHeight(rail.x, zTop, config, kickers, cliffBands);
    const yBot = sampleMountainHeight(rail.x, zBot, config, kickers, cliffBands) + 0.28;
    const pitch = Math.atan2(yBot - yTop, -(zBot - zTop));
    return {
      midY: (yTop + yBot) * 0.5 - 0.06,
      midZ: (zTop + zBot) * 0.5,
      len: Math.hypot(zBot - zTop, yBot - yTop),
      pitch,
      stumpY: sampleMountainHeight(rail.x, rail.zStart + 0.3, config, kickers, cliffBands),
    };
  }, [rail, config, simCtxRef]);

  const isBox = rail.style === "box";

  if (isLog) {
    return (
      <group>
        {/* Snapped Pine Root-Wad / Broken Stump at Uphill End of the Fallen Log */}
        <group position={[rail.x, entryLip.stumpY + 0.35, rail.zStart + 0.3]}>
          <mesh rotation={[0.25, 0.4, 0.15]}>
            <dodecahedronGeometry args={[0.62, 0]} />
            <meshStandardMaterial color="#4a2e19" roughness={0.95} />
          </mesh>
          <mesh position={[0, 0.25, -0.35]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.36, 0.46, 0.4, 8]} />
            <meshStandardMaterial color="#c9a57a" roughness={0.85} />
          </mesh>
        </group>

        {/* Segmented Terrain-Following Fallen Alpine Timber Trunk! */}
        {segments.map((seg, idx) => {
          const taper = 1 - (idx / segments.length) * 0.24;
          const r = 0.42 * taper;
          return (
            <group key={idx}>
              <mesh
                position={[rail.x, seg.midY - r * 0.55, seg.midZ]}
                rotation={[seg.pitch + Math.PI / 2, 0, 0]}
              >
                <cylinderGeometry args={[r * 0.94, r, seg.len + 0.22, 9]} />
                <meshStandardMaterial color={idx % 2 === 0 ? "#5c3a21" : "#4f311b"} roughness={0.93} />
              </mesh>
              {/* Subtle Snowy Cushion Banked Along the Sides of the Fallen Tree */}
              <mesh
                position={[rail.x, seg.groundY + 0.14, seg.midZ]}
                rotation={[seg.pitch, 0, 0]}
              >
                <boxGeometry args={[r * 2.4, 0.34, seg.len + 0.12]} />
                <meshStandardMaterial color="#eef6ff" roughness={0.84} />
              </mesh>
              {/* Broken Side Stub Branches sticking naturally out below the grind surface */}
              {idx % 2 === 1 && (
                <mesh
                  position={[
                    rail.x + (idx % 4 === 1 ? 1 : -1) * (r + 0.32),
                    seg.midY - r * 0.7,
                    seg.midZ,
                  ]}
                  rotation={[0.2, 0, (idx % 4 === 1 ? -1 : 1) * 1.15]}
                >
                  <cylinderGeometry args={[0.04, 0.09, 0.72, 5]} />
                  <meshStandardMaterial color="#472b16" roughness={0.94} />
                </mesh>
              )}
            </group>
          );
        })}
      </group>
    );
  }

  return (
    <group>
      {/* Sleek Sloped Snow Takeoff Lip leading cleanly up to the rail entry */}
      <mesh
        position={[rail.x, entryLip.midY, entryLip.midZ]}
        rotation={[entryLip.pitch, 0, 0]}
      >
        <boxGeometry args={[isBox ? 1.55 : 1.15, 0.34, entryLip.len]} />
        <meshStandardMaterial color="#e8f4ff" roughness={0.78} />
      </mesh>

      {/* Segmented Terrain-Following Rail / Fun-Box */}
      {segments.map((seg, idx) => (
        <group key={idx}>
          <mesh
            position={[rail.x, seg.midY, seg.midZ]}
            rotation={[seg.pitch, 0, 0]}
          >
            {isBox ? (
              <boxGeometry args={[1.15, 0.16, seg.len + 0.12]} />
            ) : (
              <boxGeometry args={[0.22, 0.14, seg.len + 0.12]} />
            )}
            <meshStandardMaterial
              color={rail.color}
              emissive={rail.color}
              emissiveIntensity={0.22}
              metalness={0.62}
              roughness={0.28}
            />
          </mesh>
          {/* Steel vertical support stanchions */}
          {idx % 2 === 0 && (
            <mesh position={[rail.x, (seg.midY + seg.groundY) * 0.5, seg.midZ]}>
              <cylinderGeometry
                args={[0.07, 0.08, Math.max(0.4, seg.midY - seg.groundY), 6]}
              />
              <meshStandardMaterial color="#334155" metalness={0.65} roughness={0.45} />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
}

/**
 * Procedural alpine snow-dye texture for jumps & wind-lips:
 * Crisp white snow with corduroy grooves, side guide stripes, directional takeoff chevrons,
 * and a high-contrast FIS-style blue snow-dye lip edge so every jump reads immediately!
 */
function createJumpDeckTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  // Crisp snow deck base
  ctx.fillStyle = "#f2f8ff";
  ctx.fillRect(0, 0, 256, 256);

  // Subtle vertical groomed corduroy tracks
  ctx.fillStyle = "rgba(147, 197, 253, 0.24)";
  for (let x = 8; x < 256; x += 12) {
    ctx.fillRect(x, 0, 4, 256);
  }

  // Alpine blue-dye side guide lines (left & right ramp edges)
  ctx.fillStyle = "#0284c7";
  ctx.fillRect(10, 8, 12, 240);
  ctx.fillRect(234, 8, 12, 240);

  // Bold takeoff chevrons pointing downhill toward the lip (bottom of texture = downhill lip)
  ctx.strokeStyle = "#0ea5e9";
  ctx.lineWidth = 11;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const cy of [62, 126, 188]) {
    ctx.beginPath();
    ctx.moveTo(56, cy - 22);
    ctx.lineTo(128, cy + 16);
    ctx.lineTo(200, cy - 22);
    ctx.stroke();
  }

  // High-contrast dark-blue/amber competition takeoff lip stripe right across the launch edge!
  ctx.fillStyle = "#0369a1";
  ctx.fillRect(0, 224, 256, 18);
  ctx.fillStyle = "#f59e0b";
  ctx.fillRect(0, 242, 256, 14);

  const tex = new CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural backcountry cornice drop-lip texture:
 * Wind-scoured snow ripples + crisp amber/cyan cornice takeoff strip marking the exact cliff launch lip!
 */
function createCliffLipTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#f7fbff";
  ctx.fillRect(0, 0, 256, 256);

  // Wind-drifted snow sastrugi texture lines
  ctx.strokeStyle = "rgba(125, 175, 218, 0.42)";
  ctx.lineWidth = 6;
  for (let y = 18; y < 210; y += 22) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(85, y - 10, 170, y + 10, 256, y);
    ctx.stroke();
  }

  // Clean carved ski lead-in tracks guiding your eye straight to the cornice drop lip!
  ctx.strokeStyle = "rgba(14, 165, 233, 0.55)";
  ctx.lineWidth = 8;
  for (const tx of [92, 118, 138, 164]) {
    ctx.beginPath();
    ctx.moveTo(tx, 6);
    ctx.lineTo(tx, 226);
    ctx.stroke();
  }

  // Crisp glowing amber/orange cornice lip warning edge right at the cliff drop-off!
  ctx.fillStyle = "#f59e0b";
  ctx.fillRect(0, 222, 256, 20);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 242, 256, 14);

  const tex = new CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural Slopestyle Park Sweet-Spot Landing Zone texture:
 * Clean white corduroy snow with emerald-teal FIS landing lines & sweet-spot markers!
 */
function createLandingZoneTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#f4faff";
  ctx.fillRect(0, 0, 256, 256);

  // Subtle groomed corduroy stripes
  ctx.fillStyle = "rgba(186, 230, 253, 0.25)";
  for (let x = 8; x < 256; x += 12) {
    ctx.fillRect(x, 0, 4, 256);
  }

  // Crisp knuckle entry stripe (top of texture = uphill landingZStart)
  ctx.fillStyle = "#10b981";
  ctx.fillRect(0, 0, 256, 14);

  // Side landing lane dye bars
  ctx.fillStyle = "#0ea5e9";
  ctx.fillRect(10, 14, 12, 230);
  ctx.fillRect(234, 14, 12, 230);

  // Center sweet-spot target stripes
  ctx.fillStyle = "rgba(16, 185, 129, 0.22)";
  ctx.fillRect(36, 42, 184, 168);

  ctx.strokeStyle = "rgba(5, 150, 105, 0.65)";
  ctx.lineWidth = 8;
  for (const y of [76, 128, 180]) {
    ctx.beginPath();
    ctx.moveTo(64, y);
    ctx.lineTo(192, y);
    ctx.stroke();
  }

  const tex = new CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a terrain-conforming snow decal mesh where EVERY vertex hugs sampleMountainHeight + 0.022m
 * so the rider's skis/snowboard ALWAYS ride cleanly ON TOP of jumps & cliff lips with zero clipping!
 */
function buildTerrainConformingDecal(
  centerX: number,
  width: number,
  zTop: number,
  zBot: number,
  config: MountainConfig,
  kickers: KickerRamp[],
  cliffBands: CliffBand[],
  segX = 8,
  segZ = 14,
): BufferGeometry {
  const vertCount = (segX + 1) * (segZ + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  let ptr = 0;
  for (let iz = 0; iz <= segZ; iz++) {
    const v = iz / segZ; // 0 = uphill entry (zTop) .. 1 = downhill takeoff lip (zBot)
    const z = zTop + (zBot - zTop) * v;
    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX;
      const x = centerX + (u - 0.5) * width;
      const y = sampleMountainHeight(x, z, config, kickers, cliffBands) + 0.022;
      positions[ptr * 3] = x;
      positions[ptr * 3 + 1] = y;
      positions[ptr * 3 + 2] = z;
      // Flip V so bottom of CanvasTexture (y=256 amber takeoff lip) maps to v=1 (downhill lip zBot)!
      uvs[ptr * 2] = u;
      uvs[ptr * 2 + 1] = 1 - v;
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
  geo.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function TexturedJumpRampMesh({
  kicker,
  config,
  simCtxRef,
  jumpTex,
  landingTex,
}: {
  kicker: KickerRamp;
  config: MountainConfig;
  simCtxRef: React.MutableRefObject<SnowSimContext>;
  jumpTex: CanvasTexture;
  landingTex: CanvasTexture;
}) {
  const { geo, backSkirtGeo, landingGeo, leftLipY, rightLipY, zLip } = useMemo(() => {
    const kickers = simCtxRef.current.world.kickers;
    const cliffBands = simCtxRef.current.world.cliffBands;
    const zTop = kicker.z;
    const zBot = kicker.z - kicker.length;
    const g = buildTerrainConformingDecal(
      kicker.x,
      kicker.width * 0.94,
      zTop,
      zBot,
      config,
      kickers,
      cliffBands,
      10,
      18,
    );
    // Solid snow back-face skirt from takeoff lip down to landing slope so ramp never looks hollow
    const skirt = buildTerrainConformingDecal(
      kicker.x,
      kicker.width * 0.96,
      zBot,
      zBot - 2.3,
      config,
      kickers,
      cliffBands,
      8,
      6,
    );
    // Optional Park Sweet-Spot Landing Zone decal downhill of the gap!
    const landG =
      kicker.isParkJump && kicker.landingZStart !== undefined && kicker.landingZEnd !== undefined
        ? buildTerrainConformingDecal(
            kicker.x,
            kicker.width * 1.18,
            kicker.landingZStart,
            kicker.landingZEnd,
            config,
            kickers,
            cliffBands,
            8,
            10,
          )
        : null;
    const lY = sampleMountainHeight(kicker.x - (kicker.width * 0.5 + 0.2), zBot, config, kickers, cliffBands);
    const rY = sampleMountainHeight(kicker.x + (kicker.width * 0.5 + 0.2), zBot, config, kickers, cliffBands);
    return {
      geo: g,
      backSkirtGeo: skirt,
      landingGeo: landG,
      leftLipY: lY,
      rightLipY: rY,
      zLip: zBot,
    };
  }, [kicker, config, simCtxRef]);

  useEffect(() => {
    return () => {
      const g = geo;
      const sk = backSkirtGeo;
      const lg = landingGeo;
      window.setTimeout(() => {
        g.dispose();
        sk.dispose();
        lg?.dispose();
      }, 150);
    };
  }, [geo, backSkirtGeo, landingGeo]);

  return (
    <group>
      {/* Terrain-Conforming Snow Jump Takeoff Surface (hugs exact concave kicker curve + cross-slope!) */}
      <mesh key={geo.uuid} geometry={geo}>
        <meshStandardMaterial
          map={jumpTex}
          roughness={0.74}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>
      {/* Solid Snow Takeoff Back-Face Skirt */}
      <mesh key={backSkirtGeo.uuid} geometry={backSkirtGeo}>
        <meshStandardMaterial
          color="#edf6ff"
          roughness={0.82}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>
      {/* Slopestyle Park Sweet-Spot Landing Transition Pad */}
      {landingGeo && (
        <mesh key={landingGeo.uuid} geometry={landingGeo}>
          <meshStandardMaterial
            map={landingTex}
            roughness={0.78}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}
      {/* Twin Alpine Takeoff Lip Marker Wands */}
      {[
        { side: -1, y: leftLipY },
        { side: 1, y: rightLipY },
      ].map(({ side, y }) => (
        <group key={side} position={[kicker.x + side * (kicker.width * 0.5 + 0.2), y, zLip]}>
          <mesh position={[0, 1.0, 0]}>
            <cylinderGeometry args={[0.055, 0.055, 2.0, 6]} />
            <meshStandardMaterial color="#f97316" />
          </mesh>
          <mesh position={[0, 1.9, 0]}>
            <boxGeometry args={[0.36, 0.28, 0.06]} />
            <meshStandardMaterial color="#0ea5e9" emissive="#0284c7" emissiveIntensity={0.6} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * Multi-layered, craggy 3D Alpine Granite Cliff Band with exposed rock strata,
 * overhanging snow cornice pillows, talus boulders, a clearly marked Cliff Drop Cornice Lip,
 * and a clean open Couloir Chute gap!
 */
function DetailedCliffBandMesh({
  cb,
  config,
  simCtxRef,
  cliffLipTex,
}: {
  cb: CliffBand;
  config: MountainConfig;
  simCtxRef: React.MutableRefObject<SnowSimContext>;
  cliffLipTex: CanvasTexture;
}) {
  const dropPads = useMemo(() => {
    const kickers = simCtxRef.current.world.kickers;
    const cliffBands = simCtxRef.current.world.cliffBands;
    const makePad = (cx: number, w: number) => {
      const wiggle = Math.sin(cx * 0.11 + cb.id * 2.1) * 2.2;
      const lipZ = cb.z + wiggle;
      const entryZ = lipZ + 7.5;
      const padW = w * 0.88;
      const geo = buildTerrainConformingDecal(
        cx,
        padW,
        entryZ,
        lipZ + 0.15,
        config,
        kickers,
        cliffBands,
        10,
        10,
      );
      const leftWandX = cx - (padW * 0.5 + 0.25);
      const rightWandX = cx + (padW * 0.5 + 0.25);
      const leftWandY = sampleMountainHeight(leftWandX, lipZ + 0.3, config, kickers, cliffBands);
      const rightWandY = sampleMountainHeight(rightWandX, lipZ + 0.3, config, kickers, cliffBands);
      return {
        geo,
        leftWandX,
        rightWandX,
        leftWandY,
        rightWandY,
        lipZ,
      };
    };
    const pads = [makePad(cb.dropZoneX, cb.dropZoneWidth)];
    if (Math.abs(cb.altDropZoneX - cb.chuteX) > cb.chuteWidth * 0.8 + 4) {
      pads.push(makePad(cb.altDropZoneX, cb.altDropZoneWidth));
    }
    return pads;
  }, [cb, config, simCtxRef]);

  useEffect(() => {
    return () => {
      const geos = dropPads.map((p) => p.geo);
      window.setTimeout(() => geos.forEach((g) => g.dispose()), 150);
    };
  }, [dropPads]);

  const crags = useMemo(() => {
    const kickers = simCtxRef.current.world.kickers;
    const cliffBands = simCtxRef.current.world.cliffBands;
    const pieces: {
      x: number;
      y: number;
      z: number;
      sx: number;
      sy: number;
      sz: number;
      rx: number;
      ry: number;
      rz: number;
      color: string;
      hasSnowLip: boolean;
      isDropCornice: boolean;
    }[] = [];

    const palette = ["#4a4643", "#585f6a", "#3f434a", "#625850"];
    // Build a continuous rugged cliff wall of overlapping rock buttresses across the mountain face!
    let idx = 0;
    for (let x = -44; x <= LIFT_X - 4; x += 3.6) {
      idx++;
      // Keep the narrow Straightline Couloir Chute cleanly carved open for skiing!
      if (Math.abs(x - cb.chuteX) < cb.chuteWidth * 0.52) continue;

      const isDropZone =
        Math.abs(x - cb.dropZoneX) < cb.dropZoneWidth * 0.48 ||
        Math.abs(x - cb.altDropZoneX) < cb.altDropZoneWidth * 0.48;
      const wiggle = Math.sin(x * 0.11 + cb.id * 2.1) * 2.2;
      const lipZ = cb.z + wiggle;
      // Place cliff face slabs tucked right into the vertical drop face (slightly below lipZ!)
      const faceZ = lipZ - 1.35;
      const topY = sampleMountainHeight(x, lipZ + 0.6, config, kickers, cliffBands);
      const botY = sampleMountainHeight(x, lipZ - 3.6, config, kickers, cliffBands);
      const dropH = Math.max(3.2, topY - botY);
      const hHash = Math.abs(Math.sin(x * 1.73 + cb.id * 5.3));

      // Main exposed vertical granite rock slab (tucked cleanly underneath the snowy cornice lip on Drop Zones!)
      pieces.push({
        x,
        y: botY + dropH * (isDropZone ? 0.36 : 0.48),
        z: faceZ - (isDropZone ? 0.55 : 0.1),
        sx: 2.3 + hHash * 1.1,
        sy: dropH * (isDropZone ? 0.46 : 0.64),
        sz: isDropZone ? 1.25 + hHash * 0.45 : 1.55 + hHash * 0.8,
        rx: 0.12 * (hHash - 0.5),
        ry: hHash * 2.2,
        rz: 0.14 * (0.5 - hHash),
        color: palette[(idx + cb.id) % palette.length],
        hasSnowLip: !isDropZone || idx % 2 === 0,
        isDropCornice: isDropZone,
      });

      // Lower jagged scree/talus rock outcrop peeking out of the steep face below the main ledge
      if (idx % 2 === 0 && !isDropZone) {
        const subZ = faceZ - 2.3 - hHash * 1.5;
        const subY = sampleMountainHeight(x + 0.8, subZ, config, kickers, cliffBands);
        pieces.push({
          x: x + (hHash - 0.5) * 1.6,
          y: subY + 0.65,
          z: subZ,
          sx: 1.15 + hHash * 0.9,
          sy: 0.85 + hHash * 0.7,
          sz: 1.1 + hHash * 0.8,
          rx: 0.2,
          ry: hHash * 3.1,
          rz: -0.15,
          color: palette[(idx + 2) % palette.length],
          hasSnowLip: false,
          isDropCornice: false,
        });
      }
    }
    return pieces;
  }, [cb, config, simCtxRef]);

  return (
    <group>
      {/* Terrain-Conforming Cliff-Drop Cornice Takeoff Lips (flush with snow so rider NEVER clips through!) */}
      {dropPads.map((dropPad, dIdx) => (
        <group key={`drop-${dIdx}`}>
          <mesh key={dropPad.geo.uuid} geometry={dropPad.geo}>
            <meshStandardMaterial
              map={cliffLipTex}
              roughness={0.74}
              polygonOffset
              polygonOffsetFactor={-1}
            />
          </mesh>
          {[
            { x: dropPad.leftWandX, y: dropPad.leftWandY, key: "l" },
            { x: dropPad.rightWandX, y: dropPad.rightWandY, key: "r" },
          ].map((w) => (
            <group key={w.key} position={[w.x, w.y, dropPad.lipZ + 0.3]}>
              <mesh position={[0, 1.25, 0]}>
                <cylinderGeometry args={[0.06, 0.06, 2.5, 6]} />
                <meshStandardMaterial color="#f59e0b" />
              </mesh>
              <mesh position={[0, 2.35, 0]}>
                <boxGeometry args={[0.45, 0.34, 0.08]} />
                <meshStandardMaterial color="#f59e0b" emissive="#d97706" emissiveIntensity={0.85} />
              </mesh>
            </group>
          ))}
        </group>
      ))}

      {crags.map((p, idx) => (
        <group key={idx} position={[p.x, p.y, p.z]}>
          {/* Craggy Granite Rock Buttress */}
          <mesh rotation={[p.rx, p.ry, p.rz]} scale={[p.sx, p.sy, p.sz]}>
            <dodecahedronGeometry args={[1, 0]} />
            <meshStandardMaterial color={p.color} roughness={0.94} metalness={0.04} />
          </mesh>
          {/* Secondary Stepped Rock Fracture Shelf */}
          <mesh
            position={[p.sx * 0.25, -p.sy * 0.22, -p.sz * 0.28]}
            rotation={[p.rx + 0.25, p.ry + 1.1, p.rz]}
            scale={[p.sx * 0.72, p.sy * 0.55, p.sz * 0.68]}
          >
            <dodecahedronGeometry args={[1, 0]} />
            <meshStandardMaterial color="#3c424b" roughness={0.96} />
          </mesh>
          {/* Snowy Cornice Pillow tucked flush beneath the snow lip (never poking up above skis!) */}
          {p.hasSnowLip && !p.isDropCornice && (
            <mesh
              position={[0, p.sy * 0.62, 0.1]}
              scale={[p.sx * 1.02, 0.34, p.sz * 0.9]}
            >
              <dodecahedronGeometry args={[1, 0]} />
              <meshStandardMaterial color="#f8fbff" roughness={0.76} />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
}

/**
 * Ground-planted Giant Slalom Racing Gate: every pole samples its own local snowpack elevation
 * (buried 0.35m below surface so poles NEVER float on cross-slopes or rollers!) and the colored
 * dye strip conforms vertex-by-vertex to the exact snow terrain between posts.
 */
function RacingGateMesh({
  gate,
  config,
  simCtxRef,
  groupRef,
}: {
  gate: RacingGate;
  config: MountainConfig;
  simCtxRef: React.MutableRefObject<SnowSimContext>;
  groupRef: (el: Group | null) => void;
}) {
  const poleColor = gate.color === "red" ? "#ef4444" : "#2563eb";
  const bannerColor = gate.color === "red" ? "#f43f5e" : "#38bdf8";
  const halfW = gate.width * 0.5;

  const {
    centerY,
    leftInnerDy,
    leftOuterDy,
    rightInnerDy,
    rightOuterDy,
    leftBannerY,
    leftBannerTilt,
    rightBannerY,
    rightBannerTilt,
    dyeGeo,
  } = useMemo(() => {
    const world = simCtxRef.current.world;
    setActiveTerrainShape(world.terrainShape);
    const kickers = world.kickers;
    const cliffBands = world.cliffBands;

    const cY = sampleMountainHeight(gate.x, gate.z, config, kickers, cliffBands);
    const lInY = sampleMountainHeight(gate.x - halfW, gate.z, config, kickers, cliffBands);
    const lOutY = sampleMountainHeight(gate.x - halfW - 0.72, gate.z, config, kickers, cliffBands);
    const rInY = sampleMountainHeight(gate.x + halfW, gate.z, config, kickers, cliffBands);
    const rOutY = sampleMountainHeight(gate.x + halfW + 0.72, gate.z, config, kickers, cliffBands);

    // Terrain-conforming snow dye strip (offset relative to [gate.x, cY, gate.z] so group flex works cleanly)
    const segX = 10;
    const segZ = 2;
    const vertCount = (segX + 1) * (segZ + 1);
    const positions = new Float32Array(vertCount * 3);
    const indices: number[] = [];
    let ptr = 0;
    for (let iz = 0; iz <= segZ; iz++) {
      const dz = 0.22 - (iz / segZ) * 0.44;
      for (let ix = 0; ix <= segX; ix++) {
        const dx = -halfW + (ix / segX) * gate.width;
        const y =
          sampleMountainHeight(gate.x + dx, gate.z + dz, config, kickers, cliffBands) - cY + 0.045;
        positions[ptr * 3] = dx;
        positions[ptr * 3 + 1] = y;
        positions[ptr * 3 + 2] = dz;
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
    geo.setIndex(indices);
    geo.computeVertexNormals();

    return {
      centerY: cY,
      leftInnerDy: lInY - cY,
      leftOuterDy: lOutY - cY,
      rightInnerDy: rInY - cY,
      rightOuterDy: rOutY - cY,
      leftBannerY: (lInY + lOutY) * 0.5 - cY + 1.78,
      leftBannerTilt: Math.atan2(lInY - lOutY, 0.72),
      rightBannerY: (rInY + rOutY) * 0.5 - cY + 1.78,
      rightBannerTilt: Math.atan2(rOutY - rInY, 0.72),
      dyeGeo: geo,
    };
  }, [gate, halfW, config, simCtxRef]);

  useEffect(() => {
    return () => {
      const g = dyeGeo;
      window.setTimeout(() => g.dispose(), 150);
    };
  }, [dyeGeo]);

  return (
    <group ref={groupRef} position={[gate.x, centerY, gate.z]}>
      {/* Left Dual-Pole GS Panel (each pole buried 0.35m into local snowpack!) */}
      <mesh position={[-halfW, leftInnerDy + 1.08, 0]}>
        <cylinderGeometry args={[0.055, 0.055, 2.86, 6]} />
        <meshStandardMaterial color={poleColor} roughness={0.4} />
      </mesh>
      <mesh position={[-halfW - 0.72, leftOuterDy + 1.08, 0]}>
        <cylinderGeometry args={[0.055, 0.055, 2.86, 6]} />
        <meshStandardMaterial color={poleColor} roughness={0.4} />
      </mesh>
      <mesh position={[-halfW - 0.36, leftBannerY, 0]} rotation={[0, 0, leftBannerTilt]}>
        <boxGeometry args={[0.74, 0.65, 0.04]} />
        <meshStandardMaterial
          color={bannerColor}
          emissive={bannerColor}
          emissiveIntensity={0.28}
          roughness={0.5}
        />
      </mesh>

      {/* Right Dual-Pole GS Panel (each pole buried 0.35m into local snowpack!) */}
      <mesh position={[halfW, rightInnerDy + 1.08, 0]}>
        <cylinderGeometry args={[0.055, 0.055, 2.86, 6]} />
        <meshStandardMaterial color={poleColor} roughness={0.4} />
      </mesh>
      <mesh position={[halfW + 0.72, rightOuterDy + 1.08, 0]}>
        <cylinderGeometry args={[0.055, 0.055, 2.86, 6]} />
        <meshStandardMaterial color={poleColor} roughness={0.4} />
      </mesh>
      <mesh position={[halfW + 0.36, rightBannerY, 0]} rotation={[0, 0, rightBannerTilt]}>
        <boxGeometry args={[0.74, 0.65, 0.04]} />
        <meshStandardMaterial
          color={bannerColor}
          emissive={bannerColor}
          emissiveIntensity={0.28}
          roughness={0.5}
        />
      </mesh>

      {/* Terrain-Conforming Colored Snow Dye Strip Between Gate Posts */}
      <mesh key={dyeGeo.uuid} geometry={dyeGeo}>
        <meshBasicMaterial
          color={bannerColor}
          transparent
          opacity={0.58}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>
    </group>
  );
}

export function MountainEntities({ config, simCtxRef }: MountainEntitiesProps) {
  const world = simCtxRef.current.world;
  setActiveTerrainShape(world.terrainShape);

  const jumpTex = useMemo(() => createJumpDeckTexture(), []);
  const cliffLipTex = useMemo(() => createCliffLipTexture(), []);
  const landingTex = useMemo(() => createLandingZoneTexture(), []);
  useEffect(() => {
    return () => {
      jumpTex.dispose();
      cliffLipTex.dispose();
      landingTex.dispose();
    };
  }, [jumpTex, cliffLipTex, landingTex]);

  const jerryRefs = useRef<(Group | null)[]>([]);
  const jerryLeftArmRefs = useRef<(Group | null)[]>([]);
  const jerryRightArmRefs = useRef<(Group | null)[]>([]);
  const jerryIceRefs = useRef<(Group | null)[]>([]);
  const bearRefs = useRef<(Group | null)[]>([]);
  const bearBodyRefs = useRef<(Group | null)[]>([]);
  const bearAlertRefs = useRef<(Group | null)[]>([]);
  const mooseRefs = useRef<(Group | null)[]>([]);
  const mooseBodyRefs = useRef<(Group | null)[]>([]);
  const mooseHeadRefs = useRef<(Group | null)[]>([]);
  const mooseAlertRefs = useRef<(Group | null)[]>([]);
  const pickupRefs = useRef<(Group | null)[]>([]);
  const gateRefs = useRef<(Group | null)[]>([]);
  const projMeshRef = useRef<InstancedMesh>(null);
  const burstMeshRef = useRef<InstancedMesh>(null);

  const dummyMat = useMemo(() => new Matrix4(), []);
  const dummyPos = useMemo(() => new Vector3(), []);
  const dummyQuat = useMemo(() => new Quaternion(), []);
  const dummyScale = useMemo(() => new Vector3(), []);

  useFrame(({ clock }) => {
    const ctx = simCtxRef.current;
    const t = clock.elapsedTime;

    // ── 1. Update Racing Gates visual state (flex on clip / glow on clear) ──
    for (let i = 0; i < ctx.world.gates.length; i++) {
      const g = ctx.world.gates[i];
      const grp = gateRefs.current[i];
      if (!grp) continue;
      if (g.clipped) {
        grp.rotation.x = -0.62;
      } else {
        grp.rotation.x = 0;
      }
    }

    // ── 2. Update Jerrys ──
    for (let i = 0; i < ctx.world.jerrys.length; i++) {
      const j = ctx.world.jerrys[i];
      const grp = jerryRefs.current[i];
      if (!grp) continue;

      if (j.bonked && j.bonkTimer <= 0.02) {
        grp.visible = false;
        continue;
      }
      grp.visible = true;
      grp.position.set(j.x, j.y, j.z);

      if (j.bonked) {
        const spin = (2.6 - j.bonkTimer) * 9.5;
        grp.rotation.set(spin * 0.7, spin, spin * 0.5);
      } else if (j.grabbedByBearId >= 0) {
        // Hoisted sideways & kicking wildly while carried off by a Bear!!
        grp.rotation.set(1.15 + Math.sin(t * 16) * 0.25, -j.headingRad + Math.PI * 0.5, Math.cos(t * 14) * 0.35);
      } else {
        grp.rotation.set(0, -j.headingRad, Math.sin(t * 5 + j.phase) * 0.09);
      }

      const la = jerryLeftArmRefs.current[i];
      const ra = jerryRightArmRefs.current[i];
      if (la && ra) {
        const flailRate = j.grabbedByBearId >= 0 ? 22 : 7.5;
        const flailAmp = j.grabbedByBearId >= 0 ? 0.95 : 0.55;
        const flail = Math.sin(t * flailRate + j.phase) * flailAmp;
        la.rotation.z = -1.15 + flail;
        ra.rotation.z = 1.15 - flail;
      }

      const iceShell = jerryIceRefs.current[i];
      if (iceShell) {
        iceShell.visible = j.bonked && j.bonkTimer > 0.02;
      }
    }

    // ── 3. Update Mountain Bears ──
    for (let i = 0; i < ctx.world.bears.length; i++) {
      const b = ctx.world.bears[i];
      const grp = bearRefs.current[i];
      if (!grp) continue;

      grp.position.set(b.x, b.y, b.z);
      grp.rotation.set(0, -b.headingRad, 0);

      const body = bearBodyRefs.current[i];
      if (body) {
        if (b.state === "alert") {
          body.rotation.x = -0.68; // Rear up aggressively!
          body.position.y = 1.35 * b.scale;
        } else if (b.state === "charge" || b.state === "carry_jerry") {
          body.rotation.x = Math.sin(b.stridePhase) * 0.14;
          body.position.y = (0.95 + Math.abs(Math.sin(b.stridePhase)) * 0.22) * b.scale;
        } else if (b.state === "stunned") {
          body.rotation.x = 0.08;
          body.rotation.z = Math.sin(t * 14) * 0.16;
          body.position.y = 0.92 * b.scale;
        } else {
          body.rotation.x = 0;
          body.rotation.z = Math.sin(b.stridePhase) * 0.05;
          body.position.y = 0.92 * b.scale;
        }
      }

      const alertBadge = bearAlertRefs.current[i];
      if (alertBadge) {
        alertBadge.visible = b.state === "alert" || b.state === "charge";
        alertBadge.position.y = 2.65 * b.scale + Math.sin(t * 10) * 0.16;
        alertBadge.rotation.y = t * 3.2;
      }
    }

    // ── 3B. Update Stubborn Alpine Bull Moose ──
    for (let i = 0; i < ctx.world.moose.length; i++) {
      const m = ctx.world.moose[i];
      const grp = mooseRefs.current[i];
      if (!grp) continue;

      grp.position.set(m.x, m.y, m.z);
      grp.rotation.set(0, -m.headingRad, 0);

      const body = mooseBodyRefs.current[i];
      if (body) {
        const trotBounce = m.state === "block" ? Math.abs(Math.sin(m.stridePhase)) * 0.16 : 0;
        body.position.y = (1.42 + trotBounce) * m.scale;
        body.rotation.z =
          m.state === "stunned" ? Math.sin(t * 12) * 0.14 : Math.sin(m.stridePhase) * 0.05;
      }
      const head = mooseHeadRefs.current[i];
      if (head) {
        // Lower antlers aggressively when stepping into your path!
        head.rotation.x = m.state === "block" ? 0.34 : Math.sin(t * 1.8 + m.id) * 0.08;
      }
      const alert = mooseAlertRefs.current[i];
      if (alert) {
        alert.visible = m.state === "block";
        alert.position.y = 3.15 * m.scale + Math.sin(t * 9) * 0.14;
        alert.rotation.y = t * 2.8;
      }
    }

    // ── 4. Update Floating Snowball Pickups ──
    for (let i = 0; i < ctx.world.pickups.length; i++) {
      const p = ctx.world.pickups[i];
      const grp = pickupRefs.current[i];
      if (!grp) continue;
      grp.visible = !p.collected;
      if (!p.collected) {
        grp.position.set(p.x, p.y + Math.sin(p.spinPhase) * 0.22, p.z);
        grp.rotation.y = p.spinPhase;
      }
    }

    // ── 5. Update Flying Snowball Projectiles ──
    if (projMeshRef.current) {
      for (let i = 0; i < MAX_PROJECTILES; i++) {
        const pr = ctx.projectiles[i];
        if (pr && pr.active) {
          dummyPos.set(pr.x, pr.y, pr.z);
          dummyScale.setScalar(0.36);
        } else {
          dummyPos.set(0, -500, 0);
          dummyScale.setScalar(0);
        }
        dummyMat.compose(dummyPos, dummyQuat, dummyScale);
        projMeshRef.current.setMatrixAt(i, dummyMat);
      }
      projMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    // ── 6. Update Snow Burst Effects ──
    if (burstMeshRef.current) {
      for (let i = 0; i < MAX_BURSTS; i++) {
        const ev = ctx.bursts[i];
        if (ev) {
          const prog = Math.min(1, ev.age / 0.75);
          const sc = ev.intensity * (0.45 + prog * 2.1) * (1 - prog * 0.85);
          dummyPos.set(ev.x, ev.y + prog * 0.9, ev.z);
          dummyScale.setScalar(Math.max(0.01, sc));
        } else {
          dummyPos.set(0, -500, 0);
          dummyScale.setScalar(0);
        }
        dummyMat.compose(dummyPos, dummyQuat, dummyScale);
        burstMeshRef.current.setMatrixAt(i, dummyMat);
      }
      burstMeshRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* ── 1. GIANT SLALOM RACING GATES (Red & Blue Alternating Pairs, Individually Ground-Planted!) ── */}
      {world.gates.map((g, idx) => (
        <RacingGateMesh
          key={g.id}
          gate={g}
          config={config}
          simCtxRef={simCtxRef}
          groupRef={(el) => {
            gateRefs.current[idx] = el;
          }}
        />
      ))}

      {/* ── 2. TERRAIN PARK RAILS & FUN-BOXES ── */}
      {world.rails.map((rail) => (
        <ParkRailMesh key={rail.id} rail={rail} config={config} simCtxRef={simCtxRef} />
      ))}

      {/* ── 2B. LAYERED 3D GRANITE CLIFF BANDS + CLEAR CORNICE DROP LIPS! ── */}
      {world.cliffBands.map((cb) => (
        <DetailedCliffBandMesh
          key={cb.id}
          cb={cb}
          config={config}
          simCtxRef={simCtxRef}
          cliffLipTex={cliffLipTex}
        />
      ))}

      {/* ── 2B-2. TEXTURED SNOW JUMP TAKEOFF RAMPS (WIND-LIPS & PARK KICKERS!) ── */}
      {world.kickers.map((k) => (
        <TexturedJumpRampMesh
          key={k.id}
          kicker={k}
          config={config}
          simCtxRef={simCtxRef}
          jumpTex={jumpTex}
          landingTex={landingTex}
        />
      ))}

      {/* ── 2C. SCULPTED MULTI-SHARD GRANITE ROCK OUTCROPS & COULOIR WALLS! ── */}
      {world.rocks.map((rk) => (
        <group key={rk.id} position={[rk.x, rk.y, rk.z]} rotation={[0, rk.rotY, 0]}>
          {/* Primary Angular Granite Spire */}
          <mesh position={[0, rk.ry * 0.42, 0]} scale={[rk.rx, rk.ry * 0.76, rk.rz]}>
            <dodecahedronGeometry args={[1, 0]} />
            <meshStandardMaterial color="#525b68" roughness={0.93} metalness={0.05} />
          </mesh>
          {/* Secondary Warm-Ochre Fractured Granite Rib */}
          <mesh
            position={[rk.rx * 0.42, rk.ry * 0.28, -rk.rz * 0.28]}
            rotation={[0.22, 0.9, -0.18]}
            scale={[rk.rx * 0.76, rk.ry * 0.58, rk.rz * 0.74]}
          >
            <dodecahedronGeometry args={[1, 0]} />
            <meshStandardMaterial color="#5a5047" roughness={0.95} />
          </mesh>
          {/* Dark Granite Base Talus Skirt */}
          <mesh
            position={[-rk.rx * 0.38, rk.ry * 0.18, rk.rz * 0.22]}
            rotation={[-0.18, 1.7, 0.2]}
            scale={[rk.rx * 0.68, rk.ry * 0.42, rk.rz * 0.66]}
          >
            <dodecahedronGeometry args={[1, 0]} />
            <meshStandardMaterial color="#3c444f" roughness={0.96} />
          </mesh>
          {/* Snow-Dusted Boulder Crown */}
          {rk.snowCap && (
            <mesh position={[0, rk.ry * 0.82, 0.08]} scale={[rk.rx * 0.78, rk.ry * 0.26, rk.rz * 0.76]}>
              <dodecahedronGeometry args={[1, 0]} />
              <meshStandardMaterial color="#f4f9ff" roughness={0.78} />
            </mesh>
          )}
        </group>
      ))}

      {/* ── 3. COMICAL 3D JERRYS ── */}
      {world.jerrys.map((j, idx) => (
        <group
          key={j.id}
          ref={(el) => {
            jerryRefs.current[idx] = el;
          }}
          position={[j.x, j.y, j.z]}
        >
          {j.isBoarder ? (
            <mesh position={[0, 0.05, 0]} rotation={[0, Math.PI / 2, 0]}>
              <boxGeometry args={[0.34, 0.04, 1.5]} />
              <meshStandardMaterial color={j.accentColor} roughness={0.4} />
            </mesh>
          ) : (
            <group>
              {/* Classic Wide Jerry Pizza-Wedge Skis! */}
              <mesh position={[-0.24, 0.04, 0]} rotation={[0, -0.34, 0]}>
                <boxGeometry args={[0.11, 0.03, 1.55]} />
                <meshStandardMaterial color={j.accentColor} roughness={0.4} />
              </mesh>
              <mesh position={[0.24, 0.04, 0]} rotation={[0, 0.34, 0]}>
                <boxGeometry args={[0.11, 0.03, 1.55]} />
                <meshStandardMaterial color={j.accentColor} roughness={0.4} />
              </mesh>
            </group>
          )}

          {/* Denim / Neon Legs */}
          <mesh position={[-0.18, 0.48, 0]}>
            <capsuleGeometry args={[0.1, 0.5, 4, 7]} />
            <meshStandardMaterial color="#1d4ed8" roughness={0.85} />
          </mesh>
          <mesh position={[0.18, 0.48, 0]}>
            <capsuleGeometry args={[0.1, 0.5, 4, 7]} />
            <meshStandardMaterial color="#1d4ed8" roughness={0.85} />
          </mesh>

          {/* Bright Neon Retro Jacket */}
          <mesh position={[0, 1.12, 0]}>
            <capsuleGeometry args={[0.24, 0.42, 6, 8]} />
            <meshStandardMaterial color={j.suitColor} roughness={0.65} />
          </mesh>

          {/* Head + Oversized Helmet + Signature Gaper-Gap Goggles */}
          <group position={[0, 1.62, 0]}>
            <mesh>
              <sphereGeometry args={[0.18, 10, 10]} />
              <meshStandardMaterial color="#fde68a" roughness={0.7} />
            </mesh>
            {/* Helmet pushed way back on head for maximum Jerry energy */}
            <mesh position={[0, 0.07, 0.04]}>
              <sphereGeometry args={[0.19, 10, 10]} />
              <meshStandardMaterial color={j.accentColor} roughness={0.4} />
            </mesh>
            {/* Low Goggles leaving the unmistakable forehead gap! */}
            <mesh position={[0, -0.04, -0.155]}>
              <boxGeometry args={[0.25, 0.09, 0.08]} />
              <meshStandardMaterial color="#111827" roughness={0.2} />
            </mesh>
          </group>

          {/* Flailing Airplane Arms! */}
          <group
            ref={(el) => {
              jerryLeftArmRefs.current[idx] = el;
            }}
            position={[-0.28, 1.32, 0]}
          >
            <mesh position={[0, -0.25, 0]}>
              <capsuleGeometry args={[0.075, 0.36, 4, 6]} />
              <meshStandardMaterial color={j.suitColor} roughness={0.65} />
            </mesh>
          </group>
          <group
            ref={(el) => {
              jerryRightArmRefs.current[idx] = el;
            }}
            position={[0.28, 1.32, 0]}
          >
            <mesh position={[0, -0.25, 0]}>
              <capsuleGeometry args={[0.075, 0.36, 4, 6]} />
              <meshStandardMaterial color={j.suitColor} roughness={0.65} />
            </mesh>
          </group>

          {/* Translucent Sparkling Ice Cube Shell when Frozen by a Snowball! */}
          <group
            ref={(el) => {
              jerryIceRefs.current[idx] = el;
            }}
            position={[0, 0.95, 0]}
            visible={false}
          >
            <mesh>
              <boxGeometry args={[0.96, 1.92, 0.92]} />
              <meshStandardMaterial
                color="#7dd3fc"
                emissive="#38bdf8"
                emissiveIntensity={0.45}
                roughness={0.12}
                metalness={0.1}
                transparent
                opacity={0.42}
              />
            </mesh>
          </group>
        </group>
      ))}

      {/* ── 4. MOUNTAIN BEARS ── */}
      {world.bears.map((b, idx) => (
        <group
          key={b.id}
          ref={(el) => {
            bearRefs.current[idx] = el;
          }}
          position={[b.x, b.y, b.z]}
        >
          <group
            ref={(el) => {
              bearBodyRefs.current[idx] = el;
            }}
            position={[0, 0.92 * b.scale, 0]}
            scale={[b.scale, b.scale, b.scale]}
          >
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <capsuleGeometry args={[0.62, 1.05, 6, 10]} />
              <meshStandardMaterial color={b.furColor} roughness={0.92} />
            </mesh>
            <mesh position={[0, 0.25, -0.35]}>
              <sphereGeometry args={[0.56, 10, 10]} />
              <meshStandardMaterial color={b.furColor} roughness={0.92} />
            </mesh>
            <group position={[0, 0.18, -1.08]}>
              <mesh>
                <sphereGeometry args={[0.42, 10, 10]} />
                <meshStandardMaterial color={b.furColor} roughness={0.9} />
              </mesh>
              <mesh position={[0, -0.07, -0.34]}>
                <boxGeometry args={[0.28, 0.24, 0.36]} />
                <meshStandardMaterial color="#8c6244" roughness={0.85} />
              </mesh>
              <mesh position={[0, -0.02, -0.53]}>
                <sphereGeometry args={[0.08, 8, 8]} />
                <meshStandardMaterial color="#0f172a" roughness={0.4} />
              </mesh>
              <mesh position={[-0.28, 0.32, 0.05]}>
                <sphereGeometry args={[0.12, 8, 8]} />
                <meshStandardMaterial color={b.furColor} roughness={0.9} />
              </mesh>
              <mesh position={[0.28, 0.32, 0.05]}>
                <sphereGeometry args={[0.12, 8, 8]} />
                <meshStandardMaterial color={b.furColor} roughness={0.9} />
              </mesh>
            </group>

            {[
              [-0.4, -0.55, -0.58],
              [0.4, -0.55, -0.58],
              [-0.42, -0.55, 0.56],
              [0.42, -0.55, 0.56],
            ].map(([lx, ly, lz], lIdx) => (
              <mesh key={lIdx} position={[lx, ly, lz]}>
                <capsuleGeometry args={[0.19, 0.48, 5, 8]} />
                <meshStandardMaterial color={b.furColor} roughness={0.94} />
              </mesh>
            ))}
          </group>

          {/* Pulsing Red Danger Diamond above Charging Bear! */}
          <group
            ref={(el) => {
              bearAlertRefs.current[idx] = el;
            }}
            position={[0, 2.7 * b.scale, 0]}
            visible={false}
          >
            <mesh>
              <octahedronGeometry args={[0.42, 0]} />
              <meshStandardMaterial
                color="#f43f5e"
                emissive="#e11d48"
                emissiveIntensity={2.2}
              />
            </mesh>
          </group>
        </group>
      ))}

      {/* ── 4B. STUBBORN ALPINE BULL MOOSE WITH HUGE PALMATE ANTLERS! ── */}
      {world.moose.map((m, idx) => (
        <group
          key={m.id}
          ref={(el) => {
            mooseRefs.current[idx] = el;
          }}
          position={[m.x, m.y, m.z]}
        >
          <group
            ref={(el) => {
              mooseBodyRefs.current[idx] = el;
            }}
            position={[0, 1.42 * m.scale, 0]}
            scale={[m.scale, m.scale, m.scale]}
          >
            {/* Tall Dark-Chestnut Humped Moose Torso */}
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <capsuleGeometry args={[0.56, 1.45, 6, 10]} />
              <meshStandardMaterial color="#3b2618" roughness={0.93} />
            </mesh>
            {/* Iconic High Shoulder Hump */}
            <mesh position={[0, 0.34, -0.45]}>
              <sphereGeometry args={[0.48, 8, 8]} />
              <meshStandardMaterial color="#2c1b10" roughness={0.94} />
            </mesh>

            {/* Long Stilt Moose Legs */}
            {[
              [-0.36, -0.82, -0.64],
              [0.36, -0.82, -0.64],
              [-0.36, -0.82, 0.64],
              [0.36, -0.82, 0.64],
            ].map(([lx, ly, lz], lIdx) => (
              <mesh key={lIdx} position={[lx, ly, lz]}>
                <capsuleGeometry args={[0.11, 0.96, 4, 7]} />
                <meshStandardMaterial color="#4a3424" roughness={0.94} />
              </mesh>
            ))}

            {/* Articulated Moose Head, Long Snout, Dewlap Bell & Wide Palmate Antlers! */}
            <group
              ref={(el) => {
                mooseHeadRefs.current[idx] = el;
              }}
              position={[0, 0.38, -1.08]}
            >
              {/* Head & Long Bulbous Snout */}
              <mesh position={[0, 0.08, -0.18]} rotation={[0.25, 0, 0]}>
                <capsuleGeometry args={[0.25, 0.56, 5, 8]} />
                <meshStandardMaterial color="#472f1e" roughness={0.9} />
              </mesh>
              {/* Throat Dewlap "Bell" */}
              <mesh position={[0, -0.22, -0.05]}>
                <capsuleGeometry args={[0.09, 0.22, 4, 6]} />
                <meshStandardMaterial color="#2a190e" roughness={0.95} />
              </mesh>
              {/* Massive Left & Right Palmate Bull Antlers */}
              {[-1, 1].map((side) => (
                <group
                  key={side}
                  position={[side * 0.24, 0.36, 0.02]}
                  rotation={[0.15, side * 0.22, -side * 0.42]}
                >
                  {/* Main Antler Beam */}
                  <mesh position={[side * 0.34, 0.16, 0]} rotation={[0, 0, -side * 0.95]}>
                    <cylinderGeometry args={[0.05, 0.075, 0.78, 6]} />
                    <meshStandardMaterial color="#d6c5a9" roughness={0.78} />
                  </mesh>
                  {/* Wide Palmate Antler Paddle */}
                  <mesh position={[side * 0.76, 0.36, -0.05]} rotation={[0.2, side * 0.3, -side * 0.35]}>
                    <boxGeometry args={[0.68, 0.14, 0.52]} />
                    <meshStandardMaterial color="#e2d4bc" roughness={0.75} />
                  </mesh>
                  {/* Antler Tine Points */}
                  {[-0.18, 0, 0.18].map((tz, tIdx) => (
                    <mesh
                      key={tIdx}
                      position={[side * 0.95, 0.54, tz]}
                      rotation={[0, 0, -side * 0.28]}
                    >
                      <coneGeometry args={[0.05, 0.36, 5]} />
                      <meshStandardMaterial color="#ede2ce" roughness={0.72} />
                    </mesh>
                  ))}
                </group>
              ))}
            </group>
          </group>

          {/* Amber Warning Diamond when Moose steps into your line! */}
          <group
            ref={(el) => {
              mooseAlertRefs.current[idx] = el;
            }}
            position={[0, 3.15 * m.scale, 0]}
            visible={false}
          >
            <mesh>
              <octahedronGeometry args={[0.38, 0]} />
              <meshStandardMaterial
                color="#f59e0b"
                emissive="#d97706"
                emissiveIntensity={2.0}
              />
            </mesh>
          </group>
        </group>
      ))}

      {/* ── 5. FLOATING GLOWING SNOWBALL POWER-UP ORBS ── */}
      {world.pickups.map((p, idx) => (
        <group
          key={p.id}
          ref={(el) => {
            pickupRefs.current[idx] = el;
          }}
          position={[p.x, p.y, p.z]}
        >
          <mesh>
            <icosahedronGeometry args={[0.52, 1]} />
            <meshStandardMaterial
              color="#e0f2fe"
              emissive="#38bdf8"
              emissiveIntensity={1.55}
              roughness={0.22}
            />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.82, 0.06, 8, 20]} />
            <meshStandardMaterial
              color="#7dd3fc"
              emissive="#0ea5e9"
              emissiveIntensity={1.8}
            />
          </mesh>
        </group>
      ))}

      {/* ── 6. FLYING SNOWBALL PROJECTILES ── */}
      <instancedMesh
        ref={projMeshRef}
        args={[undefined, undefined, MAX_PROJECTILES]}
        frustumCulled={false}
      >
        <icosahedronGeometry args={[1, 1]} />
        <meshStandardMaterial
          color="#f0f9ff"
          emissive="#38bdf8"
          emissiveIntensity={1.35}
          roughness={0.25}
        />
      </instancedMesh>

      {/* ── 7. EXPLOSIVE SNOW-POOF BURSTS ── */}
      <instancedMesh
        ref={burstMeshRef}
        args={[undefined, undefined, MAX_BURSTS]}
        frustumCulled={false}
      >
        <dodecahedronGeometry args={[1, 0]} />
        <meshStandardMaterial
          color="#f0f9ff"
          emissive="#7dd3fc"
          emissiveIntensity={0.4}
          transparent
          opacity={0.72}
          roughness={0.7}
        />
      </instancedMesh>
    </group>
  );
}
