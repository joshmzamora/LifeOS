import { ArrowRight, ChevronDown, ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import type { formGuide, Pose } from "@/lib/gym/gym-form";

function Frame({ pose: [x, y, body, moving, support, load] }: { pose: Pose }) {
  return <svg viewBox="0 0 100 100" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {support && <path d={support} stroke="var(--on-deep-2)" opacity=".65" strokeWidth="3" />}
    <path d={body} stroke="var(--on-deep)" strokeWidth="7" />
    <circle cx={x} cy={y} r="6.5" fill="var(--on-deep)" />
    <path d={moving} stroke="var(--pop)" strokeWidth="6" />
    {load && <circle cx={load[0]} cy={load[1]} r="6" fill="var(--deep-2)" stroke="var(--pop)" strokeWidth="3" />}
  </svg>;
}

// Only load the pose collection after a lifter requests a guide.
export function GymFormGuide({ id, preview = false }: { id: string; preview?: boolean }) {
  const [open, setOpen] = useState(preview);
  const [data, setData] = useState<typeof import("@/lib/gym/gym-form") | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open || data) return;
    let current = true;
    import("@/lib/gym/gym-form").then(module => {
      if (current) setData(module);
    }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [open, data]);
  const guide: ReturnType<typeof formGuide> = data?.formGuide(id) ?? null;
  if (data && !guide) return null;
  return <details className="gym-form" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>How to do it <ChevronDown size={17} aria-hidden="true" /></summary>
    {open && (guide ? <>
      <div className="form-frames">
        <div><Frame pose={guide.start} />Start</div>
        <ArrowRight size={20} aria-hidden="true" />
        <div><Frame pose={guide.finish} />{id === "plank" ? "Hold" : "Move"}</div>
      </div>
      <p><strong>Setup</strong> {guide.setup}</p>
      <p><strong>{id === "plank" ? "Hold" : "Movement"}</strong> {guide.action}</p>
      <a href={guide.url} target="_blank" rel="noopener noreferrer">View demo on {guide.source}<ExternalLink size={15} aria-hidden="true" /></a>
    </> : <p role="status">{failed ? "Guide unavailable. Reopen to retry." : "Loading guide…"}</p>)}
  </details>;
}
