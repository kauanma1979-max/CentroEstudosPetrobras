import type {
  BackupSyncData,
  BackupSyncMetadata,
  PreservedBackupFields,
} from './types';
import { canonicalJson, sha256Hex } from './schema';

const LOCAL_META_KEY = 'central_provas_drive_sync_meta_v1';
const DATABASE_NAME = 'central-provas-backup-v1';
const DATABASE_VERSION = 1;
const SNAPSHOT_STORE = 'snapshots';
const META_STORE = 'metadata';
const EXTENSION_RECORD_ID = 'preserved-backup-fields';

interface SnapshotRecord {
  id: string;
  createdAt: string;
  reason: string;
  snapshot: unknown;
  sha256: string;
}

export interface SafetySnapshotSummary {
  id: string;
  createdAt: string;
  reason: string;
}

export interface SafetySnapshotRecord extends SnapshotRecord {
  snapshot: {
    localData: BackupSyncData;
    preservedFields?: PreservedBackupFields;
    remoteDocument?: unknown;
  };
}

interface StoredRecord<T> {
  id: string;
  value: T;
}

let databasePromise: Promise<IDBDatabase> | null = null;

function createInstallationId(): string {
  return globalThis.crypto?.randomUUID?.() || 'installation-' + Date.now().toString(36);
}

function defaultMetadata(): BackupSyncMetadata {
  return {
    fileId: null,
    installationId: createInstallationId(),
    lastSyncedDataHash: null,
    lastSyncedRemoteHash: null,
    lastSyncedRevision: null,
    lastSyncedAt: null,
  };
}

export function readSyncMetadata(): BackupSyncMetadata {
  const defaults = defaultMetadata();
  try {
    const raw = localStorage.getItem(LOCAL_META_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<BackupSyncMetadata>;
    return {
      fileId: typeof parsed.fileId === 'string' ? parsed.fileId : null,
      installationId:
        typeof parsed.installationId === 'string' && parsed.installationId
          ? parsed.installationId
          : defaults.installationId,
      lastSyncedDataHash:
        typeof parsed.lastSyncedDataHash === 'string'
          ? parsed.lastSyncedDataHash
          : null,
      lastSyncedRemoteHash:
        typeof parsed.lastSyncedRemoteHash === 'string'
          ? parsed.lastSyncedRemoteHash
          : null,
      lastSyncedRevision:
        Number.isInteger(parsed.lastSyncedRevision) &&
        (parsed.lastSyncedRevision as number) >= 0
          ? (parsed.lastSyncedRevision as number)
          : null,
      lastSyncedAt:
        typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
    };
  } catch {
    return defaults;
  }
}

export function writeSyncMetadata(metadata: BackupSyncMetadata): void {
  try {
    localStorage.setItem(LOCAL_META_KEY, JSON.stringify(metadata));
  } catch {
    throw new Error(
      'Não foi possível gravar os metadados do vínculo. Verifique o espaço local do navegador.'
    );
  }
}

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  if (!globalThis.indexedDB) {
    return Promise.reject(
      new Error('O navegador não oferece IndexedDB para criar o snapshot de segurança.')
    );
  }
  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
        db.createObjectStore(SNAPSHOT_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      databasePromise = null;
      reject(request.error || new Error('Não foi possível abrir o IndexedDB.'));
    };
    request.onblocked = () => {
      databasePromise = null;
      reject(new Error('Feche as outras abas do Central de Provas e tente novamente.'));
    };
  });
  return databasePromise;
}

function quotaError(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED')
  );
}

export async function saveSafetySnapshot(
  snapshot: {
    localData: BackupSyncData;
    preservedFields?: PreservedBackupFields;
    remoteDocument?: unknown;
  },
  reason: string
): Promise<{ id: string; createdAt: string }> {
  const db = await openDatabase();
  const id = globalThis.crypto?.randomUUID?.() || 'snapshot-' + Date.now().toString(36);
  const createdAt = new Date().toISOString();
  const record: SnapshotRecord = {
    id,
    createdAt,
    reason,
    snapshot,
    sha256: await sha256Hex(snapshot),
  };
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(SNAPSHOT_STORE, 'readwrite');
      transaction.objectStore(SNAPSHOT_STORE).add(record);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    const verified = await new Promise<SnapshotRecord | undefined>((resolve, reject) => {
      const request = db
        .transaction(SNAPSHOT_STORE, 'readonly')
        .objectStore(SNAPSHOT_STORE)
        .get(id);
      request.onsuccess = () => resolve(request.result as SnapshotRecord | undefined);
      request.onerror = () => reject(request.error);
    });
    if (!verified || (await sha256Hex(verified.snapshot)) !== verified.sha256) {
      throw new Error('O snapshot local não passou na verificação de integridade.');
    }
    window.dispatchEvent(new Event('backup-snapshot-saved'));
    return { id, createdAt };
  } catch (error) {
    if (quotaError(error)) {
      throw new Error(
        'O navegador ficou sem espaço para o snapshot. A restauração foi cancelada e seus dados continuam intactos.'
      );
    }
    throw error instanceof Error
      ? error
      : new Error('Não foi possível confirmar o snapshot local.');
  }
}

export async function savePreservedFields(fields: PreservedBackupFields): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(META_STORE, 'readwrite');
    transaction.objectStore(META_STORE).put({
      id: EXTENSION_RECORD_ID,
      value: fields,
    } satisfies StoredRecord<PreservedBackupFields>);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function readPreservedFields(): Promise<PreservedBackupFields> {
  const db = await openDatabase();
  const record = await new Promise<StoredRecord<PreservedBackupFields> | undefined>(
    (resolve, reject) => {
      const request = db
        .transaction(META_STORE, 'readonly')
        .objectStore(META_STORE)
        .get(EXTENSION_RECORD_ID);
      request.onsuccess = () =>
        resolve(request.result as StoredRecord<PreservedBackupFields> | undefined);
      request.onerror = () => reject(request.error);
    }
  );
  return record?.value || { data: {}, envelope: {} };
}

export async function verifySnapshotRecord(record: SnapshotRecord): Promise<boolean> {
  return canonicalJson(record.snapshot) !== '' && (await sha256Hex(record.snapshot)) === record.sha256;
}

export async function listSafetySnapshots(): Promise<SafetySnapshotSummary[]> {
  const db = await openDatabase();
  const records = await new Promise<SnapshotRecord[]>((resolve, reject) => {
    const request = db.transaction(SNAPSHOT_STORE, 'readonly').objectStore(SNAPSHOT_STORE).getAll();
    request.onsuccess = () => resolve(request.result as SnapshotRecord[]);
    request.onerror = () => reject(request.error);
  });
  return records
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .map(({ id, createdAt, reason }) => ({ id, createdAt, reason }));
}

export async function readSafetySnapshot(id: string): Promise<SafetySnapshotRecord> {
  const db = await openDatabase();
  const record = await new Promise<SnapshotRecord | undefined>((resolve, reject) => {
    const request = db.transaction(SNAPSHOT_STORE, 'readonly').objectStore(SNAPSHOT_STORE).get(id);
    request.onsuccess = () => resolve(request.result as SnapshotRecord | undefined);
    request.onerror = () => reject(request.error);
  });
  if (!record) throw new Error('O snapshot selecionado não foi encontrado neste navegador.');
  if (!(await verifySnapshotRecord(record))) {
    throw new Error('O snapshot local falhou na verificação de integridade.');
  }
  const snapshot = record.snapshot as SafetySnapshotRecord['snapshot'];
  if (!snapshot?.localData) {
    throw new Error('O snapshot não contém os dados locais esperados.');
  }
  return { ...record, snapshot };
}
