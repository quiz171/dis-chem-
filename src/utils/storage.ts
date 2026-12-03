import { AuditLogEntry, ProductRecord, SubmissionFormatConfig } from '../types/catalog';

const DB_NAME = 'dischem_catalog_phase1_db';
const DB_VERSION = 1;
const STORE_KV = 'kv_store';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_KV)) {
        db.createObjectStore(STORE_KV);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readonly');
      const store = tx.objectStore(STORE_KV);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readwrite');
      const store = tx.objectStore(STORE_KV);
      const req = store.put(value, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore storage errors
  }
}

async function idbClearAll(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readwrite');
      const store = tx.objectStore(STORE_KV);
      const req = store.clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
}

export const storage = {
  loadProducts: () => idbGet<ProductRecord[]>('products'),
  saveProducts: (products: ProductRecord[]) => idbSet('products', products),

  loadAuditLog: () => idbGet<AuditLogEntry[]>('audit_log'),
  saveAuditLog: (entries: AuditLogEntry[]) => idbSet('audit_log', entries),

  loadImagesMap: () => idbGet<Record<string, string>>('images_map'),
  saveImagesMap: (images: Record<string, string>) => idbSet('images_map', images),

  loadImageMapping: () => idbGet<Record<string, string>>('image_mapping'),
  saveImageMapping: (mapping: Record<string, string>) => idbSet('image_mapping', mapping),

  loadSubmissionFormat: () => idbGet<SubmissionFormatConfig>('submission_format'),
  saveSubmissionFormat: (config: SubmissionFormatConfig) => idbSet('submission_format', config),

  loadGuardrailText: () => idbGet<string>('guardrail_text'),
  saveGuardrailText: (text: string) => idbSet('guardrail_text', text),

  clearAll: () => idbClearAll(),
};
