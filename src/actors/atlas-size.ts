import type { TextureAtlas } from '@esotericsoftware/spine-core';

/**
 * Some shipped atlases describe the uncompressed layout, while their PNGs
 * were resized independently on each axis. Spine 4.1 computes the region
 * origin from the layout, but mesh offsets from page.texture.getImage().
 * Use one coordinate system before parsing the skeleton. Rendering still
 * samples region.texture, which keeps the original Pixi texture and image.
 */
export function useAtlasDimensions(atlas: TextureAtlas | undefined | null): void {
  if (!atlas?.pages) return;
  for (const page of atlas.pages) {
    const { width, height, texture } = page;
    if (!texture || !(width > 0 && height > 0)) continue;
    const image = texture.getImage();
    if (!image || (image.width === width && image.height === height)) continue;
    const size = { width, height };
    // Page-local view only. Another atlas may share the physical texture.
    page.texture = Object.create(texture, { getImage: { value: () => size } });
  }
}
