import { describe, it, expect } from 'vitest';
import { TASK_TYPES, TYPE_LABELS, areaOf, tagsSchema, taskTypeSchema } from './categories';
import { makeTask } from '../../test/fixtures';

describe('task types', () => {
  it('names eight kinds of work, each with a label', () => {
    expect(TASK_TYPES).toEqual(['decision', 'follow_up', 'deliverable', 'meeting', 'review', 'routine', 'admin', 'idea']);
    expect(TASK_TYPES.map((type) => TYPE_LABELS[type])).toEqual(['Decision', 'Follow-up', 'Deliverable', 'Meeting', 'Review', 'Routine', 'Admin', 'Idea']);
    expect(taskTypeSchema.safeParse('chore').success).toBe(false);
  });
});

describe('tags', () => {
  it('writes tags one way: trimmed, lower case, spaces as hyphens, no repeats, in order', () => {
    expect(tagsSchema.parse([' Vendor Review ', 'AGP', 'agp', 'm&p', 'fy27'])).toEqual(['agp', 'fy27', 'm&p', 'vendor-review']);
  });

  it('refuses an empty tag, one that is too long, odd characters, and more than twelve', () => {
    expect(tagsSchema.safeParse(['']).success).toBe(false);
    expect(tagsSchema.safeParse(['x'.repeat(31)]).success).toBe(false);
    expect(tagsSchema.safeParse(['a,b']).success).toBe(false);
    expect(tagsSchema.safeParse(['<b>']).success).toBe(false);
    expect(tagsSchema.safeParse(Array.from({ length: 13 }, (_, index) => `t${index}`)).success).toBe(false);
    expect(tagsSchema.parse([])).toEqual([]);
  });
});

describe('areaOf', () => {
  it("is the project's area for a task in a project, and the task's own otherwise", () => {
    expect(areaOf(makeTask({ area: 'personal', projectId: 'p1' }), { area: 'job' })).toBe('job');
    expect(areaOf(makeTask({ area: 'personal' }), null)).toBe('personal');
    expect(areaOf(makeTask(), null)).toBeNull();
    expect(areaOf(makeTask({ projectId: 'p1' }), undefined)).toBeNull();
  });
});
