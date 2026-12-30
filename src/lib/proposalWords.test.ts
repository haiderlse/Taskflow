import { describe, it, expect } from 'vitest';
import { actorName, fieldWord, plainSummary, readable } from './proposalWords';
import { makeProposal } from '../test/fixtures';

describe('proposals in plain words', () => {
  it('names the app, not its connection', () => {
    expect(['app:chatgpt-connector', 'app:claude-connector', 'app:paperclip-localhost-3100-connector-2', 'app:hermes', 'ali'].map(actorName)).toEqual(['ChatGPT', 'Claude', 'Paperclip (localhost 3100, 2)', 'Hermes', 'You']);
  });

  it('never shows an app as you, and tells two connections of one app apart', () => {
    expect(['app:ali', 'app:ali-connector', 'app:ali-localhost-3100-connector-2', 'app:you', 'app:Ali', 'app:ali-haider'].map(actorName)).toEqual(['App “ali”', 'App “ali-connector”', 'App “ali-localhost-3100-connector-2”', 'App “you”', 'App “Ali”', 'App “ali-haider”']);
    expect(['app:chatgpt-connector', 'app:chatgpt-connector-2'].map(actorName)).toEqual(['ChatGPT', 'ChatGPT (2)']);
  });

  it('gives a program on this computer another label than the app whose name it uses', () => {
    expect(['app:claude-connector', 'app:claude-localhost-3100-connector', 'app:claude-localhost-connector'].map(actorName)).toEqual(['Claude', 'Claude (localhost 3100)', 'Claude (localhost)']);
  });

  it('puts field names into words, and leaves the names of things alone', () => {
    expect(plainSummary('Change milestoneId, projectId of task “Fix milestoneId and Kill the RAG 2026-12-20”')).toBe('Change milestone, project of task “Fix milestoneId and Kill the RAG 2026-12-20”');
    expect(plainSummary('Kill task “Old”; schedule task “Old” from none to 2026-12-20')).toBe('Drop task “Old”; schedule task “Old” from none to Sun 20 Dec');
    expect(plainSummary('Link task “Old” to a Must Ship')).toBe('Link task “Old” to the one thing of a day');
    expect(fieldWord('closedAt')).toBe('closed at');
  });

  it('shows what an id stands for', () => {
    const shown = readable(makeProposal({ actor: 'app:chatgpt-connector', changes: [{ field: 'milestoneId', before: null, after: 'm1' }, { field: 'status', before: 'this_week', after: 'killed' }], names: { m1: 'Coach sign-off' } }), '2026-12-20');
    expect(shown.actor).toBe('ChatGPT');
    expect(shown.changes).toEqual([{ field: 'milestone', before: null, after: 'Coach sign-off' }, { field: 'status', before: 'this week', after: 'dropped' }]);
  });
});
