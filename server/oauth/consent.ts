import express, { Router, type Request, type RequestHandler, type Response } from 'express';
import type Database from 'better-sqlite3';
import { timingSafeEqual } from 'node:crypto';
import { nowIso } from '../exec/clock';
import { resolveCaller, type AuthOptions } from '../exec/auth/caller';
import { verifyAccess } from '../exec/auth/access';
import type { OAuthConfig } from './config';
import { redirectShown } from './redirects';
import { approveRequest, denyRequest, getClient, pendingRequest, signInOpenUntil, type AuthRequest, type OAuthClient } from './store';

const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  // No scripts, no outside resources, never inside a frame: the page is two buttons.
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

const page = (title: string, body: string): string => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · Taskflow</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;background:#f6f7f9;color:#16181d;margin:0;padding:24px}
main{max-width:460px;margin:8vh auto;background:#fff;border:1px solid #dfe3e8;border-radius:12px;padding:28px}
h1{font-size:20px;margin:0 0 12px}dl{margin:16px 0}dt{font-size:13px;color:#5b6472}dd{margin:0 0 12px;font-weight:600;overflow-wrap:anywhere}
ul{padding-left:20px;margin:8px 0 20px}form{display:flex;gap:12px}
button{font:inherit;padding:10px 18px;border-radius:8px;border:1px solid #c9d0d9;background:#fff;cursor:pointer}
button[value=approve]{background:#16181d;color:#fff;border-color:#16181d}p.note{font-size:13px;color:#5b6472}
</style></head><body><main>${body}</main></body></html>`;

const message = (res: Response, status: number, title: string, text: string): void => {
  res.status(status).set(HEADERS).send(page(title, `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p>`));
};

const ago = (then: string, now: string): string => {
  const seconds = Math.max(0, Math.round((Date.parse(now) - Date.parse(then)) / 1000));
  if (seconds < 90) return `${seconds} seconds ago`;
  return seconds < 5400 ? `${Math.round(seconds / 60)} minutes ago` : `${Math.round(seconds / 3600)} hours ago`;
};

/**
 * Anyone can register an app and call it "Claude", so the name proves nothing.
 * What Ali can check is on the page: where he will be sent back to, and that
 * the app turned up moments ago, when he himself pressed Connect.
 */
const consentBody = (client: OAuthClient, request: AuthRequest, csrf: string, now: string): string => `<h1>Connect an app to Taskflow?</h1>
<dl><dt>It calls itself</dt><dd>${escapeHtml(client.name)}</dd>
<dt>You will be sent back to</dt><dd>${escapeHtml(redirectShown(request.redirectUri))}</dd>
<dt>It first asked to connect</dt><dd>${escapeHtml(ago(client.createdAt, now))}</dd></dl>
<p>If you approve, this app can:</p>
<ul><li>read your projects and tasks</li><li>add tasks, projects, milestones and updates</li>
<li>ask to close tasks or move dates, which wait for your approval</li></ul>
<form method="post" action="/api/oauth/consent/${encodeURIComponent(request.id)}">
<input type="hidden" name="csrf" value="${escapeHtml(csrf)}">
<button name="decision" value="approve">Approve</button><button name="decision" value="deny">Refuse</button></form>
<p class="note">Approve only if you pressed Connect in that assistant yourself, in the last few minutes. A link someone sent you is not that: refuse it. You can end an app's access any time in Settings → API keys.</p>`;

const SHUT = `<h1>Sign-in is shut</h1>
<p>An app is asking to connect, and you have not opened sign-in.</p>
<p><strong>If a link brought you here, stop: close this page.</strong> Someone may be trying to connect their own assistant to your Taskflow.</p>
<p>If you are connecting an assistant yourself right now: in Taskflow, go to Settings → API keys → Connect an assistant, then reload this page.</p>`;

const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Where Ali approves or refuses an app that asked to connect. It is served
 * under `/api/oauth/consent`, which the web app's own hostname proxies to this
 * machine: that hostname sits behind his login, so the API sees the request
 * the way it sees the web app's own. Only the owner gets past the first line;
 * an API key, a connected app's token or a request under the API's public
 * hostname does not.
 */
export function consentRouter(db: Database.Database, config: OAuthConfig, options: AuthOptions = {}): Router {
  const clock = options.clock ?? nowIso;
  const router = Router();

  const ownerOnly: RequestHandler = (req, res, next) => {
    try {
      if (resolveCaller(req, db, options, clock()).scope !== 'owner') return message(res, 403, 'Only Ali can do this', 'An app cannot approve itself or another app.');
    } catch {
      return message(res, 401, 'Sign in first', 'Open this page through the Taskflow web app, signed in as its owner.');
    }
    next();
  };
  router.use(verifyAccess(options.access));
  router.use(ownerOnly);

  router.get('/:id', (req, res) => {
    const pending = pendingRequest(db, String(req.params.id), clock());
    const client = pending ? getClient(db, pending.request.clientId) : null;
    if (!pending || !client) return message(res, 404, 'This request has expired', 'Go back to the assistant and connect again.');
    if (signInOpenUntil(db, clock()) === null) return void res.status(200).set(HEADERS).send(page('Sign-in is shut', SHUT));
    res.status(200).set(HEADERS).send(page('Connect an app', consentBody(client, pending.request, pending.csrf, clock())));
  });

  router.post('/:id', express.urlencoded({ extended: false, limit: '4kb' }), (req: Request, res: Response) => {
    // A form another website made the browser send never decides anything.
    const site = req.get('Sec-Fetch-Site');
    if (site !== undefined && site !== 'same-origin' && site !== 'none') return message(res, 403, 'Refused', 'This request came from another website.');
    const now = clock();
    const pending = pendingRequest(db, String(req.params.id), now);
    if (!pending) return message(res, 404, 'This request has expired', 'Go back to the assistant and connect again.');
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.csrf !== 'string' || !same(body.csrf, pending.csrf)) return message(res, 403, 'Refused', 'This form was not the one Taskflow showed you.');

    const url = new URL(pending.request.redirectUri);
    if (pending.request.state) url.searchParams.set('state', pending.request.state);
    url.searchParams.set('iss', config.issuer);
    if (body.decision === 'approve' && signInOpenUntil(db, now) === null) return void res.status(403).set(HEADERS).send(page('Sign-in is shut', SHUT));
    if (body.decision === 'approve') {
      const approved = approveRequest(db, String(req.params.id), now);
      if (!approved) return message(res, 404, 'This request has expired', 'Go back to the assistant and connect again.');
      url.searchParams.set('code', approved.code);
    } else {
      denyRequest(db, String(req.params.id), now);
      url.searchParams.set('error', 'access_denied');
    }
    res.set('Cache-Control', 'no-store').redirect(303, url.toString());
  });

  return router;
}
