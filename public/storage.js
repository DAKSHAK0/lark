// Browser-only take storage. No recordings or scores are sent by this module.
const dbName = 'lark-practice-v1';
export const loadBook = () => {
  try {
    return JSON.parse(localStorage.getItem(dbName));
  } catch {
    return null;
  }
};
export function saveBook(data) {
  try {
    localStorage.setItem(dbName, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}
let connection;
async function run(mode, operation) {
  if (!connection)
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('takes');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  const db = await connection;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('takes', mode);
    const request = operation(tx.objectStore('takes'));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
  });
}
const unsaved = new Map();
export async function storeTake(id, take) {
  try {
    await run('readwrite', (os) => os.put(take, id));
    return true;
  } catch {
    unsaved.set(id, take);
    return false;
  }
}
export async function getTake(id) {
  return unsaved.get(id) || (await run('readonly', (os) => os.get(id)));
}
export async function deleteTake(id) {
  if (!unsaved.delete(id)) await run('readwrite', (os) => os.delete(id));
}
