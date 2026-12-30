import { describe, it, expect } from 'vitest';
import { criteriaTally, gapsOf, milestoneTally, nextGate } from './structure';
import { textToCriteria } from '../../lib/recordText';
import { makeMilestone, makeProject } from '../../test/fixtures';

const gate = (sortOrder: number, overrides = {}) => makeMilestone({ kind: 'gate', title: `Gate ${sortOrder}`, sortOrder, ...overrides });

describe('how a project is run', () => {
  it('takes the first gate in order that is still open, one on hold included', () => {
    expect(nextGate([gate(3), gate(2, { decision: 'hold' }), gate(1, { status: 'done', decision: 'go' }), makeMilestone()])?.title).toBe('Gate 2');
    expect(nextGate([gate(1, { status: 'dropped' })])).toBeNull();
  });

  it('counts without the dropped, and names nothing missing when all is set', () => {
    const milestones = [makeMilestone({ status: 'done' }), gate(2), makeMilestone({ status: 'dropped' })];
    expect(milestoneTally(milestones)).toEqual({ done: 1, total: 2 });
    const project = makeProject({ vision: 'v', goal: 'g', ownerName: 'Sara', targetDate: '2027-01-01', successCriteria: [{ text: 'a', met: true }] });
    expect(criteriaTally(project.successCriteria)).toEqual({ done: 1, total: 1 });
    expect(gapsOf(project, milestones)).toEqual([]);
    expect(gapsOf(project, [])).toEqual(['milestones', 'gates']);
  });

  it('reads criteria a line at a time, keeps the ticks, and refuses too many or too long', () => {
    expect(textToCriteria('One\n\n Two ', [{ text: 'Two', met: true }])).toEqual({ ok: true, value: [{ text: 'One', met: false }, { text: 'Two', met: true }] });
    expect(textToCriteria(Array.from({ length: 21 }, (_unused, index) => `c${index}`).join('\n'), []).ok).toBe(false);
    expect(textToCriteria('x'.repeat(301), []).ok).toBe(false);
  });
});
