/*
  طبقة تخزين محلية بسيطة فوق IndexedDB.
  تحفظ البيانات على جهاز المستخدم فقط. لا ترفعها لأي مكان.
*/
const DB = (() => {
  const NAME = 'dawwerli';
  const STORE = 'kv';
  let dbPromise = null;

  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return dbPromise;
  }

  async function run(mode, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const store = tx.objectStore(STORE);
      const req = action(store);
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  return {
    async get(key) {
      const value = await run('readonly', s => s.get(key));
      return value === undefined ? null : value;
    },
    set(key, value) {
      return run('readwrite', s => s.put(value, key));
    },
    del(key) {
      return run('readwrite', s => s.delete(key));
    },
    clear() {
      return run('readwrite', s => s.clear());
    }
  };
})();
