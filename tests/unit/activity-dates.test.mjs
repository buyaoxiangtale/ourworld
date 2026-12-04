import assert from 'node:assert/strict';
import {test} from 'node:test';
import {formatDate} from '../../apps/web/src/i18n.ts';

test('activity timestamps show complete minutes and hours',()=>{
 const now=new Date(2026,11,4,10,30);
 const at=(hour,minute)=>new Date(2026,11,4,hour,minute).toISOString();
 assert.equal(formatDate(at(8,15),'zh',now),'2小时前');
 assert.equal(formatDate(at(9,30),'en',now),'1 hour ago');
 assert.equal(formatDate(at(9,31),'zh',now),'59分钟前');
 assert.equal(formatDate(at(10,15),'zh',now),'15分钟前');
 assert.equal(formatDate(at(10,29),'en',now),'1 minute ago');
 assert.equal(formatDate(new Date(2026,11,4,10,29,59).toISOString(),'zh',now),'0分钟前');
 assert.equal(formatDate(at(10,31),'en',now),'0 minutes ago');
});

test('activity timestamps count full 24-hour periods and switch to dates after eight',()=>{
 const now=new Date(2026,11,4,0,30);
 const minutesAgo=minutes=>new Date(now.getTime()-minutes*60_000).toISOString();
 const day=24*60;
 assert.equal(formatDate(minutesAgo(40),'zh',now),'40分钟前');
 assert.equal(formatDate(minutesAgo(5*60),'zh',now),'5小时前');
 assert.equal(formatDate(minutesAgo(day-1),'en',now),'23 hours ago');
 assert.equal(formatDate(minutesAgo(day),'zh',now),'1天前');
 assert.equal(formatDate(minutesAgo(2*day-1),'en',now),'1 day ago');
 assert.equal(formatDate(minutesAgo(2*day),'en',now),'2 days ago');
 assert.equal(formatDate(minutesAgo(8*day-1),'en',now),'7 days ago');
 assert.equal(formatDate(minutesAgo(8*day),'zh',now),'2026年11月26日');
 assert.equal(formatDate(minutesAgo(8*day),'en',now),'26 Nov 2026');
 assert.equal(formatDate('','zh',now),'');
});

test('less than 24 hours across a daylight saving transition still displays hours',t=>{
 const original=process.env.TZ;
 process.env.TZ='America/New_York';
 t.after(()=>{if(original===undefined)delete process.env.TZ;else process.env.TZ=original;});
 const now=new Date('2026-03-09T04:05:00Z');
 assert.equal(formatDate('2026-03-08T05:00:00Z','en',now),'23 hours ago');
});
