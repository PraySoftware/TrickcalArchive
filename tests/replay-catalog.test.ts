import test from 'node:test';
import assert from 'node:assert/strict';
import {replayChapter} from '../src/engine/replay-catalog.ts';

const main={uid:101001,title:'主线',episodes:[{uid:101001001,title:'序章'},{uid:101001002,title:'下一篇'}]};
const preview={uid:116003,title:'黄油大崩溃预告',episodes:[{uid:116003001,title:'黄油大崩溃预告'}]};
test('a prepared preview resolves its own chapter independently of catalogue order',()=>{
 for(const chapters of [[main,preview],[preview,main]])assert.equal(replayChapter({chapters},116003001),preview);
 assert.equal(replayChapter({chapters:[main,preview]},101001002),main);
});
test('an unprepared catalogue entry cannot fall back to the first chapter',()=>{
 assert.throws(()=>replayChapter({chapters:[main]},115002001),/尚未准备回放资源/);
});
