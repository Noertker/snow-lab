import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CameraMode,
  CompPlayer,
  ControlInput,
  Difficulty,
  GameMode,
  GameScreen,
  GearConfig,
  GraphicsQuality,
  HighlightClip,
  MountainConfig,
  MountainPresetId,
  ReplayCameraMode,
  ReplayMode,
  RideStyle,
  RunScoreBreakdown,
  SnowSimState,
} from "./sim/types";
import {
  BOARD_SHAPE_PRESETS,
  MOUNTAIN_PRESETS,
  PLAYER_COLORS,
  RUNS_PER_PLAYER,
  SKI_SHAPE_PRESETS,
} from "./sim/mountainPresets";
import { generateMountainWorld } from "./sim/mountainField";
import {
  type SnowSimContext,
  buildFullReplayClip,
  buildHighlightReel,
  createInitialSnowState,
  createSnowSimContext,
} from "./sim/snowPhysics";
import { SnowScene } from "./scene/SnowScene";
import { HudOverlay } from "./ui/HudOverlay";
import { MenuOverlays } from "./ui/MenuOverlays";

const DEFAULT_MOUNTAIN: MountainConfig = { ...MOUNTAIN_PRESETS.bluebird.config };

const DEFAULT_GEAR: GearConfig = {
  discipline: "ski",
  edgeStiffness: 0.72,
  waxSpeed: 0.55,
  jacketColor: "#0ea5e9",
  gearColor: "#f97316",
  accentColor: "#facc15",
  boardShape: { ...BOARD_SHAPE_PRESETS.twin_park.config },
  skiShape: { ...SKI_SHAPE_PRESETS.all_mountain.config },
};

const CAMERA_MODES: CameraMode[] = ["auto", "big_line", "chase", "wide", "pov"];

const COMP_STAGES: { rideStyle: RideStyle; presetId: MountainPresetId; label: string }[] = [
  { rideStyle: "park", presetId: "bluebird", label: "🛹 Park" },
  { rideStyle: "big_mtn", presetId: "powder", label: "🏔️ Big Mtn" },
  { rideStyle: "arcade", presetId: "alpenglow", label: "⚡ Arcade" },
];

export function App() {
  const [mountain, setMountain] = useState<MountainConfig>({ ...MOUNTAIN_PRESETS.bluebird.config });
  const [gear, setGear] = useState<GearConfig>(DEFAULT_GEAR);
  const [rideStyle, setRideStyle] = useState<RideStyle>("big_mtn");
  const [cameraMode, setCameraMode] = useState<CameraMode>("auto");
  const [difficulty, setDifficulty] = useState<Difficulty>("mid");
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>("high");
  const [panelsOpen, setPanelsOpen] = useState(false);

  const [highlightClips, setHighlightClips] = useState<HighlightClip[]>([]);
  const [fullReplayClip, setFullReplayClip] = useState<HighlightClip | null>(null);
  const [replayMode, setReplayMode] = useState<ReplayMode>("highlights");
  const [replayClipIdx, setReplayClipIdx] = useState(0);
  const [replayRunEpoch, setReplayRunEpoch] = useState(0);
  const [replayPaused, setReplayPaused] = useState(false);
  const [replaySlowMo, setReplaySlowMo] = useState(true);
  const [replaySpeed, setReplaySpeed] = useState(1);
  const [replayCamera, setReplayCamera] = useState<ReplayCameraMode>("big_line");
  const [replayProgress, setReplayProgress] = useState(0);
  const [replayTimeSec, setReplayTimeSec] = useState(0);
  const [replayInSlowMo, setReplayInSlowMo] = useState(false);
  const [replaySeekNonce, setReplaySeekNonce] = useState(0);
  const [replaySeekProgress, setReplaySeekProgress] = useState(0);

  const [gameMode, setGameMode] = useState<GameMode>("free");
  const [screen, setScreen] = useState<GameScreen>("menu");
  const [playerCount, setPlayerCount] = useState(1);
  const [playerNames, setPlayerNames] = useState(["Bode", "Chloe", "Shaun", "Mikaela"]);
  const [players, setPlayers] = useState<CompPlayer[]>([]);
  const [currentPlayerIdx, setCurrentPlayerIdx] = useState(0);
  const [currentRound, setCurrentRound] = useState(1);
  const [lastRunResult, setLastRunResult] = useState<{
    playerName: string;
    playerColor: string;
    run: RunScoreBreakdown;
  } | null>(null);

  const [worldVersion, setWorldVersion] = useState(1);
  const seedRef = useRef(Math.floor(Math.random() * 900000) + 1000);
  const compTourSeedRef = useRef(seedRef.current);
  const simTimeRef = useRef(0);
  const processedRunIdRef = useRef(0);

  const initialWorldRef = useRef(
    generateMountainWorld(MOUNTAIN_PRESETS.bluebird.config, seedRef.current, "big_mtn"),
  );
  const simCtxRef = useRef<SnowSimContext>(createSnowSimContext(initialWorldRef.current));
  const simStateRef = useRef<SnowSimState>(
    createInitialSnowState(
      MOUNTAIN_PRESETS.bluebird.config,
      DEFAULT_GEAR.discipline,
      initialWorldRef.current,
      0,
      "big_mtn",
    ),
  );
  const [hudState, setHudState] = useState<SnowSimState>(() => ({ ...simStateRef.current }));

  const inputRef = useRef<ControlInput>({
    left: false,
    right: false,
    up: false,
    down: false,
    spaceDown: false,
    spacePressCount: 0,
    spaceReleaseCount: 0,
    spacePressTimeMs: 0,
    spaceReleaseTimeMs: 0,
    grabDown: false,
    snowballTriggerCount: 0,
    jumpTriggerCount: 0,
    porcupineTriggerCount: 0,
  });

  const resetToSummit = useCallback(
    (
      overrideMountain?: MountainConfig,
      overrideDiscipline?: GearConfig["discipline"],
      overrideRideStyle?: RideStyle,
      overrideSeed?: number,
    ) => {
      const cfg = overrideMountain ?? mountain;
      const disc = overrideDiscipline ?? gear.discipline;
      const style = overrideRideStyle ?? rideStyle;
      if (typeof overrideSeed === "number") {
        seedRef.current = overrideSeed;
      } else {
        seedRef.current = ((seedRef.current + Math.floor(Math.random() * 8000) + 137) % 999999) + 1000;
      }
      const freshWorld = generateMountainWorld(cfg, seedRef.current, style);
      simCtxRef.current = createSnowSimContext(freshWorld);
      const best = simStateRef.current.bestScore;
      const nextState = createInitialSnowState(cfg, disc, freshWorld, best, style);
      nextState.lastSpacePressCount = inputRef.current.spacePressCount;
      nextState.lastSpaceReleaseCount = inputRef.current.spaceReleaseCount;
      nextState.lastSnowballTriggerCount = inputRef.current.snowballTriggerCount;
      nextState.lastJumpTriggerCount = inputRef.current.jumpTriggerCount;
      nextState.lastPorcupineTriggerCount = inputRef.current.porcupineTriggerCount;
      nextState.lastCompletedRunId = simStateRef.current.lastCompletedRunId;
      processedRunIdRef.current = nextState.lastCompletedRunId;
      simStateRef.current = nextState;
      simTimeRef.current = 0;
      setWorldVersion((v) => v + 1);
      setHudState({ ...nextState });
    },
    [mountain, gear.discipline, rideStyle],
  );

  // Rebuild mountain world cleanly whenever course layout (Big Mountain/Chutes vs Arcade) or terrain sliders change
  const worldKey = `${rideStyle}|${mountain.preset}|${mountain.slopeDeg}|${mountain.mogulIntensity}|${mountain.treeDensity}|${mountain.jerryDensity}|${mountain.bearActivity}`;
  const prevWorldKeyRef = useRef(worldKey);
  useEffect(() => {
    if (prevWorldKeyRef.current !== worldKey) {
      prevWorldKeyRef.current = worldKey;
      const compSeed =
        gameMode === "comp" ? compTourSeedRef.current + currentRound * 7919 : undefined;
      resetToSummit(mountain, gear.discipline, rideStyle, compSeed);
    }
  }, [worldKey, mountain, gear.discipline, rideStyle, gameMode, currentRound, resetToSummit]);

  const handleSelectMountainPreset = useCallback(
    (id: MountainPresetId) => {
      const nextCfg = { ...MOUNTAIN_PRESETS[id].config };
      setMountain(nextCfg);
    },
    [],
  );

  const setPlayerName = useCallback((idx: number, name: string) => {
    setPlayerNames((prev) => {
      const next = [...prev];
      next[idx] = name;
      return next;
    });
  }, []);

  const handleStartFreeRide = useCallback(() => {
    setPanelsOpen(false);
    setGameMode("free");
    setScreen("playing");
    resetToSummit();
  }, [resetToSummit]);

  const handleStartComp = useCallback(() => {
    setPanelsOpen(false);
    const roster: CompPlayer[] = Array.from({ length: playerCount }, (_, idx) => ({
      id: idx,
      name: (playerNames[idx] || "").trim() || `Rider ${idx + 1}`,
      color: PLAYER_COLORS[idx % PLAYER_COLORS.length],
      discipline: gear.discipline,
      runs: [],
    }));
    const firstStage = COMP_STAGES[0];
    const firstCfg = { ...MOUNTAIN_PRESETS[firstStage.presetId].config };
    compTourSeedRef.current = Math.floor(Math.random() * 900000) + 1000;
    setMountain(firstCfg);
    setRideStyle(firstStage.rideStyle);
    setGameMode("comp");
    setPlayers(roster);
    setCurrentPlayerIdx(0);
    setCurrentRound(1);
    setLastRunResult(null);
    resetToSummit(firstCfg, gear.discipline, firstStage.rideStyle, compTourSeedRef.current + 1 * 7919);
    setScreen("ready");
  }, [playerCount, playerNames, gear.discipline, resetToSummit]);

  const handleDropInReady = useCallback(() => {
    if (gameMode === "comp") {
      resetToSummit(undefined, undefined, undefined, compTourSeedRef.current + currentRound * 7919);
    } else {
      resetToSummit();
    }
    setScreen("playing");
  }, [gameMode, currentRound, resetToSummit]);

  const handleAdvanceFromSummary = useCallback(() => {
    if (gameMode === "free") {
      resetToSummit();
      setScreen("playing");
      return;
    }
    const allDone = players.length > 0 && players.every((p) => p.runs.length >= RUNS_PER_PLAYER);
    if (allDone) {
      setScreen("podium");
      return;
    }
    const nextIdx = (currentPlayerIdx + 1) % players.length;
    const nextRound = nextIdx === 0 ? currentRound + 1 : currentRound;
    const stage = COMP_STAGES[(nextRound - 1) % COMP_STAGES.length];
    const roundCfg = { ...MOUNTAIN_PRESETS[stage.presetId].config };
    setMountain(roundCfg);
    setRideStyle(stage.rideStyle);
    setCurrentPlayerIdx(nextIdx);
    setCurrentRound(nextRound);
    resetToSummit(roundCfg, gear.discipline, stage.rideStyle, compTourSeedRef.current + nextRound * 7919);
    setScreen("ready");
  }, [gameMode, players, currentPlayerIdx, currentRound, gear.discipline, resetToSummit]);

  const handleRematch = useCallback(() => {
    const firstStage = COMP_STAGES[0];
    const firstCfg = { ...MOUNTAIN_PRESETS[firstStage.presetId].config };
    compTourSeedRef.current = Math.floor(Math.random() * 900000) + 1000;
    setMountain(firstCfg);
    setRideStyle(firstStage.rideStyle);
    setPlayers((prev) => prev.map((p) => ({ ...p, runs: [] })));
    setCurrentPlayerIdx(0);
    setCurrentRound(1);
    setLastRunResult(null);
    resetToSummit(firstCfg, gear.discipline, firstStage.rideStyle, compTourSeedRef.current + 1 * 7919);
    setScreen("ready");
  }, [gear.discipline, resetToSummit]);

  const handleOpenMenu = useCallback(() => {
    setPanelsOpen(false);
    setScreen("menu");
  }, []);

  const handleLaunchSnowball = useCallback(() => {
    inputRef.current.snowballTriggerCount += 1;
  }, []);

  const handleTriggerPorcupine = useCallback(() => {
    inputRef.current.porcupineTriggerCount += 1;
  }, []);

  const handleStartReplay = useCallback(
    (mode: ReplayMode = "highlights") => {
      if (mode === "full" && !fullReplayClip) return;
      if (mode === "highlights" && highlightClips.length === 0) return;
      setPanelsOpen(false);
      setReplayMode(mode);
      setReplayClipIdx(0);
      setReplayPaused(false);
      setReplayProgress(0);
      setReplayTimeSec(
        mode === "full"
          ? (fullReplayClip?.startTime ?? 0)
          : (highlightClips[0]?.startTime ?? 0),
      );
      setReplayInSlowMo(false);
      setReplayRunEpoch((e) => e + 1);
      setScreen("replay");
    },
    [highlightClips, fullReplayClip],
  );

  const handleSwitchReplayMode = useCallback(
    (mode: ReplayMode) => {
      if (mode === "full" && !fullReplayClip) return;
      if (mode === "highlights" && highlightClips.length === 0) return;
      setReplayMode(mode);
      setReplayPaused(false);
      setReplayProgress(0);
      setReplayInSlowMo(false);
      setReplayRunEpoch((e) => e + 1);
    },
    [highlightClips.length, fullReplayClip],
  );

  const handleExitReplay = useCallback(() => {
    simStateRef.current.phase = "finished";
    setReplayPaused(false);
    setScreen("run_summary");
  }, []);

  const handleSelectReplayClip = useCallback((idx: number) => {
    setReplayMode("highlights");
    setReplayClipIdx(idx);
    setReplayPaused(false);
    setReplayProgress(0);
    setReplayRunEpoch((e) => e + 1);
  }, []);

  const handlePrevReplayClip = useCallback(() => {
    if (replayMode === "full" && fullReplayClip) {
      const span = Math.max(0.5, fullReplayClip.endTime - fullReplayClip.startTime);
      const nextProg = Math.max(0, replayProgress - 5 / span);
      setReplaySeekProgress(nextProg);
      setReplaySeekNonce((n) => n + 1);
      setReplayProgress(nextProg);
      return;
    }
    if (highlightClips.length === 0) return;
    setReplayClipIdx((prev) => (prev - 1 + highlightClips.length) % highlightClips.length);
    setReplayPaused(false);
    setReplayProgress(0);
    setReplayRunEpoch((e) => e + 1);
  }, [replayMode, fullReplayClip, replayProgress, highlightClips.length]);

  const handleNextReplayClip = useCallback(() => {
    if (replayMode === "full" && fullReplayClip) {
      const span = Math.max(0.5, fullReplayClip.endTime - fullReplayClip.startTime);
      const nextProg = Math.min(0.995, replayProgress + 5 / span);
      setReplaySeekProgress(nextProg);
      setReplaySeekNonce((n) => n + 1);
      setReplayProgress(nextProg);
      return;
    }
    if (highlightClips.length === 0) return;
    setReplayClipIdx((prev) => (prev + 1) % highlightClips.length);
    setReplayPaused(false);
    setReplayProgress(0);
    setReplayRunEpoch((e) => e + 1);
  }, [replayMode, fullReplayClip, replayProgress, highlightClips.length]);

  const handleSeekReplay = useCallback((progress01: number) => {
    const p = Math.max(0, Math.min(1, progress01));
    setReplaySeekProgress(p);
    setReplaySeekNonce((n) => n + 1);
    setReplayProgress(p);
  }, []);

  const handleCycleReplaySpeed = useCallback(() => {
    const speeds = [0.5, 1, 1.5, 2];
    setReplaySpeed((prev) => speeds[(speeds.indexOf(prev) + 1) % speeds.length]);
  }, []);

  const handleToggleReplayCamera = useCallback(() => {
    setReplayCamera((prev) => (prev === "big_line" ? "chase" : "big_line"));
  }, []);

  const handleReplayTick = useCallback(
    (progress01: number, inSlowMo: boolean, currentTimeSec: number) => {
      setReplayProgress(progress01);
      setReplayInSlowMo(inSlowMo);
      setReplayTimeSec(currentTimeSec);
    },
    [],
  );

  // Detect completed run (Base Lift Caught or Base Lodge Finish)
  useEffect(() => {
    if (screen !== "playing") return;
    if (hudState.lastCompletedRunId <= processedRunIdRef.current) return;
    const completed = hudState.lastCompletedRun;
    if (!completed) return;

    processedRunIdRef.current = hudState.lastCompletedRunId;
    setHighlightClips(buildHighlightReel(simCtxRef.current, rideStyle));
    setFullReplayClip(buildFullReplayClip(simCtxRef.current));
    if (gameMode === "comp") {
      const activePlayer = players[currentPlayerIdx];
      if (!activePlayer) return;
      const runWithNum: RunScoreBreakdown = {
        ...completed,
        runNumber: activePlayer.runs.length + 1,
      };
      setPlayers((prev) =>
        prev.map((p, idx) =>
          idx === currentPlayerIdx ? { ...p, runs: [...p.runs, runWithNum] } : p,
        ),
      );
      setLastRunResult({
        playerName: activePlayer.name,
        playerColor: activePlayer.color,
        run: runWithNum,
      });
    } else {
      setLastRunResult({
        playerName: gear.discipline === "ski" ? "Alpine Skier" : "Snowboarder",
        playerColor: "#0284c7",
        run: completed,
      });
    }
    setScreen("run_summary");
  }, [screen, hudState.lastCompletedRunId, hudState.lastCompletedRun, gameMode, players, currentPlayerIdx, gear.discipline, rideStyle]);

  // Global keyboard controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      const code = e.code;
      const inp = inputRef.current;

      if (screen === "ready" && (code === "Enter" || code === "Space") && !e.repeat) {
        e.preventDefault();
        handleDropInReady();
        return;
      }
      if (screen === "run_summary" && (code === "Enter" || code === "Space") && !e.repeat) {
        e.preventDefault();
        handleAdvanceFromSummary();
        return;
      }
      if (screen === "replay" && !e.repeat) {
        if (code === "Escape" || code === "Enter") {
          e.preventDefault();
          handleExitReplay();
          return;
        }
        if (code === "Space") {
          e.preventDefault();
          setReplayPaused((p) => !p);
          return;
        }
        if (code === "ArrowRight") {
          e.preventDefault();
          handleNextReplayClip();
          return;
        }
        if (code === "ArrowLeft") {
          e.preventDefault();
          handlePrevReplayClip();
          return;
        }
        if (code === "KeyS") {
          e.preventDefault();
          if (replayMode === "full") {
            handleCycleReplaySpeed();
          } else {
            setReplaySlowMo((s) => !s);
          }
          return;
        }
        if (code === "KeyC") {
          e.preventDefault();
          handleToggleReplayCamera();
          return;
        }
        return;
      }
      if (code === "Escape" && panelsOpen && !e.repeat) {
        e.preventDefault();
        setPanelsOpen(false);
        return;
      }
      if (screen !== "playing" || panelsOpen) return;

      if (
        code === "Space" ||
        code === "ArrowLeft" ||
        code === "ArrowRight" ||
        code === "ArrowUp" ||
        code === "ArrowDown"
      ) {
        e.preventDefault();
        if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
          document.activeElement.blur();
        }
      }

      if (code === "ArrowLeft") inp.left = true;
      if (code === "ArrowRight") inp.right = true;
      if (code === "ArrowUp" || code === "KeyW") inp.up = true;
      if (code === "ArrowDown" || code === "KeyS") inp.down = true;
      if (code === "KeyG") inp.grabDown = true;

      if (code === "Space") {
        if (!e.repeat && !inp.spaceDown) {
          inp.spaceDown = true;
          inp.spacePressCount += 1;
          inp.spacePressTimeMs = performance.now();
        }
      }

      if (code === "KeyA" && !e.repeat) {
        inp.jumpTriggerCount += 1;
      }

      if ((code === "KeyF" || code === "KeyE" || code === "ShiftLeft" || code === "ShiftRight") && !e.repeat) {
        inp.snowballTriggerCount += 1;
      }

      if (code === "KeyP" && !e.repeat) {
        inp.porcupineTriggerCount += 1;
      }

      if (code === "KeyC" && !e.repeat) {
        setCameraMode((prev) => CAMERA_MODES[(CAMERA_MODES.indexOf(prev) + 1) % CAMERA_MODES.length]);
      }

      if (code === "KeyN" && !e.repeat) {
        resetToSummit();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const code = e.code;
      const inp = inputRef.current;
      if (code === "ArrowLeft") inp.left = false;
      if (code === "ArrowRight") inp.right = false;
      if (code === "ArrowUp" || code === "KeyW") inp.up = false;
      if (code === "ArrowDown" || code === "KeyS") inp.down = false;
      if (code === "KeyG") inp.grabDown = false;
      if (code === "Space") {
        if (inp.spaceDown) {
          inp.spaceDown = false;
          inp.spaceReleaseCount += 1;
          inp.spaceReleaseTimeMs = performance.now();
        }
      }
    };

    const onBlur = () => {
      const inp = inputRef.current;
      inp.left = false;
      inp.right = false;
      inp.up = false;
      inp.down = false;
      inp.spaceDown = false;
      inp.grabDown = false;
    };

    window.addEventListener("keydown", onKeyDown, { passive: false });
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [
    screen,
    panelsOpen,
    handleDropInReady,
    handleAdvanceFromSummary,
    resetToSummit,
    handleExitReplay,
    handleNextReplayClip,
    handlePrevReplayClip,
    replayMode,
    handleCycleReplaySpeed,
    handleToggleReplayCamera,
  ]);

  const simPaused = screen !== "playing" || panelsOpen;

  useEffect(() => {
    if (simPaused) {
      const inp = inputRef.current;
      inp.left = false;
      inp.right = false;
      inp.up = false;
      inp.down = false;
      inp.spaceDown = false;
      inp.grabDown = false;
    }
  }, [simPaused]);

  const activeReplayClip =
    screen === "replay"
      ? replayMode === "full"
        ? fullReplayClip
        : (highlightClips[replayClipIdx] ?? highlightClips[0] ?? null)
      : null;
  const replayActive = screen === "replay" && activeReplayClip !== null;
  const replayClipKey = activeReplayClip
    ? `${replayMode}-${activeReplayClip.id}-${replayClipIdx}-${replayRunEpoch}`
    : "";

  return (
    <div className="app-shell">
      <div className="canvas-layer">
        <SnowScene
          mountain={mountain}
          gear={gear}
          rideStyle={rideStyle}
          cameraMode={cameraMode}
          difficulty={difficulty}
          graphicsQuality={graphicsQuality}
          simPaused={simPaused}
          worldVersion={worldVersion}
          replayActive={replayActive}
          replayMode={replayMode}
          replayClip={activeReplayClip}
          replayClipKey={replayClipKey}
          replayPaused={replayPaused}
          replaySlowMo={replaySlowMo}
          replaySpeed={replaySpeed}
          replayCamera={replayCamera}
          replaySeekNonce={replaySeekNonce}
          replaySeekProgress={replaySeekProgress}
          onReplayTick={handleReplayTick}
          onReplayClipComplete={handleNextReplayClip}
          simTimeRef={simTimeRef}
          simStateRef={simStateRef}
          simCtxRef={simCtxRef}
          inputRef={inputRef}
          onHudSync={setHudState}
        />
      </div>

      {screen !== "menu" && screen !== "podium" && screen !== "replay" && (
        <HudOverlay
          mountain={mountain}
          setMountain={setMountain}
          onSelectMountainPreset={handleSelectMountainPreset}
          gear={gear}
          setGear={setGear}
          rideStyle={rideStyle}
          setRideStyle={setRideStyle}
          cameraMode={cameraMode}
          setCameraMode={setCameraMode}
          difficulty={difficulty}
          setDifficulty={setDifficulty}
          graphicsQuality={graphicsQuality}
          setGraphicsQuality={setGraphicsQuality}
          hudState={hudState}
          simStateRef={simStateRef}
          simCtxRef={simCtxRef}
          onResetToSummit={() => resetToSummit()}
          onLaunchSnowball={handleLaunchSnowball}
          onTriggerPorcupine={handleTriggerPorcupine}
          onOpenMenu={handleOpenMenu}
          panelsOpen={panelsOpen}
          setPanelsOpen={setPanelsOpen}
        />
      )}

      <MenuOverlays
        gameMode={gameMode}
        screen={screen}
        gear={gear}
        setGear={setGear}
        rideStyle={rideStyle}
        setRideStyle={setRideStyle}
        activePresetId={mountain.preset}
        onSelectPreset={handleSelectMountainPreset}
        difficulty={difficulty}
        setDifficulty={setDifficulty}
        graphicsQuality={graphicsQuality}
        setGraphicsQuality={setGraphicsQuality}
        playerCount={playerCount}
        setPlayerCount={setPlayerCount}
        playerNames={playerNames}
        setPlayerName={setPlayerName}
        players={players}
        currentPlayerIdx={currentPlayerIdx}
        currentRound={currentRound}
        lastRunResult={lastRunResult}
        highlightClips={highlightClips}
        fullReplayClip={fullReplayClip}
        replayMode={replayMode}
        replayClipIdx={replayClipIdx}
        replayPaused={replayPaused}
        replaySlowMo={replaySlowMo}
        replaySpeed={replaySpeed}
        replayCamera={replayCamera}
        replayProgress={replayProgress}
        replayTimeSec={replayTimeSec}
        replayInSlowMo={replayInSlowMo}
        onStartReplay={handleStartReplay}
        onSwitchReplayMode={handleSwitchReplayMode}
        onExitReplay={handleExitReplay}
        onSelectReplayClip={handleSelectReplayClip}
        onPrevReplayClip={handlePrevReplayClip}
        onNextReplayClip={handleNextReplayClip}
        onSeekReplay={handleSeekReplay}
        onToggleReplayPause={() => setReplayPaused((p) => !p)}
        onToggleReplaySlowMo={() => setReplaySlowMo((s) => !s)}
        onCycleReplaySpeed={handleCycleReplaySpeed}
        onToggleReplayCamera={handleToggleReplayCamera}
        onStartFreeRide={handleStartFreeRide}
        onStartComp={handleStartComp}
        onDropInReady={handleDropInReady}
        onAdvanceFromSummary={handleAdvanceFromSummary}
        onRematch={handleRematch}
        onOpenMenu={handleOpenMenu}
      />
    </div>
  );
}
