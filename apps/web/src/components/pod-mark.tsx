import { LETTERS, RING } from "@/lib/brand/mark";

/** Letters in the current text color, the middle ring in --ring. Decorative: the name always stands beside it. */
export function PodMark() {
  return (
    <svg className="pod-mark" viewBox="0 0 100 100" fill="none" strokeWidth={RING.stroke} strokeLinecap="round" aria-hidden="true" focusable="false">
      {LETTERS.map((letter) => <path key={letter} d={letter} stroke="currentColor" />)}
      <circle className="pod-mark_ring" cx="50" cy="50" r={RING.r} />
    </svg>
  );
}
