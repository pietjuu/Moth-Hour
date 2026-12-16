import { DEFAULT_ATTACK, layerEnd, type NoiseLayer, type SoundLayer, type SoundRecipe, type ToneLayer } from './sounds';

/*
 * Builds the audio nodes for one sound. It works on any BaseAudioContext, so
 * the same code plays live through the speakers and renders offline in the
 * browser checks that measure each sound.
 */

/** A volume the exponential fades can reach (they cannot reach 0). */
const SILENT = 0.0001;
/** Seconds of white noise shared by every noise layer. */
const NOISE_SECONDS = 1;
const MIN_FREQUENCY = 20;

export interface VoiceOptions {
  /** Pitch multiplier for the whole sound. */
  readonly pitch: number;
  /** One second of white noise from `createNoiseBuffer`. */
  readonly noise: AudioBuffer;
  /** Random numbers from 0 to 1, for where in the noise each layer starts. */
  readonly random: () => number;
}

/** White noise for the noise layers, made once per audio context. */
export function createNoiseBuffer(context: BaseAudioContext, random: () => number = Math.random): AudioBuffer {
  const length = Math.round(context.sampleRate * NOISE_SECONDS);
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = random() * 2 - 1;
  }
  return buffer;
}

/** Keeps a frequency inside what the context can play. */
function audible(context: BaseAudioContext, frequency: number): number {
  return Math.min(context.sampleRate / 2 - 100, Math.max(MIN_FREQUENCY, frequency));
}

/**
 * Schedules every layer of `recipe` to start at `at` (context time, seconds)
 * and connects them to `output`. Returns the source that finishes last, so
 * the caller can tell when the whole sound is over, or null if the recipe
 * has no layers.
 */
export function scheduleSound(
  context: BaseAudioContext,
  output: AudioNode,
  recipe: SoundRecipe,
  at: number,
  options: VoiceOptions,
): AudioScheduledSourceNode | null {
  let last: AudioScheduledSourceNode | null = null;
  let lastEnd = -Infinity;
  for (const layer of recipe.layers) {
    const source = scheduleLayer(context, output, layer, at, options);
    const end = at + layerEnd(layer);
    if (end > lastEnd) {
      lastEnd = end;
      last = source;
    }
  }
  return last;
}

function scheduleLayer(context: BaseAudioContext, output: AudioNode, layer: SoundLayer, at: number, options: VoiceOptions): AudioScheduledSourceNode {
  const start = at + (layer.delay ?? 0);
  const peakAt = start + (layer.attack ?? DEFAULT_ATTACK);
  const end = at + layerEnd(layer);

  const envelope = context.createGain();
  envelope.gain.setValueAtTime(0, start);
  envelope.gain.linearRampToValueAtTime(Math.max(SILENT, layer.gain), peakAt);
  envelope.gain.exponentialRampToValueAtTime(SILENT, end);
  envelope.connect(output);

  const source = layer.kind === 'tone' ? toneSource(context, envelope, layer, start, end, options) : noiseSource(context, envelope, layer, start, end, options);
  // Disconnect when done so finished sounds can be collected.
  source.onended = () => {
    source.disconnect();
    envelope.disconnect();
  };
  return source;
}

function toneSource(
  context: BaseAudioContext,
  envelope: GainNode,
  layer: ToneLayer,
  start: number,
  end: number,
  options: VoiceOptions,
): AudioScheduledSourceNode {
  const oscillator = context.createOscillator();
  oscillator.type = layer.wave;
  const from = audible(context, layer.from * options.pitch);
  oscillator.frequency.setValueAtTime(from, start);
  if (layer.to !== undefined) {
    const to = audible(context, layer.to * options.pitch);
    oscillator.frequency.exponentialRampToValueAtTime(to, end);
  }
  if (layer.lowpass === undefined) {
    oscillator.connect(envelope);
  } else {
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(audible(context, layer.lowpass), start);
    oscillator.connect(filter);
    filter.connect(envelope);
  }
  oscillator.start(start);
  oscillator.stop(end + 0.02);
  return oscillator;
}

function noiseSource(
  context: BaseAudioContext,
  envelope: GainNode,
  layer: NoiseLayer,
  start: number,
  end: number,
  options: VoiceOptions,
): AudioScheduledSourceNode {
  const source = context.createBufferSource();
  source.buffer = options.noise;
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = layer.filter;
  filter.frequency.setValueAtTime(audible(context, layer.from * options.pitch), start);
  if (layer.to !== undefined) {
    filter.frequency.exponentialRampToValueAtTime(audible(context, layer.to * options.pitch), end);
  }
  filter.Q.setValueAtTime(layer.q ?? 1, start);
  source.connect(filter);
  filter.connect(envelope);
  // Each layer starts somewhere different in the noise, so repeats are not identical.
  source.start(start, options.random() * NOISE_SECONDS * 0.9);
  source.stop(end + 0.02);
  return source;
}
