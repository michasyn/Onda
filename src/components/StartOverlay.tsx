import { SlidersHorizontal } from 'lucide-react';
import { ThemePalette } from '../game/types';

interface StartOverlayProps {
  visible: boolean;
  theme: ThemePalette;
  onStart: () => void;
  onOpenSettings: () => void;
}

export function StartOverlay({
  visible,
  theme,
  onStart,
  onOpenSettings,
}: StartOverlayProps) {
  return (
    <div
      data-ui-interactive={visible ? 'true' : undefined}
      onClick={visible ? onStart : undefined}
      role="button"
      tabIndex={visible ? 0 : -1}
      aria-hidden={!visible}
      onKeyDown={(e) => {
        if (!visible) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onStart();
        }
      }}
      className={`absolute inset-0 z-20 flex flex-col items-center justify-between p-5 select-none transition-opacity duration-500 ease-out focus-visible:outline-none ${
        visible ? 'opacity-100 pointer-events-auto cursor-pointer' : 'opacity-0 pointer-events-none'
      }`}
      style={{
        background:
          'radial-gradient(circle at 50% 45%, rgba(0, 0, 0, 0.06) 0%, rgba(0, 0, 0, 0.34) 100%)',
      }}
      aria-label="Ondagami starten"
    >
      {/* Top bar with discreet settings icon */}
      <div className="w-full flex items-center justify-end">
        <button
          type="button"
          tabIndex={visible ? 0 : -1}
          onClick={(e) => {
            e.stopPropagation();
            onOpenSettings();
          }}
          aria-label="Einstellungen öffnen"
          className="w-11 h-11 flex items-center justify-center rounded-full transition-opacity duration-150 hover:opacity-100 active:scale-95 cursor-pointer"
          style={{
            color: '#F7F5EE',
            opacity: 0.78,
          }}
        >
          <SlidersHorizontal className="w-[19px] h-[19px]" strokeWidth={1.6} />
        </button>
      </div>

      {/* Center poetic title floating above the live undulating Onda */}
      <div
        className={`flex flex-col items-center text-center px-4 -mt-6 transition-transform duration-500 ease-out ${
          visible ? 'translate-y-0' : '-translate-y-2'
        }`}
      >
        <h1
          className="font-display text-[44px] sm:text-[48px] font-medium tracking-[0.22em] pl-[0.22em] leading-none text-balance"
          style={{
            color: '#F8F6F0',
            textShadow: '0 2px 24px rgba(0, 0, 0, 0.32)',
          }}
        >
          ONDAGAMI
        </h1>
        <p
          className="mt-3.5 text-[13px] tracking-[0.22em] pl-[0.22em] font-normal"
          style={{
            color: 'rgba(248, 246, 240, 0.78)',
          }}
        >
          Welle · Papier · Ruhe
        </p>
      </div>

      {/* Bottom gentle breathing prompt */}
      <div className="pb-6 flex flex-col items-center gap-2 text-center">
        <span
          className="animate-breathe text-[14px] font-medium tracking-[0.08em]"
          style={{ color: '#F8F6F0' }}
        >
          Tippen zum Starten
        </span>
        <span
          className="text-[11px] tracking-wide"
          style={{ color: 'rgba(248, 246, 240, 0.56)' }}
        >
          {theme.name} · {theme.subtitle}
        </span>
      </div>
    </div>
  );
}
