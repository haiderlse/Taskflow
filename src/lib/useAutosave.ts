import { useCallback, useEffect, useRef, useState } from 'react';

const IDLE_MS = 1000;

type Options = {
  /** What is saved now. */
  value: string;
  save: (text: string) => Promise<unknown>;
  /** False for a text that may not be saved, such as an empty title. */
  allows?: (text: string) => boolean;
};

/** A text that saves itself: a second after the last key, when it is left, and when it goes off the screen. */
export function useAutosave({ value, save, allows = () => true }: Options) {
  const [draft, setDraft] = useState<string | null>(null);
  const waiting = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // One save after another, so an earlier text can never land on top of a later one.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef({ save, allows });
  latest.current = { save, allows };

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const text = waiting.current;
    if (text === null || !latest.current.allows(text)) return;
    waiting.current = null;
    queue.current = queue.current.then(() => latest.current.save(text)).catch(() => undefined);
  }, []);
  useEffect(() => flush, [flush]);

  const change = (text: string) => {
    setDraft(text);
    waiting.current = text === value ? null : text;
    clearTimeout(timer.current);
    if (waiting.current !== null) timer.current = setTimeout(flush, IDLE_MS);
  };
  const leave = () => {
    flush();
    if (waiting.current === null) return;
    // It may not be saved, so what is saved comes back.
    waiting.current = null;
    setDraft(null);
  };
  const text = draft ?? value;
  return { text, change, leave, allowed: allows(text) };
}
