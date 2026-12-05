import { motion } from 'framer-motion';
import { cardName, effectLabel, isRedSuit, rankLabel, suitSymbol } from '../lib/cards';
import { cx } from '../lib/cx';
import type { Card } from '../net/types';

const SIZES = {
  xs: 'w-9 h-[52px] text-[9px]',
  sm: 'w-14 h-20 text-[11px]',
  md: 'w-20 h-28 text-sm',
  lg: 'w-[92px] h-[132px] sm:w-[108px] sm:h-[154px] text-base',
} as const;

interface Props {
  card?: Card;
  size?: keyof typeof SIZES;
  faceDown?: boolean;
  selected?: boolean;
  dimmed?: boolean;
  danger?: boolean;
  onClick?: () => void;
}

function Face({ card }: { card: Card }) {
  const red = isRedSuit(card.suit);
  const ink = red ? 'text-ruby' : 'text-ink';

  if (card.rank === 'JOKER') {
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-[0.25em] rounded-[inherit] border border-primary-container bg-gradient-to-b from-[#4a0c1b] via-[#1c0b10] to-black text-primary">
        <span className="text-[2.6em] leading-none">★</span>
        <span className="font-serif text-[0.85em] tracking-[0.22em]">JOKER</span>
        <span className="text-[0.7em] text-on-surface-variant">0 à 49</span>
      </div>
    );
  }
  if (card.rank === 10) {
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-[0.2em] rounded-[inherit] border border-primary-container bg-surface-lowest text-primary">
        <span className="absolute left-[0.45em] top-[0.3em] font-serif text-[1.3em] font-bold leading-none">10</span>
        <span className="font-serif text-[2.4em] font-bold leading-none">−10</span>
        <span className="text-[0.62em] font-bold uppercase tracking-widest text-on-surface-variant">Sauveur</span>
        <span className="absolute bottom-[0.3em] right-[0.45em] rotate-180 font-serif text-[1.3em] font-bold leading-none">10</span>
      </div>
    );
  }
  if (card.rank === 9) {
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-[0.2em] rounded-[inherit] border border-primary-container bg-surface-high text-primary">
        <span className="absolute left-[0.45em] top-[0.3em] font-serif text-[1.3em] font-bold leading-none">9</span>
        <span className="font-serif text-[2.6em] font-bold leading-none">=</span>
        <span className="text-[0.62em] font-bold uppercase tracking-widest text-on-surface-variant">Maintien</span>
        <span className="absolute bottom-[0.3em] right-[0.45em] rotate-180 font-serif text-[1.3em] font-bold leading-none">9</span>
      </div>
    );
  }
  return (
    <div className={cx('absolute inset-0 rounded-[inherit] border border-primary-container/70 bg-ivory', ink)}>
      <div className="absolute left-[0.4em] top-[0.3em] flex flex-col items-center leading-none">
        <span className="font-serif text-[1.35em] font-bold">{rankLabel(card).slice(0, 2)}</span>
        <span className="text-[1.1em]">{suitSymbol(card.suit)}</span>
      </div>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="flex h-[3.4em] w-[3.4em] items-center justify-center rounded-full border border-primary-container/60 text-[2em] leading-none">
          {suitSymbol(card.suit)}
        </span>
      </div>
      <div className="absolute bottom-[0.3em] right-[0.4em] flex rotate-180 flex-col items-center leading-none">
        <span className="font-serif text-[1.35em] font-bold">{rankLabel(card).slice(0, 2)}</span>
        <span className="text-[1.1em]">{suitSymbol(card.suit)}</span>
      </div>
      <span className="absolute bottom-[0.3em] left-1/2 -translate-x-1/2 rounded-full bg-ink/10 px-[0.6em] text-[0.62em] font-bold">
        {effectLabel(card)}
      </span>
    </div>
  );
}

export function PlayingCard({ card, size = 'md', faceDown, selected, dimmed, danger, onClick }: Props) {
  const body = (
    <>
      {faceDown || !card ? (
        <div className="absolute inset-0 flex items-center justify-center rounded-[inherit] border border-primary-container/70 bg-surface-container text-primary">
          <span className="font-serif text-[1.6em] font-bold opacity-80">49</span>
        </div>
      ) : (
        <Face card={card} />
      )}
      {danger && <span className="absolute inset-0 rounded-[inherit] ring-2 ring-error" aria-hidden />}
    </>
  );
  const cls = cx('relative shrink-0 rounded-xl shadow-lg shadow-black/50', SIZES[size], dimmed && 'opacity-50 saturate-50');

  if (!onClick) {
    return (
      <div className={cls} role="img" aria-label={faceDown || !card ? 'Carte face cachée' : cardName(card)}>
        {body}
      </div>
    );
  }
  return (
    <motion.button
      type="button"
      onClick={onClick}
      aria-pressed={!!selected}
      aria-label={card ? `${cardName(card)}, ${effectLabel(card)}` : 'Carte'}
      animate={{ y: selected ? -14 : 0, scale: selected ? 1.06 : 1 }}
      whileTap={{ scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 380, damping: 26 }}
      className={cx(cls, selected && 'ring-2 ring-primary ring-offset-2 ring-offset-background')}
    >
      {body}
    </motion.button>
  );
}
