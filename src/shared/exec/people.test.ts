import { describe, it, expect } from 'vitest';
import { countsByPerson, createPersonFinder, personKey, tasksOfPerson, unlistedAskers, upsertPatch } from './people';
import { personCreateSchema, personPatchSchema, personUpsertSchema, type PersonRecord } from './peopleSchemas';
import { makeTask } from '../../test/fixtures';

const T0 = '2026-12-18T03:00:00.000Z';
const person = (id: string, name: string, extra: Partial<PersonRecord> = {}): PersonRecord => ({ id, name, aliases: [], org: '', role: '', notes: '', createdAt: T0, updatedAt: T0, ...extra });

const sara = person('p1', 'Sara Example', { aliases: ['Sara', 'S. Example'], org: 'Example Foods' });
const kiran = person('p2', 'Kiran Example');

describe('personKey', () => {
  it('reads a name the same whatever its case and spacing', () => {
    expect(personKey('  Sara   EXAMPLE ')).toBe('sara example');
    expect(personKey('Émile')).toBe(personKey('ÉMILE'));
  });
});

describe('createPersonFinder', () => {
  const find = createPersonFinder([sara, kiran]);

  it('finds a person by name or by any alias, trimmed and in any case', () => {
    expect(find('sara example')?.id).toBe('p1');
    expect(find(' SARA ')?.id).toBe('p1');
    expect(find('s. example')?.id).toBe('p1');
    expect(find('Kiran Example')?.id).toBe('p2');
  });

  it('finds nobody for another name, part of a name, nothing or blank text', () => {
    expect(find('Kiran')).toBeNull();
    expect(find('Sara E')).toBeNull();
    expect(find(null)).toBeNull();
    expect(find(undefined)).toBeNull();
    expect(find('   ')).toBeNull();
  });
});

describe('tasksOfPerson', () => {
  const tasks = [
    makeTask({ title: 'Asked, later', askedBy: 'sara', status: 'later', dueDate: '2026-12-22' }),
    makeTask({ title: 'Asked, sooner', askedBy: 'Sara Example', status: 'this_week', dueDate: '2026-12-19' }),
    makeTask({ title: 'Asked, no date', askedBy: 'S. EXAMPLE', status: 'inbox' }),
    makeTask({ title: 'Asked, done', askedBy: 'Sara', status: 'done' }),
    makeTask({ title: 'Asked, killed', askedBy: 'Sara', status: 'killed' }),
    makeTask({ title: 'Waiting on her', ownerName: 'Sara', status: 'waiting' }),
    makeTask({ title: 'Delegated to her', ownerName: 'sara example', status: 'delegated', dueDate: '2026-12-20' }),
    makeTask({ title: 'Was with her, now mine', ownerName: 'Sara', status: 'later' }),
    makeTask({ title: 'Received from her', ownerName: 'Sara', status: 'done' }),
    makeTask({ title: 'Someone else', askedBy: 'Kiran Example', ownerName: 'Kiran Example', status: 'waiting' }),
  ];

  it('lists the open tasks a person asked for, soonest due first and undated last', () => {
    expect(tasksOfPerson(sara, tasks).asked.map((task) => task.title)).toEqual(['Asked, sooner', 'Asked, later', 'Asked, no date']);
  });

  it('lists the tasks waiting on a person: delegated or waiting, nothing else', () => {
    expect(tasksOfPerson(sara, tasks).waitingOn.map((task) => task.title)).toEqual(['Delegated to her', 'Waiting on her']);
  });

  it('counts the same for every person at once', () => {
    const counts = countsByPerson([sara, kiran, person('p3', 'Noor Example')], tasks);
    expect(counts.get('p1')).toEqual({ openAsks: 3, openWaiting: 2 });
    expect(counts.get('p2')).toEqual({ openAsks: 1, openWaiting: 1 });
    expect(counts.get('p3')).toEqual({ openAsks: 0, openWaiting: 0 });
  });
});

describe('the people schemas', () => {
  it('trims a new person and fills what was left out', () => {
    expect(personCreateSchema.parse({ name: '  Sara Example ' })).toEqual({ name: 'Sara Example', aliases: [], org: '', role: '', notes: '' });
  });

  it('writes aliases one way: trimmed, each once whatever the case, in the order given', () => {
    expect(personCreateSchema.parse({ name: 'Sara Example', aliases: [' Sara ', 'sara', 'S. Example'] }).aliases).toEqual(['Sara', 'S. Example']);
  });

  it('refuses a blank name, a blank alias, too many aliases, text that is too long and an unknown field', () => {
    expect(personCreateSchema.safeParse({ name: '  ' }).success).toBe(false);
    expect(personCreateSchema.safeParse({ name: 'x'.repeat(121) }).success).toBe(false);
    expect(personCreateSchema.safeParse({ name: 'Sara', aliases: [' '] }).success).toBe(false);
    expect(personCreateSchema.safeParse({ name: 'Sara', aliases: Array.from({ length: 21 }, (_, index) => `a${index}`) }).success).toBe(false);
    expect(personCreateSchema.safeParse({ name: 'Sara', notes: 'x'.repeat(4001) }).success).toBe(false);
    expect(personCreateSchema.safeParse({ name: 'Sara', email: 'sara@example.com' }).success).toBe(false);
  });

  it('refuses a patch that changes nothing, and an upsert without a name', () => {
    expect(personPatchSchema.safeParse({}).success).toBe(false);
    expect(personPatchSchema.safeParse({ role: 'Buyer' }).success).toBe(true);
    expect(personUpsertSchema.safeParse({ role: 'Buyer' }).success).toBe(false);
    expect(personUpsertSchema.parse({ name: 'Sara' })).toEqual({ name: 'Sara' });
  });
});

describe('upsertPatch', () => {
  it('changes only what was sent and differs', () => {
    expect(upsertPatch(sara, { name: 'sara example', org: 'Example Foods', role: 'Buyer' })).toEqual({ role: 'Buyer' });
    expect(upsertPatch(sara, { name: 'Sara' })).toEqual({});
  });

  it('adds aliases to the ones already known, and never the name itself or one known in another case', () => {
    expect(upsertPatch(sara, { name: 'Sara', aliases: ['Saru', 'SARA', 'sara example'] })).toEqual({ aliases: ['Sara', 'S. Example', 'Saru'] });
    expect(upsertPatch(sara, { name: 'Sara', aliases: ['sara'] })).toEqual({});
  });

  it('keeps the name as it is stored, even when found by an alias', () => {
    expect(upsertPatch(sara, { name: 'S. Example', notes: 'Prefers a call' })).toEqual({ notes: 'Prefers a call' });
  });
});

describe('unlistedAskers', () => {
  it('names each asker nobody has added yet once, most asks first, their soonest ask on top', () => {
    const soon = makeTask({ askedBy: 'bilal  example', dueDate: '2026-12-20' });
    const later = makeTask({ askedBy: 'Bilal Example', dueDate: '2026-12-28' });
    const alone = makeTask({ askedBy: 'Asad Example' });
    const known = makeTask({ askedBy: 'S. Example' });
    const closed = makeTask({ askedBy: 'Gone Example', status: 'done' });
    expect(unlistedAskers([sara], [later, alone, known, closed, soon, makeTask()])).toEqual([
      { name: 'Bilal Example', tasks: [soon, later] },
      { name: 'Asad Example', tasks: [alone] },
    ]);
  });
});
