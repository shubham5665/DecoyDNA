import { useState, KeyboardEvent } from 'react';
import { X, Plus } from 'lucide-react';

type Props = {
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  validate?: (v: string) => string | null;
  normalize?: (v: string) => string;
  inputClassName?: string;
  chipClassName?: string;
  ariaLabel?: string;
};

export default function ChipInput({
  values,
  onChange,
  placeholder,
  validate,
  normalize,
  inputClassName,
  chipClassName,
  ariaLabel
}: Props) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  const commit = () => {
    const raw = draft.trim();
    if (!raw) return;
    const v = normalize ? normalize(raw) : raw;
    if (!v) {
      setDraft('');
      return;
    }
    if (validate) {
      const err = validate(v);
      if (err) {
        setError(err);
        return;
      }
    }
    if (values.includes(v)) {
      setDraft('');
      setError(null);
      return;
    }
    onChange([...values, v]);
    setDraft('');
    setError(null);
  };

  const remove = (v: string) => onChange(values.filter((x) => x !== v));

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',' || e.key === ' ') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Backspace' && !draft && values.length > 0) {
      remove(values[values.length - 1]);
    }
  };

  return (
    <div>
      <div className="flex gap-2">
        <input
          aria-label={ariaLabel}
          className={inputClassName || 'input-field font-mono text-sm flex-1'}
          value={draft}
          placeholder={placeholder}
          onChange={(e) => {
            setDraft(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={onKey}
          onBlur={commit}
        />
        <button
          type="button"
          onClick={commit}
          className="btn-ghost flex items-center gap-1 px-3"
          aria-label="Add"
        >
          <Plus size={14} /> Add
        </button>
      </div>
      {error && <div className="text-xs text-rose-400 mt-1">{error}</div>}
      {values.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-2">
          {values.map((v) => (
            <span
              key={v}
              className={
                chipClassName ||
                'inline-flex items-center gap-1 bg-cyan-500/10 border border-cyan-500/30 text-cyan-200 rounded px-2 py-1 text-xs font-mono'
              }
            >
              {v}
              <button
                type="button"
                onClick={() => remove(v)}
                className="hover:text-rose-300"
                aria-label={`Remove ${v}`}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
