import { describe, it, expect } from 'vitest';
import { captureOfSharedText } from '../sources/sharedText';
import { captureSchema } from '../../../src/shared/exec/captureSchemas';
import { SHARED_NOTES_MAX, SHARED_TITLE_MAX, CUT_MARKER } from '../../../src/shared/exec/sharedTextSchemas';

const of = (text: string, more: { url?: string; app?: string } = {}) => captureOfSharedText({ text, ...more });

describe('captureOfSharedText', () => {
  it('makes a one-line thought a title and nothing more', () => {
    const made = of('  Call the supplier  ');
    expect(made).toMatchObject({ title: 'Call the supplier', notes: '', context: 'work' });
    expect(made.source).toMatchObject({ kind: 'other', url: null });
    expect(made.source?.externalId).toMatch(/^shared:text:[0-9a-f]{64}$/);
  });

  it('takes the first line that is not empty as the title and keeps the whole text as notes', () => {
    const made = of('\r\n\r\n  Rebate slab for Q1  \r\nSara needs the slab, not the deck.\r\n\r\nBy Monday.\n');
    expect(made.title).toBe('Rebate slab for Q1');
    expect(made.notes).toBe('Rebate slab for Q1  \nSara needs the slab, not the deck.\n\nBy Monday.');
  });

  it('cuts a long first line on a word boundary and keeps the full line in the notes', () => {
    const line = Array.from({ length: 60 }, (_unused, index) => `word${index}`).join(' ');
    const made = of(line);
    expect(made.title.length).toBeLessThanOrEqual(SHARED_TITLE_MAX);
    expect(made.title.endsWith('…')).toBe(true);
    const kept = made.title.slice(0, -1);
    expect(line.startsWith(`${kept} `)).toBe(true);
    expect(made.notes).toBe(line);
  });

  it('cuts a first line with no spaces at the limit', () => {
    const made = of('x'.repeat(500));
    expect(made.title).toBe(`${'x'.repeat(SHARED_TITLE_MAX - 1)}…`);
  });

  it('cuts notes at the limit and says so', () => {
    const text = `Minutes\n${'lorem ipsum '.repeat(1000)}`;
    const made = of(text);
    expect(made.notes.length).toBeLessThanOrEqual(SHARED_NOTES_MAX);
    expect(made.notes.endsWith(CUT_MARKER)).toBe(true);
    expect(text.startsWith(made.notes.slice(0, -CUT_MARKER.length))).toBe(true);
    expect(captureSchema.safeParse(made).success).toBe(true);
  });

  it('attaches the first link in the text as the source', () => {
    const made = of('Worth reading (https://example.com/a/b?x=1). Later: https://example.com/second');
    expect(made.source).toMatchObject({ kind: 'other', url: 'https://example.com/a/b?x=1' });
    expect(made.source?.externalId).toMatch(/^shared:link:[0-9a-f]{64}$/);
  });

  it('prefers the url that was sent beside the text', () => {
    const made = of('See https://example.com/in-text', { url: ' https://example.com/sent ' });
    expect(made.source?.url).toBe('https://example.com/sent');
  });

  it('names the same link the same way whatever the words around it', () => {
    const one = of('First words https://example.com/page');
    const two = of('Other words', { url: 'https://example.com/page' });
    expect(one.source?.externalId).toBe(two.source?.externalId);
    expect(of('First words').source?.externalId).not.toBe(of('Other words').source?.externalId);
  });

  it('names the same text the same way whatever the line endings and outer spaces', () => {
    expect(of('  Line one\r\nLine two\n').source?.externalId).toBe(of('Line one\nLine two').source?.externalId);
  });

  it('uses the url as the text when only a url was sent', () => {
    const made = of('   ', { url: 'https://example.com/only' });
    expect(made).toMatchObject({ title: 'https://example.com/only', notes: '', source: { url: 'https://example.com/only' } });
  });

  it('files under whatsapp or gmail only when the app is named so', () => {
    expect(of('Hello', { app: 'WhatsApp' }).source?.kind).toBe('whatsapp');
    expect(of('Hello', { app: ' gmail ' }).source?.kind).toBe('gmail');
    expect(of('Hello', { app: 'Safari' }).source?.kind).toBe('other');
    expect(of('Hello', { app: 'asana' }).source?.kind).toBe('other');
  });

  it('ignores a link too long to keep and falls back to the text', () => {
    const made = of(`Look https://example.com/${'a'.repeat(2100)}`);
    expect(made.source).toMatchObject({ url: null });
    expect(made.source?.externalId).toMatch(/^shared:text:/);
  });

  it('refuses text that is empty or only spaces', () => {
    expect(() => of('')).toThrow(/text is empty/);
    expect(() => of(' \n\t \r\n')).toThrow(/text is empty/);
  });

  it('always makes something the capture schema accepts', () => {
    for (const text of ['a', 'x'.repeat(60_000), `${'y'.repeat(199)} z`, `${'y'.repeat(200)}`, `${'y'.repeat(201)}`, 'https://example.com']) {
      expect([text.length, captureSchema.safeParse(of(text)).success]).toEqual([text.length, true]);
    }
    expect(of('y'.repeat(200))).toMatchObject({ title: 'y'.repeat(200), notes: '' });
  });
});
