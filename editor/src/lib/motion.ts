// Animation lengths that respect the reader's "reduce motion" setting.
export const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const ms = (n: number) => (reducedMotion() ? 0 : n);
