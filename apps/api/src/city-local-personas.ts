import {createHash} from 'node:crypto';
import type { Localized } from '@yotrip/contracts';

export const localPersonas = [
 {tags:['街区漫步 · Walking','建筑 · Architecture'],bio:'出门前，我习惯在地图上圈一个街区。路上遇到喜欢的门廊，就把它画在小本子上。',english:'I pick one neighbourhood and sketch the doorways I find along the way.',tip:'挑一个街区，沿一条街走出去，再换一条街走回来。',enTip:'Pick one neighbourhood, walk out along one street and return along a parallel one.'},
 {tags:['市集 · Markets','料理 · Cooking'],bio:'我逛市集总会先走一圈，看看大家的篮子里装着什么，再决定今晚做什么菜。',english:'At a market I look at what people are taking home before I plan dinner.',tip:'先逛一圈市集，挑一种没见过的食材，再找个地方慢慢吃午餐。',enTip:'Browse a market, pick an unfamiliar ingredient, and leave time for lunch nearby.'},
 {tags:['摄影 · Photography','光影 · Light'],bio:'散步时我会在同一个街角停两次，去的时候看建筑，回来的时候看影子。',english:'I stop at the same corner twice: once for the buildings and once for the shadows.',tip:'傍晚选一个可以停留的街角，从同一个位置拍两张光线变化的照片。',enTip:'Choose a street corner in the late afternoon and photograph the changing light from the same spot.'},
 {tags:['书店 · Bookshops','阅读 · Reading'],bio:'我喜欢从书店的本地书架认识一座城。有时夹在书里的一张小地图就够安排半天。',english:'The local shelf in a bookshop is my favourite introduction to a city.',tip:'从一家书店的本地书架开始，选一本城市小册子，沿途找一个读到的地方。',enTip:'Start at a bookshop’s local shelf, pick up a city booklet, and walk to a place you read about.'},
 {tags:['公园 · Parks','写生 · Sketching'],bio:'我随身带一支铅笔。找到一张舒服的长椅，就给眼前的树和来往的人画张速写。',english:'I carry a pencil and look for a quiet bench to sketch trees and passing people.',tip:'找一座离住处近的公园，先走半圈，再留十分钟坐下来写生。',enTip:'Choose a park near where you are staying, walk a short loop, and take ten minutes to sketch.'},
] as const;

export function cityLocalIds(cityId:string):string[] {
 const key=createHash('sha256').update(cityId).digest('hex').slice(0,32);
 return localPersonas.map((_,index)=>`city-local-${key}-${index+1}`);
}

// Only these provisioned, non-login identities participate in automatic replies.
export function localPersonaIndex(id:string):number|null {
 const match=/^city-local-[a-f0-9]{32}-([1-5])$/.exec(id);
 return match ? Number(match[1])-1 : null;
}

export function localReply(index:number,city:Localized,body:string):string {
 const zh=/\p{Script=Han}/u.test(body);
 let topic=index;
 if(/美食|市集|吃|餐|food|market|eat|lunch/i.test(body))topic=1;
 else if(/摄影|拍照|相机|照片|photograph|photo|camera/i.test(body))topic=2;
 else if(/书店|读书|book|read/i.test(body))topic=3;
 else if(/公园|树|写生|park|sketch|garden/i.test(body))topic=4;
 else if(/漫步|散步|街区|建筑|walk|architecture|neighbou?rhood/i.test(body))topic=0;
 if(/预订|预约|见面|付款|book a|reservation|meet up|payment/i.test(body))return zh?'我只能陪你模拟聊旅行，不能见面或接受预订。你想聊哪种路线？':'I can chat about sample itineraries, but can’t meet up or take bookings. What kind of route interests you?';
 if(/半天|小时|half a day|hour/i.test(body))return zh?`时间有限的话，在${city.zh}可以只选一站。${localPersonas[topic].tip}`:`For a short visit to ${city.en}, plan just one stop. ${localPersonas[topic].enTip}`;
 if(/谢谢|thank/i.test(body))return zh?'不客气，祝你一路都有新的发现！':'You’re welcome. Enjoy exploring!';
 return zh?`在${city.zh}，我会这样安排：${localPersonas[topic].tip} 你想花一两个小时，还是留出半天？`:`For ${city.en}, here’s a sample idea: ${localPersonas[topic].enTip} Do you have an hour or two, or half a day?`;
}
