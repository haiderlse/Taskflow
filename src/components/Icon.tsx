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
