import type {
  BoardShapePresetId,
  CompPlayer,
  Difficulty,
  Discipline,
  GameMode,
  GameScreen,
  GearConfig,
  GraphicsQuality,
  HighlightClip,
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
  highlightClips: HighlightClip[];
  replayClipIdx: number;
  replayPaused: boolean;
  replaySlowMo: boolean;
  replayProgress: number;
  replayInSlowMo: boolean;
  onStartReplay: () => void;
  onExitReplay: () => void;
  onSelectReplayClip: (idx: number) => void;
  onPrevReplayClip: () => void;
  onNextReplayClip: () => void;
  onToggleReplayPause: () => void;
  onToggleReplaySlowMo: () => void;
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
  highlightClips,
  replayClipIdx,
  replayPaused,
  replaySlowMo,
  replayProgress,
  replayInSlowMo,
  onStartReplay,
  onExitReplay,
  onSelectReplayClip,
  onPrevReplayClip,
  onNextReplayClip,
  onToggleReplayPause,
  onToggleReplaySlowMo,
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
                <small>Hold SPACE to crouch &amp; tuck · Release SPACE to jump &amp; pop</small>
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
                <small>Hold SPACE to crouch &amp; tuck · Release to ollie + Custom Shapes</small>
              </div>
            </button>
          </div>

          {/* Riding Style & Course Layout Selector */}
          <div className="comp-section">
            <div className="comp-label-row">
              <span>COURSE MODE</span>
              <span>Big Mtn = cliffs &amp; chutes · Park = slopestyle jumps &amp; rails · Arcade = gates &amp; Jerrys</span>
            </div>
            <div className="howto-primary">
              {(
                [
                  {
                    id: "big_mtn",
                    title: "🏔️ Big Mtn",
                    sub: "Steep wall faces, 6–9m cliff drops, straightline couloir chutes & alpine wind-lips",
                  },
                  {
                    id: "park",
                    title: "🛹 Park",
                    sub: "Slopestyle jumps & rails — square up your trajectory & release SPACE at the lip!",
                  },
                  {
                    id: "arcade",
                    title: "⚡ Arcade",
                    sub: "Classic fast resort course with GS gates, park rails, kickers, Jerrys & bears",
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
                  <kbd>←</kbd><kbd>→</kbd> Carve/Spin · <kbd>↓</kbd> Speed Check
                </div>
              </div>
              <div className="howto-card">
                <span className="howto-step">2. TUCK &amp; JUMP</span>
                <div className="howto-keys">
                  Hold <kbd>SPACE</kbd> Tuck · Release Jump
                </div>
              </div>
              <div className="howto-card">
                <span className="howto-step">3. AIR &amp; SNOWBALLS</span>
                <div className="howto-keys">
                  Air <kbd>SPACE</kbd> Grab · <kbd>↑</kbd>/<kbd>↓</kbd> Flip · <kbd>F</kbd> Throw
                </div>
              </div>
            </div>
            <div className="howto-extra">
              <span>🦅 Drop Big Mtn Cliffs &amp; Chutes</span>
              <span>🎯 Nail Park Lip Trajectory &amp; Rails</span>
              <span>❄️ Bonk Chasing Bears &amp; Jerrys</span>
              <span>🚡 Finish in Base Lift Gate</span>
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

          {/* Simplified Mountain Condition Picker */}
          <div className="comp-section">
            <div className="comp-label-row">
              <span>MOUNTAIN CONDITION</span>
              <span>Snow &amp; weather</span>
            </div>
            <div className="comp-mini-pills">
              {MOUNTAIN_PRESET_LIST.map((mp) => (
                <button
                  key={mp.id}
                  type="button"
                  className={`mini-pill ${activePresetId === mp.id ? "active" : ""}`}
                  onClick={() => onSelectPreset(mp.id)}
                  title={mp.subtitle}
                >
                  {mp.icon} {mp.name}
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
              🏆 Start 3-Mode Comp ({playerCount}P · Park → Big Mtn → Arcade)
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── 2. COMP READY SCREEN ───────────────────────────────────────────────
  if (screen === "ready") {
    const activePlayer = players[currentPlayerIdx];
    const modeLabel =
      rideStyle === "park"
        ? "🛹 SLOPESTYLE PARK"
        : rideStyle === "big_mtn"
          ? "🏔️ BIG MOUNTAIN"
          : "⚡ ARCADE RUN";
    return (
      <div className="comp-backdrop">
        <div className="comp-modal comp-compact-modal">
          <div className="comp-badge">
            ROUND {currentRound} OF {RUNS_PER_PLAYER} · {modeLabel}
          </div>
          <h2 className="comp-title" style={{ color: activePlayer?.color ?? "#38bdf8" }}>
            {activePlayer?.name ?? "Rider"} — Ready at the Summit!
          </h2>
          <p className="comp-sub">
            Judges score fast run times + jumps/tricks points minus crash deductions. Pick your discipline before dropping in!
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
                <small>Hold SPACE tuck · Release jump</small>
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
                <small>Hold SPACE tuck · Custom Shapes</small>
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
            {run.caughtBaseLift ? "🚡 BASE CHAIRLIFT CAUGHT" : "🏔️ BASE LODGE FINISH"}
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
              <span>Cliffs / Chutes</span>
              <strong>🦅 {run.cliffsDropped} · 🪨 {run.chutesThreaded}</strong>
            </div>
            <div className="summary-stat">
              <span>Rails</span>
              <strong>🛹 {run.railsGrinded}</strong>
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
            <div className="summary-stat">
              <span>Crashes</span>
              <strong>💥 {run.crashes}</strong>
            </div>
          </div>

          <div className="comp-cta-row">
            {highlightClips.length > 0 && (
              <button type="button" className="cta-highlight" onClick={onStartReplay}>
                🎬 Watch Highlights ({highlightClips.length} {highlightClips.length === 1 ? "Clip" : "Clips"})
              </button>
            )}
            <button type="button" className="cta-primary" onClick={onAdvanceFromSummary}>
              {gameMode === "free" ? "Play Again" : "Next Rider"}
            </button>
            <button type="button" className="cta-secondary" onClick={onOpenMenu}>
              Menu
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── 3B. BIG LINE HIGHLIGHT REEL BROADCAST OVERLAY ─────────────────────
  if (screen === "replay" && highlightClips.length > 0) {
    const clip = highlightClips[replayClipIdx] ?? highlightClips[0];
    return (
      <div className="replay-overlay">
        {/* Top-Left Broadcast Trick Callout Bug */}
        <div className="replay-top-card">
          <div className="replay-top-meta">
            <span className="replay-rec-dot" />
            <span className="replay-cam-tag">BIG LINE HIGHLIGHT REEL</span>
            <span className="replay-clip-num">
              CLIP {replayClipIdx + 1} / {highlightClips.length}
            </span>
            {replayInSlowMo && <span className="replay-slomo-tag">SLO-MO</span>}
          </div>
          <div className="replay-title-row">
            <strong className="replay-trick-title">{clip.title}</strong>
            {clip.points > 0 && (
              <span className="replay-pts-pill">+{clip.points.toLocaleString()} PTS</span>
            )}
          </div>
          {clip.subtitle && <div className="replay-subtitle">{clip.subtitle}</div>}
        </div>

        {/* Bottom Compact Cinema Playback Controls */}
        <div className="replay-dock">
          {highlightClips.length > 1 && (
            <div className="replay-clip-pills">
              {highlightClips.map((c, idx) => (
                <button
                  key={c.id}
                  type="button"
                  className={`replay-pill ${idx === replayClipIdx ? "active" : ""}`}
                  onClick={() => onSelectReplayClip(idx)}
                >
                  #{idx + 1} {c.title}
                </button>
              ))}
            </div>
          )}

          <div className="replay-progress-track">
            <div
              className="replay-progress-fill"
              style={{ width: `${Math.round(replayProgress * 100)}%` }}
            />
          </div>

          <div className="replay-controls-row">
            <div className="replay-transport">
              <button type="button" className="replay-btn" onClick={onPrevReplayClip} title="Previous Clip (←)">
                ⏮ Prev
              </button>
              <button type="button" className="replay-btn replay-btn-primary" onClick={onToggleReplayPause} title="Pause / Play (SPACE)">
                {replayPaused ? "▶ Play" : "⏸ Pause"}
              </button>
              <button type="button" className="replay-btn" onClick={onNextReplayClip} title="Next Clip (→)">
                Next ⏭
              </button>
              <button
                type="button"
                className={`replay-btn ${replaySlowMo ? "replay-btn-active" : ""}`}
                onClick={onToggleReplaySlowMo}
                title="Toggle Auto Slow-Motion at Trick Apex (S)"
              >
                {replaySlowMo ? "🐢 Auto Slo-Mo" : "⚡ 1× Speed"}
              </button>
            </div>

            <span className="replay-orbit-hint">Drag to Orbit</span>

            <button type="button" className="replay-btn replay-btn-exit" onClick={onExitReplay}>
              ✕ Back to Summary [ESC]
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── 4. COMP PODIUM ─────────────────────────────────────────────────────
  if (screen === "podium") {
    const standings = [...players]
      .map((p) => {
        const totalPts = p.runs.reduce((acc, r) => acc + r.totalPoints, 0);
        const totalJudge = p.runs.reduce((acc, r) => acc + r.judgeRating, 0);
        const avgJudge = p.runs.length > 0 ? totalJudge / p.runs.length : 0;
        const bestTime =
          p.runs.length > 0 ? Math.min(...p.runs.map((r) => r.runTimeSec)) : 0;
        const totalCrashes = p.runs.reduce((acc, r) => acc + r.crashes, 0);
        return {
          ...p,
          totalPts,
          totalJudge,
          avgJudge,
          bestTime,
          totalCrashes,
        };
      })
      .sort((a, b) => b.totalJudge - a.totalJudge || b.totalPts - a.totalPts);

    return (
      <div className="comp-backdrop">
        <div className="comp-modal comp-compact-modal">
          <div className="comp-badge">🏆 SNOW LAB 3-MODE COMP PODIUM (PARK · BIG MTN · ARCADE)</div>
          <h2 className="comp-title">{standings[0]?.name ?? "Champion"} Takes the Summit!</h2>

          <div className="podium-list">
            {standings.map((p, idx) => (
              <div key={p.id} className="podium-row">
                <span className="podium-rank">#{idx + 1}</span>
                <span className="roster-dot" style={{ background: p.color }} />
                <strong className="podium-name">{p.name}</strong>
                <span className="podium-pts">
                  ⭐ {p.avgJudge.toFixed(1)}/10 · {p.totalPts.toLocaleString()} pts · ⏱ {p.bestTime.toFixed(1)}s · 💥 {p.totalCrashes}
                </span>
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
