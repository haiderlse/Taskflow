import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { Router } from 'express';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import { execMounts, OPEN_PATHS } from '../router';
import { ROUTES } from '../openapi/registry';
import { buildOpenApi } from '../openapi/document';

type Layer = { route?: { path: string; methods: Record<string, boolean> } };
type Operation = { operationId: string; summary: string; responses: Record<string, unknown>; parameters: { name: string; in: string }[]; description?: string; requestBody?: unknown; security?: unknown[] };

const key = (method: string, path: string) => `${method.toLowerCase()} ${path.replace(/\/$/, '') || '/'}`;

/** Every route the router really serves, read off the routers themselves. */
function mounted(): string[] {
  const db = prepareExecDb(':memory:');
  const found = OPEN_PATHS.map((path) => key('get', path));
  for (const [prefix, router] of execMounts(db, Router())) {
    for (const layer of (router as unknown as { stack: Layer[] }).stack) {
      if (!layer.route) continue;
      for (const method of Object.keys(layer.route.methods)) found.push(key(method, prefix + layer.route.path));
    }
  }
  return found.sort();
}

describe('the route registry', () => {
  it('describes every route the router serves, and nothing else', () => {
    const described = ROUTES.map((route) => key(route.method, route.path)).sort();
    expect(described).toEqual(mounted());
    expect(new Set(described).size).toBe(described.length);
  });

  it('gives every route a summary', () => {
    for (const route of ROUTES) expect([route.path, route.summary.length > 10]).toEqual([route.path, true]);
  });
});

describe('the OpenAPI document', () => {
  const document = buildOpenApi(ROUTES) as {
    openapi: string;
    info: { title: string; version: string };
    paths: Record<string, Record<string, Operation>>;
    components: { securitySchemes: Record<string, unknown>; schemas: Record<string, unknown> };
    security: unknown[];
  };
  const operations = Object.entries(document.paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, operation]) => ({ path, method, operation })));

  it('has the shape OpenAPI 3.1 asks for', () => {
    expect(document.openapi).toBe('3.1.0');
    expect(document.info).toMatchObject({ title: 'Taskflow', version: expect.any(String) });
    expect(document.components.securitySchemes).toHaveProperty('apiKey');
    expect(operations).toHaveLength(ROUTES.length);
    for (const { path, method, operation } of operations) {
      const where = `${method} ${path}`;
      expect([where, path.startsWith('/') && !path.includes(':')]).toEqual([where, true]);
      expect([where, ['get', 'post', 'patch', 'put', 'delete'].includes(method)]).toEqual([where, true]);
      expect([where, typeof operation.summary]).toEqual([where, 'string']);
      expect([where, Object.keys(operation.responses).some((status) => status.startsWith('2'))]).toEqual([where, true]);
      // Every {name} in the path is declared as a required path parameter.
      const inPath = [...path.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
      expect([where, operation.parameters.filter((parameter) => parameter.in === 'path').map((parameter) => parameter.name)]).toEqual([where, inPath]);
    }
    expect(new Set(operations.map(({ operation }) => operation.operationId)).size).toBe(operations.length);
    expect(() => JSON.stringify(document)).not.toThrow();
  });

  it('carries the zod schemas: fields, enums and limits', () => {
    const patch = document.paths['/tasks/{id}'].patch as unknown as { requestBody: { content: { 'application/json': { schema: { properties: Record<string, { enum?: string[] }>; additionalProperties: boolean } } } } };
    const schema = patch.requestBody.content['application/json'].schema;
    expect(Object.keys(schema.properties)).toEqual(expect.arrayContaining(['title', 'status', 'dueDate', 'projectId', 'milestoneId', 'ownerName']));
    expect(schema.properties.status.enum).toEqual(['inbox', 'this_week', 'later', 'delegated', 'waiting', 'done', 'killed']);
    expect(schema.additionalProperties).toBe(false);
    const timeline = document.paths['/timeline'].get;
    expect(timeline.parameters.map((parameter) => parameter.name)).toEqual(['from', 'to', 'projects']);
  });

  it('says which changes come back as a proposal, and which only Ali can make', () => {
    const patch = document.paths['/tasks/{id}'].patch;
    expect(patch.description).toContain('202');
    expect(patch.description).toContain('status becomes done or killed');
    expect(patch.responses).toHaveProperty('202');
    expect(document.paths['/tasks'].post.responses).not.toHaveProperty('202');
    expect(document.paths['/keys'].post.description).toContain('only Ali');
    expect(document.paths['/health'].get.security).toEqual([]);
  });

  it('is served at /openapi.json', async () => {
    const legacy = openDb(':memory:');
    initSchema(legacy);
    const res = await request(createApp(legacy, prepareExecDb(':memory:'))).get('/api/exec/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.1.0');
    expect(Object.keys(res.body.paths).length).toBeGreaterThan(40);
  });
});
