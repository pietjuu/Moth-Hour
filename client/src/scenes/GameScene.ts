import * as Phaser from 'phaser';
import { GAME_DATA } from '../sim/data';
import { cellsInRadius } from '../sim/light';
import { Simulation, type SimMode } from '../sim/simulation';
import type { PlaceResult, SimEvent } from '../sim/types';
import { spriteKey } from '../ui/art';
import { BoardView, DEPTH } from '../ui/BoardView';
import { CardTray, REMOVE_TOOL } from '../ui/CardTray';
import { Effects } from '../ui/Effects';
import { Hud } from '../ui/Hud';
import { COLORS, CSS_COLORS, FONT_SANS, FONT_SERIF, GAME_HEIGHT, GAME_WIDTH, TRAY_TOP, type CellRef } from '../ui/layout';

export type GameSceneData = { readonly mode: 'night'; readonly night: number } | { readonly mode: 'endless'; readonly seed?: number };

/** At most this many simulation ticks per frame; a longer stall is dropped rather than fast-forwarded. */
const MAX_TICKS_PER_FRAME = 8;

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
  #board!: BoardView;
  #hud!: Hud;
  #tray!: CardTray;
  #preview!: Phaser.GameObjects.Graphics;
  #ghost!: Phaser.GameObjects.Image;
  #toast!: Phaser.GameObjects.Text;
  #hint!: Phaser.GameObjects.Text;
  #effects!: Effects;
  #overlay: Phaser.GameObjects.Container | null = null;
  #accumulator = 0;
  /** Game time in ms: it stops while paused, so animations freeze with the simulation. */
  #clock = 0;
  #paused = false;
  #muted = false;
  /** Cell under the pointer or the keyboard cursor. */
  #focus: CellRef | null = null;
  #keyboardCursor = false;
  #data!: GameSceneData;

  constructor() {
    super('Game');
  }

  /** The running simulation (read by the dev console hook and the benchmark readout). */
  get simulation(): Simulation {
    return this.#sim;
  }

  init(data: GameSceneData): void {
    this.#data = data.mode === 'night' || data.mode === 'endless' ? data : { mode: 'night', night: 1 };
    this.#accumulator = 0;
    this.#clock = 0;
    this.#paused = false;
    this.#overlay = null;
    this.#focus = null;
    this.#keyboardCursor = false;
  }

  create(): void {
    const mode = this.#modeFor(this.#data);
    this.#sim = new Simulation({ mode, ...(this.#data.mode === 'endless' && this.#data.seed !== undefined ? { seed: this.#data.seed } : {}) });
    const sim = this.#sim;

    this.#board = new BoardView(this, sim);
    this.#preview = this.add.graphics().setDepth(DEPTH.preview);
    this.#ghost = this.add.image(0, 0, spriteKey(sim.roster[0] ?? 'inkwell')).setAlpha(0.55).setVisible(false).setDepth(DEPTH.effects);
    this.#hud = new Hud(this, sim, this.#board.geometry, {
      title: mode.kind === 'night' ? `Night ${mode.night.id} · ${mode.night.title}` : 'Endless night',
      onPause: () => this.#togglePause(),
      onToggleSound: () => this.#toggleSound(),
      muted: this.#muted,
    });
    this.#tray = new CardTray(this, sim, (id) => this.#select(id));
    this.#effects = new Effects(this, this.#board, this.#hud, sim, { showPoints: mode.kind === 'endless' });
    this.#hint = this.add
      .text(0, 0, '', { fontFamily: FONT_SANS, fontSize: '20px', color: CSS_COLORS.amberLight, fontStyle: 'bold', stroke: '#060a16', strokeThickness: 4 })
      .setOrigin(0.5, 1)
      .setDepth(DEPTH.effects + 4)
      .setVisible(false);
    this.#toast = this.add
      .text(GAME_WIDTH / 2, TRAY_TOP - 70, '', { fontFamily: FONT_SANS, fontSize: '22px', color: CSS_COLORS.paper, backgroundColor: '#0b1226cc', padding: { x: 14, y: 8 } })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay)
      .setAlpha(0);

    this.#bindInput();
    this.#tray.update();
    this.#hud.update(sim);
  }

  override update(_time: number, delta: number): void {
    const frameDelta = this.#paused ? 0 : Math.min(delta, 250);
    this.#clock += frameDelta;
    if (!this.#paused && this.#sim.status === 'running') {
      const step = 1000 / this.#sim.tps;
      this.#accumulator += frameDelta;
      let ticks = 0;
      while (this.#accumulator >= step && ticks < MAX_TICKS_PER_FRAME) {
        this.#sim.step();
        this.#accumulator -= step;
        ticks++;
        this.#handleEvents(this.#sim.drainEvents());
        if (this.#sim.status !== 'running') {
          break;
        }
      }
      if (ticks === MAX_TICKS_PER_FRAME) {
        this.#accumulator = 0;
      }
    }
    const alpha = this.#paused || this.#sim.status !== 'running' ? 1 : Math.min(1, this.#accumulator / (1000 / this.#sim.tps));
    this.#board.render(alpha, this.#clock);
    this.#effects.update(frameDelta);
    this.#hud.update(this.#sim);
    this.#tray.update();
    this.#drawPreview();
  }

  // ------------------------------------------------------------ setup

  #modeFor(data: GameSceneData): SimMode {
    if (data.mode === 'endless') {
      return { kind: 'endless' };
    }
    const night = GAME_DATA.nights.find((entry) => entry.id === data.night) ?? GAME_DATA.nights[0];
    if (night === undefined) {
      throw new Error('No nights defined');
    }
    return { kind: 'night', night };
  }

  #bindInput(): void {
    this.input.mouse?.disableContextMenu();
    this.input.on(Phaser.Input.Events.POINTER_MOVE, (pointer: Phaser.Input.Pointer) => {
      this.#keyboardCursor = false;
      this.#focus = this.#board.geometry.cellAt(pointer.x, pointer.y);
    });
    this.input.on(Phaser.Input.Events.POINTER_DOWN, (pointer: Phaser.Input.Pointer) => {
      if (this.#paused || this.#overlay !== null) {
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

    const keyboard = this.input.keyboard;
    if (keyboard === null) {
      return;
    }
    keyboard.on('keydown', (event: KeyboardEvent) => {
      if (event.repeat && !event.key.startsWith('Arrow')) {
        return;
      }
      this.#onKey(event);
    });
  }

  #onKey(event: KeyboardEvent): void {
    const key = event.key;
    if (key === 'p' || key === 'P') {
      this.#togglePause();
      return;
    }
    if (key === 'm' || key === 'M') {
      this.#toggleSound();
      return;
    }
    if (key === 'Escape') {
      if (this.#paused) {
        this.#togglePause();
      } else {
        this.#select(null);
      }
      return;
    }
    if (this.#paused || this.#overlay !== null) {
      return;
    }
    if (key >= '1' && key <= '9') {
      const id = this.#tray.idAt(Number(key) - 1);
      if (id !== null) {
        this.#select(id);
      }
      return;
    }
    if (key === 'r' || key === 'R' || key === 'Delete' || key === 'Backspace') {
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
    const next = id !== null && this.#tray.selected === id ? null : id;
    if (next !== null && next !== REMOVE_TOOL && this.#sim.isLocked(next)) {
      this.#showToast(PLACE_MESSAGES.locked);
      return;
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
      this.#showToast(PLACE_MESSAGES[result]);
    }
  }

  #removeAt(cell: CellRef): void {
    const refund = this.#sim.remove(cell.col, cell.row);
    if (refund === null) {
      if (this.#tray.selected === REMOVE_TOOL) {
        this.#showToast('Nothing to remove there');
      }
      return;
    }
    this.#tray.select(null);
    this.#handleEvents(this.#sim.drainEvents());
  }

  #showToast(message: string): void {
    this.tweens.killTweensOf(this.#toast);
    this.#toast.setText(message).setAlpha(1);
    this.tweens.add({ targets: this.#toast, alpha: 0, delay: 1100, duration: 400 });
  }

  #togglePause(): void {
    if (this.#sim.status !== 'running') {
      return;
    }
    this.#paused = !this.#paused;
    if (this.#paused) {
      this.tweens.pauseAll();
      this.#overlay = this.#showOverlay('Paused', 'Press P or tap Resume to continue.', [['Resume', () => this.#togglePause()], ['Restart', () => this.scene.restart(this.#data)]]);
    } else {
      this.tweens.resumeAll();
      this.#overlay?.destroy();
      this.#overlay = null;
    }
  }

  #toggleSound(): void {
    this.#muted = !this.#muted;
    this.#hud.setMuted(this.#muted);
  }

  // ------------------------------------------------------------ events

  #handleEvents(events: readonly SimEvent[]): void {
    for (const event of events) {
      this.#effects.handle(event);
      if (event.type === 'won') {
        this.#showEnd(true);
      } else if (event.type === 'lost') {
        this.#showEnd(false);
      }
    }
  }

  #showEnd(won: boolean): void {
    this.#tray.select(null);
    const sim = this.#sim;
    const detail = won
      ? `The books are safe. Pages kept: ${sim.pages} of ${sim.data.balance.pages}.`
      : `The pests ate the last Page. Pests defeated: ${sim.stats.pestsDefeated}.`;
    this.#overlay = this.#showOverlay(won ? 'Dawn breaks' : 'The book is lost', detail, [['Play again', () => this.scene.restart(this.#data)]]);
  }

  #showOverlay(title: string, detail: string, buttons: readonly (readonly [string, () => void])[]): Phaser.GameObjects.Container {
    const container = this.add.container(0, 0).setDepth(DEPTH.overlay);
    const shade = this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, COLORS.night, 0.72).setOrigin(0, 0).setInteractive();
    const heading = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT / 2 - 90, title, { fontFamily: FONT_SERIF, fontSize: '54px', color: CSS_COLORS.cream, fontStyle: 'bold' })
      .setOrigin(0.5);
    const body = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT / 2 - 20, detail, { fontFamily: FONT_SANS, fontSize: '22px', color: CSS_COLORS.amberLight, align: 'center', wordWrap: { width: 560 } })
      .setOrigin(0.5);
    container.add([shade, heading, body]);
    buttons.forEach(([label, action], index) => {
      const y = GAME_HEIGHT / 2 + 70 + index * 76;
      const button = this.add.rectangle(GAME_WIDTH / 2, y, 280, 60, COLORS.ink).setStrokeStyle(3, COLORS.amber).setInteractive({ useHandCursor: true });
      const text = this.add.text(GAME_WIDTH / 2, y, label, { fontFamily: FONT_SANS, fontSize: '26px', color: CSS_COLORS.paper, fontStyle: 'bold' }).setOrigin(0.5);
      button.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
        // Keep the click from also reaching the board underneath.
        event.stopPropagation();
        action();
      });
      container.add([button, text]);
    });
    return container;
  }

  // ------------------------------------------------------------ preview

  #drawPreview(): void {
    const g = this.#preview;
    g.clear();
    this.#ghost.setVisible(false);
    this.#hint.setVisible(false);
    const cell = this.#focus;
    const geo = this.#board.geometry;
    if (cell === null || this.#overlay !== null) {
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
        this.#hint.setText(`+${this.#sim.refundFor(defender)}`).setPosition(x + geo.cell / 2, y + 4).setVisible(true);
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
