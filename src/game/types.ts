export type GameMode = 'zen' | 'fluss';
export type GeometryMode = 'classic90' | 'origami45';
export type GamePhase =
  | 'title'
  | 'playing'
  | 'paused'
  | 'round_complete'
  | 'time_up'
  | 'game_over';
export type DrawSpeed = 'slow' | 'fast';
export type ThemeId = 'morgentau' | 'abendhimmel' | 'tiefsee' | 'nachtgarten';

export interface GridPoint {
  x: number;
  y: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface ThemePalette {
  id: ThemeId;
  name: string;
  subtitle: string;
  isDark: boolean;
  /** Desktop/tablet ambient backdrop behind the centered phone frame */
  outerBackdrop: string;
  outerBackdropAccent: string;
  /** Passepartout mat framing the playfield */
  passepartoutBg: string;
  passepartoutBorder: string;
  /** UI text & icon tokens matching the Passepartout mat */
  hudText: string;
  hudMuted: string;
  hudAccent: string;
  hudTrack: string;
  /** Open arena background (unclaimed paper/water void) */
  arenaBgTop: string;
  arenaBgBottom: string;
  /** Crisp inner contour line around open arena */
  borderStroke: string;
  borderGlow: string;
  /** Watercolor pigments for rich luminous captures */
  slowWashes: string[];
  /** Secondary softer watercolor pigments */
  fastWashes: string[];
  /** Subtle wet-edge ink tint around painted regions */
  washEdgeTint: string;
  /** Living Onda aurora ribbon gradient stops */
  ondaColors: [string, string, string, string];
  ondaBlendMode: GlobalCompositeOperation;
  /** Active line & player marker */
  markerCore: string;
  markerHalo: string;
  trailSlow: string;
  trailFast: string;
  /** Warm fireflies gliding along inner contour */
  fireflyCore: string;
  fireflyGlow: string;
  /** Floating joystick anchor ring */
  joystickRing: string;
  /** Swatch preview for settings drawer */
  swatchGradient: string;
}

export interface CapturedRegion {
  id: number;
  cells: Int32Array;
  /** Razor-sharp vector boundary loops (with 45° staircases simplified to straight diagonals) */
  polygons: GridPoint[][];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  centroidX: number;
  centroidY: number;
  fillSpeed: DrawSpeed;
  colorIndex: number;
  createdAt: number;
  areaPercent: number;
  /** Cached offscreen canvas for smooth bloom & fast compositing */
  offscreen?: HTMLCanvasElement;
  bakedToArtLayer?: boolean;
}

export interface FireflyState {
  /** Arc index along the closed inner contour loop */
  contourPos: number;
  /** +1 clockwise, -1 counter-clockwise */
  direction: 1 | -1;
  /** Speed in contour segments per second */
  speed: number;
  /** Current interpolated grid coordinates */
  x: number;
  y: number;
  pulsePhase: number;
}

export interface OndaNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface LightParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

export interface JoystickVisualState {
  active: boolean;
  anchorX: number;
  anchorY: number;
  currentX: number;
  currentY: number;
  opacity: number;
  speed: DrawSpeed;
  direction: GridPoint | null;
  edgeLocked: boolean;
}

export interface LevelSummary {
  level: number;
  themeName: string;
  claimedPercent: number;
  extraPercent: number;
  timeRemainingSec: number;
  timeLimitSec: number;
  areaPoints: number;
  timeBonus: number;
  extraBonus: number;
  levelTotal: number;
  scoreBeforeLevel: number;
  newTotalScore: number;
  isNewHighScore: boolean;
  speedTier: 'blitz' | 'flink' | 'ruhig';
  nextLevelHint: string | null;
}

export interface HudSnapshot {
  phase: GamePhase;
  mode: GameMode;
  geometry: GeometryMode;
  themeId: ThemeId;
  themeName: string;
  roundNumber: number;
  claimedPercent: number;
  targetPercent: number;
  score: number;
  highScore: number;
  sparks: number;
  maxSparks: number;
  muted: boolean;
  hudHidden: boolean;
  roundBonus: number;
  lastCaptureLabel: string | null;
  /** Remaining countdown time in seconds (Fluss mode) */
  timeRemainingSec: number;
  /** Total level countdown time in seconds (Fluss mode) */
  timeLimitSec: number;
  /** Active Onda count in current level */
  ondaCount: number;
  /** Active Firefly count in current level */
  fireflyCount: number;
  /** Celebratory score breakdown shown at end of level in Fluss mode */
  levelSummary: LevelSummary | null;
}
