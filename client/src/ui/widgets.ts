import * as Phaser from 'phaser';
import { sfx } from '../audio/sfx';
import { onKeyDown } from './keys';
import { COLORS, CSS_COLORS, FONT_SANS } from './layout';

/*
 * Buttons and keyboard navigation shared by the menu screens. Buttons fire
 * on release, so a press can be cancelled by sliding off. Arrow keys move a
 * focus ring between buttons and Enter or Space presses the focused one.
 */

export type ButtonTone = 'primary' | 'secondary';

export interface ButtonOptions {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly label: string;
  readonly onClick: () => void;
  readonly tone?: ButtonTone;
  readonly fontSize?: number;
  readonly enabled?: boolean;
}

export class Button {
  readonly container: Phaser.GameObjects.Container;
  readonly #frame: Phaser.GameObjects.Graphics;
  readonly #text: Phaser.GameObjects.Text;
  readonly #options: ButtonOptions;
  #enabled: boolean;
  #focused = false;
  #hovered = false;
  #pressed = false;

  constructor(scene: Phaser.Scene, options: ButtonOptions) {
    this.#options = options;
    this.#enabled = options.enabled ?? true;
    this.#frame = scene.add.graphics();
    this.#text = scene.add
      .text(0, 0, options.label, {
        fontFamily: FONT_SANS,
        fontSize: `${options.fontSize ?? 26}px`,
        color: CSS_COLORS.paper,
        fontStyle: 'bold',
        align: 'center',
      })
      .setOrigin(0.5);
    this.container = scene.add.container(options.x, options.y, [this.#frame, this.#text]);
    this.container.setSize(options.width, options.height);
    this.container.setInteractive({ useHandCursor: true });
    this.container.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OVER, () => {
      this.#hovered = true;
      this.#draw();
    });
    this.container.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OUT, () => {
      this.#hovered = false;
      this.#pressed = false;
      this.#draw();
    });
    this.container.on(
      Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN,
      (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
        this.#pressed = true;
        this.#draw();
      },
    );
    this.container.on(
      Phaser.Input.Events.GAMEOBJECT_POINTER_UP,
      (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
        const wasPressed = this.#pressed;
        this.#pressed = false;
        this.#draw();
        if (wasPressed) {
          this.activate();
        }
      },
    );
    this.#draw();
  }

  get height(): number {
    return this.#options.height;
  }

  get enabled(): boolean {
    return this.#enabled;
  }

  setEnabled(enabled: boolean): this {
    this.#enabled = enabled;
    this.#draw();
    return this;
  }

  setFocused(focused: boolean): this {
    this.#focused = focused;
    this.#draw();
    return this;
  }

  setLabel(label: string): this {
    this.#text.setText(label);
    return this;
  }

  setDepth(depth: number): this {
    this.container.setDepth(depth);
    return this;
  }

  /** Presses the button (keyboard or pointer). Disabled buttons only buzz. */
  activate(): void {
    if (this.#enabled) {
      sfx().play('click');
      this.#options.onClick();
    } else {
      sfx().play('denied');
    }
  }

  #draw(): void {
    const { width, height } = this.#options;
    const primary = (this.#options.tone ?? 'primary') === 'primary';
    const lit = this.#enabled && (this.#hovered || this.#focused);
    const g = this.#frame;
    g.clear();
    let fill: number = primary ? COLORS.ink : COLORS.navyMid;
    if (this.#enabled && this.#pressed) {
      fill = primary ? COLORS.inkDeep : COLORS.navy;
    } else if (lit) {
      fill = primary ? COLORS.inkLight : COLORS.navyLight;
    }
    g.fillStyle(fill, 1);
    g.fillRoundedRect(-width / 2, -height / 2, width, height, 12);
    // Amber is kept for the pointer and keyboard focus, so a primary button never looks focused.
    let border: number = primary ? COLORS.inkLight : COLORS.navyLight;
    if (lit) {
      border = COLORS.amber;
    }
    g.lineStyle(this.#focused ? 4 : 2, border, 1);
    g.strokeRoundedRect(-width / 2, -height / 2, width, height, 12);
    this.container.setAlpha(this.#enabled ? 1 : 0.45);
    this.container.setScale(this.#enabled && this.#pressed ? 0.97 : 1);
  }
}

/** Anything the keyboard can move focus to and press. */
export interface Focusable {
  readonly enabled: boolean;
  setFocused(focused: boolean): unknown;
  activate(): void;
}

export interface MenuNavOptions {
  /** Buttons per row, for grids; arrows move by one, up and down by a row. */
  readonly columns?: number;
  /** Escape (and Backspace) calls this. */
  readonly onBack?: () => void;
  /** Index focused when Enter is pressed before any arrow key. */
  readonly defaultIndex?: number;
}

/** Arrow-key focus and Enter/Space activation for a list or grid of buttons. */
export class MenuNav {
  readonly #items: Focusable[];
  readonly #options: MenuNavOptions;
  readonly #unsubscribe: () => void;
  #index: number | null = null;
  #enabled = true;

  constructor(scene: Phaser.Scene, items: readonly Focusable[], options: MenuNavOptions = {}) {
    this.#items = [...items];
    this.#options = options;
    this.#unsubscribe = onKeyDown(scene, (event) => this.#onKey(event));
  }

  /** Stops responding (while a dialog on top has its own navigation). */
  setEnabled(enabled: boolean): void {
    this.#enabled = enabled;
  }

  /** Stops listening for keys for good. */
  destroy(): void {
    this.#unsubscribe();
  }

  #onKey(event: KeyboardEvent): void {
    if (!this.#enabled) {
      return;
    }
    const columns = this.#options.columns ?? 1;
    const steps: Record<string, number> = { ArrowUp: -columns, ArrowDown: columns, ArrowLeft: -1, ArrowRight: 1 };
    const step = steps[event.key];
    if (step !== undefined) {
      event.preventDefault();
      this.#move(step);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const index = this.#index ?? this.#options.defaultIndex ?? this.#firstEnabled();
      if (index !== null) {
        this.#items[index]?.activate();
      }
      return;
    }
    if ((event.key === 'Escape' || event.key === 'Backspace') && this.#options.onBack !== undefined) {
      event.preventDefault();
      this.#options.onBack();
    }
  }

  #firstEnabled(): number | null {
    const index = this.#items.findIndex((item) => item.enabled);
    return index < 0 ? null : index;
  }

  #move(step: number): void {
    const count = this.#items.length;
    if (count === 0) {
      return;
    }
    const current = this.#index;
    let index: number;
    if (current === null) {
      // The first arrow press only shows where the focus is.
      index = this.#options.defaultIndex ?? this.#firstEnabled() ?? 0;
    } else {
      // Skip disabled buttons; stay put at the edges.
      let next = current + step;
      while (next >= 0 && next < count && this.#items[next]?.enabled !== true) {
        next += step;
      }
      index = next >= 0 && next < count ? next : current;
      this.#items[current]?.setFocused(false);
    }
    this.#index = index;
    this.#items[index]?.setFocused(true);
  }
}
