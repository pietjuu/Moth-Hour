import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserAudioContext, SoundEngine } from '../src/audio/engine';
import { installSound } from '../src/audio/sfx';
import { SOUNDS } from '../src/audio/sounds';
import { ProgressStore, withMuted } from '../src/progress';
import { FakeAudioContext } from './support/fakeAudio';

/** An engine whose audio context is a fake the test can inspect. */
function setUp(muted = false): { engine: SoundEngine; contexts: FakeAudioContext[]; create: () => AudioContext } {
  const contexts: FakeAudioContext[] = [];
  const create = vi.fn(() => {
    const context = new FakeAudioContext();
    contexts.push(context);
    return context as unknown as AudioContext;
  });
  return { engine: new SoundEngine({ muted, createContext: create, random: () => 0.5 }), contexts, create };
}

function only<T>(items: readonly T[]): T {
  expect(items).toHaveLength(1);
  const [item] = items;
  if (item === undefined) {
    throw new Error('missing');
  }
  return item;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('sound engine', () => {
  it('makes no audio context until the player interacts with the page', () => {
    const { engine, create } = setUp();
    engine.play('click');
    expect(create).not.toHaveBeenCalled();
    expect(engine.state).toBe('waiting');
    engine.unlock();
    expect(create).toHaveBeenCalledTimes(1);
    engine.unlock();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('builds one source per layer, through the master volume, and frees the voice when it ends', () => {
    const { engine, contexts } = setUp();
    engine.unlock();
    const context = only(contexts);
    engine.play('win');
    expect(context.sources).toHaveLength(SOUNDS.win.layers.length);
    expect(context.sources.every((source) => source.startedAt !== null && source.stoppedAt !== null)).toBe(true);
    expect(engine.voices).toBe(1);
    context.finishAll();
    expect(engine.voices).toBe(0);
  });

  it('holds back a repeat within the sound’s gap', () => {
    const { engine, contexts } = setUp();
    engine.unlock();
    const context = only(contexts);
    engine.play('hit');
    engine.play('hit');
    expect(context.sources).toHaveLength(SOUNDS.hit.layers.length);
    context.currentTime += SOUNDS.hit.gap / 1000;
    engine.play('hit');
    expect(context.sources).toHaveLength(SOUNDS.hit.layers.length * 2);
  });

  it('plays nothing while muted and suspends the context once it has faded', () => {
    vi.useFakeTimers();
    const { engine, contexts } = setUp();
    engine.unlock();
    const context = only(contexts);
    engine.setMuted(true);
    expect(context.master.value).toBe(0);
    engine.play('place');
    expect(context.sources).toHaveLength(0);
    expect(context.suspends).toBe(0);
    vi.advanceTimersByTime(200);
    expect(context.suspends).toBe(1);
    expect(context.state).toBe('suspended');
    engine.setMuted(false);
    expect(context.state).toBe('running');
    expect(context.master.value).toBeGreaterThan(0);
    engine.play('place');
    expect(context.sources.length).toBeGreaterThan(0);
  });

  it('waits for sound to be switched on before making a context', () => {
    const { engine, create } = setUp(true);
    engine.unlock();
    expect(create).not.toHaveBeenCalled();
    engine.setMuted(false);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('does not make a context when sound is switched on before any interaction', () => {
    const { engine, create } = setUp(true);
    engine.setMuted(false);
    expect(create).not.toHaveBeenCalled();
    engine.unlock();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('goes quiet while the page is hidden', () => {
    vi.useFakeTimers();
    const { engine, contexts } = setUp();
    engine.unlock();
    const context = only(contexts);
    engine.setHidden(true);
    vi.advanceTimersByTime(200);
    expect(context.state).toBe('suspended');
    engine.play('click');
    expect(context.sources).toHaveLength(0);
    engine.setHidden(false);
    expect(context.state).toBe('running');
  });

  it('puts a context that starts while muted straight back to sleep', () => {
    vi.useFakeTimers();
    const { engine, contexts } = setUp();
    engine.unlock();
    const context = only(contexts);
    context.setState('suspended');
    engine.setMuted(true);
    // The browser starts it anyway (as a new context does once it is allowed to).
    context.setState('running');
    vi.advanceTimersByTime(200);
    expect(context.state).toBe('suspended');
  });

  it('lets a context that is waking up take the sound that woke it', async () => {
    const contexts: FakeAudioContext[] = [];
    const engine = new SoundEngine({
      muted: false,
      random: () => 0.5,
      createContext: () => {
        const context = new FakeAudioContext();
        context.state = 'suspended';
        context.resume = () => Promise.resolve();
        contexts.push(context);
        return context as unknown as AudioContext;
      },
    });
    engine.unlock();
    const context = only(contexts);
    engine.play('click');
    expect(context.sources.length).toBeGreaterThan(0);
    // Once the browser has answered and the context is still asleep, sounds wait for the next interaction.
    await Promise.resolve();
    const before = context.sources.length;
    engine.play('select');
    expect(context.sources).toHaveLength(before);
  });

  it('plays the click that switches sound back on', () => {
    vi.useFakeTimers();
    const { engine, contexts } = setUp();
    engine.unlock();
    const context = only(contexts);
    engine.setMuted(true);
    vi.advanceTimersByTime(200);
    expect(context.state).toBe('suspended');
    // A real context only reports "running" a moment after resume() is called.
    context.resume = () => {
      context.resumes++;
      return new Promise(() => undefined);
    };
    context.currentTime = 3;
    engine.setMuted(false);
    engine.play('click');
    expect(context.resumes).toBe(1);
    expect(context.sources.length).toBeGreaterThan(0);
  });

  it('stays silent where there is no Web Audio', () => {
    expect(browserAudioContext()).toBeNull();
    const engine = new SoundEngine({ muted: false, createContext: () => null });
    engine.unlock();
    expect(engine.state).toBe('unsupported');
    expect(() => engine.play('click')).not.toThrow();
  });
});

describe('installing sound on the page', () => {
  class FakeWindow extends EventTarget {
    readonly navigator = { userActivation: { isActive: true } };
    readonly document = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
  }

  function install(muted = false): { page: FakeWindow; store: ProgressStore; engine: SoundEngine; contexts: FakeAudioContext[] } {
    const page = new FakeWindow();
    const store = new ProgressStore(null);
    store.update((p) => withMuted(p, muted));
    const { engine, contexts } = setUp(!muted);
    installSound({ scope: page as unknown as Window, store, engine });
    return { page, store, engine, contexts };
  }

  it('takes the saved sound setting and follows changes to it', () => {
    const { store, engine } = install(true);
    expect(engine.muted).toBe(true);
    store.update((p) => withMuted(p, false));
    expect(engine.muted).toBe(false);
  });

  it('unlocks audio on the first real interaction only', () => {
    const { page, contexts } = install();
    page.navigator.userActivation.isActive = false;
    page.dispatchEvent(new Event('keydown'));
    expect(contexts).toHaveLength(0);
    page.navigator.userActivation.isActive = true;
    page.dispatchEvent(new Event('pointerdown'));
    expect(contexts).toHaveLength(1);
  });

  it('silences the game while the tab is hidden', () => {
    vi.useFakeTimers();
    const { page, contexts } = install();
    page.dispatchEvent(new Event('pointerup'));
    const context = only(contexts);
    page.document.visibilityState = 'hidden';
    page.document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(200);
    expect(context.state).toBe('suspended');
    page.document.visibilityState = 'visible';
    page.document.dispatchEvent(new Event('visibilitychange'));
    expect(context.state).toBe('running');
  });
});
