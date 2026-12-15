import type * as Phaser from 'phaser';
import { svgMarkup, type ArtPiece } from './art';

/*
 * Rasterises the SVG art into textures. Phaser's own SVG loader fetches with
 * XHR, which the page's Content Security Policy rightly refuses for data
 * URLs, so the images are decoded directly instead.
 */
export function addSvgTextures(textures: Phaser.Textures.TextureManager, pieces: readonly ArtPiece[]): Promise<void> {
  const jobs = pieces.map(
    (piece) =>
      new Promise<void>((resolve, reject) => {
        if (textures.exists(piece.key)) {
          resolve();
          return;
        }
        const image = new Image(piece.width, piece.height);
        image.onload = () => {
          textures.addImage(piece.key, image);
          resolve();
        };
        image.onerror = () => reject(new Error(`Could not draw the "${piece.key}" texture`));
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup(piece))}`;
      }),
  );
  return Promise.all(jobs).then(() => undefined);
}
