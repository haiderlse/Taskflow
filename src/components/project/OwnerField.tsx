import { useId } from 'react';
import { FIELD } from '../ui';
import { usePeople } from '../../api/people';

/** Who answers for it: any name, with the people Taskflow knows offered as you type. */
export function OwnerField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const list = useId();
  const people = usePeople();
  const names = Array.isArray(people.data) ? people.data.map((person) => person.name) : [];
  return (
    <label className="block space-y-1 text-sm">
      <span>Owner</span>
      <input value={value} onChange={(event) => onChange(event.target.value)} list={list} maxLength={120} placeholder="Who answers for it" className={`${FIELD} block w-full`} />
      <datalist id={list}>{names.map((name) => <option key={name} value={name} />)}</datalist>
    </label>
  );
}
