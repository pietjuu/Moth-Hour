import * as Phaser from 'phaser';
import type { Simulation } from '../sim/simulation';
import type { DefenderDef } from '../sim/types';
import { spriteKey } from './art';
import { DEPTH } from './BoardView';
import { COLORS, CSS_COLORS, FONT_SANS, GAME_WIDTH, TRAY_HEIGHT, TRAY_TOP } from './layout';

/*
 * The row of defender cards at the bottom of the screen, plus the remove
 * tool. Cards show cost, hotkey, cooldown and whether they can be afforded.
 */

export const REMOVE_TOOL = 'remove';

interface Card {
  readonly def: DefenderDef;
  readonly container: Phaser.GameObjects.Container;
  readonly frame: Phaser.GameObjects.Graphics;
  readonly icon: Phaser.GameObjects.Image;
  readonly cost: Phaser.GameObjects.Text;
  readonly shade: Phaser.GameObjects.Graphics;
  readonly lock: Phaser.GameObjects.Image;
  readonly baseY: number;
  state: string;
}

const CARD_WIDTH = 92;
const CARD_HEIGHT = 100;
const REMOVE_WIDTH = 70;
const GAP = 8;

export class CardTray {
  readonly #sim: Simulation;
  readonly #cards: Card[] = [];
  readonly #remove: Phaser.GameObjects.Container;
  readonly #removeFrame: Phaser.GameObjects.Graphics;
  #selected: string | null = null;

  constructor(scene: Phaser.Scene, sim: Simulation, onSelect: (id: string) => void) {
    this.#sim = sim;
    const tray = scene.add.graphics().setDepth(DEPTH.tray);
    tray.fillStyle(COLORS.night, 1);
    tray.fillRect(0, TRAY_TOP, GAME_WIDTH, TRAY_HEIGHT);
    tray.fillStyle(COLORS.amberDeep, 0.6);
    tray.fillRect(0, TRAY_TOP, GAME_WIDTH, 2);

    const count = sim.roster.length;
    const totalWidth = count * CARD_WIDTH + (count + 1) * GAP + REMOVE_WIDTH;
    let x = Math.round((GAME_WIDTH - totalWidth) / 2) + GAP;
    const y = TRAY_TOP + Math.round((TRAY_HEIGHT - CARD_HEIGHT) / 2) + 2;

    sim.roster.forEach((id, index) => {
      const def = sim.data.defenderById.get(id);
      if (def === undefined) {
        return;
      }
      const container = scene.add.container(x + CARD_WIDTH / 2, y + CARD_HEIGHT / 2).setDepth(DEPTH.tray);
      const frame = scene.add.graphics();
      const icon = scene.add.image(0, -10, spriteKey(id)).setScale(0.68);
      const key = scene.add
        .text(-CARD_WIDTH / 2 + 8, -CARD_HEIGHT / 2 + 5, String(index + 1), { fontFamily: FONT_SANS, fontSize: '15px', color: '#5a4a32', fontStyle: 'bold' });
      const inkIcon = scene.add.image(-14, CARD_HEIGHT / 2 - 16, 'icon-ink-small');
      const cost = scene.add
        .text(-3, CARD_HEIGHT / 2 - 16, String(def.cost), { fontFamily: FONT_SANS, fontSize: '19px', color: CSS_COLORS.navy, fontStyle: 'bold' })
        .setOrigin(0, 0.5);
      const shade = scene.add.graphics();
      const lock = scene.add.image(0, -6, 'icon-lock').setVisible(false);
      container.add([frame, icon, key, inkIcon, cost, shade, lock]);
      container.setSize(CARD_WIDTH, CARD_HEIGHT);
      container.setInteractive({ useHandCursor: true });
      container.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
        onSelect(id);
      });
      this.#cards.push({ def, container, frame, icon, cost, shade, lock, baseY: container.y, state: '' });
      x += CARD_WIDTH + GAP;
    });

    this.#remove = scene.add.container(x + REMOVE_WIDTH / 2, y + CARD_HEIGHT / 2).setDepth(DEPTH.tray);
    this.#removeFrame = scene.add.graphics();
    const removeIcon = scene.add.image(0, -12, 'icon-remove');
    const removeLabel = scene.add
      .text(0, CARD_HEIGHT / 2 - 18, 'Remove', { fontFamily: FONT_SANS, fontSize: '14px', color: CSS_COLORS.cream })
      .setOrigin(0.5);
    const removeKey = scene.add.text(-REMOVE_WIDTH / 2 + 7, -CARD_HEIGHT / 2 + 5, 'R', { fontFamily: FONT_SANS, fontSize: '14px', color: CSS_COLORS.muted, fontStyle: 'bold' });
    this.#remove.add([this.#removeFrame, removeIcon, removeLabel, removeKey]);
    this.#remove.setSize(REMOVE_WIDTH, CARD_HEIGHT);
    this.#remove.setInteractive({ useHandCursor: true });
    this.#remove.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      onSelect(REMOVE_TOOL);
    });
    this.#drawRemove();
  }

  get selected(): string | null {
    return this.#selected;
  }

  /** Defender id of the card at a 0-based position. */
  idAt(index: number): string | null {
    return this.#cards[index]?.def.id ?? null;
  }

  /** Screen position of the centre of a card (or of the remove tool), for effects and hints. */
  cardPosition(id: string): { x: number; y: number } | null {
    if (id === REMOVE_TOOL) {
      return { x: this.#remove.x, y: this.#remove.y };
    }
    const card = this.#cards.find((entry) => entry.def.id === id);
    return card === undefined ? null : { x: card.container.x, y: card.baseY };
  }

  select(id: string | null): void {
    this.#selected = id;
    for (const card of this.#cards) {
      card.state = '';
    }
    this.#drawRemove();
  }

  /** Redraws cards whose state changed (affordability, cooldown, lock, selection). */
  update(): void {
    const sim = this.#sim;
    for (const card of this.#cards) {
      const id = card.def.id;
      const locked = sim.isLocked(id);
      const cooldown = sim.cooldownFraction(id);
      const affordable = sim.ink >= card.def.cost;
      const selected = this.#selected === id;
      const state = `${locked}|${Math.ceil(cooldown * 40)}|${affordable}|${selected}`;
      if (state === card.state) {
        continue;
      }
      card.state = state;
      const f = card.frame;
      f.clear();
      f.fillStyle(locked ? COLORS.navyLight : COLORS.cream, 1);
      f.fillRoundedRect(-CARD_WIDTH / 2, -CARD_HEIGHT / 2, CARD_WIDTH, CARD_HEIGHT, 10);
      f.lineStyle(selected ? 4 : 2, selected ? COLORS.amber : COLORS.creamDark, 1);
      f.strokeRoundedRect(-CARD_WIDTH / 2, -CARD_HEIGHT / 2, CARD_WIDTH, CARD_HEIGHT, 10);
      card.container.y = selected ? card.baseY - 8 : card.baseY;
      card.lock.setVisible(locked);
      card.icon.setVisible(!locked);
      card.icon.setAlpha(affordable ? 1 : 0.45);
      card.cost.setColor(affordable ? CSS_COLORS.navy : '#a0473f');
      const s = card.shade;
      s.clear();
      if (!locked && cooldown > 0) {
        s.fillStyle(COLORS.navy, 0.62);
        const height = CARD_HEIGHT * cooldown;
        s.fillRoundedRect(-CARD_WIDTH / 2, CARD_HEIGHT / 2 - height, CARD_WIDTH, height, Math.min(10, height / 2));
      }
    }
  }

  #drawRemove(): void {
    const selected = this.#selected === REMOVE_TOOL;
    const f = this.#removeFrame;
    f.clear();
    f.fillStyle(selected ? COLORS.navyLight : COLORS.navyMid, 1);
    f.fillRoundedRect(-REMOVE_WIDTH / 2, -CARD_HEIGHT / 2, REMOVE_WIDTH, CARD_HEIGHT, 10);
    f.lineStyle(selected ? 4 : 2, selected ? COLORS.amber : COLORS.navyLight, 1);
    f.strokeRoundedRect(-REMOVE_WIDTH / 2, -CARD_HEIGHT / 2, REMOVE_WIDTH, CARD_HEIGHT, 10);
  }
}
