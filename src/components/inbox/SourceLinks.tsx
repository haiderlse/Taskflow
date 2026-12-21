import { useTaskDetail } from '../../api/tasks';
import type { Source } from '../../shared/exec/captureSchemas';
import { LINK } from '../ui';

const WEB = /^https?:\/\//i;

const NAMES: Record<Source['kind'], string> = {
  gmail: 'Mail',
  asana: 'Asana',
  calendar: 'Calendar',
  meeting: 'Meeting',
  whatsapp: 'WhatsApp',
  chat: 'Chat',
  'claude-duet': 'Claude Duet',
  other: 'Source',
};

const describe = (source: Source): string => [NAMES[source.kind], source.fromName, source.title].filter(Boolean).join(' · ');

/** Where a task came from, as links that open the mail thread or message. Nothing while loading or when there is none. */
export function SourceLinks({ taskId }: { taskId: string }) {
  const detail = useTaskDetail(taskId);
  const sources = detail.data?.sources ?? [];
  if (sources.length === 0) return null;
  return (
    <ul aria-label="Sources" className="mt-1 space-y-0.5 text-sm">
      {sources.map((source) => (
        <li key={source.id}>
          {source.url && WEB.test(source.url) ? (
            <a href={source.url} target="_blank" rel="noreferrer noopener" className={LINK} onClick={(event) => event.stopPropagation()}>
              {describe(source)}
            </a>
          ) : (
            <span className="text-ink-muted">{describe(source)}</span>
          )}
          {source.snippet && <span className="text-ink-muted"> — {source.snippet}</span>}
        </li>
      ))}
    </ul>
  );
}
