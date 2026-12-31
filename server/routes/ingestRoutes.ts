/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Router, Request, Response } from 'express';
import { dbService } from '../services/db.ts';
import { parsePdfBytes, parsePdfTextAndIngest } from '../services/pdfParser.ts';
import {
  generateStudentListTemplateBuffer,
  parseSpreadsheetBytes,
  validateAndBuildPreview,
} from '../services/studentListParser.ts';
import type { ColumnMapping, ParsedSpreadsheetData } from '../../shared/types.ts';
import { PersistenceRuntime, requireAdminRole } from './helpers.ts';

export function createIngestRouter(runtime: PersistenceRuntime): Router {
  const router = Router();

  router.post('/ingest/pdf', async (req: Request, res: Response) => {
    try {
      let bytes: Uint8Array;
      let fileName = 'uploaded.pdf';
      let forceReingest = false;
      let adminUser = { id: 'u_admin_1', name: 'Academic Cell Admin' };

      if (Buffer.isBuffer(req.body)) {
        bytes = new Uint8Array(req.body);
        const rawHeaderName = req.header('x-file-name');
        if (rawHeaderName) {
          try {
            fileName = decodeURIComponent(rawHeaderName);
          } catch {
            fileName = rawHeaderName;
          }
        }
        forceReingest = req.header('x-force-reingest') === 'true';
        const hAdminId = req.header('x-admin-id');
        const hAdminName = req.header('x-admin-name');
        if (hAdminId) {
          try {
            adminUser.id = decodeURIComponent(hAdminId);
          } catch {
            adminUser.id = hAdminId;
          }
        }
        if (hAdminName) {
          try {
            adminUser.name = decodeURIComponent(hAdminName);
          } catch {
            adminUser.name = hAdminName;
          }
        }
      } else if (req.body && typeof req.body === 'object' && typeof req.body.fileBase64 === 'string') {
        const buf = Buffer.from(req.body.fileBase64, 'base64');
        bytes = new Uint8Array(buf);
        if (typeof req.body.fileName === 'string' && req.body.fileName.trim()) {
          fileName = req.body.fileName.trim();
        }
        forceReingest = Boolean(req.body.forceReingest);
        const validated = requireAdminRole(req.body.adminUser);
        if (!validated) {
          res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
          return;
        }
        adminUser = { id: validated.id, name: validated.name };
      } else {
        res.status(400).json({ ok: false, error: 'PDF binary body or fileBase64 payload is required.' });
        return;
      }

      if (bytes.byteLength === 0) {
        res.status(400).json({ ok: false, error: 'Empty PDF payload.' });
        return;
      }

      const parseResult = await parsePdfBytes(bytes, fileName, bytes.byteLength, adminUser, forceReingest);
      res.json({
        parseResult,
        ...runtime.buildSnapshotResponse(),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'PDF parsing failed on server.',
      });
    }
  });

  router.post('/ingest/pdf-text', (req: Request, res: Response) => {
    const body = req.body as {
      fileName?: unknown;
      fileHash?: unknown;
      fileSize?: unknown;
      text?: unknown;
      metadata?: unknown;
      adminUser?: unknown;
      forceReingest?: unknown;
    } | undefined;

    if (!body || typeof body.text !== 'string' || typeof body.fileName !== 'string' || typeof body.fileHash !== 'string') {
      res.status(400).json({ ok: false, error: 'fileName, fileHash, and text strings are required.' });
      return;
    }
    const adminUser = requireAdminRole(body.adminUser);
    if (!adminUser) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
      return;
    }

    const parseResult = parsePdfTextAndIngest({
      fileName: body.fileName,
      fileHash: body.fileHash,
      fileSize: typeof body.fileSize === 'number' ? body.fileSize : Buffer.byteLength(body.text, 'utf8'),
      text: body.text,
      metadata: (body.metadata && typeof body.metadata === 'object' ? body.metadata : null) as Record<string, unknown> | null,
      adminUser: { id: adminUser.id, name: adminUser.name },
      forceReingest: Boolean(body.forceReingest),
    });

    res.json({
      parseResult,
      ...runtime.buildSnapshotResponse(),
    });
  });

  router.post('/ingest/student-list/parse', async (req: Request, res: Response) => {
    try {
      let bytes: Uint8Array;
      let fileName = 'student_list.xlsx';
      let forceReingest = false;

      if (Buffer.isBuffer(req.body)) {
        bytes = new Uint8Array(req.body);
        const rawHeaderName = req.header('x-file-name');
        if (rawHeaderName) {
          try {
            fileName = decodeURIComponent(rawHeaderName);
          } catch {
            fileName = rawHeaderName;
          }
        }
        forceReingest = req.header('x-force-reingest') === 'true';
      } else if (req.body && typeof req.body === 'object' && typeof req.body.fileBase64 === 'string') {
        bytes = new Uint8Array(Buffer.from(req.body.fileBase64, 'base64'));
        if (typeof req.body.fileName === 'string' && req.body.fileName.trim()) {
          fileName = req.body.fileName.trim();
        }
        forceReingest = Boolean(req.body.forceReingest);
      } else {
        res.status(400).json({ ok: false, error: 'Spreadsheet binary body or fileBase64 payload is required.' });
        return;
      }

      if (bytes.byteLength === 0) {
        res.status(400).json({ ok: false, error: 'Empty spreadsheet file.' });
        return;
      }

      const parsed = await parseSpreadsheetBytes(bytes, fileName, bytes.byteLength, forceReingest);
      res.json({ ok: true, parsed });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to parse student list spreadsheet.',
      });
    }
  });

  router.post('/ingest/student-list/preview', (req: Request, res: Response) => {
    const body = req.body as {
      parsed?: ParsedSpreadsheetData;
      mapping?: ColumnMapping;
    } | undefined;
    if (!body || !body.parsed || !Array.isArray(body.parsed.rawRows) || !body.mapping?.studentName) {
      res.status(400).json({ ok: false, error: 'parsed spreadsheet data and column mapping are required.' });
      return;
    }
    try {
      const preview = validateAndBuildPreview(body.parsed, body.mapping);
      res.json({ ok: true, preview });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to build student list preview.',
      });
    }
  });

  router.post('/ingest/student-list', (req: Request, res: Response) => {
    const body = req.body as {
      fileName?: unknown;
      fileHash?: unknown;
      fileSize?: unknown;
      operations?: unknown;
      adminUser?: unknown;
    } | undefined;

    if (!body || typeof body.fileName !== 'string' || typeof body.fileHash !== 'string' || !Array.isArray(body.operations)) {
      res.status(400).json({ ok: false, error: 'Invalid student list import payload.' });
      return;
    }
    const adminUser = requireAdminRole(body.adminUser);
    if (!adminUser) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
      return;
    }

    const committed = dbService.commitStudentListImport({
      fileName: body.fileName,
      fileHash: body.fileHash,
      fileSize: typeof body.fileSize === 'number' ? body.fileSize : 0,
      operations: body.operations as Parameters<typeof dbService.commitStudentListImport>[0]['operations'],
      adminUser: { id: adminUser.id, name: adminUser.name },
    });

    res.json({
      committed,
      ...runtime.buildSnapshotResponse(),
    });
  });

  router.get('/ingest/student-list/template', async (_req: Request, res: Response) => {
    try {
      const bytes = await generateStudentListTemplateBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="Student_List_Template.xlsx"');
      res.send(Buffer.from(bytes));
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Template export failed' });
    }
  });

  router.post('/ingest/clear-history', (req: Request, res: Response) => {
    const body = req.body as { adminUser?: unknown } | undefined;
    const adminUser = requireAdminRole(body?.adminUser);
    if (!adminUser) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
      return;
    }
    dbService.clearIngestionHistory({ id: adminUser.id, name: adminUser.name });
    res.json(runtime.buildSnapshotResponse());
  });

  router.delete('/ingest/files/:id', (req: Request, res: Response) => {
    const fileId = String(req.params.id || '').trim();
    if (!fileId) {
      res.status(400).json({ ok: false, error: 'File ID is required.' });
      return;
    }
    const body = (req.body || {}) as { cascade?: unknown; adminUser?: unknown };
    const adminUser = requireAdminRole(body.adminUser);
    if (!adminUser) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
      return;
    }
    const result = dbService.adminDeleteRow('uploaded_files', fileId, adminUser, Boolean(body.cascade));
    res.status(result.ok ? 200 : 400).json({
      result,
      ...runtime.buildSnapshotResponse(),
    });
  });

  return router;
}
