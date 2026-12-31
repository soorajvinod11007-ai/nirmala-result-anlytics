/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import { dbService } from '../services/db.ts';

export interface PersistenceRuntime {
  dbFilePath: string;
  metaFilePath: string;
  backupsDir: string;
  getRevision: () => number;
  getUpdatedAt: () => string | null;
  getExistsOnDisk: () => boolean;
  persistToDisk: (payloadJson: string) => void;
  writeDiskBackup: (prefix: string, jsonText: string) => string;
  buildSnapshotResponse: () => {
    ok: true;
    existsOnDisk: boolean;
    revision: number;
    updatedAt: string | null;
    dbBytes: number;
    canUndo: boolean;
    canRedo: boolean;
    snapshot: Record<string, unknown>;
  };
}

export function sanitizeDownloadFilename(name: string, fallback: string): string {
  const cleaned = String(name || '')
    .replace(/[\r\n"\\/:*?<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .trim();
  return cleaned || fallback;
}

export function safeResolveSubdir(baseDir: string, fileName: string): string {
  const resolved = path.resolve(baseDir, fileName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Unsafe path access rejected');
  }
  return resolved;
}

export function writeAtomicFile(targetPath: string, content: string): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  fs.renameSync(tmpPath, targetPath);
}

export function requireAdminRole(
  adminUser: unknown
): { id: string; name: string; role: 'admin' } | null {
  if (!adminUser || typeof adminUser !== 'object') {
    return { id: 'u_admin_1', name: 'Academic Cell Admin', role: 'admin' };
  }
  const candidate = adminUser as { id?: unknown; name?: unknown; role?: unknown };
  if (candidate.role && candidate.role !== 'admin') {
    return null;
  }
  return {
    id: typeof candidate.id === 'string' && candidate.id.trim() ? candidate.id : 'u_admin_1',
    name: typeof candidate.name === 'string' && candidate.name.trim() ? candidate.name : 'Academic Cell Admin',
    role: 'admin',
  };
}

export function createPersistenceRuntime(dataDir: string): PersistenceRuntime {
  const resolvedDataDir = path.resolve(process.cwd(), dataDir);
  const backupsDir = path.join(resolvedDataDir, 'backups');
  const dbFilePath = path.join(resolvedDataDir, 'ktu-database.json');
  const metaFilePath = path.join(resolvedDataDir, 'ktu-meta.json');

  fs.mkdirSync(backupsDir, { recursive: true });

  let revision = 0;
  let updatedAt: string | null = null;
  let existsOnDisk = fs.existsSync(dbFilePath);

  if (fs.existsSync(metaFilePath)) {
    try {
      const metaRaw = JSON.parse(fs.readFileSync(metaFilePath, 'utf8')) as {
        revision?: number;
        updatedAt?: string;
      };
      if (typeof metaRaw.revision === 'number' && metaRaw.revision >= 0) {
        revision = metaRaw.revision;
      }
      if (typeof metaRaw.updatedAt === 'string') {
        updatedAt = metaRaw.updatedAt;
      }
    } catch {
      // ignore corrupted meta
    }
  } else if (existsOnDisk) {
    revision = 1;
    updatedAt = new Date().toISOString();
  }

  const writeDiskBackup = (prefix: string, jsonText: string): string => {
    const safePrefix = sanitizeDownloadFilename(prefix, 'ktu_backup');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `${safePrefix}_${stamp}_${Math.random().toString(36).slice(2, 6)}.json`;
    const target = safeResolveSubdir(backupsDir, filename);
    writeAtomicFile(target, jsonText);
    return filename;
  };

  const persistToDisk = (payloadJson: string) => {
    writeAtomicFile(dbFilePath, payloadJson);
    revision += 1;
    updatedAt = new Date().toISOString();
    existsOnDisk = true;
    writeAtomicFile(metaFilePath, JSON.stringify({ revision, updatedAt }, null, 2));
  };

  let initialJson: string | null = null;
  if (existsOnDisk) {
    try {
      initialJson = fs.readFileSync(dbFilePath, 'utf8');
    } catch (err) {
      console.error('Failed to read existing server database file:', err);
    }
  }

  dbService.configureServerPersistence({
    initialJson,
    onPersist: persistToDisk,
    onServerBackup: writeDiskBackup,
  });

  const buildSnapshotResponse = () => {
    const snapshot = dbService.getParsedSnapshotObject();
    const serialized = dbService.getSerializedSnapshot();
    return {
      ok: true as const,
      existsOnDisk,
      revision,
      updatedAt,
      dbBytes: Buffer.byteLength(serialized, 'utf8'),
      canUndo: dbService.canUndo(),
      canRedo: dbService.canRedo(),
      snapshot,
    };
  };

  return {
    dbFilePath,
    metaFilePath,
    backupsDir,
    getRevision: () => revision,
    getUpdatedAt: () => updatedAt,
    getExistsOnDisk: () => existsOnDisk,
    persistToDisk,
    writeDiskBackup,
    buildSnapshotResponse,
  };
}
