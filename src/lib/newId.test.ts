import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { newId } from './newId';

describe('newId', () => {
  it('makes version 4 UUIDs the API accepts, each a different one', () => {
    const ids = Array.from({ length: 200 }, newId);
    for (const id of ids) expect(z.uuidv4().safeParse(id).success).toBe(true);
    expect(new Set(ids).size).toBe(200);
  });
});
