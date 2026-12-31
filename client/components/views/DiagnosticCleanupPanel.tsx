/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  CleanupPreviewData,
  DiagnosticStudentSample,
  DiagnosticTeacherSample,
  LiveDiagnosticReport,
  ServerBackupEntry,
  StatusSyncPreview,
} from '../../../shared/types';
import { formatSemesterLabel } from '../../../shared/semesterParser';
import { normalizeFullBatchName } from '../../../shared/studentHelpers';
import { apiStore, VerificationSummaryResponse } from '../../services/apiStore';
import {
  Download,
  Upload,
  HardDrive,
  CheckCircle2,
  Trash2,
  GitMerge,
  RefreshCw,
  Send,
  ClipboardList,
  ArrowRight,
  Wand2,
  BookOpen,
  UserCheck,
  CalendarCheck,
  ShieldCheck,
  FileUp,
  History,
  AlertCircle,
} from 'lucide-react';

interface DiagnosticCleanupPanelProps {
  onNotice?: (msg: string) => void;
  onOpenMatchReview?: () => void;
  onOpenCompleteness?: () => void;
  onNavigateToIngestion?: (target?: { batchName?: string; branchCode?: string }) => void;
}

type PlaceholderAction = 'remove' | 'inactive' | 'review' | 'keep';

interface SessionCleanupReport {
  backupFiles: string[];
  studentsRemoved: number;
  studentsMerged: number;
  studentsMarkedInactive: number;
  studentsSentToReview: number;
  studentsStatusUpdated: number;
  studentsBranchFixed: number;
  teachersMerged: number;
  teachersRemoved: number;
  teachersCleaned: number;
  subjectsUpdated: number;
  affectedTemplates: number[];
  lastUpdatedAt: string | null;
}

const EMPTY_DIAGNOSTIC_REPORT: LiveDiagnosticReport = {
  generatedAt: '',
  totalStudents: 0,
  totalTeachers: 0,
  totalSubjects: 0,
  totalAttempts: 0,
  totalAllocations: 0,
  pendingPdfReviews: 0,
  studentsByOrigin: {
    excelList: { count: 0, samples: [] },
    pendingExcel: { count: 0, samples: [] },
    pdfPlaceholders: { count: 0, samples: [] },
    seedPattern: { count: 0, samples: [] },
    otherPdf: { count: 0, samples: [] },
  },
  studentsMissingAdmNo: { count: 0, samples: [] },
  studentsWithZeroResults: { count: 0, samples: [] },
  zeroResultGroups: [],
  studentsUnassigned: { count: 0, samples: [] },
  waitingByBatchBranch: [],
  missingAdmRealNameByBatchBranch: [],
  studentsByBatch: [],
  duplicateStudentGroups: [],
  teacherIssues: {
    duplicateGroups: [],
    unusedTeachers: { count: 0, samples: [] },
    missingKtuId: { count: 0, samples: [] },
    wrongDepartment: { count: 0, samples: [] },
    coursesWithNoTeacher: { count: 0, samples: [] },
  },
  legacyBranchRecords: { students: [], subjects: [], teachers: [] },
};

const EMPTY_CLEANUP_PREVIEW: CleanupPreviewData = {
  placeholderStudents: [],
  duplicateStudentGroups: [],
  duplicateTeacherGroups: [],
  unusedTeachers: [],
};

const EMPTY_STATUS_SYNC: StatusSyncPreview = {
  currentBatches: [],
  toActiveCount: 0,
  toGraduatedCount: 0,
  unchangedInactiveCount: 0,
  byBatch: [],
};

const TEMPLATE_LABELS: Record<number, string> = {
  1: 'Template 1: Faculty Performance History',
  2: 'Template 2: Supplementary Status',
  3: 'Template 3: Program & Semester Wise',
  4: 'Template 4: Graduation Statistics',
  5: 'Template 5: Course & Faculty Performance',
};

function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function sameBatchSelection(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((v, i) => v === sb[i]);
}

function isWithin2020To2026(bNorm: string, currentSet: Set<string>): boolean {
  if (currentSet.has(bNorm)) return true;
  const m = /^(\d{4})-\d{4}$/.exec(bNorm);
  if (!m) return false;
  const startYear = Number(m[1]);
  return startYear >= 2020 && startYear <= 2026;
}

export const DiagnosticCleanupPanel: React.FC<DiagnosticCleanupPanelProps> = ({
  onNotice,
  onOpenMatchReview,
  onOpenCompleteness,
  onNavigateToIngestion,
}) => {
  const [tick, setTick] = useState(0);
  const [summary, setSummary] = useState<VerificationSummaryResponse | null>(null);
  const [placeholderActions, setPlaceholderActions] = useState<Record<string, PlaceholderAction>>({});
  const [selectedCurrentBatches, setSelectedCurrentBatches] = useState<string[]>(() =>
    apiStore.getCurrentBatches()
  );
  const [dupStudentKeeper, setDupStudentKeeper] = useState<Record<string, string>>({});
  const [dupTeacherKeeper, setDupTeacherKeeper] = useState<Record<string, string>>({});
  const [selectedUnusedTeachers, setSelectedUnusedTeachers] = useState<Set<string>>(new Set());
  const [serverBackups, setServerBackups] = useState<ServerBackupEntry[]>([]);
  const [showServerBackups, setShowServerBackups] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [report, setReport] = useState<SessionCleanupReport>({
    backupFiles: [],
    studentsRemoved: 0,
    studentsMerged: 0,
    studentsMarkedInactive: 0,
    studentsSentToReview: 0,
    studentsStatusUpdated: 0,
    studentsBranchFixed: 0,
    teachersMerged: 0,
    teachersRemoved: 0,
    teachersCleaned: 0,
    subjectsUpdated: 0,
    affectedTemplates: [],
    lastUpdatedAt: null,
  });

  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const loadServerBackups = useCallback(() => {
    void apiStore.listServerBackups().then(setServerBackups);
  }, []);

  const fetchSummaryFromServer = useCallback(async (syncCurrentBatches = false) => {
    try {
      const next = await apiStore.fetchVerificationSummary();
      setSummary(next);
      if (syncCurrentBatches) {
        setSelectedCurrentBatches(next.currentBatches);
      }
    } catch {
      // ignore background fetch errors
    }
  }, []);

  const refreshAll = useCallback(() => {
    void fetchSummaryFromServer(true);
    loadServerBackups();
    setTick((t) => t + 1);
  }, [fetchSummaryFromServer, loadServerBackups]);

  useEffect(() => {
    void fetchSummaryFromServer(true);
    loadServerBackups();
    return apiStore.subscribe(() => {
      void fetchSummaryFromServer(false);
      loadServerBackups();
      setTick((t) => t + 1);
    });
  }, [fetchSummaryFromServer, loadServerBackups]);

  const diag = summary?.report || EMPTY_DIAGNOSTIC_REPORT;
  const cleanupPreview = summary?.cleanupPreview || EMPTY_CLEANUP_PREVIEW;
  const teacherCleanupPreview = summary?.teacherCleanupPreview || [];
  const subjectBackfillPreview = summary?.subjectBackfillPreview || [];
  const branchFixPreview = summary?.branchFixPreview || [];
  const pendingMatchProposals = summary?.pendingMatchProposals || [];
  const lastSaveError = apiStore.getLastSaveError();

  // Default every waiting-for-name row to 'keep' so no records are targeted automatically
  useEffect(() => {
    setPlaceholderActions((prev) => {
      const next: Record<string, PlaceholderAction> = {};
      cleanupPreview.placeholderStudents.forEach((s) => {
        const existing = prev[s.id];
        if (s.attemptCount > 0 && (existing === 'remove' || existing === 'inactive')) {
          next[s.id] = 'keep';
        } else {
          next[s.id] = existing || 'keep';
        }
      });
      return next;
    });
  }, [cleanupPreview.placeholderStudents]);

  const statusSyncPreview = useMemo<StatusSyncPreview>(() => {
    if (summary && sameBatchSelection(selectedCurrentBatches, summary.currentBatches)) {
      return summary.statusSyncPreview;
    }
    const students = apiStore.getStudents();
    if (students.length === 0) return EMPTY_STATUS_SYNC;

    const currentSet = new Set(selectedCurrentBatches.map((b) => normalizeFullBatchName(b)));
    let toActiveCount = 0;
    let toGraduatedCount = 0;
    let unchangedInactiveCount = 0;
    const batchMap = new Map<
      string,
      {
        batchName: string;
        total: number;
        currentlyActive: number;
        currentlyGraduated: number;
        targetStatus: 'active' | 'graduated';
        affectedCount: number;
      }
    >();

    students.forEach((s) => {
      const bNorm = normalizeFullBatchName(s.batchName);
      if (s.status === 'inactive') {
        unchangedInactiveCount++;
        return;
      }
      const isExcelLike = Boolean(s.admissionNumber?.trim()) || s.registerNumber.startsWith('PENDING-');
      const targetStatus: 'active' | 'graduated' =
        bNorm === 'Unassigned' ||
        currentSet.has(bNorm) ||
        (isExcelLike && isWithin2020To2026(bNorm, currentSet))
          ? 'active'
          : 'graduated';

      const entry = batchMap.get(bNorm) || {
        batchName: bNorm,
        total: 0,
        currentlyActive: 0,
        currentlyGraduated: 0,
        targetStatus,
        affectedCount: 0,
      };
      entry.total++;
      if (s.status === 'active') entry.currentlyActive++;
      else if (s.status === 'graduated') entry.currentlyGraduated++;
      if (s.status !== targetStatus) {
        entry.affectedCount++;
        if (targetStatus === 'active') toActiveCount++;
        else toGraduatedCount++;
      }
      batchMap.set(bNorm, entry);
    });

    return {
      currentBatches: [...selectedCurrentBatches],
      toActiveCount,
      toGraduatedCount,
      unchangedInactiveCount,
      byBatch: Array.from(batchMap.values()).sort((a, b) => b.batchName.localeCompare(a.batchName)),
    };
  }, [selectedCurrentBatches, summary, tick]);

  const allBatchCheckOptions = useMemo(() => {
    const known = new Set<string>(['2026-2030', '2025-2029', '2024-2028', '2023-2027', '2022-2026']);
    apiStore.getBatches().forEach((b) => known.add(b.name));
    diag.studentsByBatch.forEach((b) => {
      if (b.batchName && b.batchName !== 'Unassigned') known.add(b.batchName);
    });
    selectedCurrentBatches.forEach((b) => known.add(b));
    return Array.from(known).sort((a, b) => b.localeCompare(a));
  }, [diag.studentsByBatch, selectedCurrentBatches]);

  const recordReportUpdate = (patch: {
    backupFile?: string;
    studentsRemoved?: number;
    studentsMerged?: number;
    studentsMarkedInactive?: number;
    studentsSentToReview?: number;
    studentsStatusUpdated?: number;
    studentsBranchFixed?: number;
    teachersMerged?: number;
    teachersRemoved?: number;
    teachersCleaned?: number;
    subjectsUpdated?: number;
    templates?: number[];
  }) => {
    setReport((prev) => {
      const nextTemplates = new Set(prev.affectedTemplates);
      (patch.templates || []).forEach((t) => nextTemplates.add(t));
      const nextBackups =
        patch.backupFile && !prev.backupFiles.includes(patch.backupFile)
          ? [...prev.backupFiles, patch.backupFile]
          : prev.backupFiles;
      return {
        backupFiles: nextBackups,
        studentsRemoved: prev.studentsRemoved + (patch.studentsRemoved || 0),
        studentsMerged: prev.studentsMerged + (patch.studentsMerged || 0),
        studentsMarkedInactive: prev.studentsMarkedInactive + (patch.studentsMarkedInactive || 0),
        studentsSentToReview: prev.studentsSentToReview + (patch.studentsSentToReview || 0),
        studentsStatusUpdated: prev.studentsStatusUpdated + (patch.studentsStatusUpdated || 0),
        studentsBranchFixed: prev.studentsBranchFixed + (patch.studentsBranchFixed || 0),
        teachersMerged: prev.teachersMerged + (patch.teachersMerged || 0),
        teachersRemoved: prev.teachersRemoved + (patch.teachersRemoved || 0),
        teachersCleaned: prev.teachersCleaned + (patch.teachersCleaned || 0),
        subjectsUpdated: prev.subjectsUpdated + (patch.subjectsUpdated || 0),
        affectedTemplates: Array.from(nextTemplates).sort((a, b) => a - b),
        lastUpdatedAt: new Date().toLocaleTimeString(),
      };
    });
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleDownloadFullBackup = async () => {
    try {
      const fileName = await apiStore.downloadFullBackup();
      recordReportUpdate({ backupFile: fileName });
      onNotice?.(`Downloaded backup file: ${fileName}`);
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Backup download failed');
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusyAction('restore-file');
    try {
      const text = await file.text();
      const res = await apiStore.restoreFromBackupJson(text);
      if (!res.ok) {
        onNotice?.(res.error || 'Restore failed');
      } else {
        onNotice?.(
          `Restored backup: ${res.data?.students || 0} students, ${res.data?.teachers || 0} teachers, ${res.data?.attempts || 0} results`
        );
        refreshAll();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to read JSON backup file';
      onNotice?.(msg);
    } finally {
      setBusyAction(null);
      e.target.value = '';
    }
  };

  const handleRestoreServerBackup = async (filename: string) => {
    setBusyAction(`restore-srv-${filename}`);
    try {
      const res = await apiStore.restoreServerBackupByFilename(filename);
      if (!res.ok) {
        onNotice?.(res.error || 'Failed to restore server backup');
        return;
      }
      onNotice?.(
        `Restored server backup "${filename}": ${res.data?.students || 0} students, ${res.data?.attempts || 0} results`
      );
      refreshAll();
    } finally {
      setBusyAction(null);
    }
  };

  const setAllPlaceholderAction = (mode: 'zero_only' | 'review' | 'keep') => {
    const next: Record<string, PlaceholderAction> = {};
    cleanupPreview.placeholderStudents.forEach((s) => {
      if (mode === 'zero_only') {
        next[s.id] = s.attemptCount === 0 ? 'remove' : 'keep';
      } else {
        next[s.id] = mode;
      }
    });
    setPlaceholderActions(next);
  };

  const targetedPlaceholderChangeCount = cleanupPreview.placeholderStudents.filter((s) => {
    const act = placeholderActions[s.id] || 'keep';
    return act === 'remove' || act === 'inactive' || act === 'review';
  }).length;

  const handleExecuteStudentCleanup = async () => {
    setBusyAction('placeholders');
    try {
      const ops = cleanupPreview.placeholderStudents.map((s) => {
        const rawAct = placeholderActions[s.id] || 'keep';
        const safeAct: PlaceholderAction =
          s.attemptCount > 0 && (rawAct === 'remove' || rawAct === 'inactive') ? 'keep' : rawAct;
        return {
          studentId: s.id,
          action: safeAct,
        };
      });
      const { result, summary: nextSummary } = await apiStore.runVerificationCleanup<{
        removed: number;
        inactivated: number;
        sentToReview: number;
        backupFile: string;
      }>({
        action: 'studentCleanup',
        actions: ops,
        confirmDeleteWithResults: false,
      });
      if (!result.ok) {
        onNotice?.(result.error || 'Cleanup blocked');
        return;
      }
      if (nextSummary) setSummary(nextSummary);
      const data = result.data;
      if (data) {
        recordReportUpdate({
          backupFile: data.backupFile,
          studentsRemoved: data.removed,
          studentsMarkedInactive: data.inactivated,
          studentsSentToReview: data.sentToReview,
          templates: [2, 3, 4, 5],
        });
        onNotice?.(
          `Saved server backup (${data.backupFile}) and applied placeholder actions: ${data.removed} removed, ${data.inactivated} inactive, ${data.sentToReview} sent to Review`
        );
      }
      loadServerBackups();
    } finally {
      setBusyAction(null);
    }
  };

  const handleApplyTeacherCleanup = async () => {
    setBusyAction('teacher-hygiene');
    try {
      const { result, summary: nextSummary } = await apiStore.runVerificationCleanup<{
        updatedCount: number;
        backupFile: string;
      }>({
        action: 'teacherNameAndDept',
        teacherIds: null,
      });
      if (!result.ok) {
        onNotice?.(result.error || 'Teacher cleanup failed');
        return;
      }
      if (nextSummary) setSummary(nextSummary);
      if (result.data) {
        recordReportUpdate({
          backupFile: result.data.backupFile,
          teachersCleaned: result.data.updatedCount,
          templates: [1, 5],
        });
        onNotice?.(
          `Saved server backup (${result.data.backupFile}) and cleaned ${result.data.updatedCount} teacher record(s)`
        );
      }
      loadServerBackups();
    } finally {
      setBusyAction(null);
    }
  };

  const handleApplySubjectBackfill = async () => {
    setBusyAction('subject-titles');
    try {
      const { result, summary: nextSummary } = await apiStore.runVerificationCleanup<{
        updatedCount: number;
        backupFile: string;
      }>({
        action: 'subjectBackfill',
        subjectIds: null,
      });
      if (!result.ok) {
        onNotice?.(result.error || 'Subject backfill failed');
        return;
      }
      if (nextSummary) setSummary(nextSummary);
      if (result.data) {
        recordReportUpdate({
          backupFile: result.data.backupFile,
          subjectsUpdated: result.data.updatedCount,
          templates: [1, 5],
        });
        onNotice?.(
          `Saved server backup (${result.data.backupFile}) and filled ${result.data.updatedCount} subject title(s)`
        );
      }
      loadServerBackups();
    } finally {
      setBusyAction(null);
    }
  };

  const handleApplyStatusSync = async () => {
    setBusyAction('status-sync');
    try {
      const { result, summary: nextSummary } = await apiStore.runVerificationCleanup<{
        updatedToActive: number;
        updatedToGraduated: number;
        backupFile: string;
      }>({
        action: 'statusSync',
        nextCurrentBatches: selectedCurrentBatches,
      });
      if (!result.ok) {
        onNotice?.(result.error || 'Failed to sync statuses');
        return;
      }
      if (nextSummary) {
        setSummary(nextSummary);
        setSelectedCurrentBatches(nextSummary.currentBatches);
      }
      if (result.data) {
        const total = result.data.updatedToActive + result.data.updatedToGraduated;
        recordReportUpdate({
          backupFile: result.data.backupFile,
          studentsStatusUpdated: total,
          templates: [2, 3, 4, 5],
        });
        onNotice?.(
          `Saved server backup (${result.data.backupFile}) and synced batch statuses: ${result.data.updatedToActive} Active, ${result.data.updatedToGraduated} Graduated`
        );
      }
      loadServerBackups();
    } finally {
      setBusyAction(null);
    }
  };

  const handleApplyBranchFixes = async () => {
    setBusyAction('branch-fixes');
    try {
      const { result, summary: nextSummary } = await apiStore.runVerificationCleanup<{
        updatedCount: number;
        backupFile: string;
      }>({
        action: 'branchFixes',
        studentIds: null,
      });
      if (!result.ok) {
        onNotice?.(result.error || 'Failed to fix branches');
        return;
      }
      if (nextSummary) setSummary(nextSummary);
      if (result.data) {
        recordReportUpdate({
          backupFile: result.data.backupFile,
          studentsBranchFixed: result.data.updatedCount,
          templates: [2, 3, 4, 5],
        });
        onNotice?.(
          `Saved server backup (${result.data.backupFile}) and fixed branch for ${result.data.updatedCount} student(s)`
        );
      }
      loadServerBackups();
    } finally {
      setBusyAction(null);
    }
  };

  const getDefaultStudentKeeper = (students: DiagnosticStudentSample[]) => {
    return (
      students.find((s) => s.admissionNumber && !s.registerNumber.startsWith('PENDING-'))?.id ||
      students.find((s) => !s.registerNumber.startsWith('PENDING-'))?.id ||
      students.find((s) => Boolean(s.admissionNumber))?.id ||
      students[0]?.id
    );
  };

  const handleMergeStudentGroup = async (groupKey: string, students: DiagnosticStudentSample[]) => {
    const keepId = dupStudentKeeper[groupKey] || getDefaultStudentKeeper(students);
    if (!keepId) return;
    setBusyAction(`merge-stu-${groupKey}`);
    try {
      const mergeIds = students.filter((s) => s.id !== keepId).map((s) => s.id);
      const { result, summary: nextSummary } = await apiStore.runVerificationCleanup<{
        mergedCount: number;
        backupFile: string;
      }>({
        action: 'mergeDuplicateStudents',
        keepStudentId: keepId,
        mergeStudentIds: mergeIds,
      });
      if (!result.ok) {
        onNotice?.(result.error || 'Student merge failed');
        return;
      }
      if (nextSummary) setSummary(nextSummary);
      if (result.data) {
        recordReportUpdate({
          backupFile: result.data.backupFile,
          studentsMerged: result.data.mergedCount,
          templates: [2, 3, 4, 5],
        });
        onNotice?.(
          `Saved server backup (${result.data.backupFile}) and merged ${result.data.mergedCount} duplicate student(s)`
        );
      }
      loadServerBackups();
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendStudentGroupToReview = async (groupKey: string, students: DiagnosticStudentSample[]) => {
    const defaultKeep =
      students.find((s) => Boolean(s.admissionNumber))?.id ||
      dupStudentKeeper[groupKey] ||
      students[0]?.id;
    const keepId = dupStudentKeeper[groupKey] || defaultKeep;
    if (!keepId) return;
    setBusyAction(`rev-stu-${groupKey}`);
    try {
      const reviewIds = students.filter((s) => s.id !== keepId).map((s) => s.id);
      const { result, summary: nextSummary } = await apiStore.runVerificationCleanup<{
        sentToReview: number;
        backupFile: string;
      }>({
        action: 'sendDuplicateToReview',
        keepStudentId: keepId,
        reviewStudentIds: reviewIds,
      });
      if (!result.ok) {
        onNotice?.(result.error || 'Failed to send duplicate group to Match Review');
        return;
      }
      if (nextSummary) setSummary(nextSummary);
      if (result.data) {
        recordReportUpdate({
          backupFile: result.data.backupFile,
          studentsSentToReview: result.data.sentToReview,
          templates: [2, 3, 4, 5],
        });
        onNotice?.(
          `Saved server backup (${result.data.backupFile}) and sent ${result.data.sentToReview} record(s) to Match Review`
        );
      }
      loadServerBackups();
    } finally {
      setBusyAction(null);
    }
  };

  const handleMergeSingleTeacherGroup = async (
    normalizedName: string,
    teachers: DiagnosticTeacherSample[]
  ) => {
    const defaultKeep =
      teachers.find((t) => t.ktuFacultyId && !t.ktuFacultyId.startsWith('NO-ID'))?.id ||
      teachers[0]?.id;
    const keepTeacherId = dupTeacherKeeper[normalizedName] || defaultKeep;
    if (!keepTeacherId) return;
    setBusyAction(`merge-t-${normalizedName}`);
    try {
      const mergeTeacherIds = teachers.filter((t) => t.id !== keepTeacherId).map((t) => t.id);
      const { result, summary: nextSummary } = await apiStore.runVerificationCleanup<{
        mergedTeachersRemoved: number;
        backupFile: string;
      }>({
        action: 'teacherCleanup',
        ops: { mergeGroups: [{ keepTeacherId, mergeTeacherIds }] },
      });
      if (!result.ok) {
        onNotice?.(result.error || 'Teacher merge failed');
        return;
      }
      if (nextSummary) setSummary(nextSummary);
      if (result.data) {
        recordReportUpdate({
          backupFile: result.data.backupFile,
          teachersMerged: result.data.mergedTeachersRemoved,
          templates: [1, 5],
        });
        onNotice?.(
          `Saved server backup (${result.data.backupFile}) and merged ${result.data.mergedTeachersRemoved} duplicate teacher(s)`
        );
      }
      loadServerBackups();
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemoveSelectedUnusedTeachers = async () => {
    if (selectedUnusedTeachers.size === 0) return;
    setBusyAction('unused-teachers');
    try {
      const { result, summary: nextSummary } = await apiStore.runVerificationCleanup<{
        unusedRemoved: number;
        backupFile: string;
      }>({
        action: 'teacherCleanup',
        ops: { removeTeacherIds: Array.from(selectedUnusedTeachers) },
      });
      if (!result.ok) {
        onNotice?.(result.error || 'Unused teacher removal failed');
        return;
      }
      setSelectedUnusedTeachers(new Set());
      if (nextSummary) setSummary(nextSummary);
      if (result.data) {
        recordReportUpdate({
          backupFile: result.data.backupFile,
          teachersRemoved: result.data.unusedRemoved,
          templates: [1, 5],
        });
        onNotice?.(
          `Saved server backup (${result.data.backupFile}) and removed ${result.data.unusedRemoved} unused teacher(s)`
        );
      }
      loadServerBackups();
    } finally {
      setBusyAction(null);
    }
  };

  const matchReviewTotal = pendingMatchProposals.length + diag.pendingPdfReviews;
  const statusPendingChanges = statusSyncPreview.toActiveCount + statusSyncPreview.toGraduatedCount;
  const completenessIssuesCount = diag.studentsUnassigned.count + diag.studentsWithZeroResults.count;

  const verificationChecks = [
    {
      key: 'matchReview',
      title: 'Excel <-> PDF Matching',
      detail: 'Link pending Excel students & incoming PDF results.',
      count: matchReviewTotal,
      actionLabel: 'Open Match Review',
      onAction: () => onOpenMatchReview?.(),
      enabled: Boolean(onOpenMatchReview),
    },
    {
      key: 'dupStudents',
      title: 'Duplicate Students',
      detail: 'Merge duplicate records while keeping all exam results.',
      count: cleanupPreview.duplicateStudentGroups.length,
      actionLabel: 'Review Groups',
      href: '#sec-dup-students',
    },
    {
      key: 'placeholders',
      title: 'Students Waiting for Names',
      detail: 'Resolve PDF-only placeholders or upload their Excel list.',
      count: cleanupPreview.placeholderStudents.length,
      actionLabel: 'Review List',
      href: '#sec-placeholders',
    },
    {
      key: 'statusSync',
      title: 'Batch Graduation Status Sync',
      detail: 'Update Active vs Graduated status from current cohorts.',
      count: statusPendingChanges,
      actionLabel: 'Sync Batches',
      href: '#sec-status-sync',
    },
    {
      key: 'dupTeachers',
      title: 'Duplicate Faculty Records',
      detail: 'Merge duplicate teachers sharing names across uploads.',
      count: cleanupPreview.duplicateTeacherGroups.length,
      actionLabel: 'Merge Faculty',
      href: '#sec-dup-teachers',
    },
    {
      key: 'unusedTeachers',
      title: 'Unused Faculty (0 Courses)',
      detail: 'Remove teacher profiles with zero assigned courses.',
      count: cleanupPreview.unusedTeachers.length,
      actionLabel: 'Clean Unused',
      href: '#sec-unused-teachers',
    },
    {
      key: 'teacherHygiene',
      title: 'Teacher Names & Departments',
      detail: 'Strip header noise and align department from Course Book.',
      count: teacherCleanupPreview.length,
      actionLabel: 'Clean Names',
      href: '#sec-teacher-hygiene',
    },
    {
      key: 'subjectTitles',
      title: 'Missing Subject Titles',
      detail: 'Replace bare course codes with official KTU subject titles.',
      count: subjectBackfillPreview.length,
      actionLabel: 'Fill Titles',
      href: '#sec-subject-titles',
    },
    {
      key: 'incompleteRecords',
      title: 'Record Completeness & Courses',
      detail: `${diag.teacherIssues.coursesWithNoTeacher.count} courses missing faculty · ${completenessIssuesCount} student issues`,
      count: completenessIssuesCount + diag.teacherIssues.coursesWithNoTeacher.count + branchFixPreview.length,
      actionLabel: onOpenCompleteness ? 'Inspect Records' : 'View Details',
      onAction:
        diag.teacherIssues.coursesWithNoTeacher.count > 0
          ? () => scrollToSection('sec-courses-no-teacher')
          : () => onOpenCompleteness?.(),
      enabled: Boolean(onOpenCompleteness || diag.teacherIssues.coursesWithNoTeacher.count > 0),
    },
  ];

  const totalOpenIssues = verificationChecks.reduce((sum, item) => sum + item.count, 0);

  const hasAnySessionActivity =
    report.backupFiles.length > 0 ||
    report.studentsRemoved > 0 ||
    report.studentsMerged > 0 ||
    report.studentsMarkedInactive > 0 ||
    report.studentsSentToReview > 0 ||
    report.studentsStatusUpdated > 0 ||
    report.studentsBranchFixed > 0 ||
    report.teachersMerged > 0 ||
    report.teachersRemoved > 0 ||
    report.teachersCleaned > 0 ||
    report.subjectsUpdated > 0;

  return (
    <div className="space-y-5">
      {/* Guided Workflow Bar */}
      <div className="p-3 bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 font-semibold text-indigo-900 dark:text-indigo-200">
          <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800">
            1. Auto-save server backup
          </span>
          <ArrowRight className="w-3.5 h-3.5 text-indigo-400" />
          <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800">
            2. Review flagged issues
          </span>
          <ArrowRight className="w-3.5 h-3.5 text-indigo-400" />
          <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800">
            3. Apply selected fixes
          </span>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="w-3.5 h-3.5" />
          Students with exam results can never be deleted.
        </span>
      </div>

      {lastSaveError && (
        <div className="p-3 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/60 text-xs text-rose-800 dark:text-rose-200">
          <strong>Save warning:</strong> {lastSaveError}
        </div>
      )}

      {/* SECTION 1: Actionable Issues Summary with Direct Fix Links */}
      <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Verification Checklist
              </h2>
              {totalOpenIssues === 0 ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  <CheckCircle2 className="w-3 h-3" />
                  All Checks Clear
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                  <AlertCircle className="w-3 h-3" />
                  {totalOpenIssues} item(s) to review
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {diag.totalStudents} students · {diag.totalTeachers} faculty · {diag.totalSubjects} subjects · {diag.totalAttempts} exam results
            </p>
          </div>
          <button
            type="button"
            onClick={refreshAll}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Checks
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {verificationChecks.map((item) => {
            const hasIssue = item.count > 0;
            return (
              <div
                key={item.key}
                className={`p-3 rounded-lg border flex flex-col justify-between gap-2 text-xs ${
                  hasIssue
                    ? 'border-amber-200 dark:border-amber-800/80 bg-amber-50/40 dark:bg-amber-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                        hasIssue
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                          : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                      }`}
                    >
                      {hasIssue ? `${item.count} pending` : 'Clean'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{item.detail}</p>
                </div>

                <div className="flex items-center justify-end">
                  {item.href ? (
                    <a
                      href={item.href}
                      onClick={(e) => {
                        e.preventDefault();
                        scrollToSection(item.href!.slice(1));
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      <span>{item.actionLabel}</span>
                      <ArrowRight className="w-3 h-3" />
                    </a>
                  ) : item.enabled && item.onAction ? (
                    <a
                      href={`#${item.key}`}
                      onClick={(e) => {
                        e.preventDefault();
                        item.onAction?.();
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      <span>{item.actionLabel}</span>
                      <ArrowRight className="w-3 h-3" />
                    </a>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* SECTION 2: Server Database Backup & Restore */}
      <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <HardDrive className="w-4 h-4 text-indigo-600 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Server Backup &amp; Restore
              </h2>
              <p className="text-xs text-slate-500">
                Every cleanup action automatically saves a server backup first ({serverBackups.length} restore point{serverBackups.length === 1 ? '' : 's'} on server).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadFullBackup()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download Backup (.json)
            </button>

            <input
              ref={restoreInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleRestoreFile}
              className="hidden"
            />
            <button
              type="button"
              disabled={busyAction === 'restore-file'}
              onClick={() => restoreInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              Restore from File
            </button>

            <button
              type="button"
              onClick={() => setShowServerBackups((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <History className="w-3.5 h-3.5" />
              {showServerBackups ? 'Hide Server Backups' : `Server Backups (${serverBackups.length})`}
            </button>
          </div>
        </div>

        {showServerBackups && (
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            {serverBackups.length === 0 ? (
              <p className="p-3 text-xs text-slate-500">
                No server auto-backups saved yet. Running any cleanup action creates one automatically.
              </p>
            ) : (
              <div className="max-h-56 overflow-y-auto">
                <table className="w-full text-[11px] text-left">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800 sticky top-0">
                    <tr>
                      <th className="py-1.5 px-3">Backup File</th>
                      <th className="py-1.5 px-3">Saved At</th>
                      <th className="py-1.5 px-3 text-right">Size</th>
                      <th className="py-1.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {serverBackups.map((bk) => (
                      <tr key={bk.filename}>
                        <td className="py-1.5 px-3 font-mono font-medium text-slate-800 dark:text-slate-200">
                          {bk.filename}
                        </td>
                        <td className="py-1.5 px-3 text-slate-500">
                          {new Date(bk.createdAt).toLocaleString()}
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono text-slate-500">
                          {formatByteSize(bk.sizeBytes)}
                        </td>
                        <td className="py-1.5 px-3 text-right whitespace-nowrap space-x-2">
                          <a
                            href={`/api/backups/file/${encodeURIComponent(bk.filename)}`}
                            className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
                          >
                            Download
                          </a>
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void handleRestoreServerBackup(bk.filename)}
                            className="px-2 py-0.5 text-[11px] font-semibold text-white bg-slate-800 hover:bg-slate-700 dark:bg-indigo-600 dark:hover:bg-indigo-700 rounded cursor-pointer disabled:opacity-50"
                          >
                            Restore
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* SECTION 3: Batch Graduation Status Sync */}
      <div
        id="sec-status-sync"
        className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2">
            <CalendarCheck className="w-4 h-4 text-indigo-600 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Batch Graduation Status Sync
              </h2>
              <p className="text-xs text-slate-500">
                Select currently studying batches. Passed-out cohorts become <strong>Graduated</strong>, while Excel-enrolled students (2020–2026) and manually Inactive records stay protected.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleApplyStatusSync()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Auto-Backup &amp; Apply Status Sync
            {statusPendingChanges > 0 ? ` (${statusPendingChanges})` : ''}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {allBatchCheckOptions.map((batchName) => {
            const checked = selectedCurrentBatches.includes(batchName);
            return (
              <label
                key={batchName}
                className={`px-3 py-1.5 rounded-lg border text-xs font-mono flex items-center gap-2 cursor-pointer transition-colors ${
                  checked
                    ? 'border-emerald-500 bg-emerald-50/70 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200 font-bold'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => {
                    setSelectedCurrentBatches((prev) =>
                      e.target.checked
                        ? Array.from(new Set([...prev, batchName]))
                        : prev.filter((x) => x !== batchName)
                    );
                  }}
                />
                <span>{batchName}</span>
              </label>
            );
          })}
          <button
            type="button"
            onClick={() =>
              setSelectedCurrentBatches(['2023-2027', '2024-2028', '2025-2029', '2026-2030'])
            }
            className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline ml-1 cursor-pointer"
          >
            Use default (2023-2027 to 2026-2030)
          </button>
        </div>

        <div className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap gap-4">
          <span>
            Will set <strong>{statusSyncPreview.toActiveCount}</strong> to Active
          </span>
          <span>
            Will set <strong>{statusSyncPreview.toGraduatedCount}</strong> to Graduated
          </span>
          <span>
            Unchanged manual Inactive: <strong>{statusSyncPreview.unchangedInactiveCount}</strong>
          </span>
        </div>

        {diag.studentsByBatch.length > 0 && (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2 px-3">Batch</th>
                  <th className="py-2 px-3 text-center">Cycle</th>
                  <th className="py-2 px-3 text-center">Total</th>
                  <th className="py-2 px-3 text-center">Active</th>
                  <th className="py-2 px-3 text-center">Graduated</th>
                  <th className="py-2 px-3 text-center">Inactive</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                {diag.studentsByBatch.map((b) => (
                  <tr key={b.batchName}>
                    <td className="py-1.5 px-3 font-semibold">{b.batchName}</td>
                    <td className="py-1.5 px-3 text-center font-sans">
                      {b.isCurrentBatch ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                          Current
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                          Graduated
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 px-3 text-center">{b.total}</td>
                    <td className="py-1.5 px-3 text-center text-emerald-600">{b.active}</td>
                    <td className="py-1.5 px-3 text-center text-slate-500">{b.graduated}</td>
                    <td className="py-1.5 px-3 text-center text-rose-600">{b.inactive}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* SECTION 4: Duplicate Student Groups */}
      <div
        id="sec-dup-students"
        className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3"
      >
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Duplicate Students &amp; Pending Matches ({cleanupPreview.duplicateStudentGroups.length} group(s))
          </h2>
          <p className="text-xs text-slate-500">
            Select which record to keep per group, then auto-backup and merge (all exam results transfer to the kept student) or send to Match Review.
          </p>
        </div>

        {cleanupPreview.duplicateStudentGroups.length === 0 ? (
          <div className="py-2 text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            <span>No duplicate student groups detected.</span>
          </div>
        ) : (
          <div className="space-y-3">
            {cleanupPreview.duplicateStudentGroups.map((grp) => {
              const defaultKeep = grp.keeperId || getDefaultStudentKeeper(grp.students);
              const selectedKeep = dupStudentKeeper[grp.key] || defaultKeep;
              return (
                <div
                  key={grp.key}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                        &quot;{grp.nameAfterMerge || grp.students[0]?.name}&quot; —{' '}
                        <span className="text-amber-700 dark:text-amber-300 font-semibold">
                          {grp.reason}
                        </span>
                      </span>
                      {grp.nameAfterMerge && (
                        <span className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium block">
                          Name after merge: <strong>{grp.nameAfterMerge}</strong> (Adm: {grp.admNoAfterMerge || '—'})
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleSendStudentGroupToReview(grp.key, grp.students)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 rounded cursor-pointer disabled:opacity-50"
                      >
                        <Send className="w-3 h-3" />
                        Send to Review
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleMergeStudentGroup(grp.key, grp.students)}
                        className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded cursor-pointer disabled:opacity-50"
                      >
                        <GitMerge className="w-3.5 h-3.5" />
                        Auto-Backup &amp; Merge
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {grp.students.map((st) => (
                      <label
                        key={st.id}
                        className={`p-2 rounded border flex items-center gap-2 cursor-pointer ${
                          selectedKeep === st.id
                            ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/40'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`keep_stu_${grp.key}`}
                          checked={selectedKeep === st.id}
                          onChange={() =>
                            setDupStudentKeeper((prev) => ({ ...prev, [grp.key]: st.id }))
                          }
                        />
                        <div className="font-mono text-[11px]">
                          <p className="font-bold font-sans text-slate-900 dark:text-slate-100">
                            {st.name}
                          </p>
                          <p className="text-slate-600 dark:text-slate-300">
                            {st.registerNumber} · {st.branchCode} · {st.batchName}
                          </p>
                          <p className="text-slate-500">
                            Adm: {st.admissionNumber || '—'} · {st.attemptCount} results
                          </p>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* SECTION 5: Students Waiting for Names (Placeholder Cleanup) */}
      <div
        id="sec-placeholders"
        className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Students Waiting for Names ({cleanupPreview.placeholderStudents.length} found)
            </h2>
            <p className="text-xs text-slate-500">
              Defaults to <strong>Keep</strong>. Students with exam results are protected from deletion—upload their batch student list or send them to Match Review.
            </p>
          </div>

          {cleanupPreview.placeholderStudents.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setAllPlaceholderAction('zero_only')}
                className="px-2.5 py-1 font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 rounded cursor-pointer"
              >
                Remove 0-Result Only
              </button>
              <button
                type="button"
                onClick={() => setAllPlaceholderAction('review')}
                className="px-2.5 py-1 font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded cursor-pointer"
              >
                All Send to Review
              </button>
              <button
                type="button"
                onClick={() => setAllPlaceholderAction('keep')}
                className="px-2.5 py-1 font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded cursor-pointer"
              >
                Keep All
              </button>
            </div>
          )}
        </div>

        {diag.waitingByBatchBranch.length > 0 && onNavigateToIngestion && (
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 text-[11px]">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Upload missing student lists by batch:
            </span>
            {diag.waitingByBatchBranch.map((grp) => (
              <button
                key={grp.key}
                type="button"
                onClick={() =>
                  onNavigateToIngestion({ batchName: grp.batchName, branchCode: grp.branchCode })
                }
                className="inline-flex items-center gap-1 px-2 py-1 font-semibold text-indigo-700 dark:text-indigo-300 bg-white dark:bg-slate-900 hover:bg-indigo-50 border border-indigo-200 dark:border-indigo-800 rounded cursor-pointer"
              >
                <FileUp className="w-3 h-3" />
                {grp.batchName} · {grp.branchCode} ({grp.count})
              </button>
            ))}
          </div>
        )}

        {cleanupPreview.placeholderStudents.length === 0 ? (
          <div className="py-2 text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            <span>No students waiting for names.</span>
          </div>
        ) : (
          <>
            <div className="max-h-64 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800 sticky top-0">
                  <tr>
                    <th className="py-2 px-3">Register No</th>
                    <th className="py-2 px-3">Name</th>
                    <th className="py-2 px-3">Branch · Batch</th>
                    <th className="py-2 px-3 text-center">Results</th>
                    <th className="py-2 px-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {cleanupPreview.placeholderStudents.map((s) => {
                    const hasResults = s.attemptCount > 0;
                    const currentAct = placeholderActions[s.id] || 'keep';
                    return (
                      <tr key={s.id}>
                        <td className="py-1.5 px-3 font-mono font-semibold">{s.registerNumber}</td>
                        <td className="py-1.5 px-3">{s.name}</td>
                        <td className="py-1.5 px-3 font-mono text-[11px]">
                          {s.branchCode} · {s.batchName}
                        </td>
                        <td className="py-1.5 px-3 text-center font-mono">
                          {hasResults ? (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-bold">
                              {s.attemptCount} protected
                            </span>
                          ) : (
                            0
                          )}
                        </td>
                        <td className="py-1.5 px-3">
                          <select
                            value={currentAct}
                            onChange={(e) => {
                              const val = e.target.value as PlaceholderAction;
                              setPlaceholderActions((prev) => ({ ...prev, [s.id]: val }));
                            }}
                            className="text-xs px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                          >
                            <option value="keep">Keep (Waiting for name)</option>
                            <option value="review">Send to Review</option>
                            <option value="inactive" disabled={hasResults}>
                              {hasResults ? 'Mark Inactive (Blocked: has results)' : 'Mark Inactive'}
                            </option>
                            <option value="remove" disabled={hasResults}>
                              {hasResults ? 'Remove (Blocked: has results)' : 'Remove Permanently (0 results)'}
                            </option>
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={targetedPlaceholderChangeCount === 0 || busyAction !== null}
                onClick={() => void handleExecuteStudentCleanup()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 rounded-lg cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Auto-Backup &amp; Apply Actions ({targetedPlaceholderChangeCount})
              </button>
            </div>
          </>
        )}
      </div>

      {/* SECTION 6: Duplicate Faculty & Unused Faculty */}
      <div
        id="sec-dup-teachers"
        className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3"
      >
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Duplicate Faculty Records ({cleanupPreview.duplicateTeacherGroups.length} group(s))
          </h2>
          <p className="text-xs text-slate-500">
            Detects matching faculty members ignoring titles (Dr/Mr/Ms) and punctuation. Select the primary record and merge course allocations cleanly.
          </p>
        </div>

        {cleanupPreview.duplicateTeacherGroups.length === 0 ? (
          <div className="py-2 text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            <span>No duplicate faculty records detected.</span>
          </div>
        ) : (
          <div className="space-y-3">
            {cleanupPreview.duplicateTeacherGroups.map((grp) => {
              const defaultKeep =
                grp.teachers.find((t) => t.ktuFacultyId && !t.ktuFacultyId.startsWith('NO-ID'))?.id ||
                grp.teachers[0]?.id;
              const selectedKeep = dupTeacherKeeper[grp.normalizedName] || defaultKeep;
              return (
                <div
                  key={grp.normalizedName}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-slate-800 dark:text-slate-200">
                      Duplicate Faculty: &quot;{grp.normalizedName}&quot; ({grp.teachers.length} records)
                    </p>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleMergeSingleTeacherGroup(grp.normalizedName, grp.teachers)}
                      className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded cursor-pointer disabled:opacity-50"
                    >
                      <GitMerge className="w-3.5 h-3.5" />
                      Auto-Backup &amp; Merge
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {grp.teachers.map((t) => (
                      <label
                        key={t.id}
                        className={`p-2 rounded border flex items-center gap-2 cursor-pointer ${
                          selectedKeep === t.id
                            ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/40'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`keep_t_${grp.normalizedName}`}
                          checked={selectedKeep === t.id}
                          onChange={() =>
                            setDupTeacherKeeper((prev) => ({ ...prev, [grp.normalizedName]: t.id }))
                          }
                        />
                        <div className="font-mono text-[11px]">
                          <p className="font-bold font-sans text-slate-900 dark:text-slate-100">
                            {t.name}
                          </p>
                          <p className="text-slate-500">
                            {t.ktuFacultyId} · {t.departmentCode} · {t.allocationCount} courses
                          </p>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div
        id="sec-unused-teachers"
        className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Unused Faculty ({cleanupPreview.unusedTeachers.length} with 0 courses)
            </h2>
            <p className="text-xs text-slate-500">
              Teachers currently assigned to 0 courses. Select records to remove safely.
            </p>
          </div>
          {cleanupPreview.unusedTeachers.length > 0 && (
            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => {
                  if (selectedUnusedTeachers.size === cleanupPreview.unusedTeachers.length) {
                    setSelectedUnusedTeachers(new Set());
                  } else {
                    setSelectedUnusedTeachers(new Set(cleanupPreview.unusedTeachers.map((t) => t.id)));
                  }
                }}
                className="text-indigo-600 hover:underline font-semibold cursor-pointer"
              >
                {selectedUnusedTeachers.size === cleanupPreview.unusedTeachers.length
                  ? 'Deselect All'
                  : 'Select All Unused'}
              </button>
              <button
                type="button"
                disabled={selectedUnusedTeachers.size === 0 || busyAction !== null}
                onClick={() => void handleRemoveSelectedUnusedTeachers()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-40 rounded-lg cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Auto-Backup &amp; Remove ({selectedUnusedTeachers.size})
              </button>
            </div>
          )}
        </div>

        {cleanupPreview.unusedTeachers.length === 0 ? (
          <div className="py-2 text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            <span>Every faculty record has at least one assigned course.</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
            {cleanupPreview.unusedTeachers.map((t) => (
              <label
                key={t.id}
                className="p-2 rounded border border-slate-200 dark:border-slate-800 flex items-center gap-2 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={selectedUnusedTeachers.has(t.id)}
                  onChange={(e) => {
                    setSelectedUnusedTeachers((prev) => {
                      const next = new Set(prev);
                      if (e.target.checked) next.add(t.id);
                      else next.delete(t.id);
                      return next;
                    });
                  }}
                />
                <div className="min-w-0">
                  <p className="font-semibold truncate">{t.name}</p>
                  <p className="font-mono text-[11px] text-slate-500">
                    {t.ktuFacultyId} · {t.departmentCode}
                  </p>
                </div>
              </label>
            ))}
          </div>
        )}
      </div>

      {/* SECTION 7: Automated Data Hygiene */}
      <div
        id="sec-teacher-hygiene"
        className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2">
            <UserCheck className="w-4 h-4 text-indigo-600 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Teacher Name &amp; Department Hygiene ({teacherCleanupPreview.length} found)
              </h2>
              <p className="text-xs text-slate-500">
                Removes stray PDF header text from faculty names and aligns departments from Course Book allocations.
              </p>
            </div>
          </div>

          {teacherCleanupPreview.length > 0 && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleApplyTeacherCleanup()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Auto-Backup &amp; Clean ({teacherCleanupPreview.length})
            </button>
          )}
        </div>

        {teacherCleanupPreview.length === 0 ? (
          <div className="py-2 text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            <span>All teacher names and departments are clean.</span>
          </div>
        ) : (
          <div className="max-h-64 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-[11px] text-left">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800 sticky top-0">
                <tr>
                  <th className="py-2 px-3">KTU ID</th>
                  <th className="py-2 px-3">Current Name</th>
                  <th className="py-2 px-3">Cleaned Name</th>
                  <th className="py-2 px-3 text-center">Dept</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {teacherCleanupPreview.map((item) => (
                  <tr key={item.teacherId}>
                    <td className="py-1.5 px-3 font-mono font-semibold whitespace-nowrap">{item.ktuFacultyId}</td>
                    <td className="py-1.5 px-3 text-rose-700 dark:text-rose-300 max-w-xs truncate" title={item.oldName}>
                      {item.oldName}
                    </td>
                    <td className="py-1.5 px-3 font-bold text-emerald-700 dark:text-emerald-300">
                      {item.newName}
                    </td>
                    <td className="py-1.5 px-3 text-center font-mono">
                      {item.deptChanged ? (
                        <span>
                          <span className="text-rose-600">{item.oldDept}</span> →{' '}
                          <span className="font-bold text-emerald-600">{item.newDept}</span>
                        </span>
                      ) : (
                        item.newDept
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div
        id="sec-subject-titles"
        className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2">
            <BookOpen className="w-4 h-4 text-indigo-600 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Fill Missing Subject Titles ({subjectBackfillPreview.length} found)
              </h2>
              <p className="text-xs text-slate-500">
                Populates full course titles for subjects currently labeled only with their course code.
              </p>
            </div>
          </div>

          {subjectBackfillPreview.length > 0 && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleApplySubjectBackfill()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Auto-Backup &amp; Fill Titles ({subjectBackfillPreview.length})
            </button>
          )}
        </div>

        {subjectBackfillPreview.length === 0 ? (
          <div className="py-2 text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            <span>All resolvable subjects already have full course titles.</span>
          </div>
        ) : (
          <div className="max-h-60 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-[11px] text-left">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800 sticky top-0">
                <tr>
                  <th className="py-2 px-3">Code</th>
                  <th className="py-2 px-3">Sem · Branch</th>
                  <th className="py-2 px-3">Current</th>
                  <th className="py-2 px-3">Proposed Course Name</th>
                  <th className="py-2 px-3">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {subjectBackfillPreview.map((item) => (
                  <tr key={item.subjectId}>
                    <td className="py-1.5 px-3 font-mono font-bold">{item.code}</td>
                    <td className="py-1.5 px-3 font-mono">{formatSemesterLabel(item.semester)} · {item.branchCode}</td>
                    <td className="py-1.5 px-3 font-mono text-rose-600">{item.currentName}</td>
                    <td className="py-1.5 px-3 font-semibold text-emerald-700 dark:text-emerald-300">
                      {item.proposedName}
                    </td>
                    <td className="py-1.5 px-3 text-slate-500">{item.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {branchFixPreview.length > 0 && (
        <div
          id="sec-branch-fixes"
          className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2">
              <Wand2 className="w-4 h-4 text-indigo-600 mt-0.5 shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Fix Branch Codes from Register Numbers ({branchFixPreview.length} found)
                </h2>
                <p className="text-xs text-slate-500">
                  Aligns student branch codes with register-number branch prefixes (including CC → CY).
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleApplyBranchFixes()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Auto-Backup &amp; Fix Branches ({branchFixPreview.length})
            </button>
          </div>

          <div className="max-h-48 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-[11px] text-left">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800 sticky top-0">
                <tr>
                  <th className="py-1.5 px-3">Register No</th>
                  <th className="py-1.5 px-3">Student Name</th>
                  <th className="py-1.5 px-3 text-center">Current</th>
                  <th className="py-1.5 px-3 text-center">Detected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {branchFixPreview.map((item) => (
                  <tr key={item.studentId}>
                    <td className="py-1.5 px-3 font-mono font-semibold">{item.registerNumber}</td>
                    <td className="py-1.5 px-3">{item.name}</td>
                    <td className="py-1.5 px-3 text-center text-rose-600 font-semibold">{item.oldBranch}</td>
                    <td className="py-1.5 px-3 text-center text-emerald-600 font-bold">{item.newBranch}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {diag.teacherIssues.coursesWithNoTeacher.count > 0 && (
        <div
          id="sec-courses-no-teacher"
          className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs space-y-2"
        >
          <p className="font-bold text-amber-900 dark:text-amber-200">
            Courses Without Assigned Faculty ({diag.teacherIssues.coursesWithNoTeacher.count})
          </p>
          <p className="text-[11px] text-amber-800 dark:text-amber-300">
            Assign teachers to these subjects in the Data Grid → Subjects table or upload their Course Book PDF.
          </p>
          <div className="max-h-48 overflow-y-auto flex flex-wrap gap-1.5 font-mono text-[11px]">
            {diag.teacherIssues.coursesWithNoTeacher.samples.map((c) => (
              <span
                key={c.id}
                className="px-2 py-0.5 bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-700 rounded"
              >
                {c.batchName ? `${c.batchName} · ` : ''}{c.code} ({c.branchCode} {formatSemesterLabel(c.semester)})
              </span>
            ))}
          </div>
        </div>
      )}

      {(diag.legacyBranchRecords.students.length > 0 ||
        diag.legacyBranchRecords.subjects.length > 0 ||
        diag.legacyBranchRecords.teachers.length > 0) && (
        <div className="p-4 bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl space-y-2 text-xs">
          <h2 className="text-sm font-bold text-amber-900 dark:text-amber-200">
            Legacy Branch Records (EEE / ECE)
          </h2>
          <p className="text-amber-800 dark:text-amber-300">
            {diag.legacyBranchRecords.students.length} student(s), {diag.legacyBranchRecords.subjects.length} course(s), and {diag.legacyBranchRecords.teachers.length} teacher(s) carry EEE or ECE codes. Review or reassign them in the Data Grid if needed.
          </p>
        </div>
      )}

      {/* SECTION 8: Current Session Cleanup Summary */}
      <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-emerald-600" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Cleanup Session Summary
              </h2>
              <p className="text-xs text-slate-500">
                {report.lastUpdatedAt
                  ? `Last action saved at ${report.lastUpdatedAt}`
                  : 'Tracks all fixes and automatic server backups created during this session.'}
              </p>
            </div>
          </div>

          {diag.pendingPdfReviews > 0 && onOpenMatchReview && (
            <button
              type="button"
              onClick={onOpenMatchReview}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
            >
              Open Match Review ({diag.pendingPdfReviews})
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-[11px] text-slate-500">Teachers Cleaned</p>
            <p className="text-lg font-bold text-indigo-700 dark:text-indigo-400">
              {report.teachersCleaned}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-[11px] text-slate-500">Subjects Named</p>
            <p className="text-lg font-bold text-indigo-700 dark:text-indigo-400">
              {report.subjectsUpdated}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-[11px] text-slate-500">Status Synced</p>
            <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
              {report.studentsStatusUpdated}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-[11px] text-slate-500">Branches Fixed</p>
            <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
              {report.studentsBranchFixed}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-[11px] text-slate-500">Students Merged</p>
            <p className="text-lg font-bold text-indigo-700 dark:text-indigo-400">
              {report.studentsMerged}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-[11px] text-slate-500">Removed / Merged Faculty</p>
            <p className="text-lg font-bold text-rose-700 dark:text-rose-400">
              {report.studentsRemoved} / {report.teachersRemoved + report.teachersMerged}
            </p>
          </div>
        </div>

        {(hasAnySessionActivity || report.affectedTemplates.length > 0) && (
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
            {report.affectedTemplates.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Updated Reports:</span>
                {report.affectedTemplates.map((num) => (
                  <span
                    key={num}
                    className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-medium"
                  >
                    {TEMPLATE_LABELS[num] || `Template ${num}`}
                  </span>
                ))}
              </div>
            )}
            {report.backupFiles.length > 0 && (
              <p className="text-[11px] text-slate-500 font-mono">
                Server backups saved: {report.backupFiles.join(', ')}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
