type Box={type:string;start:number;end:number};

function* boxes(buffer:Buffer,start:number,end:number):Generator<Box>{
 while(start<end){
  if(end-start<8)return;
  let size=buffer.readUInt32BE(start);
  const type=buffer.toString('ascii',start+4,start+8);
  let header=8;
  if(size===1){
   if(end-start<16||buffer.readUInt32BE(start+8)!==0)return;
   size=buffer.readUInt32BE(start+12);
   header=16;
  }else if(size===0){
   size=end-start;
  }
  if(size<header||start+size>end)return;
  yield {type,start:start+header,end:start+size};
  start+=size;
 }
}

function findBox(buffer:Buffer,parent:Box,type:string){
 for(const box of boxes(buffer,parent.start,parent.end))if(box.type===type)return box;
}

export function isMp4Video(buffer:Buffer):boolean{
 const top=boxes(buffer,0,buffer.length);
 const file=top.next().value as Box|undefined;
 if(file?.type!=='ftyp'||file.end-file.start<8||buffer.toString('ascii',file.start,file.start+4)==='qt  ')return false;
 let movie:Box|undefined,hasData=false;
 for(const box of top){
  if(box.type==='moov')movie=box;
  if(box.type==='mdat'&&box.end>box.start)hasData=true;
 }
 if(!movie||!hasData)return false;
 for(const track of boxes(buffer,movie.start,movie.end)){
  if(track.type!=='trak')continue;
  const media=findBox(buffer,track,'mdia');
  const handler=media&&findBox(buffer,media,'hdlr');
  if(handler&&handler.end-handler.start>=12&&buffer.toString('ascii',handler.start+8,handler.start+12)==='vide')return true;
 }
 return false;
}

export function videoBytes(range:string|undefined,size:number){
 const match=range?.match(/^bytes=(\d*)-(\d*)$/i);
 if(!match||!match[1]&&!match[2])return undefined;
 const start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]));
 const end=match[1]&&match[2]?Math.min(size-1,Number(match[2])):size-1;
 return start<=end?{start,end}:null;
}
