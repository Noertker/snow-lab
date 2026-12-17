import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  Euler,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  Shape,
  Vector3,
} from "three/webgpu";
import type { BoardShapeConfig, GearConfig, SnowSimState } from "../sim/types";

interface RiderAndGearProps {
  gear: GearConfig;
  simStateRef: React.MutableRefObject<SnowSimState>;
  hideRiderBody?: boolean;
}

interface SprayParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
}

const SPRAY_COUNT = 92;
const TRACK_COUNT = 260;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Procedurally sculpts a 3D snowboard outline + nose/tail rocker curl directly from BoardShapeConfig!
 */
function buildSnowboardGeometry(cfg: BoardShapeConfig): ExtrudeGeometry {
  const halfLen = (cfg.lengthCm / 100) * 0.54; // ~0.77m..0.93m half-length
  const waistHalfW = (cfg.waistWidthCm / 100) * 0.62;
  const noseHalfW = waistHalfW * (1.12 * cfg.noseWidthScale);
  const tailHalfW = waistHalfW * (1.08 * cfg.tailWidthScale);

  const shape = new Shape();

  // Build outline in 2D (x = lateral width, y = longitudinal +nose / -tail)
  const samples = 18;
  const pts: [number, number][] = [];

  // Right edge from tail (-halfLen) to nose (+halfLen)
  for (let i = 0; i <= samples; i++) {
    const t = i / samples; // 0 = tail .. 1 = nose
    const y = -halfLen + t * halfLen * 2;
    let w: number;
    if (t < 0.16) {
      // Tail curve
      const u = t / 0.16;
      if (cfg.tailShape === "blunt") {
        w = tailHalfW * Math.pow(u, 0.28);
      } else if (cfg.tailShape === "pin") {
        w = tailHalfW * Math.pow(u, 0.82);
      } else if (cfg.tailShape === "swallow") {
        w = tailHalfW * (0.62 + 0.38 * Math.sin(u * Math.PI * 0.5));
      } else {
        w = tailHalfW * Math.sin(u * Math.PI * 0.5);
      }
    } else if (t > 0.84) {
      // Nose curve
      const u = (1 - t) / 0.16;
      w = noseHalfW * Math.sin(u * Math.PI * 0.5);
    } else {
      // Hourglass sidecut between tail and nose
      const midT = (t - 0.16) / 0.68; // 0..1
      const endW = lerp(tailHalfW, noseHalfW, midT);
      const pinch = Math.sin(midT * Math.PI);
      w = lerp(endW, waistHalfW, pinch * 0.65);
    }
    pts.push([Math.max(0.015, w), y]);
  }

  shape.moveTo(0, -halfLen + (cfg.tailShape === "swallow" ? halfLen * 0.22 : 0));
  if (cfg.tailShape === "swallow") {
    shape.lineTo(tailHalfW * 0.62, -halfLen);
  }
  for (const [px, py] of pts) {
    shape.lineTo(px, py);
  }
  shape.lineTo(0, halfLen);
  for (let i = pts.length - 1; i >= 0; i--) {
    const [px, py] = pts[i];
    shape.lineTo(-px, py);
  }
  if (cfg.tailShape === "swallow") {
    shape.lineTo(-tailHalfW * 0.62, -halfLen);
  }
  shape.closePath();

  const geo = new ExtrudeGeometry(shape, {
    depth: 0.032,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
    curveSegments: 12,
  });

  // Rotate so board lies flat in XZ plane with nose toward -Z and tail toward +Z
  geo.rotateX(-Math.PI / 2);

  // Apply real nose & tail rocker curvature along Z!
  const posAttr = geo.attributes.position;
  const rockerLift = 0.06 + cfg.rocker * 0.14;
  for (let i = 0; i < posAttr.count; i++) {
    const z = posAttr.getZ(i);
    const normZ = Math.abs(z) / Math.max(0.01, halfLen);
    if (normZ > 0.62) {
      const u = (normZ - 0.62) / 0.38;
      const isNose = z < 0;
      const lift = u * u * rockerLift * (isNose ? 1.18 : 0.92);
      posAttr.setY(i, posAttr.getY(i) + lift);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

export function RiderAndGear({
  gear,
  simStateRef,
  hideRiderBody = false,
}: RiderAndGearProps) {
  const rootRef = useRef<Group>(null);
  const bodyRef = useRef<Group>(null);
  const torsoRef = useRef<Group>(null);
  const headRef = useRef<Group>(null);
  const leftArmRef = useRef<Group>(null);
  const rightArmRef = useRef<Group>(null);
  const leftPoleRef = useRef<Group>(null);
  const rightPoleRef = useRef<Group>(null);
  const leftLegRef = useRef<Group>(null);
  const rightLegRef = useRef<Group>(null);
  const leftSkiRef = useRef<Group>(null);
  const rightSkiRef = useRef<Group>(null);
  const skiCrossBlendRef = useRef(0);
  const mountLiftRef = useRef(0);
  const gearGroupRef = useRef<Group>(null);
  const shieldRef = useRef<Mesh>(null);
  const sprayRef = useRef<InstancedMesh>(null);
  const trackRef = useRef<InstancedMesh>(null);
  const trackCursorRef = useRef(0);
  const lastTrackPosRef = useRef<{ x: number; z: number }>({ x: 999, z: 999 });
  const trackEuler = useMemo(() => new Euler(0, 0, 0, "YXZ"), []);

  const boardGeo = useMemo(
    () => buildSnowboardGeometry(gear.boardShape),
    [
      gear.boardShape.lengthCm,
      gear.boardShape.waistWidthCm,
      gear.boardShape.noseWidthScale,
      gear.boardShape.tailWidthScale,
      gear.boardShape.rocker,
      gear.boardShape.tailShape,
    ],
  );

  useEffect(() => {
    return () => {
      const geoToDispose = boardGeo;
      window.setTimeout(() => geoToDispose.dispose(), 160);
    };
  }, [boardGeo]);

  // Dynamic ski dimensions from gear.skiShape
  const skiLenM = (gear.skiShape.lengthCm / 100) * 1.05;
  const skiWidthM = Math.max(0.095, (gear.skiShape.waistWidthMm / 1000) * 1.35);
  const skiTipTilt = 0.28 + gear.skiShape.rocker * 0.32;

  const particles = useRef<SprayParticle[]>(
    Array.from({ length: SPRAY_COUNT }, () => ({
      x: 0,
      y: -500,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 0.55,
      scale: 0.1,
    })),
  );
  const spawnCursor = useRef(0);
  const dummyMat = useMemo(() => new Matrix4(), []);
  const dummyPos = useMemo(() => new Vector3(), []);
  const dummyQuat = useMemo(() => new Quaternion(), []);
  const dummyScale = useMemo(() => new Vector3(), []);

  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.05);
    const s = simStateRef.current;
    const t = clock.elapsedTime;
    const isSki = gear.discipline === "ski";
    const isWipeout = s.phase === "wipeout";
    const isLiftRide = (s.phase === "lift_load" && s.liftProgress >= 0.35) || (s.phase === "finished" && s.caughtBaseLift);
    const isDrivingSnowmobile = Boolean(s.porcupineRescue?.active && s.porcupineRescue.phase === "driving");
    const isRidingAnimal = !isDrivingSnowmobile && !isLiftRide && !isWipeout && s.ridingAnimalKind !== "none";
    const isMounted = isDrivingSnowmobile || isRidingAnimal;

    const targetMountLift = isDrivingSnowmobile
      ? 0.55
      : isRidingAnimal
        ? s.ridingAnimalKind === "moose"
          ? 1.55
          : 1.25
        : 0;
    mountLiftRef.current += (targetMountLift - mountLiftRef.current) * (1 - Math.exp(-16 * dt));

    if (gearGroupRef.current) {
      gearGroupRef.current.visible = !isMounted;
    }
    if (leftPoleRef.current) leftPoleRef.current.visible = !isMounted;
    if (rightPoleRef.current) rightPoleRef.current.visible = !isMounted;

    if (rootRef.current) {
      rootRef.current.position.set(s.x, s.y + s.airHeightM + 0.045 + mountLiftRef.current, s.z);
      rootRef.current.rotation.order = "YXZ";

      if (isWipeout) {
        const elapsed = s.wipeoutDuration - s.wipeoutTimer;
        const settle = Math.min(1, elapsed / 0.45) * Math.min(1, s.wipeoutTimer / 0.45);
        rootRef.current.rotation.y = -s.headingRad + elapsed * 4.5 * settle;
        rootRef.current.rotation.x = s.pitchRad + Math.sin(elapsed * 6.2) * 1.35 * settle;
        rootRef.current.rotation.z = -s.rollRad + Math.cos(elapsed * 5.8) * 1.55 * settle;
      } else if (isMounted) {
        rootRef.current.rotation.y = -s.headingRad;
        rootRef.current.rotation.x = s.pitchRad * 0.5;
        rootRef.current.rotation.z = -s.edgeLean * 0.16;
      } else {
        // Speed-check kicks skis/board sharply sideways across the fall line!
        const speedCheckYaw = s.speedCheckBlend * s.speedCheckDir * 1.05;
        const railYaw = s.onRail ? s.railTweakYaw : 0;
        const switchYaw = s.isSwitch ? Math.PI : 0;
        const stanceSign = s.isSwitch ? -1 : 1;
        const grabMethodRoll =
          s.activeGrab === "method" ? 0.58 : s.activeGrab === "japan" ? -0.45 : 0;

        // Match mid-air & rail spin sign with headingRad so ←/→ always spins seamlessly in one direction!
        rootRef.current.rotation.y =
          -s.headingRad - s.airSpinRad - railYaw + switchYaw + speedCheckYaw;
        const totalChatter = Math.min(1, s.bumpChatter + s.overSpeedChatter * 0.85);
        const chatterPitch = totalChatter > 0.15 ? Math.sin(t * 28) * totalChatter * 0.16 : 0;
        const chatterRoll = totalChatter > 0.15 ? Math.cos(t * 24) * totalChatter * 0.14 : 0;
        // Flip local pitch/roll signs in Switch so skis hug the downhill slope & lean INTO every carve!
        rootRef.current.rotation.x = s.pitchRad * stanceSign + s.airPitchTweak + chatterPitch;
        rootRef.current.rotation.z =
          (-s.rollRad - s.speedCheckBlend * s.speedCheckDir * 0.36) * stanceSign +
          grabMethodRoll +
          chatterRoll;
      }
    }

    // ── Articulated Rider Stance, Crouch Pump, Mogul Knee Absorption, Pole Plant, Grabs & Mounts ──
    const crouch = isLiftRide || isMounted ? 0 : Math.min(1, s.crouchDepth + s.mogulAbsorbPose * 0.58);
    const pumpBounce = isLiftRide || isMounted ? 0 : Math.sin(s.pumpPulse * Math.PI) * 0.22;
    const isGrabbing = !isLiftRide && !isMounted && s.activeGrab !== "none";
    const seatDip = isLiftRide ? 0.3 : isDrivingSnowmobile ? 0.48 : isRidingAnimal ? 0.36 : 0;
    const hipY = 0.94 - crouch * 0.28 + pumpBounce - (isGrabbing ? 0.2 : 0) - seatDip;

    if (bodyRef.current) {
      bodyRef.current.visible = !hideRiderBody;
      bodyRef.current.position.y = hipY;
      bodyRef.current.position.z = isLiftRide ? 0.08 : isDrivingSnowmobile ? 0.22 : isRidingAnimal ? 0.06 : 0;
      // Seated straight facing forward on chairlift, snowmobile, or animal back; otherwise ski/board stance!
      bodyRef.current.rotation.y =
        isLiftRide || isMounted
          ? 0
          : isSki
            ? s.isSwitch
              ? (s.edgeLean >= 0 ? 0.42 : -0.42)
              : 0
            : -1.22;
    }

    if (torsoRef.current) {
      // Right-hand rule around +X: positive rotation.x leans BACK (+Z), negative leans FORWARD (-Z)!
      const torsoPitch = isLiftRide
        ? 0.11 // relaxed upright lean gently BACK against the chairlift backrest!
        : isDrivingSnowmobile
          ? -0.38 // leaning forward gripping snowmobile handlebars!
          : isRidingAnimal
            ? -0.44 + Math.sin(t * 10) * 0.05 // dynamic rodeo riding crouch!
            : -(0.14 + crouch * 0.44 + (isGrabbing ? 0.36 : 0));
      torsoRef.current.rotation.x = torsoPitch;
      torsoRef.current.rotation.z = isLiftRide
        ? 0
        : isMounted
          ? -s.edgeLean * 0.14
          : -s.edgeLean * 0.18 * (s.isSwitch ? -1 : 1);
    }

    if (headRef.current) {
      // Glance back over the shoulder downhill when skiing Switch; look forward on mounts & chairlift!
      headRef.current.rotation.y =
        isLiftRide || isMounted
          ? isMounted
            ? s.edgeLean * 0.22
            : 0
          : isSki
            ? s.isSwitch
              ? (s.edgeLean >= 0 ? 1.15 : -1.15)
              : s.edgeLean * 0.24
            : s.isSwitch
              ? -1.12
              : 1.12;
      headRef.current.rotation.x = isLiftRide ? -0.06 : isMounted ? 0.2 : crouch * 0.28;
    }

    // Arms: Chairlift Safety Bar, Snowmobile Handlebars, Animal Rodeo Ride, Grab Reach, Rail Balance, or Skiing!
    // Note: arm meshes extend along -Y, so POSITIVE rotation.x reaches FORWARD (-Z)!
    const poleActive = s.polePlantTimer > 0;
    const poleArc = poleActive ? Math.sin((s.polePlantTimer / 0.38) * Math.PI) : 0;
    const throwArc = s.throwAnimTimer > 0 ? Math.sin((s.throwAnimTimer / 0.34) * Math.PI) : 0;

    if (leftArmRef.current && rightArmRef.current) {
      if (isLiftRide) {
        // Seated calmly with hands resting FORWARD on the yellow chairlift safety bar!
        leftArmRef.current.rotation.set(0.84, 0, -0.1);
        rightArmRef.current.rotation.set(0.84, 0, 0.1);
      } else if (isDrivingSnowmobile) {
        // Lean forward gripping the snowmobile handlebars!
        leftArmRef.current.rotation.set(1.02, 0, -0.16);
        rightArmRef.current.rotation.set(1.02 + throwArc * 0.9, 0, 0.16);
      } else if (isRidingAnimal) {
        // Left hand gripping bear/moose back, right arm waving in a wild rodeo balance!
        const rodeoWave = Math.sin(t * 9.5) * 0.26;
        leftArmRef.current.rotation.set(0.92, 0, -0.22);
        rightArmRef.current.rotation.set(0.36 + throwArc * 1.3, 0, 1.18 + rodeoWave);
      } else if (isGrabbing) {
        // Reach down to grab ski/board edge!
        leftArmRef.current.rotation.set(1.05, 0, -0.35);
        rightArmRef.current.rotation.set(0.45, 0, 1.05);
      } else if (s.onRail) {
        // Wide stylish park-rail balance arms
        const wobble = Math.sin(t * 9) * 0.22;
        leftArmRef.current.rotation.set(0.25, 0, -1.25 + wobble);
        rightArmRef.current.rotation.set(0.25, 0, 1.25 + wobble);
      } else if (isSki) {
        const leftJab = poleActive && s.polePlantSide === -1 ? poleArc : 0;
        const rightJab = poleActive && s.polePlantSide === 1 ? poleArc : 0;
        leftArmRef.current.rotation.set(
          0.42 + leftJab * 1.1,
          0,
          -0.28 - Math.abs(s.edgeLean) * 0.24 - leftJab * 0.22,
        );
        rightArmRef.current.rotation.set(
          0.42 + rightJab * 1.1 + throwArc * 1.45,
          0,
          0.28 + Math.abs(s.edgeLean) * 0.24 + rightJab * 0.22,
        );
      } else {
        // Snowboarder surfy balance arms & deep crouch tuck
        leftArmRef.current.rotation.set(
          0.35 + crouch * 0.45,
          0,
          -0.78 + crouch * 0.25 - s.edgeLean * 0.25,
        );
        rightArmRef.current.rotation.set(
          0.35 + crouch * 0.45 + throwArc * 1.45,
          0,
          0.78 - crouch * 0.25 - s.edgeLean * 0.25,
        );
      }
    }

    if (leftLegRef.current && rightLegRef.current) {
      const targetCross = isSki && isGrabbing && !isWipeout && !isLiftRide ? 1 : 0;
      const crossRate = 1 - Math.exp(-15 * dt);
      skiCrossBlendRef.current += (targetCross - skiCrossBlendRef.current) * crossRate;
      const cb = skiCrossBlendRef.current;

      if (isLiftRide) {
        // Seated calmly on the bench: legs dangle naturally DOWN and slightly FORWARD off the front edge!
        const dangleSwing = Math.sin(t * 2.1) * 0.045;
        leftLegRef.current.rotation.set(0.32 + dangleSwing, 0, 0);
        rightLegRef.current.rotation.set(0.32 - dangleSwing, 0, 0);
      } else if (isDrivingSnowmobile) {
        // Seated cleanly straddling the snowmobile bench with boots planted on the footwells!
        leftLegRef.current.rotation.set(0.55, 0, -0.28);
        rightLegRef.current.rotation.set(0.55, 0, 0.28);
      } else if (isRidingAnimal) {
        // Straddling the bear or moose back securely in a riding crouch!
        leftLegRef.current.rotation.set(0.42, 0, -0.4);
        rightLegRef.current.rotation.set(0.42, 0, 0.4);
      } else {
        const kneeBend = 0.16 + crouch * 0.55 + (isGrabbing ? (isSki ? 0.88 : 0.68) : 0);
        leftLegRef.current.rotation.x = -kneeBend;
        rightLegRef.current.rotation.x = -kneeBend;

        if (isSki && cb > 0.005) {
          // Pull knees & boots smoothly together into a crisp Iron Cross tuck!
          leftLegRef.current.rotation.z = 0.28 * cb;
          rightLegRef.current.rotation.z = -0.28 * cb;
          leftLegRef.current.rotation.y = -0.28 * cb;
          rightLegRef.current.rotation.y = 0.28 * cb;
        } else {
          leftLegRef.current.rotation.z = 0;
          rightLegRef.current.rotation.z = 0;
          leftLegRef.current.rotation.y = 0;
          rightLegRef.current.rotation.y = 0;
        }
      }

      // Ski orientation: dangle naturally under boots on chairlift, or cross into an ~88° Iron Cross on air grabs!
      if (isSki && leftSkiRef.current && rightSkiRef.current) {
        if (isLiftRide) {
          // Dangle skis comfortably below the seated boots with tips slightly up
          leftSkiRef.current.position.set(-0.2, 0.02, -0.18);
          leftSkiRef.current.rotation.order = "XYZ";
          leftSkiRef.current.rotation.set(0.14, 0, 0);

          rightSkiRef.current.position.set(0.2, 0.02, -0.18);
          rightSkiRef.current.rotation.order = "XYZ";
          rightSkiRef.current.rotation.set(0.14, 0, 0);
        } else {
          const isFullCross = s.activeGrab === "iron_cross" || s.activeGrab === "japan";
          const crossAngle = isFullCross ? 0.78 : 0.65; // ~90° vs ~75° X cross!
          const liftY = isFullCross ? 0.36 : 0.30;
          const backZ = isFullCross ? 0.25 : 0.19;
          const pitchX = isFullCross ? -0.78 : -0.62;

          leftSkiRef.current.position.set(
            -0.22 * (1 - cb * 0.94),
            0.03 + cb * liftY,
            cb * backZ,
          );
          leftSkiRef.current.rotation.order = "XYZ";
          leftSkiRef.current.rotation.set(pitchX * cb, -crossAngle * cb, 0);

          rightSkiRef.current.position.set(
            0.22 * (1 - cb * 0.94),
            0.03 + cb * (liftY + 0.06), // cleanly stacked on top of left ski in the tilted plane!
            cb * (backZ + 0.055),
          );
          rightSkiRef.current.rotation.order = "XYZ";
          rightSkiRef.current.rotation.set(pitchX * cb, crossAngle * cb, 0);
        }
      }
    }

    // ── Frost Immunity Aura Shimmer ──
    if (shieldRef.current) {
      const active = s.immunityTimer > 0;
      shieldRef.current.visible = active;
      if (active) {
        const pulse = 1.0 + Math.sin(t * 10) * 0.06;
        shieldRef.current.scale.setScalar(pulse);
        shieldRef.current.rotation.y += dt * 1.8;
      }
    }

    // ── Dynamic Carve, Speed-Check & Rail Spark Snow Spray Particles ──
    const sprayMesh = sprayRef.current;
    if (sprayMesh) {
      const sprayIntensity = s.sprayIntensity;
      const emitCount =
        sprayIntensity > 0.14 ? Math.min(5, Math.ceil(sprayIntensity * 3.8)) : 0;

      const rightX = Math.cos(s.headingRad);
      const rightZ = Math.sin(s.headingRad);
      const backX = -Math.sin(s.headingRad);
      const backZ = Math.cos(s.headingRad);
      const sprayDir = s.speedCheckBlend > 0.25 ? s.speedCheckDir : s.edgeLean >= 0 ? -1 : 1;

      for (let e = 0; e < emitCount; e++) {
        const p = particles.current[spawnCursor.current];
        spawnCursor.current = (spawnCursor.current + 1) % SPRAY_COUNT;
        const jitter = (Math.random() - 0.5) * 0.85;
        p.x = s.x + rightX * sprayDir * 0.35 + jitter * 0.35;
        p.y = s.y + (s.onRail ? s.airHeightM : 0.14);
        p.z = s.z + rightZ * sprayDir * 0.35 + jitter * 0.35;
        const spraySpeed = 2.6 + sprayIntensity * 4.4;
        p.vx = rightX * sprayDir * spraySpeed + backX * 2.2 + (Math.random() - 0.5) * 2.2;
        p.vy = 1.5 + Math.random() * 2.4 * sprayIntensity;
        p.vz = rightZ * sprayDir * spraySpeed + backZ * 2.2 + (Math.random() - 0.5) * 2.2;
        p.maxLife = 0.34 + Math.random() * 0.32;
        p.life = p.maxLife;
        p.scale = 0.13 + Math.random() * 0.22 * sprayIntensity;
      }

      for (let i = 0; i < SPRAY_COUNT; i++) {
        const p = particles.current[i];
        if (p.life > 0) {
          p.life -= dt;
          p.vy -= 7.8 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          const u = Math.max(0, p.life / p.maxLife);
          dummyPos.set(p.x, p.y, p.z);
          dummyScale.setScalar(p.scale * (0.45 + (1 - u) * 0.9) * Math.min(1, u * 3));
        } else {
          dummyPos.set(0, -500, 0);
          dummyScale.setScalar(0);
        }
        dummyMat.compose(dummyPos, dummyQuat, dummyScale);
        sprayMesh.setMatrixAt(i, dummyMat);
      }
      sprayMesh.instanceMatrix.needsUpdate = true;
    }

    // ── Persistent Carved Snow Tracks Ribboning Down the Big Mountain Face! ──
    const trackMesh = trackRef.current;
    if (trackMesh) {
      // Clear tracks cleanly when resetting to the Summit Chairlift
      if (s.phase === "lift_unload" && s.liftProgress < 0.08 && trackCursorRef.current > 0) {
        dummyScale.setScalar(0);
        dummyPos.set(0, -500, 0);
        dummyQuat.identity();
        dummyMat.compose(dummyPos, dummyQuat, dummyScale);
        for (let i = 0; i < TRACK_COUNT; i++) {
          trackMesh.setMatrixAt(i, dummyMat);
        }
        trackMesh.instanceMatrix.needsUpdate = true;
        trackCursorRef.current = 0;
        lastTrackPosRef.current = { x: s.x, z: s.z };
      } else if (s.phase === "riding" && s.airHeightM <= 0.08 && !s.onRail && !isMounted) {
        const dx = s.x - lastTrackPosRef.current.x;
        const dz = s.z - lastTrackPosRef.current.z;
        if (dx * dx + dz * dz >= 0.72) {
          lastTrackPosRef.current = { x: s.x, z: s.z };
          const idx = trackCursorRef.current % TRACK_COUNT;
          trackCursorRef.current += 1;

          dummyPos.set(s.x, s.y + 0.045, s.z);
          trackEuler.set(s.pitchRad, -s.headingRad, 0);
          dummyQuat.setFromEuler(trackEuler);
          const width = isSki ? 0.56 : 0.42 + s.speedCheckBlend * 0.35;
          dummyScale.set(width, 0.02, 1.25);
          dummyMat.compose(dummyPos, dummyQuat, dummyScale);
          trackMesh.setMatrixAt(idx, dummyMat);
          trackMesh.instanceMatrix.needsUpdate = true;
        }
      }
    }
  });

  const isSki = gear.discipline === "ski";

  return (
    <>
      <group ref={rootRef}>
        {/* ── SKIS OR CUSTOM-SHAPED SNOWBOARD ── */}
        <group ref={gearGroupRef}>
          {isSki ? (
            <group>
              {[-0.22, 0.22].map((sx, idx) => (
                <group
                  key={idx}
                  ref={idx === 0 ? leftSkiRef : rightSkiRef}
                  position={[sx, 0.03, 0]}
                >
                  {/* Main Ski Plank */}
                  <mesh scale={[skiWidthM, 0.03, skiLenM]}>
                    <boxGeometry args={[1, 1, 1]} />
                    <meshStandardMaterial color={gear.gearColor} roughness={0.32} metalness={0.25} />
                  </mesh>
                  {/* Accent Center Stripe */}
                  <mesh position={[0, 0.017, 0]} scale={[skiWidthM * 0.38, 0.008, skiLenM * 0.82]}>
                    <boxGeometry args={[1, 1, 1]} />
                    <meshStandardMaterial color={gear.accentColor} roughness={0.35} />
                  </mesh>
                  {/* Upturned Rocker Ski Tip */}
                  <mesh
                    position={[0, 0.065, -skiLenM * 0.5 - 0.09]}
                    rotation={[skiTipTilt, 0, 0]}
                    scale={[skiWidthM * 0.92, 0.025, 0.26]}
                  >
                    <boxGeometry args={[1, 1, 1]} />
                    <meshStandardMaterial color={gear.gearColor} roughness={0.32} />
                  </mesh>
                  {/* Twin-Tip Upturned Ski Tail for Switch Skiing! */}
                  <mesh
                    position={[0, 0.052, skiLenM * 0.5 + 0.08]}
                    rotation={[-skiTipTilt * 0.85, 0, 0]}
                    scale={[skiWidthM * 0.9, 0.024, 0.22]}
                  >
                    <boxGeometry args={[1, 1, 1]} />
                    <meshStandardMaterial color={gear.gearColor} roughness={0.32} />
                  </mesh>
                  {/* Alpine Binding */}
                  <mesh position={[0, 0.045, 0.06]} scale={[skiWidthM * 0.85, 0.06, 0.34]}>
                    <boxGeometry args={[1, 1, 1]} />
                    <meshStandardMaterial color="#1e293b" roughness={0.5} />
                  </mesh>
                </group>
              ))}
            </group>
          ) : (
            <group position={[0, 0.02, 0]}>
              {/* Procedurally Sculpted Custom-Shape Snowboard! */}
              <mesh key={boardGeo.uuid} geometry={boardGeo}>
                <meshStandardMaterial
                  color={gear.gearColor}
                  roughness={0.32}
                  metalness={0.18}
                />
              </mesh>
              {/* Topsheet Racing Accent Stripe (unit box + dynamic scale avoids WebGPU buffer swap!) */}
              <mesh
                position={[0, 0.042, 0]}
                scale={[
                  (gear.boardShape.waistWidthCm / 100) * 0.34,
                  0.008,
                  (gear.boardShape.lengthCm / 100) * 0.72,
                ]}
              >
                <boxGeometry args={[1, 1, 1]} />
                <meshStandardMaterial color={gear.accentColor} roughness={0.35} />
              </mesh>
              {/* Front & Rear Snowboard Bindings */}
              <mesh position={[0, 0.075, -0.26]} rotation={[0, -1.22, 0]}>
                <boxGeometry args={[0.24, 0.1, 0.16]} />
                <meshStandardMaterial color="#0f172a" roughness={0.55} />
              </mesh>
              <mesh position={[0, 0.075, 0.26]} rotation={[0, -1.22, 0]}>
                <boxGeometry args={[0.24, 0.1, 0.16]} />
                <meshStandardMaterial color="#0f172a" roughness={0.55} />
              </mesh>
            </group>
          )}
        </group>

        {/* ── ARTICULATED 3D RIDER RIG ── */}
        <group ref={bodyRef} position={[0, 0.94, 0]}>
          {/* Legs & Snow Pants */}
          <group ref={leftLegRef} position={[-0.17, 0, 0]}>
            <mesh position={[0, -0.34, 0]}>
              <capsuleGeometry args={[0.105, 0.46, 5, 8]} />
              <meshStandardMaterial color="#1e293b" roughness={0.78} />
            </mesh>
            <mesh position={[0, -0.68, -0.04]}>
              <boxGeometry args={[0.16, 0.22, 0.28]} />
              <meshStandardMaterial color="#0f172a" roughness={0.55} />
            </mesh>
          </group>

          <group ref={rightLegRef} position={[0.17, 0, 0]}>
            <mesh position={[0, -0.34, 0]}>
              <capsuleGeometry args={[0.105, 0.46, 5, 8]} />
              <meshStandardMaterial color="#1e293b" roughness={0.78} />
            </mesh>
            <mesh position={[0, -0.68, -0.04]}>
              <boxGeometry args={[0.16, 0.22, 0.28]} />
              <meshStandardMaterial color="#0f172a" roughness={0.55} />
            </mesh>
          </group>

          {/* Torso, Alpine Shell Jacket, Backpack & Helmet */}
          <group ref={torsoRef}>
            <mesh position={[0, 0.34, 0]}>
              <capsuleGeometry args={[0.21, 0.38, 6, 10]} />
              <meshStandardMaterial color={gear.jacketColor} roughness={0.62} />
            </mesh>
            {/* Jacket Chest Accent Band */}
            <mesh position={[0, 0.36, -0.02]}>
              <cylinderGeometry args={[0.222, 0.222, 0.12, 10]} />
              <meshStandardMaterial color={gear.accentColor} roughness={0.5} />
            </mesh>
            {/* Compact Backcountry Pack */}
            <mesh position={[0, 0.36, 0.2]}>
              <boxGeometry args={[0.28, 0.4, 0.14]} />
              <meshStandardMaterial color="#0f172a" roughness={0.7} />
            </mesh>

            {/* Head, Helmet & Reflective Ski Goggles */}
            <group ref={headRef} position={[0, 0.78, 0]}>
              <mesh>
                <sphereGeometry args={[0.18, 12, 12]} />
                <meshStandardMaterial color={gear.accentColor} roughness={0.32} metalness={0.18} />
              </mesh>
              <mesh position={[0, -0.02, -0.145]}>
                <boxGeometry args={[0.24, 0.1, 0.08]} />
                <meshStandardMaterial
                  color="#38bdf8"
                  emissive="#0284c7"
                  emissiveIntensity={0.45}
                  roughness={0.12}
                  metalness={0.85}
                />
              </mesh>
            </group>

            {/* Left Arm (+ Left Ski Pole in Ski Mode!) */}
            <group ref={leftArmRef} position={[-0.27, 0.52, 0]}>
              <mesh position={[0, -0.26, 0]}>
                <capsuleGeometry args={[0.075, 0.38, 5, 8]} />
                <meshStandardMaterial color={gear.jacketColor} roughness={0.62} />
              </mesh>
              <mesh position={[0, -0.5, 0]}>
                <sphereGeometry args={[0.072, 8, 8]} />
                <meshStandardMaterial color="#0f172a" roughness={0.7} />
              </mesh>
              {isSki && (
                <group ref={leftPoleRef} position={[0, -0.5, 0]} rotation={[-0.72, 0, 0]}>
                  <mesh position={[0, -0.54, 0]}>
                    <cylinderGeometry args={[0.014, 0.011, 1.18, 6]} />
                    <meshStandardMaterial color="#cbd5e1" metalness={0.7} roughness={0.25} />
                  </mesh>
                  <mesh position={[0, -1.04, 0]}>
                    <cylinderGeometry args={[0.075, 0.075, 0.015, 8]} />
                    <meshStandardMaterial color="#f59e0b" />
                  </mesh>
                </group>
              )}
            </group>

            {/* Right Arm (+ Right Ski Pole in Ski Mode!) */}
            <group ref={rightArmRef} position={[0.27, 0.52, 0]}>
              <mesh position={[0, -0.26, 0]}>
                <capsuleGeometry args={[0.075, 0.38, 5, 8]} />
                <meshStandardMaterial color={gear.jacketColor} roughness={0.62} />
              </mesh>
              <mesh position={[0, -0.5, 0]}>
                <sphereGeometry args={[0.072, 8, 8]} />
                <meshStandardMaterial color="#0f172a" roughness={0.7} />
              </mesh>
              {isSki && (
                <group ref={rightPoleRef} position={[0, -0.5, 0]} rotation={[-0.72, 0, 0]}>
                  <mesh position={[0, -0.54, 0]}>
                    <cylinderGeometry args={[0.014, 0.011, 1.18, 6]} />
                    <meshStandardMaterial color="#cbd5e1" metalness={0.7} roughness={0.25} />
                  </mesh>
                  <mesh position={[0, -1.04, 0]}>
                    <cylinderGeometry args={[0.075, 0.075, 0.015, 8]} />
                    <meshStandardMaterial color="#f59e0b" />
                  </mesh>
                </group>
              )}
            </group>
          </group>
        </group>

        {/* ── FROST IMMUNITY AURA SHIELD ── */}
        <mesh ref={shieldRef} position={[0, 1.05, 0]} visible={false}>
          <icosahedronGeometry args={[1.38, 1]} />
          <meshStandardMaterial
            color="#7dd3fc"
            emissive="#38bdf8"
            emissiveIntensity={1.1}
            transparent
            opacity={0.26}
            wireframe
          />
        </mesh>
      </group>

      {/* ── DYNAMIC CARVE & SPEED-CHECK SNOW SPRAY PARTICLES ── */}
      <instancedMesh ref={sprayRef} args={[undefined, undefined, SPRAY_COUNT]} frustumCulled={false}>
        <dodecahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.85} transparent opacity={0.82} />
      </instancedMesh>

      {/* ── PERSISTENT CARVED SKI & SNOWBOARD TRACKS IN THE SNOW ── */}
      <instancedMesh ref={trackRef} args={[undefined, undefined, TRACK_COUNT]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#9fc0de" roughness={0.95} transparent opacity={0.58} />
      </instancedMesh>
    </>
  );
}
