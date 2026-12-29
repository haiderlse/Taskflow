import type { GateDecision } from '../../shared/exec/projectSchemas';

const FILL: Record<GateDecision | 'open', string> = {
  open: 'fill-paper-raised stroke-ink dark:fill-ink dark:stroke-paper',
  hold: 'fill-amber-400 stroke-amber-700',
  go: 'fill-green-600 stroke-green-800',
  stop: 'fill-red-600 stroke-red-800',
};
export const FLAG_WIDTH = 13;

/** A gate on a chart: a flag planted on its day. The words say how it was decided; the colour only repeats them. */
export function GateFlag({ x, y, decision, label }: { x: number; y: number; decision: GateDecision | null; label: string }) {
  return (
    <g role="img" aria-label={label}>
      <title>{label}</title>
      <rect x={x - 6} y={y - 11} width={FLAG_WIDTH + 12} height={22} fill="transparent" />
      <line x1={x} x2={x} y1={y - 9} y2={y + 9} strokeWidth={2} className="stroke-ink dark:stroke-paper" />
      <path d={`M ${x} ${y - 9} L ${x + FLAG_WIDTH} ${y - 4} L ${x} ${y + 1} Z`} strokeWidth={1.25} className={FILL[decision ?? 'open']} />
    </g>
  );
}
