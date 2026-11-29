import type {DecodeResult,TileCoordinates,TileData} from './city-tile';

export function createCityTileDecoder(){
 let worker:Worker|undefined;
 const pending=new Map<number,(data?:TileData)=>void>();
 let nextId=0;
 try{
  worker=new Worker(new URL('./city-tile-worker.ts',import.meta.url),{type:'module'});
  worker.onmessage=(event:MessageEvent<DecodeResult>)=>{
   const {id,data}=event.data;
   pending.get(id)?.(data);
   pending.delete(id);
  };
  worker.onerror=()=>{
   worker?.terminate();
   worker=undefined;
   for(const finish of pending.values())finish();
   pending.clear();
  };
 }catch{
  // The inline decoder also supports browsers where workers are unavailable.
 }
 return async(bytes:ArrayBuffer,tile:TileCoordinates,radius:number)=>{
  if(worker){
   const decoder=worker;
   const id=++nextId;
   const data=await new Promise<TileData|undefined>(resolve=>{
    pending.set(id,resolve);
    // Keep the original buffer so a worker startup failure can fall back inline.
    decoder.postMessage({id,bytes,tile,radius});
   });
   if(data)return data;
   if(worker)throw new Error('Invalid city tile');
  }
  const {decodeCityTile}=await import('./city-tile');
  return decodeCityTile(bytes,tile,radius);
 };
}
