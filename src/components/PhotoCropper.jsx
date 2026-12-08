import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import { clampPan, drawPhoto } from '../services/photoService';

// Square crop editor: drag to position, zoom, rotate. Output is rendered by the caller
// with renderSquarePhoto(img, state) → 800×800 JPEG.
const VIEW = 320;
export default function PhotoCropper({ img, state, onChange }) {
  const ref = useRef(null);
  const drag = useRef(null);
  const [focus, setFocus] = useState(false);

  useEffect(() => {
    const c = ref.current; if (!c || !img) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = VIEW * dpr; c.height = VIEW * dpr;
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, VIEW, VIEW);
    // state offsets are in 800px output space → scale to the view
    const k = VIEW / 800;
    drawPhoto(ctx, img, { ...state, x: state.x * k, y: state.y * k }, VIEW);
  }, [img, state]);

  const set = useCallback((patch) => onChange(clampPan(img, { ...state, ...patch }, 800)), [img, state, onChange]);

  const onDown = (e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, sx: state.x, sy: state.y }; };
  const onMove = (e) => {
    if (!drag.current) return;
    const k = 800 / (ref.current.getBoundingClientRect().width || VIEW);
    set({ x: drag.current.sx + (e.clientX - drag.current.x) * k, y: drag.current.sy + (e.clientY - drag.current.y) * k });
  };
  const onUp = () => { drag.current = null; };
  const onKey = (e) => {
    const step = 20;
    if (e.key === 'ArrowLeft') set({ x: state.x - step }); else if (e.key === 'ArrowRight') set({ x: state.x + step });
    else if (e.key === 'ArrowUp') set({ y: state.y - step }); else if (e.key === 'ArrowDown') set({ y: state.y + step });
    else if (e.key === '+' || e.key === '=') set({ zoom: Math.min(4, state.zoom + 0.1) }); else if (e.key === '-') set({ zoom: Math.max(1, state.zoom - 0.1) });
    else return;
    e.preventDefault();
  };

  return (
    <div className="space-y-3" data-testid="photo-cropper">
      <div className={`mx-auto w-full max-w-[320px] overflow-hidden rounded-2xl border-2 ${focus ? 'border-turq' : 'border-ocean/20'}`}>
        <canvas ref={ref} className="block aspect-square w-full touch-none cursor-grab active:cursor-grabbing" tabIndex={0}
                aria-label="Photo preview. Drag or use arrow keys to position; plus and minus to zoom."
                onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
                onKeyDown={onKey} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} />
      </div>
      <div className="flex items-center gap-2">
        <button type="button" className="btn-icon" aria-label="Zoom out" onClick={() => set({ zoom: Math.max(1, state.zoom - 0.15) })}><ZoomOut className="h-5 w-5" /></button>
        <input type="range" min="1" max="4" step="0.01" value={state.zoom} aria-label="Zoom"
               onChange={(e) => set({ zoom: Number(e.target.value) })} className="flex-1 accent-[#005578]" data-testid="photo-zoom" />
        <button type="button" className="btn-icon" aria-label="Zoom in" onClick={() => set({ zoom: Math.min(4, state.zoom + 0.15) })}><ZoomIn className="h-5 w-5" /></button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn btn-secondary" onClick={() => set({ rotation: state.rotation - 90, x: 0, y: 0 })}><RotateCcw className="h-4 w-4" aria-hidden="true" /> Rotate left</button>
        <button type="button" className="btn btn-secondary" onClick={() => set({ rotation: state.rotation + 90, x: 0, y: 0 })} data-testid="photo-rotate"><RotateCw className="h-4 w-4" aria-hidden="true" /> Rotate right</button>
      </div>
    </div>
  );
}
