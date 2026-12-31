/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type UserRole = 'admin' | 'principal';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  title: string;
}

export type BranchCode = 'AD' | 'CE' | 'CS' | 'CY' | 'MC' | 'ME';
export type LegacyBranchCode = 'EEE' | 'ECE';
export type StudentBranchCode = BranchCode | LegacyBranchCode | 'COMMON' | 'UNASSIGNED';

export interface Branch {
  id: string;
  code: BranchCode;
  name: string;
  divisions?: string[]; // e.g. ['A Batch', 'B Batch']
}

export type KtuScheme = '2015' | '2019' | '2024';

export type CourseCategory =
  | 'core'
  | 'elective'
  | 'lab'
  | 'audit'
  | 'mandatory_non_credit'
  | 'project_seminar';

export interface YearBackHistoryEntry {
  priorRegisterNumber: string;
  priorBatchName?: string;
  priorScheme?: KtuScheme;
  rejoinedBatchName?: string;
  rejoinedScheme?: KtuScheme;
  rejoinedSemester?: number;
  notes?: string;
}

export interface Batch {
  id: string;
  name: string; // e.g. '2020-2024'
  admissionYear: number;
  graduationYear: number;
  regulationScheme: KtuScheme;
}

export type SemesterValue = number | 'Unknown' | 'Unassigned';

export interface Subject {
  id: string;
  code: string; // e.g. 'MAT101', 'CS201', 'GYMAT101'
  name: string; // e.g. 'LINEAR ALGEBRA AND CALCULUS'
  semester: SemesterValue; // 1 to 8 or 'Unknown'/'Unassigned'
  credits: number;
  scheme: KtuScheme;
  isLab: boolean;
  branchCode?: StudentBranchCode;
  courseCategory?: CourseCategory;
  isNonCredit?: boolean;
}

export interface Teacher {
  id: string;
  ktuFacultyId: string; // e.g. 'KTU-F38689'
  name: string; // e.g. 'Ms Anu Jose'
  departmentCode: StudentBranchCode;
  contactNumber: string;
  email: string;
}

export interface TeacherAllocation {
  id: string;
  teacherId: string;
  subjectCode: string;
  subjectName: string;
  branchCode: StudentBranchCode;
  batchName: string;
  academicYear: string; // e.g. '2022-2023'
  semester: SemesterValue;
  division?: string; // e.g. 'A Batch', 'B Batch'
  scheme?: KtuScheme;
  isMainFaculty: boolean;
  isQpSetter: boolean;
}

export type GradeLetter =
  | 'S'
  | 'O'
  | 'A+'
  | 'A'
  | 'B+'
  | 'B'
  | 'C+'
  | 'C'
  | 'D'
  | 'P'
  | 'LP'
  | 'F'
  | 'FE'
  | 'Absent'
  | 'TBP*';

export interface StudentSemesterSummary {
  id: string;
  studentId: string;
  registerNumber: string;
  semester: number;
  regularSgpa: number;
  effectiveSgpa: number;
  cgpa: number;
  totalRegistered: number;
  totalPassed: number;
  activeBacklogs: number;
  hasAllPass: boolean;
}

export interface ManagedUser {
  id: string;
  username: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt?: string;
  passwordUpdatedAt?: string;
}

export type SupplementarySemesterSource =
  | 'regular_attempt'
  | 'batch_mode'
  | 'course_book'
  | 'ktu_code_pattern'
  | 'unknown';

export interface ResultAttempt {
  id: string;
  studentId: string;
  registerNumber: string;
  subjectCode: string;
  semester: SemesterValue;
  semesterSource?: SupplementarySemesterSource;
  scheme?: KtuScheme;
  termContext?: string; // e.g. 'S3 (2022-2023) - Prior Scheme 2015'
  academicYear: string;
  examMonthYear: string;
  attemptType: 'regular' | 'supplementary' | 'revaluation';
  grade: GradeLetter;
  gradePoint: number;
  isPass: boolean;
  earnedCredits: number;
  sourceFileId?: string;
  timestamp: string;
}

export type StudentStatus = 'active' | 'graduated' | 'inactive';

export interface Student {
  id: string;
  registerNumber: string; // e.g. 'NIE22ME004'
  admissionNumber?: string; // e.g. 'ADM2022001'
  name: string;
  branchCode: StudentBranchCode;
  division?: string; // e.g. 'A Batch', 'B Batch'
  batchName: string;
  scheme?: KtuScheme;
  admissionType: 'regular' | 'lateral_entry';
  lateralJoinSemester?: number; // Defaults to 3 for lateral_entry, 1 for regular
  entryYear?: number;
  isYearBack?: boolean;
  isCollegeTransfer?: boolean;
  priorRegisterNumbers?: string[];
  priorBatchName?: string;
  priorScheme?: KtuScheme;
  yearBackHistory?: YearBackHistoryEntry[];
  status: StudentStatus;
  crossBatchResolution?: 'keep_stored' | 'unlink_reg_batch';
  createdByFileName?: string;
  currentCgpa: number;
  totalBacklogs: number; // Active uncleared backlogs
  backlogsBySemester: Record<number, number>;
  totalCoursesRegistered: number;
}

export interface StudentEffectiveCourse {
  studentId: string;
  subjectCode: string;
  latestAttemptId: string;
  bestGrade: GradeLetter;
  isCleared: boolean;
  attemptsCount: number;
}

export interface PdfReviewMatchCandidate {
  studentId: string;
  name: string;
  admissionNumber?: string;
  registerNumber: string;
  branchCode: StudentBranchCode;
  batchName: string;
  score: number;
  reason: string;
}

export interface PdfReviewItem {
  id: string;
  sourceFileId: string;
  sourceFileName: string;
  sourceType: 'semester_grade_card' | 'university_result';
  registerNumber: string;
  studentName: string;
  detectedBranch: StudentBranchCode;
  detectedBatch: string;
  semester: SemesterValue;
  academicYear: string;
  examMonthYear: string;
  admissionType: 'regular' | 'lateral_entry';
  attempts: ResultAttempt[];
  candidates: PdfReviewMatchCandidate[];
  status: 'pending' | 'approved' | 'linked' | 'rejected';
  resolvedStudentId?: string;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  userId: string;
  userName: string;
  action: 'INSERT' | 'UPDATE' | 'DELETE' | 'BULK_INGEST';
  tableName: string;
  recordId: string;
  field?: string;
  oldValue?: string;
  newValue?: string;
  timestamp: string;
  notes?: string;
}

export interface UploadedFile {
  id: string;
  fileName: string;
  fileHash: string;
  fileType: 'course_book' | 'semester_grade_card' | 'university_result' | 'student_list';
  sizeBytes: number;
  recordsParsed: number;
  status: 'success' | 'failed' | 'warning' | 'duplicate';
  errorLog?: string[];
  uploadedAt: string;
}

export interface KTUSchemeDefinition {
  grades: Record<GradeLetter, { points: number; isPass: boolean; isWithheld?: boolean }>;
  passThreshold: number;
  totalCredits: number;
}

export type AdminTableName =
  | 'batches'
  | 'branches'
  | 'students'
  | 'subjects'
  | 'teachers'
  | 'allocations'
  | 'result_attempts'
  | 'semester_summaries'
  | 'uploaded_files'
  | 'users';

export interface DependencySummary {
  table: string;
  count: number;
  label: string;
}

export interface CrudResult<T = unknown> {
  ok: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  requiresCascade?: boolean;
  dependencies?: DependencySummary[];
  data?: T;
}

export interface BatchCommitOp {
  type: 'create' | 'update' | 'delete';
  id?: string;
  tempId?: string;
  payload?: Record<string, unknown>;
  field?: string;
  value?: unknown;
  cascade?: boolean;
}

export interface BatchCommitResult {
  createdCount: number;
  updatedCount: number;
  deletedCount: number;
  cellErrors: Record<string, string>;
}

export interface LiveSemesterStanding {
  semester: number;
  regularSgpa: number;
  effectiveSgpa: number;
  cgpa: number;
  totalRegistered: number;
  totalPassed: number;
  activeBacklogs: number;
}

export interface LiveStudentStanding {
  cgpa: number;
  totalBacklogs: number;
  totalCourses: number;
  semesters: LiveSemesterStanding[];
}

export interface ParseResult {
  fileType: 'course_book' | 'semester_grade_card' | 'university_result' | 'student_list';
  recordsParsed: number;
  recordsSkipped?: number;
  studentsAdded: number;
  attemptsAdded: number;
  attemptsUpdated?: number;
  attemptsSkippedDuplicate?: number;
  teachersAdded: number;
  autoLinked?: number;
  matchedExisting?: number;
  queuedForReview?: number;
  duplicateHandled?: boolean;
  message?: string;
  semester?: SemesterValue;
  semesterSource?: string;
  warnings: string[];
  details?: string;
}

export interface ColumnMapping {
  registerNumber?: string;
  studentName: string;
  admissionNumber?: string;
  branch?: string;
  batch?: string;
  division?: string;
  scheme?: string;
  priorRegisterNumbers?: string;
}

export interface ParsedSpreadsheetRow {
  sheetName: string;
  excelRowNumber: number;
  data: Record<string, string>;
}

export interface ParsedSpreadsheetData {
  fileName: string;
  fileSize: number;
  fileHash: string;
  sheetNames: string[];
  headers: string[];
  rawRows: ParsedSpreadsheetRow[];
  detectedMapping: Partial<ColumnMapping>;
  needsMapping: boolean;
}

export type PreviewRowStatus = 'new' | 'update' | 'skip' | 'review' | 'error';

export interface StudentPreviewRow {
  sheetName: string;
  rowNumber: number;
  admissionNumber: string;
  studentName: string;
  registerNumber: string;
  branchCode: StudentBranchCode;
  batchName: string;
  division?: string;
  scheme?: KtuScheme;
  priorRegisterNumbers?: string[];
  isYearBack?: boolean;
  lateralJoinSemester?: number;
  status: PreviewRowStatus;
  reason: string;
  errors: string[];
  matchedStudentId?: string;
  matchedStudentName?: string;
  matchedStudentRegNo?: string;
  matchedStudentAdmNo?: string;
  reviewType?: 'unmatched' | 'ambiguous' | 'conflict';
  ambiguousCandidates?: Array<{
    id: string;
    name: string;
    registerNumber: string;
    admissionNumber?: string;
    branchCode: StudentBranchCode;
    batchName: string;
  }>;
  reviewAction?: 'skip' | 'create' | 'link';
}

export interface StudentValidationPreview {
  fileName: string;
  fileSize: number;
  fileHash: string;
  sheetNames: string[];
  rows: StudentPreviewRow[];
  counts: {
    total: number;
    new: number;
    updated: number;
    skipped: number;
    review: number;
    unmatchedPendingCreate: number;
    error: number;
  };
}

// =============================================================================
// Principal Office Report API JSON Contracts (Templates 1-5)
// =============================================================================

export interface Template1ReportData {
  teacher: Teacher;
  rows: Array<{
    slNo: number;
    batch: string;
    ay: string;
    courseCode: string;
    courseName: string;
    registered: number;
    appeared: number;
    absent: number;
    pass: number;
    fail: number;
    withheld: number;
    passWrtRegistered: number;
    passWrtAppeared: number;
    remarks: string;
  }>;
  omittedNoResultsCount: number;
  omittedCourses: string[];
  omittedCourseNote: string;
  diagnostics: {
    allocationsFound: number;
    attemptsFound: number;
    afterCourseCode: number;
    afterStudentMatch: number;
    afterBatchBranch: number;
    rowsReturned: number;
    emptyReason: string | null;
  };
}

export interface Template2ReportData {
  batchName: string;
  branchCode: string;
  rows: Array<{
    slNo: number;
    registerNumber: string;
    name: string;
    branch: StudentBranchCode;
    s1: number;
    s2: number;
    s3: number;
    s4: number;
    s5: number;
    s6: number;
    s7: number;
    s8: number;
    totalSupply: number;
    totalCourses: number;
    cgpa: number;
  }>;
  distribution: Record<string, number>;
  allPassCount: number;
  totalStudents: number;
  diagnostics: {
    attemptsFound: number;
    afterCanonicalStudents: number;
    afterBatch: number;
    afterBranch: number;
    afterWithBacklogs: number;
    unknownSemBacklogs: number;
    emptyReason: string | null;
  };
}

export interface Template3ReportData {
  academicYear: string;
  programBlocks: Array<{
    programName: string;
    rows: Array<{
      slNo: number;
      batch: string;
      semester: string;
      registered: number;
      passed: number;
      passPercent: number;
    }>;
    avgPercent: number;
  }>;
  totalCollegeReg: number;
  totalCollegePass: number;
  collegeOverallPassPercent: number;
  diagnostics: {
    attemptsFound: number;
    afterRegular: number;
    afterSemester: number;
    afterStudentMatch: number;
    afterBatchBranch: number;
    missingCohortSems: string[];
    emptyReason: string | null;
  };
}

export interface Template4BatchRow {
  batch: string;
  branchStats: Array<{
    slNo: number;
    batch: string;
    program: string;
    programCode: string;
    registeredS8: number;
    graduatedZeroSupply: number;
    graduationPercent: number;
  }>;
  batchTotal: {
    registeredS8: number;
    graduatedZeroSupply: number;
    graduationPercent: number;
  };
}

export interface Template4Diagnostics {
  attemptsFound: number;
  afterRegular: number;
  afterSemester: number;
  afterStudentMatch: number;
  totalRegisteredS8: number;
  emptyBatches: string[];
  emptyReason: string | null;
}

export interface Template5ReportData {
  semester: string;
  program: string;
  ay: string;
  batch: string;
  division?: string;
  scheme?: KtuScheme;
  courseRows: Array<{
    slNo: number;
    courseCode: string;
    courseTitle: string;
    facultyAssigned: string;
    registered: number;
    appeared: number;
    absent: number;
    pass: number;
    fail: number;
    withheld: number;
    passWrtRegistered: number;
    passWrtAppeared: number;
    remarks: string;
  }>;
  coursesWithoutAllocation: string[];
  overall: {
    registered: number;
    appeared: number;
    clearedAll: number;
    classAllPassPercent: number;
  };
  toppers: Array<{
    rank: number;
    name: string;
    sgpa: number | string;
  }>;
  backlogDistribution: Record<string, number>;
  diagnostics: {
    attemptsFound: number;
    afterRegular: number;
    afterSemester: number;
    afterBatch: number;
    afterBranch: number;
    emptyReason: string | null;
  };
}

export interface ReportOptionsData {
  batches: Batch[];
  branches: Branch[];
  teachers: Teacher[];
  academicYearsFull: string[];
  academicYearsShort: string[];
}

export interface ServerBackupEntry {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

// =============================================================================
// Diagnostic & Verification DTOs
// =============================================================================

export interface DiagnosticStudentSample {
  id: string;
  registerNumber: string;
  admissionNumber: string;
  name: string;
  branchCode: string;
  batchName: string;
  status: string;
  attemptCount: number;
  origin: string;
}

export interface DiagnosticTeacherSample {
  id: string;
  ktuFacultyId: string;
  name: string;
  departmentCode: string;
  allocationCount: number;
  issue: string;
}

export interface DiagnosticBatchBranchGroup {
  key: string;
  batchName: string;
  branchCode: string;
  count: number;
  withResultsCount: number;
  zeroResultsCount: number;
  samples: DiagnosticStudentSample[];
}

export interface DiagnosticZeroResultGroup {
  key: string;
  batchName: string;
  branchCode: string;
  createdByFileName: string;
  count: number;
  samples: DiagnosticStudentSample[];
}

export interface LiveDiagnosticReport {
  generatedAt: string;
  totalStudents: number;
  totalTeachers: number;
  totalSubjects: number;
  totalAttempts: number;
  totalAllocations: number;
  pendingPdfReviews: number;
  studentsByOrigin: {
    excelList: { count: number; samples: DiagnosticStudentSample[] };
    pendingExcel: { count: number; samples: DiagnosticStudentSample[] };
    pdfPlaceholders: { count: number; samples: DiagnosticStudentSample[] };
    seedPattern: { count: number; samples: DiagnosticStudentSample[] };
    otherPdf: { count: number; samples: DiagnosticStudentSample[] };
  };
  studentsMissingAdmNo: { count: number; samples: DiagnosticStudentSample[] };
  studentsWithZeroResults: { count: number; samples: DiagnosticStudentSample[] };
  zeroResultGroups: DiagnosticZeroResultGroup[];
  studentsUnassigned: { count: number; samples: DiagnosticStudentSample[] };
  waitingByBatchBranch: DiagnosticBatchBranchGroup[];
  missingAdmRealNameByBatchBranch: DiagnosticBatchBranchGroup[];
  studentsByBatch: Array<{
    batchName: string;
    total: number;
    active: number;
    graduated: number;
    inactive: number;
    isCurrentBatch: boolean;
  }>;
  duplicateStudentGroups: Array<{
    key: string;
    reason: string;
    keeperId?: string;
    nameAfterMerge?: string;
    admNoAfterMerge?: string;
    students: DiagnosticStudentSample[];
  }>;
  teacherIssues: {
    duplicateGroups: Array<{
      normalizedName: string;
      teachers: DiagnosticTeacherSample[];
    }>;
    unusedTeachers: { count: number; samples: DiagnosticTeacherSample[] };
    missingKtuId: { count: number; samples: DiagnosticTeacherSample[] };
    wrongDepartment: { count: number; samples: DiagnosticTeacherSample[] };
    coursesWithNoTeacher: {
      count: number;
      samples: Array<{
        id: string;
        code: string;
        name: string;
        semester: SemesterValue;
        branchCode: string;
        batchName?: string;
        division?: string;
        scheme?: KtuScheme;
      }>;
    };
  };
  legacyBranchRecords: {
    students: DiagnosticStudentSample[];
    subjects: Array<{ id: string; code: string; name: string; semester: SemesterValue; branchCode: string }>;
    teachers: DiagnosticTeacherSample[];
  };
}

export interface TeacherCleanupPreviewItem {
  teacherId: string;
  ktuFacultyId: string;
  oldName: string;
  newName: string;
  oldDept: StudentBranchCode;
  newDept: StudentBranchCode;
  courseCodes: string[];
  nameChanged: boolean;
  deptChanged: boolean;
}

export interface SubjectBackfillPreviewItem {
  subjectId: string;
  code: string;
  currentName: string;
  proposedName: string;
  source: string;
  semester: SemesterValue;
  branchCode: string;
}

export interface StatusSyncPreview {
  currentBatches: string[];
  toActiveCount: number;
  toGraduatedCount: number;
  unchangedInactiveCount: number;
  byBatch: Array<{
    batchName: string;
    total: number;
    currentlyActive: number;
    currentlyGraduated: number;
    targetStatus: 'active' | 'graduated';
    affectedCount: number;
  }>;
}

export interface ExistingPendingMatchCandidate {
  pdfStudentId: string;
  registerNumber: string;
  name: string;
  branchCode: StudentBranchCode;
  batchName: string;
  attemptCount: number;
  score: number;
  confidencePct: number;
  matchType: 'exact_name' | 'number_and_name' | 'prefix_name' | 'fuzzy_name' | 'number_only' | 'branch_only';
  reason: string;
  warning?: string;
}

export interface ExistingPendingMatchProposal {
  pendingStudent: {
    id: string;
    name: string;
    admissionNumber: string;
    registerNumber: string;
    branchCode: StudentBranchCode;
    batchName: string;
    attemptCount: number;
  };
  status: 'suggested' | 'manual_review';
  bestMatch: ExistingPendingMatchCandidate | null;
  candidates: ExistingPendingMatchCandidate[];
  statusNote: string;
}

export interface CleanupPreviewData {
  placeholderStudents: DiagnosticStudentSample[];
  duplicateStudentGroups: Array<{
    key: string;
    reason: string;
    keeperId?: string;
    nameAfterMerge?: string;
    admNoAfterMerge?: string;
    students: DiagnosticStudentSample[];
  }>;
  unusedTeachers: DiagnosticTeacherSample[];
  duplicateTeacherGroups: Array<{
    normalizedName: string;
    teachers: DiagnosticTeacherSample[];
  }>;
}

export interface StudentBranchFixPreview {
  studentId: string;
  registerNumber: string;
  admissionNumber?: string;
  name: string;
  oldBranch: string;
  newBranch: BranchCode;
}

export interface CrossBatchMismatchEvidence {
  studentId: string;
  registerNumber: string;
  name: string;
  storedBatchName: string;
  regDerivedBatchName: string;
  storedBranchCode: string;
  regDerivedBranchCode: string;
  attemptsCount: number;
  attemptBatches: string[];
  examSessions: string[];
  sourceFiles: string[];
  auditNotes: string[];
  likelyCause: string;
  crossBatchResolution?: 'keep_stored' | 'unlink_reg_batch';
  isSupplementaryOnly?: boolean;
}
