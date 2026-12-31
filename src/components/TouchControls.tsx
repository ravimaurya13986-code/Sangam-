import { ArrowUp, Car, Hand, Zap } from 'lucide-react';
import React, { useRef, useState } from 'react';

interface Props {
  isDriving: boolean;
  hasPrompt: boolean;
  onMove: (x: number, y: number) => void;
  onSprint: (active: boolean) => void;
  onJump: () => void;
  onInteract: () => void;
  onWave: () => void;
  onHorn: () => void;
}

export const TouchControls: React.FC<Props> = ({
  isDriving,
  hasPrompt,
  onMove,
  onSprint,
  onJump,
  onInteract,
  onWave,
  onHorn,
}) => {
  const baseRef = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const activePointer = useRef<number | null>(null);

  const updateStick = (clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.36;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const d = Math.hypot(dx, dy);
    if (d > maxR) {
      dx = (dx / d) * maxR;
      dy = (dy / d) * maxR;
    }
    setKnob({ x: dx, y: dy });
    onMove(dx / maxR, dy / maxR);
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-20 flex items-end justify-between px-4 md:hidden">
      {/* Virtual Joystick */}
      <div
        ref={baseRef}
        className="pointer-events-auto relative h-28 w-28 touch-none rounded-full border border-white/20 bg-slate-950/55"
        onPointerDown={(e) => {
          activePointer.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateStick(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (activePointer.current === e.pointerId) {
            updateStick(e.clientX, e.clientY);
          }
        }}
        onPointerUp={(e) => {
          if (activePointer.current === e.pointerId) {
            activePointer.current = null;
            setKnob({ x: 0, y: 0 });
            onMove(0, 0);
          }
        }}
        onPointerCancel={() => {
          activePointer.current = null;
          setKnob({ x: 0, y: 0 });
          onMove(0, 0);
        }}
      >
        <div
          className="absolute left-1/2 top-1/2 h-11 w-11 rounded-full bg-white/80 shadow"
          style={{
            transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))`,
          }}
        />
      </div>

      {/* Right touch action buttons */}
      <div className="pointer-events-auto flex flex-col items-end gap-2.5">
        <div className="flex items-center gap-2">
          {!isDriving && (
            <button
              type="button"
              onClick={onWave}
              className="flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-slate-950/70 text-white active:scale-95"
              aria-label="Wave"
            >
              <Hand className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onPointerDown={() => onSprint(true)}
            onPointerUp={() => onSprint(false)}
            onPointerLeave={() => onSprint(false)}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-slate-950/70 text-amber-300 active:scale-95"
            aria-label="Sprint"
          >
            <Zap className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          {isDriving ? (
            <button
              type="button"
              onClick={onHorn}
              className="flex h-12 w-12 items-center justify-center rounded-full border border-amber-300/35 bg-amber-500/25 text-xs font-bold text-amber-200 active:scale-95"
            >
              Horn
            </button>
          ) : (
            <button
              type="button"
              onClick={onJump}
              className="flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-slate-950/75 text-white active:scale-95"
              aria-label="Jump"
            >
              <ArrowUp className="h-5 w-5" />
            </button>
          )}

          <button
            type="button"
            onClick={onInteract}
            className={`flex h-14 w-14 items-center justify-center rounded-full border text-xs font-bold active:scale-95 ${
              isDriving || hasPrompt
                ? 'border-amber-300 bg-amber-500 text-slate-950'
                : 'border-white/20 bg-slate-950/70 text-slate-300'
            }`}
          >
            {isDriving ? <Car className="h-5 w-5" /> : 'E'}
          </button>
        </div>
      </div>
    </div>
  );
};
