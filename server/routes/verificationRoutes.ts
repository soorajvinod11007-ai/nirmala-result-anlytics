/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Router, Request, Response } from 'express';
import { dbService } from '../services/db.ts';
import type { StudentBranchCode } from '../../shared/types.ts';
import { PersistenceRuntime, requireAdminRole } from './helpers.ts';

export function createVerificationRouter(runtime: PersistenceRuntime): Router {
  const router = Router();

  const buildSummary = () => ({
    ok: true as const,
    report: dbService.getLiveDiagnosticReport(),
    cleanupPreview: dbService.getCleanupPreview(),
    teacherCleanupPreview: dbService.previewTeacherNameAndDeptCleanup(),
    subjectBackfillPreview: dbService.previewSubjectNameBackfill(),
    branchFixPreview: dbService.previewStudentBranchFixes(),
    pendingMatchProposals: dbService.getExistingPendingMatchProposals(),
    statusSyncPreview: dbService.previewStatusSyncFromCurrentBatches(),
    crossBatchItems: dbService.getCrossBatchReviewItems(),
    reviewQueue: dbService.getPdfReviewQueue(),
    currentBatches: dbService.getCurrentBatches(),
  });

  router.get('/verification/summary', (_req: Request, res: Response) => {
    res.json(buildSummary());
  });

  router.post('/verification/cleanup', async (req: Request, res: Response) => {
    const body = req.body as {
      action?: unknown;
      adminUser?: unknown;
      actions?: unknown;
      confirmDeleteWithResults?: unknown;
      ops?: unknown;
      teacherIds?: unknown;
      subjectIds?: unknown;
      nextCurrentBatches?: unknown;
      studentIds?: unknown;
      keepStudentId?: unknown;
      mergeStudentIds?: unknown;
      reviewStudentIds?: unknown;
    } | undefined;

    if (!body || typeof body.action !== 'string') {
      res.status(400).json({ ok: false, error: 'Cleanup action string is required.' });
      return;
    }
    const adminUser = requireAdminRole(body.adminUser);
    if (!adminUser) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
      return;
    }

    try {
      let result: unknown;
      switch (body.action) {
        case 'studentCleanup': {
          const actions = Array.isArray(body.actions)
            ? (body.actions as Array<{ studentId: string; action: 'remove' | 'inactive' | 'review' | 'keep' }>)
            : [];
          result = await dbService.runWithServerAutoBackup('ktu_pre_student_cleanup', () =>
            dbService.executeStudentCleanup(actions, Boolean(body.confirmDeleteWithResults), adminUser)
          );
          break;
        }
        case 'teacherCleanup': {
          const ops = (body.ops && typeof body.ops === 'object' ? body.ops : {}) as {
            mergeGroups?: Array<{ keepTeacherId: string; mergeTeacherIds: string[] }>;
            removeTeacherIds?: string[];
          };
          result = await dbService.runWithServerAutoBackup('ktu_pre_teacher_cleanup', () =>
            dbService.executeTeacherCleanup(ops, adminUser)
          );
          break;
        }
        case 'teacherNameAndDept': {
          const teacherIds = Array.isArray(body.teacherIds) ? body.teacherIds.map(String) : null;
          result = await dbService.runWithServerAutoBackup('ktu_pre_teacher_name_fix', () =>
            dbService.applyTeacherNameAndDeptCleanup(teacherIds, adminUser)
          );
          break;
        }
        case 'subjectBackfill': {
          const subjectIds = Array.isArray(body.subjectIds) ? body.subjectIds.map(String) : null;
          result = await dbService.runWithServerAutoBackup('ktu_pre_subject_names', () =>
            dbService.applySubjectNameBackfill(subjectIds, adminUser)
          );
          break;
        }
        case 'statusSync': {
          const nextBatches = Array.isArray(body.nextCurrentBatches)
            ? body.nextCurrentBatches.map(String)
            : undefined;
          result = await dbService.runWithServerAutoBackup('ktu_pre_status_sync', () =>
            dbService.applyStatusSyncFromCurrentBatches(adminUser, nextBatches)
          );
          break;
        }
        case 'branchFixes': {
          const studentIds = Array.isArray(body.studentIds) ? body.studentIds.map(String) : null;
          result = await dbService.runWithServerAutoBackup('ktu_pre_branch_fix', () =>
            dbService.applyStudentBranchFixes(studentIds, adminUser)
          );
          break;
        }
        case 'mergeDuplicateStudents': {
          const keepId = typeof body.keepStudentId === 'string' ? body.keepStudentId : '';
          const mergeIds = Array.isArray(body.mergeStudentIds) ? body.mergeStudentIds.map(String) : [];
          result = await dbService.runWithServerAutoBackup('ktu_pre_student_merge', () =>
            dbService.mergeDuplicateStudents(keepId, mergeIds, adminUser)
          );
          break;
        }
        case 'sendDuplicateToReview': {
          const keepId = typeof body.keepStudentId === 'string' ? body.keepStudentId : '';
          const reviewIds = Array.isArray(body.reviewStudentIds) ? body.reviewStudentIds.map(String) : [];
          result = await dbService.runWithServerAutoBackup('ktu_pre_student_review', () =>
            dbService.sendDuplicateGroupToReview(keepId, reviewIds, adminUser)
          );
          break;
        }
        default:
          res.status(400).json({ ok: false, error: `Unsupported cleanup action: ${body.action}` });
          return;
      }

      const crudRes = result as { ok?: boolean };
      res.status(crudRes?.ok === false ? 400 : 200).json({
        result,
        summary: buildSummary(),
        ...runtime.buildSnapshotResponse(),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Cleanup execution failed' });
    }
  });

  router.post('/verification/review', async (req: Request, res: Response) => {
    const body = req.body as {
      action?: unknown;
      adminUser?: unknown;
      links?: unknown;
      reviewId?: unknown;
      targetStudentId?: unknown;
      overrideName?: unknown;
      overrideBranch?: unknown;
      overrideBatch?: unknown;
      studentId?: unknown;
      resolution?: unknown;
    } | undefined;

    if (!body || typeof body.action !== 'string') {
      res.status(400).json({ ok: false, error: 'Review action string is required.' });
      return;
    }
    const adminUser = requireAdminRole(body.adminUser);
    if (!adminUser) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin role required.' });
      return;
    }

    try {
      let result: unknown;
      switch (body.action) {
        case 'confirmPendingLinks': {
          const links = Array.isArray(body.links)
            ? (body.links as Array<{ pendingStudentId: string; targetPdfStudentId: string }>)
            : [];
          result = await dbService.runWithServerAutoBackup('ktu_pre_pending_link', () =>
            dbService.confirmPendingStudentLinks(links, adminUser)
          );
          break;
        }
        case 'link': {
          if (typeof body.reviewId !== 'string' || typeof body.targetStudentId !== 'string') {
            res.status(400).json({ ok: false, error: 'reviewId and targetStudentId are required.' });
            return;
          }
          const rId = body.reviewId;
          const tId = body.targetStudentId;
          result = await dbService.runWithServerAutoBackup('ktu_pre_review_link', () =>
            dbService.resolvePdfReviewLink(rId, tId, adminUser)
          );
          break;
        }
        case 'approveNew': {
          if (typeof body.reviewId !== 'string') {
            res.status(400).json({ ok: false, error: 'reviewId is required.' });
            return;
          }
          result = dbService.resolvePdfReviewApproveNew(
            body.reviewId,
            adminUser,
            typeof body.overrideName === 'string' ? body.overrideName : undefined,
            typeof body.overrideBranch === 'string' ? (body.overrideBranch as StudentBranchCode) : undefined,
            typeof body.overrideBatch === 'string' ? body.overrideBatch : undefined
          );
          break;
        }
        case 'reject': {
          if (typeof body.reviewId !== 'string') {
            res.status(400).json({ ok: false, error: 'reviewId is required.' });
            return;
          }
          result = dbService.resolvePdfReviewReject(body.reviewId, adminUser);
          break;
        }
        case 'resolveCrossBatch': {
          if (typeof body.studentId !== 'string') {
            res.status(400).json({ ok: false, error: 'studentId is required.' });
            return;
          }
          const resolution =
            body.resolution === 'keep_stored' || body.resolution === 'unlink_reg_batch' ? body.resolution : '';
          result = dbService.resolveCrossBatchStudent(body.studentId, resolution, adminUser);
          break;
        }
        default:
          res.status(400).json({ ok: false, error: `Unsupported review action: ${body.action}` });
          return;
      }

      const crudRes = result as { ok?: boolean };
      res.status(crudRes?.ok === false ? 400 : 200).json({
        result,
        summary: buildSummary(),
        ...runtime.buildSnapshotResponse(),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Review action failed' });
    }
  });

  return router;
}
