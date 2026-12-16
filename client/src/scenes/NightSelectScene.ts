import * as Phaser from 'phaser';
import { sfx } from '../audio/sfx';
import { hasWon, isNightUnlocked, nightRecord, progressStore } from '../progress';
import { GAME_DATA } from '../sim/data';
import type { DefenderDef, Introduction, NightDef, PestDef } from '../sim/types';
import { spriteKey } from '../ui/art';
import { COLORS, CSS_COLORS, FONT_SANS, FONT_SERIF, GAME_HEIGHT, GAME_WIDTH } from '../ui/layout';
import { Button, MenuNav, type Focusable } from '../ui/widgets';
import type { GameSceneData } from './GameScene';

const CARD_WIDTH = 324;
const CARD_HEIGHT = 150;
const COLUMNS = 2;

/** One night on the select screen. */
class NightCard implements Focusable {
  readonly container: Phaser.GameObjects.Container;
  readonly enabled: boolean;
  readonly #frame: Phaser.GameObjects.Graphics;
  readonly #onPick: () => void;
  #focused = false;
  #hovered = false;

  constructor(scene: Phaser.Scene, x: number, y: number, night: NightDef, onPick: () => void) {
    const progress = progressStore().value;
    this.enabled = isNightUnlocked(progress, night.id);
    this.#onPick = onPick;
    this.#frame = scene.add.graphics();
    const parts: Phaser.GameObjects.GameObject[] = [this.#frame];
    const left = -CARD_WIDTH / 2;
    const top = -CARD_HEIGHT / 2;
    const ink = this.enabled ? CSS_COLORS.navy : CSS_COLORS.muted;

    parts.push(
      scene.add
        .text(left + 40, top + 54, String(night.id), { fontFamily: FONT_SERIF, fontSize: '58px', color: this.enabled ? '#b8691c' : CSS_COLORS.muted, fontStyle: 'bold' })
        .setOrigin(0.5),
      scene.add.text(left + 80, top + 14, night.title, { fontFamily: FONT_SANS, fontSize: '21px', color: ink, fontStyle: 'bold' }),
      scene.add.text(left + 80, top + 41, night.tagline, {
        fontFamily: FONT_SANS,
        fontSize: '14px',
        color: this.enabled ? '#4a5677' : CSS_COLORS.muted,
        wordWrap: { width: CARD_WIDTH - 94 },
        lineSpacing: 1,
        maxLines: 3,
      }),
    );

    if (this.enabled) {
      parts.push(scene.add.text(left + 14, top + CARD_HEIGHT - 34, 'New:', { fontFamily: FONT_SANS, fontSize: '14px', color: '#4a5677', fontStyle: 'bold' }));
      const icons = night.introduces.slice(0, 5);
      icons.forEach((intro, i) => {
        const icon = scene.add.image(left + 70 + i * 29, top + CARD_HEIGHT - 26, spriteKey(intro.id));
        icon.setScale(27 / Math.max(icon.width, icon.height));
        parts.push(icon);
      });
      const record = nightRecord(progress, night.id);
      if (hasWon(progress, night.id)) {
        for (let i = 0; i < GAME_DATA.balance.pages; i++) {
          const page = scene.add.image(left + CARD_WIDTH - 20 - i * 18, top + CARD_HEIGHT - 26, i < record.bestPages ? 'icon-page' : 'icon-page-lost');
          page.setScale(0.62);
          parts.push(page);
        }
      } else {
        parts.push(
          scene.add
            .text(left + CARD_WIDTH - 14, top + CARD_HEIGHT - 26, 'Not won yet', { fontFamily: FONT_SANS, fontSize: '13px', color: '#7a6a52' })
            .setOrigin(1, 0.5),
        );
      }
    } else {
      parts.push(
        scene.add.image(left + CARD_WIDTH - 30, top + CARD_HEIGHT - 28, 'icon-lock'),
        scene.add
          .text(left + 80, top + CARD_HEIGHT - 28, `Win night ${night.id - 1} to open`, { fontFamily: FONT_SANS, fontSize: '15px', color: CSS_COLORS.muted })
          .setOrigin(0, 0.5),
      );
    }

    this.container = scene.add.container(x, y, parts);
    this.container.setSize(CARD_WIDTH, CARD_HEIGHT);
    if (this.enabled) {
      this.container.setInteractive({ useHandCursor: true });
      this.container.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OVER, () => {
        this.#hovered = true;
        this.#draw();
      });
      this.container.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OUT, () => {
        this.#hovered = false;
        this.#draw();
      });
      this.container.on(Phaser.Input.Events.GAMEOBJECT_POINTER_UP, () => this.activate());
    }
    this.#draw();
  }

  setFocused(focused: boolean): void {
    this.#focused = focused;
    this.#draw();
  }

  activate(): void {
    if (this.enabled) {
      sfx().play('click');
      this.#onPick();
    } else {
      sfx().play('denied');
    }
  }

  #draw(): void {
    const g = this.#frame;
    const lit = this.#focused || this.#hovered;
    g.clear();
    g.fillStyle(this.enabled ? (lit ? COLORS.paper : COLORS.cream) : COLORS.navyMid, 1);
    g.fillRoundedRect(-CARD_WIDTH / 2, -CARD_HEIGHT / 2, CARD_WIDTH, CARD_HEIGHT, 14);
    g.lineStyle(lit ? 4 : 2, lit ? COLORS.amber : this.enabled ? COLORS.creamDark : COLORS.navyLight, 1);
    g.strokeRoundedRect(-CARD_WIDTH / 2, -CARD_HEIGHT / 2, CARD_WIDTH, CARD_HEIGHT, 14);
  }
}

function defenderStats(def: DefenderDef): string {
  return `${def.cost} Ink · ${def.hp} HP · ready again after ${def.cooldown} s`;
}

function pestStats(def: PestDef): string {
  const speed = def.secondsPerCell <= 3 ? 'fast' : def.secondsPerCell >= 8 ? 'slow' : 'steady';
  return `${def.hp} HP · ${speed}, ${def.secondsPerCell} s per cell`;
}

/** The night list, and a briefing on what each night brings before it starts. */
export class NightSelectScene extends Phaser.Scene {
  #nav: MenuNav | null = null;
  #briefing: Phaser.GameObjects.Container | null = null;
  #briefingNav: MenuNav | null = null;

  constructor() {
    super('NightSelect');
  }

  create(): void {
    this.#briefing = null;
    this.#briefingNav = null;
    this.cameras.main.setBackgroundColor(COLORS.navy);
    this.add
      .text(GAME_WIDTH / 2, 62, 'Choose a night', { fontFamily: FONT_SERIF, fontSize: '44px', color: CSS_COLORS.cream, fontStyle: 'bold' })
      .setOrigin(0.5);
    const back = new Button(this, { x: 78, y: 62, width: 112, height: 52, label: '‹ Back', tone: 'secondary', fontSize: 20, onClick: () => this.#back() });

    const cards = GAME_DATA.nights.map((night, i) => {
      const col = i % COLUMNS;
      const row = Math.floor(i / COLUMNS);
      const x = GAME_WIDTH / 2 + (col === 0 ? -1 : 1) * (CARD_WIDTH / 2 + 8);
      const y = 200 + row * (CARD_HEIGHT + 14);
      return new NightCard(this, x, y, night, () => this.#openBriefing(night));
    });
    const lastRow = Math.ceil(GAME_DATA.nights.length / COLUMNS);
    this.add
      .text(GAME_WIDTH / 2, 200 + lastRow * (CARD_HEIGHT + 14) - 30, 'Win a night to open the next one. Pages kept are your best result.', {
        fontFamily: FONT_SANS,
        fontSize: '16px',
        color: CSS_COLORS.muted,
      })
      .setOrigin(0.5, 0);

    const unlocked = cards.filter((card) => card.enabled);
    // Start the keyboard focus on the newest open night.
    this.#nav = new MenuNav(this, [...cards, back], {
      columns: COLUMNS,
      defaultIndex: Math.max(0, unlocked.length - 1),
      onBack: () => this.#back(),
    });
  }

  #back(): void {
    if (this.#briefing !== null) {
      this.#closeBriefing();
      return;
    }
    this.scene.start('Title');
  }

  #openBriefing(night: NightDef): void {
    if (this.#briefing !== null) {
      return;
    }
    this.#nav?.setEnabled(false);
    const items = night.introduces;
    const rowHeight = 92;
    const height = 220 + items.length * rowHeight + 100;
    const top = Math.max(20, (GAME_HEIGHT - height) / 2);
    const width = 640;
    const left = (GAME_WIDTH - width) / 2;

    const shade = this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, COLORS.night, 0.8).setOrigin(0, 0).setInteractive();
    const panel = this.add.graphics();
    panel.fillStyle(COLORS.navyMid, 1);
    panel.fillRoundedRect(left, top, width, height, 18);
    panel.lineStyle(3, COLORS.amberDeep, 1);
    panel.strokeRoundedRect(left, top, width, height, 18);
    const parts: Phaser.GameObjects.GameObject[] = [
      shade,
      panel,
      this.add
        .text(GAME_WIDTH / 2, top + 50, `Night ${night.id} · ${night.title}`, { fontFamily: FONT_SERIF, fontSize: '36px', color: CSS_COLORS.cream, fontStyle: 'bold' })
        .setOrigin(0.5),
      this.add
        .text(GAME_WIDTH / 2, top + 96, night.tagline, {
          fontFamily: FONT_SERIF,
          fontSize: '19px',
          color: CSS_COLORS.amberLight,
          fontStyle: 'italic',
          align: 'center',
          wordWrap: { width: width - 60 },
        })
        .setOrigin(0.5),
      this.add.text(left + 30, top + 140, 'New tonight', { fontFamily: FONT_SANS, fontSize: '18px', color: CSS_COLORS.muted, fontStyle: 'bold' }),
    ];
    items.forEach((intro, i) => parts.push(...this.#introRow(intro, left + 30, top + 172 + i * rowHeight, width - 60)));

    const buttonY = top + height - 56;
    const begin = new Button(this, {
      x: GAME_WIDTH / 2 + 90,
      y: buttonY,
      width: 220,
      height: 60,
      label: 'Begin',
      fontSize: 28,
      onClick: () => {
        const data: GameSceneData = { mode: 'night', night: night.id };
        this.scene.start('Game', data);
      },
    });
    const close = new Button(this, { x: GAME_WIDTH / 2 - 130, y: buttonY, width: 160, height: 60, label: 'Back', tone: 'secondary', onClick: () => this.#closeBriefing() });
    parts.push(begin.container, close.container);
    this.#briefing = this.add.container(0, 0, parts).setDepth(10);
    this.#briefingNav = new MenuNav(this, [close, begin], { defaultIndex: 1, onBack: () => this.#closeBriefing() });
  }

  #introRow(intro: Introduction, x: number, y: number, width: number): Phaser.GameObjects.GameObject[] {
    const def = intro.kind === 'defender' ? GAME_DATA.defenderById.get(intro.id) : GAME_DATA.pestById.get(intro.id);
    if (def === undefined) {
      return [];
    }
    const icon = this.add.image(x + 36, y + 38, spriteKey(intro.id));
    icon.setScale(68 / Math.max(icon.width, icon.height));
    const stats = intro.kind === 'defender' ? defenderStats(def as DefenderDef) : pestStats(def as PestDef);
    const label = intro.kind === 'defender' ? 'Defender' : 'Pest';
    return [
      icon,
      this.add.text(x + 86, y + 2, def.name, { fontFamily: FONT_SANS, fontSize: '21px', color: CSS_COLORS.cream, fontStyle: 'bold' }),
      this.add
        .text(x + width, y + 6, label, { fontFamily: FONT_SANS, fontSize: '13px', color: intro.kind === 'defender' ? CSS_COLORS.good : CSS_COLORS.danger, fontStyle: 'bold' })
        .setOrigin(1, 0),
      this.add.text(x + 86, y + 30, def.description, { fontFamily: FONT_SANS, fontSize: '15px', color: CSS_COLORS.paper, wordWrap: { width: width - 90 } }),
      this.add.text(x + 86, y + 68, stats, { fontFamily: FONT_SANS, fontSize: '13px', color: CSS_COLORS.muted }),
    ];
  }

  #closeBriefing(): void {
    this.#briefingNav?.destroy();
    this.#briefingNav = null;
    this.#briefing?.destroy();
    this.#briefing = null;
    this.#nav?.setEnabled(true);
  }
}
