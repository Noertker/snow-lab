import type {
  BoardShapePresetId,
  CompPlayer,
  Difficulty,
  Discipline,
  GameMode,
  GameScreen,
  GearConfig,
  GraphicsQuality,
  MountainPresetId,
  RideStyle,
  RunScoreBreakdown,
  SkiShapePresetId,
} from "../sim/types";
import {
  BOARD_SHAPE_PRESETS,
  MOUNTAIN_PRESET_LIST,
  PLAYER_COLORS,
  RUNS_PER_PLAYER,
  SKI_SHAPE_PRESETS,
} from "../sim/mountainPresets";

interface MenuOverlaysProps {
  gameMode: GameMode;
  screen: GameScreen;
  gear: GearConfig;
  setGear: React.Dispatch<React.SetStateAction<GearConfig>>;
  rideStyle: RideStyle;
  setRideStyle: React.Dispatch<React.SetStateAction<RideStyle>>;
  activePresetId: MountainPresetId;
  onSelectPreset: (id: MountainPresetId) => void;
  difficulty: Difficulty;
  setDifficulty: React.Dispatch<React.SetStateAction<Difficulty>>;
  graphicsQuality: GraphicsQuality;
  setGraphicsQuality: React.Dispatch<React.SetStateAction<GraphicsQuality>>;
  playerCount: number;
  setPlayerCount: (n: number) => void;
  playerNames: string[];
  setPlayerName: (idx: number, name: string) => void;
  players: CompPlayer[];
  currentPlayerIdx: number;
  currentRound: number;
  lastRunResult: { playerName: string; playerColor: string; run: RunScoreBreakdown } | null;
  onStartFreeRide: () => void;
  onStartComp: () => void;
  onDropInReady: () => void;
  onAdvanceFromSummary: () => void;
  onRematch: () => void;
  onOpenMenu: () => void;
}

export function MenuOverlays({
  gameMode,
  screen,
  gear,
  setGear,
  rideStyle,
  setRideStyle,
  activePresetId,
  onSelectPreset,
  difficulty,
  setDifficulty,
  graphicsQuality,
  setGraphicsQuality,
  playerCount,
  setPlayerCount,
  playerNames,
  setPlayerName,
  players,
  currentPlayerIdx,
  currentRound,
  lastRunResult,
  onStartFreeRide,
  onStartComp,
  onDropInReady,
  onAdvanceFromSummary,
  onRematch,
  onOpenMenu,
}: MenuOverlaysProps) {
  const isSki = gear.discipline === "ski";

  const setDiscipline = (d: Discipline) => setGear((g) => ({ ...g, discipline: d }));

  // ── 1. START MENU ──────────────────────────────────────────────────────
  if (screen === "menu") {
    return (
      <div className="comp-backdrop">
        <div className="comp-modal comp-menu-modal">
          <div className="comp-header">
            <div className="comp-badge">SNOW LAB · WEBGPU ALPINE SIM</div>
            <h1 className="comp-title">SNOW LAB</h1>
            <p className="comp-sub">
              Unload off the Summit Chairlift, carve GS Racing Gates, shred Park Rails &amp; Big-Air Grabs, dodge Trees &amp; Bears, blast Jerrys with Snowballs, and catch the Base Lift!
            </p>
          </div>

          {/* Discipline Toggle */}
          <div className="discipline-toggle-grid">
            <button
              type="button"
              className={`discipline-card ${isSki ? "active" : ""}`}
              onClick={() => setDiscipline("ski")}
            >
              <span className="discipline-icon">🎿</span>
              <div>
                <strong>Skiing</strong>
                <small>SPACE = Pole Plant Timing Boost on turn initiation</small>
              </div>
            </button>
            <button
              type="button"
              className={`discipline-card ${!isSki ? "active" : ""}`}
              onClick={() => setDiscipline("snowboard")}
            >
              <span className="discipline-icon">🏂</span>
              <div>
                <strong>Snowboarding</strong>
                <small>SPACE = Hold &amp; Release Crouch Pump + Custom Shapes</small>
              </div>
            </button>
          </div>

          {/* Riding Style & Course Layout Selector */}
          <div className="comp-section">
            <div className="comp-label-row">
              <span>RIDING STYLE &amp; COURSE LAYOUT</span>
              <span>Big Mountain &amp; Chutes = pure cliffs &amp; couloirs · Arcade = resort gates, rails &amp; Jerrys</span>
            </div>
            <div className="howto-primary">
              {(
                [
                  {
                    id: "all_mountain",
                    title: "🏔️ Big Mountain",
                    sub: "Steep wall faces, 6–9m cliff drops, straightline couloirs & exit speed-checks (no gates/Jerrys)",
                  },
                  {
                    id: "chutes",
                    title: "🪨 Steep Chutes",
                    sub: "Ultra-technical couloirs, side-traverses & massive cliff drops at deliberate pace",
                  },
                  {
                    id: "arcade",
                    title: "⚡ Arcade (v1)",
                    sub: "Classic fast resort course with GS gates, park rails, kickers & Jerrys",
                  },
                ] as { id: RideStyle; title: string; sub: string }[]
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  className={`spot-preset-btn ${rideStyle === st.id ? "active" : ""}`}
                  onClick={() => setRideStyle(st.id)}
                >
                  <strong>{st.title}</strong>
                  <span>{st.sub}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Quick Controls Box */}
          <div className="howto-box">
            <div className="howto-primary">
              <div className="howto-card">
                <span className="howto-step">1. CARVE &amp; CHECK</span>
                <div className="howto-keys">
                  <kbd>←</kbd><kbd>→</kbd> Carve · <kbd>↓</kbd> Speed Check
                </div>
              </div>
              <div className="howto-card">
                <span className="howto-step">2. {isSki ? "POLE PLANT" : "CROUCH PUMP"}</span>
                <div className="howto-keys">
                  <kbd>SPACE</kbd> {isSki ? "Plant on Turn" : "Hold & Pop"}
                </div>
              </div>
              <div className="howto-card">
                <span className="howto-step">3. PARK &amp; SNOWBALLS</span>
                <div className="howto-keys">
                  <kbd>A</kbd> Jump · <kbd>SPACE</kbd> Grab · <kbd>F</kbd> Snowball
                </div>
              </div>
            </div>
            <div className="howto-extra">
              <span>🏁 Clear Red/Blue GS Gates</span>
              <span>🛹 Ride Park Rails (+←/→ Boardslide)</span>
              <span>❄️ Bonk Jerrys for Frost Shield</span>
              <span>🚡 Finish in Base Lift Gate (+1,500)</span>
            </div>
          </div>

          {/* Board / Ski Shape Selector */}
          <div className="comp-section">
            <div className="comp-label-row">
              <span>{isSki ? "SKI SHAPE QUIVER" : "SNOWBOARD SHAPE QUIVER"}</span>
              <span>Customize length, width, rocker &amp; tail anytime in Lab &amp; Shape!</span>
            </div>
            <div className="shape-menu-grid">
              {!isSki
                ? (Object.keys(BOARD_SHAPE_PRESETS) as BoardShapePresetId[]).map((pid) => {
                    const bp = BOARD_SHAPE_PRESETS[pid];
                    return (
                      <button
                        key={pid}
                        type="button"
                        className={`spot-preset-btn ${gear.boardShape.presetId === pid ? "active" : ""}`}
                        onClick={() =>
                          setGear((g) => ({
                            ...g,
                            boardShape: { ...bp.config },
                          }))
                        }
                      >
                        <strong>{bp.name}</strong>
                        <span>{bp.tag}</span>
                      </button>
                    );
                  })
                : (Object.keys(SKI_SHAPE_PRESETS) as SkiShapePresetId[]).map((pid) => {
                    const sp = SKI_SHAPE_PRESETS[pid];
                    return (
                      <button
                        key={pid}
                        type="button"
                        className={`spot-preset-btn ${gear.skiShape.presetId === pid ? "active" : ""}`}
                        onClick={() =>
                          setGear((g) => ({
                            ...g,
                            skiShape: { ...sp.config },
                          }))
                        }
                      >
                        <strong>{sp.name}</strong>
                        <span>{sp.tag}</span>
                      </button>
                    );
                  })}
            </div>
          </div>

          {/* Mountain Preset Picker */}
          <div className="comp-section">
            <div className="comp-label-row">
              <span>MOUNTAIN CONDITION</span>
              <span>Choose your alpine run</span>
            </div>
            <div className="spot-preset-grid">
              {MOUNTAIN_PRESET_LIST.map((mp) => (
                <button
                  key={mp.id}
                  type="button"
                  className={`spot-preset-btn ${activePresetId === mp.id ? "active" : ""}`}
                  onClick={() => onSelectPreset(mp.id)}
                >
                  <strong>
                    {mp.icon} {mp.name}
                  </strong>
                  <span>{mp.subtitle}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Settings Row + Comp Roster */}
          <div className="comp-settings-row">
            <div className="comp-setting-col">
              <div className="comp-mini-label">DIFFICULTY</div>
              <div className="comp-mini-pills">
                {(["easy", "mid", "pro"] as Difficulty[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`mini-pill ${difficulty === d ? "active" : ""}`}
                    onClick={() => setDifficulty(d)}
                  >
                    {d === "easy" ? "Easy" : d === "mid" ? "Mid" : "Pro"}
                  </button>
                ))}
              </div>
            </div>

            <div className="comp-setting-col">
              <div className="comp-mini-label">GRAPHICS</div>
              <div className="comp-mini-pills">
                {(["low", "high"] as GraphicsQuality[]).map((q) => (
                  <button
                    key={q}
                    type="button"
                    className={`mini-pill ${graphicsQuality === q ? "active" : ""}`}
                    onClick={() => setGraphicsQuality(q)}
                  >
                    {q === "low" ? "Low" : "High"}
                  </button>
                ))}
              </div>
            </div>

            <div className="comp-setting-col">
              <div className="comp-mini-label">COMP PLAYERS</div>
              <div className="comp-mini-pills">
                {[1, 2, 3, 4].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`mini-pill ${playerCount === n ? "active" : ""}`}
                    onClick={() => setPlayerCount(n)}
                  >
                    {n}P
                  </button>
                ))}
              </div>
            </div>
          </div>

          {playerCount > 1 && (
            <div className="roster-grid">
              {Array.from({ length: playerCount }, (_, idx) => (
                <div key={idx} className="roster-input-wrap">
                  <span
                    className="roster-dot"
                    style={{ background: PLAYER_COLORS[idx % PLAYER_COLORS.length] }}
                  />
                  <input
                    type="text"
                    className="roster-input"
                    maxLength={16}
                    value={playerNames[idx] ?? `Rider ${idx + 1}`}
                    onChange={(e) => setPlayerName(idx, e.target.value)}
                  />
                </div>
              ))}
            </div>
          )}

          <div className="comp-cta-row">
            <button type="button" className="cta-primary" onClick={onStartFreeRide}>
              🚡 Drop In — Free Ride
            </button>
            <button type="button" className="cta-secondary" onClick={onStartComp}>
              🏆 Start {RUNS_PER_PLAYER}-Run Comp ({playerCount}P)
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── 2. COMP READY SCREEN ───────────────────────────────────────────────
  if (screen === "ready") {
    const activePlayer = players[currentPlayerIdx];
    return (
      <div className="comp-backdrop">
        <div className="comp-modal comp-compact-modal">
          <div className="comp-badge">
            ROUND {currentRound} OF {RUNS_PER_PLAYER} · SUMMIT CHAIRLIFT
          </div>
          <h2 className="comp-title" style={{ color: activePlayer?.color ?? "#38bdf8" }}>
            {activePlayer?.name ?? "Rider"} — Ready at the Summit!
          </h2>
          <p className="comp-sub">
            Switch Ski / Board or change your Board Shape below before unloading off the lift.
          </p>

          <div className="discipline-toggle-grid">
            <button
              type="button"
              className={`discipline-card ${isSki ? "active" : ""}`}
              onClick={() => setDiscipline("ski")}
            >
              <span className="discipline-icon">🎿</span>
              <div>
                <strong>Skiing</strong>
                <small>Pole Plant Timing Boost</small>
              </div>
            </button>
            <button
              type="button"
              className={`discipline-card ${!isSki ? "active" : ""}`}
              onClick={() => setDiscipline("snowboard")}
            >
              <span className="discipline-icon">🏂</span>
              <div>
                <strong>Snowboarding</strong>
                <small>Crouch Pump &amp; Custom Shapes</small>
              </div>
            </button>
          </div>

          <div className="comp-cta-row">
            <button type="button" className="cta-primary" onClick={onDropInReady}>
              🚡 Unload Chairlift &amp; Drop In [ENTER]
            </button>
            <button type="button" className="cta-secondary" onClick={onOpenMenu}>
              Back to Menu
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── 3. RUN SUMMARY MODAL (Both Free Ride Finish & Comp Turn!) ──────────
  if (screen === "run_summary" && lastRunResult) {
    const { playerName, playerColor, run } = lastRunResult;
    return (
      <div className="comp-backdrop">
        <div className="comp-modal comp-compact-modal">
          <div className="comp-badge">
            {run.caughtBaseLift ? "🚡 BASE CHAIRLIFT CAUGHT (+1,500)" : "🏔️ BASE LODGE FINISH"}
          </div>
          <h2 className="comp-title" style={{ color: playerColor }}>
            {playerName} · {run.totalPoints.toLocaleString()} PTS
          </h2>
          <p className="comp-sub">{run.highlight}</p>

          <div className="summary-score-grid">
            <div className="summary-stat">
              <span>Judge Rating</span>
              <strong>{run.judgeRating.toFixed(1)} / 10</strong>
            </div>
            <div className="summary-stat">
              <span>Run Time</span>
              <strong>{run.runTimeSec}s</strong>
            </div>
            <div className="summary-stat">
              <span>Top Speed</span>
              <strong>{run.maxSpeedKmh} km/h</strong>
            </div>
            <div className="summary-stat">
              <span>{run.discipline === "ski" ? "Pole Plants" : "Crouch Pumps"}</span>
              <strong>⚡ {run.perfectBoosts} (×{run.bestStreak})</strong>
            </div>
            <div className="summary-stat">
              <span>Cliffs / Chutes</span>
              <strong>🦅 {run.cliffsDropped} · 🪨 {run.chutesThreaded}</strong>
            </div>
            <div className="summary-stat">
              <span>Biggest Cliff</span>
              <strong>{run.biggestCliffM > 0 ? `${run.biggestCliffM.toFixed(1)} m` : `🛹 ${run.railsGrinded} rails`}</strong>
            </div>
            <div className="summary-stat">
              <span>Airs / Grabs</span>
              <strong>🏔️ {run.airsLanded} / ✋ {run.grabsLanded}</strong>
            </div>
            <div className="summary-stat">
              <span>Jerrys Bonked</span>
              <strong>❄️ {run.jerrysBonked}</strong>
            </div>
            <div className="summary-stat">
              <span>Bears Evaded</span>
              <strong>🐻 {run.bearsEvaded}</strong>
            </div>
          </div>

          <div className="comp-cta-row">
            <button type="button" className="cta-primary" onClick={onAdvanceFromSummary}>
              {gameMode === "free" ? "🚡 Lap Back to Summit Lift [ENTER]" : "Next Rider / Continue [ENTER]"}
            </button>
            <button type="button" className="cta-secondary" onClick={onOpenMenu}>
              Main Menu
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── 4. COMP PODIUM ─────────────────────────────────────────────────────
  if (screen === "podium") {
    const standings = [...players]
      .map((p) => ({
        ...p,
        totalPts: p.runs.reduce((acc, r) => acc + r.totalPoints, 0),
        bestRun: Math.max(0, ...p.runs.map((r) => r.totalPoints)),
      }))
      .sort((a, b) => b.totalPts - a.totalPts);

    return (
      <div className="comp-backdrop">
        <div className="comp-modal comp-compact-modal">
          <div className="comp-badge">🏆 SNOW LAB ALPINE COMP PODIUM</div>
          <h2 className="comp-title">{standings[0]?.name ?? "Champion"} Takes the Summit!</h2>

          <div className="podium-list">
            {standings.map((p, idx) => (
              <div key={p.id} className="podium-row">
                <span className="podium-rank">#{idx + 1}</span>
                <span className="roster-dot" style={{ background: p.color }} />
                <strong className="podium-name">{p.name}</strong>
                <span className="podium-pts">{p.totalPts.toLocaleString()} pts</span>
              </div>
            ))}
          </div>

          <div className="comp-cta-row">
            <button type="button" className="cta-primary" onClick={onRematch}>
              🔄 Rematch Tour
            </button>
            <button type="button" className="cta-secondary" onClick={onOpenMenu}>
              Main Menu
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
