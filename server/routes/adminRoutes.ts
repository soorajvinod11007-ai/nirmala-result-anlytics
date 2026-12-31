/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Router, Request, Response } from 'express';
import { dbService } from '../services/db.ts';
import type { AdminTableName, BatchCommitOp, Student } from '../../shared/types.ts';
import { PersistenceRuntime, requireAdminRole } from './helpers.ts';

export function createAdminRouter(runtime: PersistenceRuntime): Router {
  const router = Router();

  router.post('/admin/dependencies', (req: Request, res: Response) => {
    const body = req.body as { table?: unknown; id?: unknown } | undefined;
    if (!body || typeof body.table !== 'string' || typeof body.id !== 'string') {
      res.status(400).json({ ok: false, error: 'table and id are required.' });
      return;
    }
    const dependencies = dbService.adminGetDependencies(body.table as AdminTableName, body.id);
    res.json({ ok: true, dependencies });
  });

  router.post('/admin/create-row', (req: Request, res: Response) => {
    const body = req.body as {
      table?: unknown;
      payload?: unknown;
      adminUser?: unknown;
    } | undefined;
    if (!body || typeof body.table !== 'string' || !body.payload || typeof body.payload !== 'object') {
      res.status(400).json({ ok: false, error: 'table and payload object are required.' });
      return;
    }
    const adminUser = requireAdminRole(body.adminUser);
    if (!adminUser) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
      return;
    }
    const result = dbService.adminCreateRow(
      body.table as AdminTableName,
      body.payload as Record<string, unknown>,
      adminUser
    );
    res.status(result.ok ? 200 : 400).json({
      result,
      ...runtime.buildSnapshotResponse(),
    });
  });

  router.post('/admin/update-field', (req: Request, res: Response) => {
    const body = req.body as {
      table?: unknown;
      id?: unknown;
      field?: unknown;
      value?: unknown;
      adminUser?: unknown;
    } | undefined;
    if (!body || typeof body.table !== 'string' || typeof body.id !== 'string' || typeof body.field !== 'string') {
      res.status(400).json({ ok: false, error: 'table, id, and field are required.' });
      return;
    }
    const adminUser = requireAdminRole(body.adminUser);
    if (!adminUser) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
      return;
    }
    const result = dbService.adminUpdateField(
      body.table as AdminTableName,
      body.id,
      body.field,
      body.value,
      adminUser
    );
    res.status(result.ok ? 200 : 400).json({
      result,
      ...runtime.buildSnapshotResponse(),
    });
  });

  router.post('/admin/delete-row', (req: Request, res: Response) => {
    const body = req.body as {
      table?: unknown;
      id?: unknown;
      cascade?: unknown;
      adminUser?: unknown;
    } | undefined;
    if (!body || typeof body.table !== 'string' || typeof body.id !== 'string') {
      res.status(400).json({ ok: false, error: 'table and id are required.' });
      return;
    }
    const adminUser = requireAdminRole(body.adminUser);
    if (!adminUser) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
      return;
    }
    const result = dbService.adminDeleteRow(
      body.table as AdminTableName,
      body.id,
      adminUser,
      Boolean(body.cascade)
    );
    res.status(result.ok ? 200 : 400).json({
      result,
      ...runtime.buildSnapshotResponse(),
    });
  });

  router.post('/admin/batch-commit', (req: Request, res: Response) => {
    const body = req.body as {
      table?: unknown;
      ops?: unknown;
      adminUser?: unknown;
    } | undefined;
    if (!body || typeof body.table !== 'string' || !Array.isArray(body.ops)) {
      res.status(400).json({ ok: false, error: 'table and ops array are required.' });
      return;
    }
    const adminUser = requireAdminRole(body.adminUser);
    if (!adminUser) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
      return;
    }
    const result = dbService.adminBatchCommit(
      body.table as AdminTableName,
      body.ops as BatchCommitOp[],
      adminUser
    );
    res.status(result.ok ? 200 : 400).json({
      result,
      ...runtime.buildSnapshotResponse(),
    });
  });

  router.post('/admin/undo', (req: Request, res: Response) => {
    const body = req.body as { adminUser?: unknown } | undefined;
    const adminUser = requireAdminRole(body?.adminUser);
    if (!adminUser) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
      return;
    }
    const result = dbService.undoLastChange(adminUser);
    res.status(result.ok ? 200 : 400).json({
      result,
      ...runtime.buildSnapshotResponse(),
    });
  });

  router.post('/admin/redo', (req: Request, res: Response) => {
    const body = req.body as { adminUser?: unknown } | undefined;
    const adminUser = requireAdminRole(body?.adminUser);
    if (!adminUser) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
      return;
    }
    const result = dbService.redoLastChange(adminUser);
    res.status(result.ok ? 200 : 400).json({
      result,
      ...runtime.buildSnapshotResponse(),
    });
  });

  router.post('/admin/students/:id/details', (req: Request, res: Response) => {
    const studentId = String(req.params.id || '').trim();
    const body = req.body as {
      updates?: Partial<
        Pick<
          Student,
          | 'name'
          | 'admissionNumber'
          | 'branchCode'
          | 'batchName'
          | 'status'
          | 'division'
          | 'scheme'
          | 'priorRegisterNumbers'
          | 'isYearBack'
          | 'isCollegeTransfer'
          | 'lateralJoinSemester'
          | 'priorBatchName'
          | 'priorScheme'
        >
      >;
      adminUser?: unknown;
    } | undefined;
    if (!studentId || !body?.updates || typeof body.updates !== 'object') {
      res.status(400).json({ ok: false, error: 'studentId and updates object are required.' });
      return;
    }
    const adminUser = requireAdminRole(body.adminUser);
    if (!adminUser) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
      return;
    }
    dbService.updateStudentDetails(studentId, body.updates, { id: adminUser.id, name: adminUser.name });
    res.json({
      ...runtime.buildSnapshotResponse(),
    });
  });

  router.post('/admin/students/:id/register-number', (req: Request, res: Response) => {
    const studentId = String(req.params.id || '').trim();
    const body = req.body as {
      registerNumber?: unknown;
      adminUser?: unknown;
    } | undefined;
    if (!studentId || typeof body?.registerNumber !== 'string') {
      res.status(400).json({ ok: false, error: 'studentId and registerNumber string are required.' });
      return;
    }
    const adminUser = requireAdminRole(body.adminUser);
    if (!adminUser) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
      return;
    }
    const outcome = dbService.assignRegisterNumber(studentId, body.registerNumber, {
      id: adminUser.id,
      name: adminUser.name,
    });
    res.json({
      outcome,
      ...runtime.buildSnapshotResponse(),
    });
  });

  router.post('/admin/recalculate', (req: Request, res: Response) => {
    const body = req.body as { adminUser?: unknown } | undefined;
    const adminUser = requireAdminRole(body?.adminUser);
    if (!adminUser) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
      return;
    }
    const count = dbService.recalculateAllStandings({ id: adminUser.id, name: adminUser.name });
    res.json({
      count,
      ...runtime.buildSnapshotResponse(),
    });
  });

  router.post('/admin/current-batches', (req: Request, res: Response) => {
    const body = req.body as { currentBatches?: unknown; adminUser?: unknown } | undefined;
    if (!body || !Array.isArray(body.currentBatches)) {
      res.status(400).json({ ok: false, error: 'currentBatches array is required.' });
      return;
    }
    const adminUser = requireAdminRole(body.adminUser);
    if (!adminUser) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
      return;
    }
    const result = dbService.setCurrentBatches(
      body.currentBatches.map((x) => String(x)),
      adminUser
    );
    res.status(result.ok ? 200 : 400).json({
      result,
      ...runtime.buildSnapshotResponse(),
    });
  });

  return router;
}
