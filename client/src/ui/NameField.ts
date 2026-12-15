import type * as Phaser from 'phaser';
import { MAX_NAME_LENGTH } from '../progress';
import type { Focusable } from './widgets';

/** Height of the box in game pixels (the stylesheet draws it to fit). */
const FIELD_HEIGHT = 54;

export interface NameFieldOptions {
  /** Centre of the box. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly value: string;
  /** Enter in the field. */
  readonly onSubmit: () => void;
}

/**
 * A real text input for the leaderboard name, so typing works with every
 * keyboard, IME and phone. It is a Phaser DOM element, so it moves and scales
 * with the canvas. Arrow-key menus can focus it like a button.
 */
export class NameField implements Focusable {
  readonly element: Phaser.GameObjects.DOMElement;
  readonly #input: HTMLInputElement;
  #enabled = true;

  constructor(scene: Phaser.Scene, options: NameFieldOptions) {
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'name-input';
    input.maxLength = MAX_NAME_LENGTH;
    input.value = options.value;
    input.placeholder = 'Your name';
    input.setAttribute('autocomplete', 'nickname');
    input.spellcheck = false;
    input.enterKeyHint = 'done';
    input.setAttribute('aria-label', 'Your name for the leaderboard');
    input.style.width = `${options.width}px`;
    input.style.height = `${FIELD_HEIGHT}px`;
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        options.onSubmit();
      } else if (event.key === 'Escape') {
        input.blur();
      }
    });
    this.#input = input;
    // Placed by its top-left corner: Phaser measures DOM elements without their borders,
    // so centring it with an origin of 0.5 would put it a few pixels off.
    this.element = scene.add.dom(options.x - options.width / 2, options.y - FIELD_HEIGHT / 2, input).setOrigin(0, 0);
  }

  get value(): string {
    return this.#input.value;
  }

  get enabled(): boolean {
    return this.#enabled;
  }

  setEnabled(enabled: boolean): void {
    this.#enabled = enabled;
    this.#input.disabled = !enabled;
  }

  setVisible(visible: boolean): void {
    this.element.setVisible(visible);
    if (!visible) {
      this.#input.blur();
    }
  }

  setFocused(focused: boolean): void {
    this.#input.classList.toggle('is-focused', focused);
  }

  /** Puts the text cursor in the field. */
  activate(): void {
    if (this.#enabled) {
      this.#input.focus();
      this.#input.select();
    }
  }

  blur(): void {
    this.#input.blur();
  }
}
