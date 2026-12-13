import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from "three/webgpu";
import type { MountainConfig, ParkRail } from "../sim/types";
import { sampleMountainHeight, sampleRailSurfaceY } from "../sim/mountainField";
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
  const segments = useMemo(() => {
    const kickers = simCtxRef.current.world.kickers;
    const steps = rail.style === "rainbow" ? 10 : 6;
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
      const y0 = sampleRailSurfaceY(rail, z0, config, kickers);
      const y1 = sampleRailSurfaceY(rail, z1, config, kickers);
      const dz = z1 - z0;
      const dy = y1 - y0;
      const len = Math.hypot(dz, dy);
      const pitch = Math.atan2(dy, -dz);
      const midZ = (z0 + z1) * 0.5;
      const midY = (y0 + y1) * 0.5;
      const groundY = sampleMountainHeight(rail.x, midZ, config, kickers);
      out.push({ midY, midZ, len, pitch, groundY });
    }
    return out;
  }, [rail, config, simCtxRef]);

  const entryY = useMemo(
    () => sampleMountainHeight(rail.x, rail.zStart + 1.4, config, simCtxRef.current.world.kickers),
    [rail, config, simCtxRef],
  );

  const isBox = rail.style === "box";

  return (
    <group>
      {/* Entry snow takeoff lip marker */}
      <mesh position={[rail.x, entryY + 0.32, rail.zStart + 1.2]}>
        <boxGeometry args={[isBox ? 1.4 : 0.9, 0.55, 2.2]} />
        <meshStandardMaterial color="#e0f2fe" roughness={0.78} />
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

export function MountainEntities({ config, simCtxRef }: MountainEntitiesProps) {
  const world = simCtxRef.current.world;

  const jerryRefs = useRef<(Group | null)[]>([]);
  const jerryLeftArmRefs = useRef<(Group | null)[]>([]);
  const jerryRightArmRefs = useRef<(Group | null)[]>([]);
  const bearRefs = useRef<(Group | null)[]>([]);
  const bearBodyRefs = useRef<(Group | null)[]>([]);
  const bearAlertRefs = useRef<(Group | null)[]>([]);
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
      } else {
        grp.rotation.set(0, -j.headingRad, Math.sin(t * 5 + j.phase) * 0.09);
      }

      const la = jerryLeftArmRefs.current[i];
      const ra = jerryRightArmRefs.current[i];
      if (la && ra) {
        const flail = Math.sin(t * 7.5 + j.phase) * 0.55;
        la.rotation.z = -1.15 + flail;
        ra.rotation.z = 1.15 - flail;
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
        } else if (b.state === "charge") {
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
      {/* ── 1. GIANT SLALOM RACING GATES (Red & Blue Alternating Pairs!) ── */}
      {world.gates.map((g, idx) => {
        const poleColor = g.color === "red" ? "#ef4444" : "#2563eb";
        const bannerColor = g.color === "red" ? "#f43f5e" : "#38bdf8";
        const halfW = g.width * 0.5;
        return (
          <group
            key={g.id}
            ref={(el) => {
              gateRefs.current[idx] = el;
            }}
            position={[g.x, g.y, g.z]}
          >
            {/* Left Dual-Pole GS Panel */}
            <group position={[-halfW, 0, 0]}>
              <mesh position={[0, 1.25, 0]}>
                <cylinderGeometry args={[0.055, 0.055, 2.5, 6]} />
                <meshStandardMaterial color={poleColor} roughness={0.4} />
              </mesh>
              <mesh position={[-0.72, 1.25, 0]}>
                <cylinderGeometry args={[0.055, 0.055, 2.5, 6]} />
                <meshStandardMaterial color={poleColor} roughness={0.4} />
              </mesh>
              <mesh position={[-0.36, 1.75, 0]}>
                <boxGeometry args={[0.72, 0.65, 0.04]} />
                <meshStandardMaterial
                  color={bannerColor}
                  emissive={bannerColor}
                  emissiveIntensity={0.28}
                  roughness={0.5}
                />
              </mesh>
            </group>

            {/* Right Dual-Pole GS Panel */}
            <group position={[halfW, 0, 0]}>
              <mesh position={[0, 1.25, 0]}>
                <cylinderGeometry args={[0.055, 0.055, 2.5, 6]} />
                <meshStandardMaterial color={poleColor} roughness={0.4} />
              </mesh>
              <mesh position={[0.72, 1.25, 0]}>
                <cylinderGeometry args={[0.055, 0.055, 2.5, 6]} />
                <meshStandardMaterial color={poleColor} roughness={0.4} />
              </mesh>
              <mesh position={[0.36, 1.75, 0]}>
                <boxGeometry args={[0.72, 0.65, 0.04]} />
                <meshStandardMaterial
                  color={bannerColor}
                  emissive={bannerColor}
                  emissiveIntensity={0.28}
                  roughness={0.5}
                />
              </mesh>
            </group>

            {/* Subtle Colored Dye Line on Snow between Gate Posts */}
            <mesh position={[0, 0.07, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[g.width - 0.3, 0.35]} />
              <meshBasicMaterial color={bannerColor} transparent opacity={0.55} />
            </mesh>
          </group>
        );
      })}

      {/* ── 2. TERRAIN PARK RAILS & FUN-BOXES ── */}
      {world.rails.map((rail) => (
        <ParkRailMesh key={rail.id} rail={rail} config={config} simCtxRef={simCtxRef} />
      ))}

      {/* ── 2B. SCULPTED 3D GRANITE ROCK OUTCROPS & CHUTES! ── */}
      {world.rocks.map((rk) => (
        <group key={rk.id} position={[rk.x, rk.y, rk.z]} rotation={[0, rk.rotY, 0]}>
          {/* Angular Granite Boulder Core */}
          <mesh position={[0, rk.ry * 0.42, 0]} scale={[rk.rx, rk.ry * 0.72, rk.rz]}>
            <dodecahedronGeometry args={[1, 0]} />
            <meshStandardMaterial color="#5b6776" roughness={0.92} metalness={0.05} />
          </mesh>
          {/* Darker Granite Base Skirt */}
          <mesh position={[rk.rx * 0.16, rk.ry * 0.24, -rk.rz * 0.12]} scale={[rk.rx * 0.82, rk.ry * 0.48, rk.rz * 0.85]}>
            <dodecahedronGeometry args={[1, 0]} />
            <meshStandardMaterial color="#44505e" roughness={0.95} />
          </mesh>
          {/* Snow-Dusted Boulder Crown */}
          {rk.snowCap && (
            <mesh position={[0, rk.ry * 0.78, 0]} scale={[rk.rx * 0.78, rk.ry * 0.28, rk.rz * 0.78]}>
              <dodecahedronGeometry args={[1, 0]} />
              <meshStandardMaterial color="#f1f7ff" roughness={0.78} />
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
