import type * as Phaser from 'phaser';
import { FONT_SANS } from './layout';

/*
 * Floating numbers ("+25", "20") are drawn once per distinct text, colour and
 * size into a small canvas texture and then shown with plain images. Creating
 * a Phaser Text for every hit would re-render text and upload a texture each
 * time, which is too slow on a Raspberry Pi with dozens of pests on screen.
 */
export function labelTexture(textures: Phaser.Textures.TextureManager, text: string, color: string, size: number): string {
  const key = `label:${size}:${color}:${text}`;
  if (textures.exists(key)) {
    return key;
  }
  const font = `bold ${size}px ${FONT_SANS}`;
  const canvas = document.createElement('canvas');
  const measure = canvas.getContext('2d');
  if (measure === null) {
    return '__MISSING';
  }
  measure.font = font;
  const outline = Math.max(3, Math.round(size / 5));
  canvas.width = Math.ceil(measure.measureText(text).width) + outline * 2 + 2;
  canvas.height = Math.ceil(size * 1.35) + outline * 2;
  // Resizing the canvas resets its state, so set the font again.
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    return '__MISSING';
  }
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = outline;
  ctx.strokeStyle = 'rgba(6, 10, 22, 0.85)';
  ctx.strokeText(text, canvas.width / 2, canvas.height / 2);
  ctx.fillStyle = color;
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);
  textures.addCanvas(key, canvas);
  return key;
}
