// App icons kept between visits, so the app list opens with real icons instead of asking the daemon
// for each one again. Every failure degrades to "nothing stored".

const DB = "teesim-icons";
const STORE = "icons";
const KEEP_MS = 60 * 864e5;

let opening = null;
function open() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return opening;
}

// Map(key -> { url, at }). Icons not seen for a while belong to apps that are gone; drop them.
export async function loadIcons() {
  const icons = new Map();
  try {
    const db = await open();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const request = tx.objectStore(STORE).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (Date.now() - cursor.value.at > KEEP_MS) cursor.delete();
        else icons.set(cursor.key, cursor.value);
        cursor.continue();
      };
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch (error) {
    console.warn("[icons] nothing stored:", error);
  }
  return icons;
}

export async function saveIcon(key, entry) {
  try {
    const db = await open();
    db.transaction(STORE, "readwrite").objectStore(STORE).put(entry, key);
  } catch { /* only costs a refetch next visit */ }
}
