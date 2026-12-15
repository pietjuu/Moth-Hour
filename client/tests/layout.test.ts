import { describe, expect, it } from 'vitest';
import { GAME_HEIGHT, GAME_WIDTH } from '../src/ui/layout';

describe('layout', () => {
  it('uses the 720 x 960 portrait canvas', () => {
    expect(GAME_WIDTH).toBe(720);
    expect(GAME_HEIGHT).toBe(960);
    expect(GAME_HEIGHT).toBeGreaterThan(GAME_WIDTH);
  });
});
