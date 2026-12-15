import * as Phaser from 'phaser';
import { isApiHealthy } from '../net/api';
import { COLORS, CSS_COLORS, FONT_SANS, FONT_SERIF, GAME_HEIGHT, GAME_WIDTH } from '../ui/layout';

/** First scene: draws the title card and checks whether the leaderboard API answers. */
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
      .text(GAME_WIDTH / 2, GAME_HEIGHT - 80, 'Checking the leaderboard…', {
        fontFamily: FONT_SANS,
        fontSize: '22px',
        color: CSS_COLORS.muted,
      })
      .setOrigin(0.5);

    void isApiHealthy().then((healthy) => {
      status.setText(healthy ? 'Leaderboard online' : 'Leaderboard offline: the game still works');
      status.setColor(healthy ? CSS_COLORS.good : CSS_COLORS.danger);
    });
  }
}
