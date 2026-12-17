// 後台：Firestore 本機離線快取（IndexedDB）。斷網時仍可看上次的名單，核對／人工報到先存本機，恢復網路自動補傳
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
globalThis.__lgMkDb = app => {
  try { return initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
  catch (e) { console.warn(e); return initializeFirestore(app, {}); }
};
