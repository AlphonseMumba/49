import { useGame } from '../game';
import { cx } from '../lib/cx';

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
  const isHost = table.hostId === me.playerId;
  const connected = table.members.filter((m) => m.connected).length;
  const link = `${window.location.origin}/?table=${table.code}`;

  const notify = useGame((s) => s.notify);
  const share = async () => {
    const ok = await copy(link);
    notify(ok ? "Lien d'invitation copié." : `Copiez ce lien : ${link}`, 'info');
  };

  return (
    <main className="mx-auto min-h-dvh max-w-md px-5 py-8">
      <header className="flex items-center justify-between">
        <h1 className="font-serif text-3xl font-bold text-primary">49</h1>
        <button type="button" onClick={openRules} className="min-h-11 text-sm font-bold text-primary underline underline-offset-4">
          Règles
        </button>
      </header>

      <section className="mt-6 rounded-2xl border border-primary-container bg-surface-container p-5 text-center">
        <p className="text-xs font-bold uppercase tracking-[0.3em] text-on-surface-variant">Code de la table</p>
        <p className="mt-1 font-mono text-5xl font-bold tracking-[0.2em] text-primary" aria-label={`Code ${table.code.split('').join(' ')}`}>
          {table.code}
        </p>
        <button type="button" onClick={() => void share()} className="mt-3 min-h-12 w-full rounded-lg border border-primary font-bold text-primary">
          Copier le lien d'invitation
        </button>
        <p className="mt-2 text-xs text-on-surface-variant">
          2 à {table.maxPlayers} joueurs · 3 cartes en main · tour de 20 s
        </p>
      </section>

      <section aria-labelledby="members" className="mt-4 rounded-2xl border border-outline-variant bg-surface-container p-5">
        <h2 id="members" className="font-serif text-xl font-bold">
          Joueurs ({table.members.length}/{table.maxPlayers})
        </h2>
        <ul className="mt-3 space-y-2">
          {table.members.map((m) => (
            <li key={m.playerId} className="flex items-center justify-between rounded-lg bg-surface-low px-3 py-2">
              <span className="flex items-center gap-2 font-bold">
                {m.name}
                {m.playerId === me.playerId && <span className="text-xs font-normal text-on-surface-variant">(vous)</span>}
                {m.isHost && <span className="rounded bg-surface-high px-1.5 py-0.5 text-[10px] font-bold text-primary">HÔTE</span>}
              </span>
              <span className={cx('text-xs font-bold', m.connected ? 'text-green-400' : 'text-secondary')}>
                {m.connected ? '● En ligne' : '○ Hors ligne'}
              </span>
            </li>
          ))}
        </ul>
        {table.members.some((m) => m.wins > 0) && (
          <p className="mt-3 text-xs text-on-surface-variant">
            Victoires : {table.members.map((m) => `${m.name} ${m.wins}`).join(' · ')}
          </p>
        )}
      </section>

      {isHost ? (
        <button
          type="button"
          disabled={connected < 2}
          onClick={() => void startGame()}
          className="mt-5 min-h-14 w-full rounded-lg bg-primary text-lg font-bold text-on-primary hover:bg-primary-container disabled:opacity-50"
        >
          {connected < 2 ? 'En attente d\'un autre joueur…' : 'Lancer la partie'}
        </button>
      ) : (
        <p role="status" className="mt-5 rounded-lg bg-surface-container px-4 py-3 text-center text-sm">
          En attente du lancement par l'hôte…
        </p>
      )}
      <button type="button" onClick={() => void leaveTable()} className="mt-3 min-h-12 w-full rounded-lg border border-outline-variant font-bold">
        Quitter la table
      </button>
    </main>
  );
}
