// A resume chosen on the landing page has to survive the sign-in round trip, so it is
// parked in IndexedDB (a File is structured-cloneable) and picked up by /start.
const DB_NAME = "prepath";
const STORE = "pending";
const KEY = "resume";

type Pending = { blob: File; name: string; size: number; type: string };

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("no-indexeddb"));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function stashFile(file: File): Promise<boolean> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const record: Pending = { blob: file, name: file.name, size: file.size, type: file.type };
      tx.objectStore(STORE).put(record, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function peekFile(): Promise<File | null> {
  try {
    const db = await openDb();
    const record = await new Promise<Pending | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).get(KEY);
      request.onsuccess = () => resolve(request.result as Pending | undefined);
      request.onerror = () => reject(request.error);
    });
    db.close();
    if (!record?.blob) return null;
    return record.blob instanceof File ? record.blob : new File([record.blob], record.name, { type: record.type });
  } catch {
    return null;
  }
}

export async function clearFile(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    /* nothing to clear */
  }
}
