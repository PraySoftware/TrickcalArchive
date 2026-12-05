import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {reserveBudget,SCHEMA} from '../src/budget.mjs';
function fixture(){const db=new DatabaseSync(':memory:');db.exec(SCHEMA);return {exec(query,...args){return {toArray:()=>db.prepare(query).all(...args)}}}}
const env={ORIGIN_DAILY_LIMIT:'3',ORIGIN_DAILY_BYTES:'10'};
test('atomic reservation limits request count and declared source bytes',()=>{const sql=fixture();assert.equal(reserveBudget(sql,env,4,0),true);assert.equal(reserveBudget(sql,env,4,0),true);assert.equal(reserveBudget(sql,env,3,0),false);assert.equal(reserveBudget(sql,env,2,0),true);assert.equal(reserveBudget(sql,env,0,0),false)});
test('UTC day resets both counters and an old clock cannot refund capacity',()=>{const sql=fixture();assert.equal(reserveBudget(sql,env,10,0),true);assert.equal(reserveBudget(sql,env,1,0),false);assert.equal(reserveBudget(sql,env,10,86400000),true);assert.equal(reserveBudget(sql,env,1,0),false)});
test('zero/invalid limits or oversized reservations fail closed',()=>{for(const e of [{...env,ORIGIN_DAILY_LIMIT:'0'},{...env,ORIGIN_DAILY_BYTES:'0'},{...env,ORIGIN_DAILY_BYTES:'NaN'}])assert.equal(reserveBudget(fixture(),e,1,0),false);assert.equal(reserveBudget(fixture(),env,11,0),false)});
