import type Database from 'better-sqlite3';
import { toEntity } from '../rows';
import { SEARCH_LIMIT, type SearchResult } from '../../../src/shared/exec/recordViews';

const HAS_WORD = /[\p{L}\p{N}]/u;

/**
 * The caller's words as an FTS5 query: each word becomes a quoted phrase with a
 * prefix star, so `agree` finds `agreements` and nothing the caller types
 * (AND, NEAR, a column filter, a quote) is read as an operator. Null when the
 * text holds no letter or digit, which FTS5 would refuse.
 */
export function toFtsQuery(text: string): string | null {
  // Control characters split words too: FTS5 reads its query as a C string and would stop at a NUL.
  const words = text.split(/[\s\u0000-\u001f\u007f]+/).filter((word) => HAS_WORD.test(word));
  return words.length > 0 ? words.map((word) => `"${word.replaceAll('"', '""')}"*`).join(' ') : null;
}

/** Best matches first, across project names, goals and context, milestones, tasks, updates, people, notes and goals. */
export function search(db: Database.Database, text: string): SearchResult[] {
  const query = toFtsQuery(text);
  if (query === null) return [];
  return db
    .prepare(
      `SELECT entity_type, entity_id, project_id, title, snippet(search_index, -1, '', '', '…', 16) AS snippet
       FROM search_index WHERE search_index MATCH ? ORDER BY rank LIMIT ?`
    )
    .all(query, SEARCH_LIMIT)
    .map((row) => toEntity<SearchResult>(row));
}
