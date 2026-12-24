// Ported from React Bits "ClickSpark" (https://github.com/DavidHDev/react-bits; MIT + Commons Clause, (c) 2026 David
// Haz; its notice is ./LICENSE.md). Its default burst (eight lines, ease-out, fading at the end) as one call instead of
// a wrapper, so a switch sparks only when it turns on (owner request, 14 Dec 2026). One canvas over the element for
// the burst's half second, then removed; nothing in the layout moves. Reduced motion: no burst.

const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const smoothstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function sparkAt(target: Element | null, { color = "#335cff", count = 8, offset = 14, radius = 16, size = 9, width = 2, duration = 480 } = {}) {
  if (!target || typeof window === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const rect = target.getBoundingClientRect();
  // Not drawn at this size (Add money's radios on a short phone): its place would be the screen's top left corner.
  if (!rect.width) return;
  const reach = offset + radius + size + 4;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.ceil(reach * 2 * ratio);
  Object.assign(canvas.style, { position: "fixed", left: `${rect.left + rect.width / 2 - reach}px`, top: `${rect.top + rect.height / 2 - reach}px`,
    width: `${reach * 2}px`, height: `${reach * 2}px`, pointerEvents: "none", zIndex: "1000" });
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  document.body.appendChild(canvas);
  ctx.scale(ratio, ratio);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  const start = performance.now();
  const frame = (now: number) => {
    const p = (now - start) / duration;
    ctx.clearRect(0, 0, reach * 2, reach * 2);
    if (p >= 1) return canvas.remove();
    const distance = offset + radius * ease(p), length = Math.max(0.01, size * Math.pow(1 - p, 1.6));
    ctx.globalAlpha = 1 - smoothstep(0.55, 1, p);
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const angle = (2 * Math.PI * i) / count - Math.PI / 2;
      ctx.moveTo(reach + Math.cos(angle) * distance, reach + Math.sin(angle) * distance);
      ctx.lineTo(reach + Math.cos(angle) * (distance + length), reach + Math.sin(angle) * (distance + length));
    }
    ctx.stroke();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  // A hidden tab pauses animation frames: the canvas still goes.
  window.setTimeout(() => canvas.remove(), duration + 250);
}
