import type {TileData} from './city-tile';

const maxTiles = 160;
const maxAge = 7 * 24 * 60 * 60 * 1000;
const storeName = 'tiles';
const maxTileBytes = 512 * 1024;
// Bump when decoder output changes. The raw tile remains usable across versions.
const geometryVersion = 3;
type CacheHit={bytes:ArrayBuffer;savedAt:number;data?:TileData};
type StoredTile = {
  key:string; bytes:ArrayBuffer; savedAt:number;
  decoded?:{version:number;radius:number;data:TileData};
};

// IndexedDB also works on the HTTP deployment. Failure leaves the in-memory cache usable.
export function createCityTileCache(radius:number) {
  let database: Promise<IDBDatabase | undefined> | undefined;
  const open = () => database ??= new Promise<IDBDatabase | undefined>(resolve => {
    const request = indexedDB.open('ourworld-city-tiles', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName, {keyPath: 'key'}).createIndex('savedAt', 'savedAt');
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); database = undefined; };
      resolve(request.result);
    };
    request.onerror = request.onblocked = () => resolve(undefined);
  }).catch(() => undefined);

  const read = async (key: string): Promise<CacheHit|undefined> => {
    const db = await open();
    if (!db) return;
    return new Promise<CacheHit|undefined>(resolve => {
      const request = db.transaction(storeName).objectStore(storeName).get(key);
      request.onsuccess = () => {
        const tile = request.result as StoredTile | undefined;
        if(!tile||Date.now()-tile.savedAt>=maxAge){resolve(undefined);return;}
        const {bytes,savedAt,decoded}=tile;
        resolve({bytes,savedAt,data:decoded?.version===geometryVersion&&decoded.radius===radius?decoded.data:undefined});
      };
      request.onerror = () => resolve(undefined);
    }).catch(() => undefined);
  };

  const write = async (key:string,bytes:ArrayBuffer,data:TileData,previousSavedAt?:number) => {
    if(bytes.byteLength>maxTileBytes)return;
    const geometryBytes=Object.values(data.geometry).reduce((sum,vertices)=>sum+vertices.byteLength,0);
    const labelBytes=data.labels.reduce((sum,label)=>sum+128+2*(label.en.length+label.zh.length),0);
    const decoded=bytes.byteLength+geometryBytes+labelBytes<=maxTileBytes?
      {version:geometryVersion,radius,data}:undefined;
    if(!decoded&&previousSavedAt!==undefined)return;
    const db=await open();
    if(!db)return;
    try {
      const store = db.transaction(storeName, 'readwrite').objectStore(storeName);
      const savedAt=previousSavedAt??Date.now();
      const entry={key,bytes,savedAt,decoded} satisfies StoredTile;
      if(previousSavedAt===undefined)store.put(entry);
      else{
        const current=store.get(key);
        current.onsuccess=()=>{
          if((current.result as StoredTile|undefined)?.savedAt===previousSavedAt)store.put(entry);
        };
        return;
      }
      const count = store.count();
      count.onsuccess = () => {
        let excess = count.result - maxTiles;
        const oldest = store.index('savedAt').openCursor();
        oldest.onsuccess = () => {
          const cursor = oldest.result;
          if (!cursor || (excess <= 0 && Number(cursor.key) >= Date.now() - maxAge)) return;
          cursor.delete();
          excess--;
          cursor.continue();
        };
      };
    } catch { /* Storage can be disabled or full. */ }
  };
  return {read, write, prepare:open};
}
