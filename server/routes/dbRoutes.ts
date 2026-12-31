/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import { Router, Request, Response } from 'express';
import { dbService } from '../services/db.ts';
import {
  PersistenceRuntime,
  requireAdminRole,
  safeResolveSubdir,
  sanitizeDownloadFilename,
} from './helpers.ts';

export function createDbRouter(runtime: PersistenceRuntime): Router {
  const router = Router();

  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      storage: 'server_disk',
      existsOnDisk: runtime.getExistsOnDisk(),
      revision: runtime.getRevision(),
      updatedAt: runtime.getUpdatedAt(),
      counts: {
        students: dbService.getStudents().length,
        teachers: dbService.getTeachers().length,
        subjects: dbService.getSubjects().length,
        attempts: dbService.getAttempts().length,
        uploadedFiles: dbService.getUploadedFiles().length,
      },
    });
  });

  router.get('/db/version', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      existsOnDisk: runtime.getExistsOnDisk(),
      revision: runtime.getRevision(),
      updatedAt: runtime.getUpdatedAt(),
    });
  });

  router.get('/db', (_req: Request, res: Response) => {
    res.json(runtime.buildSnapshotResponse());
  });

  router.put('/db', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const payload =
      body && typeof body === 'object' && body.snapshot && typeof body.snapshot === 'object'
        ? (body.snapshot as Record<string, unknown>)
        : body;

    if (!payload || typeof payload !== 'object' || !Array.isArray(payload.students)) {
      res.status(400).json({ ok: false, error: 'Invalid database snapshot payload (students array required).' });
      return;
    }

    const serialized = JSON.stringify(payload);
    dbService.configureServerPersistence({
      initialJson: serialized,
      onPersist: runtime.persistToDisk,
      onServerBackup: runtime.writeDiskBackup,
    });
    runtime.persistToDisk(dbService.getSerializedSnapshot());

    res.json({
      ok: true,
      revision: runtime.getRevision(),
      updatedAt: runtime.getUpdatedAt(),
      dbBytes: Buffer.byteLength(dbService.getSerializedSnapshot(), 'utf8'),
    });
  });

  router.post('/db/bootstrap-if-empty', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object' || !Array.isArray(body.students)) {
      res.status(400).json({ ok: false, error: 'Invalid bootstrap snapshot payload.' });
      return;
    }

    const alreadyPopulated =
      runtime.getExistsOnDisk() ||
      dbService.getStudents().length > 0 ||
      dbService.getAttempts().length > 0 ||
      dbService.getTeachers().length > 0 ||
      dbService.getUploadedFiles().length > 0;

    if (!alreadyPopulated) {
      dbService.configureServerPersistence({
        initialJson: JSON.stringify(body),
        onPersist: runtime.persistToDisk,
        onServerBackup: runtime.writeDiskBackup,
      });
      runtime.persistToDisk(dbService.getSerializedSnapshot());
    }

    res.json(runtime.buildSnapshotResponse());
  });

  router.delete('/db', (_req: Request, res: Response) => {
    if (dbService.getStudents().length > 0 || dbService.getAttempts().length > 0) {
      runtime.writeDiskBackup('ktu_pre_clear_all', dbService.exportFullBackupJson());
    }
    dbService.clearAllData();
    res.json(runtime.buildSnapshotResponse());
  });

  router.post('/restore', (req: Request, res: Response) => {
    const body = req.body as { jsonText?: unknown; adminUser?: unknown } | undefined;
    if (!body || typeof body.jsonText !== 'string') {
      res.status(400).json({ ok: false, error: 'jsonText string is required.' });
      return;
    }
    const adminUser = requireAdminRole(body.adminUser);
    if (!adminUser) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
      return;
    }
    const result = dbService.restoreFromBackupJson(body.jsonText, adminUser);
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }
    res.json({
      ...result,
      ...runtime.buildSnapshotResponse(),
    });
  });

  router.get('/backup/download', (_req: Request, res: Response) => {
    const json = dbService.exportFullBackupJson();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `ktu_result_backup_${stamp}.json`;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(json);
  });

  router.post('/backup/save', (req: Request, res: Response) => {
    try {
      const body = req.body as { prefix?: unknown } | undefined;
      const prefix =
        body && typeof body.prefix === 'string' && body.prefix.trim()
          ? body.prefix.trim()
          : 'ktu_pre_cleanup';
      const json = dbService.exportFullBackupJson();
      const filename = runtime.writeDiskBackup(prefix, json);
      const target = safeResolveSubdir(runtime.backupsDir, filename);
      const stat = fs.statSync(target);
      res.json({
        ok: true,
        filename,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to save server backup' });
    }
  });

  router.get('/backups', (_req: Request, res: Response) => {
    try {
      const entries = fs.existsSync(runtime.backupsDir) ? fs.readdirSync(runtime.backupsDir) : [];
      const backups = entries
        .filter((name) => name.endsWith('.json') && !name.includes('.tmp.'))
        .map((filename) => {
          const target = safeResolveSubdir(runtime.backupsDir, filename);
          const stat = fs.statSync(target);
          return {
            filename,
            sizeBytes: stat.size,
            createdAt: stat.mtime.toISOString(),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 25);
      res.json({ ok: true, backups });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to list server backups' });
    }
  });

  router.get('/backups/file/:filename', (req: Request, res: Response) => {
    try {
      const filename = String(req.params.filename || '').trim();
      if (!filename || filename.includes('/') || filename.includes('\\') || !filename.endsWith('.json')) {
        res.status(400).json({ ok: false, error: 'Invalid backup filename.' });
        return;
      }
      const target = safeResolveSubdir(runtime.backupsDir, filename);
      if (!fs.existsSync(target)) {
        res.status(404).json({ ok: false, error: 'Backup file not found.' });
        return;
      }
      const json = fs.readFileSync(target, 'utf8');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${sanitizeDownloadFilename(filename, 'backup.json')}"`);
      res.send(json);
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to download backup' });
    }
  });

  router.post('/backups/restore', (req: Request, res: Response) => {
    try {
      const body = req.body as { filename?: unknown; adminUser?: unknown } | undefined;
      const filename = body && typeof body.filename === 'string' ? body.filename.trim() : '';
      if (!filename || filename.includes('/') || filename.includes('\\') || !filename.endsWith('.json')) {
        res.status(400).json({ ok: false, error: 'Valid server backup filename is required.' });
        return;
      }
      const adminUser = requireAdminRole(body?.adminUser);
      if (!adminUser) {
        res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
        return;
      }
      const target = safeResolveSubdir(runtime.backupsDir, filename);
      if (!fs.existsSync(target)) {
        res.status(404).json({ ok: false, error: 'Server backup file not found.' });
        return;
      }
      if (dbService.getStudents().length > 0 || dbService.getAttempts().length > 0) {
        runtime.writeDiskBackup('ktu_pre_restore', dbService.exportFullBackupJson());
      }
      const jsonText = fs.readFileSync(target, 'utf8');
      const result = dbService.restoreFromBackupJson(jsonText, adminUser);
      if (!result.ok) {
        res.status(400).json({ ok: false, error: result.error });
        return;
      }
      res.json({
        ...result,
        ...runtime.buildSnapshotResponse(),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to restore server backup' });
    }
  });

  return router;
}
