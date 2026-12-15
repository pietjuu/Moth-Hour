import * as Phaser from 'phaser';
import { formatScore } from '../format';
import { isApiHealthy } from '../net/api';
import { isEndlessUnlocked, progressStore, withMuted } from '../progress';
import { GAME_DATA } from '../sim/data';
import { spriteKey } from '../ui/art';
import { COLORS, CSS_COLORS, FONT_SANS, FONT_SERIF, GAME_HEIGHT, GAME_WIDTH } from '../ui/layout';
import { isLetter, onKeyDown } from '../ui/keys';
import { Button, MenuNav } from '../ui/widgets';
import type { GameSceneData } from './GameScene';

interface Moth {
  readonly sprite: Phaser.GameObjects.Image;
  readonly phase: number;
  readonly speed: number;
  readonly radius: number;
}

/** The title screen: a desk lamp with moths circling it, and the main menu. */
export class TitleScene extends Phaser.Scene {
  #moths: Moth[] = [];
  #lampX = GAME_WIDTH / 2;
  #lampY = 430;

  constructor() {
    super('Title');
  }

  create(): void {
    this.cameras.main.setBackgroundColor(COLORS.night);
    this.#drawScene();

    this.add
      .text(GAME_WIDTH / 2, 150, 'MOTH HOUR', { fontFamily: FONT_SERIF, fontSize: '88px', color: CSS_COLORS.cream, fontStyle: 'bold' })
      .setOrigin(0.5)
      .setShadow(0, 4, '#000000', 14, false, true);
    this.add
      .text(GAME_WIDTH / 2, 224, 'Midnight in the old library. Keep the pests off the books.', {
        fontFamily: FONT_SERIF,
        fontSize: '22px',
        color: CSS_COLORS.amberLight,
        fontStyle: 'italic',
      })
      .setOrigin(0.5);

    const progress = progressStore().value;
    const unlockNight = GAME_DATA.endless.unlockAfterNight;
    const endlessOpen = isEndlessUnlocked(progress, unlockNight);

    const play = new Button(this, { x: GAME_WIDTH / 2, y: 650, width: 340, height: 68, label: 'Play', fontSize: 30, onClick: () => this.scene.start('NightSelect') });
    const endless = new Button(this, {
      x: GAME_WIDTH / 2,
      y: 730,
      width: 340,
      height: 60,
      label: endlessOpen ? 'Endless night' : `Endless: win night ${unlockNight}`,
      tone: 'secondary',
      fontSize: endlessOpen ? 26 : 21,
      enabled: endlessOpen,
      onClick: () => {
        const data: GameSceneData = { mode: 'endless' };
        this.scene.start('Game', data);
      },
    });
    const leaderboard = new Button(this, {
      x: GAME_WIDTH / 2,
      y: 802,
      width: 340,
      height: 54,
      label: 'Leaderboard',
      tone: 'secondary',
      fontSize: 22,
      onClick: () => this.scene.start('Leaderboard'),
    });
    new MenuNav(this, [play, endless, leaderboard]);

    if (endlessOpen && progress.endless.runs > 0) {
      this.add
        .text(GAME_WIDTH / 2, 846, `Best endless run: ${formatScore(progress.endless.bestScore)} points, wave ${progress.endless.bestWave}`, {
          fontFamily: FONT_SANS,
          fontSize: '16px',
          color: CSS_COLORS.muted,
        })
        .setOrigin(0.5, 0);
    }

    this.#soundToggle();

    this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT - 64, 'Mouse, touch or keyboard: 1-6 pick a defender · R remove · Esc cancel · P pause', {
        fontFamily: FONT_SANS,
        fontSize: '15px',
        color: CSS_COLORS.muted,
        align: 'center',
        wordWrap: { width: 640 },
      })
      .setOrigin(0.5);
    const status = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT - 30, 'Checking the leaderboard…', { fontFamily: FONT_SANS, fontSize: '15px', color: CSS_COLORS.muted })
      .setOrigin(0.5);
    void isApiHealthy().then((healthy) => {
      if (status.active) {
        status.setText(healthy ? 'Leaderboard online' : 'Leaderboard offline: everything else still works');
        status.setColor(healthy ? CSS_COLORS.good : CSS_COLORS.danger);
      }
    });
  }

  override update(time: number): void {
    const t = time / 1000;
    for (const moth of this.#moths) {
      const a = t * moth.speed + moth.phase;
      // A lazy figure-of-eight around the lamp, flapping as it goes.
      const x = this.#lampX + Math.cos(a) * moth.radius;
      const y = this.#lampY - 40 + Math.sin(a * 2) * moth.radius * 0.32;
      moth.sprite.setPosition(x, y);
      moth.sprite.setScale(0.62 * (0.78 + Math.abs(Math.sin(t * 13 + moth.phase)) * 0.22), 0.62);
      moth.sprite.setRotation(Math.cos(a) * 0.4 * Math.sign(moth.speed));
      moth.sprite.setDepth(Math.sin(a) > 0 ? 3 : 1);
    }
  }

  #drawScene(): void {
    const glow = this.add.image(this.#lampX, this.#lampY - 40, 'glow').setDisplaySize(620, 620).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.55);
    this.tweens.add({ targets: glow, alpha: 0.42, duration: 1800, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    // A stack of books for the lamp to stand on.
    const books = this.add.graphics();
    const stack = [
      { w: 260, h: 26, color: 0x2b4a8b },
      { w: 230, h: 22, color: 0xd9534f },
      { w: 250, h: 24, color: 0x3f6b4a },
    ];
    let y = this.#lampY + 92;
    for (const book of stack) {
      books.fillStyle(book.color, 1);
      books.fillRoundedRect(this.#lampX - book.w / 2, y, book.w, book.h, 4);
      books.fillStyle(0xf3e6c8, 0.85);
      books.fillRect(this.#lampX + book.w / 2 - 12, y + 4, 8, book.h - 8);
      y += book.h + 2;
    }
    this.add.image(this.#lampX, this.#lampY, spriteKey('lamp')).setScale(2.2).setDepth(2);
    this.#moths = [0, 2.1, 4.2].map((phase, i) => ({
      sprite: this.add.image(0, 0, spriteKey('moth')).setDepth(3),
      phase,
      speed: i === 1 ? -0.9 : 0.75 + i * 0.1,
      radius: 150 + i * 30,
    }));
  }

  #soundToggle(): void {
    const icon = (): string => (progressStore().value.muted ? 'icon-sound-off' : 'icon-sound-on');
    const button = this.add.image(GAME_WIDTH - 40, 40, icon()).setInteractive({ useHandCursor: true });
    const toggle = (): void => {
      progressStore().update((p) => withMuted(p, !p.muted));
      button.setTexture(icon());
    };
    button.on(Phaser.Input.Events.GAMEOBJECT_POINTER_UP, toggle);
    onKeyDown(this, (event) => {
      if (isLetter(event, 'm')) {
        toggle();
      }
    });
  }
}
