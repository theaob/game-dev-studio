/**
 * PROTOTYPE: alternative interface styles. Pick one with ?skin=<id> (remembered on this device)
 * or from Menu → Interface style. 'classic' is the shipped look.
 */
import '@fontsource/silkscreen';
import '@fontsource/lilita-one';
import '@fontsource/permanent-marker';
import '@fontsource/space-mono/400.css';
import '@fontsource/space-mono/700.css';
import './skins.css';

export const SKINS = [
  { id: 'classic', name: 'Classic (current)' },
  { id: 'arcade', name: 'Arcade Cabinet' },
  { id: 'jelly', name: 'Jelly Candy' },
  { id: 'desk', name: 'Studio Desk' },
  { id: 'terminal', name: 'Dev Terminal' },
] as const;

const KEY = 'game-dev-studio/skin';

export function currentSkin(): string {
  return document.documentElement.dataset.skin || 'classic';
}

export function applySkin(id: string): void {
  const known = SKINS.some((s) => s.id === id) ? id : 'classic';
  if (known === 'classic') delete document.documentElement.dataset.skin;
  else document.documentElement.dataset.skin = known;
  try {
    localStorage.setItem(KEY, known);
  } catch {
    // ignore
  }
}

/** Moves to the next skin and returns its name. */
export function cycleSkin(): string {
  const i = SKINS.findIndex((s) => s.id === currentSkin());
  const next = SKINS[(i + 1) % SKINS.length];
  applySkin(next.id);
  return next.name;
}

export function skinName(): string {
  return SKINS.find((s) => s.id === currentSkin())?.name ?? 'Classic';
}

export function initSkin(): void {
  let id: string | null = null;
  try {
    id = new URLSearchParams(location.search).get('skin') ?? localStorage.getItem(KEY);
  } catch {
    // ignore
  }
  if (id) applySkin(id);
}
