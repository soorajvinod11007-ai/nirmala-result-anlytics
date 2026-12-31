/**
 * Student list Excel parser tests covering:
 * 1. New Student Report headerless format with title banner, sparse rows,
 *    combined "NAME (KTU_ID)" cells, lateral-entry prefixes, and branch strings
 * 2. Branch disambiguation (CS vs CY vs AD)
 * 3. Headered sheets containing combined "NAME (KTU_ID)" cells
 * 4. End-to-end preview + commit into dbService
 *
 * Run with: npx tsx --test tests/studentListParser.test.ts
 */

import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import { dbService } from '../server/services/db';
import {
  extractNameAndRegNoFromCombinedCell,
  parseSpreadsheetBytes,
  validateAndBuildPreview,
} from '../server/services/studentListParser';

const ADMIN_USER = { id: 'u_test_admin', name: 'Test Admin' };

function buildXlsxBytes(aoa: any[][], merges?: XLSX.Range[]): Uint8Array {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  if (merges) {
    ws['!merges'] = merges;
  }
  XLSX.utils.book_append_sheet(wb, ws, 'Student Report');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  return new Uint8Array(buf);
}

beforeEach(() => {
  dbService.clearAllData();
});

test('extractNameAndRegNoFromCombinedCell parses regular & lateral KTU IDs and rejects report banners', () => {
  assert.deepEqual(extractNameAndRegNoFromCombinedCell('ANNMARIYA C J (LNIE22CS055)'), {
    studentName: 'ANNMARIYA C J',
    registerNumber: 'LNIE22CS055',
  });
  assert.deepEqual(extractNameAndRegNoFromCombinedCell('SHEHZNA T B (NIE22CS045)'), {
    studentName: 'SHEHZNA T B',
    registerNumber: 'NIE22CS045',
  });
  assert.deepEqual(extractNameAndRegNoFromCombinedCell('  ANN MARIYA ROBERT   ( nie22cs014 ) '), {
    studentName: 'ANN MARIYA ROBERT',
    registerNumber: 'NIE22CS014',
  });
  assert.equal(
    extractNameAndRegNoFromCombinedCell('Student  Report (Generated on 14/12/2026 08:15 PM)'),
    null
  );
  assert.equal(extractNameAndRegNoFromCombinedCell('COMPUTER SCIENCE AND ENGINEERING'), null);
});

test('Parses Student Report Excel format with banner row, sparse gaps, combined Name (KTU ID), and branch column', async () => {
  const aoa: any[][] = [];
  // Row 1 (index 0): merged title banner
  aoa[0] = ['Student  Report (Generated on 14/12/2026 08:15 PM)', ''];
  // Row 2 (index 1): blank
  aoa[1] = ['', ''];
  // Row 3 (index 2): first student (must NOT be misclassified as header!)
  aoa[2] = ['ANNMARIYA C J (LNIE22CS055)', 'COMPUTER SCIENCE AND ENGINEERING'];
  // Row 4 (index 3): second lateral entry student
  aoa[3] = ['AKSHAYKUMAR V S (LNIE22CS054)', 'COMPUTER SCIENCE AND ENGINEERING'];
  // Rows 5-11 blank / filtered gap
  // Row 12 (index 11)
  aoa[11] = ['SHEHZNA T B (NIE22CS045)', 'COMPUTER SCIENCE AND ENGINEERING'];
  aoa[12] = ['SHALOON C JANARDHANAN (NIE22CS044)', 'COMPUTER SCIENCE AND ENGINEERING'];
  aoa[13] = ['VISHNU SURESH (NIE22CS053)', 'COMPUTER SCIENCE AND ENGINEERING'];
  // Mid-sheet repeated page/summary banner should be skipped cleanly
  aoa[14] = ['Page 2 of 2', ''];
  // Additional branch variants to ensure CY / AD are not swallowed by CS
  aoa[15] = ['ARJUN NAIR (NIE24CY012)', 'COMPUTER SCIENCE AND ENGINEERING (CYBER SECURITY)'];
  aoa[16] = ['MEERA MENON (NIE24AD008)', 'ARTIFICIAL INTELLIGENCE AND DATA SCIENCE'];

  const bytes = buildXlsxBytes(aoa, [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }]);

  const parsed = await parseSpreadsheetBytes(bytes, 'student_report.xlsx', bytes.byteLength, true);
  assert.equal(parsed.needsMapping, false);
  assert.equal(parsed.detectedMapping.studentName, 'Student Name');
  assert.equal(parsed.detectedMapping.registerNumber, 'Register Number');
  assert.equal(parsed.detectedMapping.branch, 'Branch');
  assert.equal(parsed.rawRows.length, 7);

  // Verify Row 3 (index 2) was preserved as student #1 with real Excel row number 3
  assert.equal(parsed.rawRows[0].excelRowNumber, 3);
  assert.equal(parsed.rawRows[0].data['Student Name'], 'ANNMARIYA C J');
  assert.equal(parsed.rawRows[0].data['Register Number'], 'LNIE22CS055');
  assert.equal(parsed.rawRows[0].data['Branch'], 'COMPUTER SCIENCE AND ENGINEERING');

  const preview = validateAndBuildPreview(parsed, {
    studentName: parsed.detectedMapping.studentName || 'Student Name',
    registerNumber: parsed.detectedMapping.registerNumber,
    branch: parsed.detectedMapping.branch,
  });

  assert.equal(preview.counts.error, 0);
  assert.equal(preview.counts.new, 7);
  assert.equal(preview.rows.length, 7);

  const annmariya = preview.rows[0];
  assert.equal(annmariya.studentName, 'ANNMARIYA C J');
  assert.equal(annmariya.registerNumber, 'LNIE22CS055');
  assert.equal(annmariya.branchCode, 'CS');
  assert.equal(annmariya.batchName, '2022-2026');
  assert.equal(annmariya.lateralJoinSemester, 3);
  assert.equal(annmariya.status, 'new');

  const shehzna = preview.rows[2];
  assert.equal(shehzna.studentName, 'SHEHZNA T B');
  assert.equal(shehzna.registerNumber, 'NIE22CS045');
  assert.equal(shehzna.branchCode, 'CS');
  assert.equal(shehzna.batchName, '2022-2026');
  assert.equal(shehzna.lateralJoinSemester, undefined);

  const arjun = preview.rows[5];
  assert.equal(arjun.registerNumber, 'NIE24CY012');
  assert.equal(arjun.branchCode, 'CY');
  assert.equal(arjun.batchName, '2024-2028');

  const meera = preview.rows[6];
  assert.equal(meera.registerNumber, 'NIE24AD008');
  assert.equal(meera.branchCode, 'AD');
  assert.equal(meera.batchName, '2024-2028');

  const committed = dbService.commitStudentListImport({
    fileName: preview.fileName,
    fileHash: preview.fileHash,
    fileSize: preview.fileSize,
    operations: preview.rows.map((r) => ({
      type: 'create',
      admissionNumber: r.admissionNumber,
      name: r.studentName,
      registerNumber: r.registerNumber,
      branchCode: r.branchCode,
      batchName: r.batchName,
      lateralJoinSemester: r.lateralJoinSemester,
    })),
    adminUser: ADMIN_USER,
  });

  assert.equal(committed.created, 7);
  const storedAnn = dbService.getStudents().find((s) => s.registerNumber === 'LNIE22CS055');
  assert.ok(storedAnn);
  assert.equal(storedAnn.name, 'ANNMARIYA C J');
  assert.equal(storedAnn.branchCode, 'CS');
  assert.equal(storedAnn.batchName, '2022-2026');
  assert.equal(storedAnn.admissionType, 'lateral_entry');
  assert.equal(storedAnn.lateralJoinSemester, 3);
  assert.equal(storedAnn.scheme, '2019');
});

test('Supports headered Excel files whose Student column combines Name and KTU ID without a separate Register Number column', async () => {
  const aoa = [
    ['Student', 'Course'],
    ['SOJO JENSON (NIE22CS048)', 'COMPUTER SCIENCE AND ENGINEERING'],
    ['JOSEPH MOHAN (NIE22CS029)', 'COMPUTER SCIENCE AND ENGINEERING'],
  ];
  const bytes = buildXlsxBytes(aoa);
  const parsed = await parseSpreadsheetBytes(bytes, 'headered_combined.xlsx', bytes.byteLength, true);

  assert.equal(parsed.needsMapping, false);
  assert.equal(parsed.detectedMapping.studentName, 'Student');
  assert.equal(parsed.detectedMapping.registerNumber, 'Register Number');
  assert.equal(parsed.detectedMapping.branch, 'Course');

  const preview = validateAndBuildPreview(parsed, {
    studentName: 'Student',
    registerNumber: 'Register Number',
    branch: 'Course',
  });
  assert.equal(preview.counts.error, 0);
  assert.equal(preview.counts.new, 2);
  assert.equal(preview.rows[0].studentName, 'SOJO JENSON');
  assert.equal(preview.rows[0].registerNumber, 'NIE22CS048');
  assert.equal(preview.rows[0].branchCode, 'CS');
  assert.equal(preview.rows[0].batchName, '2022-2026');
});

test('validateAndBuildPreview splits combined Name (KTU ID) even when mapped manually to Student Name only', () => {
  const preview = validateAndBuildPreview(
    {
      fileName: 'manual.xlsx',
      fileSize: 100,
      fileHash: 'hash123',
      sheetNames: ['Sheet1'],
      headers: ['Col A', 'Col B'],
      rawRows: [
        {
          sheetName: 'Sheet1',
          excelRowNumber: 1,
          data: { 'Col A': 'Student  Report (Generated on 14/12/2026 08:15 PM)', 'Col B': '' },
        },
        {
          sheetName: 'Sheet1',
          excelRowNumber: 3,
          data: { 'Col A': 'DEVIKA MOHAN (NIE22CS021)', 'Col B': 'COMPUTER SCIENCE AND ENGINEERING' },
        },
      ],
      detectedMapping: {},
      needsMapping: true,
    },
    {
      studentName: 'Col A',
      branch: 'Col B',
    }
  );

  assert.equal(preview.counts.error, 0);
  assert.equal(preview.counts.new, 1);
  assert.equal(preview.rows[0].studentName, 'DEVIKA MOHAN');
  assert.equal(preview.rows[0].registerNumber, 'NIE22CS021');
  assert.equal(preview.rows[0].branchCode, 'CS');
  assert.equal(preview.rows[0].batchName, '2022-2026');
});

test('Skips hidden/AutoFiltered rows (e.g. MC and CE students) and hidden worksheet tabs when importing visible CS students', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Student Report');
  ws.addRow(['Student  Report (Generated on 14/12/2026 08:15 PM)', '']);
  const hiddenRow2 = ws.addRow(['HIDDEN MC HEADER (NIE22MC001)', 'MECHATRONICS ENGINEERING']);
  hiddenRow2.hidden = true;
  ws.addRow(['ANNMARIYA C J (LNIE22CS055)', 'COMPUTER SCIENCE AND ENGINEERING']);
  ws.addRow(['AKSHAYKUMAR V S (LNIE22CS054)', 'COMPUTER SCIENCE AND ENGINEERING']);
  const hiddenMc = ws.addRow(['KARTHIK K (NIE22MC010)', 'MECHATRONICS ENGINEERING']);
  hiddenMc.hidden = true;
  const hiddenCe = ws.addRow(['ANJALI S (NIE22CE012)', 'CIVIL ENGINEERING']);
  hiddenCe.hidden = true;
  ws.addRow(['SHEHZNA T B (NIE22CS045)', 'COMPUTER SCIENCE AND ENGINEERING']);

  const hiddenSheet = wb.addWorksheet('Other Branches', { state: 'hidden' });
  hiddenSheet.addRow(['RAHUL R (NIE22CE099)', 'CIVIL ENGINEERING']);

  const buf = await wb.xlsx.writeBuffer();
  const bytes = new Uint8Array(buf as ArrayBuffer);

  const parsed = await parseSpreadsheetBytes(bytes, 'filtered_cs_only.xlsx', bytes.byteLength, true);
  assert.equal(parsed.needsMapping, false);
  assert.deepEqual(parsed.sheetNames, ['Student Report']);
  assert.equal(parsed.rawRows.length, 3);

  const preview = validateAndBuildPreview(parsed, {
    studentName: parsed.detectedMapping.studentName || 'Student Name',
    registerNumber: parsed.detectedMapping.registerNumber,
    branch: parsed.detectedMapping.branch,
  });

  assert.equal(preview.counts.error, 0);
  assert.equal(preview.counts.new, 3);
  assert.deepEqual(
    preview.rows.map((r) => [r.registerNumber, r.branchCode]),
    [
      ['LNIE22CS055', 'CS'],
      ['LNIE22CS054', 'CS'],
      ['NIE22CS045', 'CS'],
    ]
  );
});

