import { useState } from 'react';
import { Button } from '../components/Button';
import { LevelPicker, levelLabel } from '../components/LevelPicker';
import { useGame } from '../game';
import { cx } from '../lib/cx';
import type { BotLevel } from '../net/types';

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function Waiting({ openRules }: { openRules: () => void }) {
  const table = useGame((s) => s.table)!;
  const me = useGame((s) => s.session)!;
  const startGame = useGame((s) => s.startGame);
  const leaveTable = useGame((s) => s.leaveTable);
  const addBot = useGame((s) => s.addBot);
  const removeBot = useGame((s) => s.removeBot);
  const kickPlayer = useGame((s) => s.kickPlayer);
  const notify = useGame((s) => s.notify);
  const [level, setLevel] = useState<BotLevel>('normal');
  const isHost = table.hostId === me.playerId;
  const ready = table.members.filter((m) => m.connected).length;
  const full = table.members.length >= table.maxPlayers;
  const link = `${window.location.origin}/?table=${table.code}`;

  const share = async () => {
    const ok = await copy(link);
    notify(ok ? "Lien d'invitation copié." : `Copiez ce lien : ${link}`, 'info');
  };

  return (
    <main className="mx-auto min-h-dvh max-w-md px-5 py-8">
      <header className="flex items-center justify-between">
        <h1 className="font-serif text-3xl font-bold text-primary">49</h1>
        <Button variant="ghost" size="sm" onClick={openRules}>
          Règles
        </Button>
      </header>

      <section className="mt-6 rounded-2xl border border-primary-container bg-surface-container p-5 text-center">
        <p className="text-xs font-bold uppercase tracking-[0.3em] text-on-surface-variant">Code de la table</p>
        <p className="mt-1 font-mono text-5xl font-bold tracking-[0.2em] text-primary" aria-label={`Code ${table.code.split('').join(' ')}`}>
          {table.code}
        </p>
        <Button variant="secondary" className="mt-3 w-full" onClick={() => void share()}>
          Copier le lien d'invitation
        </Button>
        <p className="mt-2 text-xs text-on-surface-variant">2 à {table.maxPlayers} joueurs · 3 cartes en main · sans limite de temps</p>
      </section>

      <section aria-labelledby="members" className="mt-4 rounded-2xl border border-outline-variant bg-surface-container p-5">
        <h2 id="members" className="font-serif text-xl font-bold">
          Joueurs ({table.members.length}/{table.maxPlayers})
        </h2>
        <ul className="mt-3 space-y-2">
          {table.members.map((m) => (
            <li key={m.playerId} className="flex items-center justify-between gap-2 rounded-lg bg-surface-low px-3 py-2">
              <span className="flex min-w-0 items-center gap-2 font-bold">
                <span className="truncate">{m.name}</span>
                {m.playerId === me.playerId && <span className="text-xs font-normal text-on-surface-variant">(vous)</span>}
                {m.isHost && <span className="rounded bg-surface-high px-1.5 py-0.5 text-[10px] font-bold text-primary">HÔTE</span>}
                {m.isBot && (
                  <span className="rounded bg-surface-highest px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-on-surface-variant">
                    BOT · {levelLabel(m.botLevel)}
                  </span>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-2">
                {!m.isBot && <span className={cx('text-xs font-bold', m.connected ? 'text-green-400' : 'text-secondary')}>{m.connected ? '● En ligne' : '○ Hors ligne'}</span>}
                {isHost && m.isBot && (
                  <button type="button" aria-label={`Retirer le bot ${m.name}`} onClick={() => void removeBot(m.playerId)} className="min-h-9 rounded-md border border-outline-variant px-2 text-xs font-bold hover:border-error hover:text-error">
                    Retirer
                  </button>
                )}
                {isHost && !m.isBot && m.playerId !== me.playerId && (
                  <button type="button" aria-label={`Exclure ${m.name}`} onClick={() => void kickPlayer(m.playerId)} className="min-h-9 rounded-md border border-outline-variant px-2 text-xs font-bold hover:border-error hover:text-error">
                    Exclure
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
        {table.members.some((m) => m.wins > 0) && (
          <p className="mt-3 text-xs text-on-surface-variant">Victoires : {table.members.map((m) => `${m.name} ${m.wins}`).join(' · ')}</p>
        )}
      </section>

      {isHost && (
        <section aria-labelledby="bots-title" className="mt-4 rounded-2xl border border-outline-variant bg-surface-container p-5">
          <h2 id="bots-title" className="font-serif text-xl font-bold">
            Ajouter un bot
          </h2>
          <div className="mt-3">
            <LevelPicker value={level} onChange={setLevel} label="Niveau du bot à ajouter" />
          </div>
          <Button variant="secondary" className="mt-3 w-full" disabled={full} onClick={() => void addBot(level)}>
            {full ? 'Table complète' : 'Ajouter un bot'}
          </Button>
        </section>
      )}

      {isHost ? (
        <Button size="lg" className="mt-5 w-full" disabled={ready < 2} onClick={() => void startGame()}>
          {ready < 2 ? "En attente d'un autre joueur…" : 'Lancer la partie'}
        </Button>
      ) : (
        <p role="status" className="mt-5 rounded-lg bg-surface-container px-4 py-3 text-center text-sm">
          En attente du lancement par l'hôte…
        </p>
      )}
      <Button variant="secondary" className="mt-3 w-full" onClick={() => void leaveTable()}>
        Quitter la table
      </Button>
    </main>
  );
}
