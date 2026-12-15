import type * as Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import { isLetter, onKeyDown } from '../src/ui/keys';

type Listener = (event: KeyboardEvent) => void;

/** Just enough of a scene for the key helper: a keyboard plugin that can replay events. */
function fakeScene(): { scene: Phaser.Scene; emit: (event: KeyboardEvent) => void; count: () => number } {
  const listeners = new Set<Listener>();
  const keyboard = {
    on(_name: string, listener: Listener) {
      listeners.add(listener);
      return keyboard;
    },
    off(_name: string, listener: Listener) {
      listeners.delete(listener);
      return keyboard;
    },
  };
  return {
    scene: { input: { keyboard } } as unknown as Phaser.Scene,
    emit: (event) => {
      for (const listener of listeners) {
        listener(event);
      }
    },
    count: () => listeners.size,
  };
}

const key = (name: string): KeyboardEvent => ({ key: name }) as KeyboardEvent;

describe('key handling', () => {
  it('handles each browser event once, even when Phaser replays its queue', () => {
    const { scene, emit } = fakeScene();
    const seen: string[] = [];
    onKeyDown(scene, (event) => seen.push(event.key));
    const first = key('ArrowDown');
    const second = key('ArrowDown');
    // Phaser re-dispatches the whole queue each time an event arrives before the next frame.
    emit(first);
    emit(first);
    emit(second);
    emit(first);
    emit(second);
    expect(seen).toEqual(['ArrowDown', 'ArrowDown']);
  });

  it('stops listening when unsubscribed', () => {
    const { scene, emit, count } = fakeScene();
    const seen: string[] = [];
    const stop = onKeyDown(scene, (event) => seen.push(event.key));
    expect(count()).toBe(1);
    stop();
    emit(key('Enter'));
    expect(seen).toEqual([]);
    expect(count()).toBe(0);
  });

  it('matches letters whatever the case', () => {
    expect(isLetter(key('p'), 'p')).toBe(true);
    expect(isLetter(key('P'), 'p')).toBe(true);
    expect(isLetter(key('m'), 'p')).toBe(false);
    expect(isLetter(key('PageUp'), 'p')).toBe(false);
  });
});
