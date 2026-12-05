import { motion } from 'framer-motion';
import { MAX_TOTAL } from '../lib/cards';

const R = 70;
const C = 2 * Math.PI * R;

function colorFor(total: number): string {
  if (total >= 45) return '#ef4444';
  if (total >= 35) return '#f59e0b';
  return '#f2ca50';
}

export function Counter({ total }: { total: number }) {
  const color = colorFor(total);
  return (
    <div className="relative h-44 w-44 shrink-0 sm:h-52 sm:w-52" role="img" aria-label={`Total du terrain : ${total} sur ${MAX_TOTAL}`}>
      <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90">
        <circle cx="80" cy="80" r={R} fill="none" stroke="#353439" strokeWidth="8" />
        <motion.circle
          cx="80"
          cy="80"
          r={R}
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={C}
          initial={false}
          animate={{ strokeDashoffset: C * (1 - total / MAX_TOTAL), stroke: color }}
          transition={{ type: 'spring', stiffness: 120, damping: 20 }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[10px] font-bold uppercase tracking-[0.3em] text-on-surface-variant">Terrain</span>
        <motion.span
          key={total}
          initial={{ scale: 1.3, opacity: 0.5 }}
          animate={{ scale: 1, opacity: 1 }}
          className="font-serif text-6xl font-bold leading-none sm:text-7xl"
          style={{ color }}
        >
          {total}
        </motion.span>
        <span className="text-sm text-on-surface-variant">/ {MAX_TOTAL}</span>
        <span className="mt-1 text-[10px] font-bold uppercase tracking-widest text-error">Crash à 50 et plus</span>
      </div>
    </div>
  );
}
