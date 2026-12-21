import { z } from 'zod';
import { createPersonFinder } from '../../src/shared/exec/people';
import type { PersonDetail, PersonSummary, PersonUpsertResult } from '../../src/shared/exec/peopleSchemas';
import { PROPOSALS, answer, id, linkedNoteLines, pick, reason, segment, taskLine, type Tool } from './toolKit';

/** The people Ali works with: who asked for what, and who is waited on. */

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "Buyer, Example Foods; also Sara": only the parts that are set. */
function about(person: Pick<PersonSummary, 'role' | 'org' | 'aliases'>): string {
  const job = [person.role, person.org].filter(Boolean).join(', ');
  const also = person.aliases.length > 0 ? `also ${person.aliases.join(', ')}` : '';
  const parts = [job, also].filter(Boolean).join('; ');
  return parts ? `, ${parts}` : '';
}

const personLine = (person: PersonSummary): string =>
  `${person.name} (id ${person.id}${about(person)}) · ${count(person.openAsks, 'open ask', 'open asks')} from them · ${count(person.openWaiting, 'task', 'tasks')} waiting on them`;

const taskList = (heading: string, tasks: PersonDetail['asked']): string =>
  tasks.length > 0 ? `${heading} (${tasks.length} open):\n${tasks.map((task) => `- ${taskLine(task)}`).join('\n')}` : `${heading}: nothing open`;

function personDetail(data: unknown): string {
  const { person, asked, waitingOn, linkedNotes } = data as PersonDetail;
  const job = [person.role ? `Role: ${person.role}` : '', person.org ? `Org: ${person.org}` : ''].filter(Boolean).join(' · ');
  return [
    `${person.name} (id ${person.id})`,
    ...(job ? [job] : []),
    ...(person.aliases.length > 0 ? [`Also known as: ${person.aliases.join(', ')}`] : []),
    ...(person.notes ? [`Notes: ${person.notes}`] : []),
    taskList('Asked by them', asked),
    taskList('Waiting on them', waitingOn),
    ...linkedNoteLines(linkedNotes),
  ].join('\n');
}

const name = z.string().min(1).max(120);

export const PEOPLE_TOOLS: Tool[] = [
  {
    name: 'list_people',
    description:
      'Everyone Ali works with that Taskflow knows: name, id, role, organisation and other names, with how many open asks came from each and how many tasks are waiting on each. Use it to find a person and their id, and before upsert_person so the same person is not added twice.',
    input: {},
    run: async (_args, api) =>
      answer(await api('GET', '/people'), (data) => {
        const people = data as PersonSummary[];
        return people.length > 0 ? people.map(personLine).join('\n') : 'No people yet. Add one with upsert_person.';
      }),
  },
  {
    name: 'get_person',
    description:
      'One person in full: role, organisation, other names, notes, the open tasks they asked Ali for, the tasks waiting on them and the standalone notes linked to them. Send `personId`, or `name` (their name or any alias, in any case). A task belongs to a person when its "asked by" or "waiting on" reads as their name or an alias.',
    input: { personId: id.optional().describe('From list_people or search'), name: name.optional().describe('A name or alias, any case') },
    run: async (args, api) => {
      if (args.personId !== undefined) return answer(await api('GET', `/people/${segment(args.personId)}`), personDetail);
      if (typeof args.name !== 'string') return { text: 'Send personId or name.', isError: true };
      const everyone = await api('GET', '/people');
      if (everyone.kind !== 'ok') return answer(everyone);
      const person = createPersonFinder(everyone.data as PersonSummary[])(args.name);
      if (!person) return { text: `Nobody goes by “${args.name.trim()}”. Use list_people to see who is known, or upsert_person to add them.`, isError: true };
      return answer(await api('GET', `/people/${segment(person.id)}`), personDetail);
    },
  },
  {
    name: 'upsert_person',
    description: `Add a person, or update the one who already goes by this name (as their name or an alias, in any case). Adding is done at once. On an update the stored name stays, \`aliases\` are added to the ones already known, and \`org\`, \`role\` and \`notes\` replace what was there, so send notes in full. Write names the way tasks write them: a task's "asked by" or "waiting on" finds the person by name or alias. ${PROPOSALS} For a person: any change to one this key did not add in the last 24 hours.`,
    input: {
      name: name.describe('The full name, e.g. "Sara Example"'),
      aliases: z.array(name).max(20).optional().describe('Other names the same person goes by: a short name, a spelling from mail'),
      org: z.string().max(120).optional().describe('Where they work'),
      role: z.string().max(120).optional(),
      notes: z.string().max(4000).optional().describe('What Ali should remember about them. Replaces the notes already there'),
      reason,
    },
    run: async (args, api) =>
      answer(await api('POST', '/people/upsert', pick(args, ['name', 'aliases', 'org', 'role', 'notes', 'reason'])), (data) => {
        const { person, created } = data as PersonUpsertResult;
        return `${created ? 'Added' : 'Updated'} ${person.name} (id ${person.id}).`;
      }),
  },
];
