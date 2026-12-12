import type {PoolClient} from 'pg';
import {mediaUrl} from './infrastructure.js';
import {assert} from './security.js';

export const cataloguePhoto=/^\/api\/v1\/(?:seed|assets)\/(?:city|country|avatar)\/[a-z0-9-]+\.(?:jpg|png|svg)$/;

export async function checkUploads(c:PoolClient,owner:string,images:string[]){
 const ids=new Set<string>();
 for(const url of images){
  if(cataloguePhoto.test(url))continue;
  const id=url.split('/').at(-1);
  assert(id&&/^[a-f0-9-]{36}$/i.test(id)&&mediaUrl(id)===url,400,'INVALID_UPLOAD','Use a photo uploaded to YoTrip');
  ids.add(id);
 }
 if(!ids.size)return;
 const files=await c.query("SELECT id FROM files WHERE id=ANY($1::text[]) AND user_id=$2 AND purpose='public'",[[...ids],owner]);
 assert(files.rowCount===ids.size,400,'INVALID_UPLOAD','Choose your own uploaded photos');
}
