import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../components/Button';
import { LevelPicker } from '../components/LevelPicker';
import { PlayingCard } from '../components/PlayingCard';
import { useGame } from '../game';
import type { BotLevel, Card } from '../net/types';

const card = (id: string): Card =>
  id.startsWith('JK') ? { id, rank: 'JOKER', suit: null } : { id, rank: Number(id.slice(0, -1)) as Card['rank'], suit: id.slice(-1) as Card['suit'] };

type Mode = 'guest' | 'bots';

/** Fenêtre « Jouer » : un pseudo suffit. Le mode bots demande aussi combien et de quel niveau. */
function PlayDialog({ mode, onClose }: { mode: Mode; onClose: () => void }) {
  const connect = useGame((s) => s.connect);
  const playSolo = useGame((s) => s.playSolo);
  const connection = useGame((s) => s.connection);
  const pending = useGame((s) => s.pendingCode);
  const [name, setName] = useState('');
  const [count, setCount] = useState(3);
  const [level, setLevel] = useState<BotLevel>('normal');
  const busy = connection === 'connecting';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (await connect(name)) {
      if (mode === 'bots') await playSolo(count, level);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/75 p-3 sm:items-center" role="presentation" onClick={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="play-title"
        onSubmit={(e) => void submit(e)}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-primary-container bg-surface-container p-5 shadow-2xl"
      >
        <h2 id="play-title" className="font-serif text-2xl font-bold text-primary">
          {mode === 'bots' ? 'Jouer contre des bots' : 'Jouer en invité'}
        </h2>
        <p className="mt-1 text-sm text-on-surface-variant">
          {pending ? (
            <>
              Choisissez un pseudo pour rejoindre la table <b className="font-mono tracking-widest text-primary">{pending}</b>.
            </>
          ) : (
            'Un pseudo suffit, sans inscription.'
          )}
        </p>

        <label htmlFor="pseudo" className="mt-4 block text-xs font-bold uppercase tracking-widest text-on-surface-variant">
          Votre pseudo
        </label>
        <input
          id="pseudo"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={16}
          autoFocus
          autoComplete="nickname"
          autoCapitalize="off"
          placeholder="2 à 16 lettres ou chiffres"
          className="mt-1 min-h-12 w-full rounded-lg border border-outline-variant bg-surface-lowest px-3 text-base"
        />

        {mode === 'bots' && (
          <>
            <div className="mt-4 flex items-center justify-between">
              <span id="bots-count" className="text-sm font-bold">
                Nombre de bots
              </span>
              <div className="flex items-center gap-3" role="group" aria-labelledby="bots-count">
                <button type="button" aria-label="Un bot de moins" onClick={() => setCount((c) => Math.max(1, c - 1))} className="h-11 w-11 rounded-lg border border-outline-variant text-xl font-bold">
                  −
                </button>
                <output className="w-8 text-center font-serif text-2xl font-bold text-primary" aria-live="polite">
                  {count}
                </output>
                <button type="button" aria-label="Un bot de plus" onClick={() => setCount((c) => Math.min(7, c + 1))} className="h-11 w-11 rounded-lg border border-outline-variant text-xl font-bold">
                  +
                </button>
              </div>
            </div>
            <div className="mt-3">
              <LevelPicker value={level} onChange={setLevel} />
            </div>
          </>
        )}

        <div className="mt-5 flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" className="flex-1" disabled={busy}>
            {busy ? 'Connexion…' : mode === 'bots' ? 'Lancer la partie' : 'Commencer'}
          </Button>
        </div>
      </form>
    </div>
  );
}

const STEPS = [
  { n: 1, title: 'Posez une carte', text: 'À votre tour, jouez une carte de votre main : elle change le total commun, le terrain.' },
  { n: 2, title: 'Piochez', text: 'Vous reprenez aussitôt une carte pour toujours garder 3 cartes en main.' },
  { n: 3, title: 'Ne dépassez pas 49', text: 'Un coup qui mène à 50 ou plus vous élimine. 49 pile est permis.' },
  { n: 4, title: 'Dernier en lice, vainqueur', text: 'Le dernier joueur à ne pas avoir dépassé gagne la partie, et commence la suivante.' },
];

const SHOWCASE: { id: string; caption: string }[] = [
  { id: '1S', caption: 'As : +1' },
  { id: '5H', caption: '5 : +5' },
  { id: '8D', caption: '8 : +8' },
  { id: '9C', caption: '9 : le total ne bouge pas' },
  { id: '10S', caption: '10 : −10, jamais sous 0' },
  { id: 'JK1', caption: 'Joker : vous fixez le total, de 0 à 49' },
];

const FEATURES = [
  { title: 'À votre rythme', text: "Aucune limite de temps. Un halo doré entoure l'écran quand c'est à vous de jouer." },
  { title: 'Entre amis', text: 'Créez une table, partagez le code ou le lien : de 2 à 8 joueurs, sans inscription.' },
  { title: 'Contre des bots', text: "De 1 à 7 bots, en trois niveaux. Ils ne voient jamais votre main : ils jouent comme vous." },
];

export function Home({ openRules }: { openRules: () => void }) {
  const pending = useGame((s) => s.pendingCode);
  const [mode, setMode] = useState<Mode | null>(null);

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-outline-variant bg-background/90 backdrop-blur">
        <nav aria-label="Navigation principale" className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-2">
          <a href="#accueil" className="font-serif text-3xl font-bold text-primary" aria-label="Jeu 49, accueil">
            49
          </a>
          <ul className="hidden items-center gap-6 text-sm font-bold sm:flex">
            <li><a href="#regles" className="hover:text-primary">Règles</a></li>
            <li><a href="#cartes" className="hover:text-primary">Les cartes</a></li>
            <li><a href="#pourquoi" className="hover:text-primary">Pourquoi 49</a></li>
          </ul>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" soon className="hidden sm:inline-flex">Se connecter</Button>
            <Button size="sm" onClick={() => setMode('guest')}>Jouer</Button>
          </div>
        </nav>
      </header>

      <main id="accueil">
        <section className="mx-auto max-w-5xl px-5 pb-12 pt-10 text-center">
          <p className="font-serif text-sm tracking-[0.5em] text-primary">ROYAL</p>
          <h1 className="bg-gradient-to-b from-primary to-primary-container bg-clip-text font-serif text-[7rem] font-bold leading-none text-transparent sm:text-[9rem]">49</h1>
          <p className="mt-1 text-lg text-on-surface-variant">L'art du calcul et du bluff</p>
          <p className="mx-auto mt-3 max-w-xl text-base leading-7">
            Un jeu de cartes de 2 à 8 joueurs. Chaque carte change un total commun : ne le faites jamais dépasser 49, et placez vos adversaires dans l'impasse.
          </p>

          {pending && (
            <p role="status" className="mx-auto mt-5 max-w-md rounded-xl border border-primary bg-surface-high px-4 py-3 text-sm">
              Vous êtes invité à la table <b className="font-mono tracking-widest text-primary">{pending}</b>. Choisissez « Commencer en invité » pour la rejoindre.
            </p>
          )}

          <div className="mx-auto mt-7 grid max-w-md gap-3 sm:max-w-xl sm:grid-cols-2">
            <Button size="lg" onClick={() => setMode('guest')}>Commencer en invité</Button>
            <Button size="lg" variant="secondary" onClick={() => setMode('bots')}>Jouer contre des bots</Button>
            <Button variant="secondary" soon>Créer un compte</Button>
            <Button variant="secondary" soon>Se connecter</Button>
          </div>
          <Button variant="ghost" className="mt-2" onClick={openRules}>Lire toutes les règles</Button>

          <div className="mt-8 flex items-end justify-center" aria-hidden>
            <div className="-mr-6 -rotate-12"><PlayingCard card={card('8S')} size="lg" /></div>
            <div className="z-10 mb-2"><PlayingCard card={card('10H')} size="lg" /></div>
            <div className="-ml-6 rotate-12"><PlayingCard card={card('JK1')} size="lg" /></div>
          </div>
        </section>

        <section id="regles" aria-labelledby="regles-title" className="border-t border-outline-variant bg-surface-low/60 px-5 py-12">
          <div className="mx-auto max-w-5xl">
            <h2 id="regles-title" className="text-center font-serif text-3xl font-bold text-primary">Comment ça marche</h2>
            <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((s) => (
                <li key={s.n} className="rounded-2xl border border-outline-variant bg-surface-container p-5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary font-serif text-lg font-bold text-on-primary" aria-hidden>{s.n}</span>
                  <h3 className="mt-3 font-bold">{s.title}</h3>
                  <p className="mt-1 text-sm leading-6 text-on-surface-variant">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="cartes" aria-labelledby="cartes-title" className="px-5 py-12">
          <div className="mx-auto max-w-5xl text-center">
            <h2 id="cartes-title" className="font-serif text-3xl font-bold text-primary">Les 42 cartes</h2>
            <p className="mx-auto mt-2 max-w-xl text-sm text-on-surface-variant">
              Quatre exemplaires de l'As au 10, un par enseigne, plus deux Jokers. Les enseignes sont décoratives : seul le chiffre compte.
            </p>
            <ul className="mt-8 grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-6">
              {SHOWCASE.map((c) => (
                <li key={c.id} className="flex flex-col items-center gap-2">
                  <PlayingCard card={card(c.id)} size="md" />
                  <span className="max-w-[9rem] text-xs text-on-surface-variant">{c.caption}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="pourquoi" aria-labelledby="pourquoi-title" className="border-t border-outline-variant bg-surface-low/60 px-5 py-12">
          <div className="mx-auto max-w-5xl">
            <h2 id="pourquoi-title" className="text-center font-serif text-3xl font-bold text-primary">Pourquoi on y revient</h2>
            <ul className="mt-8 grid gap-4 sm:grid-cols-3">
              {FEATURES.map((f) => (
                <li key={f.title} className="rounded-2xl border border-outline-variant bg-surface-container p-5">
                  <h3 className="font-serif text-xl font-bold">{f.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-on-surface-variant">{f.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-labelledby="pret-title" className="px-5 py-14 text-center">
          <h2 id="pret-title" className="font-serif text-3xl font-bold">Prêt à jouer ?</h2>
          <p className="mt-2 text-on-surface-variant">Une partie se lance en moins d'une minute.</p>
          <div className="mx-auto mt-6 grid max-w-md gap-3 sm:grid-cols-2">
            <Button size="lg" onClick={() => setMode('guest')}>Commencer en invité</Button>
            <Button size="lg" variant="secondary" onClick={() => setMode('bots')}>Jouer contre des bots</Button>
          </div>
        </section>
      </main>

      <footer className="border-t border-outline-variant px-5 py-8 text-center text-xs text-on-surface-variant">
        <p>
          Comptes, classement et boutique : <span className="rounded bg-surface-high px-1.5 py-0.5 font-bold">Bientôt</span>
        </p>
        <p className="mt-2">© 2026 Jeu 49 - tout droit reserver</p>
      </footer>

      {mode && <PlayDialog mode={mode} onClose={() => setMode(null)} />}
    </div>
  );
}
