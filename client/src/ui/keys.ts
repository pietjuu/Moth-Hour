import type * as Phaser from 'phaser';

/*
 * Phaser keeps key events in a queue until the end of the frame and replays
 * the whole queue each time another key event arrives. When two keys land
 * between frames (fast typing, or a slow device) a listener would see the
 * first one again. Every key handler in the game goes through here, so each
 * browser event is handled exactly once, and never while a text field has focus.
 */

/** Calls `handler` once per key press in this scene. Returns a function that removes it. */
export function onKeyDown(scene: Phaser.Scene, handler: (event: KeyboardEvent) => void): () => void {
  const keyboard = scene.input.keyboard;
  if (keyboard === null) {
    return () => undefined;
  }
  const seen = new WeakSet<KeyboardEvent>();
  const listener = (event: KeyboardEvent): void => {
    if (seen.has(event) || isTyping(event)) {
      return;
    }
    seen.add(event);
    handler(event);
  };
  keyboard.on('keydown', listener);
  return () => {
    keyboard.off('keydown', listener);
  };
}

/** True while the player types in a text field (the name box), where keys are not game controls. */
export function isTyping(event: KeyboardEvent): boolean {
  const target: unknown = event.target;
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return false;
  }
  return target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';
}

/** True when the event is the given letter key, whatever the case or Shift state. */
export function isLetter(event: KeyboardEvent, letter: string): boolean {
  return event.key.length === 1 && event.key.toLowerCase() === letter.toLowerCase();
}
