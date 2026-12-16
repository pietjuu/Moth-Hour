import { progressStore, withMuted, type ProgressStore } from '../progress';
import { SoundEngine } from './engine';

/*
 * The page's one sound engine and its wiring to the browser: the first click,
 * tap or key press unlocks audio, hiding the tab silences it, and the saved
 * sound setting mutes it wherever it is changed.
 */

/** Input events that count as the player interacting with the page. */
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'keydown'] as const;

let shared: SoundEngine | null = null;

/** The sound engine for this page. */
export function sfx(): SoundEngine {
  shared ??= new SoundEngine({ muted: progressStore().value.muted });
  return shared;
}

/**
 * Whether the browser counts the current event as a real interaction. A
 * browser that cannot say is trusted; events like Escape do not count.
 */
function isUserActivation(scope: Window): boolean {
  const activation = (scope.navigator as { userActivation?: { readonly isActive: boolean } }).userActivation;
  return activation === undefined || activation.isActive;
}

export interface InstallOptions {
  readonly scope?: Window;
  readonly store?: ProgressStore;
  readonly engine?: SoundEngine;
}

/** Connects the sound engine to the page and the saved sound setting. Call once at start-up. */
export function installSound(options: InstallOptions = {}): SoundEngine {
  const scope = options.scope ?? window;
  const store = options.store ?? progressStore();
  const engine = options.engine ?? sfx();
  engine.setMuted(store.value.muted);
  store.subscribe((progress) => engine.setMuted(progress.muted));
  const onGesture = (): void => {
    if (isUserActivation(scope)) {
      engine.unlock();
    }
  };
  for (const type of GESTURES) {
    scope.addEventListener(type, onGesture, { capture: true, passive: true });
  }
  const page = scope.document;
  const onVisibility = (): void => engine.setHidden(page.visibilityState === 'hidden');
  page.addEventListener('visibilitychange', onVisibility);
  onVisibility();
  return engine;
}

/** Turns the sound on or off (and saves it). A click confirms that sound is back on. */
export function toggleMuted(): boolean {
  const progress = progressStore().update((p) => withMuted(p, !p.muted));
  if (!progress.muted) {
    sfx().play('click');
  }
  return progress.muted;
}
