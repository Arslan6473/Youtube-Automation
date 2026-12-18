"use client";
import { useEffect, useRef, useState } from "react";
import type { Appearance } from "@/core/characters";
import type { Action, Expression } from "@/core/vocab";
import { blinkAt, poseFor } from "@/engine/pose";
import { buildCharacter } from "@/engine/rig";
import type { Shape } from "@/engine/shapes";

function Node({ s }: { s: Shape }) {
  if (s.k === "path") return <path d={s.d} fill={s.fill ?? "none"} stroke={s.stroke} strokeWidth={s.stroke ? s.sw ?? 4 : undefined} strokeLinecap="round" strokeLinejoin="round" opacity={s.o} />;
  const t = [s.x || s.y ? `translate(${s.x ?? 0} ${s.y ?? 0})` : "", s.r ? `rotate(${s.r})` : "", s.sx !== undefined || s.sy !== undefined ? `scale(${s.sx ?? 1} ${s.sy ?? 1})` : ""].filter(Boolean).join(" ");
  return <g transform={t || undefined} opacity={s.o}>{s.kids.map((k, i) => <Node key={i} s={k} />)}</g>;
}

/** The real rig rendered as SVG. `animate` runs the same motion the video engine uses. */
export function CharacterSvg({ appearance, action = "idle", expression = "happy", animate = false, talking = false, className, label }: { appearance: Appearance; action?: Action; expression?: Expression; animate?: boolean; talking?: boolean; className?: string; label: string }) {
  const [t, setT] = useState(0.4), start = useRef(0);
  useEffect(() => {
    if (!animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let id = 0; start.current = performance.now();
    const tick = (now: number) => { setT((now - start.current) / 1000); id = requestAnimationFrame(tick); }; id = requestAnimationFrame(tick); return () => cancelAnimationFrame(id);
  }, [animate, action, expression]);
  const pose = poseFor(action, expression, action === "faint" || action === "gasp" ? t % 2.2 : t); pose.eyeOpen *= animate ? blinkAt(t, 3) : 1; if (talking) pose.mouthOpen = 0.15 + 0.6 * Math.abs(Math.sin(t * 11) * Math.sin(t * 4.3));
  return <svg viewBox="-230 -660 460 690" role="img" aria-label={label} className={className}><ellipse cx="0" cy="4" rx={105 * appearance.proportions.width} ry="16" fill="#000" opacity=".3" /><Node s={buildCharacter(appearance, pose)} /></svg>;
}
