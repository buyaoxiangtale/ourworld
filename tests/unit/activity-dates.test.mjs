import assert from 'node:assert/strict';
import {test} from 'node:test';
import {formatDate,formatMessageTime} from '../../apps/web/src/i18n.ts';

test('activity timestamps show complete minutes and hours',()=>{
 const now=new Date(2026,11,4,10,30);
 const at=(hour,minute)=>new Date(2026,11,4,hour,minute).toISOString();
 assert.equal(formatDate(at(8,15),'zh',now),'2小时前');
 assert.equal(formatDate(at(9,30),'en',now),'1 hour ago');
 assert.equal(formatDate(at(9,31),'zh',now),'59分钟前');
 assert.equal(formatDate(at(10,15),'zh',now),'15分钟前');
 assert.equal(formatDate(at(10,29),'zh',now),'1分钟前');
 assert.equal(formatDate(at(10,29),'en',now),'1 minute ago');
 const withinOneMinute=new Date(now.getTime()-59_999).toISOString();
 assert.equal(formatDate(withinOneMinute,'zh',now),'刚刚');
 assert.equal(formatDate(withinOneMinute,'en',now),'Just now');
 assert.equal(formatDate(now.toISOString(),'zh',now),'刚刚');
 assert.equal(formatDate(at(10,31),'en',now),'Just now');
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

test('message time uses the reader’s calendar day and always includes hours and minutes',t=>{
 const original=process.env.TZ;
 t.after(()=>{if(original===undefined)delete process.env.TZ;else process.env.TZ=original;});
 const now=new Date('2026-12-04T16:30:00Z');
 process.env.TZ='Asia/Shanghai';
 assert.equal(formatMessageTime('2026-12-04T16:00:00Z','zh',now),'00:00');
 assert.equal(formatMessageTime('2026-12-04T15:50:00Z','zh',now),'昨天 23:50');
 assert.equal(formatMessageTime('2026-12-03T10:15:00Z','zh',now),'12月3日 18:15');
 assert.equal(formatMessageTime('2025-12-03T10:15:00Z','zh',now),'2025年12月3日 18:15');
 process.env.TZ='America/Los_Angeles';
 assert.equal(formatMessageTime('2026-12-04T15:50:00Z','en',now),'07:50');
 assert.equal(formatMessageTime('2026-12-03T10:15:00Z','en',now),'Yesterday 02:15');
 assert.equal(formatMessageTime('2026-12-02T17:05:00Z','en',now),'2 Dec, 09:05');
 assert.equal(formatMessageTime('2025-12-02T17:05:00Z','en',now),'2 Dec 2025, 09:05');
 assert.equal(formatMessageTime('','zh',now),'');
});

test('message times omit the year according to the reader’s local New Year',t=>{
 const original=process.env.TZ;
 t.after(()=>{if(original===undefined)delete process.env.TZ;else process.env.TZ=original;});
 const now=new Date('2026-12-31T18:00:00Z');
 const earlier='2026-12-29T12:15:00Z';
 const recent='2026-12-31T10:10:00Z';
 process.env.TZ='Asia/Shanghai';
 assert.equal(formatMessageTime(earlier,'zh',now),'2026年12月29日 20:15');
 assert.equal(formatMessageTime(recent,'zh',now),'昨天 18:10');
 process.env.TZ='America/Los_Angeles';
 assert.equal(formatMessageTime(earlier,'en',now),'29 Dec, 04:15');
 assert.equal(formatMessageTime(recent,'en',now),'02:10');
});

test('yesterday means the previous calendar day across both daylight saving changes',t=>{
 const original=process.env.TZ;
 process.env.TZ='America/New_York';
 t.after(()=>{if(original===undefined)delete process.env.TZ;else process.env.TZ=original;});
 assert.equal(formatMessageTime('2026-03-08T05:00:00Z','en',new Date('2026-03-09T04:05:00Z')),'Yesterday 00:00');
 assert.equal(formatMessageTime('2026-11-01T04:00:00Z','en',new Date('2026-11-02T05:05:00Z')),'Yesterday 00:00');
});
