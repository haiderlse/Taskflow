/** One line of an iCalendar file: `NAME;PARAM=value:value`. */
export type ContentLine = { name: string; params: Record<string, string>; value: string };

/**
 * The file's lines, with folded ones joined: a line that starts with a space
 * or a tab continues the one before it (RFC 5545 §3.1).
 */
export function unfold(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n')
    .filter((line) => line !== '');
}

/** Where `mark` appears outside double quotes. */
function marks(text: string, mark: string): number[] {
  const found: number[] = [];
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '"') quoted = !quoted;
    else if (text[index] === mark && !quoted) found.push(index);
  }
  return found;
}

const unquote = (value: string): string => (value.length >= 2 && value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value);

/** Null for a line that has no name or no value: the caller passes over it. */
export function parseLine(line: string): ContentLine | null {
  const colon = marks(line, ':')[0];
  if (colon === undefined || colon === 0) return null;
  const head = line.slice(0, colon);
  const cuts = [...marks(head, ';'), head.length];
  const name = head.slice(0, cuts[0]).trim().toUpperCase();
  if (name === '') return null;
  const params = Object.fromEntries(
    cuts.slice(0, -1).flatMap((cut, index): [string, string][] => {
      const part = head.slice(cut + 1, cuts[index + 1]);
      const equals = part.indexOf('=');
      return equals <= 0 ? [] : [[part.slice(0, equals).trim().toUpperCase(), unquote(part.slice(equals + 1).trim())]];
    })
  );
  return { name, params, value: line.slice(colon + 1) };
}

/** A TEXT value as it was typed: `\n` is a new line, and `\,` `\;` `\\` are the character itself. */
export function unescapeText(value: string): string {
  return value.replace(/\\([nN,;\\])/g, (_match, escaped: string) => (escaped === 'n' || escaped === 'N' ? '\n' : escaped));
}
