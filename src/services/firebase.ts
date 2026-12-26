import {initializeApp, getApps, type FirebaseApp} from 'firebase/app';
import {
  collection,
  doc,
  getFirestore,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  setDoc,
  type Firestore,
} from 'firebase/firestore';
import {UREA_1B_EQUIPMENT_TAGS} from '../data/urea1bEquipments';
import type {
  EquipmentRecord,
  EquipmentStatus,
  FirestoreSyncMetadata,
  SyncMode,
} from '../types/equipment';

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY ?? '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID ?? '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ?? '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID ?? '',
};

const EQUIPMENTS_COLLECTION = 'equipments';
const LOCAL_STORAGE_KEY = 'rsc_urea1b_equipments_v1';

type EquipmentSubscriber = (
  records: EquipmentRecord[],
  metadata: FirestoreSyncMetadata,
) => void;

const localSubscribers = new Set<EquipmentSubscriber>();
let cachedFirestore: Firestore | null = null;
let storageListenerAttached = false;

export interface FormattedFirebaseError {
  code: string;
  message: string;
}

export function formatFirebaseError(error: unknown): FormattedFirebaseError {
  if (error && typeof error === 'object') {
    const maybeErr = error as {code?: unknown; message?: unknown};
    const code = typeof maybeErr.code === 'string' && maybeErr.code.length > 0 ? maybeErr.code : 'unknown';
    const message =
      typeof maybeErr.message === 'string' && maybeErr.message.length > 0
        ? maybeErr.message
        : 'Unexpected Firestore error.';
    return {code, message};
  }
  return {code: 'unknown', message: String(error || 'Unexpected Firestore error.')};
}

export function isFirebaseConfigured(): boolean {
  const {apiKey, projectId, appId} = firebaseConfig;
  const isValidValue = (val: string | undefined): boolean =>
    Boolean(val && val.trim().length > 0 && !val.startsWith('YOUR_FIREBASE_'));

  return isValidValue(apiKey) && isValidValue(projectId) && isValidValue(appId);
}

export function getSyncMode(): SyncMode {
  return isFirebaseConfigured() ? 'firestore' : 'local';
}

function getFirestoreInstance(): Firestore {
  if (cachedFirestore) return cachedFirestore;
  const app: FirebaseApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  try {
    cachedFirestore = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    cachedFirestore = getFirestore(app);
  }
  return cachedFirestore;
}

function sortAlphabetically(records: EquipmentRecord[]): EquipmentRecord[] {
  return [...records].sort((a, b) => a.tag.localeCompare(b.tag));
}

function buildSeedRecords(timestamp = Date.now()): EquipmentRecord[] {
  return sortAlphabetically(
    UREA_1B_EQUIPMENT_TAGS.map((tag) => ({
      tag,
      status: 'RUNNING' as EquipmentStatus,
      updatedAt: timestamp,
    })),
  );
}

function isValidStatus(value: unknown): value is EquipmentStatus {
  return value === 'RUNNING' || value === 'STANDBY' || value === 'IGNORE';
}

function normalizeTimestamp(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as {toMillis: () => number}).toMillis === 'function'
  ) {
    return (value as {toMillis: () => number}).toMillis();
  }
  return Date.now();
}

function readLocalRecords(): EquipmentRecord[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      const seeded = buildSeedRecords();
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }

    const parsed = JSON.parse(raw) as Partial<EquipmentRecord>[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const seeded = buildSeedRecords();
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }

    const byTag = new Map<string, EquipmentRecord>();
    const now = Date.now();

    for (const item of parsed) {
      if (typeof item?.tag === 'string' && isValidStatus(item?.status)) {
        byTag.set(item.tag, {
          tag: item.tag,
          status: item.status,
          updatedAt: normalizeTimestamp(item.updatedAt),
        });
      }
    }

    let repaired = false;
    for (const tag of UREA_1B_EQUIPMENT_TAGS) {
      if (!byTag.has(tag)) {
        byTag.set(tag, {tag, status: 'RUNNING', updatedAt: now});
        repaired = true;
      }
    }

    const result = sortAlphabetically(Array.from(byTag.values()));
    if (repaired) {
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(result));
    }
    return result;
  } catch {
    return buildSeedRecords();
  }
}

function writeLocalRecords(records: EquipmentRecord[]): void {
  const sorted = sortAlphabetically(records);
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(sorted));
  } catch {
    // Ignore storage quota errors cleanly
  }
  for (const listener of localSubscribers) {
    listener(sorted, {fromCache: false, hasPendingWrites: false});
  }
}

function attachLocalStorageSync(): void {
  if (storageListenerAttached || typeof window === 'undefined') return;
  storageListenerAttached = true;
  window.addEventListener('storage', (event) => {
    if (event.key === LOCAL_STORAGE_KEY) {
      const records = readLocalRecords();
      for (const listener of localSubscribers) {
        listener(records, {fromCache: false, hasPendingWrites: false});
      }
    }
  });
}

export function subscribeEquipments(
  onData: EquipmentSubscriber,
  onError?: (error: FormattedFirebaseError) => void,
): () => void {
  if (!isFirebaseConfigured()) {
    attachLocalStorageSync();
    localSubscribers.add(onData);
    onData(readLocalRecords(), {fromCache: false, hasPendingWrites: false});

    return () => {
      localSubscribers.delete(onData);
    };
  }

  let active = true;
  let unsubscribeSnapshot: (() => void) | null = null;

  try {
    const db = getFirestoreInstance();
    const colRef = collection(db, EQUIPMENTS_COLLECTION);

    // Attach onSnapshot with includeMetadataChanges for live cache/pending telemetry
    unsubscribeSnapshot = onSnapshot(
      colRef,
      {includeMetadataChanges: true},
      (snapshot) => {
        if (!active) return;
        const map = new Map<string, EquipmentRecord>();
        snapshot.forEach((docSnap) => {
          const data = docSnap.data({serverTimestamps: 'estimate'});
          const tag = typeof data.tag === 'string' ? data.tag : docSnap.id;
          const status = isValidStatus(data.status) ? data.status : 'RUNNING';
          const updatedAt = normalizeTimestamp(data.updatedAt);
          map.set(tag, {
            tag,
            status,
            updatedAt,
            hasPendingWrites: docSnap.metadata.hasPendingWrites,
          });
        });

        const now = Date.now();
        for (const tag of UREA_1B_EQUIPMENT_TAGS) {
          if (!map.has(tag)) {
            map.set(tag, {tag, status: 'RUNNING', updatedAt: now, hasPendingWrites: false});
          }
        }

        onData(sortAlphabetically(Array.from(map.values())), {
          fromCache: snapshot.metadata.fromCache,
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
        });
      },
      (err) => {
        onError?.(formatFirebaseError(err));
      },
    );
  } catch (err) {
    onError?.(formatFirebaseError(err));
  }

  return () => {
    active = false;
    unsubscribeSnapshot?.();
  };
}

export function updateEquipmentStatus(
  tag: string,
  status: EquipmentStatus,
  onSyncError?: (error: FormattedFirebaseError) => void,
): EquipmentRecord {
  const updatedAt = Date.now();
  const updatedRecord: EquipmentRecord = {tag, status, updatedAt};

  if (!isFirebaseConfigured()) {
    const current = readLocalRecords();
    const next = current.map((item) => (item.tag === tag ? updatedRecord : item));
    writeLocalRecords(next);
    return updatedRecord;
  }

  // Non-blocking write: Firestore persistentLocalCache updates local state immediately
  // and queues sync for when connectivity returns.
  try {
    const db = getFirestoreInstance();
    const docRef = doc(db, EQUIPMENTS_COLLECTION, tag);
    void setDoc(docRef, updatedRecord, {merge: true}).catch((err) => {
      onSyncError?.(formatFirebaseError(err));
    });
  } catch (err) {
    onSyncError?.(formatFirebaseError(err));
  }

  return updatedRecord;
}
