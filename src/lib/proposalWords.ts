import { datesInText } from '../shared/exec/dates';
import type { ProposalView } from '../shared/exec/accessSchemas';

/** Proposals are stored with the record's own field names; these are the words for them. */
const FIELDS: Record<string, string> = {
  projectId: 'project',
  milestoneId: 'milestone',
  outcomeId: 'weekly outcome',
  mustShipId: 'one thing for the day',
  dueDate: 'due date',
  startDate: 'start date',
  targetDate: 'target date',
  scheduledDate: 'planned day',
  followUpDate: 'follow-up date',
  ownerName: 'person',
  askedBy: 'asked by',
  expectedOutput: 'expected result',
  definitionOfDone: 'what done means',
  acceptanceCriteria: 'what done means',
  nextMove: 'next step',
  successCriteria: 'success criteria',
  blockedBy: 'waits on',
  decisionNote: 'note on the decision',
  manualPercent: 'progress',
  progressMode: 'how progress is counted',
  rag: 'RAG',
};

/** A name nobody has listed still reads as words: `closedAt` is "closed at". */
export const fieldWord = (field: string): string => FIELDS[field] ?? field.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

const QUOTED = /(“[^”]*”)/;
const VALUES = /\b(this_week|on_hold)\b/g;

/** What an app asked for in plain words. The name of a task or project, inside quotes, is left as it is. */
export function plainSummary(summary: string, today?: string): string {
  return summary
    .split(QUOTED)
    .map((part, index) => {
      if (index % 2 === 1) return part;
      const words = part.replace(/\b[a-z]+(?:[A-Z][a-z]+)+\b/g, fieldWord).replace(/\ba Must Ship\b/g, 'the one thing of a day').replace(/\bits Must Ship\b/g, 'the one thing of its day').replace(VALUES, (value) => value.replace('_', ' ')).replace(/\bkilled\b/g, 'dropped').replace(/\bKill\b/g, 'Drop').replace(/\bkill\b/g, 'drop');
      return datesInText(words, today);
    })
    .join('');
}

const APPS: Record<string, string> = { chatgpt: 'ChatGPT', ali: 'You' };

/** `app:chatgpt-connector` is ChatGPT. What a connection adds to the name (its host, port and number) says nothing to a reader. */
export function actorName(actor: string): string {
  const name = actor.replace(/^app:/, '').replace(/-connector(-\d+)?$/, '').replace(/-localhost(-\d+)?$/, '');
  return APPS[name] ?? name.replace(/[-_]+/g, ' ').replace(/^./, (first) => first.toUpperCase());
}

function valueWords(field: string, value: unknown, names: ProposalView['names'], today: string): unknown {
  if (typeof value !== 'string') return value;
  if (names?.[value]) return names[value];
  if (field === 'status') return value === 'killed' ? 'dropped' : value.replace(/_/g, ' ');
  return datesInText(value, today);
}

/** The whole proposal in words. */
export const readable = (proposal: ProposalView, today: string): ProposalView => ({
  ...proposal,
  actor: actorName(proposal.actor),
  summary: plainSummary(proposal.summary, today),
  changes: proposal.changes.map((change) => ({
    field: fieldWord(change.field),
    before: valueWords(change.field, change.before, proposal.names, today),
    after: valueWords(change.field, change.after, proposal.names, today),
  })),
});
