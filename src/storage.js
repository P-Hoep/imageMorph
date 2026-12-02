/**
 * Browser persistence layer (IndexedDB) for:
 *  - Remembering the active Source & Target selection across page reloads
 *  - Keeping a Recent Uploads library (up to 12 latest images) to quickly
 *    populate either Source or Target
 */

const DB_NAME = 'ImageMorphStudioDB';
const DB_VERSION = 1;
const STORE_LIBRARY = 'library';
const STORE_META = 'meta';
const MAX_LIBRARY_ITEMS = 12;

function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_LIBRARY)) {
        db.createObjectStore(STORE_LIBRARY, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Downscales an HTMLImageElement or HTMLCanvasElement to at most `maxDim` px
 * so it stays razor-sharp for 512x512 grids while keeping storage lightweight.
 */
function encodeImageForCache(source, maxDim = 768) {
  const sw = source.naturalWidth || source.width;
  const sh = source.naturalHeight || source.height;
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));

  const c = document.createElement('canvas');
  c.width = dw;
  c.height = dh;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, dw, dh);
  return c.toDataURL('image/jpeg', 0.9);
}

function encodeThumbForCache(source, thumbDim = 128) {
  const sw = source.naturalWidth || source.width;
  const sh = source.naturalHeight || source.height;
  const side = Math.min(sw, sh);
  const sx = (sw - side) * 0.5;
  const sy = (sh - side) * 0.5;

  const c = document.createElement('canvas');
  c.width = thumbDim;
  c.height = thumbDim;
  const ctx = c.getContext('2d');
  ctx.drawImage(source, sx, sy, side, side, 0, 0, thumbDim, thumbDim);
  return c.toDataURL('image/jpeg', 0.82);
}

export function loadImageFromDataUrl(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode cached image'));
    img.src = dataUrl;
  });
}

export async function saveUploadedImageToLibrary(imageSource, name) {
  try {
    const db = await openDB();
    const id = `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const record = {
      id,
      name: name || 'Uploaded Image',
      dataUrl: encodeImageForCache(imageSource, 1024),
      thumbUrl: encodeThumbForCache(imageSource, 128),
      createdAt: Date.now(),
    };

    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_LIBRARY, 'readwrite');
      tx.objectStore(STORE_LIBRARY).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    // Prune beyond MAX_LIBRARY_ITEMS (keep newest)
    const all = await getLibraryItems();
    if (all.length > MAX_LIBRARY_ITEMS) {
      const toDelete = all.slice(MAX_LIBRARY_ITEMS);
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_LIBRARY, 'readwrite');
        const store = tx.objectStore(STORE_LIBRARY);
        for (const item of toDelete) store.delete(item.id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }

    return record;
  } catch (err) {
    console.warn('Could not save image to library cache:', err);
    return null;
  }
}

export async function getLibraryItems() {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_LIBRARY, 'readonly');
      const req = tx.objectStore(STORE_LIBRARY).getAll();
      req.onsuccess = () => {
        const items = req.result || [];
        items.sort((a, b) => b.createdAt - a.createdAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function getLibraryItemById(id) {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_LIBRARY, 'readonly');
      const req = tx.objectStore(STORE_LIBRARY).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteLibraryItem(id) {
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_LIBRARY, 'readwrite');
      tx.objectStore(STORE_LIBRARY).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function clearLibrary() {
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_LIBRARY, 'readwrite');
      tx.objectStore(STORE_LIBRARY).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

/**
 * Persists active Source & Target descriptors:
 *  { source: { type: 'preset' | 'library', id }, target: { type: 'preset' | 'library', id } }
 */
export async function saveActiveSelection(selection) {
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put({ key: 'activeSelection', value: selection });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function loadActiveSelection() {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get('activeSelection');
      req.onsuccess = () => resolve(req.result ? req.result.value : null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}
