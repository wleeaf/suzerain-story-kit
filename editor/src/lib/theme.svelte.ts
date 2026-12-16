// The editor's theme: System (follow the computer's light or dark setting), Light or Dark. The choice is the writer's,
// kept in this browser's localStorage only: not in the project, not shared between tabs. index.html applies it before
// the first paint with the same rule as `apply` below; this module keeps it up to date afterwards.

export type ThemeChoice = 'system' | 'light' | 'dark';
export const THEME_KEY = 'storykit-theme';

const dark = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

function read(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch { return 'system'; }
}

export const theme = $state({ choice: read() });

/** Sets data-theme on <html> to what the choice means now (app.css reads it). */
function apply() {
  const on = theme.choice === 'dark' || (theme.choice === 'system' && !!dark?.matches);
  document.documentElement.dataset.theme = on ? 'dark' : 'light';
}

export function setTheme(choice: ThemeChoice) {
  theme.choice = choice;
  try {
    if (choice === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch { /* private mode: the choice lasts until the page is closed */ }
  apply();
}

apply();
dark?.addEventListener('change', () => { if (theme.choice === 'system') apply(); });
