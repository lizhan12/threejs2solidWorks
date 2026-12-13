import { CADDocumentData } from '../model/types';

/**
 * 文档持久化。
 *
 * 布尔/网格体结果可能包含数十万顶点，JSON 很容易超过 localStorage 的 ~5MB 配额，
 * 导致保存静默失败。这里优先使用 IndexedDB（无 5MB 限制），
 * 仅在 IndexedDB 不可用时退回 localStorage。
 */

const DB_NAME = 'web-cad-document';
const DB_VERSION = 1;
const STORE = 'documents';
const KEY = 'current';
const LEGACY_KEY = 'web-cad-editor:document:v1';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

export async function saveDocument(data: CADDocumentData): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(data, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return;
  } catch {
    /* 退回 localStorage */
  }

  try {
    localStorage.setItem(LEGACY_KEY, JSON.stringify(data));
  } catch (err) {
    throw new Error(
      err instanceof Error && err.name === 'QuotaExceededError'
        ? '浏览器存储空间不足，文档未能保存'
        : '文档保存失败',
    );
  }
}

export async function loadDocument(): Promise<CADDocumentData | null> {
  try {
    const db = await openDb();
    const stored = await new Promise<CADDocumentData | null>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).get(KEY);
      request.onsuccess = () => resolve((request.result as CADDocumentData) ?? null);
      request.onerror = () => reject(request.error);
    });
    if (stored) return normalize(stored);
  } catch {
    /* 继续尝试旧存储 */
  }

  // 兼容早期 localStorage 文档
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const data = normalize(JSON.parse(raw) as CADDocumentData);
    if (data) {
      // 迁移到 IndexedDB 后清理旧键
      void saveDocument(data).then(() => {
        try {
          localStorage.removeItem(LEGACY_KEY);
        } catch {
          /* ignore */
        }
      });
    }
    return data;
  } catch {
    return null;
  }
}

export async function clearStoredDocument(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    /* ignore */
  }
  try {
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    /* ignore */
  }
}

function normalize(data: CADDocumentData | null): CADDocumentData | null {
  if (!data || typeof data !== 'object') return null;
  if (!data.objects || typeof data.objects !== 'object') return null;
  // 空文档也是有效状态（用户主动清空画布），必须与“没有保存过”区分开
  return data;
}
