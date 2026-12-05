import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('official titles retain the explicit collection sound-key and localized name-key join', () => {
  const library = JSON.parse(
    readFileSync(new URL('../public/data/library.json', import.meta.url), 'utf8'),
  );
  const evidence = JSON.parse(
    readFileSync(new URL('../docs/evidence/music-names.json', import.meta.url), 'utf8'),
  );
  const tracks = library.tracks.filter(
    (t: { labelBasis: string }) => t.labelBasis === 'official_game_record',
  );
  assert.equal(tracks.length, 48);
  for (const track of library.tracks.filter((t:{labelBasis:string})=>t.labelBasis!=='official_game_record')) {
    assert.equal(track.name, track.id.replace(/^BGM_/, '').replaceAll('_',' '));
  }
  for (const track of tracks) {
    const row = evidence.records.find(
      (r: { recordUid: number }) => r.recordUid === track.recordUid,
    );
    assert.equal(row.rawRow[6].toLowerCase(), track.id.toLowerCase());
    assert.equal(row.rawRow[0][2], track.nameKey);
    assert.equal(track.name, track.gameNames['zh-CN']);
    assert.equal(track.name, row.name);
  }
  const title = library.tracks.find((t: { id: string }) => t.id === 'BGM_TitleGL');
  assert.equal(title.name, '再来一点嘟嘟脸');
  assert.equal(title.filename, 'BGM_TitleGL.wav');
  assert.equal(evidence.unmatchedRecords[0].soundKey, 'BGM_Title');
  assert.ok(
    !tracks.some((t: { name: string }) => t.name === '捍卫梦境' || t.name === '空间奥德赛'),
  );
});
