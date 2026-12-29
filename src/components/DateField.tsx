import type { ComponentPropsWithRef } from 'react';
import { formatDay } from '../shared/exec/dates';

type Props = Omit<ComponentPropsWithRef<'input'>, 'type' | 'value'> & { value: string };

const pad = (part: number): string => String(part).padStart(2, '0');
const thisDay = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

/** The browser's own date field, which reads "Fri 25 Dec" like every other date here until it is being changed. */
export function DateField({ value, className = '', ...rest }: Props) {
  return (
    <span className="relative inline-flex max-w-full">
      <input {...rest} type="date" value={value} className={`peer min-w-[9.5rem] not-focus:[&::-webkit-datetime-edit]:opacity-0 ${className}`} />
      <span
        aria-hidden="true"
        data-day={value ? formatDay(value, thisDay()) : 'Pick a day'}
        className="pointer-events-none absolute inset-y-0 left-3 hidden items-center text-sm before:content-[attr(data-day)] supports-[selector(::-webkit-datetime-edit)]:flex peer-focus:hidden!"
      />
    </span>
  );
}
