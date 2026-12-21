import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type Database from 'better-sqlite3';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import { sharedTextResultSchema, SHARED_BODY_LIMIT_BYTES } from '../../../src/shared/exec/sharedTextSchemas';
import type { CreatedApiKey } from '../../../src/shared/exec/accessSchemas';

const API = '/api/exec';
const PATH = `${API}/capture/text`;
const NOW = '2026-12-21T05:00:00.000Z';
const PUBLIC_HOST = 'api.example.org';
let app: Express;
let db: Database.Database;

const bearer = (key: string) => `Bearer ${key}`;
const shareJson = (body: unknown, key?: string) => {
  const call = request(app).post(PATH);
  return (key ? call.set('authorization', bearer(key)) : call).send(body as object);
};
const sharePlain = (text: string, key?: string) => {
  const call = request(app).post(PATH).set('content-type', 'text/plain; charset=utf-8');
  return (key ? call.set('authorization', bearer(key)) : call).send(text);
};
const count = (sql: string) => db.prepare(sql).pluck().get() as number;
const newKey = async (name: string, scopes: string[]) => ((await request(app).post(`${API}/keys`).send({ name, scopes })).body.data as CreatedApiKey).key;

beforeEach(() => {
  const legacy = openDb(':memory:');
  initSchema(legacy);
  db = prepareExecDb(':memory:');
  app = createApp(legacy, db, { clock: () => NOW });
});

describe('POST /api/exec/capture/text', () => {
  it('files plain text into the inbox and answers with a line to show', async () => {
    const res = await sharePlain('Call the supplier about the pallets\nThey rang twice this week.');
    expect(res.status).toBe(201);
    expect(sharedTextResultSchema.safeParse(res.body.data).success).toBe(true);
    expect(res.body).toMatchObject({ success: true, message: 'Captured: Call the supplier about the pallets' });
    expect(res.body.data).toMatchObject({
      duplicate: false,
      message: 'Captured: Call the supplier about the pallets',
      task: { title: 'Call the supplier about the pallets', notes: 'Call the supplier about the pallets\nThey rang twice this week.', status: 'inbox', context: 'work', projectId: null, scheduledDate: null },
    });
    expect(res.body.data.sources).toHaveLength(1);
    expect(res.body.data.sources[0]).toMatchObject({ kind: 'other', url: null, actor: 'ali' });
  });

  it('files JSON { text } the same way', async () => {
    const res = await shareJson({ text: 'Renew the trade licence' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ duplicate: false, task: { title: 'Renew the trade licence', notes: '', status: 'inbox' } });
    expect(res.body.message).toBe('Captured: Renew the trade licence');
  });

  it('attaches a link from the text, or the url sent beside it, as the source', async () => {
    const inText = await shareJson({ text: 'Pricing page to review https://example.com/pricing' });
    expect(inText.body.data.sources[0]).toMatchObject({ kind: 'other', url: 'https://example.com/pricing' });
    const beside = await shareJson({ text: 'An article on rebates', url: 'https://example.com/rebates', app: 'WhatsApp' });
    expect(beside.body.data.sources[0]).toMatchObject({ kind: 'whatsapp', url: 'https://example.com/rebates' });
  });

  it('reports the same link shared twice as a duplicate and files nothing new', async () => {
    const first = await shareJson({ text: 'Read this https://example.com/post' });
    const again = await sharePlain('https://example.com/post');
    expect(again.status).toBe(200);
    expect(again.body.data).toMatchObject({ duplicate: true, task: { id: first.body.data.task.id } });
    expect(again.body.message).toBe('Already captured: Read this https://example.com/post');
    expect(count('SELECT count(*) FROM tasks')).toBe(1);
    expect(count('SELECT count(*) FROM sources')).toBe(1);
  });

  it('reports the same text shared twice as a duplicate', async () => {
    await sharePlain('Order more labels\r\n');
    const again = await shareJson({ text: '  Order more labels' });
    expect(again.status).toBe(200);
    expect(again.body.data.duplicate).toBe(true);
    expect(count('SELECT count(*) FROM tasks')).toBe(1);
  });

  it('does not bring back what was captured and then deleted', async () => {
    const first = await sharePlain('Order more labels');
    await request(app).delete(`${API}/tasks/${first.body.data.task.id}`);
    const again = await sharePlain('Order more labels');
    expect(again.status).toBe(200);
    expect(again.body.data).toMatchObject({ duplicate: true, task: null });
    expect(again.body.message).toBe('Already captured and deleted, so not filed again: Order more labels');
    expect(count('SELECT count(*) FROM tasks')).toBe(0);
  });

  it('cuts a long text to the title and notes limits', async () => {
    const res = await sharePlain(`${'word '.repeat(60)}\n${'more '.repeat(2000)}`);
    expect(res.status).toBe(201);
    expect(res.body.data.task.title.length).toBeLessThanOrEqual(200);
    expect(res.body.data.task.notes.length).toBeLessThanOrEqual(4000);
    expect(res.body.data.task.notes).toContain('cut here');
  });

  it('records the reason sent with it and leaves it out of the text', async () => {
    const res = await shareJson({ text: 'Check the invoice', reason: 'shared from the phone' });
    expect(res.status).toBe(201);
    const events = (await request(app).get(`${API}/tasks/${res.body.data.task.id}/events`)).body.data as { reason: string }[];
    expect(events[0].reason).toBe('shared from the phone');
  });
});

describe('what the text route refuses', () => {
  it('refuses empty or blank text with a message that says what to send', async () => {
    for (const res of [await sharePlain('   \n  '), await shareJson({ text: ' ' }), await shareJson({ text: '' })]) {
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ success: false, code: 'VALIDATION' });
      expect(res.body.error).toContain('text is empty');
    }
    expect(count('SELECT count(*) FROM tasks')).toBe(0);
  });

  it('refuses a body that is neither text nor JSON, and one with no body', async () => {
    const form = await request(app).post(PATH).set('content-type', 'application/x-www-form-urlencoded').send('text=hello');
    expect(form.status).toBe(400);
    expect(form.body.error).toContain('text/plain');
    const none = await request(app).post(PATH);
    expect(none.status).toBe(400);
    expect(none.body.error).toContain('text/plain');
  });

  it('refuses JSON without text, with unknown fields, or with a url that is not a web address', async () => {
    expect((await shareJson({})).status).toBe(400);
    expect((await shareJson({ text: 42 })).status).toBe(400);
    expect((await shareJson({ text: 'Hello', title: 'Hello' })).status).toBe(400);
    const badUrl = await shareJson({ text: 'Hello', url: 'javascript:alert(1)' });
    expect(badUrl.status).toBe(400);
    expect(badUrl.body.details).toEqual([expect.objectContaining({ path: 'url' })]);
    expect(count('SELECT count(*) FROM tasks')).toBe(0);
  });

  it('takes an empty url or app as not sent', async () => {
    const res = await shareJson({ text: 'Hello there', url: '', app: '' });
    expect(res.status).toBe(201);
    expect(res.body.data.sources[0]).toMatchObject({ kind: 'other', url: null });
  });

  it('refuses a body over the limit, as text or as JSON, and takes one just under it', async () => {
    const over = 'a'.repeat(SHARED_BODY_LIMIT_BYTES + 1);
    const plain = await sharePlain(over);
    expect(plain.status).toBe(413);
    expect(plain.body).toEqual({ success: false, error: 'request body too large', code: 'VALIDATION' });
    const json = await shareJson({ text: over });
    expect(json.status).toBe(413);
    expect(count('SELECT count(*) FROM tasks')).toBe(0);
    expect((await sharePlain('a '.repeat(SHARED_BODY_LIMIT_BYTES / 2 - 1))).status).toBe(201);
  });

  it('leaves the other routes at their own limit', async () => {
    const big = await request(app).post(`${API}/tasks`).send({ title: 'x', context: 'work', padding: 'p'.repeat(SHARED_BODY_LIMIT_BYTES * 2) });
    expect(big.status).toBe(400);
  });

  it('refuses a write a browser sends from another website', async () => {
    const res = await sharePlain('Hello').set('Sec-Fetch-Site', 'cross-site');
    expect(res.status).toBe(403);
    expect(count('SELECT count(*) FROM tasks')).toBe(0);
  });
});

describe('who may share text', () => {
  it('needs a key under a public hostname, before the body is read', async () => {
    const none = await sharePlain('Hello').set('host', PUBLIC_HOST);
    expect(none.status).toBe(401);
    const large = await sharePlain('a'.repeat(SHARED_BODY_LIMIT_BYTES + 1)).set('host', PUBLIC_HOST);
    expect(large.status).toBe(401);
    const wrong = await sharePlain('Hello', 'tf_wrong').set('host', PUBLIC_HOST);
    expect(wrong.status).toBe(401);
    expect(count('SELECT count(*) FROM tasks')).toBe(0);
  });

  it('files at once for a propose key, under the key name, with no proposal', async () => {
    const key = await newKey('iphone', ['propose']);
    const json = await shareJson({ text: 'From the share sheet https://example.com/a' }, key).set('host', PUBLIC_HOST);
    expect(json.status).toBe(201);
    expect(json.body.data.sources[0].actor).toBe('app:iphone');
    const plain = await sharePlain('Typed on the phone', key).set('host', PUBLIC_HOST);
    expect(plain.status).toBe(201);
    expect(plain.body.message).toBe('Captured: Typed on the phone');
    const again = await sharePlain('Typed on the phone', key).set('host', PUBLIC_HOST);
    expect(again.status).toBe(200);
    expect(count('SELECT count(*) FROM proposals')).toBe(0);
    expect(count('SELECT count(*) FROM tasks')).toBe(2);
  });

  it('refuses a propose key the same bad body the route would refuse', async () => {
    const key = await newKey('iphone', ['propose']);
    expect((await sharePlain('  ', key)).status).toBe(400);
    expect((await shareJson({ text: 'Hello', extra: true }, key)).status).toBe(400);
    expect(count('SELECT count(*) FROM tasks')).toBe(0);
  });

  it('files at once for a write key', async () => {
    const key = await newKey('phone-write', ['write']);
    const res = await shareJson({ text: 'From a write key' }, key).set('host', PUBLIC_HOST);
    expect(res.status).toBe(201);
    expect(res.body.data.sources[0].actor).toBe('app:phone-write');
  });

  it('refuses a read key', async () => {
    const key = await newKey('reader', ['read']);
    for (const res of [await shareJson({ text: 'Hello' }, key), await sharePlain('Hello', key)]) {
      expect(res.status).toBe(403);
      expect(res.body.error).toContain('this key can only read');
    }
    expect(count('SELECT count(*) FROM tasks')).toBe(0);
  });

  it('refuses a revoked key', async () => {
    const key = await newKey('iphone', ['propose']);
    const id = ((await request(app).get(`${API}/keys`)).body.data as { id: string; name: string }[]).find((row) => row.name === 'iphone')?.id;
    await request(app).delete(`${API}/keys/${id}`);
    const res = await sharePlain('After the phone was lost', key).set('host', PUBLIC_HOST);
    expect(res.status).toBe(401);
    expect(count('SELECT count(*) FROM tasks')).toBe(0);
  });
});
