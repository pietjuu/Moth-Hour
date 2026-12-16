import * as Phaser from 'phaser';
import { formatScore } from '../format';
import { describeFailure, isApiHealthy, submitScore } from '../net/api';
import { cleanName, MAX_NAME_LENGTH, progressStore, withPlayerName } from '../progress';
import { GAME_DATA } from '../sim/data';
import { COLORS, CSS_COLORS, FONT_SANS, FONT_SERIF, GAME_HEIGHT, GAME_WIDTH } from '../ui/layout';
import { NameField } from '../ui/NameField';
import { Button, MenuNav, type Focusable } from '../ui/widgets';
import type { GameSceneData, PlayData } from './GameScene';
import type { LeaderboardSceneData } from './LeaderboardScene';

export interface ResultSceneData {
  readonly game: PlayData;
  readonly won: boolean;
  readonly title: string;
  readonly pages: number;
  readonly totalPages: number;
  /** Waves reached, and the night's total (null in endless mode). */
  readonly wave: number;
  readonly totalWaves: number | null;
  readonly score: number;
  readonly defeated: number;
  readonly inkEarned: number;
  /** A night this result just opened, if any. */
  readonly unlockedNight: number | null;
  /** True when this result just opened endless mode. */
  readonly endlessUnlocked: boolean;
  /** Advice after a loss. */
  readonly tip: string | null;
  /** Endless: this run beat the best one saved on this device. */
  readonly newBest: boolean;
}

/** Height of the leaderboard form on an endless result: heading, name row, status line. */
const FORM_HEIGHT = 132;

/** Space between stacked buttons. */
const BUTTON_GAP = 14;

/** The win or lose card, drawn over the finished board. */
export class ResultScene extends Phaser.Scene {
  /** Id of the leaderboard entry this run was saved as, once it is. */
  #savedId: number | null = null;

  constructor() {
    super('Result');
  }

  init(): void {
    this.#savedId = null;
  }

  create(data: ResultSceneData): void {
    this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, COLORS.night, 0.8).setOrigin(0, 0).setInteractive();
    const width = 600;
    const left = (GAME_WIDTH - width) / 2;
    const panel = this.add.graphics();
    // The content is laid out from y = 0 in this container, then the panel is sized and centred around it.
    const body = this.add.container(0, 0);
    const add = <T extends Phaser.GameObjects.GameObject>(item: T): T => {
      body.add(item);
      return item;
    };

    const endless = data.game.mode === 'endless';
    const nightId = data.game.mode === 'night' ? data.game.night : null;
    const finalNight = nightId !== null && nightId === GAME_DATA.nights.length;
    let heading: string;
    if (endless) {
      heading = 'The night ends';
    } else if (data.won) {
      heading = finalNight ? 'The library is safe' : 'Dawn breaks';
    } else {
      heading = 'The book is lost';
    }
    add(
      this.add
        .text(GAME_WIDTH / 2, 64, heading, {
          fontFamily: FONT_SERIF,
          fontSize: '50px',
          color: data.won ? CSS_COLORS.amberLight : CSS_COLORS.cream,
          fontStyle: 'bold',
        })
        .setOrigin(0.5),
    );
    add(this.add.text(GAME_WIDTH / 2, 114, data.title, { fontFamily: FONT_SERIF, fontSize: '20px', color: CSS_COLORS.muted, fontStyle: 'italic' }).setOrigin(0.5));

    let y = 170;
    if (endless) {
      add(this.add.text(GAME_WIDTH / 2, y + 10, formatScore(data.score), { fontFamily: FONT_SERIF, fontSize: '64px', color: CSS_COLORS.amber, fontStyle: 'bold' }).setOrigin(0.5));
      add(this.add.text(GAME_WIDTH / 2, y + 58, `points · reached wave ${data.wave}`, { fontFamily: FONT_SANS, fontSize: '20px', color: CSS_COLORS.paper }).setOrigin(0.5));
      y += 100;
      if (data.newBest) {
        add(this.add.text(GAME_WIDTH / 2, y - 6, 'A new best for this device!', { fontFamily: FONT_SANS, fontSize: '19px', color: CSS_COLORS.good, fontStyle: 'bold' }).setOrigin(0.5));
        y += 30;
      }
    } else {
      // The Pages left on the desk.
      const spacing = 44;
      const startX = GAME_WIDTH / 2 - ((data.totalPages - 1) * spacing) / 2;
      for (let i = 0; i < data.totalPages; i++) {
        add(this.add.image(startX + i * spacing, y + 8, i < data.pages ? 'icon-page' : 'icon-page-lost').setScale(1.5));
      }
      const pagesText = data.won ? `${data.pages} of ${data.totalPages} Pages kept` : `Reached wave ${data.wave} of ${data.totalWaves ?? data.wave}`;
      add(this.add.text(GAME_WIDTH / 2, y + 56, pagesText, { fontFamily: FONT_SANS, fontSize: '21px', color: CSS_COLORS.paper }).setOrigin(0.5));
      y += 90;
    }
    add(
      this.add
        .text(GAME_WIDTH / 2, y, `Pests defeated: ${data.defeated}   ·   Ink brewed: ${data.inkEarned}`, { fontFamily: FONT_SANS, fontSize: '17px', color: CSS_COLORS.muted })
        .setOrigin(0.5),
    );
    y += 30;

    const news: string[] = [];
    if (data.unlockedNight !== null) {
      const next = GAME_DATA.nights[data.unlockedNight - 1];
      news.push(`Night ${data.unlockedNight}${next === undefined ? '' : `, ${next.title},`} is now open.`);
    }
    if (data.endlessUnlocked) {
      news.push('Endless night is now open: see how long you can last.');
    }
    if (finalNight && data.won) {
      news.push('All eight nights are won. The Great Weevil is beaten!');
    }
    for (const line of news) {
      const text = add(
        this.add
          .text(GAME_WIDTH / 2, y + 12, line, { fontFamily: FONT_SANS, fontSize: '19px', color: CSS_COLORS.good, fontStyle: 'bold', align: 'center', wordWrap: { width: width - 60 } })
          .setOrigin(0.5, 0),
      );
      y += 12 + text.height;
    }
    if (data.tip !== null) {
      add(this.add.text(GAME_WIDTH / 2, y + 24, 'Tip', { fontFamily: FONT_SANS, fontSize: '16px', color: CSS_COLORS.amber, fontStyle: 'bold' }).setOrigin(0.5, 0));
      const tip = add(
        this.add
          .text(GAME_WIDTH / 2, y + 48, data.tip, { fontFamily: FONT_SANS, fontSize: '18px', color: CSS_COLORS.paper, align: 'center', wordWrap: { width: width - 80 }, lineSpacing: 3 })
          .setOrigin(0.5, 0),
      );
      y += 48 + tip.height;
    }

    // Endless runs can go on the leaderboard; the form is placed once the panel is centred.
    const formY = y + 22;
    if (endless && data.score > 0) {
      y += 22 + FORM_HEIGHT;
    }

    const buttons = this.#buttons(data);
    const buttonsHeight = buttons.reduce((sum, button) => sum + button.height, 0) + BUTTON_GAP * (buttons.length - 1);
    const height = y + 40 + buttonsHeight + 32;
    const top = Math.round((GAME_HEIGHT - height) / 2);
    body.setY(top);
    panel.fillStyle(COLORS.navyMid, 1);
    panel.fillRoundedRect(left, top, width, height, 18);
    panel.lineStyle(3, data.won || endless ? COLORS.amber : COLORS.danger, 1);
    panel.strokeRoundedRect(left, top, width, height, 18);

    // Stack the buttons up from the bottom of the panel.
    let buttonY = top + height - 32;
    for (let i = buttons.length - 1; i >= 0; i--) {
      const button = buttons[i];
      if (button === undefined) {
        continue;
      }
      button.container.setY(buttonY - button.height / 2);
      buttonY -= button.height + BUTTON_GAP;
    }
    const form = endless && data.score > 0 ? this.#scoreForm(data, top + formY) : [];
    new MenuNav(this, [...form, ...buttons], { defaultIndex: form.length });
  }

  /** Name box, submit button and status line for posting an endless run. Returns what the keyboard can reach. */
  #scoreForm(data: ResultSceneData, y: number): Focusable[] {
    this.add.text(GAME_WIDTH / 2, y + 10, 'Put this run on the leaderboard', { fontFamily: FONT_SANS, fontSize: '18px', color: CSS_COLORS.cream, fontStyle: 'bold' }).setOrigin(0.5);
    const rowY = y + 58;
    const status = this.add
      .text(GAME_WIDTH / 2, y + 108, 'Checking the leaderboard…', { fontFamily: FONT_SANS, fontSize: '16px', color: CSS_COLORS.muted, align: 'center', wordWrap: { width: 540 } })
      .setOrigin(0.5);
    const say = (text: string, color: string): void => {
      status.setText(text).setColor(color);
    };

    let sending = false;
    const submit = (): void => {
      if (sending || this.#savedId !== null) {
        return;
      }
      const name = cleanName(field.value);
      if (name === '') {
        say(`Type a name first (up to ${MAX_NAME_LENGTH} characters).`, CSS_COLORS.amberLight);
        field.activate();
        return;
      }
      sending = true;
      field.setEnabled(false);
      button.setEnabled(false);
      say('Sending…', CSS_COLORS.muted);
      submitScore({ name, score: data.score, wave: Math.max(1, data.wave) }).then(
        (saved) => {
          sending = false;
          progressStore().update((p) => withPlayerName(p, name));
          if (!this.sys.isActive()) {
            return;
          }
          this.#savedId = saved.id;
          button.setLabel('Saved');
          say(`Saved as ${saved.name}: number ${saved.rank} on the leaderboard.`, CSS_COLORS.good);
        },
        (error: unknown) => {
          sending = false;
          if (!this.sys.isActive()) {
            return;
          }
          field.setEnabled(true);
          button.setEnabled(true);
          say(describeFailure(error), CSS_COLORS.danger);
        },
      );
    };

    const field = new NameField(this, { x: GAME_WIDTH / 2 - 85, y: rowY, width: 300, value: progressStore().value.playerName, onSubmit: submit });
    const button = new Button(this, { x: GAME_WIDTH / 2 + 165, y: rowY, width: 160, height: 54, label: 'Submit', fontSize: 22, onClick: submit });
    // Nothing to fill in until the leaderboard has answered.
    field.setEnabled(false);
    button.setEnabled(false);
    void isApiHealthy().then((healthy) => {
      if (!this.sys.isActive()) {
        return;
      }
      if (healthy) {
        field.setEnabled(true);
        button.setEnabled(true);
        say(field.value === '' ? 'Type a name and press Enter or Submit.' : 'Press Enter or Submit to send it.', CSS_COLORS.muted);
      } else {
        field.setVisible(false);
        button.container.setVisible(false);
        say('The leaderboard is offline. Your best run is saved on this device.', CSS_COLORS.muted);
      }
    });
    return [field, button];
  }

  /** The buttons for this result, the suggested next step first. */
  #buttons(data: ResultSceneData): Button[] {
    const go = (key: string, sceneData?: object): void => {
      this.scene.stop('Game');
      this.scene.start(key, sceneData);
    };
    const replay = (): void => go('Game', data.game);
    const buttons: Button[] = [];
    const add = (label: string, onClick: () => void, primary: boolean): void => {
      buttons.push(new Button(this, { x: GAME_WIDTH / 2, y: 0, width: 340, height: primary ? 62 : 54, label, onClick, tone: primary ? 'primary' : 'secondary', fontSize: primary ? 26 : 22 }));
    };

    if (data.game.mode === 'endless') {
      add('Play again', replay, true);
      add('Leaderboard', () => {
        const board: LeaderboardSceneData = this.#savedId === null ? {} : { highlightId: this.#savedId };
        go('Leaderboard', board);
      }, false);
      add('Back to title', () => go('Title'), false);
    } else if (data.won) {
      const next = data.game.night + 1;
      if (next <= GAME_DATA.nights.length) {
        const nextData: GameSceneData = { mode: 'night', night: next };
        add(`Next: night ${next}`, () => go('Game', nextData), true);
      } else {
        const endlessData: GameSceneData = { mode: 'endless' };
        add('Endless night', () => go('Game', endlessData), true);
      }
      add('Play again', replay, false);
      add('Choose a night', () => go('NightSelect'), false);
    } else {
      add('Try again', replay, true);
      add('Choose a night', () => go('NightSelect'), false);
    }
    return buttons;
  }
}
