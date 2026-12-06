import { useEffect } from 'react';

const ROWS = [
  ['As à 8', '+ valeur de la carte', '20 + 6 = 26'],
  ['9', 'Aucun effet : le total reste identique', '20 reste 20'],
  ['10', 'Retire 10, sans descendre sous 0', '7 devient 0'],
  ['Joker', 'Vous fixez le total, de 0 à 49', '20 devient 35, ou 3'],
];

export function RulesModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 sm:items-center" role="presentation" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rules-title"
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-primary-container bg-surface-container p-5 shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="rules-title" className="font-serif text-2xl font-bold text-primary">
            Les règles du 49
          </h2>
          <button type="button" onClick={onClose} aria-label="Fermer les règles" className="min-h-11 min-w-11 rounded-lg text-2xl leading-none">
            ×
          </button>
        </div>

        <h3 className="mt-3 text-xs font-bold uppercase tracking-widest text-on-surface-variant">Objectif</h3>
        <p className="mt-1 text-sm leading-6">
          Poser des cartes pour modifier le total du terrain sans jamais le faire dépasser <b>49</b>. Placez vos adversaires dans une situation où
          toutes leurs cartes les feraient dépasser : le dernier joueur en lice gagne.
        </p>

        <h3 className="mt-4 text-xs font-bold uppercase tracking-widest text-on-surface-variant">Les 42 cartes</h3>
        <p className="mt-1 text-sm">4 exemplaires de l'As au 10 (un par enseigne) et 2 Jokers. Les enseignes sont décoratives.</p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs text-on-surface-variant">
                <th className="py-1 pr-2">Carte</th>
                <th className="py-1 pr-2">Effet</th>
                <th className="py-1">Exemple</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map(([card, effect, example]) => (
                <tr key={card} className="border-t border-outline-variant">
                  <td className="py-2 pr-2 font-serif font-bold text-primary">{card}</td>
                  <td className="py-2 pr-2">{effect}</td>
                  <td className="py-2 text-on-surface-variant">{example}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h3 className="mt-4 text-xs font-bold uppercase tracking-widest text-on-surface-variant">Un tour</h3>
        <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm leading-6">
          <li>Vous posez une carte (obligatoire) : le total change.</li>
          <li>Vous piochez aussitôt pour retrouver 3 cartes en main.</li>
          <li>Le tour passe au joueur suivant, dans le sens anti-horaire. Le sens ne change jamais.</li>
        </ol>
        <p className="mt-2 text-sm leading-6">
          <b>Pas de limite de temps</b> : prenez le temps de réfléchir. Un halo doré entoure l'écran quand c'est à vous. Si un joueur reste absent plus de
          3 minutes, la table lui demande s'il est toujours là ; sans réponse à 5 minutes, il est éliminé, et l'hôte peut aussi l'exclure.
        </p>

        <h3 className="mt-4 text-xs font-bold uppercase tracking-widest text-on-surface-variant">Élimination</h3>
        <p className="mt-1 text-sm leading-6">
          Un total de <b>49 exactement est permis</b>. Un coup qui mène à 50 ou plus vous élimine : vous ne piochez pas, vos cartes sont défaussées et le
          terrain revient à sa valeur d'avant votre coup. Le vainqueur gagne une victoire et commence la partie suivante.
        </p>

        <h3 className="mt-4 text-xs font-bold uppercase tracking-widest text-on-surface-variant">Repères</h3>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-6">
          <li>Un Joker fixé à 47, 48 ou 49 met le joueur suivant en danger : à 49, seuls le 9, le 10 et le Joker le sauvent.</li>
          <li>Gardez vos 9 et 10 pour les moments où le total est élevé.</li>
          <li>Seul contre des bots ? Trois niveaux : facile, normal, difficile. Ils ne voient jamais votre main.</li>
        </ul>
        <button type="button" onClick={onClose} className="mt-5 min-h-12 w-full rounded-lg bg-primary font-bold text-on-primary hover:bg-primary-container">
          J'ai compris
        </button>
      </div>
    </div>
  );
}
