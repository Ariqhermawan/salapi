"use client";

import { useEffect, useRef, useState } from "react";

// The landing's "Silk Drift" waves (public/landing/landing.js, the hero's WebGL2 shader), for a card. Only the colours
// and the scale differ: the card is blue from the app's own family (#12279a to #2f5cf0, owner 13 Dec 2026, "terlalu
// kontras" on navy), and `u_scale` is a fixed span in CSS px instead of the window's height, so a small card shows one
// or two big soft folds as a crop of the landing does. No WebGL2: the canvas stays empty and the card's own CSS
// background shows. Reduced motion: one still frame, as the landing draws. Off screen or in a hidden tab: no frames.
// `palette="landing"` is the landing's own field (the guest welcome, Ariq 18 Dec 2026): its colours, and one unit per
// canvas height as the landing's window. A lost WebGL context paints the canvas white (grey under a scrim, seen in the
// desktop app's preview on 18 Dec 2026), so the canvas goes and the CSS background behind it shows. `palette="pale"` is the
// same field in pale blues with a white sheen, for the welcome's Light theme (Welcome A v2 mockup, SILK.pale).
const VERT = `#version 300 es
in vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }`;
const FRAG = `#version 300 es
precision highp float;
uniform vec2 u_resolution; uniform float u_time; uniform float u_scale; uniform vec3 u_deep; uniform vec3 u_mid; uniform vec3 u_sheen;
out vec4 fragColor;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float folds(vec2 p, float t) {
  p.x += 0.42 * sin(p.y * 1.4 + t * 0.32); p.y += 0.34 * cos(p.x * 1.7 - t * 0.26);
  float a = sin(p.x * 2.1 + p.y * 2.9 + t * 0.55);
  float b = sin(p.x * 4.9 - p.y * 2.2 + a * 1.5 - t * 0.42);
  float c = sin((p.x + p.y) * 3.6 + b * 1.7 + t * 0.23);
  return a * 0.45 + b * 0.35 + c * 0.2;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / u_scale;
  float ang = -0.35; float cs = cos(ang), sn = sin(ang);
  vec2 p = mat2(cs, -sn, sn, cs) * uv * 2.4; float f = folds(p, u_time);
  float lift = smoothstep(-1.1, 0.9, f); float crest = pow(clamp(f * 0.5 + 0.5, 0.0, 1.0), 3.0);
  vec3 col = mix(u_deep, u_mid, lift); col = mix(col, u_sheen, crest * 0.45); col = mix(col, u_sheen, pow(crest, 4.0) * 0.35);
  col *= 1.0 - 0.3 * dot(uv, uv); float g = hash(gl_FragCoord.xy + fract(u_time * 0.37) * 61.7);
  col += (g - 0.5) * 0.045; fragColor = vec4(col, 1.0);
}`;
/** The span, in CSS px, that one unit of the landing's field covers (its window height there). */
const SCALE = 225;
const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
};

/** The landing's colours (public/landing/landing.js): deep, mid, and the sheen mixed 65% from #eef2ff to #5b8cff, unless a
 *  palette names its own. */
const PALETTES: Record<"vault" | "landing" | "pale", { deep: string; mid: string; sheen?: string }> = {
  vault: { deep: "#12279a", mid: "#2f5cf0" },
  landing: { deep: "#08102e", mid: "#2448d6" },
  pale: { deep: "#d3ddff", mid: "#eef2ff", sheen: "#ffffff" },
};

export default function SilkDrift({ className, palette = "vault", paused = false }: { className?: string;
  palette?: keyof typeof PALETTES;
  /** Held on the frame it shows (a popup over it), and moving again when false. */
  paused?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [lost, setLost] = useState(false);
  const held = useRef(paused);
  const rerun = useRef<() => void>(() => {});
  useEffect(() => { held.current = paused; rerun.current(); }, [paused]);
  useEffect(() => {
    const canvas = ref.current;
    // alpha: an unpainted canvas stays clear, so the card's own blue shows until the first frame (or without WebGL2).
    const gl = canvas?.getContext("webgl2", { antialias: false });
    if (!canvas || !gl) return;
    if (gl.isContextLost()) { setLost(true); return; }
    const onLost = (event: Event) => { event.preventDefault(); setLost(true); };
    canvas.addEventListener("webglcontextlost", onLost);
    const shader = (type: number, source: string) => {
      const made = gl.createShader(type);
      if (!made) return null;
      gl.shaderSource(made, source); gl.compileShader(made);
      return gl.getShaderParameter(made, gl.COMPILE_STATUS) ? made : null;
    };
    const vert = shader(gl.VERTEX_SHADER, VERT), frag = shader(gl.FRAGMENT_SHADER, FRAG), program = gl.createProgram();
    if (!vert || !frag || !program) return () => canvas.removeEventListener("webglcontextlost", onLost);
    gl.attachShader(program, vert); gl.attachShader(program, frag); gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return () => canvas.removeEventListener("webglcontextlost", onLost);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    const sheen = rgb("#eef2ff"), accent = rgb("#5b8cff");
    const colours = PALETTES[palette];
    gl.uniform3fv(uniform("u_deep"), rgb(colours.deep)); gl.uniform3fv(uniform("u_mid"), rgb(colours.mid));
    gl.uniform3fv(uniform("u_sheen"), colours.sheen ? rgb(colours.sheen) : sheen.map((value, index) => value + (accent[index] - value) * 0.65));
    // Device pixels, at most 2 per CSS px: the folds keep the board's size and the grain stays fine on a phone.
    const density = Math.min(2, window.devicePixelRatio || 1);
    const scale = uniform("u_scale");
    if (palette === "vault") gl.uniform1f(scale, SCALE * density);
    const time = uniform("u_time"), resolution = uniform("u_resolution");
    // The size this program was last given: a run of this effect again (React Strict Mode, a new palette) has a new
    // program on a canvas already the right size, and must still give it the size and scale.
    let sized = "";
    const draw = (seconds: number) => {
      if (gl.isContextLost()) return;
      const width = Math.max(1, Math.round(canvas.clientWidth * density)), height = Math.max(1, Math.round(canvas.clientHeight * density));
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
      if (sized !== `${width}x${height}`) {
        sized = `${width}x${height}`;
        gl.viewport(0, 0, width, height); gl.uniform2f(resolution, width, height);
        if (palette !== "vault") gl.uniform1f(scale, height);
      }
      gl.uniform1f(time, seconds); gl.drawArrays(gl.TRIANGLES, 0, 6);
    };
    // No loseContext() on cleanup: a canvas hands back the same context, so an effect run again (React Strict Mode)
    // would get a lost one. The context goes with its canvas.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      draw(5);
      return () => canvas.removeEventListener("webglcontextlost", onLost);
    }
    let frame = 0, onScreen = true, seconds = 0, last = performance.now();
    // Time runs only while frames are drawn, so a pause holds the folds where they are and play goes on from there.
    const tick = (now: number) => { seconds += Math.min(0.1, (now - last) / 1000); last = now; draw(seconds); frame = requestAnimationFrame(tick); };
    const run = () => {
      cancelAnimationFrame(frame);
      if (onScreen && !document.hidden && !held.current && !gl.isContextLost()) { last = performance.now(); frame = requestAnimationFrame(tick); }
    };
    rerun.current = run;
    const observer = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; run(); });
    observer.observe(canvas);
    document.addEventListener("visibilitychange", run);
    draw(0);
    run();
    return () => {
      rerun.current = () => {};
      cancelAnimationFrame(frame); observer.disconnect(); document.removeEventListener("visibilitychange", run);
      canvas.removeEventListener("webglcontextlost", onLost);
    };
  }, [palette]);
  return lost ? null : <canvas ref={ref} className={className} aria-hidden="true" />;
}
