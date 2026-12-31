/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Router, Request, Response } from 'express';
import { dbService } from '../services/db.ts';
import {
  exportStudentsBranchWiseExcelBuffer,
  exportTableToExcelBuffer,
} from '../services/excelExporter.ts';
import { sanitizeDownloadFilename } from './helpers.ts';

export function createExportRouter(): Router {
  const router = Router();

  router.post('/export/table', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        title?: unknown;
        columns?: unknown;
        rows?: unknown;
        sheetName?: unknown;
        filename?: unknown;
      } | undefined;

      if (!body || typeof body.title !== 'string' || !Array.isArray(body.columns) || !Array.isArray(body.rows)) {
        res.status(400).json({ ok: false, error: 'title, columns array, and rows array are required.' });
        return;
      }

      const columns = body.columns as Array<{ header: string; key: string; width?: number }>;
      const rows = body.rows as Record<string, unknown>[];
      const sheetName = typeof body.sheetName === 'string' && body.sheetName.trim() ? body.sheetName.trim() : 'Export';
      const bytes = await exportTableToExcelBuffer(body.title, columns, rows, sheetName);

      const safeName = sanitizeDownloadFilename(
        typeof body.filename === 'string' ? body.filename : `${body.title}.xlsx`,
        'Table_Export.xlsx'
      );
      const finalName = safeName.toLowerCase().endsWith('.xlsx') ? safeName : `${safeName}.xlsx`;

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${finalName}"`);
      res.send(Buffer.from(bytes));
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Excel export failed' });
    }
  });

  router.get('/export/students-branch-wise', async (_req: Request, res: Response) => {
    try {
      const bytes = await exportStudentsBranchWiseExcelBuffer(dbService.getStudents());
      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="Students_Branch_Wise_${stamp}.xlsx"`
      );
      res.send(Buffer.from(bytes));
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Student export failed' });
    }
  });

  return router;
}
