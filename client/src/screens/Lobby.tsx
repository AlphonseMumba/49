import { useState, type FormEvent } from 'react';
import { useGame } from '../game';

export function Lobby({ openRules }: { openRules: () => void }) {
  const session = useGame((s) => s.session)!;
  const createTable = useGame((s) => s.createTable);
  const joinTable = useGame((s) => s.joinTable);
  const logout = useGame((s) => s.logout);
  const [max, setMax] = useState(4);
  const [code, setCode] = useState('');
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

      <section aria-labelledby="create-title" className="mt-6 rounded-2xl border border-outline-variant bg-surface-container p-5">
        <h2 id="create-title" className="font-serif text-xl font-bold">
          Créer une table
        </h2>
        <p className="mt-1 text-sm text-on-surface-variant">Vous recevez un code à partager avec vos amis.</p>
        <div className="mt-4 flex items-center justify-between">
          <span id="max-label" className="text-sm font-bold">
            Joueurs maximum
          </span>
          <div className="flex items-center gap-3" role="group" aria-labelledby="max-label">
            <button type="button" onClick={() => setMax((m) => Math.max(2, m - 1))} aria-label="Un joueur de moins" className="h-11 w-11 rounded-lg border border-outline-variant text-xl font-bold">
              −
            </button>
            <output className="w-8 text-center font-serif text-2xl font-bold text-primary" aria-live="polite">
              {max}
            </output>
            <button type="button" onClick={() => setMax((m) => Math.min(8, m + 1))} aria-label="Un joueur de plus" className="h-11 w-11 rounded-lg border border-outline-variant text-xl font-bold">
              +
            </button>
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => createTable(max))}
          className="mt-4 min-h-12 w-full rounded-lg bg-primary font-bold text-on-primary hover:bg-primary-container disabled:opacity-60"
        >
          Créer la table
        </button>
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
          <button type="submit" disabled={busy || code.length === 0} className="min-h-12 rounded-lg border border-primary px-4 font-bold text-primary disabled:opacity-50">
            Rejoindre
          </button>
        </form>
      </section>

      <button type="button" onClick={openRules} className="mt-5 min-h-11 text-sm font-bold text-primary underline underline-offset-4">
        Lire les règles
      </button>
      <p className="mt-2 text-xs text-on-surface-variant">
        Parties classées, entraînement contre l'IA, boutique : <span className="rounded bg-surface-high px-1.5 py-0.5 font-bold">Bientôt</span>
      </p>
    </main>
  );
}
