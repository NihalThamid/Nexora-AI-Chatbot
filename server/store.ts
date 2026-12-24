import fs from 'fs';
import path from 'path';
import { makeId } from './security.ts';

export interface UserRecord {
  id: string;
  orgId: string;
  name: string;
  email: string;
  passwordHash: string;
  role: 'owner' | 'admin' | 'member';
  createdAt: string;
}

export interface WordPressSiteRecord {
  id: string;
  orgId: string;
  siteKey: string;
  secretHash: string;
  siteUrl: string;
  siteName: string;
  wpVersion?: string;
  pluginVersion?: string;
  woocommerceActive: boolean;
  status: 'active' | 'revoked';
  lastVerifiedAt?: string;
  createdAt: string;
  totalRequests: number;
  totalTokens: number;
}

export interface CloudAuditRecord {
  id: string;
  orgId?: string;
  siteId?: string;
  actor: string;
  action: string;
  detail: string;
  createdAt: string;
}

export interface CloudStoreData {
  users: UserRecord[];
  sites: WordPressSiteRecord[];
  auditLogs: CloudAuditRecord[];
  revokedRefreshTokens: string[];
}

function getDataDir(): string {
  return process.env.NEXORA_DATA_DIR
    ? path.resolve(process.env.NEXORA_DATA_DIR)
    : path.resolve(process.cwd(), 'data');
}

function getStorePath(): string {
  return path.join(getDataDir(), 'nexora-cloud.json');
}

let storeCache: CloudStoreData | null = null;

export function loadCloudStore(): CloudStoreData {
  if (storeCache) return storeCache;
  const dataDir = getDataDir();
  const storePath = getStorePath();
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  if (fs.existsSync(storePath)) {
    try {
      storeCache = JSON.parse(fs.readFileSync(storePath, 'utf-8')) as CloudStoreData;
      return storeCache;
    } catch {
      // reset if corrupted
    }
  }
  storeCache = { users: [], sites: [], auditLogs: [], revokedRefreshTokens: [] };
  saveCloudStore(storeCache);
  return storeCache;
}

export function saveCloudStore(data: CloudStoreData): void {
  const dataDir = getDataDir();
  const storePath = getStorePath();
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  const tmp = `${storePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, storePath);
  storeCache = data;
}

export function resetCloudStoreForTests(): void {
  storeCache = { users: [], sites: [], auditLogs: [], revokedRefreshTokens: [] };
}

export function findUserByEmail(email: string): UserRecord | undefined {
  const normalized = email.trim().toLowerCase();
  return loadCloudStore().users.find((u) => u.email.toLowerCase() === normalized);
}

export function findUserById(id: string): UserRecord | undefined {
  return loadCloudStore().users.find((u) => u.id === id);
}

export function findSiteById(siteKeyOrId: string): WordPressSiteRecord | undefined {
  return loadCloudStore().sites.find((s) => s.id === siteKeyOrId || s.siteKey === siteKeyOrId);
}

export function recordAudit(entry: Omit<CloudAuditRecord, 'id' | 'createdAt'>): void {
  const store = loadCloudStore();
  store.auditLogs.unshift({
    id: makeId('aud'),
    ...entry,
    createdAt: new Date().toISOString(),
  });
  if (store.auditLogs.length > 500) store.auditLogs = store.auditLogs.slice(0, 500);
  saveCloudStore(store);
}
