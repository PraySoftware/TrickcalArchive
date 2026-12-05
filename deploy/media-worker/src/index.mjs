import {DurableObject} from 'cloudflare:workers';
import manifest from '../private/manifest.json';
import {createMediaHandler} from './media.mjs';
import {SCHEMA,reserveBudget} from './budget.mjs';
export class OriginBudget extends DurableObject {
 constructor(ctx,env){super(ctx,env);this.ctx=ctx;this.env=env;ctx.storage.sql.exec(SCHEMA);}
 async reserve(bytes){return reserveBudget(this.ctx.storage.sql,this.env,bytes);}
}
export default {fetch:createMediaHandler(manifest)};
