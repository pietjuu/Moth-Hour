/*
 * Leaderboard rules: what a name may look like and which scores are believable.
 * The JSON schema on the route checks types and ranges; these checks need code.
 */

export const NAME_MAX_LENGTH = 16;
/** Waves are counted from 1. No one survives anywhere near this many. */
export const MAX_WAVE = 999;
/**
 * The most a single wave can be worth, wave bonus included, with a wide margin.
 * It only rules out made-up scores such as a million points at wave 2.
 */
export const MAX_POINTS_PER_WAVE = 25_000;
export const MAX_SCORE = MAX_WAVE * MAX_POINTS_PER_WAVE;
/** Entries returned by GET /api/scores. */
export const TOP_COUNT = 20;

export interface ScoreInput {
  readonly name: string;
  readonly score: number;
  readonly wave: number;
}

export type ScoreCheck = { readonly ok: true; readonly value: ScoreInput } | { readonly ok: false; readonly message: string };

// Control characters, zero-width spaces, direction overrides and byte order marks.
// Joiners and variation selectors stay, so emoji sequences survive.
const INVISIBLE = /[\p{Cc}​‎‏‪-‮⁠⁦-⁩﻿]/gu;

/** Removes invisible and control characters, folds runs of whitespace into one space and trims. */
export function cleanName(raw: string): string {
  return raw.normalize('NFC').replace(INVISIBLE, '').replace(/\s+/gu, ' ').trim();
}

/** Length in characters as a player counts them (code points, not UTF-16 units). */
export function nameLength(name: string): number {
  return [...name].length;
}

/** Cleans the name and checks the score against the wave reached. Types and ranges are checked earlier. */
export function checkScore(input: ScoreInput): ScoreCheck {
  const name = cleanName(input.name);
  const length = nameLength(name);
  if (length < 1 || length > NAME_MAX_LENGTH) {
    return { ok: false, message: `name must be 1 to ${NAME_MAX_LENGTH} characters` };
  }
  if (input.score > input.wave * MAX_POINTS_PER_WAVE) {
    return { ok: false, message: `a score of ${input.score} is not possible by wave ${input.wave}` };
  }
  return { ok: true, value: { name, score: input.score, wave: input.wave } };
}

/** JSON schema for POST /api/scores. Unknown fields and strings for numbers are rejected. */
export const scoreBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'score', 'wave'],
  properties: {
    // Generous here: the cleaned name is checked against NAME_MAX_LENGTH afterwards.
    name: { type: 'string', minLength: 1, maxLength: 64 },
    score: { type: 'integer', minimum: 0, maximum: MAX_SCORE },
    wave: { type: 'integer', minimum: 1, maximum: MAX_WAVE },
  },
} as const;
