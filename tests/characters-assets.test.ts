import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const publicRoot = fileURLToPath(new URL('../public/', import.meta.url));
test('selectable costume catalog has readable names, exact defaults and every atlas page on disk', () => {
  const index = JSON.parse(readFileSync(publicRoot + 'data/characters/index.json', 'utf8'));
  for (const summary of index.units) {
    assert.equal(typeof summary.name, 'string');
    const unit = JSON.parse(readFileSync(publicRoot + summary.url.slice(1), 'utf8'));
    assert.equal(unit.outfits.length, summary.outfitCount);
    assert.ok(unit.outfits.some((o: any) => o.id === summary.defaultOutfit));
    for (const o of unit.outfits) {
      assert.equal(typeof o.name, 'string');
      assert.ok(o.animations.some((a: any) => a.name === o.defaultAnimation));
      const atlas = readFileSync(publicRoot + o.actor.atlasUrl.slice(1), 'utf8');
      for (const line of atlas.split(/\r?\n/)) {
        if (/\.(png|jpg)$/i.test(line.trim()))
          assert.ok(
            existsSync(publicRoot + o.actor.atlasUrl.slice(1).replace(/[^/]+$/, '') + line.trim()),
            'Missing atlas page ' + line,
          );
      }
    }
  }
});
