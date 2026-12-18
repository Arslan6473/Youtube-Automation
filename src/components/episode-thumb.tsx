import { Film } from "lucide-react";
import { cx } from "@/lib/cx";
export const EpisodeThumb = ({ url, className }: { url?: string; className?: string }) => <div className={cx("grid aspect-[9/16] shrink-0 place-items-center overflow-hidden rounded-lg bg-ink text-line", className)}>{url ?
  // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URLs cannot use the image optimiser
  <img src={url} alt="" loading="lazy" className="size-full object-cover" /> : <Film className="size-6" aria-hidden />}</div>;
