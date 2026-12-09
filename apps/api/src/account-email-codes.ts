import { createHmac, randomInt, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { config, requireSecret } from './config.js';
import { query } from './db.js';
import { limit, sendMail } from './infrastructure.js';

export const accountEmail = z.string().trim().toLowerCase().email().max(254);
export const emailCode = z.string().trim().regex(/^\d{6}$/);
type Purpose = 'register'|'verify'|'reset'|'close';

const titles: Record<Purpose,string> = {
 register:'Registration / 注册',
 verify:'Email verification / 邮箱验证',
 reset:'Password reset / 重置密码',
 close:'Account closure / 注销账号',
};
const digest=(...parts:string[])=>createHmac('sha256',requireSecret()).update(JSON.stringify(parts)).digest('hex');
const keyFor=(purpose:Purpose,email:string,userId='')=>digest('account-email-key',purpose,email,userId);

export async function limitEmailCodes(purpose:Purpose,email:string){
 await limit(`${config.stateNamespace}:account-email:${digest('email-limit',purpose,email)}`,6,3600);
}

export async function issueEmailCode(purpose:Purpose,email:string,userId?:string){
 const key=keyFor(purpose,email,userId);
 const code=String(randomInt(1_000_000)).padStart(6,'0');
 const salt=randomUUID();
 const hash=`${salt}:${digest('account-email-code',key,salt,code)}`;
 const rows=await query(`INSERT INTO account_email_codes(challenge_key,code_hash,expires_at)
  VALUES($1,$2,now()+interval '10 minutes')
  ON CONFLICT(challenge_key) DO UPDATE SET code_hash=$2,sent_at=now(),expires_at=now()+interval '10 minutes',attempts=0,consumed=false
  WHERE account_email_codes.sent_at<=now()-interval '60 seconds' RETURNING challenge_key`,[key,hash]);
 if(!rows.length)return;
 try{
  await sendMail(email,`YoTrip · ${titles[purpose]}`,
   `验证码 / Code: ${code}\n\n10 分钟内有效，仅限本次操作。请勿分享验证码。\nValid for 10 minutes and only for this action. Do not share this code.`);
 }catch(error){
  await query('DELETE FROM account_email_codes WHERE challenge_key=$1 AND code_hash=$2',[key,hash]);
  throw error;
 }
 await query("DELETE FROM account_email_codes WHERE expires_at<now()-interval '1 day'");
}

export async function consumeEmailCode(c:PoolClient,purpose:Purpose,email:string,code:string,userId?:string){
 const key=keyFor(purpose,email,userId);
 const row=(await c.query(`SELECT code_hash FROM account_email_codes WHERE challenge_key=$1
  AND NOT consumed AND attempts<5 AND expires_at>clock_timestamp() FOR UPDATE`,[key])).rows[0];
 if(!row)return false;
 const salt=(row.code_hash as string).split(':')[0];
 const hash=`${salt}:${digest('account-email-code',key,salt,code)}`;
 // Failed attempts commit with the surrounding transaction and count towards the limit.
 const {rows:[result]}=await c.query(`UPDATE account_email_codes SET attempts=attempts+1,consumed=code_hash=$2
  WHERE challenge_key=$1 AND expires_at>clock_timestamp() RETURNING consumed`,[key,hash]);
 return result?.consumed===true;
}

export async function invalidateAccountEmailCodes(c:PoolClient,email:string,userId:string){
 await c.query('DELETE FROM account_email_codes WHERE challenge_key=ANY($1::text[])',
  [[keyFor('verify',email,userId),keyFor('reset',email,userId),keyFor('close',email,userId)]]);
}
