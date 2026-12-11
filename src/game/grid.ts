import { CapturedRegion, DrawSpeed, GridPoint } from './types';

export const CELL_OPEN = 0;
export const CELL_BORDER = 1;
export const CELL_ACTIVE = 2;
export const CELL_FILLED_SLOW = 3;
export const CELL_FILLED_FAST = 4;

export const GRID_WIDTH = 120;
export const GRID_HEIGHT = 180;

export interface FloodFillResult {
  capturedCount: number;
  capturedPercent: number;
  totalClaimedPercent: number;
  region: CapturedRegion | null;
  openCentroid: GridPoint;
}

const DX4 = [1, 0, -1, 0];
const DY4 = [0, 1, 0, -1];

/**
 * Orientation-symmetric staircase simplification:
 * Converts every 1x1 alternating orthogonal grid staircase (e.g. East-South-East-South)
 * into a razor-sharp, geometrically straight 45° diagonal line while preserving true 90° corners.
 * Because the rule is 100% symmetric under loop reversal, two adjacent regions sharing a 45° cut
 * produce the exact same mathematical diagonal line with zero gap and zero overlap.
 */
function simplifyStaircaseLoop(raw: GridPoint[]): GridPoint[] {
  const n = raw.length;
  if (n < 3) return raw;

  // Direction of each unit edge i: raw[i] -> raw[(i + 1) % n]
  const edgeDir = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    const a = raw[i];
    const b = raw[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (dx === 1 && dy === 0) edgeDir[i] = 0;      // East
    else if (dx === 0 && dy === 1) edgeDir[i] = 1; // South
    else if (dx === -1 && dy === 0) edgeDir[i] = 2; // West
    else edgeDir[i] = 3;                           // North
  }

  const out: GridPoint[] = [];
  const pushUnique = (x: number, y: number) => {
    if (out.length > 0) {
      const last = out[out.length - 1];
      if (Math.abs(last.x - x) < 1e-6 && Math.abs(last.y - y) < 1e-6) return;
    }
    out.push({ x, y });
  };

  for (let i = 0; i < n; i++) {
    const inDir = edgeDir[(i - 1 + n) % n];
    const outDir = edgeDir[i];

    // Straight continuation -> skip redundant interior lattice point
    if (inDir === outDir) continue;

    // 90° turn: check whether it belongs to a 1x1 diagonal staircase
    const isPerp = ((inDir ^ outDir) & 1) === 1;
    if (isPerp) {
      const prevDir = edgeDir[(i - 2 + n) % n];
      const nextDir = edgeDir[(i + 1) % n];
      const isStaircase = prevDir === outDir || nextDir === inDir;

      if (isStaircase) {
        const prev = raw[(i - 1 + n) % n];
        const curr = raw[i];
        const next = raw[(i + 1) % n];
        pushUnique((prev.x + curr.x) * 0.5, (prev.y + curr.y) * 0.5);
        pushUnique((curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
        continue;
      }
    }

    // True 90° corner (or U-turn) -> preserve exact sharp vertex
    pushUnique(raw[i].x, raw[i].y);
  }

  // Remove closing duplicate if last matches first
  if (out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.abs(first.x - last.x) < 1e-6 && Math.abs(first.y - last.y) < 1e-6) {
      out.pop();
    }
  }

  // Collapse consecutive collinear points (merges consecutive 45° midpoints into one exact line segment)
  if (out.length < 3) return out;
  const cleaned: GridPoint[] = [];
  const m = out.length;
  for (let i = 0; i < m; i++) {
    const prev = out[(i - 1 + m) % m];
    const curr = out[i];
    const next = out[(i + 1) % m];
    const ax = curr.x - prev.x;
    const ay = curr.y - prev.y;
    const bx = next.x - curr.x;
    const by = next.y - curr.y;
    const cross = ax * by - ay * bx;
    if (Math.abs(cross) > 1e-5) {
      cleaned.push(curr);
    }
  }

  return cleaned.length >= 3 ? cleaned : out;
}

/**
 * Deterministic 2D grid backed by a flat Uint8Array with strictly iterative BFS flood-fill,
 * seamless region ownership, and exact razor-sharp 45°/90° vector contour & region tracing.
 */
export class OndagamiGrid {
  readonly width: number;
  readonly height: number;
  readonly size: number;
  readonly totalInterior: number;

  readonly cells: Uint8Array;
  /** Tracks which painted region owns each cell so adjacent regions touch seam-to-seam */
  readonly ownerGrid: Int32Array;
  /** Pre-allocated buffers so iterative BFS produces zero garbage collection overhead */
  private readonly visited: Uint8Array;
  private readonly queue: Int32Array;
  /** Pre-allocated edge bitmask for O(perimeter) contour & polygon tracing */
  private readonly edgeMask: Uint8Array;

  /** Ordered closed clockwise loop around the remaining open arena (razor-sharp 45°/90°) */
  contour: GridPoint[] = [];
  /** Cumulative Euclidean arc-length at each contour vertex for uniform firefly velocity */
  private contourCumLen: number[] = [];
  contourLength = 0;

  openCount: number;
  claimedPercent = 0;
  private nextRegionId = 1;
  private nextColorIndex = 0;
  private readonly regionColors = new Map<number, number>();
  private static readonly PALETTE_SIZE = 7;

  constructor(width = GRID_WIDTH, height = GRID_HEIGHT) {
    this.width = width;
    this.height = height;
    this.size = width * height;
    this.totalInterior = (width - 2) * (height - 2);

    this.cells = new Uint8Array(this.size);
    this.ownerGrid = new Int32Array(this.size);
    this.visited = new Uint8Array(this.size);
    this.queue = new Int32Array(this.size);
    this.edgeMask = new Uint8Array((width + 1) * (height + 1));

    this.openCount = this.totalInterior;
    this.reset();
  }

  reset(): void {
    this.cells.fill(CELL_OPEN);
    this.ownerGrid.fill(0);
    const w = this.width;
    const h = this.height;

    for (let x = 0; x < w; x++) {
      this.cells[x] = CELL_BORDER;
      this.cells[(h - 1) * w + x] = CELL_BORDER;
    }
    for (let y = 0; y < h; y++) {
      this.cells[y * w] = CELL_BORDER;
      this.cells[y * w + (w - 1)] = CELL_BORDER;
    }

    this.openCount = this.totalInterior;
    this.claimedPercent = 0;
    this.nextRegionId = 1;
    this.nextColorIndex = 0;
    this.regionColors.clear();
    this.rebuildInnerContour();
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && x < this.width && y >= 0 && y < this.height;
  }

  index(x: number, y: number): number {
    return y * this.width + x;
  }

  get(x: number, y: number): number {
    if (!this.inBounds(x, y)) return -1;
    return this.cells[y * this.width + x];
  }

  set(x: number, y: number, value: number): void {
    if (!this.inBounds(x, y)) return;
    this.cells[y * this.width + x] = value;
  }

  /** Clear all active trail cells back to CELL_OPEN */
  clearActiveTrail(trailCells: GridPoint[]): void {
    for (let i = 0; i < trailCells.length; i++) {
      const p = trailCells[i];
      if (this.inBounds(p.x, p.y) && this.cells[p.y * this.width + p.x] === CELL_ACTIVE) {
        this.cells[p.y * this.width + p.x] = CELL_OPEN;
      }
    }
  }

  /**
   * Check whether a cell has at least one 8-connected neighbor that is CELL_OPEN.
   * Cells with an open 8-neighbor form the live navigable inner border.
   */
  hasOpenNeighbor8(x: number, y: number): boolean {
    const w = this.width;
    const h = this.height;
    const cells = this.cells;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= h) continue;
      const row = ny * w;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= w) continue;
        if (cells[row + nx] === CELL_OPEN) return true;
      }
    }
    return false;
  }

  /** Find nearest cell matching targetType using expanding square rings */
  findNearestCell(
    startX: number,
    startY: number,
    targetType: number,
    maxRadius = 24,
  ): GridPoint | null {
    const sx = Math.max(0, Math.min(this.width - 1, Math.round(startX)));
    const sy = Math.max(0, Math.min(this.height - 1, Math.round(startY)));

    if (this.get(sx, sy) === targetType) {
      return { x: sx, y: sy };
    }

    for (let r = 1; r <= maxRadius; r++) {
      let bestX = -1;
      let bestY = -1;
      let bestDistSq = Infinity;

      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const nx = sx + dx;
          const ny = sy + dy;
          if (this.get(nx, ny) === targetType) {
            const d2 = dx * dx + dy * dy;
            if (d2 < bestDistSq) {
              bestDistSq = d2;
              bestX = nx;
              bestY = ny;
            }
          }
        }
      }

      if (bestX !== -1) {
        return { x: bestX, y: bestY };
      }
    }

    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (this.cells[y * this.width + x] === targetType) {
          return { x, y };
        }
      }
    }
    return null;
  }

  /**
   * Close the active trail and perform strictly iterative BFS flood-fill
   * starting from the Onda wave's seed position inside the open arena.
   */
  closeTrailAndFill(
    trailCells: GridPoint[],
    waveSeeds: GridPoint[],
    fillSpeed: DrawSpeed,
    nowMs: number,
  ): FloodFillResult {
    const w = this.width;
    const h = this.height;
    const cells = this.cells;
    const ownerGrid = this.ownerGrid;
    const visited = this.visited;
    const queue = this.queue;

    // 1. Solidify the active trail into safe border cells
    for (let i = 0; i < trailCells.length; i++) {
      const p = trailCells[i];
      if (this.inBounds(p.x, p.y)) {
        const idx = p.y * w + p.x;
        if (cells[idx] === CELL_ACTIVE) {
          cells[idx] = CELL_BORDER;
        }
      }
    }

    // 2. Strictly iterative BFS per Onda seed group so multiple Ondas work cleanly:
    //    If all Ondas remain in the same open area (normal cut), only 1 BFS runs.
    //    If a cut splits two Ondas into separate compartments, we evaluate both with
    //    iterative BFS and keep the larger compartment open (while the displaced Onda
    //    shimmers smoothly into the open compartment) so the contour always stays a single clean loop.
    visited.fill(0);

    let winningTag = 1;
    let winningOpenCount = 0;
    let winningSumX = 0;
    let winningSumY = 0;
    let nextTag = 1;

    const runIterativeBfs = (startX: number, startY: number, tag: number) => {
      let head = 0;
      let tail = 0;
      let count = 0;
      let sxSum = 0;
      let sySum = 0;

      const startIdx = startY * w + startX;
      visited[startIdx] = tag;
      queue[tail++] = startIdx;

      while (head < tail) {
        const idx = queue[head++];
        const cx = idx % w;
        const cy = (idx - cx) / w;

        sxSum += cx;
        sySum += cy;
        count++;

        if (cx + 1 < w) {
          const nIdx = idx + 1;
          if (cells[nIdx] === CELL_OPEN && visited[nIdx] === 0) {
            visited[nIdx] = tag;
            queue[tail++] = nIdx;
          }
        }
        if (cx - 1 >= 0) {
          const nIdx = idx - 1;
          if (cells[nIdx] === CELL_OPEN && visited[nIdx] === 0) {
            visited[nIdx] = tag;
            queue[tail++] = nIdx;
          }
        }
        if (cy + 1 < h) {
          const nIdx = idx + w;
          if (cells[nIdx] === CELL_OPEN && visited[nIdx] === 0) {
            visited[nIdx] = tag;
            queue[tail++] = nIdx;
          }
        }
        if (cy - 1 >= 0) {
          const nIdx = idx - w;
          if (cells[nIdx] === CELL_OPEN && visited[nIdx] === 0) {
            visited[nIdx] = tag;
            queue[tail++] = nIdx;
          }
        }
      }

      return { count, sxSum, sySum };
    };

    for (let i = 0; i < waveSeeds.length; i++) {
      const rawX = Math.max(1, Math.min(w - 2, Math.round(waveSeeds[i].x)));
      const rawY = Math.max(1, Math.min(h - 2, Math.round(waveSeeds[i].y)));
      let seedPt: GridPoint | null = null;
      if (cells[rawY * w + rawX] === CELL_OPEN) {
        seedPt = { x: rawX, y: rawY };
      } else {
        seedPt = this.findNearestCell(rawX, rawY, CELL_OPEN, 20);
      }

      if (!seedPt) continue;
      const sIdx = seedPt.y * w + seedPt.x;
      if (visited[sIdx] !== 0) continue; // Already inside a previously flooded component!

      const tag = nextTag++;
      const res = runIterativeBfs(seedPt.x, seedPt.y, tag);
      if (res.count > winningOpenCount) {
        winningOpenCount = res.count;
        winningTag = tag;
        winningSumX = res.sxSum;
        winningSumY = res.sySum;
      }
    }

    // Fallback if no Onda seed landed on an open cell
    if (winningOpenCount === 0) {
      const fallback = this.findNearestCell(w >> 1, h >> 1, CELL_OPEN, Math.max(w, h));
      if (fallback) {
        winningTag = nextTag++;
        const res = runIterativeBfs(fallback.x, fallback.y, winningTag);
        winningOpenCount = res.count;
        winningSumX = res.sxSum;
        winningSumY = res.sySum;
      }
    }

    const reachableOpenCount = winningOpenCount;
    const sumOpenX = winningSumX;
    const sumOpenY = winningSumY;

    // 4. Mark all CELL_OPEN cells not in the winning open component as captured watercolor area
    const regionId = this.nextRegionId;
    const fillState = fillSpeed === 'slow' ? CELL_FILLED_SLOW : CELL_FILLED_FAST;
    const capturedOpenList: number[] = [];

    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = row + x;
        if (cells[idx] === CELL_OPEN && visited[idx] !== winningTag) {
          cells[idx] = fillState;
          ownerGrid[idx] = regionId;
          capturedOpenList.push(idx);
        }
      }
    }

    // 5. Claim adjacent unowned CELL_BORDER cells (trail + outer frame touching this capture)
    //    into this region's visual ownership so watercolor paint reaches the razor-sharp contour
    //    and adjacent regions touch directly seam-to-seam with zero gap or dividing line.
    const regionCellsList: number[] = capturedOpenList.slice();
    for (let i = 0; i < capturedOpenList.length; i++) {
      const idx = capturedOpenList[i];
      const cx = idx % w;
      const cy = (idx - cx) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= h) continue;
        const nRow = ny * w;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          if (nx < 0 || nx >= w) continue;
          const nIdx = nRow + nx;
          if (cells[nIdx] === CELL_BORDER && ownerGrid[nIdx] === 0) {
            ownerGrid[nIdx] = regionId;
            regionCellsList.push(nIdx);
          }
        }
      }
    }

    // 6. Prune buried border cells (no longer adjacent to any CELL_OPEN cell) into filled state
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const idx = row + x;
        if (cells[idx] === CELL_BORDER && !this.hasOpenNeighbor8(x, y)) {
          cells[idx] = fillState;
          if (ownerGrid[idx] === 0) {
            ownerGrid[idx] = regionId;
            regionCellsList.push(idx);
          }
        }
      }
    }

    // 7. Update open metrics & rebuild razor-sharp inner contour loop
    const prevOpen = this.openCount;
    this.openCount = reachableOpenCount;
    const openDelta = Math.max(0, prevOpen - reachableOpenCount);
    const capturedPercent = (openDelta / this.totalInterior) * 100;
    this.claimedPercent = Math.min(
      100,
      Math.max(0, ((this.totalInterior - this.openCount) / this.totalInterior) * 100),
    );

    this.rebuildInnerContour();

    let region: CapturedRegion | null = null;
    if (regionCellsList.length > 0) {
      let minX = w;
      let minY = h;
      let maxX = 0;
      let maxY = 0;
      let sumCapX = 0;
      let sumCapY = 0;

      for (let i = 0; i < regionCellsList.length; i++) {
        const idx = regionCellsList[i];
        const cx = idx % w;
        const cy = (idx - cx) / w;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        sumCapX += cx;
        sumCapY += cy;
      }

      const polygons = this.traceRegionPolygons(regionId, minX, minY, maxX, maxY);

      // Collect colors of all immediately adjacent existing regions so touching fields always contrast
      const neighborColors = new Set<number>();
      for (let i = 0; i < regionCellsList.length; i++) {
        const idx = regionCellsList[i];
        const cx = idx % w;
        const cy = (idx - cx) / w;
        if (cx > 0) {
          const nOwner = ownerGrid[idx - 1];
          if (nOwner > 0 && nOwner !== regionId) {
            const c = this.regionColors.get(nOwner);
            if (c !== undefined) neighborColors.add(c);
          }
        }
        if (cx + 1 < w) {
          const nOwner = ownerGrid[idx + 1];
          if (nOwner > 0 && nOwner !== regionId) {
            const c = this.regionColors.get(nOwner);
            if (c !== undefined) neighborColors.add(c);
          }
        }
        if (cy > 0) {
          const nOwner = ownerGrid[idx - w];
          if (nOwner > 0 && nOwner !== regionId) {
            const c = this.regionColors.get(nOwner);
            if (c !== undefined) neighborColors.add(c);
          }
        }
        if (cy + 1 < h) {
          const nOwner = ownerGrid[idx + w];
          if (nOwner > 0 && nOwner !== regionId) {
            const c = this.regionColors.get(nOwner);
            if (c !== undefined) neighborColors.add(c);
          }
        }
      }

      const paletteSize = OndagamiGrid.PALETTE_SIZE;
      let colorIndex = this.nextColorIndex % paletteSize;
      for (let offset = 0; offset < paletteSize; offset++) {
        const candidate = (this.nextColorIndex + offset) % paletteSize;
        if (!neighborColors.has(candidate)) {
          colorIndex = candidate;
          break;
        }
      }
      this.regionColors.set(regionId, colorIndex);
      this.nextColorIndex = (colorIndex + 1) % paletteSize;
      this.nextRegionId++;

      region = {
        id: regionId,
        cells: Int32Array.from(regionCellsList),
        polygons,
        minX,
        minY,
        maxX,
        maxY,
        centroidX: sumCapX / regionCellsList.length + 0.5,
        centroidY: sumCapY / regionCellsList.length + 0.5,
        fillSpeed,
        colorIndex,
        createdAt: nowMs,
        areaPercent: capturedPercent,
      };
    }

    const openCentroid: GridPoint =
      reachableOpenCount > 0
        ? { x: sumOpenX / reachableOpenCount + 0.5, y: sumOpenY / reachableOpenCount + 0.5 }
        : { x: w * 0.5, y: h * 0.5 };

    return {
      capturedCount: openDelta,
      capturedPercent,
      totalClaimedPercent: this.claimedPercent,
      region,
      openCentroid,
    };
  }

  /**
   * Trace all boundary loops (outer shell + any interior holes) of a captured region
   * from ownerGrid and simplify 1x1 diagonal staircases into razor-sharp 45° vector edges.
   */
  private traceRegionPolygons(
    regionId: number,
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
  ): GridPoint[][] {
    const w = this.width;
    const h = this.height;
    const vw = w + 1;
    const ownerGrid = this.ownerGrid;
    const edgeMask = this.edgeMask;

    // Clear only the affected bounding box of vertices
    const vx0 = minX;
    const vy0 = minY;
    const vx1 = maxX + 1;
    const vy1 = maxY + 1;
    for (let vy = vy0; vy <= vy1; vy++) {
      edgeMask.fill(0, vy * vw + vx0, vy * vw + vx1 + 1);
    }

    for (let y = minY; y <= maxY; y++) {
      const row = y * w;
      for (let x = minX; x <= maxX; x++) {
        if (ownerGrid[row + x] !== regionId) continue;

        if (y === 0 || ownerGrid[(y - 1) * w + x] !== regionId) {
          edgeMask[y * vw + x] |= 1;
        }
        if (x === w - 1 || ownerGrid[row + (x + 1)] !== regionId) {
          edgeMask[y * vw + (x + 1)] |= 2;
        }
        if (y === h - 1 || ownerGrid[(y + 1) * w + x] !== regionId) {
          edgeMask[(y + 1) * vw + (x + 1)] |= 4;
        }
        if (x === 0 || ownerGrid[row + (x - 1)] !== regionId) {
          edgeMask[(y + 1) * vw + x] |= 8;
        }
      }
    }

    const polygons: GridPoint[][] = [];
    const maxSteps = (maxX - minX + 2) * (maxY - minY + 2) * 4;

    for (let sy = vy0; sy <= vy1; sy++) {
      for (let sx = vx0; sx <= vx1; sx++) {
        while (edgeMask[sy * vw + sx] !== 0) {
          const startMask = edgeMask[sy * vw + sx];
          let startDir = 0;
          if (startMask & 1) startDir = 0;
          else if (startMask & 2) startDir = 1;
          else if (startMask & 4) startDir = 2;
          else startDir = 3;

          const rawLoop: GridPoint[] = [];
          let vx = sx;
          let vy = sy;
          let dir = startDir;

          for (let step = 0; step < maxSteps; step++) {
            rawLoop.push({ x: vx, y: vy });
            const vIdx = vy * vw + vx;
            const mask = edgeMask[vIdx];

            let nextDir = -1;
            if (step === 0) {
              nextDir = startDir;
            } else {
              const candidates = [(dir + 1) & 3, dir, (dir + 3) & 3, (dir + 2) & 3];
              for (let c = 0; c < 4; c++) {
                if ((mask & (1 << candidates[c])) !== 0) {
                  nextDir = candidates[c];
                  break;
                }
              }
            }

            if (nextDir === -1) break;

            edgeMask[vIdx] &= ~(1 << nextDir);
            vx += DX4[nextDir];
            vy += DY4[nextDir];
            dir = nextDir;

            if (vx === sx && vy === sy && (edgeMask[vy * vw + vx] & (1 << startDir)) === 0) {
              break;
            }
          }

          if (rawLoop.length >= 3) {
            polygons.push(simplifyStaircaseLoop(rawLoop));
          }
        }
      }
    }

    return polygons;
  }

  /**
   * Trace the exact clockwise closed boundary loop around the open arena,
   * simplify 45° staircases into razor-sharp diagonal lines, and precompute
   * arc-lengths so fireflies glide at perfectly constant speed.
   */
  rebuildInnerContour(): void {
    const w = this.width;
    const h = this.height;
    const vw = w + 1;
    const cells = this.cells;
    const edgeMask = this.edgeMask;
    edgeMask.fill(0);

    let startX = -1;
    let startY = -1;

    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        if (cells[row + x] !== CELL_OPEN) continue;

        if (y === 0 || cells[(y - 1) * w + x] !== CELL_OPEN) {
          edgeMask[y * vw + x] |= 1;
          if (startX === -1) {
            startX = x;
            startY = y;
          }
        }
        if (x === w - 1 || cells[row + (x + 1)] !== CELL_OPEN) {
          edgeMask[y * vw + (x + 1)] |= 2;
        }
        if (y === h - 1 || cells[(y + 1) * w + x] !== CELL_OPEN) {
          edgeMask[(y + 1) * vw + (x + 1)] |= 4;
        }
        if (x === 0 || cells[row + (x - 1)] !== CELL_OPEN) {
          edgeMask[(y + 1) * vw + x] |= 8;
        }
      }
    }

    if (startX === -1) {
      this.contour = [];
      this.contourCumLen = [];
      this.contourLength = 0;
      return;
    }

    const rawLoop: GridPoint[] = [];
    let vx = startX;
    let vy = startY;
    let dir = 0;
    const maxSteps = this.size * 4;

    for (let step = 0; step < maxSteps; step++) {
      rawLoop.push({ x: vx, y: vy });

      const vIdx = vy * vw + vx;
      const mask = edgeMask[vIdx];

      let nextDir = -1;
      const candidates = [(dir + 1) & 3, dir, (dir + 3) & 3, (dir + 2) & 3];
      for (let i = 0; i < 4; i++) {
        const d = candidates[i];
        if ((mask & (1 << d)) !== 0) {
          nextDir = d;
          break;
        }
      }

      if (nextDir === -1) break;

      edgeMask[vIdx] &= ~(1 << nextDir);
      vx += DX4[nextDir];
      vy += DY4[nextDir];
      dir = nextDir;

      if (vx === startX && vy === startY && dir === 0) {
        break;
      }
    }

    const smooth = simplifyStaircaseLoop(rawLoop);
    this.contour = smooth;

    // Precompute cumulative Euclidean arc-lengths along the simplified contour
    const cumLen: number[] = new Array(smooth.length + 1);
    cumLen[0] = 0;
    let total = 0;
    for (let i = 0; i < smooth.length; i++) {
      const a = smooth[i];
      const b = smooth[(i + 1) % smooth.length];
      total += Math.hypot(b.x - a.x, b.y - a.y);
      cumLen[i + 1] = total;
    }
    this.contourCumLen = cumLen;
    this.contourLength = total;
  }

  /** Sample a continuous position at Euclidean arc-length `dist` along the closed inner contour */
  sampleContour(dist: number): GridPoint {
    const loop = this.contour;
    const total = this.contourLength;
    if (loop.length === 0 || total <= 0) {
      return { x: this.width * 0.5, y: this.height * 0.5 };
    }

    const wrapped = ((dist % total) + total) % total;

    // Binary search cumulative lengths
    let lo = 0;
    let hi = loop.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.contourCumLen[mid] <= wrapped) lo = mid;
      else hi = mid - 1;
    }

    const segStart = this.contourCumLen[lo];
    const segEnd = this.contourCumLen[lo + 1];
    const segLen = Math.max(1e-6, segEnd - segStart);
    const t = (wrapped - segStart) / segLen;

    const a = loop[lo];
    const b = loop[(lo + 1) % loop.length];
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    };
  }

  /** Project a grid point onto the closest Euclidean arc-length along the inner contour */
  projectOntoContour(x: number, y: number): number {
    const loop = this.contour;
    if (loop.length === 0) return 0;

    let bestDistSq = Infinity;
    let bestArc = 0;

    for (let i = 0; i < loop.length; i++) {
      const a = loop[i];
      const b = loop[(i + 1) % loop.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy;
      let t = 0;
      if (lenSq > 1e-6) {
        t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / lenSq));
      }
      const px = a.x + dx * t;
      const py = a.y + dy * t;
      const d2 = (px - x) * (px - x) + (py - y) * (py - y);
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestArc = this.contourCumLen[i] + Math.sqrt(lenSq) * t;
      }
    }

    return bestArc;
  }
}
