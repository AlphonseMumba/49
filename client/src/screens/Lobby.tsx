import { useState, type FormEvent } from 'react';
import { Button } from '../components/Button';
import { LevelPicker } from '../components/LevelPicker';
import { useGame } from '../game';
import type { BotLevel } from '../net/types';

function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-sm font-bold">{label}</span>
      <div className="flex items-center gap-3" role="group" aria-label={label}>
        <button type="button" onClick={() => onChange(Math.max(min, value - 1))} aria-label={`${label} : un de moins`} className="h-11 w-11 rounded-lg border border-outline-variant text-xl font-bold">
          −
        </button>
        <output className="w-8 text-center font-serif text-2xl font-bold text-primary" aria-live="polite">
          {value}
        </output>
        <button type="button" onClick={() => onChange(Math.min(max, value + 1))} aria-label={`${label} : un de plus`} className="h-11 w-11 rounded-lg border border-outline-variant text-xl font-bold">
          +
        </button>
      </div>
    </div>
  );
}

export function Lobby({ openRules }: { openRules: () => void }) {
  const session = useGame((s) => s.session)!;
  const createTable = useGame((s) => s.createTable);
  const joinTable = useGame((s) => s.joinTable);
  const playSolo = useGame((s) => s.playSolo);
  const logout = useGame((s) => s.logout);
  const [max, setMax] = useState(4);
  const [code, setCode] = useState('');
  const [botCount, setBotCount] = useState(3);
  const [level, setLevel] = useState<BotLevel>('normal');
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<boolean>) => {
    setBusy(true);
    await fn();
    setBusy(false);
  };
  const join = (e: FormEvent) => {
    e.preventDefault();
    if (code.trim().length > 0) void run(() => joinTable(code));
  };

  return (
    <main className="mx-auto min-h-dvh max-w-md px-5 py-8">
      <header className="flex items-center justify-between">
        <h1 className="font-serif text-3xl font-bold text-primary">49</h1>
        <div className="text-right text-sm">
          <p>
            Bienvenue, <b className="text-primary">{session.name}</b>
          </p>
          <button type="button" onClick={logout} className="min-h-11 text-xs font-bold text-on-surface-variant underline underline-offset-4">
            Changer de pseudo
          </button>
        </div>
      </header>

      <section aria-labelledby="solo-title" className="mt-6 rounded-2xl border border-primary-container bg-surface-container p-5">
        <h2 id="solo-title" className="font-serif text-xl font-bold">
          Jouer contre des bots
        </h2>
        <p className="mt-1 text-sm text-on-surface-variant">La partie démarre tout de suite, sans attendre personne.</p>
        <div className="mt-4 space-y-3">
          <Stepper label="Nombre de bots" value={botCount} min={1} max={7} onChange={setBotCount} />
          <LevelPicker value={level} onChange={setLevel} />
        </div>
        <Button size="lg" className="mt-4 w-full" disabled={busy} onClick={() => void run(() => playSolo(botCount, level))}>
          Lancer la partie
        </Button>
      </section>

      <section aria-labelledby="create-title" className="mt-4 rounded-2xl border border-outline-variant bg-surface-container p-5">
        <h2 id="create-title" className="font-serif text-xl font-bold">
          Créer une table
        </h2>
        <p className="mt-1 text-sm text-on-surface-variant">Vous recevez un code à partager avec vos amis.</p>
        <div className="mt-4">
          <Stepper label="Joueurs maximum" value={max} min={2} max={8} onChange={setMax} />
        </div>
        <Button className="mt-4 w-full" disabled={busy} onClick={() => void run(() => createTable(max))}>
          Créer la table
        </Button>
      </section>

      <section aria-labelledby="join-title" className="mt-4 rounded-2xl border border-outline-variant bg-surface-container p-5">
        <h2 id="join-title" className="font-serif text-xl font-bold">
          Rejoindre une table
        </h2>
        <form onSubmit={join} className="mt-3 flex gap-2">
          <label htmlFor="code" className="sr-only">
            Code de la table
          </label>
          <input
            id="code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            maxLength={6}
            inputMode="text"
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="CODE À 6 CARACTÈRES"
            className="min-h-12 min-w-0 flex-1 rounded-lg border border-outline-variant bg-surface-lowest px-3 font-mono text-base tracking-widest"
          />
          <Button type="submit" variant="secondary" disabled={busy || code.length === 0}>
            Rejoindre
          </Button>
        </form>
      </section>

      <Button variant="ghost" className="mt-4" onClick={openRules}>
        Lire les règles
      </Button>
      <p className="mt-2 text-xs text-on-surface-variant">
        Comptes, parties classées, boutique : <span className="rounded bg-surface-high px-1.5 py-0.5 font-bold">Bientôt</span>
      </p>
    </main>
  );
}
