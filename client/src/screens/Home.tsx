import { useState, type FormEvent } from 'react';
import { useGame } from '../game';

export function Home({ openRules }: { openRules: () => void }) {
  const connect = useGame((s) => s.connect);
  const connection = useGame((s) => s.connection);
  const pending = useGame((s) => s.pendingCode);
  const [name, setName] = useState('');
  const busy = connection === 'connecting';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy) void connect(name);
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-5 py-10 text-center">
      <p className="font-serif text-sm tracking-[0.5em] text-primary">ROYAL</p>
      <h1 className="bg-gradient-to-b from-primary to-primary-container bg-clip-text font-serif text-[7rem] font-bold leading-none text-transparent">49</h1>
      <p className="mt-1 text-on-surface-variant">L'art du calcul et du bluff</p>

      <ul className="mt-6 w-full space-y-2 text-left text-sm">
        <li className="rounded-xl border border-outline-variant bg-surface-container px-4 py-3">
          <b className="text-primary">Ne dépassez jamais 49.</b> Chaque carte change le total commun.
        </li>
        <li className="rounded-xl border border-outline-variant bg-surface-container px-4 py-3">
          <b className="text-primary">2 à 8 joueurs</b>, 3 cartes en main, 20 secondes par tour.
        </li>
        <li className="rounded-xl border border-outline-variant bg-surface-container px-4 py-3">
          <b className="text-primary">Le dernier en lice gagne</b> et commence la partie suivante.
        </li>
      </ul>

      {pending && (
        <p role="status" className="mt-5 w-full rounded-xl border border-primary bg-surface-high px-4 py-3 text-sm">
          Vous êtes invité à la table <b className="font-mono tracking-widest text-primary">{pending}</b>. Choisissez un pseudo pour la rejoindre.
        </p>
      )}

      <form onSubmit={submit} className="mt-6 w-full text-left">
        <label htmlFor="pseudo" className="text-xs font-bold uppercase tracking-widest text-on-surface-variant">
          Votre pseudo
        </label>
        <input
          id="pseudo"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={16}
          autoComplete="nickname"
          autoCapitalize="off"
          placeholder="2 à 16 lettres ou chiffres"
          className="mt-1 min-h-12 w-full rounded-lg border border-outline-variant bg-surface-lowest px-3 text-base"
        />
        <button
          type="submit"
          disabled={busy}
          className="mt-3 min-h-12 w-full rounded-lg bg-primary font-bold text-on-primary hover:bg-primary-container disabled:opacity-60"
        >
          {busy ? 'Connexion…' : 'Commencer en invité'}
        </button>
      </form>

      <button type="button" onClick={openRules} className="mt-4 min-h-11 px-3 text-sm font-bold text-primary underline underline-offset-4">
        Lire les règles
      </button>
      <p className="mt-3 text-xs text-on-surface-variant">
        Comptes, classement et boutique : <span className="rounded bg-surface-high px-1.5 py-0.5 font-bold">Bientôt</span>
      </p>
      <footer className="mt-8 text-xs text-on-surface-variant">© 2026 Jeu 49 — Alphonse MUMBA &amp; Peniel KAMWANYA</footer>
    </main>
  );
}
