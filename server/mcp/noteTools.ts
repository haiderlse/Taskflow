import { z } from 'zod';
import { createPersonFinder } from '../../src/shared/exec/people';
import type { PersonSummary } from '../../src/shared/exec/peopleSchemas';
import { NOTE_KINDS, type Note, type NoteLink } from '../../src/shared/exec/noteSchemas';
import type { Api } from './client';
import { answer, id, pick, reason, type Tool, type ToolAnswer } from './toolKit';

/** Notes that belong to no project: a decision, something about a person, a meeting, a reference. */

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a date is YYYY-MM-DD');

/**
 * Each entry of `people` as a link: an id as it is, a name or alias as whoever
 * goes by it. One name nobody goes by stops the whole note, so a note is never
 * filed half-linked.
 */
async function personLinks(people: readonly string[], api: Api): Promise<{ links: NoteLink[] } | { refused: ToolAnswer }> {
  if (people.length === 0) return { links: [] };
  const everyone = await api('GET', '/people');
  if (everyone.kind !== 'ok') return { refused: answer(everyone) };
  const known = everyone.data as PersonSummary[];
  const byName = createPersonFinder(known);
  const links: NoteLink[] = [];
  for (const entry of people) {
    const person = known.find((candidate) => candidate.id === entry) ?? byName(entry);
    if (!person) return { refused: { text: `Nobody goes by “${entry.trim()}”. Nothing was added. Add them with upsert_person first, or leave them out.`, isError: true } };
    links.push({ entityType: 'person', entityId: person.id });
  }
  return { links };
}

function added(data: unknown): string {
  const note = data as Note;
  const linked = note.links.map((link) => `${link.entityType} “${link.title}”`).join(', ');
  return `Added the ${note.kind} note “${note.title}” (id ${note.id}), linked to${linked ? `: ${linked}` : ' nothing'}.`;
}

export const NOTE_TOOLS: Tool[] = [
  {
    name: 'add_note',
    description:
      "Keep a note that belongs to no single project: a decision and why it was made, something worth remembering about a person, what was said in a meeting, a reference to come back to. Done at once. Link it to the tasks, people and projects it is about, and it shows on each of them (get_task, get_person, get_project_brief) and in search. Every link must exist: people are named by id, name or alias and must be known (upsert_person adds one). For progress on one project use add_update; for an ask use capture.",
    input: {
      kind: z.enum(NOTE_KINDS).describe('decision (what was decided and why), person (about someone), meeting (what was said and agreed), reference (a fact, a table, a link to keep)'),
      title: z.string().min(1).max(200).describe('What the note is, in a line: "Credit terms agreed with Example Foods"'),
      body: z.string().max(20000).optional().describe('The note itself, in markdown'),
      date: date.optional().describe('The day it is about (the meeting, the decision), when it has one'),
      taskIds: z.array(id).max(20).optional().describe('Tasks it is about'),
      people: z.array(z.string().min(1).max(120)).max(20).optional().describe('People it is about: each an id, a name or an alias'),
      projectIds: z.array(id).max(20).optional().describe('Projects it is about'),
      reason,
    },
    run: async (args, api) => {
      const people = await personLinks((args.people as string[] | undefined) ?? [], api);
      if ('refused' in people) return people.refused;
      const links: NoteLink[] = [
        ...((args.taskIds as string[] | undefined) ?? []).map((entityId) => ({ entityType: 'task' as const, entityId })),
        ...people.links,
        ...((args.projectIds as string[] | undefined) ?? []).map((entityId) => ({ entityType: 'project' as const, entityId })),
      ];
      return answer(await api('POST', '/notes', { ...pick(args, ['kind', 'title', 'body', 'date', 'reason']), links }), added);
    },
  },
];
