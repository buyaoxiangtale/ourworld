const maxTiles = 160;
const maxAge = 7 * 24 * 60 * 60 * 1000;
const storeName = 'tiles';
type StoredTile = {key: string; bytes: ArrayBuffer; savedAt: number};

// IndexedDB also works on the HTTP deployment. Failure leaves the in-memory cache usable.
export function createCityTileCache() {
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

  const read = async (key: string): Promise<ArrayBuffer | undefined> => {
    const db = await open();
    if (!db) return;
    return new Promise<ArrayBuffer | undefined>(resolve => {
      const request = db.transaction(storeName).objectStore(storeName).get(key);
      request.onsuccess = () => {
        const tile = request.result as StoredTile | undefined;
        resolve(tile && Date.now() - tile.savedAt < maxAge ? tile.bytes : undefined);
      };
      request.onerror = () => resolve(undefined);
    }).catch(() => undefined);
  };

  const write = async (key: string, bytes: ArrayBuffer) => {
    const db = await open();
    if (!db || bytes.byteLength > 512 * 1024) return;
    try {
      const store = db.transaction(storeName, 'readwrite').objectStore(storeName);
      const savedAt = Date.now();
      store.put({key, bytes, savedAt} satisfies StoredTile);
      const count = store.count();
      count.onsuccess = () => {
        let excess = count.result - maxTiles;
        const oldest = store.index('savedAt').openCursor();
        oldest.onsuccess = () => {
          const cursor = oldest.result;
          if (!cursor || (excess <= 0 && Number(cursor.key) >= savedAt - maxAge)) return;
          cursor.delete();
          excess--;
          cursor.continue();
        };
      };
    } catch { /* Storage can be disabled or full. */ }
  };
  return {read, write};
}
