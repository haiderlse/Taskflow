import { describe, it, expect } from 'vitest';
import { basisText, periodText, sourceText } from './goalText';

describe('periodText', () => {
  it('writes both ends, one end or neither, always with the year', () => {
    expect(periodText({ periodStart: '2027-01-01', periodEnd: '2027-03-31' })).toBe('Fri 1 Jan 2027 – Wed 31 Mar 2027');
    expect(periodText({ periodStart: null, periodEnd: '2027-06-30' })).toBe('until Wed 30 Jun 2027');
    expect(periodText({ periodStart: '2027-01-01', periodEnd: null })).toBe('from Fri 1 Jan 2027');
    expect(periodText({ periodStart: null, periodEnd: null })).toBe('No period');
  });
});

describe('sourceText and basisText', () => {
  it('say where a goal’s percent comes from', () => {
    expect(sourceText({ progressMode: 'manual', projects: [] })).toBe('set by hand');
    expect(sourceText({ progressMode: 'projects', projects: [{}] })).toBe('from 1 project');
    expect(sourceText({ progressMode: 'projects', projects: [{}, {}] })).toBe('from 2 projects');
  });

  it('say what a project’s percent was counted from', () => {
    expect(basisText({ percent: 33, basis: 'milestones', done: 1, total: 3 })).toBe('1 of 3 milestones done');
    expect(basisText({ percent: 100, basis: 'tasks', done: 1, total: 1 })).toBe('1 of 1 task done');
    expect(basisText({ percent: 100, basis: 'project_done', done: 1, total: 1 })).toBe('project done');
    expect(basisText({ percent: 0, basis: 'nothing', done: 0, total: 0 })).toBe('no milestones or tasks yet');
  });
});
