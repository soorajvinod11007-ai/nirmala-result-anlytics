/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Router, Request, Response } from 'express';
import { dbService } from '../services/db.ts';
import {
  generateTemplate1Buffer,
  generateTemplate2Buffer,
  generateTemplate3Buffer,
  generateTemplate4Buffer,
  generateTemplate5Buffer,
} from '../services/excelExporter.ts';
import {
  formatAcademicYearShort,
  normalizeAcademicYearFull,
} from '../../shared/ktuCourseUtils.ts';
import { sanitizeDownloadFilename } from './helpers.ts';

export function createReportRouter(): Router {
  const router = Router();

  router.get('/reports/options', (_req: Request, res: Response) => {
    const batches = dbService.getBatches();
    const branches = dbService.getBranches();
    const teachers = dbService.getTeachers();

    const allAyFullSet = new Set<string>(['2022-2023', '2023-2024', '2024-2025', '2025-2026']);
    batches.forEach((b) => {
      const m = b.name.match(/^(20\d{2})\s*[-–]\s*(20\d{2})$/);
      if (m) {
        const startY = parseInt(m[1], 10);
        for (let offset = 0; offset < 4; offset++) {
          allAyFullSet.add(`${startY + offset}-${startY + offset + 1}`);
        }
      }
    });
    dbService.getAttempts().forEach((a) => {
      const norm = normalizeAcademicYearFull(a.academicYear);
      if (norm && norm !== 'Unassigned') allAyFullSet.add(norm);
    });

    const academicYearsFull = Array.from(allAyFullSet)
      .filter((ay) => /^20\d{2}-20\d{2}$/.test(ay))
      .sort((a, b) => a.localeCompare(b));
    const academicYearsShort = Array.from(
      new Set(academicYearsFull.map((ay) => formatAcademicYearShort(ay)))
    )
      .filter(Boolean)
      .sort((a, b) => b.localeCompare(a));

    res.json({
      ok: true,
      data: {
        batches,
        branches,
        teachers,
        academicYearsFull,
        academicYearsShort,
      },
    });
  });

  router.get('/reports/template1/export', async (req: Request, res: Response) => {
    try {
      const teacherId = String(req.query.teacherId || '').trim();
      if (!teacherId) {
        res.status(400).json({ ok: false, error: 'teacherId is required' });
        return;
      }
      const bytes = await generateTemplate1Buffer(teacherId);
      const teacher = dbService.getTeachers().find((t) => t.id === teacherId);
      const filename = sanitizeDownloadFilename(
        `Template_1_Faculty_History_${teacher?.name || 'Faculty'}.xlsx`,
        'Template_1_Faculty_History.xlsx'
      );
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(Buffer.from(bytes));
    } catch (err) {
      res.status(404).json({ ok: false, error: err instanceof Error ? err.message : 'Export failed' });
    }
  });

  router.get('/reports/template1/:teacherId', (req: Request, res: Response) => {
    const teacherId = String(req.params.teacherId || '').trim();
    const data = dbService.getFacultyPerformanceHistory(teacherId);
    if (!data) {
      res.status(404).json({ ok: false, error: 'Faculty not found' });
      return;
    }
    res.json({ ok: true, data });
  });

  router.get('/reports/template2', (req: Request, res: Response) => {
    const batchName = String(req.query.batchName || '').trim();
    const branchCode = typeof req.query.branchCode === 'string' && req.query.branchCode.trim()
      ? req.query.branchCode.trim()
      : undefined;
    if (!batchName) {
      res.status(400).json({ ok: false, error: 'batchName is required' });
      return;
    }
    res.json({ ok: true, data: dbService.getSupplementaryStatus(batchName, branchCode) });
  });

  router.get('/reports/template2/export', async (req: Request, res: Response) => {
    try {
      const batchName = String(req.query.batchName || '').trim();
      const branchCode = typeof req.query.branchCode === 'string' && req.query.branchCode.trim()
        ? req.query.branchCode.trim()
        : undefined;
      if (!batchName) {
        res.status(400).json({ ok: false, error: 'batchName is required' });
        return;
      }
      const bytes = await generateTemplate2Buffer(batchName, branchCode);
      const filename = sanitizeDownloadFilename(
        `Template_2_Supplementary_Status_${batchName}_${branchCode || 'ALL'}.xlsx`,
        'Template_2_Supplementary_Status.xlsx'
      );
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(Buffer.from(bytes));
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Export failed' });
    }
  });

  router.get('/reports/template3', (req: Request, res: Response) => {
    const academicYear = String(req.query.academicYear || '').trim();
    if (!academicYear) {
      res.status(400).json({ ok: false, error: 'academicYear is required' });
      return;
    }
    res.json({ ok: true, data: dbService.getProgramSemesterWise(academicYear) });
  });

  router.get('/reports/template3/export', async (req: Request, res: Response) => {
    try {
      const academicYear = String(req.query.academicYear || '').trim();
      if (!academicYear) {
        res.status(400).json({ ok: false, error: 'academicYear is required' });
        return;
      }
      const bytes = await generateTemplate3Buffer(academicYear);
      const filename = sanitizeDownloadFilename(
        `Template_3_Program_Semester_Wise_${academicYear}.xlsx`,
        'Template_3_Program_Semester_Wise.xlsx'
      );
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(Buffer.from(bytes));
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Export failed' });
    }
  });

  router.get('/reports/template4', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      data: dbService.getGraduationStatistics(),
      diagnostics: dbService.getGraduationStatisticsDiagnostics(),
    });
  });

  router.get('/reports/template4/export', async (_req: Request, res: Response) => {
    try {
      const bytes = await generateTemplate4Buffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="Template_4_Graduation_Statistics_15Years.xlsx"');
      res.send(Buffer.from(bytes));
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Export failed' });
    }
  });

  router.get('/reports/template5', (req: Request, res: Response) => {
    const semester = Number(req.query.semester);
    const programName = String(req.query.programName || 'Engineering').trim();
    const branchCode = String(req.query.branchCode || '').trim();
    const batchName = String(req.query.batchName || '').trim();
    const academicYear = String(req.query.academicYear || '').trim();
    const division =
      typeof req.query.division === 'string' && req.query.division.trim() && req.query.division.trim().toUpperCase() !== 'ALL'
        ? req.query.division.trim()
        : undefined;
    if (!Number.isInteger(semester) || semester < 1 || semester > 8 || !branchCode || !batchName || !academicYear) {
      res.status(400).json({ ok: false, error: 'semester (1..8), branchCode, batchName, and academicYear are required.' });
      return;
    }
    res.json({
      ok: true,
      data: dbService.getCourseWiseFacultyWisePerformance(
        semester,
        programName,
        branchCode,
        batchName,
        academicYear,
        division
      ),
    });
  });

  router.get('/reports/template5/export', async (req: Request, res: Response) => {
    try {
      const semester = Number(req.query.semester);
      const programName = String(req.query.programName || 'Engineering').trim();
      const branchCode = String(req.query.branchCode || '').trim();
      const batchName = String(req.query.batchName || '').trim();
      const academicYear = String(req.query.academicYear || '').trim();
      const division =
        typeof req.query.division === 'string' && req.query.division.trim() && req.query.division.trim().toUpperCase() !== 'ALL'
          ? req.query.division.trim()
          : undefined;
      if (!Number.isInteger(semester) || semester < 1 || semester > 8 || !branchCode || !batchName || !academicYear) {
        res.status(400).json({ ok: false, error: 'semester (1..8), branchCode, batchName, and academicYear are required.' });
        return;
      }
      const bytes = await generateTemplate5Buffer(
        semester,
        programName,
        branchCode,
        batchName,
        academicYear,
        division
      );
      const divSuffix = division ? `_${division.replace(/\s+/g, '_')}` : '';
      const filename = sanitizeDownloadFilename(
        `Template_5_Course_Faculty_Wise_S${semester}_${branchCode}${divSuffix}.xlsx`,
        `Template_5_Course_Faculty_Wise_S${semester}.xlsx`
      );
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(Buffer.from(bytes));
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Export failed' });
    }
  });

  return router;
}
