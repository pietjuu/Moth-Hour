import { describe, expect, it } from 'vitest';
import { SoundGate } from '../src/audio/gate';

describe('sound gate', () => {
  it('skips a sound asked for again within its gap', () => {
    const gate = new SoundGate();
    expect(gate.tryStart('hit', 1000, 60, 'low')).toBe(true);
    expect(gate.tryStart('hit', 1030, 60, 'low')).toBe(false);
    expect(gate.tryStart('hit', 1060, 60, 'low')).toBe(true);
  });

  it('times each sound separately', () => {
    const gate = new SoundGate();
    expect(gate.tryStart('hit', 0, 60, 'low')).toBe(true);
    expect(gate.tryStart('shoot', 0, 60, 'low')).toBe(true);
  });

  it('does not count a skipped request as a start', () => {
    const gate = new SoundGate();
    gate.tryStart('hit', 0, 100, 'low');
    expect(gate.tryStart('hit', 60, 100, 'low')).toBe(false);
    // Measured from the start at 0, not from the request at 60.
    expect(gate.tryStart('hit', 100, 100, 'low')).toBe(true);
    expect(gate.voices).toBe(2);
  });

  it('drops low-priority sounds first when many are playing', () => {
    const gate = new SoundGate({ total: 4, normal: 3, low: 2 });
    expect(gate.tryStart('a', 0, 0, 'low')).toBe(true);
    expect(gate.tryStart('b', 0, 0, 'low')).toBe(true);
    expect(gate.tryStart('c', 0, 0, 'low')).toBe(false);
    expect(gate.tryStart('d', 0, 0, 'normal')).toBe(true);
    expect(gate.tryStart('e', 0, 0, 'normal')).toBe(false);
    expect(gate.tryStart('f', 0, 0, 'high')).toBe(true);
    expect(gate.tryStart('g', 0, 0, 'high')).toBe(false);
    expect(gate.voices).toBe(4);
  });

  it('frees a voice when a sound ends', () => {
    const gate = new SoundGate({ total: 1, normal: 1, low: 1 });
    expect(gate.tryStart('a', 0, 0, 'low')).toBe(true);
    expect(gate.tryStart('b', 0, 0, 'low')).toBe(false);
    gate.release();
    expect(gate.tryStart('b', 0, 0, 'low')).toBe(true);
  });

  it('never counts below zero', () => {
    const gate = new SoundGate();
    gate.release();
    expect(gate.voices).toBe(0);
  });
});
