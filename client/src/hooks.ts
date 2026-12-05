import { useEffect, useState } from 'react';

/** Secondes restantes avant l'échéance du serveur, corrigées du décalage d'horloge du téléphone. */
export function useCountdown(deadline: number | null, skewMs: number): number | null {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (deadline === null) {
      setLeft(null);
      return;
    }
    const tick = () => setLeft(Math.max(0, Math.ceil((deadline - (Date.now() + skewMs)) / 1000)));
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [deadline, skewMs]);
  return left;
}
