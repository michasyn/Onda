import { SlidersHorizontal, Volume2, VolumeX } from 'lucide-react';
import { HudSnapshot, ThemePalette } from '../game/types';

interface MinimalHudProps {
  hud: HudSnapshot;
  theme: ThemePalette;
  onToggleMute: () => void;
  onOpenSettings: () => void;
}

export function MinimalHud({
  hud,
  theme,
  onToggleMute,
  onOpenSettings,
}: MinimalHudProps) {
  const progressClamped = Math.min(100, Math.max(0, hud.claimedPercent));
  const displayPercent = Math.floor(progressClamped);

  return (
    <header
      className="w-full shrink-0 transition-opacity duration-500 ease-out"
      style={{
        opacity: hud.hudHidden || hud.phase === 'title' ? 0 : 1,
        pointerEvents: hud.hudHidden || hud.phase === 'title' ? 'none' : 'auto',
      }}
      aria-hidden={hud.hudHidden || hud.phase === 'title'}
    >
      {/* Primary single-line serene HUD */}
      <div className="flex items-center justify-between gap-3 h-10">
        {/* Left: slender progress bar with 75% marker & tabular percentage */}
        <div className="flex items-center gap-2.5 min-w-[104px] shrink-0">
          <div
            className="relative h-[3px] w-16 rounded-full overflow-visible"
            style={{ backgroundColor: theme.hudTrack }}
            role="progressbar"
            aria-valuenow={displayPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Umschlossene Fläche"
          >
            <div
              className="h-full rounded-full transition-[width] duration-300 ease-out"
              style={{
                width: `${progressClamped}%`,
                backgroundColor: theme.hudAccent,
              }}
            />
            {/* 75% target tick mark */}
            <div
              className="absolute top-1/2 -translate-y-1/2 w-[1.5px] h-2.5 rounded-full"
              style={{
                left: `${hud.targetPercent}%`,
                backgroundColor: theme.hudMuted,
              }}
            />
          </div>
          <span
            className="text-xs font-medium tabular-nums tracking-tight whitespace-nowrap"
            style={{ color: theme.hudText }}
          >
            {displayPercent}%
          </span>
        </div>

        {/* Center: current nature mood name (+ Level badge in Fluss mode) */}
        <div className="flex-1 text-center min-w-0">
          <span
            className="font-display text-[17px] font-medium tracking-wide truncate block"
            style={{ color: theme.hudText }}
          >
            {hud.mode === 'fluss' ? `Level ${hud.roundNumber} · ${hud.themeName}` : hud.themeName}
          </span>
        </div>

        {/* Right: discreet sound & settings icons */}
        <div className="flex items-center justify-end gap-0.5 min-w-[84px] shrink-0">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={hud.muted ? 'Ton einschalten' : 'Ton ausschalten'}
            className="w-10 h-10 flex items-center justify-center rounded-full transition-opacity duration-150 hover:opacity-100 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 cursor-pointer"
            style={{
              color: theme.hudText,
              opacity: hud.muted ? 0.45 : 0.78,
            }}
          >
            {hud.muted ? (
              <VolumeX className="w-[18px] h-[18px]" strokeWidth={1.65} />
            ) : (
              <Volume2 className="w-[18px] h-[18px]" strokeWidth={1.65} />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Einstellungen öffnen"
            className="w-10 h-10 flex items-center justify-center rounded-full transition-opacity duration-150 hover:opacity-100 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 cursor-pointer"
            style={{
              color: theme.hudText,
              opacity: 0.78,
            }}
          >
            <SlidersHorizontal className="w-[18px] h-[18px]" strokeWidth={1.65} />
          </button>
        </div>
      </div>

      {/* Fluss-Modus row: Live Score + Reverse-Running Countdown Bar + 4 Light Sparks */}
      {hud.mode === 'fluss' && (() => {
        const timeRatio =
          hud.timeLimitSec > 0
            ? Math.max(0, Math.min(1, hud.timeRemainingSec / hud.timeLimitSec))
            : 0;
        const isLowTime = hud.timeRemainingSec <= 12 && hud.timeRemainingSec > 0;
        const isCritical = hud.timeRemainingSec <= 6 && hud.timeRemainingSec > 0;
        const barColor = isCritical
          ? '#E0534F'
          : isLowTime
            ? '#E89B3C'
            : theme.hudAccent;
        const secsDisplay = Math.ceil(Math.max(0, hud.timeRemainingSec));

        return (
          <div
            className="flex flex-col gap-1.5 pb-1.5 pt-0.5 px-0.5"
            style={{ color: theme.hudMuted }}
          >
            <div className="flex items-center justify-between text-[11px] leading-none">
              <div className="flex items-center gap-2 tabular-nums">
                <span className="font-semibold" style={{ color: theme.hudText }}>
                  {hud.score.toLocaleString('de-DE')} Pkt.
                </span>
                {hud.lastCaptureLabel && (
                  <span
                    className="font-semibold transition-opacity duration-300"
                    style={{ color: theme.hudAccent }}
                  >
                    {hud.lastCaptureLabel}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <span
                  className={`text-[11px] font-medium tabular-nums ${isCritical ? 'animate-pulse' : ''}`}
                  style={{ color: isLowTime ? barColor : theme.hudMuted }}
                  aria-label={`Verbleibende Zeit: ${secsDisplay} Sekunden`}
                >
                  {secsDisplay}s
                </span>

                <div
                  className="flex items-center gap-1.5"
                  aria-label={`${hud.sparks} von ${hud.maxSparks} Lichtfunken verbleibend`}
                >
                  {Array.from({ length: hud.maxSparks }).map((_, idx) => {
                    const active = idx < hud.sparks;
                    return (
                      <span
                        key={idx}
                        className="block w-1.5 h-1.5 rounded-full transition-all duration-300"
                        style={{
                          backgroundColor: active ? theme.hudAccent : theme.hudTrack,
                          boxShadow: active ? `0 0 6px ${theme.hudAccent}` : 'none',
                          transform: active ? 'scale(1)' : 'scale(0.85)',
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Reverse-running level countdown bar */}
            <div
              className="relative h-[4px] w-full rounded-full overflow-hidden"
              style={{ backgroundColor: theme.hudTrack }}
              role="progressbar"
              aria-valuenow={secsDisplay}
              aria-valuemin={0}
              aria-valuemax={Math.round(hud.timeLimitSec)}
              aria-label="Verbleibende Levelzeit"
            >
              <div
                className="h-full rounded-full transition-colors duration-300"
                style={{
                  width: `${timeRatio * 100}%`,
                  backgroundColor: barColor,
                  boxShadow: isLowTime ? `0 0 8px ${barColor}` : 'none',
                }}
              />
            </div>
          </div>
        );
      })()}
    </header>
  );
}
