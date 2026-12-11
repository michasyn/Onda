import { OndagamiGrid } from './grid';
import {
  CapturedRegion,
  DrawSpeed,
  FireflyState,
  GridPoint,
  JoystickVisualState,
  LightParticle,
  OndaNode,
  ThemePalette,
} from './types';

export interface RenderFrameState {
  grid: OndagamiGrid;
  theme: ThemePalette;
  nextTheme: ThemePalette;
  regions: CapturedRegion[];
  ondas: OndaNode[][];
  /** Scales ribbon width & wave excursion as levels increase */
  ondaAmplitudeScale: number;
  fireflies: FireflyState[];
  markerX: number;
  markerY: number;
  isDrawing: boolean;
  drawSpeed: DrawSpeed;
  trail: GridPoint[];
  trailOrigin: GridPoint | null;
  fadeProgress: number;
  shieldTimer: number;
  particles: LightParticle[];
  joystick: JoystickVisualState;
  timeSec: number;
  nowMs: number;
  /** 0 during normal play, 0..1 during round-complete light-flower bloom */
  roundBloomProgress: number;
  /** True in Fluss mode so completed artwork stays visible behind celebration overlay instead of misting away */
  keepArtVisibleOnComplete: boolean;
  /** 1 -> 0 calm mist lifting at the start of a newly transitioned round */
  roundIntroMist: number;
  /** True on start screen when only the open living Onda floats behind the title */
  isTitleScreen: boolean;
}

const REGION_BLOOM_MS = 640;

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

/** Parse #RRGGBB hex string to [r, g, b] for smooth aurora color shifting */
function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerpHex(hexA: string, hexB: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const r = Math.round(r1 + (r2 - r1) * t);
  const g = Math.round(g1 + (g2 - g1) * t);
  const b = Math.round(b1 + (b2 - b1) * t);
  return `rgb(${r}, ${g}, ${b})`;
}

/** Shift a hex color toward warm paper cream (+amount) or rich deep pigment (-amount) */
function shadeRgb(hex: string, amount: number): [number, number, number] {
  const [r, g, b] = hexToRgb(hex);
  if (amount >= 0) {
    return [
      Math.round(r + (255 - r) * amount),
      Math.round(g + (251 - g) * amount),
      Math.round(b + (242 - b) * amount),
    ];
  }
  const f = 1 + amount;
  return [
    Math.max(0, Math.round(r * f)),
    Math.max(0, Math.round(g * f)),
    Math.max(0, Math.round(b * f)),
  ];
}

function rgbStr([r, g, b]: [number, number, number], alpha = 1): string {
  return alpha >= 0.999 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Sample smoothly across a 4-color cyclic aurora palette for organic iridescence */
function sampleCyclicPalette(colors: [string, string, string, string], phase: number): string {
  const n = colors.length;
  const wrapped = ((phase % n) + n) % n;
  const i0 = Math.floor(wrapped);
  const i1 = (i0 + 1) % n;
  return lerpHex(colors[i0], colors[i1], wrapped - i0);
}

/**
 * High-DPI HTML5 2D Canvas renderer for Ondagami.
 * Renders procedural Shoji/Washi paper grain, wet-on-wet blooming watercolor regions
 * with capillary pigment edges, 5-ribbon color-shifting aurora Onda waves with
 * 4.6-second breathing rhythm, lotus light-flower round transitions, counter-moving
 * fireflies, fading thread, particles, and the translucent floating joystick ring.
 */
export class OndagamiRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;

  private cssWidth = 360;
  private cssHeight = 540;
  private dpr = 1;

  /** Cached layer for fully settled watercolor regions (O(1) per-frame draw) */
  private artCanvas: HTMLCanvasElement;
  private artCtx: CanvasRenderingContext2D;

  /** Reusable procedural Shoji/Washi paper fiber grain tile */
  private paperPatternCanvas: HTMLCanvasElement;
  private paperPattern: CanvasPattern | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = ctx;

    this.artCanvas = document.createElement('canvas');
    const artCtx = this.artCanvas.getContext('2d');
    if (!artCtx) {
      throw new Error('Could not initialize art offscreen canvas');
    }
    this.artCtx = artCtx;

    this.paperPatternCanvas = this.createWashiPaperTile();
    this.paperPattern = this.ctx.createPattern(this.paperPatternCanvas, 'repeat');
  }

  /**
   * Generate a tactile cold-press watercolor granulation & paper tooth tile
   * with visible clustered mineral speckles and soft wet paper grain.
   */
  private createWashiPaperTile(): HTMLCanvasElement {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    if (!g) return c;

    const img = g.createImageData(size, size);
    const data = img.data;
    let seed = 13379;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // Multi-frequency paper tooth & mineral watercolor granulation
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        // Organic wave modulation so granulation clusters naturally into valleys
        const cluster =
          0.5 +
          0.25 * Math.sin(x * 0.11 + Math.cos(y * 0.09) * 2.2) +
          0.25 * Math.cos(y * 0.13 - Math.sin(x * 0.08) * 1.9);
        const n = rand();
        if (n > 0.56) {
          // Warm light paper highlight peak
          data[i] = 255;
          data[i + 1] = 252;
          data[i + 2] = 242;
          data[i + 3] = Math.floor((n - 0.56) * 120 * (0.5 + cluster * 0.6));
        } else if (n < 0.34) {
          // Mineral pigment granulation settling into tiny paper dimples
          data[i] = 20;
          data[i + 1] = 24;
          data[i + 2] = 28;
          data[i + 3] = Math.floor((0.34 - n) * 155 * (0.45 + (1 - cluster) * 0.75));
        } else {
          data[i + 3] = 0;
        }
      }
    }
    g.putImageData(img, 0, 0);

    // Organic wet granulation mottling pockets (visible cold-press paper texture)
    for (let i = 0; i < 85; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 3 + rand() * 11;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      const isLight = i % 2 === 0;
      grad.addColorStop(0, isLight ? 'rgba(255, 253, 245, 0.18)' : 'rgba(16, 22, 26, 0.16)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }

    // Fine mineral pigment granulation dots
    for (let i = 0; i < 240; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 0.6 + rand() * 1.3;
      g.fillStyle = i % 3 === 0 ? 'rgba(255, 252, 244, 0.22)' : 'rgba(18, 24, 28, 0.24)';
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }

    return c;
  }

  resize(
    cssWidth: number,
    cssHeight: number,
    regions: CapturedRegion[],
    grid: OndagamiGrid,
    theme: ThemePalette,
  ): void {
    const safeW = Math.max(120, Math.round(cssWidth));
    const safeH = Math.max(180, Math.round(cssHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

    if (this.cssWidth === safeW && this.cssHeight === safeH && this.dpr === dpr) {
      return;
    }

    this.cssWidth = safeW;
    this.cssHeight = safeH;
    this.dpr = dpr;

    this.canvas.width = Math.round(safeW * dpr);
    this.canvas.height = Math.round(safeH * dpr);
    this.canvas.style.width = `${safeW}px`;
    this.canvas.style.height = `${safeH}px`;

    this.artCanvas.width = this.canvas.width;
    this.artCanvas.height = this.canvas.height;

    this.rebuildArtLayer(regions, grid, theme);
  }

  clearArtLayer(): void {
    this.artCtx.clearRect(0, 0, this.artCanvas.width, this.artCanvas.height);
  }

  rebuildArtLayer(regions: CapturedRegion[], grid: OndagamiGrid, theme: ThemePalette): void {
    this.clearArtLayer();
    for (let i = 0; i < regions.length; i++) {
      const region = regions[i];
      region.offscreen = undefined;
      region.bakedToArtLayer = false;
      this.ensureRegionOffscreen(region, grid, theme);
      this.stampRegionToArtLayer(region, grid);
      region.bakedToArtLayer = true;
    }
  }

  /**
   * Bake a captured region into a tightly-cropped offscreen canvas with:
   * - Wet-on-wet multi-pigment watercolor clouds (luminous & layered for slow captures;
   *   simpler, lighter, translucent wash for fast captures)
   * - Capillary wet-edge pigment pooling along the region's perimeter cells
   * - Subtle Shoji/Washi mulberry paper grain & gentle origami fold sheen
   */
  private ensureRegionOffscreen(
    region: CapturedRegion,
    grid: OndagamiGrid,
    theme: ThemePalette,
  ): void {
    if (region.offscreen) return;

    const cellW = (this.cssWidth * this.dpr) / grid.width;
    const cellH = (this.cssHeight * this.dpr) / grid.height;

    const pad = 2;
    const rx0 = Math.max(0, region.minX - pad);
    const ry0 = Math.max(0, region.minY - pad);
    const rx1 = Math.min(grid.width - 1, region.maxX + pad);
    const ry1 = Math.min(grid.height - 1, region.maxY + pad);

    const pixW = Math.max(4, Math.ceil((rx1 - rx0 + 1) * cellW) + 2);
    const pixH = Math.max(4, Math.ceil((ry1 - ry0 + 1) * cellH) + 2);

    const off = document.createElement('canvas');
    off.width = pixW;
    off.height = pixH;
    const g = off.getContext('2d');
    if (!g) return;

    // 1. Draw razor-sharp geometric vector silhouette mask from smoothed 45°/90° region polygons
    //    (eliminates all grid stair-steps on 45° lines while keeping exact geometric precision!)
    g.fillStyle = '#ffffff';
    if (region.polygons.length > 0) {
      g.beginPath();
      for (let p = 0; p < region.polygons.length; p++) {
        const poly = region.polygons[p];
        if (poly.length < 3) continue;
        g.moveTo((poly[0].x - rx0) * cellW, (poly[0].y - ry0) * cellH);
        for (let k = 1; k < poly.length; k++) {
          g.lineTo((poly[k].x - rx0) * cellW, (poly[k].y - ry0) * cellH);
        }
        g.closePath();
      }
      g.fill('evenodd');
      // Sub-pixel 0.6px bleed eliminates any Canvas AA hairline gap where two regions touch directly
      g.strokeStyle = '#ffffff';
      g.lineWidth = 0.65;
      g.lineJoin = 'miter';
      g.stroke();
    } else {
      const w = grid.width;
      const cells = region.cells;
      for (let i = 0; i < cells.length; i++) {
        const idx = cells[i];
        const lx = (idx % w) - rx0;
        const ly = ((idx - (idx % w)) / w) - ry0;
        g.fillRect(Math.floor(lx * cellW), Math.floor(ly * cellH), Math.ceil(cellW) + 0.7, Math.ceil(cellH) + 0.7);
      }
    }

    // 2. Transfer the exact razor-sharp silhouette mask into the base watercolor wash using source-in
    g.globalCompositeOperation = 'source-in';

    // Every captured field gets the full, luminous 7-color wet-on-wet watercolor treatment
    const palette = theme.slowWashes;
    const primary = palette[region.colorIndex % palette.length];
    const accentA = palette[(region.colorIndex + 2) % palette.length];
    const accentB = palette[(region.colorIndex + 4) % palette.length];

    // Tonal watercolor range derived from the region's primary pigment so every field keeps
    // a bold, unmistakable hue identity against its neighbors (creating a vibrant colorful artwork)
    const primaryLight = shadeRgb(primary, 0.24);
    const primaryMid = hexToRgb(primary);
    const primaryDeep = shadeRgb(primary, -0.22);
    const primaryRing = shadeRgb(primary, -0.44);

    // Deterministic pseudo-random generator per region for painterly uniqueness
    let seed = (region.id * 48271 + 9137) % 2147483647;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // Base wash gradient angled gently per region across the primary pigment's luminous range
    const angle = rand() * Math.PI;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const halfW = pixW * 0.5;
    const halfH = pixH * 0.5;
    const span = Math.hypot(halfW, halfH);

    const baseGrad = g.createLinearGradient(
      halfW - cos * span,
      halfH - sin * span,
      halfW + cos * span,
      halfH + sin * span,
    );
    baseGrad.addColorStop(0, rgbStr(primaryLight));
    baseGrad.addColorStop(0.5, rgbStr(primaryMid));
    baseGrad.addColorStop(1, rgbStr(primaryDeep));

    g.globalAlpha = 0.97;
    g.fillStyle = baseGrad;
    g.fillRect(0, 0, pixW, pixH);

    // Switch to source-atop so all watercolor diffusion clouds, water-rings,
    // and granulation blend visibly inside the razor-sharp silhouette
    g.globalCompositeOperation = 'source-atop';

    const cxLocal = (region.centroidX - rx0) * cellW;
    const cyLocal = (region.centroidY - ry0) * cellH;
    const minDim = Math.min(pixW, pixH);
    const maxDim = Math.max(pixW, pixH);
    const scaleDim = Math.max(28, (minDim + maxDim) * 0.5);

    // 3a. Wet-on-wet watercolor clouds: 4 rich tonal clouds of the primary hue for organic depth,
    //     plus 3 delicate translucent bleeds of contrasting palette hues near corners/edges
    const [a1r, a1g, a1b] = hexToRgb(accentA);
    const [a2r, a2g, a2b] = hexToRgb(accentB);
    const cloudSpecs: Array<{ rgb: [number, number, number]; peakAlpha: number }> = [
      { rgb: primaryDeep, peakAlpha: 0.62 },
      { rgb: primaryLight, peakAlpha: 0.56 },
      { rgb: primaryDeep, peakAlpha: 0.48 },
      { rgb: primaryLight, peakAlpha: 0.46 },
      { rgb: [a1r, a1g, a1b], peakAlpha: 0.32 },
      { rgb: [a2r, a2g, a2b], peakAlpha: 0.24 },
      { rgb: primaryDeep, peakAlpha: 0.44 },
    ];

    for (let b = 0; b < cloudSpecs.length; b++) {
      const bx = pixW * (0.1 + rand() * 0.8);
      const by = pixH * (0.1 + rand() * 0.8);
      const br = Math.max(16, scaleDim * (0.2 + rand() * 0.24));
      const { rgb, peakAlpha } = cloudSpecs[b];
      const [cr, cg, cb] = rgb;

      const cloud = g.createRadialGradient(bx, by, 0, bx, by, br);
      cloud.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, ${peakAlpha})`);
      cloud.addColorStop(0.52, `rgba(${cr}, ${cg}, ${cb}, ${peakAlpha * 0.52})`);
      cloud.addColorStop(0.84, `rgba(${cr}, ${cg}, ${cb}, ${peakAlpha * 0.12})`);
      cloud.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
      g.globalAlpha = 0.92;
      g.fillStyle = cloud;
      g.fillRect(0, 0, pixW, pixH);
    }

    // 3b. Authentic Watercolor Backruns / Water-Rings ("Wasserringe" / cauliflower blooms)
    const [er, eg, eb] = primaryRing;
    const ringCount = maxDim > 90 ? 3 : 2;
    for (let wDrop = 0; wDrop < ringCount; wDrop++) {
      const wx = pixW * (0.22 + rand() * 0.56);
      const wy = pixH * (0.22 + rand() * 0.56);
      const wr = Math.max(16, scaleDim * (0.18 + rand() * 0.18));

      const waterRing = g.createRadialGradient(wx, wy, wr * 0.08, wx, wy, wr);
      waterRing.addColorStop(0, 'rgba(255, 253, 245, 0.36)');
      waterRing.addColorStop(0.64, 'rgba(255, 253, 245, 0.18)');
      waterRing.addColorStop(0.79, `rgba(${er}, ${eg}, ${eb}, 0.08)`);
      waterRing.addColorStop(0.89, `rgba(${er}, ${eg}, ${eb}, 0.42)`);
      waterRing.addColorStop(0.96, `rgba(${er}, ${eg}, ${eb}, 0.15)`);
      waterRing.addColorStop(1, `rgba(${er}, ${eg}, ${eb}, 0)`);

      g.globalAlpha = 0.92;
      g.fillStyle = waterRing;
      g.beginPath();
      g.arc(wx, wy, wr, 0, Math.PI * 2);
      g.fill();

      // Delicate organic wavy watercolor tide-ring stroke for unmistakable cauliflower feel
      g.strokeStyle = `rgba(${er}, ${eg}, ${eb}, 0.3)`;
      g.lineWidth = Math.max(1.2, 1.35 * this.dpr);
      g.beginPath();
      const segs = 24;
      const phaseOffset = rand() * Math.PI * 2;
      for (let s = 0; s <= segs; s++) {
        const ang = (s / segs) * Math.PI * 2;
        const wobble =
          1 +
          0.09 * Math.sin(ang * 3 + phaseOffset) +
          0.05 * Math.cos(ang * 5 - phaseOffset);
        const rx = wx + Math.cos(ang) * wr * 0.89 * wobble;
        const ry = wy + Math.sin(ang) * wr * 0.89 * wobble;
        if (s === 0) g.moveTo(rx, ry);
        else g.lineTo(rx, ry);
      }
      g.closePath();
      g.stroke();
    }

    // 3c. Soft sunlit water glow near center to give translucent luminous depth
    const glowRad = Math.max(22, scaleDim * 0.52);
    const centerGlow = g.createRadialGradient(cxLocal, cyLocal, 0, cxLocal, cyLocal, glowRad);
    centerGlow.addColorStop(0, 'rgba(255, 254, 246, 0.34)');
    centerGlow.addColorStop(0.55, 'rgba(255, 254, 246, 0.08)');
    centerGlow.addColorStop(1, 'rgba(255, 254, 246, 0)');
    g.globalAlpha = 0.85;
    g.fillStyle = centerGlow;
    g.fillRect(0, 0, pixW, pixH);

    // 4. Visible cold-press watercolor granulation overlay
    const pattern = g.createPattern(this.paperPatternCanvas, 'repeat');
    if (pattern) {
      g.globalAlpha = 0.92;
      g.fillStyle = pattern;
      g.fillRect(0, 0, pixW, pixH);
    }

    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    region.offscreen = off;
  }

  private stampRegionToArtLayer(region: CapturedRegion, grid: OndagamiGrid): void {
    if (!region.offscreen) return;
    const cellW = (this.cssWidth * this.dpr) / grid.width;
    const cellH = (this.cssHeight * this.dpr) / grid.height;
    const pad = 2;
    const rx0 = Math.max(0, region.minX - pad);
    const ry0 = Math.max(0, region.minY - pad);

    this.artCtx.drawImage(region.offscreen, Math.floor(rx0 * cellW), Math.floor(ry0 * cellH));
  }

  render(state: RenderFrameState): void {
    const ctx = this.ctx;
    const w = this.cssWidth;
    const h = this.cssHeight;
    const { grid, theme } = state;

    const cellW = w / grid.width;
    const cellH = h / grid.height;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Serene deep open-arena canvas backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, theme.arenaBgTop);
    bgGrad.addColorStop(1, theme.arenaBgBottom);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    if (this.paperPattern) {
      ctx.save();
      ctx.globalAlpha = 0.24;
      ctx.fillStyle = this.paperPattern;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // 2. Settled watercolor regions (O(1) single drawImage)
    if (!state.isTitleScreen) {
      ctx.save();
      ctx.scale(1 / this.dpr, 1 / this.dpr);
      ctx.drawImage(this.artCanvas, 0, 0);
      ctx.restore();

      // 3. Actively blooming watercolor regions (fluid ink-in-water diffusion)
      for (let i = 0; i < state.regions.length; i++) {
        const region = state.regions[i];
        if (region.bakedToArtLayer) continue;

        this.ensureRegionOffscreen(region, grid, theme);
        const elapsed = state.nowMs - region.createdAt;
        const rawT = Math.max(0, Math.min(1, elapsed / REGION_BLOOM_MS));

        if (rawT >= 1) {
          this.stampRegionToArtLayer(region, grid);
          region.bakedToArtLayer = true;
          this.drawBloomingRegion(ctx, region, grid, theme, 1);
        } else {
          this.drawBloomingRegion(ctx, region, grid, theme, rawT);
        }
      }

      // 4. Delicate glowing Shoji inner contour around open arena
      this.drawInnerContour(ctx, grid, theme, cellW, cellH, state.roundBloomProgress);
    }

    // 5. Living color-shifting Aurora Onda light waves (1 or 2+ Ondas, scaling wider with level)
    for (let o = 0; o < state.ondas.length; o++) {
      this.drawOndaWave(ctx, state.ondas[o], o, state, cellW, cellH);
    }

    if (!state.isTitleScreen) {
      // 6. Active trail & Verblassender Faden (fading thread)
      if (state.isDrawing && state.trail.length > 0) {
        this.drawActiveTrail(ctx, state, cellW, cellH);
      }

      // 7. Counter-moving Fireflies (Glühwürmchen) along the inner contour
      if (state.roundBloomProgress < 0.65) {
        this.drawFireflies(ctx, state, cellW, cellH);
      }

      // 8. Floating light particles (dissolve, Onda shimmer, capture dust & celebration fireworks)
      this.drawParticles(ctx, state.particles, cellW, cellH);

      // 9. Player Marker & 2-second shimmering protective aura
      if (state.roundBloomProgress < 0.8) {
        this.drawPlayerMarker(ctx, state, cellW, cellH);
      }

      // 10. Translucent Floating Joystick anchor ring
      if (state.joystick.opacity > 0.01 && state.roundBloomProgress === 0) {
        this.drawFloatingJoystick(ctx, state.joystick, theme);
      }
    }

    // 11. Silky round-completion crossfade mist into the next Naturstimmung (Zen mode auto-advance)
    if (!state.keepArtVisibleOnComplete && state.roundBloomProgress > 0.7) {
      const mistT = easeInOutSine(Math.min(1, (state.roundBloomProgress - 0.7) / 0.3));
      const nextGrad = ctx.createLinearGradient(0, 0, 0, h);
      nextGrad.addColorStop(0, state.nextTheme.arenaBgTop);
      nextGrad.addColorStop(1, state.nextTheme.arenaBgBottom);
      ctx.save();
      ctx.globalAlpha = mistT;
      ctx.fillStyle = nextGrad;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    } else if (state.roundIntroMist > 0.005) {
      const liftT = easeInOutSine(state.roundIntroMist);
      ctx.save();
      ctx.globalAlpha = liftT * 0.78;
      ctx.fillStyle = theme.passepartoutBg;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // Subtle soft aperture vignette along the Passepartout frame edge
    const edgeShadow = ctx.createRadialGradient(
      w * 0.5,
      h * 0.5,
      Math.min(w, h) * 0.4,
      w * 0.5,
      h * 0.5,
      Math.max(w, h) * 0.74,
    );
    edgeShadow.addColorStop(0, 'rgba(0,0,0,0)');
    edgeShadow.addColorStop(1, 'rgba(0,0,0,0.16)');
    ctx.fillStyle = edgeShadow;
    ctx.fillRect(0, 0, w, h);

    ctx.restore();
  }

  /**
   * Organic watercolor ink-in-water bloom animation (~360ms) expanding smoothly
   * from the captured region's centroid with soft feathered lobes and ripple highlight.
   */
  private drawBloomingRegion(
    ctx: CanvasRenderingContext2D,
    region: CapturedRegion,
    grid: OndagamiGrid,
    theme: ThemePalette,
    t: number,
  ): void {
    if (!region.offscreen) return;

    const cellW = this.cssWidth / grid.width;
    const cellH = this.cssHeight / grid.height;
    const pad = 2;
    const rx0 = Math.max(0, region.minX - pad);
    const ry0 = Math.max(0, region.minY - pad);

    const drawX = Math.floor(rx0 * cellW * this.dpr) / this.dpr;
    const drawY = Math.floor(ry0 * cellH * this.dpr) / this.dpr;
    const drawW = region.offscreen.width / this.dpr;
    const drawH = region.offscreen.height / this.dpr;

    const eased = easeOutCubic(t);
    const cx = region.centroidX * cellW;
    const cy = region.centroidY * cellH;
    const maxRad =
      Math.hypot(
        Math.max(cx - drawX, drawX + drawW - cx),
        Math.max(cy - drawY, drawY + drawH - cy),
      ) + 18;

    ctx.save();
    ctx.globalAlpha = 0.08 + 0.92 * eased;

    if (t < 0.99) {
      // Organic undulating watercolor front diffusing outward like a pigment drop in water
      const rMain = Math.max(4, maxRad * eased);
      ctx.beginPath();
      const segs = 32;
      const phase = region.id * 1.37;
      for (let s = 0; s <= segs; s++) {
        const ang = (s / segs) * Math.PI * 2;
        const wave =
          1 +
          (0.18 * Math.sin(ang * 3 + phase) +
            0.12 * Math.cos(ang * 5 - phase * 1.3) +
            0.07 * Math.sin(ang * 7 + phase * 0.6)) *
            (1 - eased * 0.45);
        const rx = cx + Math.cos(ang) * rMain * wave;
        const ry = cy + Math.sin(ang) * rMain * wave;
        if (s === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
      ctx.closePath();
      ctx.clip();
    }

    ctx.drawImage(region.offscreen, drawX, drawY, drawW, drawH);

    // Expanding luminous watercolor pigment veil ahead of the spreading front
    if (t < 0.96) {
      const pigment = theme.slowWashes[region.colorIndex % theme.slowWashes.length];
      const [pr, pg, pb] = hexToRgb(pigment);
      const puffR = Math.max(8, maxRad * eased * 1.06);
      const puff = ctx.createRadialGradient(cx, cy, puffR * 0.35, cx, cy, puffR);
      puff.addColorStop(0, `rgba(${pr}, ${pg}, ${pb}, 0)`);
      puff.addColorStop(0.74, `rgba(${pr}, ${pg}, ${pb}, 0.55)`);
      puff.addColorStop(1, `rgba(${pr}, ${pg}, ${pb}, 0)`);
      ctx.globalAlpha = (1 - t) * 0.65;
      ctx.fillStyle = puff;
      ctx.beginPath();
      ctx.arc(cx, cy, puffR, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawInnerContour(
    ctx: CanvasRenderingContext2D,
    grid: OndagamiGrid,
    theme: ThemePalette,
    cellW: number,
    cellH: number,
    roundBloomProgress: number,
  ): void {
    const contour = grid.contour;
    if (contour.length < 3) return;

    const fadeAlpha = Math.max(0, 1 - roundBloomProgress * 1.45);
    if (fadeAlpha <= 0.01) return;

    ctx.save();
    ctx.globalAlpha = fadeAlpha;
    ctx.beginPath();
    ctx.moveTo(contour[0].x * cellW, contour[0].y * cellH);
    for (let i = 1; i < contour.length; i++) {
      ctx.lineTo(contour[i].x * cellW, contour[i].y * cellH);
    }
    ctx.closePath();

    ctx.strokeStyle = theme.borderGlow;
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.strokeStyle = theme.borderStroke;
    ctx.lineWidth = 1.35;
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Living Aurora Onda: 5 softly layered, color-shifting silk/aurora splines following
   * a serene ~4.6-second breathing cycle in amplitude and glow, opening into a soft
   * multi-petal light flower when a round reaches 75%.
   */
  private drawOndaWave(
    ctx: CanvasRenderingContext2D,
    ondaNodes: OndaNode[],
    ondaIdx: number,
    state: RenderFrameState,
    cellW: number,
    cellH: number,
  ): void {
    const { theme, timeSec, roundBloomProgress, ondaAmplitudeScale } = state;
    if (ondaNodes.length < 3) return;

    // Serene 4.6-second breathing cycle (offset slightly per Onda when 2 Ondas float together)
    const breathCycle = (timeSec * Math.PI * 2) / 4.6 + ondaIdx * 1.65;
    const breath = 0.5 + 0.5 * Math.sin(breathCycle); // 0..1

    // Slow continuous iridescence color shift ("farbig changierend")
    const colorDrift = timeSec * 0.24 + ondaIdx * 1.9;

    const p0 = { x: ondaNodes[0].x * cellW, y: ondaNodes[0].y * cellH };
    const p1 = { x: ondaNodes[1].x * cellW, y: ondaNodes[1].y * cellH };
    const p2 = { x: ondaNodes[2].x * cellW, y: ondaNodes[2].y * cellH };

    const centerX = (p0.x + p1.x + p2.x) / 3;
    const centerY = (p0.y + p1.y + p2.y) / 3;

    ctx.save();
    ctx.globalCompositeOperation = theme.ondaBlendMode;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Round-complete light-flower blossom opening softly over the finished artwork
    if (roundBloomProgress > 0) {
      const bloom = easeOutCubic(Math.min(1, roundBloomProgress / 0.85));
      const fade = Math.max(0, 1 - Math.pow(roundBloomProgress, 2.2));
      const maxSpan = Math.max(this.cssWidth, this.cssHeight) * 0.52 * bloom;

      // Outer 8 translucent aurora petals
      const petalCount = 8;
      for (let i = 0; i < petalCount; i++) {
        const angle = (i / petalCount) * Math.PI * 2 + bloom * 0.55;
        const dist = maxSpan * 0.46;
        const px = centerX + Math.cos(angle) * dist;
        const py = centerY + Math.sin(angle) * dist;
        const petalR = Math.max(8, maxSpan * 0.58);
        const petalColor = sampleCyclicPalette(theme.ondaColors, colorDrift + i * 0.5);

        const grad = ctx.createRadialGradient(px, py, 0, px, py, petalR);
        grad.addColorStop(0, petalColor);
        grad.addColorStop(0.55, sampleCyclicPalette(theme.ondaColors, colorDrift + i * 0.5 + 1.2));
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

        ctx.globalAlpha = 0.34 * fade;
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, petalR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Luminous expanding corolla ring
      ctx.globalAlpha = 0.55 * fade;
      ctx.strokeStyle = theme.markerCore;
      ctx.lineWidth = 2.2 * (1 - bloom * 0.5);
      ctx.beginPath();
      ctx.arc(centerX, centerY, Math.max(6, maxSpan * 0.68), 0, Math.PI * 2);
      ctx.stroke();

      // Warm radiant flower heart
      const heartR = Math.max(10, maxSpan * 0.42);
      const heartGrad = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, heartR);
      heartGrad.addColorStop(0, theme.markerCore);
      heartGrad.addColorStop(0.5, sampleCyclicPalette(theme.ondaColors, colorDrift));
      heartGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.globalAlpha = 0.52 * fade;
      ctx.fillStyle = heartGrad;
      ctx.beginPath();
      ctx.arc(centerX, centerY, heartR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft breathing ambient aurora halo behind the Onda spine
    const ampScale = Math.max(1, ondaAmplitudeScale);
    const auraRadius = (52 + 24 * breath) * (0.9 + 0.14 * ampScale) * (1 + roundBloomProgress * 1.6);
    const aura = ctx.createRadialGradient(p1.x, p1.y, 0, p1.x, p1.y, auraRadius);
    aura.addColorStop(0, sampleCyclicPalette(theme.ondaColors, colorDrift));
    aura.addColorStop(0.5, sampleCyclicPalette(theme.ondaColors, colorDrift + 1.4));
    aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.globalAlpha = (0.16 + 0.11 * breath) * Math.max(0, 1 - roundBloomProgress * 0.9);
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(p1.x, p1.y, auraRadius, 0, Math.PI * 2);
    ctx.fill();

    // Base axis vector & perpendicular normal for undulating silk waves
    const dx = p2.x - p0.x;
    const dy = p2.y - p0.y;
    const span = Math.hypot(dx, dy) || 1;
    const nx = -dy / span;
    const ny = dx / span;

    // 5 softly layered color-shifting aurora silk ribbons (wider & more sweeping in higher levels!)
    const ribbonCount = 5;
    for (let r = 0; r < ribbonCount; r++) {
      const ratio = r / (ribbonCount - 1);
      const spread = (ratio - 0.5) * 2; // -1 .. +1
      const phase = timeSec * (1.28 + r * 0.21) + r * 1.18 + ondaIdx * 2.3;
      const amp =
        (8.5 + 11 * breath) *
        ampScale *
        (0.52 + Math.abs(spread) * 0.58) *
        (1 + roundBloomProgress * 2.4);

      // 6 spline points give silky, liquid S-curve flow along the ribbon
      const pts: { x: number; y: number }[] = [];
      for (let k = 0; k < 6; k++) {
        const u = k / 5;
        const inv = 1 - u;
        const bx = inv * inv * p0.x + 2 * inv * u * p1.x + u * u * p2.x;
        const by = inv * inv * p0.y + 2 * inv * u * p1.y + u * u * p2.y;

        const env = 0.42 + 0.58 * Math.sin(u * Math.PI);
        const waveOffset =
          Math.sin(phase + u * 3.6) * amp * env +
          Math.cos(phase * 0.68 - u * 2.4 + r * 0.9) * (amp * 0.44) +
          spread * (5.5 + 5.5 * breath) * ampScale * env;

        pts.push({
          x: bx + nx * waveOffset,
          y: by + ny * waveOffset,
        });
      }

      const cStart = sampleCyclicPalette(theme.ondaColors, colorDrift + r * 0.7);
      const cMid = sampleCyclicPalette(theme.ondaColors, colorDrift + r * 0.7 + 1.25);
      const cEnd = sampleCyclicPalette(theme.ondaColors, colorDrift + r * 0.7 + 2.4);

      const grad = ctx.createLinearGradient(pts[0].x, pts[0].y, pts[5].x, pts[5].y);
      grad.addColorStop(0, cStart);
      grad.addColorStop(0.5, cMid);
      grad.addColorStop(1, cEnd);

      const isCore = r === 2;
      const isOuterVeil = r === 0 || r === 4;
      ctx.strokeStyle = grad;
      ctx.lineWidth = (isCore ? 2.8 : isOuterVeil ? 9.5 : 5.6) * (0.86 + 0.28 * breath);
      ctx.globalAlpha =
        (isCore ? 0.84 : isOuterVeil ? 0.2 : 0.42) *
        (0.82 + 0.18 * breath) *
        Math.max(0, 1 - roundBloomProgress * 0.95);
      ctx.shadowColor = cMid;
      ctx.shadowBlur = isCore ? 16 : isOuterVeil ? 22 : 14;

      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let k = 0; k < pts.length - 1; k++) {
        const midX = (pts[k].x + pts[k + 1].x) * 0.5;
        const midY = (pts[k].y + pts[k + 1].y) * 0.5;
        ctx.quadraticCurveTo(pts[k].x, pts[k].y, midX, midY);
      }
      ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawActiveTrail(
    ctx: CanvasRenderingContext2D,
    state: RenderFrameState,
    cellW: number,
    cellH: number,
  ): void {
    const { trail, trailOrigin, fadeProgress, drawSpeed, theme } = state;
    if (trail.length === 0) return;

    const points: { x: number; y: number }[] = [];
    if (trailOrigin) {
      points.push({ x: (trailOrigin.x + 0.5) * cellW, y: (trailOrigin.y + 0.5) * cellH });
    }
    for (let i = 0; i < trail.length; i++) {
      points.push({ x: (trail[i].x + 0.5) * cellW, y: (trail[i].y + 0.5) * cellH });
    }

    const strokeColor = drawSpeed === 'slow' ? theme.trailSlow : theme.trailFast;
    const startIdx = Math.min(points.length - 1, Math.floor(fadeProgress));

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Ghosted fading segment behind the dissolve front
    if (startIdx > 0) {
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i <= startIdx; i++) {
        ctx.lineTo(points[i].x, points[i].y);
      }
      ctx.strokeStyle = strokeColor;
      ctx.globalAlpha = 0.14;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([3, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Live luminous silk thread
    if (startIdx < points.length - 1) {
      ctx.beginPath();
      ctx.moveTo(points[startIdx].x, points[startIdx].y);
      for (let i = startIdx + 1; i < points.length; i++) {
        ctx.lineTo(points[i].x, points[i].y);
      }
      ctx.shadowColor = strokeColor;
      ctx.shadowBlur = drawSpeed === 'slow' ? 11 : 6;
      ctx.strokeStyle = strokeColor;
      ctx.globalAlpha = drawSpeed === 'slow' ? 0.95 : 0.74;
      ctx.lineWidth = drawSpeed === 'slow' ? 2.45 : 1.75;
      ctx.stroke();

      if (fadeProgress > 0.15) {
        const tip = points[startIdx];
        const glow = ctx.createRadialGradient(tip.x, tip.y, 0, tip.x, tip.y, 9);
        glow.addColorStop(0, '#FFFFFF');
        glow.addColorStop(0.45, theme.markerHalo);
        glow.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, 9, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  private drawFireflies(
    ctx: CanvasRenderingContext2D,
    state: RenderFrameState,
    cellW: number,
    cellH: number,
  ): void {
    const { fireflies, theme, timeSec, roundBloomProgress } = state;
    const globalFade = Math.max(0, 1 - roundBloomProgress * 1.7);

    ctx.save();
    for (let i = 0; i < fireflies.length; i++) {
      const f = fireflies[i];
      const fx = f.x * cellW;
      const fy = f.y * cellH;
      const pulse = 0.8 + 0.2 * Math.sin(timeSec * 3.4 + f.pulsePhase);

      const haloR = 11.5 * pulse;
      const halo = ctx.createRadialGradient(fx, fy, 0, fx, fy, haloR);
      halo.addColorStop(0, theme.fireflyCore);
      halo.addColorStop(0.36, theme.fireflyGlow);
      halo.addColorStop(1, 'rgba(255, 240, 190, 0)');

      ctx.globalAlpha = 0.86 * globalFade;
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(fx, fy, haloR, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.96 * globalFade;
      ctx.fillStyle = theme.fireflyCore;
      ctx.beginPath();
      ctx.arc(fx, fy, 2.7 * pulse, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawParticles(
    ctx: CanvasRenderingContext2D,
    particles: LightParticle[],
    cellW: number,
    cellH: number,
  ): void {
    if (particles.length === 0) return;

    ctx.save();
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const lifeRatio = Math.max(0, p.life / p.maxLife);
      const px = p.x * cellW;
      const py = p.y * cellH;

      ctx.globalAlpha = lifeRatio * 0.84;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(px, py, p.size * (0.45 + 0.55 * lifeRatio), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawPlayerMarker(
    ctx: CanvasRenderingContext2D,
    state: RenderFrameState,
    cellW: number,
    cellH: number,
  ): void {
    const {
      markerX,
      markerY,
      shieldTimer,
      isDrawing,
      drawSpeed,
      theme,
      timeSec,
      roundBloomProgress,
    } = state;
    const mx = (markerX + 0.5) * cellW;
    const my = (markerY + 0.5) * cellH;
    const fade = Math.max(0, 1 - roundBloomProgress * 1.5);

    ctx.save();
    ctx.globalAlpha = fade;

    // 2-second shimmering protection aura
    if (shieldTimer > 0) {
      const auraPulse = 0.5 + 0.5 * Math.sin(timeSec * 8.5);
      const shieldAlpha = Math.min(1, shieldTimer * 1.2);
      const r1 = 12 + auraPulse * 3.5;

      ctx.strokeStyle = theme.markerHalo;
      ctx.globalAlpha = (0.35 + 0.35 * auraPulse) * shieldAlpha * fade;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(mx, my, r1, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = 0.16 * shieldAlpha * fade;
      ctx.fillStyle = theme.markerHalo;
      ctx.beginPath();
      ctx.arc(mx, my, r1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft glowing halo
    const glowR = isDrawing ? (drawSpeed === 'slow' ? 14.5 : 11) : 12.5;
    const halo = ctx.createRadialGradient(mx, my, 0, mx, my, glowR);
    halo.addColorStop(0, theme.markerCore);
    halo.addColorStop(0.45, theme.markerHalo);
    halo.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.globalAlpha = 0.9 * fade;
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(mx, my, glowR, 0, Math.PI * 2);
    ctx.fill();

    // Origami diamond pearl core
    const size = isDrawing ? 4.6 : 4.2;
    ctx.translate(mx, my);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = theme.markerCore;
    ctx.globalAlpha = 0.98 * fade;
    ctx.fillRect(-size * 0.72, -size * 0.72, size * 1.44, size * 1.44);

    ctx.restore();
  }

  private drawFloatingJoystick(
    ctx: CanvasRenderingContext2D,
    joystick: JoystickVisualState,
    theme: ThemePalette,
  ): void {
    const { anchorX, anchorY, currentX, currentY, opacity, speed, edgeLocked } = joystick;
    const dx = currentX - anchorX;
    const dy = currentY - anchorY;
    const dist = Math.hypot(dx, dy);
    const maxRingDist = 42;
    const clampedDist = Math.min(dist, maxRingDist);
    const knobX = dist > 0.01 ? anchorX + (dx / dist) * clampedDist : anchorX;
    const knobY = dist > 0.01 ? anchorY + (dy / dist) * clampedDist : anchorY;

    ctx.save();

    // Delicate translucent anchor light ring
    ctx.globalAlpha = opacity * 0.44;
    ctx.strokeStyle = theme.joystickRing;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(anchorX, anchorY, 34, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle outer fast-pull ring when accelerating
    if (speed === 'fast') {
      ctx.globalAlpha = opacity * 0.26;
      ctx.strokeStyle = theme.markerHalo;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(anchorX, anchorY, 48, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Fine anchor dot
    ctx.globalAlpha = opacity * 0.45;
    ctx.fillStyle = theme.markerCore;
    ctx.beginPath();
    ctx.arc(anchorX, anchorY, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Whisper-soft guiding line & pearl knob
    if (dist > 6) {
      ctx.globalAlpha = opacity * (edgeLocked ? 0.24 : 0.36);
      ctx.strokeStyle = theme.markerHalo;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(anchorX, anchorY);
      ctx.lineTo(knobX, knobY);
      ctx.stroke();

      ctx.globalAlpha = opacity * (edgeLocked ? 0.45 : 0.74);
      ctx.fillStyle = speed === 'fast' ? theme.trailFast : theme.markerCore;
      ctx.beginPath();
      ctx.arc(knobX, knobY, speed === 'fast' ? 5.2 : 4.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}
