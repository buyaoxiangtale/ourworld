import type {Pool,PoolClient} from 'pg';
import type {Row} from './db.js';

export async function audit(c:PoolClient|Pool,actor:Row,action:string,id:string,reason:string):Promise<void>{
 await c.query('INSERT INTO audit(actor_id,action,target_id,reason) VALUES($1,$2,$3,$4)',[actor.id,action,id,reason]);
}
