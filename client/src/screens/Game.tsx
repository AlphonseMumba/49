import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { Counter } from '../components/Counter';
import { GameOver } from '../components/GameOver';
import { JokerModal } from '../components/JokerModal';
import { Opponents } from '../components/Opponents';
import { PlayingCard } from '../components/PlayingCard';
import { useGame } from '../game';
import { useCountdown } from '../hooks';
import { formula, previewTotal, wouldCrash } from '../lib/cards';
import { cx } from '../lib/cx';

export function Game({ openRules }: { openRules: () => void }) {
  const game = useGame((s) => s.game)!;
  const table = useGame((s) => s.table)!;
  const me = useGame((s) => s.session)!;
  const skew = useGame((s) => s.clockSkewMs);
  const feed = useGame((s) => s.feed);
  const crash = useGame((s) => s.crash);
  const names = useGame((s) => s.names);
  const reshuffleKey = useGame((s) => s.reshuffleKey);
  const playCard = useGame((s) => s.playCard);
  const reduced = useReducedMotion();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [jokerOpen, setJokerOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showReshuffle, setShowReshuffle] = useState(false);

  const playing = game.status === 'playing';
  const myTurn = playing && game.currentPlayerId === me.playerId;
  const mine = game.players.find((p) => p.playerId === me.playerId);
  const out = !!mine && mine.status !== 'active';
  const secondsLeft = useCountdown(game.deadline, skew);
  const selected = game.hand.find((c) => c.id === selectedId) ?? null;
  const currentName = game.currentPlayerId ? (names[game.currentPlayerId] ?? 'Un joueur') : '';
  const myWins = table.members.find((m) => m.playerId === me.playerId)?.wins ?? 0;
  const urgent = myTurn && secondsLeft !== null && secondsLeft <= 5;

  // Nouvelle donne : on repart d'une sélection vide.
  useEffect(() => {
    setSelectedId(null);
    setJokerOpen(false);
    setBusy(false);
  }, [game.turn]);

  useEffect(() => {
    if (reshuffleKey === 0) return;
    setShowReshuffle(true);
    const id = setTimeout(() => setShowReshuffle(false), 2600);
    return () => clearTimeout(id);
  }, [reshuffleKey]);

  const submit = async (jokerValue?: number) => {
    if (!selected || busy) return;
    setBusy(true);
    const ok = await playCard(selected, jokerValue);
    if (!ok) setBusy(false);
    setJokerOpen(false);
  };

  const action = () => {
    if (!selected) return;
    if (selected.rank === 'JOKER') setJokerOpen(true);
    else void submit();
  };

  const danger = !!selected && wouldCrash(game.total, selected);

  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col pb-40">
      <header className="flex items-center justify-between px-4 py-3 text-xs">
        <div>
          <span className="font-serif text-2xl font-bold text-primary">49</span>
          <span className="ml-2 font-mono tracking-widest text-on-surface-variant">{table.code}</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-bold text-on-surface-variant">
            <span aria-hidden>↺</span> Anti-horaire
          </span>
          <span className="rounded-full bg-surface-high px-3 py-1 font-bold text-primary">Victoires : {myWins}</span>
          <button type="button" onClick={openRules} aria-label="Lire les règles" className="h-11 w-11 rounded-full border border-outline-variant font-bold">
            ?
          </button>
        </div>
      </header>

      <div
        role="status"
        className={cx(
          'mx-4 flex items-center justify-between rounded-xl border px-4 py-3',
          myTurn ? 'border-primary bg-surface-high' : 'border-outline-variant bg-surface-container',
        )}
      >
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-on-surface-variant">{playing ? (myTurn ? 'À votre tour' : 'En attente') : 'Partie terminée'}</p>
          <p className="font-bold">
            {!playing ? 'Voir le bilan' : out ? 'Vous êtes éliminé : vous suivez la fin de la partie' : myTurn ? 'Choisissez votre coup' : `Au tour de ${currentName}`}
          </p>
        </div>
        {playing && secondsLeft !== null && (
          <span
            className={cx('flex h-12 w-12 items-center justify-center rounded-full border-2 font-mono text-lg font-bold', urgent ? 'animate-danger border-error text-error' : 'border-primary text-primary')}
            aria-label={`${secondsLeft} secondes restantes`}
          >
            {secondsLeft}
          </span>
        )}
      </div>

      <div className="mt-3">
        <Opponents game={game} myId={me.playerId} secondsLeft={secondsLeft} />
      </div>

      <section aria-label="Table" className="mt-3 flex items-center justify-center gap-4 px-3 sm:gap-8">
        <div className="flex flex-col items-center gap-1">
          <PlayingCard faceDown size="sm" />
          <span className="text-[11px] text-on-surface-variant">Pioche : {game.drawCount}</span>
        </div>
        <Counter total={game.total} />
        <div className="flex flex-col items-center gap-1">
          {game.lastPlayed ? <PlayingCard card={game.lastPlayed} size="sm" /> : <div className="h-20 w-14 rounded-xl border border-dashed border-outline-variant" aria-label="Défausse vide" />}
          <span className="text-[11px] text-on-surface-variant">Défausse : {game.discardCount}</span>
        </div>
      </section>

      <div className="mt-2 min-h-[3.2rem] px-4 text-center text-xs" aria-live="polite">
        <AnimatePresence>
          {showReshuffle && (
            <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mb-1 font-bold text-primary">
              La défausse a été remélangée en pioche
            </motion.p>
          )}
        </AnimatePresence>
        {feed.slice(0, 2).map((f, i) => (
          <p key={f.id} className={cx(i === 0 ? 'font-semibold' : 'opacity-60', f.tone === 'bad' && 'text-error')}>
            {f.text}
          </p>
        ))}
      </div>

      <section aria-label="Votre main" className="mt-3">
        <p className="mb-2 text-center text-[10px] font-bold uppercase tracking-[0.25em] text-on-surface-variant">
          Votre main ({game.hand.length}/3)
        </p>
        <ul className="flex justify-center gap-3 px-3 pt-4">
          {game.hand.map((card) => {
            const crashes = wouldCrash(game.total, card);
            return (
              <li key={card.id} className="flex flex-col items-center gap-1">
                <PlayingCard
                  card={card}
                  size="lg"
                  selected={selectedId === card.id}
                  dimmed={!myTurn}
                  danger={myTurn && crashes}
                  onClick={myTurn && !busy ? () => setSelectedId(selectedId === card.id ? null : card.id) : undefined}
                />
                <span className={cx('text-[11px] font-semibold', crashes ? 'text-error' : 'text-on-surface-variant')}>
                  {formula(game.total, card)}
                </span>
                {crashes && <span className="rounded bg-error-container px-1.5 text-[10px] font-bold text-white">⚠ CRASH ({previewTotal(game.total, card)})</span>}
              </li>
            );
          })}
        </ul>
      </section>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-outline-variant bg-surface-low/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        <div className="mx-auto max-w-3xl">
          {myTurn && selected ? (
            <>
              <p className="mb-2 text-center text-sm">
                {selected.rank === 'JOKER' ? (
                  <>Le Joker vous laisse fixer le terrain, de 0 à 49.</>
                ) : (
                  <>
                    Le compteur passera de <b>{game.total}</b> à <b className={danger ? 'text-error' : 'text-primary'}>{previewTotal(game.total, selected)}</b>
                  </>
                )}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={action}
                className={cx(
                  'min-h-14 w-full rounded-lg text-lg font-bold disabled:opacity-60',
                  danger ? 'bg-error-container text-white' : 'bg-primary text-on-primary hover:bg-primary-container',
                )}
              >
                {selected.rank === 'JOKER' ? 'Choisir la valeur du Joker' : danger ? 'Jouer quand même : vous serez éliminé' : 'Jouer cette carte et piocher'}
              </button>
            </>
          ) : (
            <p className="py-3 text-center text-sm text-on-surface-variant">
              {!playing ? 'Partie terminée.' : out ? 'Vous suivez la partie en spectateur.' : myTurn ? 'Touchez une carte pour la sélectionner.' : `En attente de ${currentName}…`}
            </p>
          )}
        </div>
      </div>

      {jokerOpen && selected && <JokerModal total={game.total} onCancel={() => setJokerOpen(false)} onConfirm={(v) => void submit(v)} />}

      <AnimatePresence>
        {crash && !reduced && (
          <motion.div key={crash.key} role="alert" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="pointer-events-none fixed inset-0 z-30 flex flex-col items-center justify-center bg-secondary-container/70">
            <p className="font-serif text-6xl font-bold text-white">CRASH</p>
            <p className="mt-2 text-lg font-bold text-white">
              {names[crash.playerId] ?? 'Un joueur'} atteint {crash.attempted}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {game.status === 'finished' && <GameOver openRules={openRules} />}
    </div>
  );
}
