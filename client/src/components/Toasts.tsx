import { AnimatePresence, motion } from 'framer-motion';
import { useGame } from '../game';
import { gameStore } from '../game';
import { cx } from '../lib/cx';

export function Toasts() {
  const toast = useGame((s) => s.toast);
  const connection = useGame((s) => s.connection);
  const session = useGame((s) => s.session);
  return (
    <>
      {session && connection === 'reconnecting' && (
        <div role="status" className="fixed inset-x-0 top-0 z-50 bg-secondary-container px-4 py-2 text-center text-sm font-bold text-white">
          Connexion perdue : reconnexion en cours… Vous avez 60 secondes pour revenir.
        </div>
      )}
      <div className="pointer-events-none fixed inset-x-0 top-12 z-50 flex justify-center px-3" role="status" aria-live="polite">
        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.id}
              initial={{ y: -20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ opacity: 0 }}
              className={cx(
                'pointer-events-auto flex max-w-md items-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold shadow-xl',
                toast.tone === 'error' ? 'border-error bg-error-container text-white' : 'border-primary bg-surface-high text-on-surface',
              )}
            >
              <span>{toast.text}</span>
              <button type="button" aria-label="Fermer le message" onClick={() => gameStore.getState().dismissToast()} className="px-1 text-lg leading-none">
                ×
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
