import * as Phaser from 'phaser';
import { GAME_DATA } from '../sim/data';
import { buildArt } from '../ui/art';
import { BoardGeometry, COLORS, CSS_COLORS, FONT_SANS, FONT_SERIF, GAME_HEIGHT, GAME_WIDTH } from '../ui/layout';
import { addSvgTextures } from '../ui/textures';

/** First scene: shows the title card while the code-drawn art is turned into textures. */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
    this.cameras.main.setBackgroundColor(COLORS.navy);

    const glow = this.add.graphics();
    for (let i = 8; i > 0; i -= 1) {
      glow.fillStyle(COLORS.amber, 0.035);
      glow.fillCircle(GAME_WIDTH / 2, 330, 40 + i * 28);
    }

    this.add
      .text(GAME_WIDTH / 2, 300, 'MOTH HOUR', {
        fontFamily: FONT_SERIF,
        fontSize: '84px',
        color: CSS_COLORS.cream,
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setShadow(0, 4, '#000000', 12, false, true);

    this.add
      .text(GAME_WIDTH / 2, 380, 'Midnight in the old library', {
        fontFamily: FONT_SERIF,
        fontSize: '28px',
        color: CSS_COLORS.amberLight,
        fontStyle: 'italic',
      })
      .setOrigin(0.5);

    const status = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT - 80, 'Lighting the lamps…', {
        fontFamily: FONT_SANS,
        fontSize: '22px',
        color: CSS_COLORS.muted,
      })
      .setOrigin(0.5);

    const { cols, rows } = GAME_DATA.balance.board;
    const art = buildArt(
      new BoardGeometry(cols, rows),
      GAME_DATA.defenders.map((def) => def.id),
      GAME_DATA.pests.map((def) => def.id),
    );
    addSvgTextures(this.textures, art).then(
      () => {
        // ?bench in the address opens the performance check instead of the title.
        if (new URLSearchParams(window.location.search).has('bench')) {
          this.scene.start('Game', { mode: 'bench' });
        } else {
          this.scene.start('Title');
        }
      },
      (error: unknown) => {
        status.setText(error instanceof Error ? error.message : 'The art could not be drawn.');
        status.setColor(CSS_COLORS.danger);
      },
    );
  }
}
