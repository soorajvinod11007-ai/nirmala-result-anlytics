/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AdminTableName,
  AuditLog,
  Batch,
  BatchCommitOp,
  BatchCommitResult,
  Branch,
  CleanupPreviewData,
  ColumnMapping,
  CrossBatchMismatchEvidence,
  CrudResult,
  DependencySummary,
  ExistingPendingMatchProposal,
  KtuScheme,
  LiveDiagnosticReport,
  ManagedUser,
  ParseResult,
  ParsedSpreadsheetData,
  PdfReviewItem,
  ReportOptionsData,
  ResultAttempt,
  ServerBackupEntry,
  StatusSyncPreview,
  Student,
  StudentBranchCode,
  StudentBranchFixPreview,
  StudentEffectiveCourse,
  StudentSemesterSummary,
  StudentValidationPreview,
  Subject,
  SubjectBackfillPreviewItem,
  Teacher,
  TeacherAllocation,
  TeacherCleanupPreviewItem,
  Template1ReportData,
  Template2ReportData,
  Template3ReportData,
  Template4BatchRow,
  Template4Diagnostics,
  Template5ReportData,
  UploadedFile,
} from '../../shared/types';
import { normalizeStoredBranchCode } from '../../shared/studentHelpers';

export interface DbSnapshotData {
  batches: Batch[];
  branches: Branch[];
  teachers: Teacher[];
  subjects: Subject[];
  allocations: TeacherAllocation[];
  students: Student[];
  attempts: ResultAttempt[];
  semesterSummaries: StudentSemesterSummary[];
  effectiveCourses: StudentEffectiveCourse[];
  uploadedFiles: UploadedFile[];
  users: ManagedUser[];
  auditLogs: AuditLog[];
  currentBatches: string[];
  pdfReviewQueue: PdfReviewItem[];
}

export interface SnapshotApiPayload {
  ok?: boolean;
  revision?: number;
  updatedAt?: string | null;
  dbBytes?: number;
  canUndo?: boolean;
  canRedo?: boolean;
  snapshot?: DbSnapshotData;
}

export interface VerificationSummaryResponse {
  ok: true;
  report: LiveDiagnosticReport;
  cleanupPreview: CleanupPreviewData;
  teacherCleanupPreview: TeacherCleanupPreviewItem[];
  subjectBackfillPreview: SubjectBackfillPreviewItem[];
  branchFixPreview: StudentBranchFixPreview[];
  pendingMatchProposals: ExistingPendingMatchProposal[];
  statusSyncPreview: StatusSyncPreview;
  crossBatchItems: CrossBatchMismatchEvidence[];
  reviewQueue: PdfReviewItem[];
  currentBatches: string[];
}

export interface StudentListCommitOperation {
  type: 'create' | 'update';
  targetStudentId?: string;
  admissionNumber: string;
  name: string;
  registerNumber?: string;
  branchCode: StudentBranchCode;
  batchName: string;
  division?: string;
  scheme?: KtuScheme;
  lateralJoinSemester?: number;
  isYearBack?: boolean;
  priorRegisterNumbers?: string[];
  priorBatchName?: string;
  priorScheme?: KtuScheme;
}

const DEFAULT_ADMIN_USER = {
  id: 'u_admin_1',
  name: 'Academic Cell Admin',
  role: 'admin' as const,
};

const EMPTY_SNAPSHOT: DbSnapshotData = {
  batches: [],
  branches: [],
  teachers: [],
  subjects: [],
  allocations: [],
  students: [],
  attempts: [],
  semesterSummaries: [],
  effectiveCourses: [],
  uploadedFiles: [],
  users: [],
  auditLogs: [],
  currentBatches: ['2023-2027', '2024-2028', '2025-2029', '2026-2030'],
  pdfReviewQueue: [],
};

class ApiStore {
  private snapshot: DbSnapshotData = EMPTY_SNAPSHOT;
  private revision = 0;
  private canUndoFlag = false;
  private canRedoFlag = false;
  private lastSaveError: string | null = null;
  private pauseBackendSync = false;
  private hydrated = false;
  private listeners = new Set<() => void>();
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      this.pollTimer = setInterval(() => {
        if (!this.pauseBackendSync && !document.hidden) {
          void this.checkBackendVersion();
        }
      }, 4000);
    }
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore subscriber errors
      }
    });
  }

  public setPauseBackendSync(paused: boolean) {
    this.pauseBackendSync = paused;
  }

  public getRevision(): number {
    return this.revision;
  }

  public isHydrated(): boolean {
    return this.hydrated;
  }

  public getLastSaveError(): string | null {
    return this.lastSaveError;
  }

  public canUndo(): boolean {
    return this.canUndoFlag;
  }

  public canRedo(): boolean {
    return this.canRedoFlag;
  }

  private applySnapshotPayload(payload: SnapshotApiPayload | null | undefined) {
    if (!payload) return;
    if (typeof payload.revision === 'number') {
      this.revision = payload.revision;
    }
    if (typeof payload.canUndo === 'boolean') {
      this.canUndoFlag = payload.canUndo;
    }
    if (typeof payload.canRedo === 'boolean') {
      this.canRedoFlag = payload.canRedo;
    }
    if (payload.snapshot) {
      this.snapshot = payload.snapshot;
      this.hydrated = true;
    }
    this.lastSaveError = null;
    this.notify();
  }

  private async checkBackendVersion(): Promise<void> {
    try {
      const res = await fetch('/api/db/version');
      if (!res.ok) return;
      const json = (await res.json()) as { ok?: boolean; revision?: number };
      if (json.ok && typeof json.revision === 'number' && json.revision !== this.revision) {
        await this.hydrateFromBackend();
      }
    } catch {
      // silent background check
    }
  }

  public async hydrateFromBackend(): Promise<void> {
    try {
      const res = await fetch('/api/db');
      if (!res.ok) {
        throw new Error(`Failed to fetch database snapshot (HTTP ${res.status})`);
      }
      const json = (await res.json()) as SnapshotApiPayload;
      this.applySnapshotPayload(json);
    } catch (err) {
      this.lastSaveError = err instanceof Error ? err.message : 'Unable to sync with backend API.';
      this.notify();
    }
  }

  private async requestJson<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, init);
    const json = (await res.json()) as T & SnapshotApiPayload & { error?: string };
    if (json && typeof json === 'object' && ('snapshot' in json || 'revision' in json)) {
      this.applySnapshotPayload(json);
    }
    if (!res.ok) {
      throw new Error(json?.error || `Request failed (${res.status})`);
    }
    return json;
  }

  // ---------------------------------------------------------------------------
  // Cached Snapshot Getters (for pure UI rendering & AG Grid staging)
  // ---------------------------------------------------------------------------
  public getBatches(): Batch[] {
    return this.snapshot.batches;
  }
  public getBranches(): Branch[] {
    return this.snapshot.branches;
  }
  public getTeachers(): Teacher[] {
    return this.snapshot.teachers;
  }
  public getSubjects(): Subject[] {
    return this.snapshot.subjects;
  }
  public getAllocations(): TeacherAllocation[] {
    return this.snapshot.allocations;
  }
  public getStudents(): Student[] {
    return this.snapshot.students;
  }
  public getAttempts(): ResultAttempt[] {
    return this.snapshot.attempts;
  }
  public getSemesterSummaries(): StudentSemesterSummary[] {
    return this.snapshot.semesterSummaries;
  }
  public getEffectiveCourses(): StudentEffectiveCourse[] {
    return this.snapshot.effectiveCourses;
  }
  public getUploadedFiles(): UploadedFile[] {
    return this.snapshot.uploadedFiles;
  }
  public getUsers(): ManagedUser[] {
    return this.snapshot.users;
  }
  public getAuditLogs(): AuditLog[] {
    return this.snapshot.auditLogs;
  }
  public getCurrentBatches(): string[] {
    return this.snapshot.currentBatches;
  }
  public getPdfReviewQueue(includeResolved = false): PdfReviewItem[] {
    return includeResolved
      ? this.snapshot.pdfReviewQueue
      : this.snapshot.pdfReviewQueue.filter((item) => item.status === 'pending');
  }

  public getPrimaryAllocationForSubject(
    subjectCode: string,
    branchCode?: string,
    options?: { division?: string; scheme?: KtuScheme; semester?: number | string }
  ): TeacherAllocation | undefined {
    const codeUpper = String(subjectCode || '').trim().toUpperCase();
    const normTargetBranch = branchCode ? normalizeStoredBranchCode(branchCode) : '';
    const hasSpecificBranch =
      Boolean(normTargetBranch) && normTargetBranch !== 'UNASSIGNED' && normTargetBranch !== 'COMMON';

    const matches = this.snapshot.allocations.filter((a) => {
      if (String(a.subjectCode || '').trim().toUpperCase() !== codeUpper) return false;
      if (hasSpecificBranch && normalizeStoredBranchCode(a.branchCode) !== normTargetBranch) return false;
      if (options?.scheme && a.scheme && a.scheme !== options.scheme) return false;
      if (options?.division && a.division && a.division !== options.division) return false;
      return true;
    });
    if (matches.length === 0) return undefined;
    return matches.find((a) => a.isMainFaculty) || matches[0];
  }

  // ---------------------------------------------------------------------------
  // Reports API (Server-computed Templates 1–5)
  // ---------------------------------------------------------------------------
  public async fetchReportOptions(): Promise<ReportOptionsData> {
    const res = await this.requestJson<{ ok: boolean; data: ReportOptionsData }>('/api/reports/options');
    return res.data;
  }

  public async fetchTemplate1(teacherId: string): Promise<Template1ReportData> {
    const res = await this.requestJson<{ ok: boolean; data: Template1ReportData }>(
      `/api/reports/template1/${encodeURIComponent(teacherId)}`
    );
    return res.data;
  }

  public async fetchTemplate2(batchName: string, branchCode?: string): Promise<Template2ReportData> {
    const params = new URLSearchParams({ batchName });
    if (branchCode) params.set('branchCode', branchCode);
    const res = await this.requestJson<{ ok: boolean; data: Template2ReportData }>(
      `/api/reports/template2?${params.toString()}`
    );
    return res.data;
  }

  public async fetchTemplate3(academicYear: string): Promise<Template3ReportData> {
    const params = new URLSearchParams({ academicYear });
    const res = await this.requestJson<{ ok: boolean; data: Template3ReportData }>(
      `/api/reports/template3?${params.toString()}`
    );
    return res.data;
  }

  public async fetchTemplate4(): Promise<{
    data: Template4BatchRow[];
    diagnostics: Template4Diagnostics;
  }> {
    const res = await this.requestJson<{
      ok: boolean;
      data: Template4BatchRow[];
      diagnostics: Template4Diagnostics;
    }>('/api/reports/template4');
    return { data: res.data, diagnostics: res.diagnostics };
  }

  public async fetchTemplate5(params: {
    semester: number;
    programName: string;
    branchCode: string;
    batchName: string;
    academicYear: string;
    division?: string;
  }): Promise<Template5ReportData> {
    const qs = new URLSearchParams({
      semester: String(params.semester),
      programName: params.programName,
      branchCode: params.branchCode,
      batchName: params.batchName,
      academicYear: params.academicYear,
    });
    if (params.division && params.division !== 'ALL') {
      qs.set('division', params.division);
    }
    const res = await this.requestJson<{ ok: boolean; data: Template5ReportData }>(
      `/api/reports/template5?${qs.toString()}`
    );
    return res.data;
  }

  // ---------------------------------------------------------------------------
  // Ingestion API (PDF + Excel Student Lists)
  // ---------------------------------------------------------------------------
  public async ingestPdfFile(file: File, forceReingest = false): Promise<ParseResult> {
    const res = await this.requestJson<{ parseResult: ParseResult } & SnapshotApiPayload>(
      '/api/ingest/pdf',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/pdf',
          'x-file-name': encodeURIComponent(file.name),
          'x-force-reingest': String(forceReingest),
          'x-admin-id': DEFAULT_ADMIN_USER.id,
          'x-admin-name': encodeURIComponent(DEFAULT_ADMIN_USER.name),
        },
        body: file,
      }
    );
    return res.parseResult;
  }

  public async parseStudentListFile(
    file: File,
    forceReingest = false
  ): Promise<ParsedSpreadsheetData> {
    const res = await this.requestJson<{ ok: boolean; parsed: ParsedSpreadsheetData }>(
      '/api/ingest/student-list/parse',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-file-name': encodeURIComponent(file.name),
          'x-force-reingest': String(forceReingest),
        },
        body: file,
      }
    );
    return res.parsed;
  }

  public async previewStudentList(
    parsed: ParsedSpreadsheetData,
    mapping: ColumnMapping
  ): Promise<StudentValidationPreview> {
    const res = await this.requestJson<{ ok: boolean; preview: StudentValidationPreview }>(
      '/api/ingest/student-list/preview',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parsed, mapping }),
      }
    );
    return res.preview;
  }

  public async commitStudentListImport(payload: {
    fileName: string;
    fileHash: string;
    fileSize: number;
    operations: StudentListCommitOperation[];
  }): Promise<{ created: number; updated: number }> {
    const res = await this.requestJson<
      { committed: { created: number; updated: number } } & SnapshotApiPayload
    >('/api/ingest/student-list', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...payload,
        adminUser: DEFAULT_ADMIN_USER,
      }),
    });
    return res.committed;
  }

  public async clearIngestionHistory(): Promise<void> {
    await this.requestJson('/api/ingest/clear-history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminUser: DEFAULT_ADMIN_USER }),
    });
  }

  public async clearAllData(): Promise<void> {
    await this.requestJson('/api/db', { method: 'DELETE' });
  }

  // ---------------------------------------------------------------------------
  // Admin CRUD & Grid Batch API
  // ---------------------------------------------------------------------------
  public async adminGetDependencies(
    table: AdminTableName,
    id: string
  ): Promise<DependencySummary[]> {
    const res = await this.requestJson<{ ok: boolean; dependencies: DependencySummary[] }>(
      '/api/admin/dependencies',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ table, id }),
      }
    );
    return res.dependencies;
  }

  private async postAdminCrud<T>(
    endpoint: string,
    payload: Record<string, unknown>
  ): Promise<CrudResult<T>> {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, adminUser: DEFAULT_ADMIN_USER }),
    });
    const json = (await res.json()) as { result?: CrudResult<T>; error?: string } & SnapshotApiPayload;
    if (json && ('snapshot' in json || 'revision' in json)) {
      this.applySnapshotPayload(json);
    }
    if (json.result) {
      return json.result;
    }
    return { ok: false, error: json.error || `Request failed (${res.status})` };
  }

  public async adminCreateRow(
    table: AdminTableName,
    payload: Record<string, unknown>
  ): Promise<CrudResult<unknown>> {
    return this.postAdminCrud('/api/admin/create-row', { table, payload });
  }

  public async adminUpdateField(
    table: AdminTableName,
    id: string,
    field: string,
    value: unknown
  ): Promise<CrudResult<unknown>> {
    return this.postAdminCrud('/api/admin/update-field', { table, id, field, value });
  }

  public async adminDeleteRow(
    table: AdminTableName,
    id: string,
    cascade = false
  ): Promise<CrudResult<unknown>> {
    return this.postAdminCrud('/api/admin/delete-row', { table, id, cascade });
  }

  public async adminBatchCommit(
    table: AdminTableName,
    ops: BatchCommitOp[]
  ): Promise<CrudResult<BatchCommitResult>> {
    return this.postAdminCrud<BatchCommitResult>('/api/admin/batch-commit', { table, ops });
  }

  public async undoLastChange(): Promise<CrudResult<string>> {
    return this.postAdminCrud<string>('/api/admin/undo', {});
  }

  public async redoLastChange(): Promise<CrudResult<string>> {
    return this.postAdminCrud<string>('/api/admin/redo', {});
  }

  public async updateStudentDetails(
    studentId: string,
    updates: Partial<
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
        | 'lateralJoinSemester'
        | 'priorBatchName'
        | 'priorScheme'
      >
    >
  ): Promise<void> {
    await this.requestJson(`/api/admin/students/${encodeURIComponent(studentId)}/details`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updates, adminUser: DEFAULT_ADMIN_USER }),
    });
  }

  public async assignRegisterNumber(
    studentId: string,
    registerNumber: string
  ): Promise<{ merged: boolean; message: string }> {
    const res = await this.requestJson<
      { outcome: { merged: boolean; message: string } } & SnapshotApiPayload
    >(`/api/admin/students/${encodeURIComponent(studentId)}/register-number`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ registerNumber, adminUser: DEFAULT_ADMIN_USER }),
    });
    return res.outcome;
  }

  public async recalculateAllStandings(): Promise<number> {
    const res = await this.requestJson<{ count: number } & SnapshotApiPayload>(
      '/api/admin/recalculate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminUser: DEFAULT_ADMIN_USER }),
      }
    );
    return res.count;
  }

  // ---------------------------------------------------------------------------
  // Verification & Cleanup API
  // ---------------------------------------------------------------------------
  public async fetchVerificationSummary(): Promise<VerificationSummaryResponse> {
    return this.requestJson<VerificationSummaryResponse>('/api/verification/summary');
  }

  public async runVerificationCleanup<T = Record<string, unknown>>(
    payload: Record<string, unknown>
  ): Promise<{ result: CrudResult<T>; summary?: VerificationSummaryResponse }> {
    const res = await fetch('/api/verification/cleanup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, adminUser: DEFAULT_ADMIN_USER }),
    });
    const json = (await res.json()) as {
      result?: CrudResult<T>;
      summary?: VerificationSummaryResponse;
      error?: string;
    } & SnapshotApiPayload;
    if (json && ('snapshot' in json || 'revision' in json)) {
      this.applySnapshotPayload(json);
    }
    return {
      result: json.result || { ok: false, error: json.error || `Request failed (${res.status})` },
      summary: json.summary,
    };
  }

  public async runVerificationReview<T = Record<string, unknown>>(
    payload: Record<string, unknown>
  ): Promise<{ result: CrudResult<T>; summary?: VerificationSummaryResponse }> {
    const res = await fetch('/api/verification/review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, adminUser: DEFAULT_ADMIN_USER }),
    });
    const json = (await res.json()) as {
      result?: CrudResult<T>;
      summary?: VerificationSummaryResponse;
      error?: string;
    } & SnapshotApiPayload;
    if (json && ('snapshot' in json || 'revision' in json)) {
      this.applySnapshotPayload(json);
    }
    return {
      result: json.result || { ok: false, error: json.error || `Request failed (${res.status})` },
      summary: json.summary,
    };
  }

  // ---------------------------------------------------------------------------
  // Server Backups & Excel Exports
  // ---------------------------------------------------------------------------
  public async listServerBackups(): Promise<ServerBackupEntry[]> {
    try {
      const res = await fetch('/api/backups');
      if (!res.ok) return [];
      const json = (await res.json()) as { ok?: boolean; backups?: ServerBackupEntry[] };
      return json.ok && Array.isArray(json.backups) ? json.backups : [];
    } catch {
      return [];
    }
  }

  public async saveServerBackup(
    prefix = 'ktu_pre_cleanup'
  ): Promise<{ ok: boolean; filename?: string; error?: string }> {
    try {
      const res = await fetch('/api/backup/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefix }),
      });
      const json = (await res.json()) as { ok?: boolean; filename?: string; error?: string };
      return { ok: Boolean(json.ok), filename: json.filename, error: json.error };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Backup save failed' };
    }
  }

  public async downloadFullBackup(): Promise<string> {
    const res = await fetch('/api/backup/download');
    if (!res.ok) {
      throw new Error(`Backup download failed (HTTP ${res.status})`);
    }
    const disposition = res.headers.get('Content-Disposition') || '';
    const m = /filename="?([^"]+)"?/i.exec(disposition);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = m ? m[1] : `ktu_result_backup_${stamp}.json`;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return filename;
  }

  public async restoreFromBackupJson(
    jsonText: string
  ): Promise<CrudResult<{ students: number; teachers: number; attempts: number; subjects: number }>> {
    try {
      const res = await fetch('/api/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonText, adminUser: DEFAULT_ADMIN_USER }),
      });
      const json = (await res.json()) as CrudResult<{
        students: number;
        teachers: number;
        attempts: number;
        subjects: number;
      }> &
        SnapshotApiPayload;
      if (json && ('snapshot' in json || 'revision' in json)) {
        this.applySnapshotPayload(json);
      }
      return json;
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Restore failed' };
    }
  }

  public async restoreServerBackupByFilename(
    filename: string
  ): Promise<CrudResult<{ students: number; teachers: number; attempts: number; subjects: number }>> {
    try {
      const res = await fetch('/api/backups/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename, adminUser: DEFAULT_ADMIN_USER }),
      });
      const json = (await res.json()) as CrudResult<{
        students: number;
        teachers: number;
        attempts: number;
        subjects: number;
      }> &
        SnapshotApiPayload;
      if (json && ('snapshot' in json || 'revision' in json)) {
        this.applySnapshotPayload(json);
      }
      return json;
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Restore failed' };
    }
  }

  public async exportTableExcel(
    title: string,
    columns: Array<{ header: string; key: string; width?: number }>,
    rows: Record<string, unknown>[],
    sheetName = 'Export',
    filename?: string
  ): Promise<Blob> {
    const res = await fetch('/api/export/table', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, columns, rows, sheetName, filename }),
    });
    if (!res.ok) {
      throw new Error(`Excel export failed (HTTP ${res.status})`);
    }
    return res.blob();
  }
}

export const apiStore = new ApiStore();
