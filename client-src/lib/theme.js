// Dark/light detection for the Client half (CONTEXT.md: 主题判定).

/**
 * True when the DSH shell is rendering dark.
 *
 * Three signals, checked in order: the explicit body attribute, the OS
 * preference, then the resolved CSS `color-scheme`. All three matter — the
 * shell has used each of them — so every caller reads this one function
 * instead of inlining its own subset.
 */
export function isDshDarkTheme() {
  try {
    if (typeof document === 'undefined') return false;
    const body = typeof document.querySelector === 'function' ? document.querySelector('body') : null;
    if (body?.hasAttribute?.('data-ds-dark-theme') === true) return true;
    if (typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return true;
    }
    return typeof document.documentElement !== 'undefined'
      && typeof getComputedStyle === 'function'
      && getComputedStyle(document.documentElement).colorScheme === 'dark';
  } catch {
    return false;
  }
}
