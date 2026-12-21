import { z } from 'zod';
import type { Task } from '../../src/shared/exec/schemas';
import type { NoteRef } from '../../src/shared/exec/noteSchemas';
import type { Api, ApiResult } from './client';

/** What every group of tools is built from: the shape of a tool, and how ids, paths and answers are written. */

/** What a tool answers: text for the model, and whether it is an error. */
export type ToolAnswer = { text: string; isError?: boolean };

export type Tool = {
  name: string;
  description: string;
  input: z.ZodRawShape;
  run: (args: Record<string, unknown>, api: Api, now: () => Date) => Promise<ToolAnswer>;
};

export const PROPOSALS =
  'With a propose-scope key, changes that are Ali\'s to decide are not made: the tool answers "Waiting for Ali\'s approval" and nothing changes until he approves in Taskflow. Do not retry or work around it.';

/** Not `.` or `..`: in a path those name another route, and no encoding takes that meaning away. */
export const id = z.string().min(1).refine((value) => !/^\.+$/.test(value), 'not an id');
export const reason = z.string().max(2000).optional().describe('Why you are making this change, in a sentence. It is recorded in the history and shown to Ali.');

export const show = (data: unknown): string => (typeof data === 'string' ? data : JSON.stringify(data, null, 2));

/** Turns an API result into what the model reads. A proposal is not an error, but it is not "done" either. */
export function answer(result: ApiResult, done?: (data: unknown) => string): ToolAnswer {
  if (result.kind === 'ok') return { text: done ? done(result.data) : show(result.data) };
  if (result.kind === 'proposed') {
    return {
      text: `Waiting for Ali's approval: ${result.proposal.summary}. Nothing has changed yet (proposal ${result.proposal.proposalId}). Tell the user it is waiting; do not retry.`,
    };
  }
  const details = result.details === undefined ? '' : `\n${show(result.details)}`;
  return { text: `Taskflow refused this (${result.code}): ${result.message}${details}`, isError: true };
}

export const query = (params: Record<string, string | undefined>): string => {
  const pairs = Object.entries(params).filter((pair): pair is [string, string] => pair[1] !== undefined && pair[1] !== '');
  return pairs.length > 0 ? `?${new URLSearchParams(pairs).toString()}` : '';
};

/** An id as one piece of a path: whatever a model sends, it cannot name a different route. */
export const segment = (value: unknown): string => {
  const text = String(value);
  if (/^\.*$/.test(text)) throw new Error('not an id');
  return encodeURIComponent(text);
};

/** The fields of `args` that were sent, under the names the API uses. */
export const pick = (args: Record<string, unknown>, names: string[]): Record<string, unknown> =>
  Object.fromEntries(names.filter((name) => args[name] !== undefined).map((name) => [name, args[name]]));

export const taskLine = (task: Task): string =>
  `${task.title} (id ${task.id}, ${task.status}${task.startDate ? `, starts ${task.startDate}` : ''}${task.dueDate ? `, due ${task.dueDate}` : ''}${task.repeat ? `, repeats ${task.repeat}` : ''}${task.ownerName ? `, with ${task.ownerName}` : ''})`;

/** The notes tied to a task or a person, as the last lines of its answer; nothing when there are none. */
export const linkedNoteLines = (notes: readonly NoteRef[] | undefined): string[] =>
  notes && notes.length > 0 ? [`Linked notes:\n${notes.map((note) => `- ${note.kind}${note.date ? `, ${note.date}` : ''}: ${note.title} (note ${note.id})`).join('\n')}`] : [];
