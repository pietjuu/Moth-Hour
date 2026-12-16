import * as Phaser from 'phaser';
import { cuesForEvents } from '../audio/cues';
import { sfx, toggleMuted } from '../audio/sfx';
import { BenchCrowd, benchData } from '../bench';
import { hasWon, isEndlessUnlocked, isNightUnlocked, progressStore, recordEndless, recordNight } from '../progress';
import { GAME_DATA } from '../sim/data';
import { cellsInRadius } from '../sim/light';
import { Simulation, type SimMode } from '../sim/simulation';
import type { NightDef, PlaceResult, SimEvent } from '../sim/types';
import { lossTip } from '../tips';
import { Tutorial, type HintTarget } from '../tutorial';
import { spriteKey } from '../ui/art';
import { BenchMeter } from '../ui/BenchMeter';
import { BoardView, DEPTH } from '../ui/BoardView';
import { CardTray, REMOVE_TOOL } from '../ui/CardTray';
import { Effects } from '../ui/Effects';
import { HintPanel, type HintPoint } from '../ui/HintPanel';
import { isLetter, onKeyDown } from '../ui/keys';
import { Hud } from '../ui/Hud';
import { COLORS, CSS_COLORS, FONT_SANS, GAME_WIDTH, HUD_HEIGHT, TRAY_TOP, type CellRef } from '../ui/layout';
import type { PauseSceneData } from './PauseScene';
import type { ResultSceneData } from './ResultScene';

export type GameSceneData =
  | { readonly mode: 'night'; readonly night: number }
  | { readonly mode: 'endless'; readonly seed?: number }
  /** The performance check (?bench): a crowd of pests that never thins out. */
  | { readonly mode: 'bench' };

/** A night or an endless run: the games that end with a result. */
export type PlayData = Exclude<GameSceneData, { readonly mode: 'bench' }>;

/** At most this many simulation ticks per frame; a longer stall is dropped rather than fast-forwarded. */
const MAX_TICKS_PER_FRAME = 8;
/** How long the finished board stays in view before the result card. */
const RESULT_DELAY_MS = 1400;

const PLACE_MESSAGES: Record<Exclude<PlaceResult, 'ok'>, string> = {
  'no-ink': 'Not enough Ink',
  cooldown: 'Still cooling down',
  occupied: 'That cell is taken',
  locked: 'Not available yet',
  'out-of-bounds': 'Place it on the floor',
  over: 'The night is over',
};

/** The board: runs the simulation at a fixed rate and turns input into actions. */
export class GameScene extends Phaser.Scene {
  #sim!: Simulation;
  #night: NightDef | null = null;
  #board!: BoardView;
  #hud!: Hud;
  #tray!: CardTray;
  #preview!: Phaser.GameObjects.Graphics;
  #ghost!: Phaser.GameObjects.Image;
  #toast!: Phaser.GameObjects.Text;
  #refund!: Phaser.GameObjects.Text;
  #effects!: Effects;
  #tutorial: Tutorial | null = null;
  #hints: HintPanel | null = null;
  #accumulator = 0;
  /** Game time in ms. It only runs while this scene updates, so animations freeze with the simulation. */
  #clock = 0;
  /** Set once the night is over; input is ignored from then on. */
  #finished = false;
  /** Cell under the pointer or the keyboard cursor. */
  #focus: CellRef | null = null;
  #keyboardCursor = false;
  /** Defenders placed this night, by type, for the advice after a loss. */
  readonly #placed = new Map<string, number>();
  #data!: GameSceneData;
  /** Only in the benchmark. */
  #bench: BenchCrowd | null = null;
  #meter: BenchMeter | null = null;

  constructor() {
    super('Game');
  }

  /** The running simulation (read by the dev console hook and the benchmark readout). */
  get simulation(): Simulation {
    return this.#sim;
  }

  init(data: GameSceneData): void {
    this.#data = data.mode === 'night' || data.mode === 'endless' || data.mode === 'bench' ? data : { mode: 'night', night: 1 };
    this.#accumulator = 0;
    this.#clock = 0;
    this.#finished = false;
    this.#focus = null;
    this.#keyboardCursor = false;
    this.#placed.clear();
  }

  create(): void {
    const mode = this.#modeFor(this.#data);
    this.#night = mode.kind === 'night' ? mode.night : null;
    if (this.#data.mode === 'bench') {
      this.#sim = new Simulation({ mode, seed: 1, data: benchData(GAME_DATA) });
      this.#bench = new BenchCrowd();
      this.#bench.setUp(this.#sim);
    } else {
      this.#sim = new Simulation({ mode, ...(this.#data.mode === 'endless' && this.#data.seed !== undefined ? { seed: this.#data.seed } : {}) });
      this.#bench = null;
    }
    const sim = this.#sim;
    const progress = progressStore().value;

    this.#board = new BoardView(this, sim);
    this.#preview = this.add.graphics().setDepth(DEPTH.preview);
    this.#ghost = this.add.image(0, 0, spriteKey(sim.roster[0] ?? 'inkwell')).setAlpha(0.55).setVisible(false).setDepth(DEPTH.effects);
    this.#hud = new Hud(this, sim, this.#board.geometry, {
      title: this.#title(),
      onPause: () => this.#pause(),
      onToggleSound: () => this.#toggleSound(),
      muted: progress.muted,
      showScore: mode.kind === 'endless',
    });
    this.#tray = new CardTray(this, sim, (id) => this.#select(id));
    this.#effects = new Effects(this, this.#board, this.#hud, sim, { showPoints: mode.kind === 'endless' });
    this.#refund = this.add
      .text(0, 0, '', { fontFamily: FONT_SANS, fontSize: '20px', color: CSS_COLORS.amberLight, fontStyle: 'bold', stroke: '#060a16', strokeThickness: 4 })
      .setOrigin(0.5, 1)
      .setDepth(DEPTH.effects + 4)
      .setVisible(false);
    this.#toast = this.add
      .text(GAME_WIDTH / 2, TRAY_TOP - 70, '', { fontFamily: FONT_SANS, fontSize: '22px', color: CSS_COLORS.paper, backgroundColor: '#0b1226cc', padding: { x: 14, y: 8 } })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay)
      .setAlpha(0);

    // Night 1 explains itself until it has been won once.
    const geo = this.#board.geometry;
    if (this.#night?.id === 1 && !hasWon(progress, 1)) {
      this.#tutorial = new Tutorial();
      this.#hints = new HintPanel(this, geo.y + geo.cell * 3.6);
    } else {
      this.#tutorial = null;
      this.#hints = null;
    }

    this.#meter = this.#bench === null ? null : new BenchMeter(this);
    this.#bindInput();
    this.#tray.update();
    this.#hud.update(sim);

    // Leaving the tab pauses the night; coming back from the pause menu refreshes the sound icon.
    const onHidden = (): void => this.#pause();
    this.game.events.on(Phaser.Core.Events.HIDDEN, onHidden);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.game.events.off(Phaser.Core.Events.HIDDEN, onHidden));
    this.events.on(Phaser.Scenes.Events.RESUME, () => this.#hud.setMuted(progressStore().value.muted));
  }

  override update(_time: number, delta: number): void {
    const frameDelta = Math.min(delta, 250);
    this.#clock += frameDelta;
    const sim = this.#sim;
    this.#bench?.keepBusy(sim);
    if (sim.status === 'running') {
      const step = 1000 / sim.tps;
      this.#accumulator += frameDelta;
      let ticks = 0;
      while (this.#accumulator >= step && ticks < MAX_TICKS_PER_FRAME) {
        sim.step();
        this.#accumulator -= step;
        ticks++;
        this.#handleEvents(sim.drainEvents());
        if (sim.status !== 'running') {
          break;
        }
      }
      if (ticks === MAX_TICKS_PER_FRAME) {
        this.#accumulator = 0;
      }
    }
    // Anything that happened outside a tick (the dev console hook) still gets shown.
    this.#handleEvents(sim.drainEvents());
    const alpha = sim.status === 'running' ? Math.min(1, this.#accumulator / (1000 / sim.tps)) : 1;
    this.#board.render(alpha, this.#clock);
    this.#effects.update(frameDelta);
    this.#hud.update(sim);
    this.#tray.update();
    this.#drawPreview();
    this.#meter?.setPests(sim.pests.length);
    if (this.#tutorial !== null && this.#hints !== null) {
      const hint = this.#tutorial.update(sim);
      const geo = this.#board.geometry;
      const focus = this.#focus;
      const aimedUnder = focus !== null && this.#tray.selected !== null && this.#hints.overlaps(geo.y + focus.row * geo.cell, geo.y + (focus.row + 1) * geo.cell);
      this.#hints.update(hint, hint === null ? null : this.#hintPoint(hint.target), this.#clock, aimedUnder);
    }
  }

  // ------------------------------------------------------------ setup

  #modeFor(data: GameSceneData): SimMode {
    if (data.mode === 'endless') {
      return { kind: 'endless' };
    }
    if (data.mode === 'bench') {
      return { kind: 'sandbox' };
    }
    const night = GAME_DATA.nights.find((entry) => entry.id === data.night) ?? GAME_DATA.nights[0];
    if (night === undefined) {
      throw new Error('No nights defined');
    }
    return { kind: 'night', night };
  }

  #title(): string {
    if (this.#data.mode === 'bench') {
      return 'Benchmark';
    }
    return this.#night === null ? 'Endless night' : `Night ${this.#night.id} · ${this.#night.title}`;
  }

  #bindInput(): void {
    this.input.mouse?.disableContextMenu();
    this.input.on(Phaser.Input.Events.POINTER_MOVE, (pointer: Phaser.Input.Pointer) => {
      this.#keyboardCursor = false;
      this.#focus = this.#board.geometry.cellAt(pointer.x, pointer.y);
    });
    this.input.on(Phaser.Input.Events.POINTER_DOWN, (pointer: Phaser.Input.Pointer) => {
      if (this.#finished) {
        return;
      }
      const cell = this.#board.geometry.cellAt(pointer.x, pointer.y);
      this.#keyboardCursor = false;
      this.#focus = cell;
      if (cell === null) {
        return;
      }
      if (pointer.rightButtonDown()) {
        this.#removeAt(cell);
        return;
      }
      this.#actAt(cell);
    });
    this.input.on(Phaser.Input.Events.GAME_OUT, () => {
      if (!this.#keyboardCursor) {
        this.#focus = null;
      }
    });
    onKeyDown(this, (event) => {
      if (event.repeat && !event.key.startsWith('Arrow')) {
        return;
      }
      this.#onKey(event);
    });
  }

  #onKey(event: KeyboardEvent): void {
    const key = event.key;
    if (isLetter(event, 'p')) {
      this.#pause();
      return;
    }
    if (isLetter(event, 'm')) {
      this.#toggleSound();
      return;
    }
    if (this.#finished) {
      return;
    }
    if (key === 'Escape') {
      if (this.#tray.selected === null) {
        this.#pause();
      } else {
        this.#select(null);
      }
      return;
    }
    if (key >= '1' && key <= '9') {
      const id = this.#tray.idAt(Number(key) - 1);
      if (id !== null) {
        this.#select(id);
      }
      return;
    }
    if (isLetter(event, 'r') || key === 'Delete' || key === 'Backspace') {
      this.#select(REMOVE_TOOL);
      return;
    }
    const moves: Record<string, readonly [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const move = moves[key];
    if (move !== undefined) {
      event.preventDefault();
      const geo = this.#board.geometry;
      const from = this.#focus ?? { col: Math.floor(geo.cols / 2), row: geo.rows - 2 };
      this.#focus = this.#keyboardCursor
        ? { col: Phaser.Math.Clamp(from.col + move[0], 0, geo.cols - 1), row: Phaser.Math.Clamp(from.row + move[1], 0, geo.rows - 1) }
        : from;
      this.#keyboardCursor = true;
      return;
    }
    if ((key === 'Enter' || key === ' ') && this.#focus !== null) {
      event.preventDefault();
      this.#keyboardCursor = true;
      this.#actAt(this.#focus);
    }
  }

  // ------------------------------------------------------------ actions

  #select(id: string | null): void {
    if (this.#finished) {
      return;
    }
    const next = id !== null && this.#tray.selected === id ? null : id;
    if (next !== null && next !== REMOVE_TOOL && this.#sim.isLocked(next)) {
      this.#refuse(PLACE_MESSAGES.locked);
      return;
    }
    if (next !== this.#tray.selected) {
      sfx().play(next === null ? 'cancel' : 'select');
    }
    this.#tray.select(next);
    if (next !== null && next !== REMOVE_TOOL) {
      this.#ghost.setTexture(spriteKey(next));
    }
  }

  #actAt(cell: CellRef): void {
    const selected = this.#tray.selected;
    if (selected === null) {
      return;
    }
    if (selected === REMOVE_TOOL) {
      this.#removeAt(cell);
      return;
    }
    const result = this.#sim.place(selected, cell.col, cell.row);
    if (result === 'ok') {
      this.#tray.select(null);
      this.#handleEvents(this.#sim.drainEvents());
    } else {
      this.#refuse(PLACE_MESSAGES[result]);
    }
  }

  #removeAt(cell: CellRef): void {
    const refund = this.#sim.remove(cell.col, cell.row);
    if (refund === null) {
      if (this.#tray.selected === REMOVE_TOOL) {
        this.#refuse('Nothing to remove there');
      }
      return;
    }
    this.#tray.select(null);
    this.#handleEvents(this.#sim.drainEvents());
  }

  /** Says why an action did not happen, with a buzz. */
  #refuse(message: string): void {
    sfx().play('denied');
    this.tweens.killTweensOf(this.#toast);
    this.#toast.setText(message).setAlpha(1);
    this.tweens.add({ targets: this.#toast, alpha: 0, delay: 1100, duration: 400 });
  }

  #pause(): void {
    if (this.#finished || !this.scene.isActive()) {
      return;
    }
    const data: PauseSceneData = { game: this.#data, title: this.#title() };
    sfx().play('click');
    this.scene.launch('Pause', data);
    this.scene.pause();
  }

  #toggleSound(): void {
    this.#hud.setMuted(toggleMuted());
  }

  // ------------------------------------------------------------ events

  #handleEvents(events: readonly SimEvent[]): void {
    if (events.length === 0) {
      return;
    }
    sfx().playCues(cuesForEvents(events));
    for (const event of events) {
      this.#effects.handle(event);
      if (event.type === 'placed') {
        const id = event.defender.def.id;
        this.#placed.set(id, (this.#placed.get(id) ?? 0) + 1);
      } else if (event.type === 'unlocked') {
        const card = this.#tray.cardPosition(event.defenderId);
        if (card !== null) {
          this.#effects.sparkle(card.x, card.y);
        }
      } else if (event.type === 'won' || event.type === 'lost') {
        if (this.#bench === null) {
          this.#finish(event.type === 'won');
        } else {
          // The benchmark keeps going; it only ends if a burst eats every Page in one frame.
          this.scene.restart(this.#data);
        }
      }
    }
  }

  /** Saves the result straight away, then shows the result card once the last effects have played. */
  #finish(won: boolean): void {
    const game = this.#data;
    if (this.#finished || game.mode === 'bench') {
      return;
    }
    this.#finished = true;
    this.#tray.select(null);
    const sim = this.#sim;
    const night = this.#night;
    const store = progressStore();
    const before = store.value;
    const endlessNight = GAME_DATA.endless.unlockAfterNight;
    let unlockedNight: number | null = null;
    if (night !== null) {
      const after = store.update((p) => recordNight(p, night.id, won, sim.pages));
      const next = night.id + 1;
      if (next <= GAME_DATA.nights.length && !isNightUnlocked(before, next) && isNightUnlocked(after, next)) {
        unlockedNight = next;
      }
    } else {
      store.update((p) => recordEndless(p, sim.score, sim.waves.waveNumber));
    }
    const result: ResultSceneData = {
      game,
      won,
      title: this.#title(),
      pages: sim.pages,
      totalPages: sim.data.balance.pages,
      wave: sim.waves.waveNumber,
      totalWaves: sim.waves.total,
      score: sim.score,
      defeated: sim.stats.pestsDefeated,
      inkEarned: sim.stats.inkEarned,
      unlockedNight,
      endlessUnlocked: !isEndlessUnlocked(before, endlessNight) && isEndlessUnlocked(store.value, endlessNight),
      // Endless runs always end in a loss; the advice is for nights.
      tip: won || night === null ? null : lossTip({ placed: this.#placed, roster: sim.roster, night, data: sim.data }),
      newBest: night === null && sim.score > before.endless.bestScore,
    };
    this.time.delayedCall(RESULT_DELAY_MS, () => {
      this.scene.launch('Result', result);
      this.scene.pause();
    });
  }

  // ------------------------------------------------------------ hints

  #hintPoint(target: HintTarget | null): HintPoint | null {
    if (target === null) {
      return null;
    }
    const geo = this.#board.geometry;
    switch (target.kind) {
      case 'card': {
        const card = this.#tray.cardPosition(target.id);
        return card === null ? null : { x: card.x, y: card.y - 52, pointDown: true };
      }
      case 'slot':
        return { x: geo.colX(target.col), y: geo.y - 2, pointDown: false };
      case 'pages': {
        const page = this.#hud.nextPagePosition(this.#sim.pages);
        return { x: page.x, y: page.y - 16, pointDown: true };
      }
    }
  }

  // ------------------------------------------------------------ preview

  #drawPreview(): void {
    const g = this.#preview;
    g.clear();
    this.#ghost.setVisible(false);
    this.#refund.setVisible(false);
    const cell = this.#focus;
    const geo = this.#board.geometry;
    if (cell === null || this.#finished) {
      return;
    }
    const x = geo.x + cell.col * geo.cell;
    const y = geo.y + cell.row * geo.cell;
    const selected = this.#tray.selected;

    if (selected === REMOVE_TOOL) {
      const defender = this.#sim.defenderAt(cell.col, cell.row);
      g.lineStyle(4, defender === null ? COLORS.navyLight : COLORS.danger, 0.9);
      g.strokeRect(x + 2, y + 2, geo.cell - 4, geo.cell - 4);
      if (defender !== null) {
        // Removing refunds half the cost: show how much.
        this.#refund
          .setText(`+${this.#sim.refundFor(defender)}`)
          .setPosition(x + geo.cell / 2, Math.max(HUD_HEIGHT + 24, y + 4))
          .setVisible(true);
      }
      return;
    }
    if (selected === null) {
      if (this.#keyboardCursor) {
        g.lineStyle(3, COLORS.cream, 0.7);
        g.strokeRect(x + 2, y + 2, geo.cell - 4, geo.cell - 4);
      }
      return;
    }
    const def = this.#sim.data.defenderById.get(selected);
    if (def === undefined) {
      return;
    }
    const ok = this.#sim.canPlace(selected, cell.col, cell.row) === 'ok';
    if (def.light) {
      g.fillStyle(COLORS.amber, 0.2);
      for (const lit of cellsInRadius(cell.col, cell.row, def.light.radius, geo.cols, geo.rows)) {
        g.fillRect(geo.x + lit.col * geo.cell + 3, geo.y + lit.row * geo.cell + 3, geo.cell - 6, geo.cell - 6);
      }
    }
    if (def.gust) {
      g.lineStyle(2, COLORS.inkLight, 0.7);
      for (const reach of cellsInRadius(cell.col, cell.row, def.gust.radius, geo.cols, geo.rows)) {
        g.strokeRect(geo.x + reach.col * geo.cell + 6, geo.y + reach.row * geo.cell + 6, geo.cell - 12, geo.cell - 12);
      }
    }
    if (def.shoot) {
      g.fillStyle(COLORS.danger, 0.1);
      g.fillRect(x + geo.cell * 0.4, geo.y, geo.cell * 0.2, cell.row * geo.cell + geo.cell / 2);
    }
    if (def.melee && cell.row > 0) {
      g.lineStyle(3, COLORS.danger, 0.6);
      g.strokeRect(x + 6, y - geo.cell + 6, geo.cell - 12, geo.cell - 12);
    }
    g.lineStyle(4, ok ? COLORS.good : COLORS.danger, 0.9);
    g.strokeRect(x + 2, y + 2, geo.cell - 4, geo.cell - 4);
    this.#ghost.setPosition(geo.colX(cell.col), geo.rowY(cell.row + 0.5)).setVisible(true);
    if (ok) {
      this.#ghost.clearTint();
    } else {
      this.#ghost.setTint(0xff8a7a);
    }
  }
}
