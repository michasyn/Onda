import { AmbientAudio } from './ambientAudio';
import {
  CELL_ACTIVE,
  CELL_BORDER,
  CELL_OPEN,
  GRID_HEIGHT,
  GRID_WIDTH,
  OndagamiGrid,
} from './grid';
import { FloatingJoystickInput, MovementIntent } from './input';
import { OndagamiRenderer } from './renderer';
import { getNextThemeId, THEMES } from './themes';
import {
  CapturedRegion,
  DrawSpeed,
  FireflyState,
  GameMode,
  GamePhase,
  GeometryMode,
  GridPoint,
  HudSnapshot,
  LevelSummary,
  LightParticle,
  OndaNode,
  ThemeId,
} from './types';

const TARGET_PERCENT = 75;
const ZEN_ROUND_COMPLETE_DURATION_SEC = 1.85;
const FADE_IDLE_DELAY_SEC = 0.6;
const FADE_SPEED_CELLS_PER_SEC = 14.5;
const SHIELD_DURATION_SEC = 2.0;
const RETURN_GLIDE_DURATION_SEC = 0.3;
const MAX_SPARKS = 4;
const SECOND_ONDA_START_LEVEL = 5;

const HIGHSCORE_STORAGE_KEY = 'ondagami_fluss_highscore_v1';
const PREFS_STORAGE_KEY = 'ondagami_prefs_v1';

interface LevelDifficulty {
  ondaCount: number;
  ondaMinSpeed: number;
  ondaMaxSpeed: number;
  ondaBaseSpan: number;
  ondaAmplitudeScale: number;
  ondaSwirlForce: number;
  fireflyCount: number;
  fireflySpeed: number;
  timeLimitSec: number;
}

function getLevelDifficulty(level: number, mode: GameMode): LevelDifficulty {
  if (mode === 'zen') {
    return {
      ondaCount: 1,
      ondaMinSpeed: 13,
      ondaMaxSpeed: 23,
      ondaBaseSpan: 22,
      ondaAmplitudeScale: 1.0,
      ondaSwirlForce: 3.8,
      fireflyCount: 2,
      fireflySpeed: 24,
      timeLimitSec: 0,
    };
  }

  const lv = Math.max(1, level);
  const ondaCount = lv >= SECOND_ONDA_START_LEVEL ? 2 : 1;
  const ondaMinSpeed = Math.min(36, 14 + (lv - 1) * 2.1);
  const ondaMaxSpeed = Math.min(54, 24 + (lv - 1) * 3.1);
  const ondaBaseSpan = Math.min(44, 22 + (lv - 1) * 2.6);
  const ondaAmplitudeScale = 1 + Math.min(0.62, (lv - 1) * 0.07);
  const ondaSwirlForce = Math.min(9.5, 4.0 + (lv - 1) * 0.55);

  // Fireflies gradually increase in count (2 -> 6) and speed across endless levels
  let fireflyCount = 2;
  if (lv >= 10) fireflyCount = 6;
  else if (lv >= 7) fireflyCount = 5;
  else if (lv >= 5) fireflyCount = 4;
  else if (lv >= 3) fireflyCount = 3;

  const fireflySpeed = Math.min(58, 24 + (lv - 1) * 2.6);

  // Generous yet tense countdown timer (with buffer when the 2nd Onda awakens at Level 5)
  const timeLimitSec =
    lv < SECOND_ONDA_START_LEVEL
      ? Math.max(64, 78 - lv * 3)
      : Math.max(58, 82 - (lv - (SECOND_ONDA_START_LEVEL - 1)) * 2);

  return {
    ondaCount,
    ondaMinSpeed,
    ondaMaxSpeed,
    ondaBaseSpan,
    ondaAmplitudeScale,
    ondaSwirlForce,
    fireflyCount,
    fireflySpeed,
    timeLimitSec,
  };
}

function getNextLevelHint(nextLevel: number): string | null {
  const cur = getLevelDifficulty(nextLevel - 1, 'fluss');
  const next = getLevelDifficulty(nextLevel, 'fluss');
  if (next.ondaCount > cur.ondaCount) {
    return `Ab Level ${nextLevel} schwebt eine zweite Onda durch das Feld!`;
  }
  if (next.fireflyCount > cur.fireflyCount) {
    return `Level ${nextLevel}: +1 Glühwürmchen (${next.fireflyCount}) & schnellere Strahlen`;
  }
  return `Level ${nextLevel}: Schnellere, weiter ausladende Strahlen`;
}

interface ReturnGlide {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  elapsed: number;
  duration: number;
}

interface StoredPrefs {
  mode?: GameMode;
  geometry?: GeometryMode;
  themeId?: ThemeId;
  muted?: boolean;
}

/**
 * Core deterministic Ondagami game engine.
 * Completely decoupled from React; emits throttled/state-change HUD snapshots via callback.
 */
export class OndagamiEngine {
  readonly grid: OndagamiGrid;
  readonly audio: AmbientAudio;
  readonly input: FloatingJoystickInput;
  private renderer: OndagamiRenderer;
  private onHudUpdate: (snapshot: HudSnapshot) => void;

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private timeSec = 0;

  // Game state & preferences
  private phase: GamePhase = 'title';
  private mode: GameMode = 'zen';
  private geometry: GeometryMode = 'classic90';
  private themeId: ThemeId = 'morgentau';
  private roundNumber = 1;
  private score = 0;
  private levelStartScore = 0;
  private levelAreaPoints = 0;
  private highScore = 0;
  private sparks = MAX_SPARKS;
  private roundBonus = 0;
  private lastCaptureLabel: string | null = null;
  private lastCaptureTimer = 0;

  // Fluss-Modus countdown & celebratory level summary
  private timeLimitSec = 75;
  private timeRemainingSec = 75;
  private levelSummary: LevelSummary | null = null;
  private fireworkAccum = 0;

  // Round completion bloom & calm intro mist crossfade
  private roundCompleteTimer = 0;
  private roundIntroMist = 0;
  private hudHidden = false;

  // Player marker & trail state
  private markerX = Math.floor(GRID_WIDTH / 2);
  private markerY = GRID_HEIGHT - 1;
  private moveAccumulator = 0;
  private isDrawing = false;
  private trail: GridPoint[] = [];
  /** All grid cells marked CELL_ACTIVE (includes diagonal watertight bridge cells) */
  private trailGridCells: GridPoint[] = [];
  private trailOrigin: GridPoint | null = null;
  private lastDrawDir: GridPoint = { x: 0, y: 0 };
  private lastBorderDir: GridPoint = { x: 1, y: 0 };
  private activeDrawSpeed: DrawSpeed = 'slow';

  // Verblassender Faden (fading thread)
  private idleDrawTimer = 0;
  private fadeProgress = 0;
  private fadeParticleAccum = 0;

  // Sanfte Berührung (shield & calm return glide)
  private shieldTimer = 0;
  private returnGlide: ReturnGlide | null = null;

  // Entities
  private regions: CapturedRegion[] = [];
  private ondas: OndaNode[][] = [];
  private fireflies: FireflyState[] = [];
  private particles: LightParticle[] = [];

  private hudSyncAccum = 0;

  constructor(
    canvas: HTMLCanvasElement,
    inputElement: HTMLElement,
    onHudUpdate: (snapshot: HudSnapshot) => void,
  ) {
    this.onHudUpdate = onHudUpdate;
    this.grid = new OndagamiGrid(GRID_WIDTH, GRID_HEIGHT);
    this.audio = new AmbientAudio();
    this.renderer = new OndagamiRenderer(canvas);
    this.input = new FloatingJoystickInput(() => {
      this.audio.unlock();
    });

    this.loadStoredState();
    this.audio.setTheme(this.themeId);
    this.input.setGeometry(this.geometry);
    this.input.attach(inputElement, canvas);

    this.initRoundEntities(true);
    this.emitHudSnapshot();

    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private loadStoredState(): void {
    try {
      const hs = localStorage.getItem(HIGHSCORE_STORAGE_KEY);
      if (hs) {
        const parsed = parseInt(hs, 10);
        if (!Number.isNaN(parsed) && parsed > 0) this.highScore = parsed;
      }
      const rawPrefs = localStorage.getItem(PREFS_STORAGE_KEY);
      if (rawPrefs) {
        const prefs = JSON.parse(rawPrefs) as StoredPrefs;
        if (prefs.mode === 'zen' || prefs.mode === 'fluss') this.mode = prefs.mode;
        if (prefs.geometry === 'classic90' || prefs.geometry === 'origami45') {
          this.geometry = prefs.geometry;
        }
        if (prefs.themeId && THEMES[prefs.themeId]) this.themeId = prefs.themeId;
        if (typeof prefs.muted === 'boolean') this.audio.setMuted(prefs.muted);
      }
    } catch {
      // Ignore storage errors in private browsing
    }
  }

  private savePrefs(): void {
    try {
      const prefs: StoredPrefs = {
        mode: this.mode,
        geometry: this.geometry,
        themeId: this.themeId,
        muted: this.audio.isMuted(),
      };
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage errors
    }
  }

  private saveHighScore(): void {
    try {
      localStorage.setItem(HIGHSCORE_STORAGE_KEY, String(this.highScore));
    } catch {
      // Ignore storage errors
    }
  }

  startLoop(): void {
    if (this.rafId !== null) return;
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.input.detach();
    this.audio.destroy();
  }

  resize(cssWidth: number, cssHeight: number): void {
    this.renderer.resize(cssWidth, cssHeight, this.regions, this.grid, THEMES[this.themeId]);
  }

  /** Start playing from the title screen (also unlocks mobile Web Audio) */
  startFromTitle(): void {
    this.audio.unlock();
    if (this.phase === 'title') {
      this.phase = 'playing';
      this.roundNumber = 1;
      this.score = 0;
      this.levelStartScore = 0;
      this.sparks = MAX_SPARKS;
      this.levelSummary = null;
      this.initRoundEntities(false);
      this.input.setEnabled(true);
      this.audio.playWelcome();
      this.emitHudSnapshot();
    }
  }

  pause(): void {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.input.setEnabled(false);
      this.audio.updateDrawingPad(false, 'slow', this.timeSec);
      this.emitHudSnapshot();
    }
  }

  resume(): void {
    this.audio.unlock();
    if (this.phase === 'paused') {
      this.phase = 'playing';
      this.input.setEnabled(true);
      this.emitHudSnapshot();
    }
  }

  restartGame(): void {
    this.audio.unlock();
    this.roundNumber = 1;
    this.score = 0;
    this.levelStartScore = 0;
    this.sparks = MAX_SPARKS;
    this.roundBonus = 0;
    this.levelSummary = null;
    this.phase = 'playing';
    this.hudHidden = false;
    this.initRoundEntities(false);
    this.input.setEnabled(true);
    this.emitHudSnapshot();
  }

  /** Retry the exact same level after countdown time runs out (restores pre-level score) */
  retryCurrentLevel(): void {
    this.audio.unlock();
    this.score = this.levelStartScore;
    this.roundBonus = 0;
    this.levelSummary = null;
    this.phase = 'playing';
    this.hudHidden = false;
    this.initRoundEntities(false);
    this.roundIntroMist = 0.65;
    this.input.setEnabled(true);
    this.emitHudSnapshot();
  }

  /** Tap-to-continue from Fluss-Modus celebration overlay into the next endless level */
  advanceToNextLevel(): void {
    if (this.phase !== 'round_complete') return;
    this.audio.unlock();
    this.themeId = getNextThemeId(this.themeId);
    this.audio.setTheme(this.themeId);
    this.roundNumber++;
    this.levelStartScore = this.score;
    this.roundBonus = 0;
    this.levelSummary = null;
    this.phase = 'playing';
    this.hudHidden = false;
    this.initRoundEntities(false);
    this.roundIntroMist = 1;
    this.savePrefs();
    this.audio.playWelcome();
    this.emitHudSnapshot();
  }

  playScoreTick(progress01: number): void {
    this.audio.playScoreTick(progress01);
  }

  playCelebrationGrandChord(isNewHighScore: boolean): void {
    this.audio.playCelebrationGrandChord(isNewHighScore);
  }

  setMode(mode: GameMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.roundNumber = 1;
    this.sparks = MAX_SPARKS;
    this.score = 0;
    this.levelStartScore = 0;
    this.roundBonus = 0;
    this.levelSummary = null;
    if (this.phase !== 'title') {
      this.phase = 'playing';
      this.hudHidden = false;
      this.initRoundEntities(false);
    } else {
      this.initRoundEntities(true);
    }
    this.savePrefs();
    this.emitHudSnapshot();
  }

  setGeometry(geometry: GeometryMode): void {
    if (this.geometry === geometry) return;
    this.geometry = geometry;
    this.input.setGeometry(geometry);
    this.savePrefs();
    this.emitHudSnapshot();
  }

  setTheme(themeId: ThemeId): void {
    if (!THEMES[themeId] || this.themeId === themeId) return;
    this.themeId = themeId;
    this.audio.setTheme(themeId);
    this.renderer.rebuildArtLayer(this.regions, this.grid, THEMES[themeId]);
    this.savePrefs();
    this.emitHudSnapshot();
  }

  toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.savePrefs();
    this.emitHudSnapshot();
  }

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      if (this.phase === 'playing') {
        this.pause();
      }
      this.audio.suspend();
    } else {
      this.audio.resume();
    }
  };

  private initRoundEntities(isTitle: boolean): void {
    this.grid.reset();
    this.regions = [];
    this.particles = [];
    this.renderer.clearArtLayer();

    const diff = getLevelDifficulty(this.roundNumber, this.mode);
    this.timeLimitSec = diff.timeLimitSec;
    this.timeRemainingSec = diff.timeLimitSec;
    this.levelAreaPoints = 0;
    this.levelSummary = null;
    this.fireworkAccum = 0;

    this.markerX = Math.floor(this.grid.width / 2);
    this.markerY = this.grid.height - 1;
    this.moveAccumulator = 0;
    this.isDrawing = false;
    this.trail = [];
    this.trailGridCells = [];
    this.trailOrigin = null;
    this.lastDrawDir = { x: 0, y: 0 };
    this.lastBorderDir = { x: 1, y: 0 };
    this.idleDrawTimer = 0;
    this.fadeProgress = 0;
    this.shieldTimer = 0;
    this.returnGlide = null;
    this.roundCompleteTimer = 0;
    this.hudHidden = false;
    this.lastCaptureLabel = null;
    this.lastCaptureTimer = 0;

    // Spawn 1 or 2+ Ondas scaled to the current level's span & velocity
    const cx = this.grid.width * 0.5;
    const cy = this.grid.height * 0.44;
    const initSpeed = (diff.ondaMinSpeed + diff.ondaMaxSpeed) * 0.46;
    const spanX = Math.min(28, diff.ondaBaseSpan * 0.78);
    const spanY = Math.min(18, diff.ondaBaseSpan * 0.45);

    this.ondas = [];
    if (diff.ondaCount === 1) {
      this.ondas.push([
        { x: cx - spanX, y: cy - spanY, vx: initSpeed * 0.76, vy: initSpeed * 0.56 },
        { x: cx, y: cy, vx: -initSpeed * 0.62, vy: initSpeed * 0.74 },
        { x: cx + spanX, y: cy + spanY, vx: initSpeed * 0.66, vy: -initSpeed * 0.68 },
      ]);
    } else {
      // Two distinct, counter-sweeping Ondas for higher levels (Level 5+)
      const cyTop = this.grid.height * 0.3;
      const cyBot = this.grid.height * 0.58;
      this.ondas.push([
        { x: cx - spanX * 0.85, y: cyTop - spanY * 0.6, vx: initSpeed * 0.78, vy: initSpeed * 0.52 },
        { x: cx - 6, y: cyTop, vx: -initSpeed * 0.58, vy: initSpeed * 0.72 },
        { x: cx + spanX * 0.85, y: cyTop + spanY * 0.6, vx: initSpeed * 0.65, vy: -initSpeed * 0.66 },
      ]);
      this.ondas.push([
        { x: cx + spanX * 0.85, y: cyBot - spanY * 0.6, vx: -initSpeed * 0.72, vy: -initSpeed * 0.58 },
        { x: cx + 6, y: cyBot, vx: initSpeed * 0.64, vy: -initSpeed * 0.68 },
        { x: cx - spanX * 0.85, y: cyBot + spanY * 0.6, vx: -initSpeed * 0.6, vy: initSpeed * 0.72 },
      ]);
    }

    // Spawn Fireflies evenly distributed along the upper contour (well clear of player at bottom center)
    const len = this.grid.contourLength;
    this.fireflies = [];
    const count = diff.fireflyCount;
    for (let i = 0; i < count; i++) {
      // Spread across top edge & upper sides (arc fractions ~0.04 .. 0.34 and 0.82 .. 0.96, staying far from ~0.58 bottom center)
      const frac = count === 2
        ? (i === 0 ? 0.08 : 0.13)
        : (0.04 + (i / Math.max(1, count - 1)) * 0.26);
      const startPos = len * frac;
      const pt = this.grid.sampleContour(startPos);
      const speedJitter = 1 + ((i % 3) - 1) * 0.06;
      this.fireflies.push({
        contourPos: startPos,
        direction: i % 2 === 0 ? 1 : -1,
        speed: diff.fireflySpeed * speedJitter,
        x: pt.x,
        y: pt.y,
        pulsePhase: (i / count) * Math.PI * 2,
      });
    }

    this.input.setEnabled(!isTitle);
  }

  private tick = (nowMs: number): void => {
    const rawDt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    if (this.phase !== 'paused') {
      this.timeSec += dt;
    }

    if (this.phase === 'title') {
      this.updateOndas(dt);
    } else if (this.phase === 'playing') {
      this.updatePlaying(dt, nowMs);
    } else if (this.phase === 'round_complete') {
      this.updateRoundComplete(dt);
    } else if (this.phase === 'game_over' || this.phase === 'time_up') {
      this.updateOndas(dt * 0.55);
      this.updateParticles(dt);
    }

    // Visual marker position (supports smooth calm glide back to origin on dissolve)
    let renderMarkerX = this.markerX;
    let renderMarkerY = this.markerY;
    if (this.returnGlide) {
      const t = Math.min(1, this.returnGlide.elapsed / this.returnGlide.duration);
      const eased = 1 - Math.pow(1 - t, 3);
      renderMarkerX = this.returnGlide.fromX + (this.returnGlide.toX - this.returnGlide.fromX) * eased;
      renderMarkerY = this.returnGlide.fromY + (this.returnGlide.toY - this.returnGlide.fromY) * eased;
    }

    const diff = getLevelDifficulty(this.roundNumber, this.mode);
    const roundBloomProgress =
      this.phase === 'round_complete'
        ? Math.min(1, this.roundCompleteTimer / ZEN_ROUND_COMPLETE_DURATION_SEC)
        : 0;

    this.renderer.render({
      grid: this.grid,
      theme: THEMES[this.themeId],
      nextTheme: THEMES[getNextThemeId(this.themeId)],
      regions: this.regions,
      ondas: this.ondas,
      ondaAmplitudeScale: diff.ondaAmplitudeScale,
      fireflies: this.fireflies,
      markerX: renderMarkerX,
      markerY: renderMarkerY,
      isDrawing: this.isDrawing,
      drawSpeed: this.activeDrawSpeed,
      trail: this.trail,
      trailOrigin: this.trailOrigin,
      fadeProgress: this.fadeProgress,
      shieldTimer: this.shieldTimer,
      particles: this.particles,
      joystick: this.input.getVisualState(),
      timeSec: this.timeSec,
      nowMs,
      roundBloomProgress,
      keepArtVisibleOnComplete: this.mode === 'fluss',
      roundIntroMist: this.roundIntroMist,
      isTitleScreen: this.phase === 'title',
    });

    this.rafId = requestAnimationFrame(this.tick);
  };

  private updatePlaying(dt: number, nowMs: number): void {
    const isOnBorder = !this.isDrawing;
    this.input.update(dt, isOnBorder);

    if (this.roundIntroMist > 0) {
      this.roundIntroMist = Math.max(0, this.roundIntroMist - dt * 1.85);
    }

    if (this.shieldTimer > 0) {
      this.shieldTimer = Math.max(0, this.shieldTimer - dt);
    }

    if (this.lastCaptureTimer > 0) {
      this.lastCaptureTimer -= dt;
      if (this.lastCaptureTimer <= 0) {
        this.lastCaptureLabel = null;
        this.emitHudSnapshot();
      }
    }

    // Fluss-Modus reverse-running countdown timer
    if (this.mode === 'fluss' && this.timeLimitSec > 0) {
      this.timeRemainingSec = Math.max(0, this.timeRemainingSec - dt);
      if (this.timeRemainingSec <= 0) {
        this.triggerTimeUp();
        return;
      }
    }

    // 1. Handle smooth return glide if active
    if (this.returnGlide) {
      this.returnGlide.elapsed += dt;
      if (this.returnGlide.elapsed >= this.returnGlide.duration) {
        this.markerX = this.returnGlide.toX;
        this.markerY = this.returnGlide.toY;
        this.returnGlide = null;
      }
    } else {
      // 2. Process Floating Joystick / Keyboard movement
      const intent = this.input.getIntent(nowMs);
      const moved = this.updatePlayerMovement(dt, intent, nowMs);

      // 3. Verblassender Faden (Fading Thread)
      this.updateFadingThread(dt, moved);
    }

    // 4. Update breathing ambient wind/pad audio
    const breathPhase = (this.timeSec * Math.PI * 2) / 4.6;
    this.audio.updateDrawingPad(this.isDrawing && !this.returnGlide, this.activeDrawSpeed, breathPhase);

    // 5. Update Onda wave(s) and check gentle touch against active trail
    this.updateOndas(dt);
    if (this.isDrawing && !this.returnGlide && this.shieldTimer <= 0) {
      if (this.checkOndasHitTrail()) {
        this.handleGentleCollision();
      }
    }

    // 6. Update counter-moving Fireflies and check gentle touch against marker
    this.updateFireflies(dt);
    if (!this.returnGlide && this.shieldTimer <= 0) {
      if (this.checkFireflyHitsMarker()) {
        this.handleGentleCollision();
      }
    }

    // 7. Update floating light particles
    this.updateParticles(dt);

    // Smooth ~12Hz HUD refresh for the reverse-running countdown bar in Fluss mode
    if (this.mode === 'fluss') {
      this.hudSyncAccum += dt;
      if (this.hudSyncAccum >= 0.08) {
        this.hudSyncAccum = 0;
        this.emitHudSnapshot();
      }
    }
  }

  private updatePlayerMovement(dt: number, intent: MovementIntent, nowMs: number): boolean {
    if (!intent.direction) {
      this.moveAccumulator = Math.min(this.moveAccumulator, 0.25);
      return false;
    }

    this.activeDrawSpeed = intent.speed;

    let baseSpeed: number;
    if (!this.isDrawing) {
      baseSpeed = 46; // Smooth, unhurried border glide
    } else {
      baseSpeed = intent.speed === 'slow' ? 29 : 54;
    }

    const isDiag = intent.direction.x !== 0 && intent.direction.y !== 0;
    const effectiveSpeed = isDiag ? baseSpeed / Math.SQRT2 : baseSpeed;

    this.moveAccumulator += effectiveSpeed * dt;
    // Cap steps per frame for crisp determinism
    const maxSteps = 4;
    let stepsTaken = 0;

    while (this.moveAccumulator >= 1 && stepsTaken < maxSteps) {
      const stepped = this.stepMarkerOnce(intent, nowMs);
      if (!stepped) {
        this.moveAccumulator = 0;
        break;
      }
      this.moveAccumulator -= 1;
      stepsTaken++;
      if (this.phase !== 'playing' || this.returnGlide) {
        this.moveAccumulator = 0;
        break;
      }
    }

    return stepsTaken > 0;
  }

  private stepMarkerOnce(intent: MovementIntent, nowMs: number): boolean {
    const dir = intent.direction;
    if (!dir) return false;

    const x = this.markerX;
    const y = this.markerY;
    const dx = dir.x;
    const dy = dir.y;
    const nx = x + dx;
    const ny = y + dy;
    const targetCell = this.grid.get(nx, ny);

    // =========================================================================
    // CASE 1: Currently on safe border (not drawing)
    // =========================================================================
    if (!this.isDrawing) {
      // 1a. Gliding directly onto another safe border cell
      if (targetCell === CELL_BORDER) {
        this.markerX = nx;
        this.markerY = ny;
        this.lastBorderDir = { x: dx, y: dy };
        return true;
      }

      // 1b. Launching into open space -> Kanten-Einrasten (Edge Snapping protection!)
      if (targetCell === CELL_OPEN) {
        const isPureDiagonal = dx !== 0 && dy !== 0;
        const hasClearDiagonalAngle =
          intent.source === 'keyboard' ||
          (Math.abs(intent.rawDx) >= 0.32 && Math.abs(intent.rawDy) >= 0.32);

        if (this.geometry === 'origami45' && (!isPureDiagonal || !hasClearDiagonalAngle)) {
          return this.tryBorderSlideAssist(intent);
        }

        if (intent.canLeaveBorder) {
          this.beginNewTrail(x, y, nx, ny, dx, dy);
          return true;
        }
        // Subtle drag below edge-launch threshold: assist sliding along border if possible
        return this.tryBorderSlideAssist(intent);
      }

      // 1c. Blocked by filled area or out-of-bounds -> Sanfte Ecken (Smooth Corner assist)
      return this.tryBorderCornerAssist(dx, dy, intent);
    }

    // =========================================================================
    // CASE 2: Actively drawing in open space
    // =========================================================================
    // In Origami 45° mode, strictly disallow horizontal or vertical drawing
    if (this.geometry === 'origami45' && (dx === 0 || dy === 0)) {
      return false;
    }

    // Rückwärts-Schutz: ignore accidental 180° reversal onto own active trail
    if (dx === -this.lastDrawDir.x && dy === -this.lastDrawDir.y) {
      return false;
    }

    // Never allow crossing our own open active trail
    if (targetCell === CELL_ACTIVE) {
      return false;
    }

    // Prevent instantly bouncing back to the exact origin cell after 1 step
    if (
      this.trail.length <= 1 &&
      this.trailOrigin &&
      nx === this.trailOrigin.x &&
      ny === this.trailOrigin.y
    ) {
      return false;
    }

    // 2a. Stepping deeper into open space
    if (targetCell === CELL_OPEN) {
      // Watertight 45° diagonal bridge check so 4-connected BFS can never leak across a diagonal line
      if (dx !== 0 && dy !== 0) {
        const b1x = x + dx;
        const b1y = y;
        const b2x = x;
        const b2y = y + dy;
        const b1 = this.grid.get(b1x, b1y);
        const b2 = this.grid.get(b2x, b2y);

        // If diagonal squeezes past an active trail corner, block self-crossing
        if (b1 === CELL_ACTIVE && b2 === CELL_ACTIVE) {
          return false;
        }
        // If diagonal grazes a border corner, close cleanly on that border!
        if (b1 === CELL_BORDER || b2 === CELL_BORDER) {
          const landX = b1 === CELL_BORDER ? b1x : b2x;
          const landY = b1 === CELL_BORDER ? b1y : b2y;
          this.finishTrailAtBorder(landX, landY, nowMs);
          return true;
        }
        // Add watertight bridge cell in grid (if open)
        if (b1 === CELL_OPEN) {
          this.grid.set(b1x, b1y, CELL_ACTIVE);
          this.trailGridCells.push({ x: b1x, y: b1y });
        } else if (b2 === CELL_OPEN) {
          this.grid.set(b2x, b2y, CELL_ACTIVE);
          this.trailGridCells.push({ x: b2x, y: b2y });
        }
      }

      this.grid.set(nx, ny, CELL_ACTIVE);
      this.trail.push({ x: nx, y: ny });
      this.trailGridCells.push({ x: nx, y: ny });
      this.markerX = nx;
      this.markerY = ny;
      this.lastDrawDir = { x: dx, y: dy };
      return true;
    }

    // 2b. Reached a safe border -> Close line & execute iterative BFS Flood-Fill!
    if (targetCell === CELL_BORDER) {
      // Watertight diagonal corner check right before closing
      if (dx !== 0 && dy !== 0) {
        const b1x = x + dx;
        const b1y = y;
        const b2x = x;
        const b2y = y + dy;
        if (this.grid.get(b1x, b1y) === CELL_OPEN && this.grid.get(b2x, b2y) === CELL_OPEN) {
          this.grid.set(b1x, b1y, CELL_ACTIVE);
          this.trailGridCells.push({ x: b1x, y: b1y });
        }
      }
      this.finishTrailAtBorder(nx, ny, nowMs);
      return true;
    }

    // 2c. Diagonal move grazing filled space while an adjacent orthogonal cell is CELL_BORDER
    if (dx !== 0 && dy !== 0) {
      if (this.grid.get(x + dx, y) === CELL_BORDER) {
        this.finishTrailAtBorder(x + dx, y, nowMs);
        return true;
      }
      if (this.grid.get(x, y + dy) === CELL_BORDER) {
        this.finishTrailAtBorder(x, y + dy, nowMs);
        return true;
      }
    }

    return false;
  }

  /**
   * When on a border and pulling lightly toward open space (below edge-launch threshold),
   * smoothly glide along the border in the secondary component of the player's drag.
   */
  private tryBorderSlideAssist(intent: MovementIntent): boolean {
    const x = this.markerX;
    const y = this.markerY;

    const candidates: GridPoint[] = [];
    if (Math.abs(intent.rawDx) > 0.25) {
      candidates.push({ x: intent.rawDx > 0 ? 1 : -1, y: 0 });
    }
    if (Math.abs(intent.rawDy) > 0.25) {
      candidates.push({ x: 0, y: intent.rawDy > 0 ? 1 : -1 });
    }

    for (const c of candidates) {
      if (this.grid.get(x + c.x, y + c.y) === CELL_BORDER) {
        this.markerX = x + c.x;
        this.markerY = y + c.y;
        this.lastBorderDir = c;
        return true;
      }
    }
    return false;
  }

  /**
   * Smooth corner snapping (Sanfte Ecken) and diagonal-border traversal when walking on CELL_BORDER.
   */
  private tryBorderCornerAssist(dx: number, dy: number, intent: MovementIntent): boolean {
    const x = this.markerX;
    const y = this.markerY;

    // 1. If pressing diagonally on a border, fall back to either valid orthogonal border step
    if (dx !== 0 && dy !== 0) {
      const preferXFirst = Math.abs(intent.rawDx) >= Math.abs(intent.rawDy);
      const first = preferXFirst ? { x: dx, y: 0 } : { x: 0, y: dy };
      const second = preferXFirst ? { x: 0, y: dy } : { x: dx, y: 0 };
      if (this.grid.get(x + first.x, y + first.y) === CELL_BORDER) {
        this.markerX = x + first.x;
        this.markerY = y + first.y;
        this.lastBorderDir = first;
        return true;
      }
      if (this.grid.get(x + second.x, y + second.y) === CELL_BORDER) {
        this.markerX = x + second.x;
        this.markerY = y + second.y;
        this.lastBorderDir = second;
        return true;
      }
    }

    // 2. If moving orthogonally along a sloped/origami border segment, allow 1-cell diagonal border follow
    if (dx !== 0 && dy === 0) {
      if (this.grid.get(x + dx, y - 1) === CELL_BORDER) {
        this.markerX = x + dx;
        this.markerY = y - 1;
        this.lastBorderDir = { x: dx, y: -1 };
        return true;
      }
      if (this.grid.get(x + dx, y + 1) === CELL_BORDER) {
        this.markerX = x + dx;
        this.markerY = y + 1;
        this.lastBorderDir = { x: dx, y: 1 };
        return true;
      }
    } else if (dy !== 0 && dx === 0) {
      if (this.grid.get(x - 1, y + dy) === CELL_BORDER) {
        this.markerX = x - 1;
        this.markerY = y + dy;
        this.lastBorderDir = { x: -1, y: dy };
        return true;
      }
      if (this.grid.get(x + 1, y + dy) === CELL_BORDER) {
        this.markerX = x + 1;
        this.markerY = y + dy;
        this.lastBorderDir = { x: 1, y: dy };
        return true;
      }
    }

    // 3. Look ahead 1..2 steps along lastBorderDir to snap cleanly around an upcoming corner
    const ldx = this.lastBorderDir.x;
    const ldy = this.lastBorderDir.y;
    if ((ldx !== 0 || ldy !== 0) && (ldx !== dx || ldy !== dy)) {
      if (this.grid.get(x + ldx, y + ldy) === CELL_BORDER) {
        // Check if within 2 cells ahead the desired direction becomes valid (border or open)
        for (let ahead = 1; ahead <= 2; ahead++) {
          const ax = x + ldx * ahead;
          const ay = y + ldy * ahead;
          if (this.grid.get(ax, ay) !== CELL_BORDER) break;
          const turnCell = this.grid.get(ax + dx, ay + dy);
          if (turnCell === CELL_BORDER || (turnCell === CELL_OPEN && intent.canLeaveBorder)) {
            this.markerX = x + ldx;
            this.markerY = y + ldy;
            return true;
          }
        }
      }
    }

    return false;
  }

  private beginNewTrail(
    originX: number,
    originY: number,
    nx: number,
    ny: number,
    dx: number,
    dy: number,
  ): void {
    this.isDrawing = true;
    this.trailOrigin = { x: originX, y: originY };
    this.trail = [{ x: nx, y: ny }];
    this.trailGridCells = [{ x: nx, y: ny }];
    this.idleDrawTimer = 0;
    this.fadeProgress = 0;

    // Watertight corner cell if launching diagonally from a border
    if (dx !== 0 && dy !== 0) {
      const b1x = originX + dx;
      const b1y = originY;
      const b2x = originX;
      const b2y = originY + dy;
      if (this.grid.get(b1x, b1y) === CELL_OPEN && this.grid.get(b2x, b2y) === CELL_OPEN) {
        this.grid.set(b1x, b1y, CELL_ACTIVE);
        this.trailGridCells.push({ x: b1x, y: b1y });
      }
    }

    this.grid.set(nx, ny, CELL_ACTIVE);
    this.markerX = nx;
    this.markerY = ny;
    this.lastDrawDir = { x: dx, y: dy };
  }

  private finishTrailAtBorder(landX: number, landY: number, nowMs: number): void {
    // Unified full-color watercolor capture (slow/fast capture distinction removed as requested)
    const strokeFillSpeed: DrawSpeed = 'slow';

    // Collect center seed point from every active Onda wave for multi-Onda iterative BFS
    const waveSeeds: GridPoint[] = [];
    for (let o = 0; o < this.ondas.length; o++) {
      const nodes = this.ondas[o];
      if (nodes.length >= 3) {
        waveSeeds.push({ x: nodes[1].x, y: nodes[1].y });
      }
    }

    const result = this.grid.closeTrailAndFill(
      this.trailGridCells,
      waveSeeds,
      strokeFillSpeed,
      nowMs,
    );

    // Clear trail state
    this.isDrawing = false;
    this.trail = [];
    this.trailGridCells = [];
    this.trailOrigin = null;
    this.idleDrawTimer = 0;
    this.fadeProgress = 0;

    // Place marker at landing cell (or nearest live border cell if landing corner got absorbed)
    if (this.grid.get(landX, landY) === CELL_BORDER) {
      this.markerX = landX;
      this.markerY = landY;
    } else {
      const snapped = this.grid.findNearestCell(landX, landY, CELL_BORDER, 20);
      if (snapped) {
        this.markerX = snapped.x;
        this.markerY = snapped.y;
      }
    }

    // Keep all Onda nodes smoothly inside the surviving open arena
    this.ensureOndasInsideOpen(result.openCentroid);

    // Re-project Fireflies seamlessly onto the new inner contour (away from marker)
    this.reprojectFireflies();

    if (result.region) {
      this.regions.push(result.region);
      const panNorm = ((result.region.centroidX / this.grid.width) - 0.5) * 1.1;
      this.audio.playCapture(Math.max(0.4, result.capturedPercent), 'slow', panNorm);

      // Emit delicate shimmering particles along the newly captured region centroid
      this.spawnParticles(
        result.region.centroidX,
        result.region.centroidY,
        Math.min(18, 6 + Math.round(result.capturedPercent * 0.8)),
        THEMES[this.themeId].markerHalo,
        12,
      );

      if (this.mode === 'fluss' && result.capturedPercent > 0.05) {
        // Unified area scoring scaled by level multiplier (big speed bonus follows at level end!)
        const levelMult = 1 + (this.roundNumber - 1) * 0.15;
        const gained = Math.max(5, Math.round(result.capturedPercent * 18 * levelMult));
        this.levelAreaPoints += gained;
        this.score += gained;
        if (this.score > this.highScore) {
          this.highScore = this.score;
          this.saveHighScore();
        }
        this.lastCaptureLabel = `+${gained}`;
        this.lastCaptureTimer = 1.15;
      }
    }

    // Check round completion (>= 75% claimed!)
    if (this.grid.claimedPercent >= TARGET_PERCENT) {
      this.triggerRoundComplete();
    } else {
      this.emitHudSnapshot();
    }
  }

  private updateFadingThread(dt: number, movedThisFrame: boolean): void {
    if (!this.isDrawing || this.trail.length === 0) return;

    if (movedThisFrame) {
      this.idleDrawTimer = 0;
      if (this.fadeProgress > 0) {
        this.fadeProgress = Math.max(0, this.fadeProgress - dt * 5.5);
      }
      return;
    }

    this.idleDrawTimer += dt;
    if (this.idleDrawTimer < FADE_IDLE_DELAY_SEC) return;

    this.fadeProgress += dt * FADE_SPEED_CELLS_PER_SEC;

    // Emit gentle luminous dust from the dissolving end of the fading thread
    this.fadeParticleAccum += dt * 18;
    while (this.fadeParticleAccum >= 1) {
      this.fadeParticleAccum -= 1;
      const idx = Math.min(this.trail.length - 1, Math.floor(this.fadeProgress));
      const p = this.trail[idx];
      if (p) {
        this.spawnParticles(p.x + 0.5, p.y + 0.5, 1, THEMES[this.themeId].markerHalo, 6);
      }
    }

    // When the fade reaches the marker, dissolve the trail calmly and glide back to origin
    if (this.fadeProgress >= this.trail.length) {
      this.dissolveActiveTrailToOrigin();
    }
  }

  private dissolveActiveTrailToOrigin(): void {
    const theme = THEMES[this.themeId];
    // Burst the remaining trail into drifting soft light particles
    const step = Math.max(1, Math.floor(this.trail.length / 26));
    for (let i = Math.floor(this.fadeProgress); i < this.trail.length; i += step) {
      const pt = this.trail[i];
      this.spawnParticles(pt.x + 0.5, pt.y + 0.5, 2, theme.trailSlow, 10);
    }

    this.grid.clearActiveTrail(this.trailGridCells);
    this.audio.playDissolve();

    const target = this.trailOrigin ?? this.grid.findNearestCell(this.markerX, this.markerY, CELL_BORDER, 30);
    const toX = target ? target.x : this.markerX;
    const toY = target ? target.y : this.markerY;

    this.returnGlide = {
      fromX: this.markerX,
      fromY: this.markerY,
      toX,
      toY,
      elapsed: 0,
      duration: RETURN_GLIDE_DURATION_SEC,
    };

    this.isDrawing = false;
    this.trail = [];
    this.trailGridCells = [];
    this.trailOrigin = null;
    this.idleDrawTimer = 0;
    this.fadeProgress = 0;
    this.moveAccumulator = 0;
  }

  /**
   * Sanfte Berührung: soft particle dissolve, calm glide to safe border,
   * and 2-second shimmering protective aura to prevent immediate secondary hits.
   */
  private handleGentleCollision(): void {
    const theme = THEMES[this.themeId];
    this.spawnParticles(this.markerX + 0.5, this.markerY + 0.5, 16, theme.markerHalo, 15);

    if (this.isDrawing) {
      this.dissolveActiveTrailToOrigin();
    } else {
      this.audio.playDissolve();
    }

    this.shieldTimer = SHIELD_DURATION_SEC;

    if (this.mode === 'fluss') {
      this.sparks = Math.max(0, this.sparks - 1);
      if (this.sparks <= 0) {
        this.phase = 'game_over';
        this.input.setEnabled(false);
        this.audio.updateDrawingPad(false, 'slow', this.timeSec);
      }
      this.emitHudSnapshot();
    }
  }

  private triggerTimeUp(): void {
    this.phase = 'time_up';
    this.input.setEnabled(false);
    this.audio.updateDrawingPad(false, 'slow', this.timeSec);
    this.audio.playTimeUp();

    if (this.isDrawing) {
      this.grid.clearActiveTrail(this.trailGridCells);
      this.isDrawing = false;
      this.trail = [];
      this.trailGridCells = [];
      this.trailOrigin = null;
    }

    this.emitHudSnapshot();
  }

  private triggerRoundComplete(): void {
    this.phase = 'round_complete';
    this.roundCompleteTimer = 0;
    this.fireworkAccum = 0;
    this.hudHidden = true;
    this.input.setEnabled(false);
    this.audio.updateDrawingPad(false, 'slow', this.timeSec);
    this.audio.playRoundComplete(this.mode === 'fluss');

    if (this.mode === 'fluss') {
      const levelMult = 1 + (this.roundNumber - 1) * 0.15;
      const extraPercent = Math.floor(Math.max(0, this.grid.claimedPercent - TARGET_PERCENT));
      const extraBonus = Math.round(extraPercent * 85 * levelMult);
      // Generous speed bonus: faster captures leave more countdown time -> dramatically higher points!
      const timeBonus = Math.round(this.timeRemainingSec * 50 * levelMult);
      this.roundBonus = timeBonus + extraBonus;

      const prevHighScore = this.highScore;
      const newTotal = this.score + this.roundBonus;
      const isNewHighScore = newTotal > prevHighScore && newTotal > 0;
      this.score = newTotal;
      if (this.score > this.highScore) {
        this.highScore = this.score;
        this.saveHighScore();
      }

      const timeRatio = this.timeLimitSec > 0 ? this.timeRemainingSec / this.timeLimitSec : 0;
      const speedTier: LevelSummary['speedTier'] =
        timeRatio >= 0.5 ? 'blitz' : timeRatio >= 0.25 ? 'flink' : 'ruhig';

      this.levelSummary = {
        level: this.roundNumber,
        themeName: THEMES[this.themeId].name,
        claimedPercent: this.grid.claimedPercent,
        extraPercent,
        timeRemainingSec: this.timeRemainingSec,
        timeLimitSec: this.timeLimitSec,
        areaPoints: this.levelAreaPoints,
        timeBonus,
        extraBonus,
        levelTotal: this.levelAreaPoints + timeBonus + extraBonus,
        scoreBeforeLevel: this.levelStartScore,
        newTotalScore: newTotal,
        isNewHighScore,
        speedTier,
        nextLevelHint: getNextLevelHint(this.roundNumber + 1),
      };

      // Initial celebratory confetti burst across the finished watercolor artwork
      this.launchCelebrationBurst();
      this.launchCelebrationBurst();
    } else {
      this.roundBonus = 0;
      this.levelSummary = null;
    }

    this.emitHudSnapshot();
  }

  private launchCelebrationBurst(): void {
    const palette = THEMES[this.themeId].slowWashes;
    const bx = 18 + Math.random() * (this.grid.width - 36);
    const by = 22 + Math.random() * (this.grid.height * 0.62);
    const colA = palette[Math.floor(Math.random() * palette.length)];
    const colB = '#FFF6D1';
    this.spawnParticles(bx, by, 14, colA, 22);
    this.spawnParticles(bx, by, 7, colB, 16);
  }

  private updateRoundComplete(dt: number): void {
    this.roundCompleteTimer += dt;
    this.updateOndas(dt * 0.35);
    this.updateParticles(dt);

    if (this.mode === 'fluss') {
      // Keep celebratory colorful light bursts sparkling behind the Tamtam score card until tap
      this.fireworkAccum += dt;
      if (this.fireworkAccum >= 0.55) {
        this.fireworkAccum = 0;
        this.launchCelebrationBurst();
      }
      return;
    }

    // Zen mode: serene automatic crossfade after the 1.85s lotus bloom
    if (this.roundCompleteTimer >= ZEN_ROUND_COMPLETE_DURATION_SEC) {
      this.themeId = getNextThemeId(this.themeId);
      this.audio.setTheme(this.themeId);
      this.roundNumber++;
      this.roundBonus = 0;
      this.phase = 'playing';
      this.initRoundEntities(false);
      this.roundIntroMist = 1;
      this.savePrefs();
      this.emitHudSnapshot();
    }
  }

  private updateOndas(dt: number): void {
    const diff = getLevelDifficulty(this.roundNumber, this.mode);
    const openRatio = Math.max(0.18, this.grid.openCount / this.grid.totalInterior);
    const scale = Math.sqrt(openRatio);
    const targetSpan = Math.max(11, diff.ondaBaseSpan * scale);

    for (let o = 0; o < this.ondas.length; o++) {
      const nodes = this.ondas[o];
      if (nodes.length < 3) continue;

      const speedScale = o === 0 ? 1.0 : 0.92;
      const minSpeed = diff.ondaMinSpeed * speedScale;
      const maxSpeed = diff.ondaMaxSpeed * speedScale;

      // Breathing spring tension between adjacent Onda nodes (wider spread in higher levels!)
      const breath = 0.5 + 0.5 * Math.sin((this.timeSec * Math.PI * 2) / 4.6 + o * 1.65);
      const restLen = targetSpan * (0.86 + 0.3 * breath);

      for (let i = 0; i < 2; i++) {
        const a = nodes[i];
        const b = nodes[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        const diffDist = dist - restLen;
        const k = 1.45;
        const fx = (dx / dist) * diffDist * k;
        const fy = (dy / dist) * diffDist * k;
        a.vx += fx * dt;
        a.vy += fy * dt;
        b.vx -= fx * dt;
        b.vy -= fy * dt;
      }

      // Organic aquatic swirl so each Onda sweeps unpredictably across the open arena
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const swirlAngle = this.timeSec * (0.68 + i * 0.19 + o * 0.27) + i * 2.1 + o * 3.1;
        n.vx += Math.cos(swirlAngle) * diff.ondaSwirlForce * dt;
        n.vy += Math.sin(swirlAngle * 0.9) * diff.ondaSwirlForce * dt;

        // Clamp speed to level-appropriate range
        const spd = Math.hypot(n.vx, n.vy) || 1;
        if (spd < minSpeed) {
          n.vx = (n.vx / spd) * minSpeed;
          n.vy = (n.vy / spd) * minSpeed;
        } else if (spd > maxSpeed) {
          n.vx = (n.vx / spd) * maxSpeed;
          n.vy = (n.vy / spd) * maxSpeed;
        }

        // Advance with axis-separated bounce checks against solid boundaries
        const nx = n.x + n.vx * dt;
        const ny = n.y + n.vy * dt;

        const gx = Math.round(nx);
        const gy = Math.round(ny);
        const curGx = Math.round(n.x);
        const curGy = Math.round(n.y);

        const cellX = this.grid.get(gx, curGy);
        const cellY = this.grid.get(curGx, gy);
        const cellXY = this.grid.get(gx, gy);

        const passable = (c: number) => c === CELL_OPEN || c === CELL_ACTIVE;

        if (passable(cellXY)) {
          n.x = nx;
          n.y = ny;
        } else {
          if (passable(cellX)) {
            n.x = nx;
            n.vy = -n.vy;
          } else if (passable(cellY)) {
            n.y = ny;
            n.vx = -n.vx;
          } else {
            n.vx = -n.vx;
            n.vy = -n.vy;
          }
        }

        // Safety clamp inside interior bounds
        n.x = Math.max(1.5, Math.min(this.grid.width - 2.5, n.x));
        n.y = Math.max(1.5, Math.min(this.grid.height - 2.5, n.y));
      }
    }
  }

  private ensureOndasInsideOpen(openCentroid: GridPoint): void {
    const theme = THEMES[this.themeId];
    for (let o = 0; o < this.ondas.length; o++) {
      const nodes = this.ondas[o];
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (this.grid.get(Math.round(n.x), Math.round(n.y)) !== CELL_OPEN) {
          const nearest = this.grid.findNearestCell(n.x, n.y, CELL_OPEN, 30);
          if (nearest) {
            n.x = nearest.x + 0.5;
            n.y = nearest.y + 0.5;
          } else {
            n.x = openCentroid.x;
            n.y = openCentroid.y;
          }
          if (i === 1) {
            this.spawnParticles(n.x, n.y, 10, theme.ondaColors[0], 14);
          }
        }
      }
    }
  }

  private checkOndasHitTrail(): boolean {
    const samples = 15;
    for (let o = 0; o < this.ondas.length; o++) {
      const nodes = this.ondas[o];
      if (nodes.length < 3) continue;
      const p0 = nodes[0];
      const p1 = nodes[1];
      const p2 = nodes[2];

      for (let i = 0; i <= samples; i++) {
        const u = i / samples;
        const inv = 1 - u;
        const sx = inv * inv * p0.x + 2 * inv * u * p1.x + u * u * p2.x;
        const sy = inv * inv * p0.y + 2 * inv * u * p1.y + u * u * p2.y;
        const gx = Math.round(sx);
        const gy = Math.round(sy);

        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            if (this.grid.get(gx + ox, gy + oy) === CELL_ACTIVE) {
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  private updateFireflies(dt: number): void {
    const len = this.grid.contourLength;
    if (len < 4) return;

    for (let i = 0; i < this.fireflies.length; i++) {
      const f = this.fireflies[i];
      f.contourPos = ((f.contourPos + f.direction * f.speed * dt) % len + len) % len;
      const pt = this.grid.sampleContour(f.contourPos);
      f.x = pt.x;
      f.y = pt.y;
    }
  }

  private reprojectFireflies(): void {
    const len = this.grid.contourLength;
    if (len < 4) return;

    const markerContourArc = this.grid.projectOntoContour(this.markerX + 0.5, this.markerY + 0.5);
    const safeMinOffset = Math.min(28, len * 0.16);

    for (let i = 0; i < this.fireflies.length; i++) {
      const f = this.fireflies[i];
      let proj = this.grid.projectOntoContour(f.x, f.y);

      // Ensure a firefly never teleports right onto the player marker after a region capture
      let distAlongLoop = Math.abs(proj - markerContourArc);
      distAlongLoop = Math.min(distAlongLoop, len - distAlongLoop);
      if (distAlongLoop < safeMinOffset) {
        const dirSign = i % 2 === 0 ? 1 : -1;
        proj = (markerContourArc + dirSign * (safeMinOffset + i * 3) + len) % len;
      }

      f.contourPos = proj;
      const pt = this.grid.sampleContour(proj);
      f.x = pt.x;
      f.y = pt.y;
    }
  }

  private checkFireflyHitsMarker(): boolean {
    const mx = this.markerX + 0.5;
    const my = this.markerY + 0.5;
    const hitDistSq = 1.65 * 1.65;

    for (let i = 0; i < this.fireflies.length; i++) {
      const f = this.fireflies[i];
      const dx = f.x - mx;
      const dy = f.y - my;
      if (dx * dx + dy * dy <= hitDistSq) {
        return true;
      }
    }
    return false;
  }

  private spawnParticles(x: number, y: number, count: number, color: string, speed: number): void {
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 220) {
        this.particles.shift();
      }
      const angle = Math.random() * Math.PI * 2;
      const spd = (0.25 + Math.random() * 0.75) * speed;
      const maxLife = 0.6 + Math.random() * 0.75;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 2.2, // Gentle upward float
        life: maxLife,
        maxLife,
        size: 1.5 + Math.random() * 2.4,
        color,
      });
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 1 - Math.min(1, dt * 2.4);
      p.vy *= 1 - Math.min(1, dt * 2.4);
    }
  }

  private emitHudSnapshot(): void {
    this.onHudUpdate({
      phase: this.phase,
      mode: this.mode,
      geometry: this.geometry,
      themeId: this.themeId,
      themeName: THEMES[this.themeId].name,
      roundNumber: this.roundNumber,
      claimedPercent: this.grid.claimedPercent,
      targetPercent: TARGET_PERCENT,
      score: this.score,
      highScore: this.highScore,
      sparks: this.sparks,
      maxSparks: MAX_SPARKS,
      muted: this.audio.isMuted(),
      hudHidden: this.hudHidden,
      roundBonus: this.roundBonus,
      lastCaptureLabel: this.lastCaptureLabel,
      timeRemainingSec: this.timeRemainingSec,
      timeLimitSec: this.timeLimitSec,
      ondaCount: this.ondas.length,
      fireflyCount: this.fireflies.length,
      levelSummary: this.levelSummary,
    });
  }
}
