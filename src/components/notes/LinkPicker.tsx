import { SMALL_FIELD } from '../ui';

type Props = { label: string; value?: string; options: readonly { id: string; name: string }[]; onChange: (id: string) => void; disabled?: boolean; /** The first line, when the label is too long to be it. */ placeholder?: string };

/** Picks one person or one project to tie a note to. The first line is the label, and choosing it means nobody. */
export function LinkPicker({ label, value = '', options, onChange, disabled = false, placeholder = label }: Props) {
  return (
    <select aria-label={label} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} className={`${SMALL_FIELD} max-w-full`}>
      <option value="">{`${placeholder}…`}</option>
      {options.map((option) => (
        <option key={option.id} value={option.id}>{option.name}</option>
      ))}
    </select>
  );
}
