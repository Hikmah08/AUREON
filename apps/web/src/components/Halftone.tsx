"use client";

import { useEffect, useRef } from "react";
import { useTheme } from "@/lib/preferences";

/* An original, code-drawn halftone sphere: a dot grid whose dot size follows
   the light on a slowly turning, cratered surface. */

const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

function hash(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function noise(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = smoothstep(0, 1, x - ix);
  const fy = smoothstep(0, 1, y - iy);
  const fz = smoothstep(0, 1, z - iz);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const plane = (dz: number) =>
    mix(
      mix(hash(ix, iy, iz + dz), hash(ix + 1, iy, iz + dz), fx),
      mix(hash(ix, iy + 1, iz + dz), hash(ix + 1, iy + 1, iz + dz), fx),
      fy,
    );
  return mix(plane(0), plane(1), fz);
}

type Scene = {
  /** Direction of the light in degrees: 180 is unlit, 0 is fully lit. */
  phase: number;
  turn: number;
  seed: number;
  /** Keeps the left side clear so text can sit on top of it. */
  clearLeft: boolean;
};

/** Dot strength from 0 to 1 at a point where the sphere has radius 1. */
function strength(x: number, y: number, scene: Scene): number {
  const radius = Math.hypot(x, y);
  if (radius > 1.14) return 0;
  const edge = Math.max(1, radius);
  const nx = x / edge;
  const ny = y / edge;
  const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));

  const angle = (scene.phase * Math.PI) / 180;
  const lit = smoothstep(-0.12, 0.98, nx * Math.sin(angle) + nz * Math.cos(angle));

  const px = nx * Math.cos(scene.turn) + nz * Math.sin(scene.turn);
  const pz = nz * Math.cos(scene.turn) - nx * Math.sin(scene.turn);
  const s = scene.seed;
  const land =
    noise(px * 2.6 + s, ny * 2.6 + s, pz * 2.6 + s) * 0.65 +
    noise(px * 7 + s, ny * 7 + s, pz * 7 + s) * 0.35;

  let value = lit * (0.22 + smoothstep(0.28, 0.7, land) * 0.78 + lit * lit * 0.35);
  value += smoothstep(0.52, 0.72, land) * smoothstep(-0.1, 0.5, nx) * 0.16 * (1 - lit);
  if (radius > 1) value *= 0.5 * Math.exp(-(radius - 1) / 0.045);
  if (scene.clearLeft) {
    value *= smoothstep(-0.12, 0.5, x + Math.max(0, Math.abs(y) - 0.76) * 3.2);
  }
  return Math.min(1, value);
}

function draw(canvas: HTMLCanvasElement, spacing: number, scene: Scene) {
  const size = canvas.clientWidth;
  const context = canvas.getContext("2d");
  if (!context || size === 0) return;
  const scale = Math.min(2, window.devicePixelRatio || 1);
  const pixels = Math.round(size * scale);
  if (canvas.width !== pixels) {
    canvas.width = pixels;
    canvas.height = pixels;
  }
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, size, size);
  context.fillStyle = getComputedStyle(canvas).color;
  context.beginPath();

  const sphere = size / 2 / 1.14;
  const rowHeight = spacing * 0.866;
  for (let row = 0; row * rowHeight <= size; row += 1) {
    const y = row * rowHeight;
    for (let x = row % 2 ? spacing / 2 : 0; x <= size; x += spacing) {
      const value = strength((x - size / 2) / sphere, (y - size / 2) / sphere, scene);
      if (value < 0.03) continue;
      const dot = Math.sqrt(value) * spacing * 0.52;
      context.moveTo(x + dot, y);
      context.arc(x, y, dot, 0, Math.PI * 2);
    }
  }
  context.fill();
}

export function HalftoneSphere({
  phase,
  spacing,
  seed = 7,
  animated = false,
  clearLeft = false,
  className = "",
}: {
  phase: number;
  spacing: number;
  seed?: number;
  animated?: boolean;
  clearLeft?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const target = useRef(phase);
  const wake = useRef<() => void>(() => {});
  const { theme } = useTheme();

  useEffect(() => {
    target.current = phase;
    wake.current();
  }, [phase]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const scene: Scene = { phase: target.current, turn: 0.4, seed, clearLeft };
    let frame = 0;
    let last = 0;
    let visible = true;

    const paint = () => {
      if (!animated || still.matches) scene.phase = target.current;
      draw(canvas, spacing, scene);
    };
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - last < 40) return; // 25 frames a second is plenty for a slow turn
      const step = Math.min(0.1, (now - last) / 1000);
      last = now;
      scene.turn += step * 0.07;
      scene.phase += (target.current - scene.phase) * Math.min(1, step * 5);
      paint();
    };
    const start = () => {
      cancelAnimationFrame(frame);
      if (animated && visible && !still.matches) frame = requestAnimationFrame(tick);
      else paint();
    };
    wake.current = start;

    const resize = new ResizeObserver(paint);
    resize.observe(canvas);
    const onScreen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      start();
    });
    onScreen.observe(canvas);
    still.addEventListener("change", start);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      onScreen.disconnect();
      still.removeEventListener("change", start);
    };
  }, [animated, clearLeft, seed, spacing, theme]);

  return <canvas ref={ref} aria-hidden="true" className={`aspect-square text-ink ${className}`} />;
}
