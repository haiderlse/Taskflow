import { RAG_LABELS } from '../lib/labels';
import type { Rag } from '../shared/exec/schemas';

const DOT: Record<Rag, string> = {
  green: 'bg-green-600',
  amber: 'bg-amber-500',
  red: 'bg-red-600',
  none: 'border border-ink-muted',
};

/** A project's RAG as a coloured dot with its name beside it, so the colour is never the only signal. */
export function RagBadge({ rag }: { rag: Rag }) {
  return (
    <span data-rag={rag} className="inline-flex shrink-0 items-center gap-1.5 text-sm">
      <span aria-hidden="true" className={`inline-block size-2.5 rounded-full ${DOT[rag]}`} />
      {RAG_LABELS[rag]}
    </span>
  );
}
