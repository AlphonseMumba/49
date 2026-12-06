import type { ButtonHTMLAttributes } from 'react';
import { cx } from '../lib/cx';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'sm' | 'md' | 'lg';
  /** Fonction annoncée mais pas encore disponible : bouton grisé avec la mention « Bientôt ». */
  soon?: boolean;
}

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-primary text-on-primary hover:bg-primary-container',
  secondary: 'border border-primary text-primary hover:bg-surface-high',
  ghost: 'text-on-surface-variant underline-offset-4 hover:text-primary hover:underline',
  danger: 'bg-error-container text-white hover:brightness-110',
};
const SIZES = { sm: 'min-h-11 px-4 text-sm', md: 'min-h-12 px-5', lg: 'min-h-14 px-6 text-lg' } as const;

/** Un seul bouton pour tout le site : mêmes tailles, mêmes couleurs, mêmes états. */
export function Button({ variant = 'primary', size = 'md', soon, className, children, disabled, type = 'button', ...rest }: Props) {
  return (
    <button
      type={type}
      disabled={disabled || soon}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    >
      {children}
      {soon && <span className="rounded bg-surface-high px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">Bientôt</span>}
    </button>
  );
}
