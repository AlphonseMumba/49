import { useEffect, useRef, useState } from 'react';
import { JOKER_MAX, JOKER_MIN } from '../lib/cards';

interface Props {
  total: number;
  onCancel: () => void;
  onConfirm: (value: number) => void;
}

export function JokerModal({ total, onCancel, onConfirm }: Props) {
  const [value, setValue] = useState(total);
  const sliderRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    sliderRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const clamp = (n: number) => Math.min(JOKER_MAX, Math.max(JOKER_MIN, Math.round(Number.isFinite(n) ? n : 0)));
  const presets: { label: string; value: number }[] = [
    { label: 'Remise à zéro', value: 0 },
    { label: 'Garder', value: total },
    { label: 'Milieu', value: 25 },
    { label: 'Gouffre', value: 49 },
  ];

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 p-3 sm:items-center" role="presentation" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="joker-title"
        className="w-full max-w-sm rounded-2xl border border-primary-container bg-surface-container p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="joker-title" className="text-center font-serif text-2xl font-bold text-primary">
          Décret du Joker
        </h2>
        <p className="mt-1 text-center text-sm text-on-surface-variant">Fixez librement la valeur du terrain, de 0 à 49.</p>

        <p className="my-4 text-center font-serif text-6xl font-bold text-primary" aria-live="polite">
          {value}
        </p>
        <input
          ref={sliderRef}
          type="range"
          min={JOKER_MIN}
          max={JOKER_MAX}
          value={value}
          onChange={(e) => setValue(clamp(Number(e.target.value)))}
          aria-label="Valeur du Joker"
          className="h-10 w-full accent-primary"
        />
        <div className="mt-2 grid grid-cols-2 gap-2">
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setValue(p.value)}
              className="min-h-11 rounded-lg border border-outline-variant bg-surface-high px-2 text-xs font-bold hover:border-primary"
            >
              {p.label} <span className="text-primary">({p.value})</span>
            </button>
          ))}
        </div>
        <p className="mt-4 rounded-lg bg-surface-lowest px-3 py-2 text-center text-sm">
          Le compteur passera de <b>{total}</b> à <b className="text-primary">{value}</b>
        </p>
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={onCancel} className="min-h-12 flex-1 rounded-lg border border-outline-variant font-bold">
            Annuler
          </button>
          <button
            type="button"
            onClick={() => onConfirm(value)}
            className="min-h-12 flex-1 rounded-lg bg-primary font-bold text-on-primary hover:bg-primary-container"
          >
            Confirmer
          </button>
        </div>
      </div>
    </div>
  );
}
