/*
 * Just enough of the Web Audio API to watch the sound engine work in Node:
 * nodes record what they are connected to and when they start, and the test
 * decides when sounds end and how the context changes state.
 */

type Listener = () => void;

export class FakeParam {
  value: number;
  readonly calls: string[] = [];

  constructor(value: number) {
    this.value = value;
  }

  setValueAtTime(value: number, time: number): this {
    this.calls.push(`set ${value} @${time}`);
    this.value = value;
    return this;
  }

  linearRampToValueAtTime(value: number, time: number): this {
    this.calls.push(`linear ${value} @${time}`);
    this.value = value;
    return this;
  }

  exponentialRampToValueAtTime(value: number, time: number): this {
    if (value <= 0) {
      throw new RangeError('exponential ramps cannot reach 0');
    }
    this.calls.push(`exponential ${value} @${time}`);
    this.value = value;
    return this;
  }

  cancelScheduledValues(time: number): this {
    this.calls.push(`cancel @${time}`);
    return this;
  }
}

export class FakeNode {
  readonly kind: string;
  readonly outputs: FakeNode[] = [];

  constructor(kind: string) {
    this.kind = kind;
  }

  connect(target: FakeNode): FakeNode {
    this.outputs.push(target);
    return target;
  }

  disconnect(): void {
    this.outputs.length = 0;
  }
}

export class FakeSource extends FakeNode {
  readonly frequency = new FakeParam(440);
  type = 'sine';
  buffer: unknown = null;
  loop = false;
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  onended: Listener | null = null;
  readonly #ended: Listener[] = [];

  start(time = 0): void {
    this.startedAt = time;
  }

  stop(time = 0): void {
    this.stoppedAt = time;
  }

  addEventListener(type: string, listener: Listener): void {
    if (type === 'ended') {
      this.#ended.push(listener);
    }
  }

  finish(): void {
    this.onended?.();
    for (const listener of this.#ended.splice(0)) {
      listener();
    }
  }
}

export class FakeAudioContext {
  state: 'suspended' | 'running' | 'closed' = 'running';
  currentTime = 0;
  readonly sampleRate = 48_000;
  readonly destination = new FakeNode('destination');
  readonly sources: FakeSource[] = [];
  readonly gains: { node: FakeNode; gain: FakeParam }[] = [];
  resumes = 0;
  suspends = 0;
  readonly #stateListeners: Listener[] = [];

  createDynamicsCompressor(): FakeNode & Record<'threshold' | 'knee' | 'ratio' | 'attack' | 'release', FakeParam> {
    return Object.assign(new FakeNode('compressor'), {
      threshold: new FakeParam(-24),
      knee: new FakeParam(30),
      ratio: new FakeParam(12),
      attack: new FakeParam(0.003),
      release: new FakeParam(0.25),
    });
  }

  createGain(): FakeNode & { gain: FakeParam } {
    const node = Object.assign(new FakeNode('gain'), { gain: new FakeParam(1) });
    this.gains.push({ node, gain: node.gain });
    return node;
  }

  createBiquadFilter(): FakeNode & { type: string; frequency: FakeParam; Q: FakeParam } {
    return Object.assign(new FakeNode('filter'), { type: 'lowpass', frequency: new FakeParam(350), Q: new FakeParam(1) });
  }

  createOscillator(): FakeSource {
    const source = new FakeSource('oscillator');
    this.sources.push(source);
    return source;
  }

  createBufferSource(): FakeSource {
    const source = new FakeSource('buffer');
    this.sources.push(source);
    return source;
  }

  createBuffer(_channels: number, length: number, sampleRate: number): { length: number; sampleRate: number; getChannelData: () => Float32Array } {
    const data = new Float32Array(length);
    return { length, sampleRate, getChannelData: () => data };
  }

  resume(): Promise<void> {
    this.resumes++;
    this.setState('running');
    return Promise.resolve();
  }

  suspend(): Promise<void> {
    this.suspends++;
    this.setState('suspended');
    return Promise.resolve();
  }

  addEventListener(type: string, listener: Listener): void {
    if (type === 'statechange') {
      this.#stateListeners.push(listener);
    }
  }

  setState(state: FakeAudioContext['state']): void {
    if (state === this.state) {
      return;
    }
    this.state = state;
    for (const listener of this.#stateListeners) {
      listener();
    }
  }

  /** Ends every sound scheduled so far. */
  finishAll(): void {
    for (const source of this.sources) {
      source.finish();
    }
  }

  /** The master volume: the gain node wired to the compressor. */
  get master(): FakeParam {
    const master = this.gains.find((entry) => entry.node.outputs.some((output) => output.kind === 'compressor'));
    if (master === undefined) {
      throw new Error('No master gain');
    }
    return master.gain;
  }
}
