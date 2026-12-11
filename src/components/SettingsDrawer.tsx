import { X } from 'lucide-react';
import { THEME_ORDER, THEMES } from '../game/themes';
import { GameMode, GeometryMode, HudSnapshot, ThemeId, ThemePalette } from '../game/types';

interface SettingsDrawerProps {
  open: boolean;
  hud: HudSnapshot;
  theme: ThemePalette;
  onClose: () => void;
  onSetMode: (mode: GameMode) => void;
  onSetGeometry: (geometry: GeometryMode) => void;
  onSetTheme: (themeId: ThemeId) => void;
  onRestart: () => void;
}

export function SettingsDrawer({
  open,
  hud,
  theme,
  onClose,
  onSetMode,
  onSetGeometry,
  onSetTheme,
  onRestart,
}: SettingsDrawerProps) {
  const surfaceBg = theme.isDark
    ? 'rgba(18, 27, 36, 0.93)'
    : 'rgba(247, 244, 236, 0.95)';
  const subtleSurface = theme.isDark
    ? 'rgba(255, 255, 255, 0.06)'
    : 'rgba(39, 58, 46, 0.06)';
  const activeTabBg = theme.isDark
    ? 'rgba(255, 255, 255, 0.14)'
    : 'rgba(255, 255, 255, 0.94)';

  return (
    <div
      data-ui-interactive={open ? 'true' : undefined}
      className={`absolute inset-0 z-30 flex flex-col justify-end transition-opacity duration-200 ${
        open ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
      role="dialog"
      aria-modal={open}
      aria-hidden={!open}
      aria-label="Einstellungen"
    >
      {/* Calm dimmed backdrop */}
      <div
        onClick={onClose}
        className="absolute inset-0"
        style={{ backgroundColor: 'rgba(8, 12, 14, 0.36)' }}
      />

      {/* Bottom semi-transparent frosted drawer with smooth slide-up */}
      <div
        className={`relative z-10 w-full rounded-t-[24px] px-5 pt-5 pb-6 backdrop-blur-xl border-t transition-transform duration-200 ease-out ${
          open ? 'translate-y-0' : 'translate-y-8'
        }`}
        style={{
          backgroundColor: surfaceBg,
          borderColor: theme.passepartoutBorder,
          color: theme.hudText,
          paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))',
        }}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-[22px] font-medium tracking-wide">
            Einstellungen
          </h2>
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            onClick={onClose}
            aria-label="Schließen"
            className="w-10 h-10 -mr-2 flex items-center justify-center rounded-full transition-opacity hover:opacity-100 cursor-pointer"
            style={{ color: theme.hudText, opacity: 0.72 }}
          >
            <X className="w-5 h-5" strokeWidth={1.65} />
          </button>
        </div>

        <div className="space-y-4">
          {/* Spielmodus */}
          <div>
            <div className="flex items-baseline justify-between mb-1.5">
              <span className="text-[12px] font-medium tracking-wide" style={{ color: theme.hudMuted }}>
                Spielmodus
              </span>
              {hud.mode === 'fluss' && hud.highScore > 0 && (
                <span className="text-[11px] tabular-nums" style={{ color: theme.hudMuted }}>
                  Bestleistung {hud.highScore.toLocaleString('de-DE')}
                </span>
              )}
            </div>
            <div
              className="grid grid-cols-2 gap-1 p-1 rounded-xl"
              style={{ backgroundColor: subtleSurface }}
            >
              <button
                type="button"
                tabIndex={open ? 0 : -1}
                onClick={() => onSetMode('zen')}
                className="py-2.5 px-3 text-[13px] font-medium rounded-lg transition-all duration-150 whitespace-nowrap cursor-pointer"
                style={{
                  backgroundColor: hud.mode === 'zen' ? activeTabBg : 'transparent',
                  color: hud.mode === 'zen' ? theme.hudText : theme.hudMuted,
                }}
              >
                Zen
              </button>
              <button
                type="button"
                tabIndex={open ? 0 : -1}
                onClick={() => onSetMode('fluss')}
                className="py-2.5 px-3 text-[13px] font-medium rounded-lg transition-all duration-150 whitespace-nowrap cursor-pointer"
                style={{
                  backgroundColor: hud.mode === 'fluss' ? activeTabBg : 'transparent',
                  color: hud.mode === 'fluss' ? theme.hudText : theme.hudMuted,
                }}
              >
                Fluss
              </button>
            </div>
            <p className="mt-1.5 text-[11.5px] leading-relaxed" style={{ color: theme.hudMuted }}>
              {hud.mode === 'zen'
                ? 'Unbegrenztes Fließen ohne Zeitlimit und ohne Game Over.'
                : 'Endlose Levels mit Countdown, Zeitbonus-Punkten und steigender Herausforderung.'}
            </p>
          </div>

          {/* Linienführung */}
          <div>
            <span
              className="block text-[12px] font-medium tracking-wide mb-1.5"
              style={{ color: theme.hudMuted }}
            >
              Linienführung
            </span>
            <div
              className="grid grid-cols-2 gap-1 p-1 rounded-xl"
              style={{ backgroundColor: subtleSurface }}
            >
              <button
                type="button"
                tabIndex={open ? 0 : -1}
                onClick={() => onSetGeometry('classic90')}
                className="py-2.5 px-3 text-[13px] font-medium rounded-lg transition-all duration-150 whitespace-nowrap cursor-pointer"
                style={{
                  backgroundColor: hud.geometry === 'classic90' ? activeTabBg : 'transparent',
                  color: hud.geometry === 'classic90' ? theme.hudText : theme.hudMuted,
                }}
              >
                Klassisch 90°
              </button>
              <button
                type="button"
                tabIndex={open ? 0 : -1}
                onClick={() => onSetGeometry('origami45')}
                className="py-2.5 px-3 text-[13px] font-medium rounded-lg transition-all duration-150 whitespace-nowrap cursor-pointer"
                style={{
                  backgroundColor: hud.geometry === 'origami45' ? activeTabBg : 'transparent',
                  color: hud.geometry === 'origami45' ? theme.hudText : theme.hudMuted,
                }}
              >
                Origami 45°
              </button>
            </div>
            <p className="mt-1.5 text-[11.5px] leading-relaxed" style={{ color: theme.hudMuted }}>
              {hud.geometry === 'classic90'
                ? 'Ruhige, präzise Linien in den vier Hauptrichtungen.'
                : 'Reine 45°-Diagonalen ohne horizontale oder vertikale Linien.'}
            </p>
          </div>

          {/* Naturstimmung */}
          <div>
            <span
              className="block text-[12px] font-medium tracking-wide mb-1.5"
              style={{ color: theme.hudMuted }}
            >
              Naturstimmung
            </span>
            <div className="grid grid-cols-2 gap-2">
              {THEME_ORDER.map((id) => {
                const item = THEMES[id];
                const selected = hud.themeId === id;
                return (
                  <button
                    key={id}
                    type="button"
                    tabIndex={open ? 0 : -1}
                    onClick={() => onSetTheme(id)}
                    className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left transition-all duration-150 border cursor-pointer min-w-0"
                    style={{
                      backgroundColor: selected ? activeTabBg : subtleSurface,
                      borderColor: selected ? theme.hudAccent : 'transparent',
                      color: theme.hudText,
                    }}
                  >
                    <span
                      className="w-5 h-5 rounded-full shrink-0 border"
                      style={{
                        background: item.swatchGradient,
                        borderColor: theme.passepartoutBorder,
                      }}
                    />
                    <div className="min-w-0">
                      <span className="block text-[13px] font-medium leading-tight truncate">
                        {item.name}
                      </span>
                      <span
                        className="block text-[10px] leading-tight mt-0.5 truncate"
                        style={{ color: theme.hudMuted }}
                      >
                        {item.subtitle}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Actions */}
          <div className="pt-1.5 flex items-center gap-2.5">
            {hud.phase !== 'title' && (
              <button
                type="button"
                tabIndex={open ? 0 : -1}
                onClick={() => {
                  onRestart();
                  onClose();
                }}
                className="flex-1 py-3 px-4 rounded-xl text-[13px] font-medium transition-opacity hover:opacity-90 whitespace-nowrap cursor-pointer"
                style={{
                  backgroundColor: subtleSurface,
                  color: theme.hudText,
                }}
              >
                Neue Runde
              </button>
            )}
            <button
              type="button"
              tabIndex={open ? 0 : -1}
              onClick={onClose}
              className="flex-1 py-3 px-4 rounded-xl text-[13px] font-medium transition-opacity hover:opacity-90 whitespace-nowrap cursor-pointer"
              style={{
                backgroundColor: theme.hudAccent,
                color: '#FAF8F3',
              }}
            >
              {hud.phase === 'title' ? 'Fertig' : 'Weiterspielen'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
