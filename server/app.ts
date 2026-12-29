import express, { type ErrorRequestHandler } from 'express';
import type Database from 'better-sqlite3';
import { openDb, initSchema } from './db/connection';
import { seed } from './db/seed';
import { usersRouter } from './routes/users';
import { projectsRouter } from './routes/projects';
import { tasksRouter } from './routes/tasks';
import { BadRequestError } from './db/sql';
import { prepareExecDb } from './exec/db/prepare';
import { createExecRouter, refuseCrossSiteWrites } from './exec/router';
import { CANVAS_PATHS } from './exec/routes/canvas';
import { accessConfig, createAccessVerifier, verifyAccess } from './exec/auth/access';
import { backupDir, backupSameDiskAllowed, calendarConfig, execDbPath, isLoopback, ownerEmail } from './config';
import { hostName, resolveCaller } from './exec/auth/caller';
import { nowIso } from './exec/clock';
import { ApiError } from './exec/http';
import type { ExecRouterOptions } from './exec/router';
import { mcpHttpRouter } from './mcp/http';
import { oauthConfig, type OAuthConfig } from './oauth/config';
import { oauthRouter, resourceMetadataUrl } from './oauth/routes';
import { consentRouter } from './oauth/consent';
import type { RateLimiter } from './exec/auth/rateLimit';

export type AppOptions = ExecRouterOptions & {
  mcpLimiter?: RateLimiter;
  mcpFailureLimiter?: RateLimiter;
  /** Sign-in for the remote connector. Off unless both public addresses are configured. */
  oauth?: OAuthConfig;
  oauthRegisterLimiter?: RateLimiter;
  oauthLimiter?: RateLimiter;
};

// Never a stack trace, never a file path, never a driver-internal message —
// only a short, safe description of what was wrong with the request.
const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof BadRequestError) {
    res.status(400).json({ error: err.message });
    return;
  }
  // express.json() rejections (malformed JSON, oversized body) carry a 4xx status.
  const status = (err as { status?: unknown } | null | undefined)?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    res.status(status).json({ error: status === 413 ? 'request body too large' : 'invalid request body' });
    return;
  }
  const sqliteCode = (err as { code?: unknown } | null | undefined)?.code;
  if (typeof sqliteCode === 'string' && sqliteCode.startsWith('SQLITE_CONSTRAINT')) {
    console.error('Constraint violation:', err);
    res.status(400).json({ error: 'constraint violation' });
    return;
  }
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'internal server error' });
};

const underTestRunner = () => Boolean(process.env.VITEST || process.env.NODE_ENV === 'test');

export function createApp(injected?: Database.Database, execInjected?: Database.Database, execOptions?: AppOptions) {
  let db = injected;
  if (!db) {
    // A future test that forgets to inject a database must fail loudly
    // here, not silently create and seed a real data/taskflow.db file.
    if (underTestRunner()) {
      throw new Error(
        "createApp() was called without an injected database while running under the test runner " +
        "(VITEST or NODE_ENV=test is set). Inject one explicitly, e.g. createApp(openDb(':memory:'))."
      );
    }
    db = openDb(process.env.DB_PATH ?? 'data/taskflow.db');
    initSchema(db);
    seed(db);
  }
  // The execution database is created by migrations, so an in-memory one is
  // always safe under the test runner; only a real run touches the file.
  // A real run copies an existing database to the backup folder before migrating it.
  const execDb =
    execInjected ??
    (underTestRunner()
      ? prepareExecDb(':memory:')
      : prepareExecDb(execDbPath(process.env), {
          backupDir: backupDir(process.env),
          allowSameDisk: backupSameDiskAllowed(process.env),
        }));

  const app = express();
  // Mounted before the app-level parser so the exec router's own express.json()
  // handles every /api/exec/* body; legacy routes still get the parser below.
  // Under the test runner the owner address comes from the test, never from the machine's environment.
  // The same holds for the check of Cloudflare Access's signed token.
  const owner = execOptions?.ownerEmail ?? (underTestRunner() ? undefined : ownerEmail(process.env));
  const accessSettings = underTestRunner() ? undefined : accessConfig(process.env);
  const access = execOptions?.access ?? (accessSettings ? createAccessVerifier(accessSettings) : undefined);
  // Under the test runner the calendar's link comes from the test too: a test never fetches the real one.
  const calendar = execOptions?.calendar ?? (underTestRunner() ? undefined : { config: calendarConfig(process.env) });
  const exec = createExecRouter(execDb, { ...execOptions, ownerEmail: owner, access, calendar });
  app.use('/api/exec', exec);
  // The thought canvas also answers at /api/canvas, /api/thoughts and so on: the
  // same router, so the same checks on who is asking.
  for (const path of CANVAS_PATHS) {
    app.use(`/api${path}`, (req, res, next) => {
      req.url = path + req.url;
      exec(req, res, next);
    });
  }
  // Under the test runner sign-in comes from the test, never from the machine's environment.
  const oauth = execOptions?.oauth ?? (underTestRunner() ? undefined : oauthConfig(process.env));
  // The connector for AIs that are not on this machine. Always needs a key or an approved app's token; see server/mcp/http.ts.
  app.use(
    '/mcp',
    mcpHttpRouter(execDb, {
      clock: execOptions?.clock,
      limiter: execOptions?.mcpLimiter,
      failureLimiter: execOptions?.mcpFailureLimiter,
      resourceMetadataUrl: oauth ? resourceMetadataUrl(oauth) : undefined,
    })
  );
  if (oauth) {
    // What an assistant's servers call to sign in (public), and the page where Ali approves (owner only).
    app.use(oauthRouter(execDb, oauth, { clock: execOptions?.clock, registerLimiter: execOptions?.oauthRegisterLimiter, limiter: execOptions?.oauthLimiter }));
    app.use('/api/oauth/consent', consentRouter(execDb, oauth, { clock: execOptions?.clock, ownerEmail: owner, access }));
  }
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  // The old workspace's routes have no login of their own, so they are Ali's
  // alone by the same rule as the rest: a request addressed to this machine
  // (the web app's proxy) that either never crossed the tunnel or carries his
  // signed Access token. Never a key, and never a write a browser sent on
  // another website's behalf.
  const legacyClock = execOptions?.clock ?? nowIso;
  app.use('/api', verifyAccess(access), (req, res, next) => {
    try {
      if (isLoopback(hostName(req.get('host'))) && resolveCaller(req, execDb, { ownerEmail: owner, access }, legacyClock()).scope === 'owner') {
        return refuseCrossSiteWrites(req, res, (refused?: unknown) => {
          if (refused instanceof ApiError) return void res.status(refused.status).json({ error: refused.message });
          next(refused);
        });
      }
    } catch {
      // Not Ali: answered below like any address that does not exist.
    }
    res.status(404).json({ error: 'not found' });
  });
  app.use(express.json({ limit: '5mb' }));
  app.use('/api/users', usersRouter(db));
  app.use('/api/projects', projectsRouter(db));
  app.use('/api/tasks', tasksRouter(db));
  // Error-handling middleware must be registered last, after all routes.
  app.use(errorHandler);

  // The entry point calls this on SIGINT/SIGTERM so WAL files are checkpointed on exit.
  app.locals.execDb = execDb;
  app.locals.closeDatabases = () => {
    execDb.close();
    db.close();
  };

  return app;
}
