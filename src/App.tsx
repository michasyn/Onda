import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, TimerOff } from 'lucide-react';
import { LevelCelebrationOverlay } from './components/LevelCelebrationOverlay';
import { MinimalHud } from './components/MinimalHud';
import { SettingsDrawer } from './components/SettingsDrawer';
import { StartOverlay } from './components/StartOverlay';
import { OndagamiEngine } from './game/engine';
import { GRID_HEIGHT, GRID_WIDTH } from './game/grid';
import { THEMES } from './game/themes';
import { GameMode, GeometryMode, HudSnapshot, ThemeId } from './game/types';

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  mode: 'zen',
  geometry: 'classic90',
  themeId: 'morgentau',
  themeName: THEMES.morgentau.name,
  roundNumber: 1,
  claimedPercent: 0,
  targetPercent: 75,
  score: 0,
  highScore: 0,
  sparks: 4,
  maxSparks: 4,
  muted: false,
  hudHidden: false,
  roundBonus: 0,
  lastCaptureLabel: null,
  timeRemainingSec: 75,
  timeLimitSec: 75,
  ondaCount: 1,
  fireflyCount: 2,
  levelSummary: null,
};

export default function App() {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const apertureRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<OndagamiEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const theme = THEMES[hud.themeId];

  // Mount engine cleanly once and keep canvas sized sharply to the 2:3 Passepartout aperture
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    const aperture = apertureRef.current;
    if (!canvas || !stage || !aperture) return;

    const engine = new OndagamiEngine(canvas, stage, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    const fitCanvas = () => {
      const rect = aperture.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;

      // Preserve exact grid aspect ratio (120 x 180 = 2:3) so grid cells remain crisp squares
      const targetRatio = GRID_WIDTH / GRID_HEIGHT;
      let width = rect.width;
      let height = width / targetRatio;

      if (height > rect.height) {
        height = rect.height;
        width = height * targetRatio;
      }

      engine.resize(Math.floor(width), Math.floor(height));
    };

    fitCanvas();
    engine.startLoop();

    const observer = new ResizeObserver(() => {
      fitCanvas();
    });
    observer.observe(aperture);

    return () => {
      observer.disconnect();
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  const handleStart = useCallback(() => {
    engineRef.current?.startFromTitle();
  }, []);

  const handleOpenSettings = useCallback(() => {
    engineRef.current?.pause();
    setSettingsOpen(true);
  }, []);

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false);
    engineRef.current?.resume();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (settingsOpen) {
          handleCloseSettings();
        } else if (hud.phase === 'playing') {
          handleOpenSettings();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen, hud.phase, handleOpenSettings, handleCloseSettings]);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleSetMode = useCallback((mode: GameMode) => {
    engineRef.current?.setMode(mode);
  }, []);

  const handleSetGeometry = useCallback((geometry: GeometryMode) => {
    engineRef.current?.setGeometry(geometry);
  }, []);

  const handleSetTheme = useCallback((themeId: ThemeId) => {
    engineRef.current?.setTheme(themeId);
  }, []);

  const handleRestart = useCallback(() => {
    engineRef.current?.restartGame();
  }, []);

  const handleRetryLevel = useCallback(() => {
    engineRef.current?.retryCurrentLevel();
  }, []);

  const handleNextLevel = useCallback(() => {
    engineRef.current?.advanceToNextLevel();
  }, []);

  const handleScoreTick = useCallback((progress01: number) => {
    engineRef.current?.playScoreTick(progress01);
  }, []);

  const handleGrandTotalReached = useCallback((isNewHighScore: boolean) => {
    engineRef.current?.playCelebrationGrandChord(isNewHighScore);
  }, []);

  return (
    <main
      className="w-full h-[100dvh] flex items-center justify-center overflow-hidden transition-colors duration-700"
      style={{
        background: `radial-gradient(circle at 50% 30%, ${theme.outerBackdropAccent} 0%, ${theme.outerBackdrop} 100%)`,
      }}
    >
      {/* Smartphone Portrait Frame — fullscreen on mobile, centered 9:19.5 frame on PC/Tablet */}
      <div
        ref={stageRef}
        className="relative w-full h-full sm:w-[min(92vw,430px)] sm:h-[min(94dvh,900px)] sm:aspect-[9/19.5] sm:rounded-[30px] flex flex-col overflow-hidden transition-colors duration-700"
        style={{
          backgroundColor: theme.passepartoutBg,
          boxShadow: theme.isDark
            ? '0 24px 72px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(255, 255, 255, 0.08)'
            : '0 24px 64px rgba(28, 36, 30, 0.14), 0 0 0 1px rgba(39, 58, 46, 0.09)',
          paddingTop: 'max(14px, env(safe-area-inset-top))',
          paddingBottom: 'max(18px, env(safe-area-inset-bottom))',
          paddingLeft: 'max(18px, env(safe-area-inset-left))',
          paddingRight: 'max(18px, env(safe-area-inset-right))',
        }}
      >
        {/* Minimalist HUD sits calmly in the top Passepartout band */}
        <MinimalHud
          hud={hud}
          theme={theme}
          onToggleMute={handleToggleMute}
          onOpenSettings={handleOpenSettings}
        />

        {/* Passepartout Aperture framing the 2D Canvas playfield */}
        <div
          ref={apertureRef}
          className="relative flex-1 min-h-0 w-full flex items-center justify-center mt-1.5"
        >
          <div
            className="relative rounded-[14px] overflow-hidden"
            style={{
              boxShadow: theme.isDark
                ? 'inset 0 0 0 1px rgba(255, 255, 255, 0.1), 0 8px 28px rgba(0, 0, 0, 0.35)'
                : 'inset 0 0 0 1px rgba(39, 58, 46, 0.14), 0 8px 26px rgba(30, 42, 34, 0.12)',
            }}
          >
            <canvas
              ref={canvasRef}
              className="block touch-none"
              aria-label="Ondagami Spielfeld"
            />
          </div>
        </div>

        {/* Quiet start overlay floating above the live undulating Onda */}
        <StartOverlay
          visible={hud.phase === 'title'}
          theme={theme}
          onStart={handleStart}
          onOpenSettings={handleOpenSettings}
        />

        {/* Calm pause indicator when returning from another tab (if settings drawer isn't open) */}
        {hud.phase === 'paused' && !settingsOpen && (
          <div
            data-ui-interactive="true"
            onClick={() => engineRef.current?.resume()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                engineRef.current?.resume();
              }
            }}
            className="absolute inset-0 z-20 flex flex-col items-center justify-center backdrop-blur-[3px] cursor-pointer"
            style={{ backgroundColor: 'rgba(10, 14, 16, 0.28)' }}
          >
            <span className="font-display text-[32px] tracking-[0.16em] text-[#F8F6F0]">
              Pause
            </span>
            <span className="mt-2 text-[13px] tracking-wide text-[#F8F6F0]/80">
              Tippen zum Weiterspielen
            </span>
          </div>
        )}

        {/* Festive Fluss-Modus level-complete score tally ("großes Tamtam") */}
        {hud.phase === 'round_complete' &&
          hud.mode === 'fluss' &&
          hud.levelSummary &&
          !settingsOpen && (
            <LevelCelebrationOverlay
              summary={hud.levelSummary}
              theme={theme}
              onNextLevel={handleNextLevel}
              onScoreTick={handleScoreTick}
              onGrandTotalReached={handleGrandTotalReached}
            />
          )}

        {/* Fluss-Modus Time-Up overlay: retry exact same level */}
        {hud.phase === 'time_up' && !settingsOpen && (
          <div
            data-ui-interactive="true"
            className="absolute inset-0 z-20 flex flex-col items-center justify-center px-8 text-center backdrop-blur-[6px]"
            style={{ backgroundColor: 'rgba(10, 14, 18, 0.56)' }}
          >
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center mb-3"
              style={{
                backgroundColor: 'rgba(224, 83, 79, 0.18)',
                color: '#F59E9A',
              }}
            >
              <TimerOff className="w-6 h-6" strokeWidth={1.8} />
            </div>
            <h2 className="font-display text-[32px] font-medium tracking-[0.08em] text-[#F8F6F0]">
              Zeit abgelaufen
            </h2>
            <p className="mt-1.5 text-[13px] text-[#F8F6F0]/75">
              Level {hud.roundNumber} · {Math.floor(hud.claimedPercent)}% von {hud.targetPercent}% erreicht
            </p>
            <button
              type="button"
              onClick={handleRetryLevel}
              className="mt-7 py-3.5 px-7 rounded-xl text-[13.5px] font-semibold inline-flex items-center gap-2 transition-opacity hover:opacity-90 whitespace-nowrap cursor-pointer"
              style={{
                backgroundColor: theme.hudAccent,
                color: '#FAF8F3',
              }}
            >
              <RotateCcw className="w-4 h-4" strokeWidth={2} />
              <span>Level {hud.roundNumber} neu starten</span>
            </button>
          </div>
        )}

        {/* Calm Fluss-Modus end-of-flow summary */}
        {hud.phase === 'game_over' && !settingsOpen && (
          <div
            data-ui-interactive="true"
            className="absolute inset-0 z-20 flex flex-col items-center justify-center px-8 text-center backdrop-blur-[6px]"
            style={{ backgroundColor: 'rgba(10, 14, 16, 0.42)' }}
          >
            <h2 className="font-display text-[34px] font-medium tracking-[0.12em] text-[#F8F6F0]">
              Stille
            </h2>
            <p className="mt-2 text-[13px] text-[#F8F6F0]/75">
              Level {hud.roundNumber} · {hud.themeName}
            </p>
            <div className="mt-6 flex items-center gap-6 text-[#F8F6F0]">
              <div>
                <div className="text-[11px] text-[#F8F6F0]/60">Punkte</div>
                <div className="text-[24px] font-medium tabular-nums">
                  {hud.score.toLocaleString('de-DE')}
                </div>
              </div>
              <div className="w-[1px] h-8 bg-[#F8F6F0]/20" />
              <div>
                <div className="text-[11px] text-[#F8F6F0]/60">Bestleistung</div>
                <div className="text-[24px] font-medium tabular-nums">
                  {hud.highScore.toLocaleString('de-DE')}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRestart}
              className="mt-8 py-3 px-7 rounded-xl text-[13px] font-medium transition-opacity hover:opacity-90 whitespace-nowrap cursor-pointer"
              style={{
                backgroundColor: theme.hudAccent,
                color: '#FAF8F3',
              }}
            >
              Neu beginnen
            </button>
          </div>
        )}

        {/* Semi-transparent bottom Settings Drawer */}
        <SettingsDrawer
          open={settingsOpen}
          hud={hud}
          theme={theme}
          onClose={handleCloseSettings}
          onSetMode={handleSetMode}
          onSetGeometry={handleSetGeometry}
          onSetTheme={handleSetTheme}
          onRestart={handleRestart}
        />
      </div>
    </main>
  );
}
