import assert from 'node:assert/strict';
import test from 'node:test';
import {AtlasAttachmentLoader, FakeTexture, MeshAttachment, SkeletonJson, TextureAtlas} from '@esotericsoftware/spine-core';
import {useAtlasDimensions} from '../src/actors/atlas-size.ts';

function parseMeshes(atlas: TextureAtlas) {
  const attachments = Object.fromEntries(atlas.regions.map(({name}) => [name, {
    type: 'mesh', vertices: [0, 0, 1, 0, 1, 1, 0, 1], uvs: [0, 0, 1, 0, 1, 1, 0, 1],
    triangles: [0, 1, 2, 2, 3, 0], hull: 4,
  }]));
  const data = new SkeletonJson(new AtlasAttachmentLoader(atlas)).readSkeletonData({
    bones: [{name: 'root'}], slots: [{name: 'slot', bone: 'root'}],
    skins: [{name: 'default', attachments: {slot: attachments}}],
  });
  return (name: string) => {
    const mesh = data.defaultSkin!.getAttachment(0, name);
    assert.ok(mesh instanceof MeshAttachment);
    const {width, height} = atlas.findRegion(name)!.page;
    return Array.from(mesh.uvs, (uv, index) => uv * (index % 2 ? height : width));
  };
}

test('a matching atlas keeps its original texture and mesh coordinates', () => {
  const atlas = new TextureAtlas('page.png\nsize:128,256\nface\nbounds:8,16,32,48');
  const texture = new FakeTexture({width: 128, height: 256} as ImageBitmap);
  atlas.pages[0].setTexture(texture);
  useAtlasDimensions(atlas);
  assert.equal(atlas.pages[0].texture, texture);
  assert.deepEqual(parseMeshes(atlas)('face'), [8, 16, 40, 16, 40, 64, 8, 64]);
});

test('a vertically resized page uses atlas units when the parser first computes mesh UVs', () => {
  const atlas = new TextureAtlas('page.png\nsize:2048,704\nface\nbounds:1411,407,295,194\nrotate:90');
  const texture = new FakeTexture({width: 2048, height: 512} as ImageBitmap);
  atlas.pages[0].setTexture(texture);
  // Spine stores the generated UVs on parse, so correcting the atlas later
  // must not be mistaken for fixing an already cached skeleton.
  const stale = parseMeshes(atlas);
  assert.ok(stale('face')[1] > 704);
  useAtlasDimensions(atlas);
  const points = parseMeshes(atlas)('face');
  [1411, 702, 1411, 407, 1605, 407, 1605, 702].forEach((value, index) =>
    assert.ok(Math.abs(points[index] - value) < 0.001));
  assert.ok(stale('face')[1] > 704);
});

test('trimmed, rotated meshes use per-page dimensions without mutating shared render textures', () => {
  const atlas = new TextureAtlas([
    'first.png', 'size:128,256', 'a', 'bounds:32,48,64,40', 'offsets:2,3,72,48', 'rotate:90',
    '', 'second.png', 'size:256,128', 'b', 'bounds:32,48,64,40', 'offsets:2,3,72,48', 'rotate:180',
    'c', 'bounds:32,48,64,40', 'offsets:2,3,72,48', 'rotate:270',
  ].join('\n'));
  const image = Object.freeze({width: 512, height: 512}) as ImageBitmap;
  const texture = new FakeTexture(image);
  for (const page of atlas.pages) page.setTexture(texture);
  useAtlasDimensions(atlas);
  const firstPass = atlas.pages.map(page => page.texture);
  useAtlasDimensions(atlas);
  atlas.pages.forEach((page, i) => assert.equal(page.texture, firstPass[i]));
  const points = parseMeshes(atlas);
  assert.deepEqual(points('a'), [27, 114, 27, 42, 75, 42, 75, 114]);
  assert.deepEqual(points('b'), [98, 93, 26, 93, 26, 45, 98, 45]);
  assert.deepEqual(points('c'), [77, 46, 77, 118, 29, 118, 29, 46]);
  assert.equal(texture.getImage(), image);
  for (const region of atlas.regions) assert.equal(region.texture, texture);
});
