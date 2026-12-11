import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Crown, Sparkles, Timer, Zap } from 'lucide-react';
import { LevelSummary, ThemePalette } from '../game/types';

interface LevelCelebrationOverlayProps {
  summary: LevelSummary;
  theme: ThemePalette;
  onNextLevel: () => void;
  onScoreTick: (progress01: number) => void;
  onGrandTotalReached: (isNewHighScore: boolean) => void;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Celebratory "Tamtam" level-complete tally overlay for Fluss-Modus.
 * Animates each score component (Area, Speed/Time Bonus, Surplus) and rolls up the
 * grand total with sparkling accents, audio ticks, and a tap-to-continue button
 * while keeping the player's newly painted watercolor artwork visible behind it.
 */
export function LevelCelebrationOverlay({
  summary,
  theme,
  onNextLevel,
  onScoreTick,
  onGrandTotalReached,
}: LevelCelebrationOverlayProps) {
  const [elapsedSec, setElapsedSec] = useState(0);
  const grandPlayedRef = useRef(false);
  const lastTickRef = useRef(0);

  // Choreographed timeline (in seconds)
  const areaStart = 0.25;
  const areaDur = 0.55;
  const timeStart = 0.72;
  const timeDur = 0.75;
  const hasExtra = summary.extraBonus > 0;
  const extraStart = 1.38;
  const extraDur = 0.42;
  const totalStart = hasExtra ? 1.72 : 1.42;
  const totalDur = 0.72;
  const totalEnd = totalStart + totalDur;

  useEffect(() => {
    grandPlayedRef.current = false;
    lastTickRef.current = 0;
    const startMs = performance.now();
    let rafId = 0;

    const frame = (nowMs: number) => {
      const sec = (nowMs - startMs) / 1000;
      setElapsedSec(sec);

      // Trigger crystalline score-counting ticks during active roll-up phases
      const isCounting =
        (sec >= areaStart && sec <= areaStart + areaDur) ||
        (sec >= timeStart && sec <= timeStart + timeDur) ||
        (hasExtra && sec >= extraStart && sec <= extraStart + extraDur) ||
        (sec >= totalStart && sec <= totalEnd);

      if (isCounting && sec - lastTickRef.current >= 0.085) {
        lastTickRef.current = sec;
        onScoreTick(clamp01((sec - areaStart) / (totalEnd - areaStart)));
      }

      if (!grandPlayedRef.current && sec >= totalEnd) {
        grandPlayedRef.current = true;
        onGrandTotalReached(summary.isNewHighScore);
      }

      if (sec < totalEnd + 0.6) {
        rafId = requestAnimationFrame(frame);
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [
    summary,
    hasExtra,
    totalStart,
    totalEnd,
    onScoreTick,
    onGrandTotalReached,
  ]);

  const areaT = easeOutCubic(clamp01((elapsedSec - areaStart) / areaDur));
  const timeT = easeOutCubic(clamp01((elapsedSec - timeStart) / timeDur));
  const extraT = easeOutCubic(clamp01((elapsedSec - extraStart) / extraDur));
  const totalT = easeOutCubic(clamp01((elapsedSec - totalStart) / totalDur));
  const finished = elapsedSec >= totalEnd;

  const displayArea = Math.round(summary.areaPoints * areaT);
  const displayTime = Math.round(summary.timeBonus * timeT);
  const displayExtra = Math.round(summary.extraBonus * extraT);
  const displayGrand = Math.round(
    summary.scoreBeforeLevel + (summary.newTotalScore - summary.scoreBeforeLevel) * totalT,
  );
  const displayLevelGain = Math.round(
    summary.levelTotal * easeOutCubic(clamp01((elapsedSec - areaStart) / (totalEnd - areaStart))),
  );

  const speedLabel =
    summary.speedTier === 'blitz'
      ? 'Blitzschnell!'
      : summary.speedTier === 'flink'
        ? 'Rasant!'
        : 'Geschafft!';

  const accentGold = '#F5C95B';
  const accentGlow = theme.slowWashes[0] || accentGold;

  return (
    <div
      data-ui-interactive="true"
      className="absolute inset-0 z-20 flex flex-col items-center justify-center px-5 py-6 overflow-hidden"
      style={{
        background:
          'radial-gradient(circle at 50% 38%, rgba(16, 20, 28, 0.44) 0%, rgba(10, 13, 19, 0.72) 100%)',
        backdropFilter: 'blur(4px)',
      }}
    >
      {/* Subtle rotating sunlit burst behind the score card */}
      <div
        className="pointer-events-none absolute w-[360px] h-[360px] rounded-full opacity-35 transition-transform duration-1000"
        style={{
          background: `radial-gradient(circle, ${accentGlow}55 0%, ${theme.slowWashes[2] || accentGold}22 42%, transparent 72%)`,
          transform: `scale(${finished ? 1.18 : 0.92 + totalT * 0.25})`,
        }}
      />

      {/* Celebratory glass card */}
      <div
        className="relative w-full max-w-[340px] rounded-[24px] px-5 pt-5 pb-5 text-[#FAF7F0] border shadow-2xl transition-all duration-500"
        style={{
          backgroundColor: 'rgba(18, 22, 32, 0.84)',
          borderColor: finished ? 'rgba(245, 201, 91, 0.55)' : 'rgba(255, 255, 255, 0.16)',
          boxShadow: finished
            ? '0 22px 60px rgba(0, 0, 0, 0.52), 0 0 36px rgba(245, 201, 91, 0.22)'
            : '0 20px 50px rgba(0, 0, 0, 0.44)',
        }}
      >
        {/* Top banner */}
        <div className="flex flex-col items-center text-center">
          <div
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.2em] uppercase mb-1"
            style={{ color: accentGold }}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{speedLabel}</span>
            <Sparkles className="w-3.5 h-3.5" />
          </div>

          <h2 className="font-display text-[32px] font-semibold leading-tight tracking-[0.06em] text-[#FFFDF7]">
            Level {summary.level}
          </h2>
          <p className="text-[12px] tracking-wide text-[#FAF7F0]/65 mt-0.5">
            {summary.themeName} · {Math.floor(summary.claimedPercent)}% erobert
          </p>
        </div>

        {/* Animated score breakdown rows */}
        <div className="mt-4 space-y-2">
          {/* Row 1: Captured Area Points */}
          <div
            className="flex items-center justify-between px-3.5 py-2.5 rounded-xl border transition-all duration-300"
            style={{
              backgroundColor: 'rgba(255, 255, 255, 0.06)',
              borderColor: 'rgba(255, 255, 255, 0.08)',
              opacity: elapsedSec >= areaStart - 0.05 ? 1 : 0,
              transform: elapsedSec >= areaStart - 0.05 ? 'translateY(0)' : 'translateY(8px)',
            }}
          >
            <div className="flex items-center gap-2 text-[12.5px] text-[#FAF7F0]/85">
              <Zap className="w-3.5 h-3.5 shrink-0" style={{ color: theme.slowWashes[0] }} />
              <span>Flächenpunkte</span>
            </div>
            <span className="text-[14px] font-semibold tabular-nums text-[#FFFDF7]">
              +{displayArea.toLocaleString('de-DE')}
            </span>
          </div>

          {/* Row 2: Speed / Time Bonus (hero highlight!) */}
          <div
            className="flex items-center justify-between px-3.5 py-2.5 rounded-xl border transition-all duration-300"
            style={{
              backgroundColor: 'rgba(245, 201, 91, 0.14)',
              borderColor: 'rgba(245, 201, 91, 0.34)',
              opacity: elapsedSec >= timeStart - 0.05 ? 1 : 0,
              transform: elapsedSec >= timeStart - 0.05 ? 'translateY(0)' : 'translateY(8px)',
            }}
          >
            <div className="flex items-center gap-2 text-[12.5px] font-medium text-[#FFF6DC]">
              <Timer className="w-3.5 h-3.5 shrink-0" style={{ color: accentGold }} />
              <span>
                Zeitbonus{' '}
                <span className="text-[11px] opacity-75 tabular-nums">
                  ({summary.timeRemainingSec.toFixed(1).replace('.', ',')}s)
                </span>
              </span>
            </div>
            <span
              className="text-[15px] font-bold tabular-nums"
              style={{ color: accentGold }}
            >
              +{displayTime.toLocaleString('de-DE')}
            </span>
          </div>

          {/* Row 3: Surplus > 75% Bonus (only when earned) */}
          {hasExtra && (
            <div
              className="flex items-center justify-between px-3.5 py-2 rounded-xl border transition-all duration-300"
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                borderColor: 'rgba(255, 255, 255, 0.08)',
                opacity: elapsedSec >= extraStart - 0.05 ? 1 : 0,
                transform: elapsedSec >= extraStart - 0.05 ? 'translateY(0)' : 'translateY(8px)',
              }}
            >
              <span className="text-[12px] text-[#FAF7F0]/80">
                Überschuss (+{summary.extraPercent}%)
              </span>
              <span className="text-[13.5px] font-semibold tabular-nums text-[#FFFDF7]">
                +{displayExtra.toLocaleString('de-DE')}
              </span>
            </div>
          )}
        </div>

        {/* Grand Total Score Roll-Up */}
        <div
          className="mt-4 pt-3.5 border-t flex flex-col items-center text-center"
          style={{ borderColor: 'rgba(255, 255, 255, 0.14)' }}
        >
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-[#FAF7F0]/60">
            <span>Gesamtpunkte</span>
            <span
              className="font-semibold tabular-nums"
              style={{ color: accentGold }}
            >
              (+{displayLevelGain.toLocaleString('de-DE')})
            </span>
          </div>

          <div
            className="mt-1 font-display text-[44px] font-semibold leading-none tabular-nums tracking-tight transition-transform duration-300"
            style={{
              color: finished ? '#FFFDF5' : '#FAF7F0',
              transform: finished ? 'scale(1.06)' : 'scale(1)',
              textShadow: finished ? '0 0 24px rgba(245, 201, 91, 0.45)' : 'none',
            }}
          >
            {displayGrand.toLocaleString('de-DE')}
          </div>

          {/* New High Score triumph ribbon */}
          {summary.isNewHighScore && (
            <div
              className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.16em] uppercase transition-all duration-300"
              style={{
                color: accentGold,
                opacity: finished ? 1 : 0,
                transform: finished ? 'scale(1)' : 'scale(0.85)',
              }}
            >
              <Crown className="w-3.5 h-3.5" />
              <span>Neuer Rekord!</span>
            </div>
          )}
        </div>

        {/* Next Level Challenge Teaser */}
        {summary.nextLevelHint && (
          <p
            className="mt-3 text-center text-[11.5px] leading-snug px-2"
            style={{ color: 'rgba(250, 247, 240, 0.72)' }}
          >
            {summary.nextLevelHint}
          </p>
        )}

        {/* Tap to continue to next level */}
        <button
          type="button"
          onClick={onNextLevel}
          className="mt-4 w-full py-3.5 px-5 rounded-xl text-[14px] font-semibold flex items-center justify-center gap-2 transition-all duration-200 active:scale-[0.98] cursor-pointer"
          style={{
            background: `linear-gradient(135deg, ${accentGold} 0%, ${theme.slowWashes[0] || '#E89B3C'} 100%)`,
            color: '#1A1710',
            boxShadow: '0 8px 24px rgba(245, 201, 91, 0.28)',
          }}
        >
          <span>Weiter zu Level {summary.level + 1}</span>
          <ArrowRight className="w-4 h-4" strokeWidth={2.2} />
        </button>
      </div>
    </div>
  );
}
