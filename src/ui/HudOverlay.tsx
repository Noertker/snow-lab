import { useMemo, useState } from "react";
import type {
  BoardShapeConfig,
  BoardShapePresetId,
  BoardTailShape,
  CameraMode,
  Difficulty,
  Discipline,
  GearConfig,
  GraphicsQuality,
  MountainConfig,
  MountainPresetId,
  RideStyle,
  SkiShapePresetId,
  SnowSimState,
} from "../sim/types";
import {
  BOARD_SHAPE_PRESETS,
  MOUNTAIN_PRESET_LIST,
  SKI_SHAPE_PRESETS,
} from "../sim/mountainPresets";
import { type SnowSimContext, computeGearHandling } from "../sim/snowPhysics";
import { TrailRadar } from "./TrailRadar";

interface HudOverlayProps {
  mountain: MountainConfig;
  setMountain: React.Dispatch<React.SetStateAction<MountainConfig>>;
  onSelectMountainPreset: (id: MountainPresetId) => void;
  gear: GearConfig;
  setGear: React.Dispatch<React.SetStateAction<GearConfig>>;
  rideStyle: RideStyle;
  setRideStyle: React.Dispatch<React.SetStateAction<RideStyle>>;
  cameraMode: CameraMode;
  setCameraMode: React.Dispatch<React.SetStateAction<CameraMode>>;
  difficulty: Difficulty;
  setDifficulty: React.Dispatch<React.SetStateAction<Difficulty>>;
  graphicsQuality: GraphicsQuality;
  setGraphicsQuality: React.Dispatch<React.SetStateAction<GraphicsQuality>>;
  hudState: SnowSimState;
  simStateRef: React.MutableRefObject<SnowSimState>;
  simCtxRef: React.MutableRefObject<SnowSimContext>;
  onResetToSummit: () => void;
  onLaunchSnowball: () => void;
  onOpenMenu: () => void;
  panelsOpen: boolean;
  setPanelsOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

const JACKET_COLORS = ["#0ea5e9", "#f43f5e", "#10b981", "#f59e0b", "#8b5cf6", "#f8fafc"];
const GEAR_COLORS = ["#f97316", "#38bdf8", "#a855f7", "#22c55e", "#ef4444", "#facc15"];

function BoardSilhouettePreview({ shape, color, accent }: { shape: BoardShapeConfig; color: string; accent: string }) {
  const pathD = useMemo(() => {
    const h = 44 + ((shape.lengthCm - 142) / 30) * 16; // half-height in SVG px
    const w = 12 + ((shape.waistWidthCm - 23.5) / 5) * 6;
    const nw = w * 1.12 * shape.noseWidthScale;
    const tw = w * 1.08 * shape.tailWidthScale;
    const cy = 68;
    const topY = cy - h;
    const botY = cy + h;

    const tailPath =
      shape.tailShape === "swallow"
        ? `L ${60 + tw * 0.65} ${botY} L 60 ${botY - 12} L ${60 - tw * 0.65} ${botY}`
        : shape.tailShape === "blunt"
          ? `Q ${60 + tw} ${botY} ${60 + tw * 0.68} ${botY} L ${60 - tw * 0.68} ${botY} Q ${60 - tw} ${botY} ${60 - tw} ${botY - 8}`
          : shape.tailShape === "pin"
            ? `Q ${60 + tw * 0.5} ${botY - 3} 60 ${botY + 3} Q ${60 - tw * 0.5} ${botY - 3} ${60 - tw} ${botY - 14}`
            : `Q ${60 + tw} ${botY} 60 ${botY} Q ${60 - tw} ${botY} ${60 - tw} ${botY - 14}`;

    return `M 60 ${topY}
      Q ${60 + nw} ${topY} ${60 + nw} ${topY + 14}
      Q ${60 + w} ${cy} ${60 + tw} ${botY - 14}
      ${tailPath}
      Q ${60 - w} ${cy} ${60 - nw} ${topY + 14}
      Q ${60 - nw} ${topY} 60 ${topY} Z`;
  }, [shape]);

  return (
    <svg viewBox="0 0 120 136" className="board-preview-svg" aria-label="Snowboard outline preview">
      <path d={pathD} fill={color} stroke="#0f2942" strokeWidth="2" />
      <line x1="60" y1="16" x2="60" y2="112" stroke={accent} strokeWidth="5" strokeLinecap="round" opacity="0.88" />
      <rect x="47" y="45" width="26" height="8" rx="3" fill="#0f172a" opacity="0.82" transform="rotate(-14 60 49)" />
      <rect x="47" y="83" width="26" height="8" rx="3" fill="#0f172a" opacity="0.82" transform="rotate(10 60 87)" />
    </svg>
  );
}

export function HudOverlay({
  mountain,
  setMountain,
  onSelectMountainPreset,
  gear,
  setGear,
  rideStyle,
  setRideStyle,
  cameraMode,
  setCameraMode,
  difficulty,
  setDifficulty,
  graphicsQuality,
  setGraphicsQuality,
  hudState,
  simStateRef,
  simCtxRef,
  onResetToSummit,
  onLaunchSnowball,
  onOpenMenu,
  panelsOpen,
  setPanelsOpen,
}: HudOverlayProps) {
  const [rightTab, setRightTab] = useState<"shape" | "tune">("shape");
  const isSki = gear.discipline === "ski";
  const handling = useMemo(() => computeGearHandling(gear), [gear]);

  const setDiscipline = (d: Discipline) => {
    setGear((g) => ({ ...g, discipline: d }));
  };

  const selectBoardPreset = (id: BoardShapePresetId) => {
    setGear((g) => ({
      ...g,
      discipline: "snowboard",
      boardShape: { ...BOARD_SHAPE_PRESETS[id].config },
    }));
  };

  const selectSkiPreset = (id: SkiShapePresetId) => {
    setGear((g) => ({
      ...g,
      discipline: "ski",
      skiShape: { ...SKI_SHAPE_PRESETS[id].config },
    }));
  };

  // Left Gauge: Hold [SPACE] to Crouch & Tuck -> Release to Jump, Lip Trajectory, Rails & Grabs!
  let leftLabel = "HOLD [SPACE] TUCK · RELEASE JUMP";
  let leftPct = 0;
  let leftFillClass = "fill-cyan";
  let leftRightText = "";

  if (hudState.onRail) {
    leftLabel = "🛹 RAIL SLIDE! ←/→ TURN OFF · RELEASE [SPACE] POP";
    leftPct = Math.min(100, (hudState.railGrindPts / 700) * 100);
    leftFillClass = "fill-gold";
    leftRightText = `+${Math.round(hudState.railGrindPts)} pts`;
  } else if (hudState.activeGrab !== "none") {
    leftLabel = `✋ ${hudState.grabNameEarned || "GRAB"}`;
    leftPct = Math.min(100, (hudState.grabHoldSec / 1.1) * 100);
    leftFillClass = "fill-emerald";
    leftRightText = `${hudState.grabHoldSec.toFixed(1)}s`;
  } else if (hudState.airHeightM > 0.35) {
    leftLabel = "🏔️ AIRBORNE — HOLD [SPACE] GRAB · ←/→ SPIN";
    leftPct = Math.min(100, (hudState.airHeightM / 7) * 100);
    leftFillClass = "fill-gold";
    leftRightText = `${hudState.airHeightM.toFixed(1)}m`;
  } else if (hudState.onJumpRamp) {
    const aligned = hudState.lipAlignment >= 0.62;
    leftLabel = aligned
      ? "🎯 SQUARED UP — RELEASE [SPACE] AT LIP!"
      : "⚠️ LINE UP STRAIGHT FOR THE LIP!";
    leftPct = Math.round(hudState.lipAlignment * 100);
    leftFillClass = aligned ? "fill-emerald" : "fill-warn";
    leftRightText = aligned ? "ON LINE" : "OFF AXIS";
  } else if (hudState.speedCheckBlend > 0.25) {
    leftLabel = "🛑 SPEED CHECK BRAKING";
    leftPct = hudState.speedCheckBlend * 100;
    leftFillClass = "fill-warn";
    leftRightText = `${Math.round(hudState.speedKmh)} km/h`;
  } else if (hudState.crouchCharge > 0.05) {
    leftLabel =
      hudState.crouchCharge > 0.72
        ? "🚀 TUCKED & LOADED — RELEASE [SPACE] TO JUMP!"
        : "⬇️ TUCKING & CHARGING JUMP...";
    leftPct = hudState.crouchCharge * 100;
    leftFillClass = hudState.crouchCharge > 0.72 ? "fill-emerald" : "fill-cyan";
    leftRightText = `${Math.round(hudState.crouchCharge * 100)}%`;
  } else if (hudState.overSpeedChatter > 0.35 && rideStyle === "big_mtn") {
    leftLabel = "⚠️ HIGH SPEED CHATTER — CARVE OR CHECK [↓]";
    leftPct = Math.min(100, hudState.overSpeedChatter * 100);
    leftFillClass = "fill-warn";
    leftRightText = `${Math.round(hudState.speedKmh)} km/h`;
  } else {
    leftPct = Math.min(100, (hudState.speedKmh / 90) * 100);
    leftRightText = `${Math.round(hudState.speedKmh)} km/h`;
  }

  // Right Gauge: Run Progress + Live Status Banner
  const isBearAlert = hudState.bearThreat > 0.2;
  const statusText = panelsOpen
    ? "⏸ Paused — Mountain & Board Shape Lab"
    : isBearAlert
      ? `🐻 BEAR CHASING! (${Math.round(hudState.nearestBearDistM)}m)`
      : hudState.bannerTimer > 0 && hudState.banner
        ? hudState.banner
        : `RUN PROGRESS — ${Math.round(hudState.progressPct)}% TO BASE LIFT`;

  const statusToneClass =
    isBearAlert || hudState.bannerTone === "warn"
      ? "gauge-msg-warn"
      : hudState.bannerTone === "boost"
        ? "gauge-msg-gold"
        : hudState.bannerTone === "power" || hudState.bannerTone === "lift"
          ? "gauge-msg-hot"
          : "";

  const snowballMeterPct = Math.min(100, (hudState.snowballChargePts / 1200) * 100);
  const immunityActive = hudState.immunityTimer > 0;
  const immunityPct = immunityActive
    ? Math.min(100, (hudState.immunityTimer / Math.max(1, hudState.immunityDuration)) * 100)
    : 0;

  return (
    <div className="hud-root">
      {/* ── Top Bar ── */}
      <div className="hud-top">
        <div className="brand-pill">
          <div className="brand-dot" />
          <div>
            <div className="brand-title">SNOW LAB</div>
            <div className="brand-sub">WebGPU Alpine Ski &amp; Board Sim</div>
          </div>
        </div>

        <div className="top-actions">
          <div className="seg-group" role="group" aria-label="Discipline">
            <button
              type="button"
              className={`seg-btn ${isSki ? "active" : ""}`}
              onClick={() => setDiscipline("ski")}
            >
              🎿 Ski
            </button>
            <button
              type="button"
              className={`seg-btn ${!isSki ? "active" : ""}`}
              onClick={() => setDiscipline("snowboard")}
            >
              🏂 Board
            </button>
          </div>

          <div className="seg-group" role="group" aria-label="Riding style">
            {(
              [
                { id: "big_mtn", label: "Big Mtn", tip: "Steep Big Mountain faces, big cliff drops, couloir chutes & wind-lip jumps" },
                { id: "park", label: "Park", tip: "Gnarshmallow-style slopestyle jumps & rails — nail your lip trajectory & pop!" },
                { id: "arcade", label: "Arcade", tip: "Classic resort run with racing gates, rails, kickers, Jerrys & bears" },
              ] as { id: RideStyle; label: string; tip: string }[]
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                title={st.tip}
                className={`seg-btn ${rideStyle === st.id ? "active" : ""}`}
                onClick={() => setRideStyle(st.id)}
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className="seg-group" role="group" aria-label="Difficulty">
            {(["easy", "mid", "pro"] as Difficulty[]).map((lvl) => (
              <button
                key={lvl}
                type="button"
                className={`seg-btn ${difficulty === lvl ? "active" : ""}`}
                onClick={() => setDifficulty(lvl)}
              >
                {lvl === "easy" ? "Easy" : lvl === "mid" ? "Mid" : "Pro"}
              </button>
            ))}
          </div>

          <div className="seg-group" role="group" aria-label="Graphics">
            {(["low", "high"] as GraphicsQuality[]).map((q) => (
              <button
                key={q}
                type="button"
                className={`seg-btn ${graphicsQuality === q ? "active" : ""}`}
                onClick={() => setGraphicsQuality(q)}
              >
                {q === "low" ? "Low" : "High"}
              </button>
            ))}
          </div>

          <div className="seg-group" role="group" aria-label="Camera">
            {(
              [
                { id: "big_line", label: "Big Line" },
                { id: "chase", label: "Scene" },
                { id: "wide", label: "Wide" },
                { id: "pov", label: "POV" },
              ] as { id: CameraMode; label: string }[]
            ).map((cam) => (
              <button
                key={cam.id}
                type="button"
                className={`seg-btn ${cameraMode === cam.id ? "active" : ""}`}
                onClick={() => setCameraMode(cam.id)}
              >
                {cam.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className={`icon-btn ${panelsOpen ? "icon-btn-active" : ""}`}
            onClick={() => setPanelsOpen((o) => !o)}
          >
            🛠️ Lab &amp; Shape
          </button>

          <button type="button" className="icon-btn" onClick={onResetToSummit} title="Reset to Summit Chairlift (R)">
            🚡 Summit (R)
          </button>

          <button type="button" className="icon-btn" onClick={onOpenMenu}>
            Menu
          </button>
        </div>
      </div>

      {/* ── Collapsible Mountain Lab & Board Shape Designer Drawer ── */}
      {panelsOpen && (
        <>
          <aside className="glass-panel panel-left">
            <div className="section-label">MOUNTAIN PRESET</div>
            <div className="chip-grid-2">
              {MOUNTAIN_PRESET_LIST.map((mp) => (
                <button
                  key={mp.id}
                  type="button"
                  className={`chip-btn ${mountain.preset === mp.id ? "active" : ""}`}
                  onClick={() => onSelectMountainPreset(mp.id)}
                >
                  {mp.icon} {mp.name.split(" ")[0]}
                </button>
              ))}
            </div>

            <div className="section-label">ALPINE CONDITIONS</div>
            <div className="control-row">
              <label>
                <span>Slope Pitch</span>
                <strong>{mountain.slopeDeg.toFixed(1)}°</strong>
              </label>
              <input
                type="range"
                min={13}
                max={25}
                step={0.5}
                value={mountain.slopeDeg}
                onChange={(e) => setMountain((m) => ({ ...m, slopeDeg: Number(e.target.value) }))}
              />
            </div>

            <div className="control-row">
              <label>
                <span>Powder Softness</span>
                <strong>{Math.round(mountain.powderDepth * 100)}%</strong>
              </label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={mountain.powderDepth}
                onChange={(e) => setMountain((m) => ({ ...m, powderDepth: Number(e.target.value) }))}
              />
            </div>

            <div className="control-row">
              <label>
                <span>⚡ Speed / Pace Scale</span>
                <strong>{(mountain.speedScale ?? 1.0).toFixed(2)}×</strong>
              </label>
              <input
                type="range"
                min={0.55}
                max={1.35}
                step={0.05}
                value={mountain.speedScale ?? 1.0}
                onChange={(e) => setMountain((m) => ({ ...m, speedScale: Number(e.target.value) }))}
              />
            </div>

            <div className="control-row">
              <label>
                <span>⛰️ Mogul Bump Field</span>
                <strong>{Math.round((mountain.mogulIntensity ?? 0) * 100)}%</strong>
              </label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={mountain.mogulIntensity ?? 0}
                onChange={(e) => setMountain((m) => ({ ...m, mogulIntensity: Number(e.target.value) }))}
              />
            </div>

            <div className="control-row">
              <label>
                <span>Tree Glade Density</span>
                <strong>{Math.round(mountain.treeDensity * 100)}%</strong>
              </label>
              <input
                type="range"
                min={0.5}
                max={1.5}
                step={0.1}
                value={mountain.treeDensity}
                onChange={(e) => setMountain((m) => ({ ...m, treeDensity: Number(e.target.value) }))}
              />
            </div>

            <div className="control-row">
              <label>
                <span>Jerrys on Slope</span>
                <strong>{Math.round(mountain.jerryDensity * 100)}%</strong>
              </label>
              <input
                type="range"
                min={0.4}
                max={1.6}
                step={0.1}
                value={mountain.jerryDensity}
                onChange={(e) => setMountain((m) => ({ ...m, jerryDensity: Number(e.target.value) }))}
              />
            </div>

            <div className="control-row">
              <label>
                <span>Bear Activity</span>
                <strong>{Math.round(mountain.bearActivity * 100)}%</strong>
              </label>
              <input
                type="range"
                min={0.4}
                max={1.6}
                step={0.1}
                value={mountain.bearActivity}
                onChange={(e) => setMountain((m) => ({ ...m, bearActivity: Number(e.target.value) }))}
              />
            </div>

            <button
              type="button"
              className="primary-pill-btn"
              onClick={() => setPanelsOpen(false)}
            >
              ▶ Resume Run
            </button>
          </aside>

          <aside className="glass-panel panel-right">
            <div className="panel-tabs">
              <button
                type="button"
                className={`tab-btn ${rightTab === "shape" ? "active" : ""}`}
                onClick={() => setRightTab("shape")}
              >
                {isSki ? "🎿 Ski Shape" : "🏂 Board Shape"}
              </button>
              <button
                type="button"
                className={`tab-btn ${rightTab === "tune" ? "active" : ""}`}
                onClick={() => setRightTab("tune")}
              >
                🎨 Tune &amp; Colors
              </button>
            </div>

            {rightTab === "shape" ? (
              <div className="panel-body">
                {!isSki ? (
                  <>
                    <div className="board-preview-card">
                      <BoardSilhouettePreview
                        shape={gear.boardShape}
                        color={gear.gearColor}
                        accent={gear.accentColor}
                      />
                      <div className="shape-stats-col">
                        <div className="mini-stat-bar">
                          <span>Speed</span>
                          <div className="bar-track">
                            <div
                              className="bar-fill bar-cyan"
                              style={{ width: `${Math.min(100, Math.round(handling.speedMult * 68))}%` }}
                            />
                          </div>
                        </div>
                        <div className="mini-stat-bar">
                          <span>Gate Hold</span>
                          <div className="bar-track">
                            <div
                              className="bar-fill bar-amber"
                              style={{ width: `${Math.min(100, Math.round(handling.carveTurnMult * 66))}%` }}
                            />
                          </div>
                        </div>
                        <div className="mini-stat-bar">
                          <span>Pow Float</span>
                          <div className="bar-track">
                            <div
                              className="bar-fill bar-emerald"
                              style={{ width: `${Math.min(100, Math.round(handling.powderFloatMult * 58))}%` }}
                            />
                          </div>
                        </div>
                        <div className="mini-stat-bar">
                          <span>Spin / Rail</span>
                          <div className="bar-track">
                            <div
                              className="bar-fill bar-violet"
                              style={{ width: `${Math.min(100, Math.round(handling.spinAgilityMult * 64))}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="section-label">BOARD SHAPE PRESETS</div>
                    <div className="shape-preset-list">
                      {(Object.keys(BOARD_SHAPE_PRESETS) as BoardShapePresetId[]).map((pid) => {
                        const bp = BOARD_SHAPE_PRESETS[pid];
                        return (
                          <button
                            key={pid}
                            type="button"
                            className={`shape-chip ${gear.boardShape.presetId === pid ? "active" : ""}`}
                            onClick={() => selectBoardPreset(pid)}
                          >
                            <strong>{bp.name}</strong>
                            <small>{bp.tag}</small>
                          </button>
                        );
                      })}
                    </div>

                    <div className="section-label">TAIL CUTOUT</div>
                    <div className="chip-grid-4">
                      {(["round", "blunt", "swallow", "pin"] as BoardTailShape[]).map((ts) => (
                        <button
                          key={ts}
                          type="button"
                          className={`chip-btn ${gear.boardShape.tailShape === ts ? "active" : ""}`}
                          onClick={() =>
                            setGear((g) => ({
                              ...g,
                              boardShape: { ...g.boardShape, tailShape: ts },
                            }))
                          }
                        >
                          {ts === "swallow" ? "Swallow" : ts[0].toUpperCase() + ts.slice(1)}
                        </button>
                      ))}
                    </div>

                    <div className="control-row">
                      <label>
                        <span>Length</span>
                        <strong>{gear.boardShape.lengthCm} cm</strong>
                      </label>
                      <input
                        type="range"
                        min={142}
                        max={172}
                        step={1}
                        value={gear.boardShape.lengthCm}
                        onChange={(e) =>
                          setGear((g) => ({
                            ...g,
                            boardShape: { ...g.boardShape, lengthCm: Number(e.target.value) },
                          }))
                        }
                      />
                    </div>

                    <div className="control-row">
                      <label>
                        <span>Waist Width</span>
                        <strong>{gear.boardShape.waistWidthCm.toFixed(1)} cm</strong>
                      </label>
                      <input
                        type="range"
                        min={23.5}
                        max={28.5}
                        step={0.2}
                        value={gear.boardShape.waistWidthCm}
                        onChange={(e) =>
                          setGear((g) => ({
                            ...g,
                            boardShape: { ...g.boardShape, waistWidthCm: Number(e.target.value) },
                          }))
                        }
                      />
                    </div>

                    <div className="control-row">
                      <label>
                        <span>Nose Fullness</span>
                        <strong>{Math.round(gear.boardShape.noseWidthScale * 100)}%</strong>
                      </label>
                      <input
                        type="range"
                        min={0.75}
                        max={1.25}
                        step={0.05}
                        value={gear.boardShape.noseWidthScale}
                        onChange={(e) =>
                          setGear((g) => ({
                            ...g,
                            boardShape: { ...g.boardShape, noseWidthScale: Number(e.target.value) },
                          }))
                        }
                      />
                    </div>

                    <div className="control-row">
                      <label>
                        <span>Tip Rocker Curl</span>
                        <strong>{Math.round(gear.boardShape.rocker * 100)}%</strong>
                      </label>
                      <input
                        type="range"
                        min={0.12}
                        max={1.0}
                        step={0.04}
                        value={gear.boardShape.rocker}
                        onChange={(e) =>
                          setGear((g) => ({
                            ...g,
                            boardShape: { ...g.boardShape, rocker: Number(e.target.value) },
                          }))
                        }
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="section-label">SKI SHAPE PRESETS</div>
                    <div className="shape-preset-list">
                      {(Object.keys(SKI_SHAPE_PRESETS) as SkiShapePresetId[]).map((pid) => {
                        const sp = SKI_SHAPE_PRESETS[pid];
                        return (
                          <button
                            key={pid}
                            type="button"
                            className={`shape-chip ${gear.skiShape.presetId === pid ? "active" : ""}`}
                            onClick={() => selectSkiPreset(pid)}
                          >
                            <strong>{sp.name}</strong>
                            <small>{sp.tag}</small>
                          </button>
                        );
                      })}
                    </div>

                    <div className="control-row">
                      <label>
                        <span>Ski Length</span>
                        <strong>{gear.skiShape.lengthCm} cm</strong>
                      </label>
                      <input
                        type="range"
                        min={162}
                        max={194}
                        step={1}
                        value={gear.skiShape.lengthCm}
                        onChange={(e) =>
                          setGear((g) => ({
                            ...g,
                            skiShape: { ...g.skiShape, lengthCm: Number(e.target.value) },
                          }))
                        }
                      />
                    </div>

                    <div className="control-row">
                      <label>
                        <span>Underfoot Waist</span>
                        <strong>{gear.skiShape.waistWidthMm} mm</strong>
                      </label>
                      <input
                        type="range"
                        min={68}
                        max={122}
                        step={2}
                        value={gear.skiShape.waistWidthMm}
                        onChange={(e) =>
                          setGear((g) => ({
                            ...g,
                            skiShape: { ...g.skiShape, waistWidthMm: Number(e.target.value) },
                          }))
                        }
                      />
                    </div>

                    <div className="control-row">
                      <label>
                        <span>Tip Rocker</span>
                        <strong>{Math.round(gear.skiShape.rocker * 100)}%</strong>
                      </label>
                      <input
                        type="range"
                        min={0.1}
                        max={1.0}
                        step={0.05}
                        value={gear.skiShape.rocker}
                        onChange={(e) =>
                          setGear((g) => ({
                            ...g,
                            skiShape: { ...g.skiShape, rocker: Number(e.target.value) },
                          }))
                        }
                      />
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="panel-body">
                <div className="control-row">
                  <label>
                    <span>Edge Carve Stiffness</span>
                    <strong>{Math.round(gear.edgeStiffness * 100)}%</strong>
                  </label>
                  <input
                    type="range"
                    min={0.3}
                    max={1.0}
                    step={0.05}
                    value={gear.edgeStiffness}
                    onChange={(e) => setGear((g) => ({ ...g, edgeStiffness: Number(e.target.value) }))}
                  />
                </div>
                <div className="control-row">
                  <label>
                    <span>Hot Wax Speed Tune</span>
                    <strong>{Math.round(gear.waxSpeed * 100)}%</strong>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={gear.waxSpeed}
                    onChange={(e) => setGear((g) => ({ ...g, waxSpeed: Number(e.target.value) }))}
                  />
                </div>
                <div className="section-label">JACKET COLOR</div>
                <div className="swatch-row">
                  {JACKET_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`swatch-btn ${gear.jacketColor === c ? "active" : ""}`}
                      style={{ background: c }}
                      onClick={() => setGear((g) => ({ ...g, jacketColor: c }))}
                    />
                  ))}
                </div>
                <div className="section-label">BOARD / SKI TOPSHEET</div>
                <div className="swatch-row">
                  {GEAR_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`swatch-btn ${gear.gearColor === c ? "active" : ""}`}
                      style={{ background: c }}
                      onClick={() => setGear((g) => ({ ...g, gearColor: c }))}
                    />
                  ))}
                </div>
              </div>
            )}
          </aside>
        </>
      )}

      {/* ── Bottom Cockpit Bar + Trail Radar ── */}
      <div className="hud-bottom">
        <div className="cockpit-bar">
          <div className="gauges-row">
            <div className="gauge-block">
              <div className="gauge-label">
                <span>{leftLabel}</span>
                <span>{leftRightText}</span>
              </div>
              <div className="gauge-track">
                <div className={`gauge-fill ${leftFillClass}`} style={{ width: `${leftPct}%` }} />
              </div>
            </div>

            <div className="gauge-block">
              <div className="gauge-label">
                <span className={statusToneClass}>{statusText}</span>
                <span>{Math.round(hudState.progressPct)}%</span>
              </div>
              <div className="gauge-track">
                <div
                  className={`gauge-fill ${isBearAlert ? "fill-warn" : "fill-emerald"}`}
                  style={{ width: `${hudState.progressPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Live Mogul Bump Groove Meter (shown automatically on Bump Runs!) */}
          {(mountain.mogulIntensity ?? 0) > 0.22 && (
            <div className={`groove-strip ${hudState.inMogulGroove ? "groove-locked" : ""}`}>
              <div className="snowball-strip-top">
                <span className="groove-label">
                  {hudState.bumpChatter > 0.42
                    ? "⚠️ GETTING BUCKED! SPEED CHECK [↓] & ABSORB [SPACE]"
                    : hudState.inMogulGroove
                      ? `⛰️ IN THE BUMP GROOVE! (${hudState.mogulGrooveSec.toFixed(1)}s FLOW)`
                      : "⛰️ FIND YOUR BUMP GROOVE — CARVE TROUGHS & ABSORB [SPACE]"}
                </span>
                <span className="snowball-pts">
                  {hudState.bumpChatter > 0.42
                    ? `Chatter ${Math.round(hudState.bumpChatter * 100)}%`
                    : `Groove ${Math.round(hudState.mogulGroove * 100)}%`}
                </span>
              </div>
              <div className="snowball-track">
                <div
                  className={`snowball-fill ${
                    hudState.bumpChatter > 0.42
                      ? "fill-warn"
                      : hudState.inMogulGroove
                        ? "fill-emerald"
                        : "fill-cyan"
                  }`}
                  style={{
                    width: `${Math.round(
                      (hudState.bumpChatter > 0.42 ? hudState.bumpChatter : hudState.mogulGroove) * 100,
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Snowball Power-Up & Frost Immunity Strip (hidden in clean Slopestyle Park!) */}
          {rideStyle !== "park" && (
            <div className={`snowball-strip ${immunityActive ? "snowball-shield-active" : ""}`}>
              <div className="snowball-strip-top">
                <span className="snowball-label">
                  {immunityActive
                    ? `🛡️ FROST IMMUNITY SHIELD (${hudState.immunityTimer.toFixed(1)}s)`
                    : `❄️ SNOWBALLS: ${hudState.snowballs} / ${hudState.maxSnowballs} (Bonk Jerrys & Bears!)`}
                </span>
                <div className="snowball-right">
                  <span className="snowball-pts">
                    Next Orb: {Math.round(hudState.snowballChargePts)}/1200
                  </span>
                  <button
                    type="button"
                    className="snowball-btn"
                    disabled={hudState.snowballs <= 0}
                    onClick={onLaunchSnowball}
                  >
                    ❄️ Launch [F]
                  </button>
                </div>
              </div>
              <div className="snowball-track">
                <div
                  className={`snowball-fill ${immunityActive ? "snowball-fill-shield" : "snowball-fill-charge"}`}
                  style={{ width: `${immunityActive ? immunityPct : snowballMeterPct}%` }}
                />
              </div>
            </div>
          )}

          {/* Live Alpine Telemetry */}
          <div className="telemetry-strip">
            <div className="tel-item">
              <span>SPEED</span>
              <strong>{Math.round(hudState.speedKmh)} km/h</strong>
            </div>
            <div className="tel-item">
              <span>VERT DROP</span>
              <strong>{Math.round(hudState.verticalDropM)} m</strong>
            </div>
            <div className="tel-item">
              <span>
                {rideStyle === "park"
                  ? "SWEET SPOTS"
                  : rideStyle === "arcade"
                    ? "CHUTES / GATES"
                    : "CLIFFS / CHUTES"}
              </span>
              <strong>
                {rideStyle === "park"
                  ? `🎯 ${hudState.sweetSpotsLanded}`
                  : rideStyle === "arcade"
                    ? `🪨 ${hudState.chutesThreaded} · 🏁 ${hudState.gatesCleared}`
                    : `🦅 ${hudState.cliffsDropped} · 🪨 ${hudState.chutesThreaded}`}
              </strong>
            </div>
            <div className="tel-item">
              <span>
                {rideStyle === "park"
                  ? "RAILS / AIR"
                  : rideStyle === "arcade"
                    ? "RAILS / AIR"
                    : "BIGGEST DROP"}
              </span>
              <strong>
                {rideStyle === "big_mtn"
                  ? `${hudState.biggestCliffM.toFixed(1)} m`
                  : `🛹 ${hudState.railsGrinded} · 🏔️ ${hudState.airsLanded}`}
              </strong>
            </div>
            <div className="tel-item">
              <span>
                {rideStyle === "park"
                  ? "GRABS"
                  : rideStyle === "arcade"
                    ? "JERRYS"
                    : "CARVES"}
              </span>
              <strong>
                {rideStyle === "park"
                  ? `✋ ${hudState.grabsLanded}`
                  : rideStyle === "arcade"
                    ? `❄️ ${hudState.jerrysBonked}`
                    : `⛷️ ${hudState.shapedTurns}`}
              </strong>
            </div>
            <div className="tel-item">
              <span>SCORE</span>
              <strong>{Math.round(hudState.runScore).toLocaleString()}</strong>
            </div>
          </div>
        </div>

        <TrailRadar simStateRef={simStateRef} simCtxRef={simCtxRef} />
      </div>
    </div>
  );
}
