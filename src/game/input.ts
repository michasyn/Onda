import { DrawSpeed, GeometryMode, GridPoint, JoystickVisualState } from './types';

const DEADZONE_PX = 13;
const FAST_SPEED_PX = 76;
const EDGE_LAUNCH_PX = 26;
const MAX_TETHER_PX = 108;

export interface MovementIntent {
  direction: GridPoint | null;
  speed: DrawSpeed;
  /** True when the player provides a clear deliberate impulse to leave a safe edge into open space */
  canLeaveBorder: boolean;
  /** Raw normalized drag vector for edge-assist when dragging diagonally along a border */
  rawDx: number;
  rawDy: number;
  source: 'pointer' | 'keyboard' | 'none';
}

/**
 * Invisible Floating Joystick (touch anywhere + mouse drag) with deadzone,
 * drag-distance speed control, 4/8-way snapping, edge-launch threshold, and keyboard fallback.
 */
export class FloatingJoystickInput {
  private targetEl: HTMLElement | null = null;
  private coordEl: HTMLElement | null = null;
  private geometry: GeometryMode = 'classic90';
  private enabled = true;

  // Pointer state
  private activePointerId: number | null = null;
  private anchorX = 0;
  private anchorY = 0;
  private currentX = 0;
  private currentY = 0;
  private visualOpacity = 0;
  private lastDirection: GridPoint | null = null;
  private lastSpeed: DrawSpeed = 'slow';
  private lastEdgeLocked = false;

  // Keyboard fallback state
  private pressedKeys = new Set<string>();
  private keyHoldStartedAt = 0;
  private lastKeyDirKey = '';

  // Callback on first user interaction (used to unlock Web Audio on mobile)
  private onFirstGesture?: () => void;

  constructor(onFirstGesture?: () => void) {
    this.onFirstGesture = onFirstGesture;
  }

  setGeometry(geometry: GeometryMode): void {
    this.geometry = geometry;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.activePointerId = null;
      this.pressedKeys.clear();
      this.lastDirection = null;
    }
  }

  attach(element: HTMLElement, coordElement?: HTMLElement): void {
    this.detach();
    this.targetEl = element;
    this.coordEl = coordElement ?? element;
    element.addEventListener('pointerdown', this.handlePointerDown, { passive: false });
    element.addEventListener('pointermove', this.handlePointerMove, { passive: false });
    element.addEventListener('pointerup', this.handlePointerUp, { passive: false });
    element.addEventListener('pointercancel', this.handlePointerUp, { passive: false });
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
  }

  detach(): void {
    if (this.targetEl) {
      this.targetEl.removeEventListener('pointerdown', this.handlePointerDown);
      this.targetEl.removeEventListener('pointermove', this.handlePointerMove);
      this.targetEl.removeEventListener('pointerup', this.handlePointerUp);
      this.targetEl.removeEventListener('pointercancel', this.handlePointerUp);
      this.targetEl = null;
      this.coordEl = null;
    }
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
  }

  private toLocalCoords(e: PointerEvent): { x: number; y: number } {
    const ref = this.coordEl ?? this.targetEl;
    if (!ref) return { x: e.clientX, y: e.clientY };
    const rect = ref.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.onFirstGesture?.();
    if (!this.enabled) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (e.target instanceof Element && e.target.closest('button, [data-ui-interactive="true"]')) {
      return;
    }

    e.preventDefault();
    const pos = this.toLocalCoords(e);
    this.activePointerId = e.pointerId;
    this.anchorX = pos.x;
    this.anchorY = pos.y;
    this.currentX = pos.x;
    this.currentY = pos.y;
    this.visualOpacity = Math.max(this.visualOpacity, 0.2);

    try {
      this.targetEl?.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors on synthetic events
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.activePointerId === null || e.pointerId !== this.activePointerId) return;
    if (!this.enabled) return;

    e.preventDefault();
    const pos = this.toLocalCoords(e);
    this.currentX = pos.x;
    this.currentY = pos.y;

    // Gentle tether pull so the player never has to drag excessively far to reverse direction
    const dx = this.currentX - this.anchorX;
    const dy = this.currentY - this.anchorY;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_TETHER_PX) {
      const pull = dist - MAX_TETHER_PX;
      this.anchorX += (dx / dist) * pull;
      this.anchorY += (dy / dist) * pull;
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.activePointerId === null || e.pointerId !== this.activePointerId) return;
    this.activePointerId = null;
    this.lastDirection = null;
    try {
      this.targetEl?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore release errors
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.onFirstGesture?.();
    if (!this.enabled) return;

    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'KeyW' ||
      code === 'KeyA' ||
      code === 'KeyS' ||
      code === 'KeyD'
    ) {
      e.preventDefault();
      this.pressedKeys.add(code);
    } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
      this.pressedKeys.add(code);
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.pressedKeys.delete(e.code);
  };

  private handleWindowBlur = (): void => {
    this.activePointerId = null;
    this.pressedKeys.clear();
  };

  private quantizeDirection(dx: number, dy: number): GridPoint {
    if (this.geometry === 'origami45') {
      // Strictly 45° diagonals only (NE, SE, SW, NW) — no horizontal or vertical directions
      return {
        x: dx >= 0 ? 1 : -1,
        y: dy >= 0 ? 1 : -1,
      };
    }

    if (Math.abs(dx) >= Math.abs(dy)) {
      return dx >= 0 ? { x: 1, y: 0 } : { x: -1, y: 0 };
    }
    return dy >= 0 ? { x: 0, y: 1 } : { x: 0, y: -1 };
  }

  /** Advance smooth opacity fading for the translucent anchor ring */
  update(dt: number, isOnBorder: boolean): void {
    const targetOpacity = this.activePointerId !== null ? 1 : 0;
    const rate = targetOpacity > this.visualOpacity ? 9.5 : 5.2;
    this.visualOpacity += (targetOpacity - this.visualOpacity) * Math.min(1, dt * rate);
    if (this.visualOpacity < 0.005 && targetOpacity === 0) {
      this.visualOpacity = 0;
    }

    if (this.activePointerId !== null) {
      const dist = Math.hypot(this.currentX - this.anchorX, this.currentY - this.anchorY);
      this.lastEdgeLocked = isOnBorder && dist >= DEADZONE_PX && dist < EDGE_LAUNCH_PX;
    } else {
      this.lastEdgeLocked = false;
    }
  }

  getIntent(nowMs: number): MovementIntent {
    if (!this.enabled) {
      return {
        direction: null,
        speed: 'slow',
        canLeaveBorder: false,
        rawDx: 0,
        rawDy: 0,
        source: 'none',
      };
    }

    // 1. Floating pointer joystick has priority when active
    if (this.activePointerId !== null) {
      const dx = this.currentX - this.anchorX;
      const dy = this.currentY - this.anchorY;
      const dist = Math.hypot(dx, dy);

      if (dist < DEADZONE_PX) {
        this.lastDirection = null;
        this.lastSpeed = 'slow';
        return {
          direction: null,
          speed: 'slow',
          canLeaveBorder: false,
          rawDx: 0,
          rawDy: 0,
          source: 'pointer',
        };
      }

      const dir = this.quantizeDirection(dx, dy);
      const speed: DrawSpeed = dist >= FAST_SPEED_PX ? 'fast' : 'slow';
      this.lastDirection = dir;
      this.lastSpeed = speed;

      return {
        direction: dir,
        speed,
        canLeaveBorder: dist >= EDGE_LAUNCH_PX,
        rawDx: dx / dist,
        rawDy: dy / dist,
        source: 'pointer',
      };
    }

    // 2. Keyboard fallback (Arrow keys / WASD + Shift for fast glide)
    let kx = 0;
    let ky = 0;
    if (this.pressedKeys.has('ArrowLeft') || this.pressedKeys.has('KeyA')) kx -= 1;
    if (this.pressedKeys.has('ArrowRight') || this.pressedKeys.has('KeyD')) kx += 1;
    if (this.pressedKeys.has('ArrowUp') || this.pressedKeys.has('KeyW')) ky -= 1;
    if (this.pressedKeys.has('ArrowDown') || this.pressedKeys.has('KeyS')) ky += 1;

    if (kx !== 0 || ky !== 0) {
      if (this.geometry === 'classic90' && kx !== 0 && ky !== 0) {
        // Keep last single axis cleanly when both axes pressed in 90° mode
        if (this.lastDirection && this.lastDirection.x !== 0) {
          ky = 0;
        } else {
          kx = 0;
        }
      }

      const dirKey = `${kx},${ky}`;
      if (dirKey !== this.lastKeyDirKey) {
        this.lastKeyDirKey = dirKey;
        this.keyHoldStartedAt = nowMs;
      }

      const speed: DrawSpeed =
        this.pressedKeys.has('ShiftLeft') || this.pressedKeys.has('ShiftRight') ? 'fast' : 'slow';
      const dir = { x: kx, y: ky };
      this.lastDirection = dir;
      this.lastSpeed = speed;

      // Subtle 75ms deliberate hold prevents accidental border departure on brief taps
      const canLeaveBorder = nowMs - this.keyHoldStartedAt >= 75;
      const mag = Math.hypot(kx, ky) || 1;

      return {
        direction: dir,
        speed,
        canLeaveBorder,
        rawDx: kx / mag,
        rawDy: ky / mag,
        source: 'keyboard',
      };
    }

    this.lastKeyDirKey = '';
    this.lastDirection = null;
    return {
      direction: null,
      speed: 'slow',
      canLeaveBorder: false,
      rawDx: 0,
      rawDy: 0,
      source: 'none',
    };
  }

  getVisualState(): JoystickVisualState {
    return {
      active: this.activePointerId !== null,
      anchorX: this.anchorX,
      anchorY: this.anchorY,
      currentX: this.currentX,
      currentY: this.currentY,
      opacity: this.visualOpacity,
      speed: this.lastSpeed,
      direction: this.lastDirection,
      edgeLocked: this.lastEdgeLocked,
    };
  }
}
