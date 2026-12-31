/**
 * Unit tests for multi-step PDF semester parsing fallback & idempotent duplicate ingestion prevention.
 * Run with: npx tsx --test tests/pdfIngestion.test.ts
 */

import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  extractSemesterFromText,
  extractSemesterFromFilename,
  extractSemesterFromMetadata,
  inferSemesterFromDates,
  extractSemesterWithFallback,
  formatSemesterLabel,
} from '../shared/semesterParser';
import {
  isCollegeTransferRegisterNumber,
  detectBranchFromRegNo,
  detectBatchFromRegNo,
  parseRegisterNumberMeta,
} from '../shared/studentHelpers';
import fs from 'node:fs';
import path from 'node:path';
import { dbService } from '../server/services/db';
import {
  extractPdfTextAndMetadataFromBytes,
  parsePdfTextAndIngest,
} from '../server/services/pdfParser';

const ADMIN_USER = { id: 'u_test_admin', name: 'Test Admin' };

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function seedStudent(regNo: string, name: string, branchCode: 'CS' | 'ME' | 'AD' | 'CE' | 'CY' | 'MC' = 'CS', batchName = '2022-2026') {
  dbService.addIngestedData({
    students: [
      {
        id: `stu_${regNo}`,
        registerNumber: regNo,
        name,
        branchCode,
        batchName,
        admissionType: 'regular',
        currentCgpa: 0,
        totalBacklogs: 0,
        totalCoursesRegistered: 0,
        status: 'active',
        backlogsBySemester: {},
      },
    ],
    file: {
      id: `seed_${regNo}`,
      fileName: 'seed_students.xlsx',
      fileHash: sha256(`seed_${regNo}`),
      fileType: 'student_list',
      sizeBytes: 128,
      recordsParsed: 1,
      status: 'success',
      uploadedAt: new Date().toISOString(),
    },
    adminUser: ADMIN_USER,
  });
}

beforeEach(() => {
  dbService.clearAllData();
});

test('1. extractSemesterWithFallback extracts semester from PDF body text (numeric, word, Roman)', () => {
  assert.equal(extractSemesterFromText('Course Book Details For S4 - Computer Science'), 4);
  assert.equal(extractSemesterFromText('Semester: S6\nBranch: Civil Engineering'), 6);
  assert.equal(extractSemesterFromText('B.Tech 3rd Semester Examination'), 3);
  assert.equal(extractSemesterFromText('Semester: VII'), 7);

  const res = extractSemesterWithFallback({
    text: 'APJ Abdul Kalam Technological University\nSemester Grade Card Report\nSemester: S5\n',
    fileName: 'report.pdf',
  });
  assert.equal(res.semester, 5);
  assert.equal(res.semesterNumber, 5);
  assert.equal(res.source, 'body_text');
  assert.equal(res.confidence, 'high');
  assert.equal(res.warning, undefined);
});

test('2. extractSemesterWithFallback falls back to PDF filename when body lacks semester info', () => {
  assert.equal(extractSemesterFromFilename('CSE_S4_GradeCard_2024.pdf'), 4);
  assert.equal(extractSemesterFromFilename('ktu-sem-3-results.pdf'), 3);
  assert.equal(extractSemesterFromFilename('5th_sem_course_book.pdf'), 5);

  const res = extractSemesterWithFallback({
    text: 'APJ Abdul Kalam Technological University\nBranch: Computer Science',
    fileName: '2022_CSE_S4_Results.pdf',
  });
  assert.equal(res.semester, 4);
  assert.equal(res.source, 'filename');
  assert.equal(res.confidence, 'medium');
  assert.equal(res.warning, undefined);
});

test('3. extractSemesterWithFallback falls back to document metadata when body & filename lack semester', () => {
  assert.equal(extractSemesterFromMetadata({ Title: 'B.Tech S6 Supplementary Results' }), 6);
  assert.equal(extractSemesterFromMetadata({ subject: 'Sem 2 Course Book' }), 2);

  const res = extractSemesterWithFallback({
    text: 'APJ Abdul Kalam Technological University\nResult Sheet',
    fileName: 'download_12345.pdf',
    metadata: { Title: 'KTU B.Tech S6 Grade Card', Subject: 'Computer Science' },
  });
  assert.equal(res.semester, 6);
  assert.equal(res.source, 'metadata');
  assert.equal(res.confidence, 'medium');
  assert.equal(res.warning, undefined);
});

test('4. extractSemesterWithFallback infers semester from exam date + admission/batch year when other clues are absent', () => {
  // Admission batch 2022 (NIE22CS...) + Exam held May 2024 -> Academic start 2023 (yearOffset=1) + even (May) = S4
  assert.equal(
    inferSemesterFromDates('Result Published: May 2024\nNIE22CS001 PHT100(B)', 'batch_upload.pdf'),
    4
  );

  // Admission batch 2022 + Exam held Dec 2023 -> Academic start 2023 (yearOffset=1) + odd (Dec) = S3
  const res = extractSemesterWithFallback({
    text: 'Exam Held in December 2023\nNIE22CS001 MAT201(A)\nNIE22CS002 MAT201(B+)',
    fileName: 'results.pdf',
    metadata: null,
  });
  assert.equal(res.semester, 3);
  assert.equal(res.source, 'inferred_date');
  assert.equal(res.confidence, 'medium');
});

test('5. extractSemesterWithFallback & PDF ingestion safely assign "Unknown" and log a warning when no semester info exists', () => {
  seedStudent('NIE22CS001', 'AARON THOMAS', 'CS', '2022-2026');

  const warningsLogged: string[] = [];
  const origWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warningsLogged.push(args.map(String).join(' '));
  };

  try {
    const rawPdfText = [
      'Exam Centre: Nirmala College of Engineering',
      'Course Code (Grade)',
      'NIE22CS001 EST130(B+), PHT100(A)',
    ].join('\n');

    const parseResult = parsePdfTextAndIngest({
      fileName: 'unlabeled_results.pdf',
      fileHash: sha256(rawPdfText),
      fileSize: 2048,
      text: rawPdfText,
      metadata: null,
      adminUser: ADMIN_USER,
    });

    assert.equal(parseResult.semester, 'Unknown');
    assert.equal(parseResult.semesterSource, 'fallback');
    assert.equal(parseResult.attemptsAdded, 2);
    assert.ok(parseResult.warnings.some((w) => w.includes('Assigned safe default "Unknown"')));
    assert.ok(warningsLogged.some((w) => w.includes('Assigned safe default "Unknown"')));

    const savedAttempts = dbService.getAttempts();
    assert.equal(savedAttempts.length, 2);
    assert.equal(savedAttempts[0].semester, 'Unknown');
    assert.equal(formatSemesterLabel(savedAttempts[0].semester), 'Unknown');

    // Verify standing calculation didn't crash and didn't falsely create an S1 summary
    const student = dbService.getStudents().find((s) => s.registerNumber === 'NIE22CS001');
    assert.ok(student);
    assert.equal(student!.totalCoursesRegistered, 2);
    assert.ok(student!.currentCgpa > 0);
    const liveStanding = dbService.computeLiveStudentStanding(savedAttempts, '2022-2026');
    assert.equal(liveStanding.semesters.length, 0);
    assert.equal(liveStanding.totalCourses, 2);
  } finally {
    console.warn = origWarn;
  }
});

test('6. Uploading the exact same PDF twice is idempotent and creates zero duplicate entries', () => {
  seedStudent('NIE22CS001', 'AARON THOMAS', 'CS', '2022-2026');
  seedStudent('NIE22CS002', 'ANJALI MENON', 'CS', '2022-2026');

  const gradeCardText = [
    'APJ ABDUL KALAM TECHNOLOGICAL UNIVERSITY',
    'Semester Grade Card Report',
    'Branch: Computer Science and Engineering Semester: S3 Exam Month: December 2023',
    'MAT201 CST201 CST203 CST205',
    'NIE22CS001-AARON THOMAS A B+ B A 4.0 4.0 8.10 8.10',
    'NIE22CS002-ANJALI MENON O A+ A B+ 4.0 4.0 8.90 8.90',
  ].join('\n');
  const fileHash = sha256(gradeCardText);

  // First ingestion
  const firstRun = parsePdfTextAndIngest({
    fileName: 'CSE_S3_GradeCard.pdf',
    fileHash,
    fileSize: 4096,
    text: gradeCardText,
    adminUser: ADMIN_USER,
  });

  assert.equal(firstRun.duplicateHandled, false);
  assert.equal(firstRun.recordsParsed, 2);
  assert.equal(firstRun.attemptsAdded, 8);
  assert.equal(dbService.getAttempts().length, 8);
  const uploadedAfterFirst = dbService.getUploadedFiles().length;

  // Second ingestion of identical PDF bytes / hash
  const secondRun = parsePdfTextAndIngest({
    fileName: 'CSE_S3_GradeCard_copy.pdf',
    fileHash,
    fileSize: 4096,
    text: gradeCardText,
    adminUser: ADMIN_USER,
  });

  assert.equal(secondRun.duplicateHandled, true);
  assert.equal(secondRun.recordsParsed, 0);
  assert.equal(secondRun.attemptsAdded, 0);
  assert.equal(secondRun.attemptsSkippedDuplicate, 2);
  assert.ok(secondRun.message && /Duplicate PDF skipped/i.test(secondRun.message));

  // Verify database state is completely unchanged
  assert.equal(dbService.getAttempts().length, 8);
  assert.equal(dbService.getUploadedFiles().length, uploadedAfterFirst);
});

test('7. Composite key deduplication prevents duplicate ResultAttempt rows even with a different file hash or forceReingest', () => {
  seedStudent('NIE22CS001', 'AARON THOMAS', 'CS', '2022-2026');

  const pdfA = [
    'Exam Centre: Nirmala College of Engineering',
    'Semester: S3',
    'Month & Year: Dec 2023',
    'Course Code (Grade)',
    'NIE22CS001 MAT201(B), CST201(A)',
  ].join('\n');

  const first = parsePdfTextAndIngest({
    fileName: 's3_result_v1.pdf',
    fileHash: sha256(pdfA),
    fileSize: 1024,
    text: pdfA,
    adminUser: ADMIN_USER,
  });
  assert.equal(first.attemptsAdded, 2);
  assert.equal(dbService.getAttempts().length, 2);

  // Re-upload same logical records in a newly exported PDF (different bytes -> different SHA-256)
  // MAT201(B) is identical (skipped), CST201(A+) is updated (grade upgraded after revaluation)
  const pdfB = [
    'Exam Centre: Nirmala College of Engineering',
    'Semester: S3',
    'Month & Year: Dec 2023',
    'Course Code (Grade)',
    'NIE22CS001 MAT201(B), CST201(A+)',
  ].join('\n');

  const second = parsePdfTextAndIngest({
    fileName: 's3_result_v2_updated.pdf',
    fileHash: sha256(pdfB),
    fileSize: 1050,
    text: pdfB,
    adminUser: ADMIN_USER,
  });

  assert.equal(second.duplicateHandled, false);
  assert.equal(second.attemptsAdded, 0);
  assert.equal(second.attemptsUpdated, 1);
  assert.equal(second.attemptsSkippedDuplicate, 1);
  assert.equal(dbService.getAttempts().length, 2);
  const cst201 = dbService.getAttempts().find((a) => a.subjectCode === 'CST201');
  assert.equal(cst201?.grade, 'A+');

  // Force re-ingest same file A with identical data skips duplicates via composite key
  const forced = parsePdfTextAndIngest({
    fileName: 's3_result_v1.pdf',
    fileHash: sha256(pdfA),
    fileSize: 1024,
    text: pdfA,
    adminUser: ADMIN_USER,
    forceReingest: true,
  });
  assert.equal(forced.attemptsAdded, 0);
  assert.equal(dbService.getAttempts().length, 2);
});

test('10. college-transfer detection identifies non-NIE/LNIE KTU register numbers including lateral transfers', () => {
  assert.equal(isCollegeTransferRegisterNumber('NIE22CS001'), false);
  assert.equal(isCollegeTransferRegisterNumber('LNIE22CS055'), false);
  assert.equal(isCollegeTransferRegisterNumber('PENDING-22CS001'), false);
  assert.equal(isCollegeTransferRegisterNumber('MAT101'), false);

  assert.equal(isCollegeTransferRegisterNumber('SGI22CS013'), true);
  assert.equal(isCollegeTransferRegisterNumber('LSGI22CS014'), true);
  assert.equal(isCollegeTransferRegisterNumber('TKM22ME004'), true);
  assert.equal(isCollegeTransferRegisterNumber('mgp21ce005'), true);

  assert.equal(detectBranchFromRegNo('SGI22CS013'), 'CS');
  assert.equal(detectBatchFromRegNo('SGI22CS013'), '2022-2026');
  const latMeta = parseRegisterNumberMeta('LSGI22CS014');
  assert.equal(latMeta?.branchCode, 'CS');
  assert.equal(latMeta?.batchName, '2022-2026');
  assert.equal(latMeta?.isLateral, true);
});

test('11. PDF parsers ingest college-transfer students (university result & grade card) and include them in reports', () => {
  seedStudent('SGI22CS013', 'ARJUN MANJANAM', 'CS', '2022-2026');
  const seeded = dbService.getStudents().find((s) => s.registerNumber === 'SGI22CS013');
  assert.equal(seeded?.isCollegeTransfer, true);
  assert.equal(seeded?.admissionType, 'regular');

  // University result PDF containing both NIE and college-transfer students
  const uniPdf = [
    'Exam Centre: Nirmala College of Engineering',
    'Semester: S3',
    'Month & Year: Dec 2023',
    'Course Code (Grade)',
    'COMPUTER SCIENCE & ENGINEERING [Full Time]',
    'SGI22CS013 MAT203(B+), CST201(A)',
    'LSGI22CS014 MAT203(P), CST201(B)',
  ].join('\n');

  const uniRes = parsePdfTextAndIngest({
    fileName: 's3_transfer_result.pdf',
    fileHash: sha256(uniPdf),
    fileSize: 2048,
    text: uniPdf,
    adminUser: ADMIN_USER,
  });
  assert.equal(uniRes.attemptsAdded, 2); // SGI22CS013 matched existing; LSGI22CS014 queued for review
  assert.equal(uniRes.queuedForReview, 1);

  const reviewItem = dbService.getPdfReviewQueue(true).find((r) => r.registerNumber === 'LSGI22CS014');
  assert.ok(reviewItem);
  assert.equal(reviewItem!.admissionType, 'lateral_entry');
  const approved = dbService.resolvePdfReviewApproveNew(reviewItem!.id, ADMIN_USER);
  assert.equal(approved.ok, true);
  const latStudent = dbService.getStudents().find((s) => s.registerNumber === 'LSGI22CS014');
  assert.equal(latStudent?.isCollegeTransfer, true);
  assert.equal(latStudent?.admissionType, 'lateral_entry');

  // Semester grade card PDF containing a college-transfer student row
  const gcPdf = [
    'APJ Abdul Kalam Technological University',
    'Semester Grade Card Report',
    'Program: Computer Science & Engineering',
    'Semester: S5',
    'Month & Year: Dec 2024',
    'CST301 CST303 CST305',
    'SGI22CS013-ARJUN MANJANAM A B+ F 11.0 11.0 6.50 6.50',
  ].join('\n');

  const gcRes = parsePdfTextAndIngest({
    fileName: 's5_transfer_gradecard.pdf',
    fileHash: sha256(gcPdf),
    fileSize: 2048,
    text: gcPdf,
    adminUser: ADMIN_USER,
  });
  assert.equal(gcRes.attemptsAdded, 3);

  const t2 = dbService.getSupplementaryStatus('2022-2026', 'CS');
  const sgiRow = t2.rows.find((r) => r.registerNumber === 'SGI22CS013');
  assert.ok(sgiRow);
  assert.equal(sgiRow!.totalCourses, 5);
  assert.equal(sgiRow!.s5, 1);
  assert.ok(sgiRow!.cgpa > 0);
});

test('9. Revaluation PDF skips "No Change" entries, preserves existing Pass/Fail grades, heals legacy NO CHANGE, and scores LP as pass (4.0 GP)', () => {
  seedStudent('NIE22CS052', 'UMMUFASEELA K A', 'CS', '2022-2026');
  seedStudent('NIE22CS025', 'GODWIN M J', 'CS', '2022-2026');

  // Initial S6 regular result (April 2025)
  const regularS6 = [
    'Exam Centre: Nirmala College of Engineering',
    'B.Tech S6 (R) Exam April 2025',
    'COMPUTER SCIENCE & ENGINEERING [Full Time]',
    'NIE22CS052 CST306(P), CST322(P), HUT300(D)',
    'NIE22CS025 CST308(F)',
  ].join('\n');
  parsePdfTextAndIngest({
    fileName: 's6_regular.pdf',
    fileHash: sha256(regularS6),
    fileSize: 1024,
    text: regularS6,
    adminUser: ADMIN_USER,
  });

  // Revaluation S6 result with 1 upgrade (CST306: P->D) and 2 "No Change" (CST322, HUT300)
  const revalS6 = [
    'Exam Centre: Nirmala College of Engineering',
    'B.Tech S6 (R) Exam April 2025',
    'COMPUTER SCIENCE & ENGINEERING [Full Time]',
    'NIE22CS052 CST306(D), CST322(No Change), HUT300(NO CHANGE)',
    'NIE22CS025 CST308(LP)',
  ].join('\n');
  const revalRes = parsePdfTextAndIngest({
    fileName: 's6_reval.pdf',
    fileHash: sha256(revalS6),
    fileSize: 1024,
    text: revalS6,
    adminUser: ADMIN_USER,
  });
  assert.ok(revalRes.warnings.some((w) => w.includes('No Change')));

  const atts52 = dbService.getAttempts().filter((a) => a.registerNumber === 'NIE22CS052');
  assert.equal(atts52.find((a) => a.subjectCode === 'CST306')?.grade, 'D');
  assert.equal(atts52.find((a) => a.subjectCode === 'CST322')?.grade, 'P');
  assert.equal(atts52.find((a) => a.subjectCode === 'CST322')?.isPass, true);
  assert.equal(atts52.find((a) => a.subjectCode === 'HUT300')?.grade, 'D');
  assert.equal(atts52.find((a) => a.subjectCode === 'HUT300')?.isPass, true);

  // LP (Low Pass) is a passing grade with 4.0 grade points
  const lpAtt = dbService.getAttempts().find((a) => a.registerNumber === 'NIE22CS025' && a.subjectCode === 'CST308');
  assert.equal(lpAtt?.grade, 'LP');
  assert.equal(lpAtt?.gradePoint, 4);
  assert.equal(lpAtt?.isPass, true);
  assert.ok((lpAtt?.earnedCredits || 0) > 0);

  // S7 revaluation PDF containing ONLY "No Change" should NOT throw or overwrite existing S7 grades
  const regularS7 = [
    'Exam Centre: Nirmala College of Engineering',
    'B.Tech S7 (R) Exam Nov 2025',
    'COMPUTER SCIENCE & ENGINEERING [Full Time]',
    'NIE22CS052 CST401(B), CST423(C+)',
  ].join('\n');
  parsePdfTextAndIngest({
    fileName: 's7_regular.pdf',
    fileHash: sha256(regularS7),
    fileSize: 1024,
    text: regularS7,
    adminUser: ADMIN_USER,
  });

  const revalS7OnlyNoChange = [
    'Exam Centre: Nirmala College of Engineering',
    'B.Tech S7 (R) Exam Nov 2025',
    'COMPUTER SCIENCE & ENGINEERING [Full Time]',
    'NIE22CS052 CST401(No Change), CST423(Unchanged)',
  ].join('\n');
  const s7NoChangeRes = parsePdfTextAndIngest({
    fileName: 's7_reval_nochange.pdf',
    fileHash: sha256(revalS7OnlyNoChange),
    fileSize: 1024,
    text: revalS7OnlyNoChange,
    adminUser: ADMIN_USER,
  });
  assert.equal(s7NoChangeRes.recordsParsed, 0);
  assert.equal(s7NoChangeRes.attemptsUpdated, 0);
  const atts52S7 = dbService.getAttempts().filter((a) => a.registerNumber === 'NIE22CS052' && a.semester === 7);
  assert.equal(atts52S7.find((a) => a.subjectCode === 'CST401')?.grade, 'B');
  assert.equal(atts52S7.find((a) => a.subjectCode === 'CST423')?.grade, 'C+');
});

test('10. Re-uploading a valid regular PDF automatically heals legacy NO CHANGE rows', () => {
  seedStudent('NIE22CS052', 'UMMUFASEELA K A', 'CS', '2022-2026');
  const raw = JSON.parse(dbService.getSerializedSnapshot());
  raw.attempts.push({
    id: 'att_legacy_nc',
    studentId: 'stu_NIE22CS052',
    registerNumber: 'NIE22CS052',
    subjectCode: 'CST322',
    semester: 6,
    scheme: '2019',
    termContext: 'S6 (2024-2025) - 2019 Scheme',
    academicYear: '2024-2025',
    examMonthYear: 'April 2025',
    attemptType: 'regular',
    grade: 'NO CHANGE',
    gradePoint: 0,
    isPass: false,
    earnedCredits: 0,
    timestamp: new Date().toISOString(),
  });
  dbService.applyServerSnapshot(raw);

  const healPdf = [
    'Exam Centre: Nirmala College of Engineering',
    'B.Tech S6 (R) Exam April 2025',
    'COMPUTER SCIENCE & ENGINEERING [Full Time]',
    'NIE22CS052 CST322(P)',
  ].join('\n');
  parsePdfTextAndIngest({
    fileName: 's6_regular_heal.pdf',
    fileHash: sha256(healPdf),
    fileSize: 1024,
    text: healPdf,
    adminUser: ADMIN_USER,
  });

  const healed = dbService.getAttempts().find((a) => a.registerNumber === 'NIE22CS052' && a.subjectCode === 'CST322');
  assert.equal(healed?.grade, 'P');
  assert.equal(healed?.isPass, true);
  assert.ok((healed?.gradePoint || 0) > 0);
});

test('12. Coordinate-aware coursewiseReport PDF extraction emits "-" for blank elective slots, unglues col-0 grades, and preserves wrapped names', async () => {
  const mePdfPath = path.resolve(
    'public/assets/aistudio/coursewiseReport__Generated_on_18_09_2026_10_40_AM___1__94e8758b.pdf'
  );
  const mcPdfPath = path.resolve(
    'public/assets/aistudio/coursewiseReport__Generated_on_18_09_2026_10_40_AM__eca0fbfa.pdf'
  );

  // ME S1 has blank EST110 for NIE22ME004 and blank EST100 for NIE21ME003
  const meBytes = new Uint8Array(fs.readFileSync(mePdfPath));
  const meExtracted = await extractPdfTextAndMetadataFromBytes(meBytes);
  assert.ok(meExtracted.text.includes('NIE22ME004-ANTO P B F F - F F P B C 2.0 2.0 0.82 0.82'));
  assert.ok(meExtracted.text.includes('NIE21ME003-ARJUN M R F P F - AB P A+ B+ 6.0 6.0 2.29 2.29'));
  assert.ok(meExtracted.text.includes('NIE22ME005-ATHUL KRISHNA K K F F - F F P B B 2.0 2.0 0.88 0.88'));

  // MC S1 has col-0 "F" merged into NIE22MC018's name cell and wrapped "K S" on NIE22MC013
  const mcBytes = new Uint8Array(fs.readFileSync(mcPdfPath));
  const mcExtracted = await extractPdfTextAndMetadataFromBytes(mcBytes);
  assert.ok(mcExtracted.text.includes('NIE22MC018-LAKSHMI K SHAJU F F P B+ P B+ A+ 10.0 10.0 4.18 4.18'));
  assert.ok(mcExtracted.text.includes('NIE22MC013-ATHUL KRISHNA K S P P D D P A A 17.0 17.0 6.09 6.09'));
});

