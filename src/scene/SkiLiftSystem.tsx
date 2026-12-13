import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Group, Mesh } from "three/webgpu";
import type { MountainConfig, SnowSimState } from "../sim/types";
import {
  BASE_LIFT_Z,
  LIFT_CORRAL_HALF_WIDTH,
  LIFT_X,
  SUMMIT_LIFT_Z,
  type MountainWorld,
  sampleMountainHeight,
} from "../sim/mountainField";

interface SkiLiftSystemProps {
  config: MountainConfig;
  world: MountainWorld;
  simStateRef: React.MutableRefObject<SnowSimState>;
  simPaused?: boolean;
}

const CHAIR_COUNT = 26;
const CABLE_HALF_SPAN = 1.65;
const CABLE_CLEARANCE = 7.4;

export function SkiLiftSystem({ config, world, simStateRef, simPaused = false }: SkiLiftSystemProps) {
  const summitWheelRef = useRef<Mesh>(null);
  const baseWheelRef = useRef<Mesh>(null);
  const chairRefs = useRef<(Group | null)[]>([]);
  const boardingChairRef = useRef<Group>(null);
  const boardingBarRef = useRef<Mesh>(null);
  const phaseRef = useRef(0);

  const summitY = useMemo(
    () => sampleMountainHeight(LIFT_X, SUMMIT_LIFT_Z, config, world.kickers, world.cliffBands),
    [config, world.kickers, world.cliffBands],
  );
  const baseY = useMemo(
    () => sampleMountainHeight(LIFT_X, BASE_LIFT_Z, config, world.kickers, world.cliffBands),
    [config, world.kickers, world.cliffBands],
  );
  const lodgeY = useMemo(
    () => sampleMountainHeight(LIFT_X - 28, BASE_LIFT_Z - 26, config, world.kickers, world.cliffBands),
    [config, world.kickers, world.cliffBands],
  );

  // 14 Steel Lift Towers spaced evenly from Base Lift Entrance up to Summit Lift Exit
  const towers = useMemo(() => {
    const list: { z: number; y: number }[] = [];
    const towerCount = 14;
    for (let i = 1; i <= towerCount; i++) {
      const t = i / (towerCount + 1);
      const z = BASE_LIFT_Z + (SUMMIT_LIFT_Z - BASE_LIFT_Z) * t;
      const y = sampleMountainHeight(LIFT_X, z, config, world.kickers, world.cliffBands);
      list.push({ z, y });
    }
    return list;
  }, [config, world.kickers, world.cliffBands]);

  // Continuous segmented haul-rope cable links connecting each tower
  const cableSegments = useMemo(() => {
    const pts: { z: number; y: number }[] = [
      { z: BASE_LIFT_Z, y: baseY + 4.8 },
      ...towers.map((t) => ({ z: t.z, y: t.y + CABLE_CLEARANCE })),
      { z: SUMMIT_LIFT_Z, y: summitY + 4.8 },
    ];
    const segs: {
      midZ: number;
      midY: number;
      len: number;
      pitch: number;
    }[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dz = b.z - a.z;
      const dy = b.y - a.y;
      const len = Math.hypot(dz, dy);
      const pitch = Math.atan2(dy, dz);
      segs.push({
        midZ: (a.z + b.z) * 0.5,
        midY: (a.y + b.y) * 0.5,
        len,
        pitch,
      });
    }
    return segs;
  }, [towers, baseY, summitY]);

  // Glowing Base Lift Entrance approach beacons on the snow!
  const entranceBeacons = useMemo(() => {
    const arr: { x: number; y: number; z: number }[] = [];
    for (let i = 0; i < 6; i++) {
      const z = BASE_LIFT_Z + 68 - i * 11;
      for (const side of [-1, 1]) {
        const x = LIFT_X + side * (LIFT_CORRAL_HALF_WIDTH + 0.5);
        arr.push({
          x,
          y: sampleMountainHeight(x, z, config, world.kickers, world.cliffBands),
          z,
        });
      }
    }
    return arr;
  }, [config, world.kickers, world.cliffBands]);

  useFrame((_, delta) => {
    const dt = simPaused ? 0 : Math.min(delta, 0.05);
    phaseRef.current = (phaseRef.current + dt * 0.0085) % 1;

    if (summitWheelRef.current) summitWheelRef.current.rotation.y += dt * 1.45;
    if (baseWheelRef.current) baseWheelRef.current.rotation.y += dt * 1.45;

    const spanZ = SUMMIT_LIFT_Z - BASE_LIFT_Z;
    for (let i = 0; i < CHAIR_COUNT; i++) {
      const g = chairRefs.current[i];
      if (!g) continue;
      const isUphill = i < CHAIR_COUNT / 2;
      const idxInSide = isUphill ? i : i - CHAIR_COUNT / 2;
      const halfCount = CHAIR_COUNT / 2;
      const rawT = (idxInSide / halfCount + phaseRef.current) % 1;
      const t = isUphill ? rawT : 1 - rawT;

      const z = BASE_LIFT_Z + spanZ * t;
      const groundY = sampleMountainHeight(LIFT_X, z, config, world.kickers, world.cliffBands);
      // Lower smoothly near Summit Unload & Base Load stations so chairs pass right at loading height!
      const terminalDip =
        Math.min(1, Math.min(t * 18, (1 - t) * 18));
      const cableY = groundY + 4.8 + terminalDip * (CABLE_CLEARANCE - 4.8);

      g.position.set(LIFT_X + (isUphill ? CABLE_HALF_SPAN : -CABLE_HALF_SPAN), cableY, z);
      // Uphill chairs face +Z (rotation.y = 0 -> backrest behind rider at -Z, safety bar in front at +Z)!
      g.rotation.y = isUphill ? 0 : Math.PI;
    }

    // Dedicated physical 3D Hero Chair: drops you off at Summit Unload & picks you up at Base Load!
    const bc = boardingChairRef.current;
    if (bc) {
      const s = simStateRef.current;
      if (s.phase === "lift_unload" && s.liftProgress < 0.45) {
        // Summit Unload Chair glides right up behind the skier as they stand up & ski down the unload ramp!
        bc.visible = true;
        const u = Math.min(1, s.liftProgress / 0.45);
        const cz = SUMMIT_LIFT_Z - 1.5 - u * 4.5;
        const gY = sampleMountainHeight(LIFT_X, cz, config, world.kickers, world.cliffBands);
        bc.position.set(LIFT_X + CABLE_HALF_SPAN, gY + 3.25, cz);
        bc.rotation.y = Math.PI;
        if (boardingBarRef.current) {
          boardingBarRef.current.position.y = -1.42; // safety bar raised for unload!
        }
      } else if (s.phase === "lift_load" || (s.phase === "finished" && s.caughtBaseLift)) {
        bc.visible = true;
        const boardX = LIFT_X + CABLE_HALF_SPAN;
        const boardZ = BASE_LIFT_Z + 4.8;
        let cz: number;
        if (s.liftProgress < 0.35) {
          // Sweep forward from bullwheel right behind the waiting skier to scoop them onto the bench!
          const u = s.liftProgress / 0.35;
          cz = BASE_LIFT_Z + 0.4 + u * (boardZ - (BASE_LIFT_Z + 0.4));
        } else {
          cz = s.z;
        }
        const gY = sampleMountainHeight(LIFT_X, cz, config, world.kickers, world.cliffBands);
        const cableT = Math.max(0, Math.min(1, (cz - BASE_LIFT_Z) / spanZ));
        const termDip = Math.min(1, Math.min(cableT * 18, (1 - cableT) * 18));
        const cY = gY + 4.8 + termDip * (CABLE_CLEARANCE - 4.8);
        bc.position.set(boardX, cY, cz);
        bc.rotation.y = 0;
        if (boardingBarRef.current) {
          // Safety bar swings down neatly in front of the rider after boarding!
          const barClosed = s.liftProgress >= 0.4 ? Math.min(1, (s.liftProgress - 0.4) / 0.14) : 0;
          boardingBarRef.current.position.y = -1.96 + (1 - barClosed) * 0.55;
        }
      } else {
        bc.visible = false;
      }
    }
  });

  return (
    <group>
      {/* Dedicated Hero Boarding Chairlift Seat (physically picks up & carries the rider uphill!) */}
      <group ref={boardingChairRef} visible={false}>
        <mesh position={[0, -1.15, 0]}>
          <cylinderGeometry args={[0.05, 0.05, 2.3, 6]} />
          <meshStandardMaterial color="#334155" metalness={0.65} roughness={0.4} />
        </mesh>
        <mesh position={[0, -2.3, 0]}>
          <boxGeometry args={[2.25, 0.16, 0.68]} />
          <meshStandardMaterial color="#0ea5e9" roughness={0.5} />
        </mesh>
        <mesh position={[0, -1.86, -0.3]}>
          <boxGeometry args={[2.25, 0.78, 0.14]} />
          <meshStandardMaterial color="#0284c7" roughness={0.5} />
        </mesh>
        <mesh ref={boardingBarRef} position={[0, -1.96, 0.28]}>
          <boxGeometry args={[2.1, 0.06, 0.06]} />
          <meshStandardMaterial color="#facc15" roughness={0.38} />
        </mesh>
      </group>

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* 1. SUMMIT SKI LIFT EXIT TERMINAL (Run Start)                         */}
      {/* Dedicated Hero Boarding Chairlift Seat (physically picks up & carries the rider uphill!) */}
      <group ref={boardingChairRef} visible={false}>
        <mesh position={[0, -1.15, 0]}>
          <cylinderGeometry args={[0.05, 0.05, 2.3, 6]} />
          <meshStandardMaterial color="#334155" metalness={0.65} roughness={0.4} />
        </mesh>
        <mesh position={[0, -2.3, 0]}>
          <boxGeometry args={[2.25, 0.16, 0.68]} />
          <meshStandardMaterial color="#0ea5e9" roughness={0.5} />
        </mesh>
        <mesh position={[0, -1.86, -0.3]}>
          <boxGeometry args={[2.25, 0.78, 0.14]} />
          <meshStandardMaterial color="#0284c7" roughness={0.5} />
        </mesh>
        <mesh ref={boardingBarRef} position={[0, -1.96, 0.28]}>
          <boxGeometry args={[2.1, 0.06, 0.06]} />
          <meshStandardMaterial color="#facc15" roughness={0.38} />
        </mesh>
      </group>

      {/* ════════════════════════════════════════════════════════════════════ */}
      <group position={[LIFT_X, summitY, SUMMIT_LIFT_Z]}>
        {/* Concrete & Timber Terminal Support Columns */}
        <mesh position={[0, 2.8, 1.8]}>
          <boxGeometry args={[4.4, 5.6, 2.2]} />
          <meshStandardMaterial color="#334155" roughness={0.65} metalness={0.35} />
        </mesh>
        {/* Overhead Drive Housing Canopy */}
        <mesh position={[0, 5.9, -0.5]}>
          <boxGeometry args={[5.8, 1.15, 7.2]} />
          <meshStandardMaterial color="#1e293b" roughness={0.55} metalness={0.3} />
        </mesh>
        {/* Snow on Terminal Roof */}
        <mesh position={[0, 6.62, -0.5]}>
          <boxGeometry args={[6.0, 0.35, 7.4]} />
          <meshStandardMaterial color="#f1f5f9" roughness={0.8} />
        </mesh>
        {/* Spinning Overhead Summit Bullwheel */}
        <mesh ref={summitWheelRef} position={[0, 4.95, -1.2]}>
          <cylinderGeometry args={[2.0, 2.0, 0.28, 20]} />
          <meshStandardMaterial color="#f59e0b" roughness={0.35} metalness={0.65} />
        </mesh>

        {/* Alpine Liftie Control Hut */}
        <group position={[5.6, 0, -2.5]}>
          <mesh position={[0, 1.75, 0]}>
            <boxGeometry args={[3.4, 3.5, 3.6]} />
            <meshStandardMaterial color="#78350f" roughness={0.85} />
          </mesh>
          {/* Warm glowing hut window */}
          <mesh position={[-1.72, 2.05, 0]}>
            <boxGeometry args={[0.08, 1.15, 1.8]} />
            <meshStandardMaterial
              color="#fef08a"
              emissive="#f59e0b"
              emissiveIntensity={1.2}
            />
          </mesh>
          {/* Snowy Pitched Roof */}
          <mesh position={[0, 4.15, 0]} rotation={[0, Math.PI / 4, 0]}>
            <coneGeometry args={[3.15, 1.8, 4]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.75} />
          </mesh>
        </group>

        {/* "UNLOAD / TIPS UP" Archway Gate Downhill of Terminal */}
        <group position={[-1.6, -0.6, -12]}>
          <mesh position={[-4.2, 2.1, 0]}>
            <cylinderGeometry args={[0.14, 0.14, 4.2, 8]} />
            <meshStandardMaterial color="#f97316" />
          </mesh>
          <mesh position={[4.2, 2.1, 0]}>
            <cylinderGeometry args={[0.14, 0.14, 4.2, 8]} />
            <meshStandardMaterial color="#f97316" />
          </mesh>
          <mesh position={[0, 4.05, 0]}>
            <boxGeometry args={[8.8, 0.95, 0.25]} />
            <meshStandardMaterial color="#0f172a" roughness={0.5} />
          </mesh>
          {/* Bright Alpine Blue Accent Banner */}
          <mesh position={[0, 4.05, -0.15]}>
            <boxGeometry args={[8.4, 0.65, 0.06]} />
            <meshStandardMaterial
              color="#38bdf8"
              emissive="#0284c7"
              emissiveIntensity={0.9}
            />
          </mesh>
        </group>
      </group>

      {/* Dedicated Hero Boarding Chairlift Seat (physically picks up & carries the rider uphill!) */}
      <group ref={boardingChairRef} visible={false}>
        <mesh position={[0, -1.15, 0]}>
          <cylinderGeometry args={[0.05, 0.05, 2.3, 6]} />
          <meshStandardMaterial color="#334155" metalness={0.65} roughness={0.4} />
        </mesh>
        <mesh position={[0, -2.3, 0]}>
          <boxGeometry args={[2.25, 0.16, 0.68]} />
          <meshStandardMaterial color="#0ea5e9" roughness={0.5} />
        </mesh>
        <mesh position={[0, -1.86, -0.3]}>
          <boxGeometry args={[2.25, 0.78, 0.14]} />
          <meshStandardMaterial color="#0284c7" roughness={0.5} />
        </mesh>
        <mesh ref={boardingBarRef} position={[0, -1.96, 0.28]}>
          <boxGeometry args={[2.1, 0.06, 0.06]} />
          <meshStandardMaterial color="#facc15" roughness={0.38} />
        </mesh>
      </group>

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* 2. CHAIRLIFT TOWERS, HAUL ROPE CABLES & 26 MOVING CHAIRS             */}
      {/* Dedicated Hero Boarding Chairlift Seat (physically picks up & carries the rider uphill!) */}
      <group ref={boardingChairRef} visible={false}>
        <mesh position={[0, -1.15, 0]}>
          <cylinderGeometry args={[0.05, 0.05, 2.3, 6]} />
          <meshStandardMaterial color="#334155" metalness={0.65} roughness={0.4} />
        </mesh>
        <mesh position={[0, -2.3, 0]}>
          <boxGeometry args={[2.25, 0.16, 0.68]} />
          <meshStandardMaterial color="#0ea5e9" roughness={0.5} />
        </mesh>
        <mesh position={[0, -1.86, -0.3]}>
          <boxGeometry args={[2.25, 0.78, 0.14]} />
          <meshStandardMaterial color="#0284c7" roughness={0.5} />
        </mesh>
        <mesh ref={boardingBarRef} position={[0, -1.96, 0.28]}>
          <boxGeometry args={[2.1, 0.06, 0.06]} />
          <meshStandardMaterial color="#facc15" roughness={0.38} />
        </mesh>
      </group>

      {/* ════════════════════════════════════════════════════════════════════ */}
      {towers.map((tw, idx) => (
        <group key={idx} position={[LIFT_X, tw.y, tw.z]}>
          {/* Main Steel Tower Mast */}
          <mesh position={[0, CABLE_CLEARANCE * 0.5, 0]}>
            <cylinderGeometry args={[0.28, 0.42, CABLE_CLEARANCE + 0.6, 8]} />
            <meshStandardMaterial color="#475569" roughness={0.55} metalness={0.55} />
          </mesh>
          {/* Crossarm */}
          <mesh position={[0, CABLE_CLEARANCE + 0.15, 0]}>
            <boxGeometry args={[CABLE_HALF_SPAN * 2 + 1.1, 0.34, 0.42]} />
            <meshStandardMaterial color="#334155" roughness={0.5} metalness={0.6} />
          </mesh>
          {/* Sheave Wheel Pods */}
          <mesh position={[-CABLE_HALF_SPAN, CABLE_CLEARANCE - 0.08, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.26, 0.26, 0.3, 10]} />
            <meshStandardMaterial color="#f59e0b" roughness={0.4} metalness={0.5} />
          </mesh>
          <mesh position={[CABLE_HALF_SPAN, CABLE_CLEARANCE - 0.08, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.26, 0.26, 0.3, 10]} />
            <meshStandardMaterial color="#f59e0b" roughness={0.4} metalness={0.5} />
          </mesh>
          {/* Yellow Padding Wrap at Tower Base */}
          <mesh position={[0, 1.25, 0]}>
            <cylinderGeometry args={[0.48, 0.52, 2.2, 8]} />
            <meshStandardMaterial color="#facc15" roughness={0.65} />
          </mesh>
        </group>
      ))}

      {/* Alpine Ridgeline Snow Fence running cleanly along the crest beside the lift line! */}
      {towers.slice(0, -1).map((tw, idx) => {
        const nextTw = towers[idx + 1];
        const midZ = (tw.z + nextTw.z) * 0.5;
        const fx = LIFT_X + 4.8;
        const fy0 = sampleMountainHeight(fx, tw.z, config, world.kickers, world.cliffBands);
        const fy1 = sampleMountainHeight(fx, nextTw.z, config, world.kickers, world.cliffBands);
        const fy = (fy0 + fy1) * 0.5;
        const dz = nextTw.z - tw.z; // positive (uphill)
        const dy = fy1 - fy0; // positive (uphill)
        const len = Math.hypot(dz, dy);
        // Rotating (0,0,+1) around X by -atan2(dy, dz) aligns +Z directly uphill along the ridge!
        const pitch = -Math.atan2(dy, dz);
        return (
          <group key={`fence-${idx}`} position={[fx, fy + 0.75, midZ]} rotation={[pitch, 0, 0]}>
            <mesh>
              <boxGeometry args={[0.14, 1.1, len * 0.92]} />
              <meshStandardMaterial color="#475569" roughness={0.85} transparent opacity={0.76} />
            </mesh>
          </group>
        );
      })}

      {/* Dual Overhead Haul Cables */}
      {cableSegments.map((seg, idx) => (
        <group key={idx}>
          <mesh
            position={[LIFT_X + CABLE_HALF_SPAN, seg.midY, seg.midZ]}
            rotation={[Math.PI / 2 - seg.pitch, 0, 0]}
          >
            <cylinderGeometry args={[0.045, 0.045, seg.len, 5]} />
            <meshStandardMaterial color="#1e293b" metalness={0.7} roughness={0.4} />
          </mesh>
          <mesh
            position={[LIFT_X - CABLE_HALF_SPAN, seg.midY, seg.midZ]}
            rotation={[Math.PI / 2 - seg.pitch, 0, 0]}
          >
            <cylinderGeometry args={[0.045, 0.045, seg.len, 5]} />
            <meshStandardMaterial color="#1e293b" metalness={0.7} roughness={0.4} />
          </mesh>
        </group>
      ))}

      {/* 26 Animated Moving Chairlift Seats */}
      {Array.from({ length: CHAIR_COUNT }, (_, idx) => (
        <group
          key={idx}
          ref={(el) => {
            chairRefs.current[idx] = el;
          }}
        >
          {/* Vertical Hanger Arm */}
          <mesh position={[0, -1.15, 0]}>
            <cylinderGeometry args={[0.045, 0.045, 2.3, 6]} />
            <meshStandardMaterial color="#334155" metalness={0.65} roughness={0.4} />
          </mesh>
          {/* Chair Bench Seat */}
          <mesh position={[0, -2.3, 0]}>
            <boxGeometry args={[2.1, 0.14, 0.62]} />
            <meshStandardMaterial color="#0ea5e9" roughness={0.55} />
          </mesh>
          {/* Chair Backrest */}
          <mesh position={[0, -1.88, -0.28]}>
            <boxGeometry args={[2.1, 0.72, 0.12]} />
            <meshStandardMaterial color="#0284c7" roughness={0.55} />
          </mesh>
          {/* Safety Bar */}
          <mesh position={[0, -1.96, 0.25]}>
            <boxGeometry args={[2.0, 0.05, 0.05]} />
            <meshStandardMaterial color="#facc15" roughness={0.4} />
          </mesh>
        </group>
      ))}

      {/* Dedicated Hero Boarding Chairlift Seat (physically picks up & carries the rider uphill!) */}
      <group ref={boardingChairRef} visible={false}>
        <mesh position={[0, -1.15, 0]}>
          <cylinderGeometry args={[0.05, 0.05, 2.3, 6]} />
          <meshStandardMaterial color="#334155" metalness={0.65} roughness={0.4} />
        </mesh>
        <mesh position={[0, -2.3, 0]}>
          <boxGeometry args={[2.25, 0.16, 0.68]} />
          <meshStandardMaterial color="#0ea5e9" roughness={0.5} />
        </mesh>
        <mesh position={[0, -1.86, -0.3]}>
          <boxGeometry args={[2.25, 0.78, 0.14]} />
          <meshStandardMaterial color="#0284c7" roughness={0.5} />
        </mesh>
        <mesh ref={boardingBarRef} position={[0, -1.96, 0.28]}>
          <boxGeometry args={[2.1, 0.06, 0.06]} />
          <meshStandardMaterial color="#facc15" roughness={0.38} />
        </mesh>
      </group>

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* 3. BASE VILLAGE SKI LIFT ENTRANCE & ALPINE LODGE (Run Finish!)       */}
      {/* Dedicated Hero Boarding Chairlift Seat (physically picks up & carries the rider uphill!) */}
      <group ref={boardingChairRef} visible={false}>
        <mesh position={[0, -1.15, 0]}>
          <cylinderGeometry args={[0.05, 0.05, 2.3, 6]} />
          <meshStandardMaterial color="#334155" metalness={0.65} roughness={0.4} />
        </mesh>
        <mesh position={[0, -2.3, 0]}>
          <boxGeometry args={[2.25, 0.16, 0.68]} />
          <meshStandardMaterial color="#0ea5e9" roughness={0.5} />
        </mesh>
        <mesh position={[0, -1.86, -0.3]}>
          <boxGeometry args={[2.25, 0.78, 0.14]} />
          <meshStandardMaterial color="#0284c7" roughness={0.5} />
        </mesh>
        <mesh ref={boardingBarRef} position={[0, -1.96, 0.28]}>
          <boxGeometry args={[2.1, 0.06, 0.06]} />
          <meshStandardMaterial color="#facc15" roughness={0.38} />
        </mesh>
      </group>

      {/* ════════════════════════════════════════════════════════════════════ */}
      <group position={[LIFT_X, baseY, BASE_LIFT_Z]}>
        {/* Lower Terminal & Spinning Bullwheel */}
        <mesh position={[0, 2.8, -2.2]}>
          <boxGeometry args={[4.6, 5.6, 2.4]} />
          <meshStandardMaterial color="#334155" roughness={0.6} metalness={0.35} />
        </mesh>
        <mesh position={[0, 5.85, 0.4]}>
          <boxGeometry args={[6.0, 1.15, 7.6]} />
          <meshStandardMaterial color="#1e293b" roughness={0.55} />
        </mesh>
        <mesh position={[0, 6.58, 0.4]}>
          <boxGeometry args={[6.2, 0.35, 7.8]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.78} />
        </mesh>
        <mesh ref={baseWheelRef} position={[0, 4.9, 1.2]}>
          <cylinderGeometry args={[2.05, 2.05, 0.28, 20]} />
          <meshStandardMaterial color="#f59e0b" roughness={0.35} metalness={0.65} />
        </mesh>

        {/* Glowing "SKI LIFT ENTRANCE" Overhead Archway! */}
        <group position={[0, 0, 14]}>
          <mesh position={[-LIFT_CORRAL_HALF_WIDTH, 2.6, 0]}>
            <cylinderGeometry args={[0.2, 0.2, 5.2, 8]} />
            <meshStandardMaterial color="#f97316" />
          </mesh>
          <mesh position={[LIFT_CORRAL_HALF_WIDTH, 2.6, 0]}>
            <cylinderGeometry args={[0.2, 0.2, 5.2, 8]} />
            <meshStandardMaterial color="#f97316" />
          </mesh>
          <mesh position={[0, 5.1, 0]}>
            <boxGeometry args={[LIFT_CORRAL_HALF_WIDTH * 2 + 1.2, 1.25, 0.4]} />
            <meshStandardMaterial color="#0f172a" roughness={0.45} />
          </mesh>
          {/* Glowing Emerald/Cyan Entrance Banner */}
          <mesh position={[0, 5.1, 0.24]}>
            <boxGeometry args={[LIFT_CORRAL_HALF_WIDTH * 2 + 0.4, 0.85, 0.08]} />
            <meshStandardMaterial
              color="#34d399"
              emissive="#10b981"
              emissiveIntensity={1.65}
            />
          </mesh>
        </group>

        {/* Loading Magic Carpet Mat */}
        <mesh position={[0, 0.08, 6]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[5.5, 13.5]} />
          <meshStandardMaterial
            color="#38bdf8"
            emissive="#0284c7"
            emissiveIntensity={0.45}
            roughness={0.7}
          />
        </mesh>

        {/* Left & Right Safety Maze Corral Fencing */}
        {[-1, 1].map((side) => (
          <mesh
            key={side}
            position={[side * LIFT_CORRAL_HALF_WIDTH, 0.72, 12]}
          >
            <boxGeometry args={[0.18, 1.35, 24]} />
            <meshStandardMaterial color="#fb923c" roughness={0.65} />
          </mesh>
        ))}

        {/* Base Lift Operator Hut */}
        <group position={[LIFT_CORRAL_HALF_WIDTH + 3.5, 0, 4]}>
          <mesh position={[0, 1.75, 0]}>
            <boxGeometry args={[3.5, 3.5, 3.8]} />
            <meshStandardMaterial color="#7c2d12" roughness={0.85} />
          </mesh>
          <mesh position={[-1.78, 2.0, 0]}>
            <boxGeometry args={[0.08, 1.2, 2.0]} />
            <meshStandardMaterial color="#fef08a" emissive="#f59e0b" emissiveIntensity={1.3} />
          </mesh>
          <mesh position={[0, 4.15, 0]} rotation={[0, Math.PI / 4, 0]}>
            <coneGeometry args={[3.2, 1.85, 4]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.78} />
          </mesh>
        </group>
      </group>

      {/* Glowing Guide Beacons Funneling into the Base Lift Entrance */}
      {entranceBeacons.map((b, idx) => (
        <group key={idx} position={[b.x, b.y, b.z]}>
          <mesh position={[0, 1.15, 0]}>
            <cylinderGeometry args={[0.08, 0.08, 2.3, 6]} />
            <meshStandardMaterial color="#f97316" />
          </mesh>
          <mesh position={[0, 2.35, 0]}>
            <sphereGeometry args={[0.24, 10, 10]} />
            <meshStandardMaterial
              color="#34d399"
              emissive="#10b981"
              emissiveIntensity={1.8}
            />
          </mesh>
        </group>
      ))}

      {/* Cozy Timber Alpine Base Lodge with Warm Glowing Windows (set cleanly behind the open base plaza!) */}
      <group position={[LIFT_X - 28, lodgeY, BASE_LIFT_Z - 26]}>
        {/* Main Timber Chalet Body */}
        <mesh position={[0, 4.2, 0]}>
          <boxGeometry args={[19, 8.4, 13]} />
          <meshStandardMaterial color="#5c3317" roughness={0.88} />
        </mesh>
        {/* Warm Glowing Aprés-Ski Windows */}
        {[-5.5, 0, 5.5].map((wx, idx) => (
          <mesh key={idx} position={[wx, 4.5, 6.56]}>
            <boxGeometry args={[3.4, 2.6, 0.1]} />
            <meshStandardMaterial
              color="#fde68a"
              emissive="#f59e0b"
              emissiveIntensity={1.4}
            />
          </mesh>
        ))}
        {/* Steep Snowy A-Frame Roof */}
        <mesh position={[0, 11.4, 0]} rotation={[0, Math.PI / 4, 0]}>
          <coneGeometry args={[15.5, 6.8, 4]} />
          <meshStandardMaterial color="#f1f5f9" roughness={0.76} />
        </mesh>
        {/* Stone Chimney */}
        <mesh position={[6.5, 11.5, -2]}>
          <boxGeometry args={[1.6, 5.5, 1.6]} />
          <meshStandardMaterial color="#64748b" roughness={0.9} />
        </mesh>
      </group>
    </group>
  );
}
