const PATHS = {
  today: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z M8.5 12.5l2.5 2.5 4.5-5',
  tasks: 'M9 6h11 M9 12h11 M9 18h11 M4.5 6h.01 M4.5 12h.01 M4.5 18h.01',
  week: 'M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4',
  inbox: 'M4 13l2.5-8h11L20 13v6H4z M4 13h5l1 2h4l1-2h5',
  portfolio: 'M4 8h16v11H4z M9 8V5h6v3',
  review: 'M5 19V10 M12 19V5 M19 19v-6',
  settings: 'M12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6z M12 3v2.5 M12 18.5V21 M3 12h2.5 M18.5 12H21 M5.6 5.6l1.8 1.8 M16.6 16.6l1.8 1.8 M5.6 18.4l1.8-1.8 M16.6 7.4l1.8-1.8',
  search: 'M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14z M20 20l-3.8-3.8',
  caret: 'M7 10l5 5 5-5',
  plus: 'M12 5v14 M5 12h14',
  close: 'M6 6l12 12 M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7',
  back: 'M15 6l-6 6 6 6',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z M12 7.5V12l3 2',
  person: 'M12 12a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7z M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6',
  more: 'M5 12h.01 M12 12h.01 M19 12h.01',
  goal: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z M12 7.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 0 0 0-9z M12 12h.01',
  note: 'M6 4h9l4 4v12H6z M9.5 11h6 M9.5 15h6',
  people: 'M9 11.5a3 3 0 1 0 0-6a3 3 0 0 0 0 6z M3 19c0-3 2.6-5 6-5s6 2 6 5 M16 6a2.6 2.6 0 0 1 0 5 M17 14.3c2.4.5 4 2.3 4 4.7',
  focus: 'M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8z M12 3v2 M12 19v2 M3 12h2 M19 12h2',
  plan: 'M5 4h14v16H5z M8.5 9l1.2 1.2L12 8 M14 9.5h2.5 M8.5 14.5l1.2 1.2L12 13.500 M14 15h2.5',
  moon: 'M19 14.5A7.5 7.5 0 1 1 9.500 5a6 6 0 0 0 9.500 9.500z',
  filter: 'M4 6h16 M7 12h10 M10 18h4',
  canvas: 'M4 5h7v5H4z M13 14h7v5h-7z M7.5 10v6.5H13',
  pencil: 'M5 19l1-4L15.5 5.5l3 3L9 18z M13.5 7.5l3 3',
  trash: 'M5 7h14 M10 7V4.5h4V7 M7 7l1 12.5h8L17 7',
  repeat: 'M5 11V9a3 3 0 0 1 3-3h10 M15.5 3.5L18 6l-2.5 2.5 M19 13v2a3 3 0 0 1-3 3H6 M8.5 20.5L6 18l2.5-2.5',
} as const;

export type IconName = keyof typeof PATHS;

/** A line icon. Decorative: the text beside it carries the name. */
export function Icon({ name, className = 'h-5 w-5' }: { name: IconName; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}
