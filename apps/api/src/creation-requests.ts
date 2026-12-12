import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import type {Row} from './db.js';
import {assert,sha256} from './security.js';

export const creationRequestId=z.string().regex(/^[a-f0-9]{32}$/i).transform(id=>id.toLowerCase()).optional();
export async function reserveCreation(c:PoolClient,actor:Row,operation:'group'|'post'|'comment'|'report',requestId:string|undefined,payload:unknown){
 const id=randomUUID();
 if(!requestId)return {id,created:true};
 const hash=sha256(JSON.stringify(payload));
 const key=[actor.id,operation,requestId];
 const claim=await c.query(`INSERT INTO creation_requests(user_id,operation,request_id,payload_hash,resource_id)
  VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,[...key,hash,id]);
 if(claim.rowCount)return {id,created:true};
 // The unique key waits for the winning transaction, including the resource insert.
 const {rows:[previous]}=await c.query('SELECT resource_id,payload_hash FROM creation_requests WHERE user_id=$1 AND operation=$2 AND request_id=$3',key);
 assert(previous&&previous.payload_hash===hash,409,'CREATION_REQUEST_CONFLICT','This request ID was used with different content');
 return {id:previous.resource_id as string,created:false};
}
