import {z} from 'zod';
import {ApiError,assert} from './security.js';

export const text=(max=1000)=>z.string().trim().min(1).max(max);
export const url=z.string().max(2000).refine(x=>!x||/^https?:\/\//.test(x),'Use an HTTP(S) URL');

const timeCursor=z.tuple([z.string().datetime(),text(100)]);
export function readTimeCursor(cursor:unknown,resource:string):[string,string]|[null,null]{
 if(cursor===undefined)return [null,null];
 assert(typeof cursor==='string'&&/^[a-zA-Z0-9_-]{1,250}$/.test(cursor),400,'INVALID_CURSOR',`Invalid ${resource} cursor`);
 let value:unknown;
 try{value=JSON.parse(Buffer.from(cursor,'base64url').toString('utf8'));}catch{throw new ApiError(400,'INVALID_CURSOR',`Invalid ${resource} cursor`);}
 const parsed=timeCursor.safeParse(value);
 assert(parsed.success,400,'INVALID_CURSOR',`Invalid ${resource} cursor`);
 return parsed.data;
}
