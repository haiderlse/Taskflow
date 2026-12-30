import { z } from 'zod';
import * as s from '../../../src/shared/exec/schemas';
import * as p from '../../../src/shared/exec/projectSchemas';
import * as e from '../../../src/shared/exec/eventSchemas';
import * as v from '../../../src/shared/exec/recordViews';
import * as a from '../../../src/shared/exec/accessSchemas';
import * as t from '../../../src/shared/exec/todaySchemas';
import * as r from '../../../src/shared/exec/reviewSchemas';
import * as d from '../../../src/shared/exec/deepWorkSchemas';
import * as c from '../../../src/shared/exec/captureSchemas';
import * as st from '../../../src/shared/exec/sharedTextSchemas';
import * as dep from '../../../src/shared/exec/dependencySchemas';
import * as pe from '../../../src/shared/exec/peopleSchemas';
import * as n from '../../../src/shared/exec/noteSchemas';
import * as cv from '../../../src/shared/exec/canvasSchemas';
import * as ar from '../../../src/shared/exec/areas';
import * as g from '../../../src/shared/exec/goalSchemas';
import * as cal from '../../../src/shared/exec/calendarSchemas';

export type RouteDoc = {
  method: 'get' | 'post' | 'patch' | 'put' | 'delete';
  /** As the router declares it, under /api/exec: `/tasks/:id`. */
  path: string;
  summary: string;
  tag: string;
  body?: z.ZodType;
  query?: z.ZodType;
  /** The `data` of a successful answer. */
  response?: z.ZodType;
  /** Set when a key with the `propose` scope gets a proposal (202) instead of the change: says when. */
  proposes?: string;
  /** Refused for every API key. */
  ownerOnly?: boolean;
  /** Answered without a key. */
  open?: boolean;
  /** The success status when it is not 200. */
  status?: 201;
  /** A second representation, e.g. the markdown brief. */
  alsoAnswers?: string;
};

const id = z.object({ id: z.string() });
const NOT_OWN = 'when the key did not create the item in the last 24 hours';

/**
 * Every route of /api/exec, described once. A test walks the router and fails
 * when a route is missing here or described here without existing.
 */
export const ROUTES: RouteDoc[] = [
  { method: 'get', path: '/health', tag: 'meta', summary: 'Whether the API is up, and its schema version', open: true },
  { method: 'get', path: '/openapi.json', tag: 'meta', summary: 'This document', open: true },

  // ---- The project record ----
  { method: 'get', path: '/portfolio', tag: 'record', summary: 'Every project that is not archived, grouped by area, with its counts and the goals it supports. Read this first to see everything', query: v.portfolioQuerySchema, response: v.portfolioSchema },
  { method: 'get', path: '/projects', tag: 'record', summary: 'Every project with its open-task counts', response: z.array(s.projectSummarySchema) },
  { method: 'post', path: '/projects', tag: 'record', summary: 'Create a project', body: s.projectCreateSchema, response: s.projectSchema, status: 201 },
  { method: 'get', path: '/projects/:id', tag: 'record', summary: 'A project with its outcomes and tasks', response: s.projectDetailSchema },
  { method: 'patch', path: '/projects/:id', tag: 'record', summary: 'Change a project. Send only the fields that change', body: s.projectPatchSchema, response: s.projectSchema, proposes: NOT_OWN },
  { method: 'get', path: '/projects/:id/brief', tag: 'record', summary: 'The one document to read first about a project: goal, milestones with open tasks, what is owed, latest updates, linked notes, the goals it supports, context. `format=md` answers markdown', query: v.briefQuerySchema, response: v.briefSchema, alsoAnswers: 'text/markdown' },
  { method: 'get', path: '/projects/:id/milestones', tag: 'record', summary: "A project's milestones in order", response: z.array(p.milestoneSchema) },
  { method: 'post', path: '/projects/:id/milestones', tag: 'record', summary: 'Add a milestone at the end', body: p.milestoneCreateSchema, response: p.milestoneSchema, status: 201 },
  { method: 'get', path: '/projects/:id/updates', tag: 'record', summary: "A project's update log, newest first", query: p.updateListQuerySchema, response: z.array(p.updateSchema) },
  { method: 'post', path: '/projects/:id/updates', tag: 'record', summary: 'Add an update, decision, risk or meeting note to the log', body: p.updateCreateSchema, response: p.updateSchema, status: 201 },
  { method: 'get', path: '/projects/:id/events', tag: 'history', summary: 'Everything that changed in a project, newest first', query: e.eventListQuerySchema.pick({ limit: true }), response: z.array(e.eventSchema) },
  { method: 'get', path: '/projects/:id/history', tag: 'history', summary: 'The same changes with a title for every item they mention', query: e.eventListQuerySchema.pick({ limit: true }), response: v.historySchema },
  { method: 'get', path: '/projects/:id/gantt', tag: 'record', summary: 'One project for its Gantt chart: milestones in order, every task that is not killed with its start and due date, and which task waits on which', response: v.ganttSchema },
  { method: 'patch', path: '/milestones/:id', tag: 'record', summary: 'Change a milestone', body: p.milestonePatchSchema, response: p.milestoneSchema, proposes: NOT_OWN },
  { method: 'post', path: '/milestones/:id/reorder', tag: 'record', summary: 'Move a milestone to a position (1 is first); answers the milestones in their new order', body: p.milestoneReorderSchema, response: z.array(p.milestoneSchema), proposes: NOT_OWN },
  { method: 'delete', path: '/milestones/:id', tag: 'record', summary: 'Delete a milestone; its tasks stay in the project', response: id, proposes: 'always' },
  { method: 'patch', path: '/updates/:id', tag: 'record', summary: 'Correct the text or kind of an update', body: p.updatePatchSchema, response: p.updateSchema, proposes: NOT_OWN },
  { method: 'get', path: '/timeline', tag: 'record', summary: 'Milestone bars, bars for tasks that have a start date, and due tasks between two dates, one row per project', query: v.timelineQuerySchema, response: v.timelineSchema },
  { method: 'get', path: '/search', tag: 'record', summary: 'Full-text search over projects, milestones, tasks, updates, people, notes and goals; each result says which it is', query: v.searchQuerySchema, response: z.array(v.searchResultSchema) },

  // ---- Tasks ----
  { method: 'post', path: '/capture', tag: 'tasks', summary: 'The one door in: file an ask into the inbox with where it came from. A source (kind + externalId) is never filed twice: a repeat answers 200 with the task it already made, recording `update` as its latest news; `task` is null when Ali deleted it', body: c.captureSchema, response: c.captureResultSchema, status: 201 },
  { method: 'post', path: '/capture/text', tag: 'tasks', summary: 'Capture for a phone share sheet: one piece of text, as JSON `{ text, url?, app? }` or as a text/plain body (64 KB at most). The first line becomes the title, the whole text the notes, and a link in it the source. The same link or text shared twice answers 200 with `duplicate: true`. `message` is one line to show, repeated at the top level of the answer', body: st.sharedTextSchema, response: st.sharedTextResultSchema, status: 201 },
  { method: 'get', path: '/tasks/sources', tag: 'tasks', summary: 'Where every open task came from: one line per source with its kind and link', response: z.array(c.taskSourceSchema) },
  { method: 'get', path: '/tasks/:id', tag: 'tasks', summary: 'A task with the sources it came from (mail threads, messages), what it waits on, and the notes linked to it', response: c.taskDetailSchema },
  { method: 'post', path: '/tasks/:id/updates', tag: 'tasks', summary: 'Record the latest news on a task in one line, optionally with a further source. Changes nothing else', body: c.taskNewsSchema, response: c.taskDetailSchema },
  { method: 'get', path: '/tasks', tag: 'tasks', summary: 'Tasks, newest capture first. Filters combine: status (comma list), projectId, milestoneId, overdueOn, followUpBy, context, week', query: s.taskListQuerySchema, response: z.array(s.taskSchema) },
  { method: 'post', path: '/tasks', tag: 'tasks', summary: 'Capture a task into the inbox: a title and a context. File it with PATCH afterwards (projectId, milestoneId, status, startDate, dueDate)', body: s.taskCreateSchema, response: s.taskSchema, status: 201 },
  { method: 'patch', path: '/tasks/:id', tag: 'tasks', summary: 'Change or file a task. A delegated or waiting task needs ownerName. startDate (when work starts) must not be after dueDate: 400 otherwise, send both to move the task', body: s.taskPatchSchema, response: s.taskSchema, proposes: `always when status becomes done or killed or when outcomeId, mustShipId or scheduledDate changes; otherwise ${NOT_OWN}` },
  { method: 'post', path: '/tasks/:id/roll', tag: 'tasks', summary: 'Move a scheduled task to another day', body: s.taskRollSchema, response: s.taskSchema, proposes: 'always' },
  { method: 'post', path: '/tasks/:id/chase', tag: 'tasks', summary: 'Record that a delegated or waiting task was chased, and when to chase again', body: p.taskChaseSchema, response: s.taskSchema, proposes: 'only when it also changes dueDate' },
  { method: 'post', path: '/tasks/:id/receive', tag: 'tasks', summary: 'Record that what was owed arrived; closes the task', body: p.taskReceiveSchema, response: s.taskSchema, proposes: 'always' },
  { method: 'get', path: '/tasks/:id/dependencies', tag: 'tasks', summary: 'The tasks this one waits on (blockedBy) and the tasks that wait on it (blocks)', response: dep.taskDependenciesSchema },
  { method: 'post', path: '/tasks/:id/dependencies', tag: 'tasks', summary: 'Make the task wait on another task. Refused when it would make a loop. Linking twice changes nothing', body: dep.taskDependencyCreateSchema, response: dep.taskDependenciesSchema, proposes: NOT_OWN },
  { method: 'delete', path: '/tasks/:id/dependencies/:blockedById', tag: 'tasks', summary: 'Stop the task waiting on another task', response: dep.taskDependenciesSchema, proposes: NOT_OWN },
  { method: 'get', path: '/tasks/:id/events', tag: 'history', summary: 'Everything that changed on a task, newest first', response: z.array(e.eventSchema) },
  { method: 'delete', path: '/tasks/:id', tag: 'tasks', summary: 'Delete an inbox item (anything else is killed, not deleted)', response: id, proposes: 'always' },

  // ---- People ----
  { method: 'get', path: '/people', tag: 'people', summary: 'Everyone Ali works with, by name, each with how many open asks came from them and how many tasks wait on them', response: z.array(pe.personSummarySchema) },
  { method: 'post', path: '/people', tag: 'people', summary: 'Add a person. Refused (409) when someone already goes by the name or an alias', body: pe.personCreateSchema, response: pe.personRecordSchema, status: 201 },
  { method: 'post', path: '/people/upsert', tag: 'people', summary: 'By name: add the person, or update whoever already goes by it (as a name or an alias). On an update the stored name stays, aliases are added and other sent fields replace; `created` says which happened', body: pe.personUpsertSchema, response: pe.personUpsertResultSchema, proposes: `when it would change a person the key did not add in the last 24 hours` },
  { method: 'get', path: '/people/:id', tag: 'people', summary: 'A person with the open tasks they asked for, the tasks waiting on them and the notes linked to them. A task belongs to a person when its askedBy or ownerName reads as their name or an alias, in any case', response: pe.personDetailSchema },
  { method: 'patch', path: '/people/:id', tag: 'people', summary: 'Change a person. Send only the fields that change; `aliases` replaces the whole list', body: pe.personPatchSchema, response: pe.personRecordSchema, proposes: NOT_OWN },

  // ---- Notes ----
  { method: 'get', path: '/notes', tag: 'notes', summary: 'Notes that belong to no project, newest first by the day each is about. Filter by kind, and by what a note is tied to (entityType with entityId)', query: n.noteListQuerySchema, response: z.array(n.noteSchema) },
  { method: 'post', path: '/notes', tag: 'notes', summary: 'Add a note (a decision, something about a person, a meeting, a reference), tied to any tasks, people and projects. Every link must exist', body: n.noteCreateSchema, response: n.noteSchema, status: 201 },
  { method: 'get', path: '/notes/:id', tag: 'notes', summary: 'One note in full, with what it is tied to', response: n.noteSchema },
  { method: 'patch', path: '/notes/:id', tag: 'notes', summary: 'Change a note: kind, title, body or date. Links are changed at /notes/{id}/links', body: n.notePatchSchema, response: n.noteSchema, proposes: NOT_OWN },
  { method: 'post', path: '/notes/:id/links', tag: 'notes', summary: 'Tie a note to a task, a person or a project. Linking twice changes nothing', body: n.noteLinkSchema, response: n.noteSchema, proposes: NOT_OWN },
  { method: 'delete', path: '/notes/:id/links/:entityType/:entityId', tag: 'notes', summary: 'Untie a note from a task, a person or a project', response: n.noteSchema, proposes: NOT_OWN },

  // ---- The thought canvas ----
  { method: 'get', path: '/canvas', tag: 'canvas', summary: 'Everything on the thought canvas in one payload: segments, thoughts and connections. Positions are the top left corner in canvas units', response: cv.canvasSchema },
  { method: 'get', path: '/canvases', tag: 'canvas', summary: "All canvases at a glance: the areas that have one, then every project that is not archived", response: z.array(cv.canvasGlanceSchema) },
  { method: 'get', path: '/canvases/areas/:area', tag: 'canvas', summary: "An area's canvas: each of its projects in a segment of its own, with the way into that project's canvas. Drawn once, like a project's", response: cv.ownedCanvasSchema },
  { method: 'post', path: '/canvases/areas/:area/news', tag: 'canvas', summary: "Add the projects an area has gained to its canvas. Nothing already there is moved", response: cv.ownedCanvasSchema },
  { method: 'get', path: '/projects/:id/canvas', tag: 'canvas', summary: "A project's canvas. It is drawn from the project the first time it is asked for and never again; `news` counts what the project has gained since. The project itself is not changed", response: cv.ownedCanvasSchema },
  { method: 'post', path: '/projects/:id/canvas/news', tag: 'canvas', summary: "Add what a project has gained to its canvas, in a segment of its own. Nothing already there is moved", response: cv.ownedCanvasSchema },
  { method: 'post', path: '/thoughts', tag: 'canvas', summary: 'Put a thought on the canvas, in a segment or loose. `id` may be sent, so the caller knows it beforehand', body: cv.thoughtCreateSchema, response: cv.thoughtSchema, status: 201 },
  { method: 'patch', path: '/thoughts/:id', tag: 'canvas', summary: "Change a thought's text, position or segment (`segmentId: null` takes it out)", body: cv.thoughtPatchSchema, response: cv.thoughtSchema },
  { method: 'delete', path: '/thoughts/:id', tag: 'canvas', summary: 'Delete a thought, and the connections it had', response: id },
  { method: 'post', path: '/segments', tag: 'canvas', summary: 'Add a segment: a titled, coloured area of the canvas', body: cv.segmentCreateSchema, response: cv.segmentSchema, status: 201 },
  { method: 'patch', path: '/segments/:id', tag: 'canvas', summary: 'Move, resize, rename or recolour a segment. Its thoughts are not moved with it: their own positions are changed at /thoughts/{id}', body: cv.segmentPatchSchema, response: cv.segmentSchema },
  { method: 'delete', path: '/segments/:id', tag: 'canvas', summary: 'Delete a segment; its thoughts stay on the canvas, in no segment', response: id },
  { method: 'post', path: '/connections', tag: 'canvas', summary: 'Link one thought to another. Refused (409) when that link is there already', body: cv.connectionCreateSchema, response: cv.connectionSchema, status: 201 },
  { method: 'patch', path: '/connections/:id', tag: 'canvas', summary: "Change a connection's label; null takes it off", body: cv.connectionPatchSchema, response: cv.connectionSchema },
  { method: 'delete', path: '/connections/:id', tag: 'canvas', summary: 'Unlink two thoughts', response: id },

  // ---- Goals ----
  { method: 'get', path: '/goals', tag: 'goals', summary: 'Every goal, soonest end of period first, each with its progress (0 to 100) and the projects linked to it with theirs. Filter by status, area and projectId', query: g.goalListQuerySchema, response: z.array(g.goalSchema) },
  { method: 'post', path: '/goals', tag: 'goals', summary: 'Add a goal: an objective above projects, with an area, an optional period, a status and a progress mode (`manual`: the percent sent; `projects`: worked out from the linked projects). Every project in projectIds must exist', body: g.goalCreateSchema, response: g.goalSchema, status: 201, proposes: 'only when status is achieved or dropped' },
  { method: 'get', path: '/goals/:id', tag: 'goals', summary: 'One goal with its progress and its linked projects', response: g.goalSchema },
  { method: 'patch', path: '/goals/:id', tag: 'goals', summary: 'Change a goal. Send only the fields that change. There is no delete: end a goal with status achieved or dropped. Projects are linked at /goals/{id}/projects', body: g.goalPatchSchema, response: g.goalSchema, proposes: `always when status becomes achieved or dropped; otherwise ${NOT_OWN}` },
  { method: 'post', path: '/goals/:id/projects', tag: 'goals', summary: 'Link a project that supports the goal. A project may support several goals. Linking twice changes nothing', body: g.goalProjectLinkSchema, response: g.goalSchema, proposes: NOT_OWN },
  { method: 'delete', path: '/goals/:id/projects/:projectId', tag: 'goals', summary: 'Unlink a project from a goal', response: g.goalSchema, proposes: NOT_OWN },

  // ---- History ----
  { method: 'get', path: '/events', tag: 'history', summary: 'The change history, newest first', query: e.eventListQuerySchema, response: z.array(e.eventSchema) },
  { method: 'post', path: '/events/:id/undo', tag: 'history', summary: 'Put one change back; refused (409) when a later change touched the same fields', response: e.eventSchema, status: 201, proposes: 'always' },

  // ---- Proposals and keys ----
  { method: 'get', path: '/proposals', tag: 'access', summary: 'Changes waiting for Ali (an app sees its own), each with what it would change', query: a.proposalListQuerySchema, response: z.array(a.proposalViewSchema) },
  { method: 'get', path: '/proposals/count', tag: 'access', summary: 'How many proposals are waiting', response: a.proposalCountSchema },
  { method: 'post', path: '/proposals/:id/approve', tag: 'access', summary: 'Run the proposed change as Ali', body: a.proposalDecisionSchema, response: a.proposalSchema, ownerOnly: true },
  { method: 'post', path: '/proposals/:id/reject', tag: 'access', summary: 'Turn the proposal down, with a reason', body: a.proposalDecisionSchema, response: a.proposalSchema, ownerOnly: true },
  { method: 'get', path: '/keys', tag: 'access', summary: 'The API keys that were handed out', response: z.array(a.apiKeySchema), ownerOnly: true },
  { method: 'post', path: '/keys', tag: 'access', summary: 'Create a key; the answer shows it once', body: a.apiKeyCreateSchema, response: a.createdApiKeySchema, status: 201, ownerOnly: true },
  { method: 'get', path: '/keys/sign-in', tag: 'access', summary: 'Whether sign-in for a hosted assistant is open, and until when', response: a.signInWindowSchema, ownerOnly: true },
  { method: 'post', path: '/keys/sign-in', tag: 'access', summary: 'Open sign-in for ten minutes, so one assistant can be approved', response: a.signInWindowSchema, ownerOnly: true },
  { method: 'delete', path: '/keys/:id', tag: 'access', summary: 'Revoke a key', response: a.apiKeySchema, ownerOnly: true },
  { method: 'post', path: '/calendar/import', tag: 'access', summary: 'Run the calendar import once, now: coming events are filed into the inbox; answers how many were new', response: cal.calendarImportCountsSchema, ownerOnly: true },

  // ---- The weekly execution system (Ali's own commitments; a propose key cannot change these) ----
  { method: 'get', path: '/areas', tag: 'execution', summary: 'Every area of projects with what it is called', response: z.array(ar.namedAreaSchema) },
  { method: 'patch', path: '/areas/:area', tag: 'execution', summary: "Name an area; an empty name brings its usual one back. Only the label changes: projects and tasks stay under the same `area`", body: ar.areaPatchSchema, response: ar.namedAreaSchema },
  { method: 'get', path: '/settings', tag: 'execution', summary: 'The schedule and the time zone', response: s.settingsSchema },
  { method: 'put', path: '/settings', tag: 'execution', summary: 'Change the schedule', body: t.settingsUpdateSchema, response: s.settingsSchema },
  { method: 'get', path: '/weeks', tag: 'execution', summary: 'The planning week a date falls in, and the one before', query: s.weekQuerySchema, response: s.weekLookupSchema },
  { method: 'get', path: '/weeks/history', tag: 'execution', summary: 'Earlier weeks', query: r.weekHistoryQuerySchema },
  { method: 'post', path: '/weeks', tag: 'execution', summary: 'Open the planning week of a date', body: s.weekCreateSchema, response: s.weekViewSchema, status: 201 },
  { method: 'get', path: '/weeks/:id', tag: 'execution', summary: 'A week with its outcomes', response: s.weekViewSchema },
  { method: 'get', path: '/weeks/:id/scoreboard', tag: 'execution', summary: "A week's scoreboard", response: r.scoreboardSchema },
  { method: 'post', path: '/weeks/:id/review', tag: 'execution', summary: 'Mark the weekly review done', body: r.weekReviewSchema, response: s.weekViewSchema },
  { method: 'post', path: '/weeks/:id/outcomes', tag: 'execution', summary: 'Add one of the three outcomes of a week', body: s.outcomeCreateSchema, status: 201 },
  { method: 'patch', path: '/outcomes/:id', tag: 'execution', summary: 'Change an outcome', body: s.outcomePatchSchema, response: s.outcomeSchema },
  { method: 'post', path: '/outcomes/:id/roll', tag: 'execution', summary: 'Carry an outcome into another week', body: s.outcomeRollSchema, response: s.outcomeSchema, status: 201 },
  { method: 'post', path: '/outcomes/:id/review', tag: 'execution', summary: 'Grade an outcome in the Friday review', body: r.outcomeReviewSchema },
  { method: 'get', path: '/must-ships', tag: 'execution', summary: 'Must Ships by day or by status', query: t.mustShipQuerySchema, response: z.array(t.mustShipSchema) },
  { method: 'post', path: '/must-ships', tag: 'execution', summary: 'Set the one Must Ship of a day', body: t.mustShipCreateSchema, response: t.mustShipSchema, status: 201 },
  { method: 'patch', path: '/must-ships/:id', tag: 'execution', summary: 'Change or grade a Must Ship', body: t.mustShipPatchSchema, response: t.mustShipSchema },
  { method: 'post', path: '/must-ships/:id/roll', tag: 'execution', summary: 'Move a Must Ship to another day; answers the copy made for that day', body: t.mustShipRollSchema, response: t.mustShipSchema, status: 201 },
  { method: 'post', path: '/must-ships/:id/block', tag: 'execution', summary: 'Mark a Must Ship blocked and file the next action', body: d.blockerSchema, response: r.mustShipBlockResultSchema },
  { method: 'get', path: '/days/:date', tag: 'execution', summary: 'One day: its Must Ship, secondaries, follow-ups and deep work', response: t.dayViewSchema },
  { method: 'put', path: '/days/:date/slots', tag: 'execution', summary: 'Set the two secondary tasks of a day', body: t.daySlotsSchema, response: t.dayViewSchema },
  { method: 'post', path: '/days/:date/shutdown', tag: 'execution', summary: 'Close the day', body: r.emptyBodySchema, response: t.dayViewSchema },
  { method: 'get', path: '/deep-work', tag: 'execution', summary: 'Deep-work blocks', query: d.deepWorkQuerySchema, response: z.array(t.deepWorkBlockSchema) },
  { method: 'post', path: '/deep-work', tag: 'execution', summary: 'Plan a deep-work block', body: d.deepWorkCreateSchema, response: t.deepWorkBlockSchema, status: 201 },
  { method: 'patch', path: '/deep-work/:id', tag: 'execution', summary: 'Change a deep-work block', body: d.deepWorkPatchSchema, response: t.deepWorkBlockSchema },
  { method: 'post', path: '/deep-work/:id/start', tag: 'execution', summary: 'Start a block', response: t.deepWorkBlockSchema },
  { method: 'post', path: '/deep-work/:id/pause', tag: 'execution', summary: 'Pause a block', response: t.deepWorkBlockSchema },
  { method: 'post', path: '/deep-work/:id/resume', tag: 'execution', summary: 'Resume a block', response: t.deepWorkBlockSchema },
  { method: 'post', path: '/deep-work/:id/finish', tag: 'execution', summary: 'End a block with its result', body: d.deepWorkFinishSchema, response: d.finishResultSchema },
];
