"use client";
import { AudioLines, Bot, CalendarClock, Clapperboard, Film, LayoutDashboard, LogOut, Menu, Settings, Smile, Sparkles, SquarePlay, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { cx } from "@/lib/cx";
import { ChannelSwitcher, type ChannelOption } from "./channel-switcher";
const NAV = [["/dashboard", "Dashboard", LayoutDashboard], ["/generate", "Generate Episode", Sparkles], ["/episodes", "Episodes", Film], ["/characters", "Characters", Smile], ["/studio", "Animation Studio", Clapperboard], ["/audio", "Audio Studio", AudioLines], ["/youtube", "YouTube Publishing", SquarePlay], ["/automation", "Automation Settings", CalendarClock], ["/providers", "AI Providers", Bot], ["/settings", "Application Settings", Settings]] as const;
export function Sidebar({ email, channels, currentId }: { email: string; channels: ChannelOption[]; currentId: string }) {
  const path = usePathname(), [open, setOpen] = useState(false), current = channels.find((c) => c.id === currentId);
  // A full page load on sign-out clears all cached client state.
  const leave = async () => { await api("/api/auth/signout").catch(() => {}); /* eslint-disable-next-line @next/next/no-location-assign-relative-destination */
    location.href = "/login"; };
  return <div className="sticky top-0 z-30 border-b border-line bg-panel lg:h-dvh lg:border-b-0 lg:border-r"><div className="flex h-full flex-col">
    <div className="flex items-center justify-between px-4 py-3 lg:px-5 lg:pb-5 lg:pt-6"><Link href="/dashboard" className="flex min-w-0 items-center gap-2.5 font-display text-lg font-bold">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon.svg" alt="" className="size-8 shrink-0" /><span className="truncate">{current?.name ?? "Cartoon Factory"}</span></Link><button className="p-1 lg:hidden" aria-expanded={open} aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button></div>
    <div className={cx("px-3 pb-3 lg:block", !open && "hidden")}><ChannelSwitcher channels={channels} currentId={currentId} onDone={() => setOpen(false)} /></div>
    <nav aria-label="Main" className={cx("flex-1 space-y-0.5 overflow-y-auto px-3 pb-3 lg:block", !open && "hidden")}>{NAV.map(([href, label, Icon]) => { const on = path === href || path.startsWith(`${href}/`); return <Link key={href} href={href} onClick={() => setOpen(false)} aria-current={on ? "page" : undefined} className={cx("flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors", on ? "bg-sun text-ink" : "text-dim hover:bg-raised hover:text-fg")}><Icon className="size-[18px]" aria-hidden />{label}</Link>; })}</nav>
    <div className={cx("items-center justify-between gap-2 border-t border-line px-5 py-3.5 lg:flex", open ? "flex" : "hidden")}><span className="truncate text-xs text-dim">{email}</span><button aria-label="Sign out" title="Sign out" className="text-dim hover:text-fg" onClick={leave}><LogOut className="size-4" /></button></div>
  </div></div>;
}
