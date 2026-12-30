import { z } from 'zod';
import { fields } from './schemas';

/** API keys for other apps, and the proposals an app with the `propose` scope leaves for Ali. */

const { uuid, timestamp } = fields;

// ---- API keys ----

export const SCOPES = ['read', 'propose', 'write'] as const;
export const scopeSchema = z.enum(SCOPES, { error: 'a scope is read, propose or write' });
export type Scope = z.infer<typeof scopeSchema>;

/** What a key may do is its widest scope. */
export const widestScope = (scopes: readonly Scope[]): Scope =>
  scopes.includes('write') ? 'write' : scopes.includes('propose') ? 'propose' : 'read';

export const KEY_PREFIX = 'tf_';

export const apiKeySchema = z.object({
  id: uuid,
  /** The app's short name: "hermes", "clarus", "phone". */
  name: z.string(),
  /** How the app appears in the history: `app:hermes`. */
  actor: z.string(),
  scopes: z.array(scopeSchema),
  createdAt: timestamp,
  lastUsedAt: timestamp.nullable(),
  revokedAt: timestamp.nullable(),
});
export type ApiKey = z.infer<typeof apiKeySchema>;

export const apiKeyCreateSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9:_-]{0,39}$/, 'name is 1 to 40 characters: lowercase letters, digits, - _ and :, starting with a letter or digit')
    .refine((name) => name !== 'ali' && !name.startsWith('ali:') && !name.startsWith('ali '), 'that name is taken by the owner'),
  scopes: z.array(scopeSchema).min(1, 'send at least one scope: read, propose or write').max(3).default(['propose']),
});
export type ApiKeyCreate = z.infer<typeof apiKeyCreateSchema>;

/** The answer to creating a key: the only time the key itself is shown. */
export const createdApiKeySchema = apiKeySchema.extend({ key: z.string() });
export type CreatedApiKey = z.infer<typeof createdApiKeySchema>;

// ---- Proposals ----

export const PROPOSAL_STATUSES = ['pending', 'approved', 'rejected', 'failed'] as const;
export const proposalStatusSchema = z.enum(PROPOSAL_STATUSES);
export type ProposalStatus = z.infer<typeof proposalStatusSchema>;

export const proposedRequestSchema = z.object({
  method: z.enum(['POST', 'PATCH', 'PUT', 'DELETE']),
  /** The path under /api/exec, e.g. `/tasks/<id>`. */
  path: z.string(),
  body: z.unknown(),
});
export type ProposedRequest = z.infer<typeof proposedRequestSchema>;

export const proposalSchema = z.object({
  id: uuid,
  actor: z.string(),
  /** One line for Ali: what would change. */
  summary: z.string(),
  /** Why the app wants it. */
  reason: z.string(),
  request: proposedRequestSchema,
  status: proposalStatusSchema,
  /** What running it answered, once decided. */
  result: z.unknown().nullable(),
  /** Why Ali approved or rejected it. */
  decisionReason: z.string(),
  createdAt: timestamp,
  decidedAt: timestamp.nullable(),
});
export type Proposal = z.infer<typeof proposalSchema>;

export const proposalChangeSchema = z.object({ field: z.string(), before: z.unknown(), after: z.unknown() });
export type ProposalChange = z.infer<typeof proposalChangeSchema>;

/** A proposal with what it is about and what it would change, read from the record as it is now. */
export const proposalViewSchema = proposalSchema.extend({
  /** e.g. `task “Sign off the wording”`; null when the item is gone. */
  target: z.string().nullable(),
  changes: z.array(proposalChangeSchema),
  /** The names behind the ids among those changes. */
  names: z.record(z.string(), z.string()).optional(),
});
export type ProposalView = z.infer<typeof proposalViewSchema>;

export const proposalListQuerySchema = z.strictObject({ status: proposalStatusSchema.optional() });

export const proposalDecisionSchema = z.strictObject({ reason: z.string().trim().max(2000, 'reason is too long').default('') });

/** What a gated request answers with (HTTP 202): nothing has changed yet. */
export const proposedSchema = z.object({ proposalId: uuid, summary: z.string(), status: z.literal('pending') });
export type Proposed = z.infer<typeof proposedSchema>;

export const proposalCountSchema = z.object({ pending: z.number().int().nonnegative() });

/** Whether sign-in for a hosted assistant is open (Settings → API keys → Connect an assistant), and until when. */
export const signInWindowSchema = z.object({ openUntil: timestamp.nullable() });
export type SignInWindow = z.infer<typeof signInWindowSchema>;
