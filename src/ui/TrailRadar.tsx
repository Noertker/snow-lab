import { useEffect, useRef } from "react";
import type { SnowSimState } from "../sim/types";
import type { SnowSimContext } from "../sim/snowPhysics";
import { BASE_LIFT_Z, LIFT_X, TRAIL_HALF_WIDTH } from "../sim/mountainField";

interface TrailRadarProps {
  simStateRef: React.MutableRefObject<SnowSimState>;
  simCtxRef: React.MutableRefObject<SnowSimContext>;
}

export function TrailRadar({ simStateRef, simCtxRef }: TrailRadarProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx2d = canvas.getContext("2d");
        if (ctx2d) {
          const w = canvas.width;
          const h = canvas.height;
          const s = simStateRef.current;
          const world = simCtxRef.current.world;

          ctx2d.clearRect(0, 0, w, h);

          // Bright snowy glacier background
          ctx2d.fillStyle = "rgba(241, 248, 255, 0.96)";
          ctx2d.fillRect(0, 0, w, h);

          // Map world coords to radar: rider anchored near bottom-center looking downhill (-Z = UP on radar!)
          const scaleX = (w * 0.44) / TRAIL_HALF_WIDTH;
          const rangeAhead = 145;
          const rangeBehind = 25;
          const scaleZ = h / (rangeAhead + rangeBehind);
          const riderScreenY = h - rangeBehind * scaleZ;

          const toX = (wx: number) => w * 0.5 + wx * scaleX;
          const toY = (wz: number) => riderScreenY - (s.z - wz) * scaleZ;

          // Skiable groomed snow corridor
          ctx2d.fillStyle = "rgba(255, 255, 255, 0.92)";
          ctx2d.fillRect(
            toX(-TRAIL_HALF_WIDTH),
            0,
            TRAIL_HALF_WIDTH * 2 * scaleX,
            h,
          );

          // Chairlift line along LIFT_X
          ctx2d.strokeStyle = "rgba(2, 132, 199, 0.65)";
          ctx2d.lineWidth = 1.5;
          ctx2d.setLineDash([4, 4]);
          ctx2d.beginPath();
          ctx2d.moveTo(toX(LIFT_X), 0);
          ctx2d.lineTo(toX(LIFT_X), h);
          ctx2d.stroke();
          ctx2d.setLineDash([]);

          // Base Lift Entrance gate marker when in view!
          const baseY = toY(BASE_LIFT_Z);
          if (baseY >= -20 && baseY <= h + 20) {
            ctx2d.fillStyle = "rgba(16, 185, 129, 0.25)";
            ctx2d.fillRect(toX(LIFT_X - 10.5), baseY - 5, 21 * scaleX, 10);
            ctx2d.strokeStyle = "#059669";
            ctx2d.lineWidth = 2;
            ctx2d.strokeRect(toX(LIFT_X - 10.5), baseY - 5, 21 * scaleX, 10);
          }

          // Creek Canyons & Fallen Log Bridges
          for (const cr of world.creeks ?? []) {
            const dz = s.z - cr.zCenter;
            if (dz < -rangeBehind - 10 || dz > rangeAhead + 10) continue;
            const cy = toY(cr.zCenter);
            const ch = Math.max(4, cr.widthZ * scaleZ * 0.72);
            ctx2d.fillStyle = "rgba(6, 182, 212, 0.55)";
            ctx2d.fillRect(toX(-TRAIL_HALF_WIDTH), cy - ch * 0.5, TRAIL_HALF_WIDTH * 2 * scaleX, ch);
            ctx2d.strokeStyle = "#78350f";
            ctx2d.lineWidth = 3.5;
            ctx2d.beginPath();
            ctx2d.moveTo(toX(cr.logX), cy - ch * 0.9);
            ctx2d.lineTo(toX(cr.logX), cy + ch * 0.9);
            ctx2d.stroke();
          }

          // Big-Mountain Cliff Bands (dark rock ledge across slope + cyan Couloir gap + amber Cornice Drop Lip!)
          for (const cb of world.cliffBands) {
            const dz = s.z - cb.z;
            if (dz < -rangeBehind - 8 || dz > rangeAhead + 8) continue;
            const cy = toY(cb.z);
            // Dark granite cliff band bar
            ctx2d.strokeStyle = "rgba(71, 85, 105, 0.85)";
            ctx2d.lineWidth = 3.5;
            ctx2d.beginPath();
            ctx2d.moveTo(toX(-TRAIL_HALF_WIDTH + 2), cy);
            ctx2d.lineTo(toX(LIFT_X - 4), cy);
            ctx2d.stroke();

            // Bright sky-blue Couloir Chute opening through the cliff band!
            ctx2d.strokeStyle = "#0ea5e9";
            ctx2d.lineWidth = 4.5;
            ctx2d.beginPath();
            ctx2d.moveTo(toX(cb.chuteX - cb.chuteWidth * 0.5), cy);
            ctx2d.lineTo(toX(cb.chuteX + cb.chuteWidth * 0.5), cy);
            ctx2d.stroke();

            // Warm gold Cornice Big-Cliff Drop Zones (both primary & secondary jumpable lips!)
            ctx2d.strokeStyle = "#f59e0b";
            ctx2d.lineWidth = 3.5;
            ctx2d.beginPath();
            ctx2d.moveTo(toX(cb.dropZoneX - cb.dropZoneWidth * 0.45), cy);
            ctx2d.lineTo(toX(cb.dropZoneX + cb.dropZoneWidth * 0.45), cy);
            ctx2d.moveTo(toX(cb.altDropZoneX - cb.altDropZoneWidth * 0.45), cy);
            ctx2d.lineTo(toX(cb.altDropZoneX + cb.altDropZoneWidth * 0.45), cy);
            ctx2d.stroke();
          }

          // Granite Rock Outcrops (dark slate boulders framing snow chutes!)
          ctx2d.fillStyle = "rgba(71, 85, 105, 0.88)";
          for (const rk of world.rocks) {
            const dz = s.z - rk.z;
            if (dz < -rangeBehind - 6 || dz > rangeAhead + 6) continue;
            const px = toX(rk.x);
            const py = toY(rk.z);
            const rw = Math.max(2.6, rk.rx * scaleX * 1.15);
            const rh = Math.max(2.6, rk.rz * scaleZ * 1.15);
            ctx2d.beginPath();
            ctx2d.ellipse(px, py, rw, rh, 0, 0, Math.PI * 2);
            ctx2d.fill();
          }

          // Trees
          ctx2d.fillStyle = "rgba(21, 128, 61, 0.58)";
          for (const t of world.trees) {
            const dz = s.z - t.z;
            if (dz < -rangeBehind || dz > rangeAhead) continue;
            const px = toX(t.x);
            const py = toY(t.z);
            ctx2d.beginPath();
            ctx2d.arc(px, py, 2.0, 0, Math.PI * 2);
            ctx2d.fill();
          }

          // Textured Jumps & Park Sweet-Spot Landings
          for (const k of world.kickers) {
            const dz = s.z - k.z;
            if (dz < -rangeBehind - 40 || dz > rangeAhead + 25) continue;
            const kx = toX(k.x - k.width * 0.5);
            const kw = Math.max(4, k.width * scaleX);
            const yTop = toY(k.z);
            const yBot = toY(k.z - k.length);
            ctx2d.fillStyle = "rgba(14, 165, 233, 0.35)";
            ctx2d.fillRect(kx, yBot, kw, Math.max(2, yTop - yBot));
            ctx2d.strokeStyle = "#f59e0b";
            ctx2d.lineWidth = 2;
            ctx2d.beginPath();
            ctx2d.moveTo(kx, yBot);
            ctx2d.lineTo(kx + kw, yBot);
            ctx2d.stroke();

            if (k.isParkJump && k.landingZStart !== undefined && k.landingZEnd !== undefined) {
              const lyTop = toY(k.landingZStart);
              const lyBot = toY(k.landingZEnd);
              ctx2d.fillStyle = "rgba(16, 185, 129, 0.25)";
              ctx2d.fillRect(kx - 1, lyBot, kw + 2, Math.max(3, lyTop - lyBot));
            }
          }

          // Park Rails & Big Mtn Fallen Timber Logs
          for (const r of world.rails) {
            const dz = s.z - r.zStart;
            if (dz < -rangeBehind - 25 || dz > rangeAhead + 25) continue;
            ctx2d.lineWidth = r.style === "log" ? 3.4 : 2.4;
            ctx2d.strokeStyle = r.style === "log" ? "#78350f" : r.color;
            ctx2d.beginPath();
            ctx2d.moveTo(toX(r.x), toY(r.zStart));
            ctx2d.lineTo(toX(r.x), toY(r.zEnd));
            ctx2d.stroke();
          }

          // Racing Gates
          ctx2d.lineWidth = 2.0;
          for (const g of world.gates) {
            const dz = s.z - g.z;
            if (dz < -rangeBehind || dz > rangeAhead) continue;
            ctx2d.strokeStyle = g.passed
              ? "rgba(52, 211, 153, 0.55)"
              : g.color === "red"
                ? "#f43f5e"
                : "#38bdf8";
            ctx2d.beginPath();
            ctx2d.moveTo(toX(g.x - g.width * 0.5), toY(g.z));
            ctx2d.lineTo(toX(g.x + g.width * 0.5), toY(g.z));
            ctx2d.stroke();
          }

          // Snowball Power-Up Orbs
          ctx2d.fillStyle = "#0284c7";
          for (const p of world.pickups) {
            if (p.collected) continue;
            const dz = s.z - p.z;
            if (dz < -rangeBehind || dz > rangeAhead) continue;
            const px = toX(p.x);
            const py = toY(p.z);
            ctx2d.beginPath();
            ctx2d.moveTo(px, py - 3.5);
            ctx2d.lineTo(px + 3.5, py);
            ctx2d.lineTo(px, py + 3.5);
            ctx2d.lineTo(px - 3.5, py);
            ctx2d.closePath();
            ctx2d.fill();
          }

          // Stubborn Alpine Moose (dark bronze diamonds stepping into your path!)
          ctx2d.fillStyle = "#92400e";
          for (const m of world.moose) {
            if (m.state === "stunned") continue;
            const dz = s.z - m.z;
            if (dz < -rangeBehind || dz > rangeAhead) continue;
            const px = toX(m.x);
            const py = toY(m.z);
            ctx2d.beginPath();
            ctx2d.moveTo(px, py - 4.2);
            ctx2d.lineTo(px + 4.2, py);
            ctx2d.lineTo(px, py + 4.2);
            ctx2d.lineTo(px - 4.2, py);
            ctx2d.closePath();
            ctx2d.fill();
          }

          // Jerrys
          ctx2d.fillStyle = "#ea580c";
          for (const j of world.jerrys) {
            if (j.bonked) continue;
            const dz = s.z - j.z;
            if (dz < -rangeBehind || dz > rangeAhead) continue;
            ctx2d.beginPath();
            ctx2d.arc(toX(j.x), toY(j.z), 3.1, 0, Math.PI * 2);
            ctx2d.fill();
          }

          // Bears
          for (const b of world.bears) {
            if (b.state === "disappeared") continue;
            const dz = s.z - b.z;
            if (dz < -rangeBehind || dz > rangeAhead) continue;
            const bx = toX(b.x);
            const by = toY(b.z);
            if (b.state === "charge" || b.state === "alert") {
              ctx2d.strokeStyle = "rgba(225, 29, 72, 0.78)";
              ctx2d.lineWidth = 1.5;
              ctx2d.beginPath();
              ctx2d.arc(bx, by, 7.5, 0, Math.PI * 2);
              ctx2d.stroke();
            }
            ctx2d.fillStyle =
              b.state === "frozen"
                ? "#38bdf8"
                : b.state === "ridden"
                  ? "#f59e0b"
                  : b.state === "stunned"
                    ? "#64748b"
                    : "#e11d48";
            ctx2d.beginPath();
            ctx2d.moveTo(bx, by - 4.5);
            ctx2d.lineTo(bx + 4.2, by + 3.5);
            ctx2d.lineTo(bx - 4.2, by + 3.5);
            ctx2d.closePath();
            ctx2d.fill();
          }

          // Rider Marker Arrow
          const rx = toX(s.x);
          const ry = riderScreenY;
          ctx2d.save();
          ctx2d.translate(rx, ry);
          ctx2d.rotate(s.headingRad);
          ctx2d.fillStyle = s.immunityTimer > 0 ? "#0ea5e9" : "#0c2640";
          ctx2d.beginPath();
          ctx2d.moveTo(0, -6.5);
          ctx2d.lineTo(4.5, 4.8);
          ctx2d.lineTo(0, 2.2);
          ctx2d.lineTo(-4.5, 4.8);
          ctx2d.closePath();
          ctx2d.fill();
          ctx2d.restore();
        }
      }
      raf = window.requestAnimationFrame(draw);
    };
    raf = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(raf);
  }, [simStateRef, simCtxRef]);

  return (
    <div className="radar-card">
      <div className="radar-header">
        <span>TRAIL RADAR</span>
        <span className="radar-sub">🟡 Cliff · 🔵 Chute · 🐻 Bear</span>
      </div>
      <canvas ref={canvasRef} width={164} height={164} className="radar-canvas" />
    </div>
  );
}
