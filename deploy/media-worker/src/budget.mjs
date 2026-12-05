export const SCHEMA='CREATE TABLE IF NOT EXISTS budget (slot INTEGER PRIMARY KEY, day INTEGER NOT NULL, used INTEGER NOT NULL, bytes INTEGER NOT NULL)';
export function reserveBudget(sql,env,bytes,now=Date.now()){
 const limit=Number(env.ORIGIN_DAILY_LIMIT),byteLimit=Number(env.ORIGIN_DAILY_BYTES);
 if(!/^\d+$/.test(env.ORIGIN_DAILY_LIMIT)||!/^\d+$/.test(env.ORIGIN_DAILY_BYTES)||!Number.isSafeInteger(limit)||!Number.isSafeInteger(byteLimit)||limit<=0||byteLimit<=0||!Number.isSafeInteger(bytes)||bytes<0||bytes>byteLimit)return false;
 const day=Math.floor(now/86400000);
 return sql.exec(`INSERT INTO budget(slot,day,used,bytes) VALUES(1,?,1,?) ON CONFLICT(slot) DO UPDATE SET used=CASE WHEN excluded.day>budget.day THEN 1 ELSE budget.used+1 END,bytes=CASE WHEN excluded.day>budget.day THEN excluded.bytes ELSE budget.bytes+excluded.bytes END,day=excluded.day WHERE excluded.day>budget.day OR(excluded.day=budget.day AND budget.used<? AND budget.bytes+excluded.bytes<=?) RETURNING used`,day,bytes,limit,byteLimit).toArray().length===1;
}
