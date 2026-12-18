"use client";
import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useId, type ComponentProps, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import { STATUS_LABELS, type EpisodeStatus } from "@/core/status";

const VARIANTS = { primary: "bg-sun text-ink hover:bg-[#ffe14d]", secondary: "border border-line bg-raised text-fg hover:border-dim/60", ghost: "text-dim hover:bg-raised hover:text-fg", danger: "border border-coral/40 text-coral hover:bg-coral/10" } as const;
const base = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors disabled:opacity-45";
export function Button({ variant = "secondary", busy, className, children, ...p }: ComponentProps<"button"> & { variant?: keyof typeof VARIANTS; busy?: boolean }) {
  return <button type="button" {...p} disabled={p.disabled || busy} aria-busy={busy} className={cx(base, VARIANTS[variant], className)}>{busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}{children}</button>;
}
export const LinkButton = ({ variant = "secondary", className, ...p }: ComponentProps<typeof Link> & { variant?: keyof typeof VARIANTS }) => <Link {...p} className={cx(base, VARIANTS[variant], className)} />;

export const Card = ({ className, ...p }: ComponentProps<"section">) => <section {...p} className={cx("rounded-2xl border border-line bg-panel p-5", className)} />;
export const PageTitle = ({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) => (
  <header className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><h1 className="text-3xl font-bold tracking-tight">{title}</h1>{children && <p className="mt-1.5 max-w-[62ch] text-sm text-dim">{children}</p>}</div>{actions && <div className="flex flex-wrap gap-2">{actions}</div>}</header>
);
export const CardTitle = ({ children, note }: { children: ReactNode; note?: ReactNode }) => <div className="mb-4"><h2 className="text-lg font-bold">{children}</h2>{note && <p className="mt-0.5 text-sm text-dim">{note}</p>}</div>;

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId(); return <div><label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>{children(id)}{hint && <p className="mt-1.5 text-xs text-dim">{hint}</p>}</div>;
}
export function Select<T extends string>({ label, hint, value, onChange, options, disabled }: { label: string; hint?: ReactNode; value: T; onChange: (v: T) => void; options: readonly (readonly [T, string])[]; disabled?: boolean }) {
  return <Field label={label} hint={hint}>{(id) => <select id={id} className="field" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}</Field>;
}
export function Slider({ label, value, min, max, step, onChange, format = String }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  const id = useId(); return <div><div className="mb-1 flex justify-between text-sm"><label htmlFor={id} className="font-medium">{label}</label><output htmlFor={id} className="tabular-nums text-dim">{format(value)}</output></div><input id={id} type="range" className="w-full" {...{ min, max, step, value }} onChange={(e) => onChange(Number(e.target.value))} /></div>;
}
export function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return <div className="flex items-start justify-between gap-4"><div><label htmlFor={id} className="text-sm font-medium">{label}</label>{hint && <p className="mt-0.5 text-xs text-dim">{hint}</p>}</div>
    <button id={id} type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} className={cx("relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-40", checked ? "bg-sun" : "bg-line")}><span className={cx("absolute left-0.5 top-0.5 size-5 rounded-full transition-transform", checked ? "translate-x-5 bg-ink" : "bg-fg")} /></button></div>;
}

const TONE: Record<EpisodeStatus, string> = { pending: "bg-line text-fg", generating: "bg-sky/15 text-sky", ready_to_render: "bg-sky/15 text-sky", rendering: "bg-sun/15 text-sun", awaiting_approval: "bg-sun text-ink", uploading: "bg-sun/15 text-sun", published: "bg-mint/15 text-mint", failed: "bg-coral/15 text-coral", rejected: "bg-line text-dim" };
export const StatusPill = ({ status }: { status: EpisodeStatus }) => <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold", TONE[status])}>{["generating", "rendering", "uploading"].includes(status) && <LoaderCircle className="size-3 animate-spin" aria-hidden />}{STATUS_LABELS[status]}</span>;

const NOTE = { error: "border-coral/40 bg-coral/10 text-[#ffc2b8]", ok: "border-mint/40 bg-mint/10 text-[#b6f0da]", info: "border-line bg-raised text-dim" } as const;
export const Notice = ({ tone = "info", children, className }: { tone?: keyof typeof NOTE; children: ReactNode; className?: string }) => <div role={tone === "error" ? "alert" : "status"} className={cx("rounded-lg border px-3.5 py-2.5 text-sm", NOTE[tone], className)}>{children}</div>;
export const Progress = ({ value, label }: { value: number; label: string }) => <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} className="h-2.5 overflow-hidden rounded-full bg-ink"><div className="belt h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(2, value * 100)}%` }} /></div>;
export const Empty = ({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) => <div className="rounded-2xl border border-dashed border-line px-6 py-14 text-center"><h2 className="text-lg font-bold">{title}</h2>{children && <p className="mx-auto mt-1.5 max-w-[48ch] text-sm text-dim">{children}</p>}{action && <div className="mt-5">{action}</div>}</div>;
