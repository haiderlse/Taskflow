import { useEffect, useRef, useState, type FormEvent } from 'react';
import { THOUGHT_MAX } from '../../shared/exec/canvasSchemas';
import { FIELD, PRIMARY } from '../ui';

/** Type, press Enter, and it is on the canvas; the bar is ready for the next one. */
export function QuickDump({ onAdd }: { onAdd: (content: string) => void }) {
  const [words, setWords] = useState('');
  const field = useRef<HTMLInputElement>(null);

  // Ready to type into at once, except on a touch screen, where it would open the keyboard over the map.
  useEffect(() => {
    if (window.matchMedia?.('(pointer: fine)').matches) field.current?.focus();
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!words.trim()) return;
    onAdd(words.trim());
    setWords('');
    field.current?.focus();
  };

  return (
    <form onSubmit={submit} aria-label="Quick Dump" className="flex min-w-0 flex-1 gap-2">
      <input ref={field} dir="auto" aria-label="Quick Dump" placeholder="Quick Dump: type a thought, press Enter" maxLength={THOUGHT_MAX} value={words} onChange={(event) => setWords(event.target.value)} className={`${FIELD} min-w-0 flex-1 text-sm`} />
      <button type="submit" disabled={!words.trim()} className={PRIMARY}>Add</button>
    </form>
  );
}
