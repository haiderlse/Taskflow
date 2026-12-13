import express, { type Router } from 'express';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { INTERNAL_CALLER, type Caller } from '../auth/caller';
import type { ProposedRequest } from '../../../src/shared/exec/accessSchemas';

export type RunResult = { status: number; body: unknown };
export type Runner = (request: ProposedRequest, caller: Caller, reason: string) => Promise<RunResult>;

/**
 * Runs a stored request through the same router a network request goes
 * through, so an approved proposal meets exactly the validation and the rules
 * it would have met had Ali sent it himself. Nothing touches the network: the
 * request object is built here and the answer is read off the response.
 */
export function createRunner(router: Router): Runner {
  const app = express();
  app.use(router);
  return (request, caller, reason) =>
    new Promise<RunResult>((resolve) => {
      const req = new IncomingMessage(new Socket());
      req.method = request.method;
      req.url = request.path;
      req.headers = { host: '127.0.0.1' };
      // No content-length, so the JSON parser leaves this body as it is. The
      // app's reason rides in the body, where every write route looks for it.
      const injected = req as IncomingMessage & { body?: unknown; [INTERNAL_CALLER]?: Caller };
      const body = request.body !== null && typeof request.body === 'object' ? (structuredClone(request.body) as Record<string, unknown>) : {};
      injected.body = reason ? { ...body, reason } : body;
      injected[INTERNAL_CALLER] = caller;

      const res = new ServerResponse(req);
      const chunks: Buffer[] = [];
      const keep = (chunk: unknown) => {
        if (typeof chunk === 'string' || Buffer.isBuffer(chunk)) chunks.push(Buffer.from(chunk));
      };
      res.write = ((chunk: unknown) => {
        keep(chunk);
        return true;
      }) as typeof res.write;
      res.end = ((chunk?: unknown) => {
        keep(chunk);
        const text = Buffer.concat(chunks).toString('utf8');
        let body: unknown = text;
        try {
          body = JSON.parse(text);
        } catch {
          // A route that answers with something other than JSON is kept as text.
        }
        resolve({ status: res.statusCode, body });
        return res;
      }) as typeof res.end;
      app(req, res);
    });
}
