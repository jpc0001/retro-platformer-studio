import {
  initializeApp,
  getApps,
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  where,
  limit,
  serverTimestamp,
} from './vendor/firebase-sdk.js';
import { encodeSharedGame, decodeSharedHash } from './shareCodec.js';
import {
  MAX_KV_PAIRS_PER_LEVEL,
  applyLevelKvOverrides,
  normalizeLevelCode,
  sanitizeKvEntry,
  sanitizeLevelRecordMetadata,
} from './levelKv.js';
import { getVerifiedClear } from './clearCheck.js';

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

let initPromise = null;
let appInstance = null;
let authInstance = null;
let dbInstance = null;
let loadedConfig = null;

export function isEmbeddedPreviewFrame() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function getStandaloneBrowserUrl() {
  const url = new URL(window.location.href);
  if (url.hostname === '127.0.0.1') {
    url.hostname = 'localhost';
  }
  return url.toString();
}

export function ensureLocalhostOriginForAuth() {
  if (window.location.hostname === '127.0.0.1') {
    const standalone = getStandaloneBrowserUrl();
    window.location.replace(standalone);
    return true;
  }
  return false;
}

export async function initCloud() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const resp = await fetch('./firebase-applet-config.json', { cache: 'no-cache' });
    if (!resp.ok) {
      throw new Error(`Unable to load cloud configuration (${resp.status}).`);
    }
    const cfg = await resp.json();
    loadedConfig = cfg;
    const existing = getApps();
    appInstance = existing.length ? existing[0] : initializeApp(cfg);
    authInstance = getAuth(appInstance);
    dbInstance = cfg.firestoreDatabaseId
      ? getFirestore(appInstance, cfg.firestoreDatabaseId)
      : getFirestore(appInstance);
    return { app: appInstance, auth: authInstance, db: dbInstance, config: cfg };
  })().catch((err) => {
    initPromise = null;
    throw err;
  });
  return initPromise;
}

export function handleFirestoreError(error, operationType, path) {
  const u = authInstance?.currentUser || null;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid ?? null,
      email: u?.email ?? null,
      emailVerified: u?.emailVerified ?? null,
      isAnonymous: u?.isAnonymous ?? null,
      tenantId: u?.tenantId ?? null,
      providerInfo:
        u?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function subscribeAuthState(callback) {
  const { auth } = await initCloud();
  return onAuthStateChanged(auth, (user) => {
    callback(user || null);
  });
}

export function getSignedInUser() {
  return authInstance?.currentUser || null;
}

export function isGoogleUser(user = null) {
  const u = user || authInstance?.currentUser || null;
  if (!u || u.isAnonymous) return false;
  if (!Array.isArray(u.providerData) || u.providerData.length === 0) return false;
  return u.providerData.some((p) => p && p.providerId === 'google.com');
}

export async function signInWithGoogle() {
  if (ensureLocalhostOriginForAuth()) {
    return null;
  }
  const { auth } = await initCloud();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutGoogle() {
  const { auth } = await initCloud();
  await signOut(auth);
}

function timestampToMs(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  if (typeof ts === 'number') return ts;
  return 0;
}

function mapLevelDoc(snap) {
  const d = snap.data();
  return {
    code: d.code || snap.id,
    title: d.title || 'Untitled Level',
    theme: d.theme || 'overworld',
    roomCount: Number(d.roomCount) || 1,
    payload: d.payload || '',
    clearHash: d.clearHash || '',
    clearTimeMs: Number(d.clearTimeMs) || 0,
    isPublic: Boolean(d.isPublic),
    ownerId: d.ownerId || '',
    ownerName: d.ownerName || 'Creator',
    createdAtMs: timestampToMs(d.createdAt),
    updatedAtMs: timestampToMs(d.updatedAt),
  };
}

function mapKvDoc(snap) {
  const d = snap.data();
  return {
    id: snap.id,
    levelCode: d.levelCode || '',
    key: d.key || '',
    value: d.value ?? '',
    valueType: d.valueType || 'string',
    isPublic: Boolean(d.isPublic),
    ownerId: d.ownerId || '',
    updatedAtMs: timestampToMs(d.updatedAt),
  };
}

/**
 * Fetch public levels for the Arcade Browser and Android Player.
 * Always filters by where('isPublic', '==', true) to match firestore.rules.
 */
export async function listPublicLevels(maxCount = 40) {
  const { db } = await initCloud();
  const path = 'levels';
  try {
    const q = query(
      collection(db, 'levels'),
      where('isPublic', '==', true),
      limit(Math.max(1, Math.min(60, maxCount)))
    );
    const snap = await getDocs(q);
    return snap.docs
      .map(mapLevelDoc)
      .sort((a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

/**
 * Fetch levels owned by the currently signed-in creator.
 * Must only be called when authenticated.
 */
export async function listMyCloudLevels(maxCount = 40) {
  const { auth, db } = await initCloud();
  const user = auth.currentUser;
  if (!user || !isGoogleUser(user)) return [];
  const path = 'levels';
  try {
    const q = query(
      collection(db, 'levels'),
      where('ownerId', '==', user.uid),
      limit(Math.max(1, Math.min(60, maxCount)))
    );
    const snap = await getDocs(q);
    return snap.docs
      .map(mapLevelDoc)
      .sort((a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

/**
 * Fetch centralized key-value pairs for a specific published level.
 * Uses rule-compliant filters (isPublic == true, or ownerId == currentUser.uid).
 */
export async function listLevelKvPairs(rawCode, { ownerOnly = false } = {}) {
  const code = normalizeLevelCode(rawCode);
  if (!code) return [];
  const { auth, db } = await initCloud();
  const path = `levelKv?levelCode=${code}`;
  try {
    const user = auth.currentUser;
    const constraints = [where('levelCode', '==', code)];
    if (ownerOnly && user && isGoogleUser(user)) {
      constraints.push(where('ownerId', '==', user.uid));
    } else {
      constraints.push(where('isPublic', '==', true));
    }
    constraints.push(limit(MAX_KV_PAIRS_PER_LEVEL));
    const snap = await getDocs(query(collection(db, 'levelKv'), ...constraints));
    return snap.docs.map(mapKvDoc).sort((a, b) => a.key.localeCompare(b.key));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

/**
 * Fetch and safely decode a single published level by code, applying live KV overrides.
 */
export async function fetchPlayableCloudLevel(rawCode) {
  const code = normalizeLevelCode(rawCode);
  if (!code) {
    throw new Error('Enter a valid level code (4-24 letters, numbers, or hyphens).');
  }
  const { auth, db } = await initCloud();
  const levelPath = `levels/${code}`;
  let record;
  try {
    const snap = await getDoc(doc(db, 'levels', code));
    if (!snap.exists()) {
      throw new Error(`No published level found with code "${code}".`);
    }
    record = mapLevelDoc(snap);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('No published level')) {
      throw err;
    }
    if (err?.code === 'permission-denied') {
      throw new Error(`No public level found with code "${code}". Check the code or sign in if it is your private draft.`);
    }
    handleFirestoreError(err, OperationType.GET, levelPath);
  }

  const isMine = Boolean(auth.currentUser && auth.currentUser.uid === record.ownerId);
  let kvEntries = [];
  try {
    kvEntries = await listLevelKvPairs(code, { ownerOnly: isMine && !record.isPublic });
  } catch {
    kvEntries = [];
  }

  const { project: decodedProject } = await decodeSharedHash(record.payload);
  const { project, metadata, customPairs, appliedOverrides } = applyLevelKvOverrides(decodedProject, kvEntries);
  return {
    record,
    project,
    kvEntries,
    metadata,
    customPairs,
    appliedOverrides,
  };
}

/**
 * Publish or update a level + its centralized key-value pairs in Firestore.
 * Strictly requires Google Sign-In AND a verified Clear Check matching the exact
 * playable level (including any live physics KV overrides).
 */
export async function publishCloudLevel({ project, code, isPublic = true, kvPairs = [] }) {
  const { auth, db } = await initCloud();
  let user = auth.currentUser;
  if (!user) {
    user = await signInWithGoogle();
    if (!user) return null;
  }
  if (!isGoogleUser(user)) {
    throw new Error('Google Sign-In is required to upload or publish levels.');
  }

  const encoded = await encodeSharedGame(project);
  const meta = sanitizeLevelRecordMetadata({
    code,
    title: project.title,
    theme: project.theme,
    roomCount: Array.isArray(project.rooms) ? project.rooms.length : 1,
    isPublic,
    ownerName: user.displayName || user.email?.split('@')[0] || 'Creator',
  });

  const cleanKvList = [];
  const seenKeys = new Set();
  for (const item of (kvPairs || []).slice(0, MAX_KV_PAIRS_PER_LEVEL)) {
    if (!item || !String(item.key || '').trim()) continue;
    const clean = sanitizeKvEntry({
      levelCode: meta.code,
      key: item.key,
      value: item.value,
      valueType: item.valueType || 'string',
      isPublic: meta.isPublic,
    });
    if (seenKeys.has(clean.key)) continue;
    seenKeys.add(clean.key);
    cleanKvList.push(clean);
  }

  // Strictly require a verified Clear Check matching this exact playable level + KV overrides
  const verifiedClear = await getVerifiedClear(project, cleanKvList);
  if (!verifiedClear) {
    throw new Error('Clear Check required! Complete this level from Room 1 in the Studio Editor or Player before publishing.');
  }

  const levelRef = doc(db, 'levels', meta.code);
  const levelPath = `levels/${meta.code}`;

  let existingSnap = null;
  try {
    existingSnap = await getDoc(levelRef);
  } catch {
    existingSnap = null;
  }

  if (existingSnap && existingSnap.exists()) {
    const existingOwner = existingSnap.data()?.ownerId;
    if (existingOwner && existingOwner !== user.uid) {
      throw new Error(`Code "${meta.code}" is already claimed by another creator. Try a different code!`);
    }
  }

  try {
    const levelPayload = {
      code: meta.code,
      title: meta.title,
      theme: meta.theme,
      roomCount: meta.roomCount,
      payload: encoded.hash,
      clearHash: verifiedClear.clearHash,
      clearTimeMs: verifiedClear.clearTimeMs,
      isPublic: meta.isPublic,
      ownerId: user.uid,
      ownerName: meta.ownerName,
      createdAt:
        existingSnap && existingSnap.exists() && existingSnap.data()?.createdAt
          ? existingSnap.data().createdAt
          : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(levelRef, levelPayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, levelPath);
  }

  // Sync KV pairs: remove stale keys for this level owned by this user, then upsert current keys
  const existingKv = await listLevelKvPairs(meta.code, { ownerOnly: true });
  const keepIds = new Set(cleanKvList.map((k) => k.id));
  for (const oldEntry of existingKv) {
    if (!keepIds.has(oldEntry.id)) {
      try {
        await deleteDoc(doc(db, 'levelKv', oldEntry.id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `levelKv/${oldEntry.id}`);
      }
    }
  }

  for (const entry of cleanKvList) {
    try {
      await setDoc(doc(db, 'levelKv', entry.id), {
        levelCode: entry.levelCode,
        key: entry.key,
        value: entry.value,
        valueType: entry.valueType,
        isPublic: meta.isPublic,
        ownerId: user.uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `levelKv/${entry.id}`);
    }
  }

  return {
    code: meta.code,
    title: meta.title,
    isPublic: meta.isPublic,
    kvCount: cleanKvList.length,
    payloadChars: encoded.hash.length,
    clearTimeMs: verifiedClear.clearTimeMs,
  };
}

/**
 * Delete a published level and all of its centralized KV pairs owned by the current user.
 */
export async function deleteCloudLevel(rawCode) {
  const code = normalizeLevelCode(rawCode);
  if (!code) throw new Error('Invalid level code.');
  const { auth, db } = await initCloud();
  if (!auth.currentUser) {
    await signInWithGoogle();
    if (!auth.currentUser) return false;
  }
  if (!isGoogleUser(auth.currentUser)) {
    throw new Error('Google Sign-In is required to delete published levels.');
  }

  const existingKv = await listLevelKvPairs(code, { ownerOnly: true });
  for (const entry of existingKv) {
    try {
      await deleteDoc(doc(db, 'levelKv', entry.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `levelKv/${entry.id}`);
    }
  }

  try {
    await deleteDoc(doc(db, 'levels', code));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `levels/${code}`);
  }
  return true;
}

export function getCloudConfigSummary() {
  return loadedConfig
    ? { projectId: loadedConfig.projectId, databaseId: loadedConfig.firestoreDatabaseId }
    : null;
}
