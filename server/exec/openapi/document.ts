import { z } from 'zod';
import { ERROR_CODES } from '../../../src/shared/exec/api';
import type { RouteDoc } from './registry';

type Json = Record<string, unknown>;

/** A zod schema as JSON Schema (OpenAPI 3.1 uses JSON Schema 2020-12 as it is). What cannot be expressed becomes "anything". */
function toSchema(schema: z.ZodType, io: 'input' | 'output'): Json {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema, { io, unrepresentable: 'any' }) as Json;
  return rest;
}

const envelope = (data: Json): Json => ({
  type: 'object',
  required: ['success', 'data'],
  properties: { success: { const: true }, data },
});

const FAILURE: Json = {
  type: 'object',
  required: ['success', 'error', 'code'],
  properties: {
    success: { const: false },
    error: { type: 'string', description: 'What was wrong, and what to send instead' },
    code: { enum: [...ERROR_CODES] },
    details: {},
  },
};

const PROPOSED: Json = envelope({
  type: 'object',
  required: ['proposalId', 'summary', 'status'],
  properties: { proposalId: { type: 'string' }, summary: { type: 'string' }, status: { const: 'pending' } },
});

const json = (schema: Json) => ({ 'application/json': { schema } });
const failure = (description: string) => ({ description, content: json({ $ref: '#/components/schemas/Failure' }) });

/** `/tasks/:id/chase` → `/tasks/{id}/chase`, with its path parameters. */
function openApiPath(path: string): { path: string; names: string[] } {
  const names: string[] = [];
  const converted = path.replace(/:([A-Za-z]+)/g, (_match, name: string) => {
    names.push(name);
    return `{${name}}`;
  });
  return { path: converted, names };
}

function queryParameters(schema: z.ZodType): Json[] {
  const object = toSchema(schema, 'input');
  const properties = (object.properties ?? {}) as Record<string, Json>;
  const required = new Set((object.required ?? []) as string[]);
  return Object.entries(properties).map(([name, property]) => ({ name, in: 'query', required: required.has(name), schema: property }));
}

function operation(route: RouteDoc, names: string[]): Json {
  const success = String(route.status ?? 200);
  const data = route.response ? toSchema(route.response, 'output') : {};
  const notes = [
    route.proposes && `With a propose-scope key this answers 202 with a proposal instead of making the change: ${route.proposes}.`,
    route.ownerOnly && 'Refused (403) for every API key: only Ali can do this.',
  ].filter(Boolean);
  return {
    operationId: `${route.method}${route.path.replace(/[^A-Za-z0-9]+(.)?/g, (_match, next: string | undefined) => (next ?? '').toUpperCase())}`,
    tags: [route.tag],
    summary: route.summary,
    ...(notes.length > 0 ? { description: notes.join(' ') } : {}),
    ...(route.open ? { security: [] } : {}),
    parameters: [
      ...names.map((name) => ({ name, in: 'path', required: true, schema: { type: 'string' } })),
      ...(route.query ? queryParameters(route.query) : []),
      ...(route.method === 'get' ? [] : [{ name: 'X-Reason', in: 'header', required: false, schema: { type: 'string', maxLength: 2000 }, description: 'Why this change is being made; recorded with it. `reason` in the body does the same.' }]),
    ],
    ...(route.body ? { requestBody: { required: true, content: json(toSchema(route.body, 'input')) } } : {}),
    responses: {
      [success]: {
        description: 'Done',
        content: { ...json(envelope(data)), ...(route.alsoAnswers ? { [route.alsoAnswers]: { schema: { type: 'string' } } } : {}) },
      },
      ...(route.proposes ? { '202': { description: 'Stored as a proposal; nothing has changed until Ali approves it', content: json(PROPOSED) } } : {}),
      '400': failure('The request was not valid; `details` names each field'),
      ...(route.open ? {} : { '401': failure('No key, or a key that is unknown or revoked'), '403': failure('The key may not do this'), '429': failure('More than 300 requests in a minute; see Retry-After') }),
      ...(names.length > 0 ? { '404': failure('No such item') } : {}),
    },
  };
}

/** The whole API as an OpenAPI 3.1 document, built from the same zod schemas the routes parse with. */
export function buildOpenApi(routes: readonly RouteDoc[], serverUrl = '/api/exec'): Json {
  const paths: Record<string, Json> = {};
  for (const route of routes) {
    const { path, names } = openApiPath(route.path);
    paths[path] = { ...(paths[path] ?? {}), [route.method]: operation(route, names) };
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Taskflow',
      version: '2',
      description:
        "Ali's record of every project: goals, milestones, tasks, people and a dated log. Start with GET /portfolio, then GET /projects/{id}/brief. " +
        'Every answer is `{ success: true, data }` or `{ success: false, error, code }`. Every change is recorded with who made it and can be undone. ' +
        'A key with the propose scope creates items and adds updates directly; changes that are Ali\'s to decide come back as 202 with a proposal.',
    },
    servers: [{ url: serverUrl }],
    security: [{ apiKey: [] }],
    tags: [
      { name: 'record', description: 'Projects, milestones, updates, the portfolio and the timeline' },
      { name: 'tasks', description: 'Tasks: capture, file, chase, close' },
      { name: 'people', description: 'The people Ali works with: who asked for what, and who is waited on' },
      { name: 'notes', description: 'Notes that belong to no project, tied to tasks, people and projects' },
      { name: 'canvas', description: 'The thought canvas: thoughts, the segments they are grouped in and the connections between them. A `propose` key can read it, not change it' },
      { name: 'history', description: 'What changed, who changed it, and undo' },
      { name: 'access', description: 'Proposals waiting for Ali, and API keys' },
      { name: 'execution', description: "Ali's weekly system: outcomes, Must Ships, deep work. A propose-scope key can read these, not change them" },
      { name: 'meta', description: 'Health and this document' },
    ],
    paths,
    components: {
      securitySchemes: { apiKey: { type: 'http', scheme: 'bearer', description: 'A key from Settings → API keys: `Authorization: Bearer tf_…`' } },
      schemas: { Failure: FAILURE },
    },
  };
}
