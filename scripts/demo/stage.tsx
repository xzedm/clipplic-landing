// Recording stage: the landing page's HUD panel floating over a blurred "desktop",
// with a keystroke badge so viewers can follow along. Driven by record.mjs via window.stage.
/* eslint-disable react-refresh/only-export-components -- standalone entry, nothing imports it */
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { FloatingHUDView } from '../../src/components/FloatingHUDView';

type StageApi = { open: () => void; close: () => void; keys: (label: string | null) => void };
declare global {
  interface Window {
    stage: StageApi;
  }
}

function Stage() {
  const [open, setOpen] = useState(false);
  const [run, setRun] = useState(0); // remount the panel per take so it starts fresh
  const [keys, setKeys] = useState<string | null>(null);

  useEffect(() => {
    window.stage = {
      open: () => {
        setRun((r) => r + 1);
        setOpen(true);
      },
      close: () => setOpen(false),
      keys: setKeys
    };
  }, []);

  return (
    <div
      style={{
        width: 960,
        height: 540,
        position: 'relative',
        overflow: 'hidden',
        background: 'url(/bg-clipplic-poster.jpg) center 35% / cover'
      }}
    >
      {/* soften the wallpaper like a desktop behind a floating panel */}
      <div style={{ position: 'absolute', inset: 0, backdropFilter: 'blur(6px) saturate(1.05)', background: 'rgba(248,249,251,0.18)' }} />

      <div
        style={{
          position: 'absolute',
          left: 50,
          top: 22,
          width: 860,
          display: 'flex',
          justifyContent: 'center',
          transformOrigin: '50% 40%',
          transition: 'opacity 220ms ease, transform 260ms cubic-bezier(.2,.9,.25,1.15)',
          opacity: open ? 1 : 0,
          transform: open ? 'scale(1) translateY(0)' : 'scale(0.96) translateY(6px)'
        }}
      >
        {run > 0 && <FloatingHUDView key={run} isEmbedded autoFocusSearch />}
      </div>

      {/* keystroke badge */}
      <div
        style={{
          position: 'absolute',
          left: '50%',
          bottom: 20,
          transform: `translateX(-50%) translateY(${keys ? 0 : 8}px)`,
          opacity: keys ? 1 : 0,
          transition: 'opacity 160ms ease, transform 160ms ease'
        }}
        className="px-3 py-1.5 rounded-xl bg-slate-950/80 backdrop-blur-md text-white font-mono text-[15px] tracking-wider shadow-lg"
      >
        {keys ?? ' '}
      </div>
    </div>
  );
}

document.body.style.margin = '0';
createRoot(document.getElementById('root')!).render(<Stage />);
