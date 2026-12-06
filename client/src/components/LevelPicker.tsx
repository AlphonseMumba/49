import { cx } from '../lib/cx';
import type { BotLevel } from '../net/types';

export const LEVELS: { id: BotLevel; label: string; hint: string }[] = [
  { id: 'easy', label: 'Facile', hint: 'Il se trompe parfois' },
  { id: 'normal', label: 'Normal', hint: 'Prudent et régulier' },
  { id: 'hard', label: 'Difficile', hint: 'Calcule vos chances' },
];

export const levelLabel = (l: BotLevel | null) => LEVELS.find((x) => x.id === l)?.label ?? '';

export function LevelPicker({ value, onChange, label = 'Niveau des bots' }: { value: BotLevel; onChange: (l: BotLevel) => void; label?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-3 gap-2">
      {LEVELS.map((l) => (
        <button
          key={l.id}
          type="button"
          role="radio"
          aria-checked={value === l.id}
          onClick={() => onChange(l.id)}
          className={cx(
            'min-h-14 rounded-lg border px-2 text-center text-sm font-bold',
            value === l.id ? 'border-primary bg-surface-high text-primary' : 'border-outline-variant text-on-surface hover:border-primary',
          )}
        >
          {l.label}
          <span className="block text-[10px] font-normal text-on-surface-variant">{l.hint}</span>
        </button>
      ))}
    </div>
  );
}
