/**
 * Domain scoping verification tests:
 * 1. KTU 2015 / 2019 / 2024 schemes & grade scales
 * 2. Scheme + semester course catalog scoping (electives + 0-credit audit courses)
 * 3. Lateral-entry S1/S2 exclusion (join at S3) across standing, T2, T3, T5
 * 4. Year-back priorRegisterNumbers ingestion & scheme preservation
 * 5. Faculty-to-subject-to-division scoping (CS A Batch vs B Batch) in T1, T5 JSON, & Excel export
 * 6. Backfill & migration idempotency on stored records
 *
 * Run with: npx tsx --test tests/domainScoping.test.ts
 */

import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import ExcelJS from 'exceljs';
import {
  computeLiveStudentStandingFromData,
  getEffectiveSubjectCredits,
  getGradePointsForScheme,
} from '../shared/studentHelpers';
import { isValidKtuCourseCode } from '../shared/ktuCourseUtils';
import { dbService } from '../server/services/db';
import { parsePdfTextAndIngest } from '../server/services/pdfParser';
import { generateTemplate5Buffer } from '../server/services/excelExporter';
import { validateTableCell } from '../client/components/grid/gridValidation';

const ADMIN_USER = { id: 'u_test_admin', name: 'Test Admin', role: 'admin' as const };

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

beforeEach(() => {
  dbService.clearAllData();
});

test('Domain 1: KTU 2015 / 2019 / 2024 grade scales and course code validation', () => {
  // Course codes across all three KTU schemes validate cleanly
  assert.equal(isValidKtuCourseCode('MA101'), true); // 2015
  assert.equal(isValidKtuCourseCode('MAT101'), true); // 2019
  assert.equal(isValidKtuCourseCode('GYMAT101'), true); // 2024
  assert.equal(isValidKtuCourseCode('PBCST304'), true); // 2024
  assert.equal(isValidKtuCourseCode('SUB9'), false);

  // KTU 2015 scale: O=10, A+=9, A=8.5, B+=8, B=7, C=6, P=5 (no C+ / D)
  assert.deepEqual(getGradePointsForScheme('A', '2015'), { points: 8.5, isPass: true });
  assert.deepEqual(getGradePointsForScheme('B', '2015'), { points: 7, isPass: true });
  assert.deepEqual(getGradePointsForScheme('C', '2015'), { points: 6, isPass: true });

  // KTU 2019 scale: S=10, A+=9, A=8.5, B+=8, B=7.5, C+=7, C=6.5, D=6, P=5.5
  assert.deepEqual(getGradePointsForScheme('S', '2019'), { points: 10, isPass: true });
  assert.deepEqual(getGradePointsForScheme('B', '2019'), { points: 7.5, isPass: true });
  assert.deepEqual(getGradePointsForScheme('P', '2019'), { points: 5.5, isPass: true });

  // KTU 2024 scale: S=10, A+=9, A=8.5, B+=8, B=7.5, C+=7, C=6.5, D=6, P=5.5
  assert.deepEqual(getGradePointsForScheme('S', '2024'), { points: 10, isPass: true });
  assert.deepEqual(getGradePointsForScheme('C+', '2024'), { points: 7, isPass: true });
});

test('Domain 2: Scheme + semester catalog scoping & 0-credit audit/elective SGPA calculation', () => {
  const backup = {
    version: 3,
    batches: [
      { id: 'b15', name: '2018-2022', admissionYear: 2018, graduationYear: 2022, regulationScheme: '2015' },
      { id: 'b24', name: '2024-2028', admissionYear: 2024, graduationYear: 2028, regulationScheme: '2024' },
    ],
    subjects: [
      // Same hypothetical elective code carrying different credits/names by scheme & semester
      { id: 'sub_15', code: 'CS361', name: 'SOFT COMPUTING (2015)', semester: 5, credits: 3, scheme: '2015', isLab: false, branchCode: 'CS', courseCategory: 'elective' },
      { id: 'sub_19_a', code: 'CST361', name: 'ELECTIVE S5', semester: 5, credits: 3, scheme: '2019', isLab: false, branchCode: 'CS', courseCategory: 'elective' },
      { id: 'sub_19_b', code: 'CST361', name: 'ELECTIVE S6 REV', semester: 6, credits: 4, scheme: '2019', isLab: false, branchCode: 'CS', courseCategory: 'elective' },
      { id: 'sub_24_core', code: 'GYMAT101', name: 'MATHEMATICS 2024', semester: 1, credits: 3, scheme: '2024', isLab: false, branchCode: 'CS', courseCategory: 'core' },
      { id: 'sub_audit', code: 'MCN201', name: 'SUSTAINABLE ENGINEERING', semester: 3, credits: 4, scheme: '2019', isLab: false, branchCode: 'CS', courseCategory: 'mandatory_non_credit', isNonCredit: true },
      { id: 'sub_core_s3', code: 'CST201', name: 'DATA STRUCTURES', semester: 3, credits: 4, scheme: '2019', isLab: false, branchCode: 'CS', courseCategory: 'core' },
    ],
    students: [
      {
        id: 'stu_24',
        registerNumber: 'NIE24CS001',
        name: 'AARAV 2024',
        branchCode: 'CS',
        batchName: '2024-2028',
        scheme: '2024',
        admissionType: 'regular',
        status: 'active',
        currentCgpa: 0,
        totalBacklogs: 0,
        backlogsBySemester: {},
        totalCoursesRegistered: 0,
      },
      {
        id: 'stu_19',
        registerNumber: 'NIE22CS050',
        name: 'MEERA AUDIT',
        branchCode: 'CS',
        batchName: '2022-2026',
        scheme: '2019',
        admissionType: 'regular',
        status: 'active',
        currentCgpa: 0,
        totalBacklogs: 0,
        backlogsBySemester: {},
        totalCoursesRegistered: 0,
      },
    ],
    attempts: [
      // Audit course passed with P (5.5 pts, 0 credits) + core CST201 passed with A+ (9.0 pts, 4 credits)
      {
        id: 'att_audit_pass',
        studentId: 'stu_19',
        registerNumber: 'NIE22CS050',
        subjectCode: 'MCN201',
        semester: 3,
        scheme: '2019',
        attemptType: 'regular',
        academicYear: '2023-2024',
        examMonthYear: 'Dec 2023',
        grade: 'P',
        gradePoint: 5.5,
        isPass: true,
        earnedCredits: 0,
      },
      {
        id: 'att_core_pass',
        studentId: 'stu_19',
        registerNumber: 'NIE22CS050',
        subjectCode: 'CST201',
        semester: 3,
        scheme: '2019',
        attemptType: 'regular',
        academicYear: '2023-2024',
        examMonthYear: 'Dec 2023',
        grade: 'A+',
        gradePoint: 9.0,
        isPass: true,
        earnedCredits: 4,
      },
      {
        id: 'att_24',
        studentId: 'stu_24',
        registerNumber: 'NIE24CS001',
        subjectCode: 'GYMAT101',
        semester: 1,
        scheme: '2024',
        attemptType: 'regular',
        academicYear: '2024-2025',
        examMonthYear: 'Dec 2024',
        grade: 'S',
        gradePoint: 10,
        isPass: true,
        earnedCredits: 3,
      },
    ],
  };

  assert.equal(dbService.restoreFromBackupJson(JSON.stringify(backup), ADMIN_USER).ok, true);

  // Even though raw JSON seeded credits: 4 on MCN201, getEffectiveSubjectCredits enforces 0 credits for mandatory_non_credit
  const auditSub = dbService.getSubjects().find((s) => s.code === 'MCN201');
  assert.ok(auditSub);
  assert.equal(getEffectiveSubjectCredits(auditSub, 'MCN201', '2019'), 0);

  // SGPA for NIE22CS050 in S3 must be strictly 9.00 (MCN201 carries 0 weight in SGPA/CGPA)
  const meera = dbService.getStudents().find((s) => s.id === 'stu_19')!;
  const meeraStanding = computeLiveStudentStandingFromData(
    dbService.getAttempts().filter((a) => a.studentId === 'stu_19'),
    dbService.getSubjects(),
    dbService.getBatches(),
    meera.batchName,
    meera
  );
  assert.equal(meeraStanding.cgpa, 9.0);
  assert.equal(meeraStanding.semesters[0]?.regularSgpa, 9.0);
  assert.equal(meeraStanding.semesters[0]?.totalRegistered, 2);
  assert.equal(meeraStanding.semesters[0]?.totalPassed, 2);
  assert.equal(meeraStanding.totalBacklogs, 0);

  // 2024 student standing resolves 2024 scheme cleanly
  const aarav = dbService.getStudents().find((s) => s.id === 'stu_24')!;
  assert.equal(aarav.scheme, '2024');
  assert.equal(aarav.currentCgpa, 10.0);

  // Grid validation allows 2015 & 2024 codes
  const subjectRows = dbService.getSubjects() as unknown as Record<string, unknown>[];
  assert.equal(validateTableCell('subjects', 'sub_15', 'code', 'CS361', subjectRows), null);
  assert.equal(validateTableCell('subjects', 'sub_24_core', 'code', 'GYMAT101', subjectRows), null);
});

test('Domain 3: Lateral-entry students have no S1/S2 participation across standing, T2, T3, and T5', () => {
  const backup = {
    version: 3,
    batches: [{ id: 'b22', name: '2022-2026', admissionYear: 2022, graduationYear: 2026, regulationScheme: '2019' }],
    subjects: [
      { id: 'sub_s1', code: 'MAT101', name: 'CALCULUS', semester: 1, credits: 4, scheme: '2019', isLab: false, branchCode: 'CS' },
      { id: 'sub_s3', code: 'CST201', name: 'DATA STRUCTURES', semester: 3, credits: 4, scheme: '2019', isLab: false, branchCode: 'CS' },
    ],
    students: [
      {
        id: 'stu_reg',
        registerNumber: 'NIE22CS001',
        name: 'REGULAR CS',
        branchCode: 'CS',
        batchName: '2022-2026',
        scheme: '2019',
        admissionType: 'regular',
        status: 'active',
        currentCgpa: 0,
        totalBacklogs: 0,
        backlogsBySemester: {},
        totalCoursesRegistered: 0,
      },
      {
        id: 'stu_lat',
        registerNumber: 'LNIE22CS040',
        name: 'LATERAL CS',
        branchCode: 'CS',
        batchName: '2022-2026',
        scheme: '2019',
        admissionType: 'lateral_entry',
        status: 'active',
        currentCgpa: 0,
        totalBacklogs: 0,
        backlogsBySemester: {},
        totalCoursesRegistered: 0,
      },
    ],
    attempts: [
      { id: 'att_reg_s1', studentId: 'stu_reg', registerNumber: 'NIE22CS001', subjectCode: 'MAT101', semester: 1, attemptType: 'regular', academicYear: '2022-2023', examMonthYear: 'Dec 2022', grade: 'B+', gradePoint: 8, isPass: true },
      // Erroneous S1 attempt attached to lateral-entry student must be ignored in S1/S2
      { id: 'att_lat_s1', studentId: 'stu_lat', registerNumber: 'LNIE22CS040', subjectCode: 'MAT101', semester: 1, attemptType: 'regular', academicYear: '2022-2023', examMonthYear: 'Dec 2022', grade: 'F', gradePoint: 0, isPass: false },
      { id: 'att_lat_s3', studentId: 'stu_lat', registerNumber: 'LNIE22CS040', subjectCode: 'CST201', semester: 3, attemptType: 'regular', academicYear: '2023-2024', examMonthYear: 'Dec 2023', grade: 'A+', gradePoint: 9, isPass: true },
    ],
  };

  assert.equal(dbService.restoreFromBackupJson(JSON.stringify(backup), ADMIN_USER).ok, true);

  const lateral = dbService.getStudents().find((s) => s.id === 'stu_lat')!;
  assert.equal(lateral.lateralJoinSemester, 3);
  assert.equal(lateral.totalBacklogs, 0);
  assert.equal(lateral.currentCgpa, 9.0);

  // T2 must NOT show an S1 backlog for LNIE22CS040
  const t2 = dbService.getSupplementaryStatus('2022-2026', 'CS');
  const latT2 = t2.rows.find((r) => r.registerNumber === 'LNIE22CS040');
  assert.equal(latT2?.s1 || 0, 0);

  // T3 S1 (AY 2022-23) must count only regular student (1, not 2); T3 S3 (AY 2023-24) counts lateral
  const t3S1 = dbService.getProgramSemesterWise('2022-23');
  const csS1 = t3S1.programBlocks.find((b) => b.programName.includes('Computer Science'))?.rows.find((r) => r.semester === 'S1');
  assert.equal(csS1?.registered, 1);

  const t3S3 = dbService.getProgramSemesterWise('2023-24');
  const csS3 = t3S3.programBlocks.find((b) => b.programName.includes('Computer Science'))?.rows.find((r) => r.semester === 'S3');
  assert.equal(csS3?.registered, 1);

  // T5 S1 shows registered=1 (only NIE22CS001), T5 S3 shows registered=1 (LNIE22CS040)
  const t5S1 = dbService.getCourseWiseFacultyWisePerformance(1, 'Computer Science & Engineering', 'CS', '2022-2026', '2022-2023');
  assert.equal(t5S1.overall.registered, 1);
  const t5S3 = dbService.getCourseWiseFacultyWisePerformance(3, 'Computer Science & Engineering', 'CS', '2022-2026', '2023-2024');
  assert.equal(t5S3.overall.registered, 1);
});

test('Domain 4: Year-back student priorRegisterNumbers ingest historical results without overwriting active scheme or cohort', () => {
  const backup = {
    version: 3,
    batches: [
      { id: 'b18', name: '2018-2022', admissionYear: 2018, graduationYear: 2022, regulationScheme: '2015' },
      { id: 'b22', name: '2022-2026', admissionYear: 2022, graduationYear: 2026, regulationScheme: '2019' },
    ],
    subjects: [
      { id: 'sub_mat101', code: 'MAT101', name: 'LINEAR ALGEBRA', semester: 1, credits: 4, scheme: '2019', isLab: false, branchCode: 'ME' },
    ],
    students: [
      {
        id: 'stu_yb',
        registerNumber: 'NIE22ME099',
        admissionNumber: 'ADM-YB-99',
        name: 'KARTHIK YEARBACK',
        branchCode: 'ME',
        batchName: '2022-2026',
        scheme: '2019',
        admissionType: 'regular',
        isYearBack: true,
        priorRegisterNumbers: ['NIE18ME014'],
        priorBatchName: '2018-2022',
        priorScheme: '2015',
        status: 'active',
        currentCgpa: 0,
        totalBacklogs: 0,
        backlogsBySemester: {},
        totalCoursesRegistered: 0,
      },
    ],
    attempts: [],
  };

  assert.equal(dbService.restoreFromBackupJson(JSON.stringify(backup), ADMIN_USER).ok, true);

  // PDF contains historical supplementary attempt under prior Register No NIE18ME014
  const suppPdf = [
    'APJ ABDUL KALAM TECHNOLOGICAL UNIVERSITY Exam Centre: NIRMALA COLLEGE OF ENGINEERING.',
    'B.Tech S1 (S) Exam Dec 2022 (2019 scheme) (S1 Result)',
    'MECHANICAL ENGINEERING[Full Time] (Generated on 11/07/2023 12:50 PM)',
    'Register No Course Code (Grade)',
    'NIE18ME014 MAT101(C+)',
  ].join(' ');

  const res = parsePdfTextAndIngest({
    fileName: 'supp_yb_s1.pdf',
    fileHash: sha256(suppPdf),
    fileSize: 1024,
    text: suppPdf,
    adminUser: ADMIN_USER,
  });

  // Must match existing student stu_yb without creating a duplicate student and without overwriting NIE22ME099 / 2022-2026 / 2019
  assert.equal(res.matchedExisting, 1);
  assert.equal(res.studentsAdded, 0);
  const allStudents = dbService.getStudents();
  assert.equal(allStudents.length, 1);
  const yb = allStudents[0];
  assert.equal(yb.registerNumber, 'NIE22ME099');
  assert.equal(yb.batchName, '2022-2026');
  assert.equal(yb.scheme, '2019');
  assert.equal(yb.priorBatchName, '2018-2022');
  assert.equal(yb.priorScheme, '2015');
  assert.deepEqual(yb.priorRegisterNumbers, ['NIE18ME014']);

  // Standing includes the matched prior-ID pass and excludes year-back from unresolved cross-batch mismatch alerts
  assert.equal(yb.currentCgpa, 7.0);
  assert.equal(dbService.getCrossBatchReviewItems().some((x) => x.studentId === 'stu_yb'), false);
});

test('Domain 5: CS A Batch vs B Batch division scoping stays isolated across Course Book, T1, T5 JSON, and T5 Excel', async () => {
  const backup = {
    version: 3,
    batches: [{ id: 'b22', name: '2022-2026', admissionYear: 2022, graduationYear: 2026, regulationScheme: '2019' }],
    branches: [
      { id: 'br_cs', code: 'CS', name: 'Computer Science & Engineering', divisions: ['A Batch', 'B Batch'] },
    ],
    subjects: [
      { id: 'sub_cst301', code: 'CST301', name: 'FORMAL LANGUAGES AND AUTOMATA THEORY', semester: 5, credits: 4, scheme: '2019', isLab: false, branchCode: 'CS' },
    ],
    teachers: [
      { id: 't_cs_a', ktuFacultyId: 'KTU-FA01', name: 'Ms Priya A-Batch', departmentCode: 'CS', contactNumber: '', email: '' },
      { id: 't_cs_b', ktuFacultyId: 'KTU-FB02', name: 'Mr Vivek B-Batch', departmentCode: 'CS', contactNumber: '', email: '' },
    ],
    allocations: [
      { id: 'al_a', teacherId: 't_cs_a', subjectCode: 'CST301', subjectName: 'FORMAL LANGUAGES AND AUTOMATA THEORY', branchCode: 'CS', batchName: '2022-2026', division: 'A Batch', scheme: '2019', academicYear: '2024-2025', semester: 5, isMainFaculty: true, isQpSetter: true },
      { id: 'al_b', teacherId: 't_cs_b', subjectCode: 'CST301', subjectName: 'FORMAL LANGUAGES AND AUTOMATA THEORY', branchCode: 'CS', batchName: '2022-2026', division: 'B Batch', scheme: '2019', academicYear: '2024-2025', semester: 5, isMainFaculty: true, isQpSetter: false },
    ],
    students: [
      { id: 's_a1', registerNumber: 'NIE22CS001', name: 'A STUDENT ONE', branchCode: 'CS', division: 'A Batch', batchName: '2022-2026', scheme: '2019', admissionType: 'regular', status: 'active', currentCgpa: 0, totalBacklogs: 0, backlogsBySemester: {}, totalCoursesRegistered: 0 },
      { id: 's_a2', registerNumber: 'NIE22CS002', name: 'A STUDENT TWO', branchCode: 'CS', division: 'A Batch', batchName: '2022-2026', scheme: '2019', admissionType: 'regular', status: 'active', currentCgpa: 0, totalBacklogs: 0, backlogsBySemester: {}, totalCoursesRegistered: 0 },
      { id: 's_b1', registerNumber: 'NIE22CS065', name: 'B STUDENT ONE', branchCode: 'CS', division: 'B Batch', batchName: '2022-2026', scheme: '2019', admissionType: 'regular', status: 'active', currentCgpa: 0, totalBacklogs: 0, backlogsBySemester: {}, totalCoursesRegistered: 0 },
    ],
    attempts: [
      // Both A Batch students pass; B Batch student fails -> clear division isolation check
      { id: 'att_a1', studentId: 's_a1', registerNumber: 'NIE22CS001', subjectCode: 'CST301', semester: 5, scheme: '2019', attemptType: 'regular', academicYear: '2024-2025', examMonthYear: 'Nov 2024', grade: 'O', gradePoint: 10, isPass: true },
      { id: 'att_a2', studentId: 's_a2', registerNumber: 'NIE22CS002', subjectCode: 'CST301', semester: 5, scheme: '2019', attemptType: 'regular', academicYear: '2024-2025', examMonthYear: 'Nov 2024', grade: 'A', gradePoint: 8.5, isPass: true },
      { id: 'att_b1', studentId: 's_b1', registerNumber: 'NIE22CS065', subjectCode: 'CST301', semester: 5, scheme: '2019', attemptType: 'regular', academicYear: '2024-2025', examMonthYear: 'Nov 2024', grade: 'F', gradePoint: 0, isPass: false },
    ],
  };

  assert.equal(dbService.restoreFromBackupJson(JSON.stringify(backup), ADMIN_USER).ok, true);

  // Template 1 for A Batch teacher must see ONLY A Batch (2 registered, 100% pass), never B Batch!
  const t1A = dbService.getFacultyPerformanceHistory('t_cs_a');
  assert.ok(t1A);
  assert.equal(t1A!.rows.length, 1);
  assert.equal(t1A!.rows[0].registered, 2);
  assert.equal(t1A!.rows[0].pass, 2);
  assert.equal(t1A!.rows[0].passWrtAppeared, 100);
  assert.ok(t1A!.rows[0].remarks.includes('A Batch'));

  // Template 1 for B Batch teacher must see ONLY B Batch (1 registered, 0% pass)
  const t1B = dbService.getFacultyPerformanceHistory('t_cs_b');
  assert.ok(t1B);
  assert.equal(t1B!.rows.length, 1);
  assert.equal(t1B!.rows[0].registered, 1);
  assert.equal(t1B!.rows[0].pass, 0);
  assert.equal(t1B!.rows[0].passWrtAppeared, 0);
  assert.ok(t1B!.rows[0].remarks.includes('B Batch'));

  // Template 5 filtered for A Batch vs B Batch
  const t5A = dbService.getCourseWiseFacultyWisePerformance(5, 'Computer Science & Engineering', 'CS', '2022-2026', '2024-2025', 'A Batch');
  assert.equal(t5A.division, 'A Batch');
  assert.equal(t5A.scheme, '2019');
  assert.equal(t5A.overall.registered, 2);
  assert.equal(t5A.overall.clearedAll, 2);
  assert.equal(t5A.courseRows.length, 1);
  assert.equal(t5A.courseRows[0].facultyAssigned, 'Ms Priya A-Batch');
  assert.equal(t5A.courseRows[0].pass, 2);
  assert.equal(t5A.toppers.length, 3);
  assert.deepEqual(
    t5A.toppers.filter((t) => t.name).map((t) => t.name),
    ['A STUDENT ONE', 'A STUDENT TWO']
  );

  const t5B = dbService.getCourseWiseFacultyWisePerformance(5, 'Computer Science & Engineering', 'CS', '2022-2026', '2024-2025', 'B Batch');
  assert.equal(t5B.division, 'B Batch');
  assert.equal(t5B.overall.registered, 1);
  assert.equal(t5B.overall.clearedAll, 0);
  assert.equal(t5B.courseRows[0].facultyAssigned, 'Mr Vivek B-Batch');
  assert.equal(t5B.courseRows[0].fail, 1);

  // Template 5 Excel export matches JSON values for A Batch
  const xlsxBytes = await generateTemplate5Buffer(5, 'Computer Science & Engineering', 'CS', '2022-2026', '2024-2025', 'A Batch');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(xlsxBytes));
  const ws = wb.worksheets[0];
  const cellValues: string[] = [];
  ws.eachRow((row) => {
    row.eachCell((cell) => {
      cellValues.push(String(cell.value ?? ''));
    });
  });
  assert.equal(cellValues.some((v) => v.includes('Ms Priya A-Batch')), true);
  assert.equal(cellValues.some((v) => v.includes('Mr Vivek B-Batch')), false);
  assert.equal(cellValues.some((v) => v.includes('A Batch')), true);
});

test('Domain 6: Backfill and automatic migration are idempotent across repeated restores', () => {
  const dirtyBackup = {
    version: 3,
    batches: [{ id: 'b22', name: '2022-2026', admissionYear: 2022, graduationYear: 2026, regulationScheme: '2019' }],
    subjects: [
      { id: 's_hun', code: 'HUN101', name: 'LIFE SKILLS', semester: 1, credits: 2, scheme: '2019', isLab: false, branchCode: 'CS' },
    ],
    students: [
      { id: 'stu_l', registerNumber: 'LNIE22CS031', name: 'LAT ONE', branchCode: 'CS', batchName: '2022-2026', admissionType: 'regular', status: 'active', currentCgpa: 0, totalBacklogs: 0, backlogsBySemester: {}, totalCoursesRegistered: 0 },
    ],
    attempts: [],
  };

  assert.equal(dbService.restoreFromBackupJson(JSON.stringify(dirtyBackup), ADMIN_USER).ok, true);
  const firstJson = dbService.exportFullBackupJson();
  assert.equal(dbService.restoreFromBackupJson(firstJson, ADMIN_USER).ok, true);

  const hun = dbService.getSubjects().find((s) => s.code === 'HUN101');
  assert.equal(hun?.credits, 0);
  assert.equal(hun?.isNonCredit, true);
  assert.equal(hun?.courseCategory, 'mandatory_non_credit');

  const lat = dbService.getStudents().find((s) => s.id === 'stu_l');
  assert.equal(lat?.scheme, '2019');
  assert.equal(lat?.lateralJoinSemester, 3);
  assert.equal(lat?.admissionType, 'lateral_entry');
});
