/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  dbService,
  detectBranchFromRegNo,
  detectBatchFromRegNo,
  normalizePersonName,
  cleanCorruptedFacultyName,
  cleanCourseNameNoise,
  mapBranchToken,
  normalizeStoredBranchCode,
} from './db';
import {
  academicYearsEqual,
  computeAcademicYearForBatchSem,
  deriveAcademicYearFromExamSession,
  getDefaultKtuCourseCredits,
  inferBranchFromCourseCode,
  inferCourseCategory,
  inferSchemeFromCourseCode,
  isAuditOrNonCreditCourse,
  isNonGradeStatusToken,
  isRecognizedKtuGradeToken,
  isValidKtuCourseCode,
  normalizeAcademicYearFull,
  resolveSubjectSemesterAndBranch,
  stripTrailingGradesFromStudentName,
} from '../../shared/ktuCourseUtils';
import {
  KTU_STANDARD_SUBJECT_NAMES,
} from '../../shared/ktuConstants';
import {
  getGradePointsForScheme,
  inferSchemeFromBatchName,
  normalizeDivisionForBranch,
  normalizeKtuScheme,
} from '../../shared/studentHelpers';
import {
  extractSemesterWithFallback,
  formatSemesterLabel,
  PdfDocumentMetadataLike,
  SemesterValue,
} from '../../shared/semesterParser';
import {
  GradeLetter,
  KtuScheme,
  ResultAttempt,
  Teacher,
  TeacherAllocation,
  UploadedFile,
  Subject,
  BranchCode,
  StudentBranchCode,
  ParseResult,
} from '../../shared/types';

export type { ParseResult };

export interface PdfTextIngestInput {
  fileName: string;
  fileHash: string;
  fileSize?: number;
  text: string;
  metadata?: PdfDocumentMetadataLike | null;
  adminUser: { id: string; name: string };
  forceReingest?: boolean;
}

function detectBranchFromHeaderText(rawText: string): BranchCode | null {
  const upper = rawText.toUpperCase();
  if (upper.includes('ARTIFICIAL') || upper.includes('DATA SCIENCE') || /\bAD\b/.test(upper) || /\bAI\s*&\s*DS\b/.test(upper)) return 'AD';
  if (upper.includes('CYBER') || /\b(?:CY|CC|CSCY)\b/.test(upper)) return 'CY';
  if (upper.includes('MECHATRONICS') || /\b(?:MC|MCTR)\b/.test(upper)) return 'MC';
  if (upper.includes('MECHANICAL') || /\bME\b/.test(upper)) return 'ME';
  if (upper.includes('CIVIL') || /\bCE\b/.test(upper)) return 'CE';
  if (upper.includes('COMPUTER SCIENCE') || /\bCSE?\b/.test(upper)) return 'CS';
  const compact = upper.replace(/[^A-Z]/g, '');
  return mapBranchToken(compact);
}

function detectExplicitSchemeFromText(rawText: string, fileName: string): KtuScheme | null {
  const slice = `${fileName}\n${rawText.slice(0, 2500)}`;
  const m1 = slice.match(/\b(2015|2019|2024)\s*[-–]?\s*scheme\b/i);
  if (m1) return normalizeKtuScheme(m1[1]);
  const m2 = slice.match(/\bscheme\s*[:\-]?\s*(2015|2019|2024)\b/i);
  if (m2) return normalizeKtuScheme(m2[1]);
  return null;
}

function inferKtuSchemeForPdf(options: {
  text: string;
  fileName: string;
  batchName?: string | null;
  courseCodes?: string[];
}): KtuScheme {
  const explicit = detectExplicitSchemeFromText(options.text, options.fileName);
  if (explicit) return explicit;

  const codes = options.courseCodes || [];
  if (codes.length > 0) {
    const counts: Record<KtuScheme, number> = { '2015': 0, '2019': 0, '2024': 0 };
    for (const code of codes) {
      const inferred = inferSchemeFromCourseCode(code);
      if (inferred) counts[inferred]++;
    }
    if (counts['2024'] > 0 && counts['2024'] >= counts['2019'] && counts['2024'] >= counts['2015']) {
      return '2024';
    }
    if (counts['2015'] > 0 && counts['2015'] >= counts['2019'] && counts['2015'] >= counts['2024']) {
      return '2015';
    }
    if (counts['2019'] > 0) return '2019';
  }

  if (options.batchName && options.batchName !== 'Unassigned') {
    const byBatch = inferSchemeFromBatchName(options.batchName);
    if (byBatch) return byBatch;
  }

  return '2019';
}

function detectDivisionFromHeaderText(
  text: string,
  fileName: string,
  branchCode: StudentBranchCode
): string | undefined {
  const slice = `${fileName}\n${text.slice(0, 1200)}`;
  const explicit =
    slice.match(/\b(?:Division|Section)\s*[:\-]?\s*([AB](?:\s*Batch)?)\b/i) ||
    slice.match(/\b(?:CS|CSE)\s*[-–\/]?\s*([AB])\s*Batch\b/i) ||
    slice.match(/\(([AB]\s*Batch)\)/i);
  if (explicit) {
    return normalizeDivisionForBranch(explicit[1], branchCode);
  }
  return undefined;
}

function extractSubjectTitlesFromText(text: string): Map<string, string> {
  const titles = new Map<string, string>();
  // Pattern 1: CODE - TITLE or CODE : TITLE (supports 2015 5-char, 2019 6-char, and 2024 7-8 char codes)
  const pairRegex = /\b([A-Z]{2,5}[0-9]{3})\b\s*[-–:]\s*([A-Za-z][A-Za-z0-9\s,&\/\(\)\-]+?)(?=\s{2,}|\b[A-Z]{2,5}[0-9]{3}\b|Credit|Grade|Slot|Page|Student\b|\n|$)/g;
  let m;
  while ((m = pairRegex.exec(text)) !== null) {
    const code = m[1].toUpperCase();
    if (!isValidKtuCourseCode(code)) continue;
    const cleaned = cleanCourseNameNoise(m[2], code);
    if (cleaned && cleaned.toUpperCase() !== code && cleaned.length >= 3) {
      titles.set(code, cleaned);
    }
  }
  // Pattern 2: University result course table: CODE   UPPERCASE COURSE TITLE (separated by 2+ spaces, no hyphen)
  const spaceTableRegex = /\b([A-Z]{2,5}[0-9]{3})\b\s{2,}([A-Z][A-Z0-9\s,&\/\(\)\-]+?)(?=\s*\b[A-Z]{2,5}[0-9]{3}\b|\s+Register\s*No|\s+Course\s*Code|\s+Page|\n|$)/g;
  while ((m = spaceTableRegex.exec(text)) !== null) {
    const code = m[1].toUpperCase();
    if (!isValidKtuCourseCode(code) || titles.has(code)) continue;
    const cleaned = cleanCourseNameNoise(m[2], code);
    if (cleaned && cleaned.toUpperCase() !== code && cleaned.length >= 4 && !/^(Course|Grade|Slot|Register)/i.test(cleaned)) {
      titles.set(code, cleaned);
    }
  }
  return titles;
}

function detectAcademicYearFromHeader(text: string): string {
  const ayFull = text.match(/Academic\s*Year\s*[:\-]?\s*(20\d{2})\s*[-–]\s*(20\d{2})/i);
  if (ayFull) return `${ayFull[1]}-${ayFull[2]}`;
  const ayShort = text.match(/Academic\s*Year\s*[:\-]?\s*(20\d{2})\s*[-–]\s*(\d{2})\b/i);
  if (ayShort) return `${ayShort[1]}-20${ayShort[2]}`;
  return '';
}

function detectExamSessionFromHeader(text: string): string {
  const m = text.match(
    /(?:Exam(?:ination)?|Month\s*(?:&|and)?\s*Year|Result\s*Published|Held\s*in)\s*[:\-]?\s*((?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+20\d{2})/i
  );
  if (m) return m[1].trim();
  const monthOnly = text.match(
    /\b((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2})\b/i
  );
  if (monthOnly) return monthOnly[1].trim();
  return 'Unknown Session';
}

function detectBatchFromCourseBookHeader(text: string, academicYear: string, semesterNumber: number | null): string {
  const explicitFull = text.match(/Batch\s*[:\-]?\s*(20\d{2})\s*[-–]\s*(20\d{2})/i);
  if (explicitFull) return `${explicitFull[1]}-${explicitFull[2]}`;
  const explicitShort = text.match(/Batch\s*[:\-]?\s*(20\d{2})\s*[-–]\s*(\d{2})\b/i);
  if (explicitShort) return `${explicitShort[1]}-20${explicitShort[2]}`;

  if (academicYear && semesterNumber !== null) {
    const startMatch = academicYear.match(/^(20\d{2})-/);
    if (startMatch) {
      const ayStart = parseInt(startMatch[1], 10);
      const yearsElapsed = Math.floor((Math.max(1, semesterNumber) - 1) / 2);
      const admYr = ayStart - yearsElapsed;
      return `${admYr}-${admYr + 4}`;
    }
  }
  return 'Unassigned';
}

function buildDuplicatePdfResult(duplicate: UploadedFile, incomingFileName: string): ParseResult {
  const uploadDateStr = duplicate.uploadedAt
    ? new Date(duplicate.uploadedAt).toLocaleString()
    : 'a previous session';
  const message = `Duplicate PDF skipped: "${incomingFileName}" matches already-ingested "${duplicate.fileName}" (${uploadDateStr}).`;
  return {
    fileType: duplicate.fileType,
    recordsParsed: 0,
    recordsSkipped: duplicate.recordsParsed || 0,
    studentsAdded: 0,
    attemptsAdded: 0,
    attemptsUpdated: 0,
    attemptsSkippedDuplicate: duplicate.recordsParsed || 0,
    teachersAdded: 0,
    duplicateHandled: true,
    message,
    warnings: [],
    details: `Duplicate handled · ${duplicate.recordsParsed || 0} record(s) already ingested`,
  };
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const hashBuffer = await crypto.subtle.digest('SHA-256', copy.buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

interface PdfTextItemPos {
  str: string;
  x: number;
  y: number;
  w: number;
}

interface GradeCardTableLayout {
  courseCols: Array<{ x: number; label: string }>;
  statsStartX: number;
}

const PDF_GC_GRADE_RE = /^(?:O|S|A\+|A|B\+|B|C\+|C|D|P|LP|FE|F|AB|Absent|TBP\*?|-|--)$/i;
const PDF_GC_REG_START_RE = /^L?[A-Z]{3}[0-9]{2}[A-Z]{2,3}[0-9]{1,4}-/i;

function groupPdfItemsByRow(items: PdfTextItemPos[], yTolerance = 3): Array<{ y: number; items: PdfTextItemPos[] }> {
  const rows: Array<{ y: number; items: PdfTextItemPos[] }> = [];
  for (const it of items) {
    if (!it.str.trim()) continue;
    let row = rows.find((r) => Math.abs(r.y - it.y) <= yTolerance);
    if (!row) {
      row = { y: it.y, items: [] };
      rows.push(row);
    }
    row.items.push(it);
  }
  rows.sort((a, b) => b.y - a.y);
  rows.forEach((r) => r.items.sort((a, b) => a.x - b.x));
  return rows;
}

function detectGradeCardTableLayout(
  rows: Array<{ y: number; items: PdfTextItemPos[] }>
): { headerRowIdx: number; dataStartIdx: number; layout: GradeCardTableLayout } | null {
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const hasStudent = r.items.some((it) => /^student$/i.test(it.str.trim()));
    const statsItem = r.items.find((it) => /^(earned|cumilat|cumul|sgpa|cgpa)/i.test(it.str.trim()));
    if (!hasStudent || !statsItem) continue;

    const studentItem = r.items.find((it) => /^student$/i.test(it.str.trim()))!;
    const rawCols = r.items.filter(
      (it) => it.x > studentItem.x + 15 && it.x < statsItem.x - 4
    );
    if (rawCols.length < 3) continue;

    const courseCols = rawCols.map((it) => ({ x: it.x, label: it.str.trim() }));
    let dataStartIdx = i + 1;
    // Skip wrapped header continuation rows (e.g., lone "1"/"0" digit, "Credits", "tive")
    while (dataStartIdx < rows.length) {
      const nextRow = rows[dataStartIdx];
      if (nextRow.items.some((it) => PDF_GC_REG_START_RE.test(it.str.trim()))) break;
      if (Math.abs(r.y - nextRow.y) <= 32) {
        for (const it of nextRow.items) {
          const near = courseCols.find((c) => Math.abs(c.x - it.x) <= 8);
          if (near && /^[A-Z0-9]{1,3}$/i.test(it.str.trim())) {
            near.label += it.str.trim();
          }
        }
        dataStartIdx++;
      } else {
        break;
      }
    }

    return {
      headerRowIdx: i,
      dataStartIdx,
      layout: { courseCols, statsStartX: statsItem.x },
    };
  }
  return null;
}

function reconstructGradeCardPageText(
  rows: Array<{ y: number; items: PdfTextItemPos[] }>,
  existingLayout: GradeCardTableLayout | null,
  isGradeCardDoc: boolean
): { text: string; layout: GradeCardTableLayout | null } | null {
  const detected = detectGradeCardTableLayout(rows);
  const layout = detected?.layout || existingLayout;
  if (!layout || (!detected && !isGradeCardDoc)) return null;

  const { courseCols, statsStartX } = layout;
  const firstCourseX = courseCols[0].x;
  const avgColGap =
    courseCols.length >= 2
      ? (courseCols[courseCols.length - 1].x - courseCols[0].x) / (courseCols.length - 1)
      : 30;
  const maxColDist = Math.max(12, avgColGap * 0.6);

  const lines: string[] = [];
  const startIdx = detected ? detected.dataStartIdx : 0;

  if (detected) {
    for (let i = 0; i < detected.headerRowIdx; i++) {
      lines.push(rows[i].items.map((it) => it.str.trim()).join(' '));
    }
    const colHeaderLine = [
      'Student',
      ...courseCols.map((c) => c.label),
      'Earned Credits Cumulative Credits SGPA CGPA',
    ].join(' ');
    lines.push(colHeaderLine);
  }

  let pendingRow: { y: number; nameText: string; slots: string[]; stats: string[] } | null = null;
  const flushPending = () => {
    if (!pendingRow) return;
    lines.push(
      [pendingRow.nameText, ...pendingRow.slots, ...pendingRow.stats].filter(Boolean).join(' ')
    );
    pendingRow = null;
  };

  for (let i = startIdx; i < rows.length; i++) {
    const r = rows[i];
    const firstStr = r.items[0]?.str.trim() || '';
    const isStudentRow =
      PDF_GC_REG_START_RE.test(firstStr) && r.items.some((it) => it.x >= statsStartX - 8);

    if (isStudentRow) {
      flushPending();
      const nameItems: PdfTextItemPos[] = [];
      const statsItems: PdfTextItemPos[] = [];
      const slots = Array<string>(courseCols.length).fill('-');

      for (const it of r.items) {
        const s = it.str.trim();
        if (!s) continue;
        if (it.x >= statsStartX - 6) {
          statsItems.push(it);
        } else if (it.x < firstCourseX - 6) {
          nameItems.push(it);
        } else {
          // Place token in its closest course column strictly by x coordinate
          let bestIdx = -1;
          let bestDist = Infinity;
          for (let ci = 0; ci < courseCols.length; ci++) {
            const dist = Math.abs(it.x - courseCols[ci].x);
            if (dist < bestDist) {
              bestDist = dist;
              bestIdx = ci;
            }
          }
          if (bestIdx >= 0 && bestDist <= maxColDist && PDF_GC_GRADE_RE.test(s)) {
            slots[bestIdx] = s;
          } else if (it.x < firstCourseX + 2) {
            nameItems.push(it);
          }
        }
      }

      let nameText = nameItems.map((it) => it.str.trim()).join(' ').replace(/\s+/g, ' ').trim();
      // Handle pdf.js merging the first column's grade into the end of the student-name cell
      if (slots[0] === '-' && nameItems.length > 0) {
        const lastNameIt = nameItems[nameItems.length - 1];
        const rightEdge = lastNameIt.x + lastNameIt.w;
        const nameTokens = nameText.split(' ');
        const lastTok = nameTokens[nameTokens.length - 1];
        if (
          nameTokens.length >= 2 &&
          rightEdge >= firstCourseX - 2 &&
          PDF_GC_GRADE_RE.test(lastTok)
        ) {
          slots[0] = lastTok;
          nameText = nameTokens.slice(0, -1).join(' ');
        }
      }

      pendingRow = {
        y: r.y,
        nameText,
        slots,
        stats: statsItems.map((it) => it.str.trim()),
      };
    } else if (
      pendingRow &&
      Math.abs(pendingRow.y - r.y) <= 22 &&
      r.items.every((it) => it.x < firstCourseX - 6) &&
      !PDF_GC_REG_START_RE.test(firstStr)
    ) {
      // Wrapped student name continuation line (e.g., "K K" or "MUKUNDAN" below the row)
      const cont = r.items.map((it) => it.str.trim()).join(' ');
      if (cont) {
        pendingRow.nameText = `${pendingRow.nameText} ${cont}`.trim();
        pendingRow.y = r.y;
      }
    } else {
      flushPending();
      lines.push(r.items.map((it) => it.str.trim()).join(' '));
    }
  }
  flushPending();

  return { text: lines.join('\n'), layout };
}

export async function extractPdfTextAndMetadataFromBytes(
  rawBytes: ArrayBuffer | Uint8Array
): Promise<{ text: string; metadata: PdfDocumentMetadataLike | null }> {
  const dataBytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
  const loadingTask = pdfjsLib.getDocument({ data: dataBytes, verbosity: 0 });
  const pdfDoc = await loadingTask.promise;

  let pdfMeta: PdfDocumentMetadataLike | null = null;
  try {
    const metaResult = await pdfDoc.getMetadata();
    if (metaResult?.info && typeof metaResult.info === 'object') {
      pdfMeta = metaResult.info as PdfDocumentMetadataLike;
    }
  } catch {
    pdfMeta = null;
  }

  let fullText = '';
  let activeGcLayout: GradeCardTableLayout | null = null;
  let isGradeCardDoc = false;

  for (let i = 1; i <= pdfDoc.numPages; i++) {
    const page = await pdfDoc.getPage(i);
    const content = await page.getTextContent();
    const rawText = content.items
      .map((item: any) => ('str' in item ? item.str : ''))
      .join(' ');
    if (/semester\s+grade\s+card\s+report/i.test(rawText)) {
      isGradeCardDoc = true;
    }

    const posItems: PdfTextItemPos[] = content.items
      .filter((item: any) => 'str' in item && Array.isArray(item.transform) && item.str.trim())
      .map((item: any) => ({
        str: String(item.str),
        x: Number(item.transform[4] || 0),
        y: Number(item.transform[5] || 0),
        w: Number(item.width || 0),
      }));

    if (isGradeCardDoc || activeGcLayout) {
      const rows = groupPdfItemsByRow(posItems);
      const rebuilt = reconstructGradeCardPageText(rows, activeGcLayout, isGradeCardDoc);
      if (rebuilt) {
        activeGcLayout = rebuilt.layout;
        fullText += `\n--- PAGE ${i} ---\n` + rebuilt.text;
        continue;
      }
    }

    fullText += `\n--- PAGE ${i} ---\n` + rawText;
  }

  return { text: fullText, metadata: pdfMeta };
}

export async function parsePdfBytes(
  rawBytes: ArrayBuffer | Uint8Array,
  fileName: string,
  fileSize: number,
  adminUser: { id: string; name: string },
  forceReingest: boolean = false
): Promise<ParseResult> {
  const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
  const fileHash = await computeSha256Hex(bytes);

  const existingDuplicate = dbService.findUploadedFileByHash(fileHash);
  if (existingDuplicate && !forceReingest) {
    return buildDuplicatePdfResult(existingDuplicate, fileName);
  }

  const { text, metadata } = await extractPdfTextAndMetadataFromBytes(bytes);
  return parsePdfTextAndIngest({
    fileName,
    fileHash,
    fileSize,
    text,
    metadata,
    adminUser,
    forceReingest,
  });
}

export function parsePdfTextAndIngest({
  fileName,
  fileHash,
  fileSize = 0,
  text,
  metadata = null,
  adminUser,
  forceReingest = false,
}: PdfTextIngestInput): ParseResult {
  const existingDuplicate = dbService.findUploadedFileByHash(fileHash);
  if (existingDuplicate && !forceReingest) {
    return buildDuplicatePdfResult(existingDuplicate, fileName);
  }

  if (
    text.includes('Course Book Details For') ||
    (text.includes('Name of Faculty') && text.includes('Course Code'))
  ) {
    return parseCourseBookText(fileName, fileHash, fileSize, text, metadata, adminUser, forceReingest);
  } else if (text.includes('Semester Grade Card Report')) {
    return parseGradeCardText(fileName, fileHash, fileSize, text, metadata, adminUser, forceReingest);
  } else if (text.includes('Exam Centre') || text.includes('Course Code (Grade)')) {
    return parseUniversityResultSheetText(fileName, fileHash, fileSize, text, metadata, adminUser, forceReingest);
  } else {
    return parseUniversityResultSheetText(fileName, fileHash, fileSize, text, metadata, adminUser, forceReingest);
  }
}

// 1. Course Book Parser
function parseCourseBookText(
  fileName: string,
  fileHash: string,
  fileSize: number,
  text: string,
  metadata: PdfDocumentMetadataLike | null,
  adminUser: { id: string; name: string },
  forceReingest: boolean = false
): ParseResult {
  const warnings: string[] = [];
  const teachersMap = new Map<string, Teacher>();
  const teacherBranchCourseStats = new Map<string, BranchCode[]>();
  const allocations: TeacherAllocation[] = [];
  const subjects: Subject[] = [];
  const seenSubjectCodes = new Set<string>();
  let recordCount = 0;

  const branchMatch = text.match(/Branch\s*[:\-]?\s*([A-Za-z\s&\.]+?)(?:Semester|Sem|Academic|$)/i);
  const rawBranchHeader = branchMatch ? branchMatch[1].trim() : text.slice(0, 600);
  const detectedBranch = detectBranchFromHeaderText(rawBranchHeader) || detectBranchFromHeaderText(fileName);
  const branchCode: StudentBranchCode = normalizeStoredBranchCode(detectedBranch || 'UNASSIGNED');
  if (branchCode === 'UNASSIGNED') {
    warnings.push(`Could not detect branch from header in "${fileName}" — marked UNASSIGNED.`);
  }

  const semResult = extractSemesterWithFallback({
    text,
    fileName,
    metadata,
    defaultValue: 'Unknown',
  });
  const semester = semResult.semester;
  if (semResult.warning) {
    warnings.push(semResult.warning);
  }

  const rawHeaderAy = detectAcademicYearFromHeader(text);
  let academicYear = rawHeaderAy ? normalizeAcademicYearFull(rawHeaderAy) : 'Unassigned';
  const batchName = detectBatchFromCourseBookHeader(
    text,
    academicYear === 'Unassigned' ? '' : academicYear,
    semResult.semesterNumber
  );
  if (academicYear === 'Unassigned' && batchName !== 'Unassigned' && semResult.semesterNumber !== null) {
    academicYear = computeAcademicYearForBatchSem(batchName, semResult.semesterNumber) || 'Unassigned';
  }
  if (batchName === 'Unassigned') {
    warnings.push(`Could not detect batch/academic year from header in "${fileName}" — marked Unassigned.`);
  }

  const courseBookCodes = Array.from(text.matchAll(/\bCourse\s*Code\s*[:\-]?\s*([A-Z]{2,5}[0-9]{3})\b/gi))
    .map((m) => m[1].toUpperCase())
    .filter((c) => isValidKtuCourseCode(c));

  const schemeYear: KtuScheme = inferKtuSchemeForPdf({
    text,
    fileName,
    batchName,
    courseCodes: courseBookCodes,
  });
  const headerDivision = detectDivisionFromHeaderText(text, fileName, branchCode);

  // Extract slots e.g. Slot A Course Code MAT101 ... and handle multi-course / multi-part slots (e.g. Slot D Part I & II)
  const slotBlocks = text.split(/\bSlot\s+[A-Z0-9]+\b/i);

  slotBlocks.forEach((slotBlock) => {
    // Strip page break markers inside a slot (e.g. "Page No: 1 --- PAGE 2 ---") so split slots stay intact
    const cleanSlot = slotBlock
      .replace(/---\s*PAGE\s+\d+\s*---/gi, ' ')
      .replace(/\bPage\s*No\s*:\s*\d+/gi, ' ');

    const courseSections = cleanSlot.split(/(?=\bCourse\s*Code\s*[:\-]?\s*[A-Z]{2,5}[0-9]{3}\b)/i);

    courseSections.forEach((block) => {
      const codeMatch = block.match(/\bCourse\s*Code\s*[:\-]?\s*([A-Z]{2,5}[0-9]{3})\b/i);
      if (!codeMatch) return;

      const courseCode = codeMatch[1].trim().toUpperCase();
      if (!isValidKtuCourseCode(courseCode)) return;

      const nameMatch = block.match(
        /\bCourse\s*Name\s*[:\-]?\s*([A-Za-z0-9\s\-&,\/\(\)\.']+?)(?=Name of Faculty|Contact Number|Email|Name and Year|Main Faculty|QP Setter|Course Code|Slot|$)/i
      );
      let rawCourseName = nameMatch ? nameMatch[1].replace(/\s+/g, ' ').trim() : '';
      // Strip multi-part module labels e.g. "-Part I-BASICS OF ELECTRICAL" or "-Part II-BASICS OF ELECTRONICS"
      rawCourseName = rawCourseName.replace(/\s*-\s*Part\s+[IVX0-9]+\s*-\s*.*$/i, '').trim();
      const cleanedTitle = cleanCourseNameNoise(rawCourseName, courseCode);
      const courseName =
        cleanedTitle && cleanedTitle.toUpperCase() !== courseCode
          ? cleanedTitle
          : KTU_STANDARD_SUBJECT_NAMES[courseCode] || courseCode;

      const resolvedMeta = resolveSubjectSemesterAndBranch(courseCode, {
        headerSemester: semester,
        allocationBranch: branchCode,
        scheme: schemeYear,
      });
      const resolvedScheme = inferSchemeFromCourseCode(courseCode) || schemeYear;
      const credits = getDefaultKtuCourseCredits(courseCode, resolvedScheme);
      const isLab = /^[A-Z]{1,4}L[0-9]{3}$/.test(courseCode) || /^(?:PH|CY)110$/.test(courseCode);
      const courseCategory = inferCourseCategory(courseCode, courseName, isLab, credits, resolvedScheme);
      const isNonCredit = isAuditOrNonCreditCourse(courseCode, resolvedScheme, courseName) || credits === 0;
      const subjectDedupeKey = `${courseCode}|${resolvedMeta.branchCode}|${resolvedScheme}`;

      if (!seenSubjectCodes.has(subjectDedupeKey)) {
        seenSubjectCodes.add(subjectDedupeKey);
        subjects.push({
          id:
            resolvedMeta.branchCode !== 'UNASSIGNED'
              ? `sub_${courseCode}_${resolvedMeta.branchCode}_${resolvedScheme}`
              : `sub_${courseCode}_${resolvedScheme}`,
          code: courseCode,
          name: courseName,
          semester: resolvedMeta.semester,
          credits,
          scheme: resolvedScheme,
          isLab,
          branchCode: resolvedMeta.branchCode,
          courseCategory,
          isNonCredit,
        });
      }

      // Isolate table rows after QP Setter header (works across page breaks and single-line Test 3 formats)
      const qpHeaderMatch = block.match(/\bQP\s*Setter\b[\s:\-\|]*/i);
      const rawFacultySegment =
        qpHeaderMatch && qpHeaderMatch.index !== undefined
          ? block.slice(qpHeaderMatch.index + qpHeaderMatch[0].length)
          : block.replace(/^[\s\S]*?\bCourse\s*Name\b[^\n]*/i, '');
      const facultySearchText = rawFacultySegment
        .replace(/Name\s+of\s+Faculty\s+Contact\s+Number\s+Email\s+Name\s+and\s+Year\s+of\s+Batch\s+Main\s+Faculty\s+QP\s*Setter/gi, ' ')
        .trim();

      // Match EVERY faculty with KTU-F ID (supports wrapped "KT U-F...", spaces, and unicode dashes/replacement chars)
      const ktuIdRegex = /([A-Za-z][A-Za-z.\s]{1,}?)\s*\(\s*K\s*T\s*U\s*[-–—−\uFFFD\s]*F\s*([0-9\s]+)\)/gi;
      const ktuMatches = Array.from(facultySearchText.matchAll(ktuIdRegex));

      const parsedFacultyEntries: Array<{
        rawName: string;
        ktuDigits: string;
        hasKtuId: boolean;
        tail: string;
      }> = [];

      if (ktuMatches.length > 0) {
        ktuMatches.forEach((m, idx) => {
          const startTail = (m.index ?? 0) + m[0].length;
          const endTail = idx + 1 < ktuMatches.length ? (ktuMatches[idx + 1].index ?? facultySearchText.length) : facultySearchText.length;
          parsedFacultyEntries.push({
            rawName: m[1],
            ktuDigits: m[2].replace(/\s+/g, ''),
            hasKtuId: true,
            tail: facultySearchText.slice(startTail, endTail),
          });
        });
      } else {
        const facultyNoIdMatch = facultySearchText.match(
          /^\s*[:\-]?\s*([A-Za-z.\s]{3,}?)(?=\d[\d\s]{8,}\d|[a-zA-Z0-9._\-\s]+@|Course|Slot|$)/i
        );
        if (facultyNoIdMatch) {
          const startTail = (facultyNoIdMatch.index ?? 0) + facultyNoIdMatch[0].length;
          parsedFacultyEntries.push({
            rawName: facultyNoIdMatch[1],
            ktuDigits: '',
            hasKtuId: false,
            tail: facultySearchText.slice(startTail),
          });
        }
      }

      parsedFacultyEntries.forEach((entry) => {
        const rawFacultyName = entry.rawName.replace(/\s+/g, ' ').trim();
        const facultyName = cleanCorruptedFacultyName(rawFacultyName);
        if (!facultyName) return;

        let tail = entry.tail.replace(/\s+/g, ' ').trim();

        // 1. Extract phone (allowing wrapped spaces inside 9-11 digits) and remove it before scanning email
        const phoneMatch = tail.match(/\b(\d[\d\s]{8,12}\d)\b/);
        const phone = phoneMatch ? phoneMatch[1].replace(/\s+/g, '') : '';
        if (phoneMatch && phoneMatch.index !== undefined) {
          tail = (tail.slice(0, phoneMatch.index) + ' ' + tail.slice(phoneMatch.index + phoneMatch[0].length))
            .replace(/\s+/g, ' ')
            .trim();
        }

        // 2. Extract batch division + academic year + Main Faculty + QP Setter flags and remove before scanning email
        let isMainFaculty = true;
        let isQpSetter = false;
        let rowDivision: string | undefined = headerDivision;
        const batchTailMatch = tail.match(
          /(?:^|\s)((?:(?:CS\s*[-–\/]?\s*)?[AB]\s*Batch)|[A-Za-z0-9]{1,8})\s*\(\s*(20\d{2})\s*[-–—]\s*(20\d{2})\s*\)\s*(Yes|No)?(?:\s+(Yes|No))?\s*$/i
        );
        if (batchTailMatch && batchTailMatch.index !== undefined) {
          const rawDivToken = batchTailMatch[1].trim();
          if (rawDivToken && !/^\d+$/.test(rawDivToken)) {
            rowDivision = normalizeDivisionForBranch(rawDivToken, branchCode) || rowDivision;
          }
          if (batchTailMatch[4]) {
            isMainFaculty = batchTailMatch[4].toLowerCase() === 'yes';
          }
          if (batchTailMatch[5]) {
            isQpSetter = batchTailMatch[5].toLowerCase() === 'yes';
          }
          tail = tail.slice(0, batchTailMatch.index).trim();
        } else {
          const flagsOnlyMatch = tail.match(/\b(Yes|No)(?:\s+(Yes|No))?\s*$/i);
          if (flagsOnlyMatch && flagsOnlyMatch.index !== undefined) {
            isMainFaculty = flagsOnlyMatch[1].toLowerCase() === 'yes';
            if (flagsOnlyMatch[2]) isQpSetter = flagsOnlyMatch[2].toLowerCase() === 'yes';
            tail = tail.slice(0, flagsOnlyMatch.index).trim();
          }
        }

        // 3. Reassemble email safely across wrapped line-break spaces (e.g. "sreelekha.nice @nirmalacolle ge.edu.in")
        let email = '';
        if (tail.includes('@')) {
          const compacted = tail.replace(/\s+/g, '');
          const cleanEmailMatch = compacted.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/i);
          if (cleanEmailMatch) email = cleanEmailMatch[0];
        }

        const ktuId = entry.hasKtuId
          ? `KTU-F${entry.ktuDigits}`
          : `NO-ID-${normalizePersonName(facultyName).replace(/\s+/g, '_').slice(0, 14).toUpperCase()}`;

        const dedupeKey = entry.hasKtuId ? ktuId : `NAME_${normalizePersonName(facultyName)}`;
        const courseInferredBranch = inferBranchFromCourseCode(courseCode);

        let teacher = teachersMap.get(dedupeKey);
        if (!teacher) {
          const teacherId =
            't_' +
            (entry.hasKtuId
              ? ktuId.replace(/[^a-zA-Z0-9]/g, '')
              : normalizePersonName(facultyName).replace(/\s+/g, '_'));
          teacher = {
            id: teacherId,
            ktuFacultyId: ktuId,
            name: facultyName,
            departmentCode:
              courseInferredBranch && courseInferredBranch !== 'COMMON'
                ? courseInferredBranch
                : branchCode,
            contactNumber: phone,
            email,
          };
          teachersMap.set(dedupeKey, teacher);
        } else {
          if (!teacher.contactNumber && phone) teacher.contactNumber = phone;
          if (!teacher.email && email) teacher.email = email;
        }

        if (courseInferredBranch && courseInferredBranch !== 'COMMON') {
          const list = teacherBranchCourseStats.get(dedupeKey) || [];
          list.push(courseInferredBranch);
          teacherBranchCourseStats.set(dedupeKey, list);
        }

        allocations.push({
          id: `alloc_${Date.now()}_${recordCount}_${Math.random().toString(36).substring(2, 6)}`,
          teacherId: teacher.id,
          subjectCode: courseCode,
          subjectName: courseName,
          branchCode,
          batchName,
          academicYear,
          semester: resolvedMeta.semester,
          ...(rowDivision ? { division: rowDivision } : {}),
          scheme: resolvedScheme,
          isMainFaculty,
          isQpSetter,
        });

        recordCount++;
      });
    });
  });

  // Refine each teacher's departmentCode using majority of branch-specific courses they teach
  teachersMap.forEach((teacher, dedupeKey) => {
    const specificBranches = teacherBranchCourseStats.get(dedupeKey) || [];
    if (specificBranches.length > 0) {
      const counts = new Map<BranchCode, number>();
      specificBranches.forEach((b) => counts.set(b, (counts.get(b) || 0) + 1));
      const topBranch = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
      if (topBranch) teacher.departmentCode = topBranch;
    }
  });

  if (recordCount === 0 && subjects.length === 0) {
    throw new Error(`Parsing completed with 0 valid course/faculty records found in "${fileName}". Hash not registered.`);
  }

  const teachers = Array.from(teachersMap.values());
  const fileMeta: UploadedFile = {
    id: 'f_' + Date.now(),
    fileName,
    fileHash,
    fileType: 'course_book',
    sizeBytes: fileSize,
    recordsParsed: Math.max(recordCount, subjects.length),
    status: 'success',
    uploadedAt: new Date().toISOString(),
  };

  const ingestOutcome = dbService.addIngestedData({
    subjects,
    teachers,
    allocations,
    file: fileMeta,
    adminUser,
    forceReingest,
  });

  return {
    fileType: 'course_book',
    recordsParsed: ingestOutcome.duplicateHandled ? 0 : Math.max(recordCount, subjects.length),
    recordsSkipped: ingestOutcome.duplicateHandled ? Math.max(recordCount, subjects.length) : 0,
    studentsAdded: 0,
    attemptsAdded: ingestOutcome.attemptsAdded,
    attemptsUpdated: ingestOutcome.attemptsUpdated,
    attemptsSkippedDuplicate: ingestOutcome.attemptsSkipped,
    teachersAdded: ingestOutcome.duplicateHandled ? 0 : teachers.length,
    duplicateHandled: ingestOutcome.duplicateHandled,
    message: ingestOutcome.message,
    semester,
    semesterSource: semResult.source,
    warnings,
    details: `${teachers.length} faculty · ${subjects.length} courses (${branchCode}, ${formatSemesterLabel(semester)}, ${batchName})`,
  };
}

// 2. Semester Grade Card Parser (NEVER silently creates students — uses Match Review)
function parseGradeCardText(
  fileName: string,
  fileHash: string,
  fileSize: number,
  text: string,
  metadata: PdfDocumentMetadataLike | null,
  adminUser: { id: string; name: string },
  forceReingest: boolean = false
): ParseResult {
  const warnings: string[] = [];
  const subjects: Subject[] = [];

  const branchMatch = text.match(/Branch\s*:\s*([A-Za-z\s&\(\)\/\-\.]+?)(?:Semester|Sem|$)/i);
  const branchCode: StudentBranchCode =
    detectBranchFromHeaderText(branchMatch ? branchMatch[1].trim() : '') ||
    detectBranchFromHeaderText(fileName) ||
    'UNASSIGNED';

  const semResult = extractSemesterWithFallback({
    text,
    fileName,
    metadata,
    defaultValue: 'Unknown',
  });
  const semester = semResult.semester;
  if (semResult.warning) {
    warnings.push(semResult.warning);
  }

  const examSession = detectExamSessionFromHeader(text);
  const rawHeaderAy = detectAcademicYearFromHeader(text);
  const headerAy = rawHeaderAy ? normalizeAcademicYearFull(rawHeaderAy) : '';

  const extractedTitles = extractSubjectTitlesFromText(text);

  // Student rows pattern: NIE22ME004-ANTO P B F F F F P B C 2.0 2.0 0.82 0.82
  // Negative lookahead prevents a malformed row from bleeding across a space-joined page into the next student
  const VALID_GRADE_OR_DASH_RE = /^(?:O|S|A\+|A|B\+|B|C\+|C|D|P|LP|FE|F|AB|Absent|TBP\*?|-|--)$/i;
  const studentRowRegex =
    /\b(L?[A-Z]{3}[0-9]{2}[A-Z]{2,3}[0-9]{1,4})-((?:(?!L?[A-Z]{3}[0-9]{2}[A-Z]{2,3}[0-9]{1,4}-)[^\r\n])+?)\s+([0-9]+\.[0-9]+)\s+([0-9]+\.[0-9]+)\s+([0-9]+\.[0-9]+)\s+([0-9]+\.[0-9]+)/g;

  // Detect course codes from the header/legend before the first student row
  const firstStudentIdx = text.search(/\bL?[A-Z]{3}[0-9]{2}[A-Z]{2,3}[0-9]{1,4}-/);
  const headerSlice = firstStudentIdx > 0 ? text.slice(0, firstStudentIdx) : text.slice(0, 4000);
  const headerCourseMatches = Array.from(headerSlice.matchAll(/\b([A-Z]{2,5}[0-9]{3})\b/g)).map((m) =>
    m[1].toUpperCase()
  );
  const uniqueHeaderCodes = Array.from(new Set(headerCourseMatches)).filter((c) => isValidKtuCourseCode(c));
  const explicitGcScheme = detectExplicitSchemeFromText(text, fileName);
  const gcSchemeHint: KtuScheme = inferKtuSchemeForPdf({
    text,
    fileName,
    courseCodes: uniqueHeaderCodes,
  });
  const courseCodes =
    uniqueHeaderCodes.length >= 3
      ? uniqueHeaderCodes
      : semResult.semesterNumber === 1
      ? ['MAT101', 'PHT110', 'EST110', 'EST100', 'EST120', 'HUN101', 'PHL120', 'ESL120']
      : [];

  const parsedStudents: Array<{
    registerNumber: string;
    studentName: string;
    branchCode: StudentBranchCode;
    batchName: string;
    semester: SemesterValue;
    academicYear: string;
    examMonthYear: string;
    admissionType: 'regular' | 'lateral_entry';
    attempts: ResultAttempt[];
  }> = [];

  const seenCodes = new Set<string>();
  const subjectBranchesSeen = new Map<string, Set<StudentBranchCode>>();
  const subjectSchemeSeen = new Map<string, KtuScheme>();
  let match;
  let recordsCount = 0;

  while ((match = studentRowRegex.exec(text)) !== null) {
    const regNo = match[1].trim().toUpperCase();
    const middleText = match[2].replace(/\s+/g, ' ').trim();
    const middleTokens = middleText.split(' ').filter(Boolean);
    if (middleTokens.length < 2) continue;

    let nameTokens: string[] = [];
    let rawGradeSlots: string[] = [];

    if (
      courseCodes.length >= 3 &&
      middleTokens.length > courseCodes.length &&
      middleTokens.slice(middleTokens.length - courseCodes.length).every((t) => VALID_GRADE_OR_DASH_RE.test(t))
    ) {
      const splitIdx = middleTokens.length - courseCodes.length;
      nameTokens = middleTokens.slice(0, splitIdx);
      rawGradeSlots = middleTokens.slice(splitIdx);
    } else {
      const cleanedName = stripTrailingGradesFromStudentName(middleText);
      const cleanedParts = cleanedName ? cleanedName.split(' ').filter(Boolean) : [];
      if (cleanedParts.length > 0 && cleanedParts.length < middleTokens.length) {
        nameTokens = cleanedParts;
        rawGradeSlots = middleTokens.slice(cleanedParts.length);
      } else {
        let gradeStart = middleTokens.length;
        for (let i = middleTokens.length - 1; i >= 1; i--) {
          if (VALID_GRADE_OR_DASH_RE.test(middleTokens[i])) {
            gradeStart = i;
          } else {
            break;
          }
        }
        nameTokens = middleTokens.slice(0, gradeStart);
        rawGradeSlots = middleTokens.slice(gradeStart);
      }
    }

    if (rawGradeSlots.length === 0 || !rawGradeSlots.every((t) => VALID_GRADE_OR_DASH_RE.test(t))) {
      continue;
    }
    const nonDashCount = rawGradeSlots.filter((g) => g !== '-' && g !== '--').length;
    if (nonDashCount === 0) continue;

    const studentName = stripTrailingGradesFromStudentName(nameTokens.join(' '));

    const detectedBatch = detectBatchFromRegNo(regNo) || 'Unassigned';
    const detectedBranch = normalizeStoredBranchCode(detectBranchFromRegNo(regNo) || branchCode, regNo);
    const stuIdPlaceholder = 's_' + regNo;
    const stuBatchScheme = explicitGcScheme || inferSchemeFromBatchName(detectedBatch) || gcSchemeHint;

    // Regular sitting AY: derive from student cohort batch + semester first; fall back to header AY or exam session
    let ay = computeAcademicYearForBatchSem(detectedBatch, semResult.semesterNumber) || '';
    if (!ay && headerAy) ay = headerAy;
    if (!ay) ay = deriveAcademicYearFromExamSession(examSession) || 'Unassigned';

    const stuAttempts: ResultAttempt[] = [];
    rawGradeSlots.forEach((g, idx) => {
      if (g === '-' || g === '--') return;
      const code = courseCodes[idx];
      if (!code || !isValidKtuCourseCode(code)) return;
      const attScheme: KtuScheme = explicitGcScheme || inferSchemeFromCourseCode(code) || stuBatchScheme;
      const rawUpper = g.toUpperCase();
      const normalizedGrade = (
        rawUpper === 'AB' || rawUpper === 'ABSENT'
          ? 'Absent'
          : rawUpper === 'TBP' || rawUpper === 'TBP*'
          ? 'TBP*'
          : rawUpper
      ) as GradeLetter;
      const schemeInfo = getGradePointsForScheme(normalizedGrade, attScheme);
      seenCodes.add(code);
      if (!subjectSchemeSeen.has(code)) subjectSchemeSeen.set(code, attScheme);
      const gcBranchSet = subjectBranchesSeen.get(code) || new Set<StudentBranchCode>();
      if (detectedBranch !== 'UNASSIGNED' && detectedBranch !== 'COMMON') {
        gcBranchSet.add(detectedBranch);
      }
      subjectBranchesSeen.set(code, gcBranchSet);

      const subjMeta = resolveSubjectSemesterAndBranch(code, {
        headerSemester: semester,
        currentBranch: detectedBranch,
        scheme: attScheme,
      });

      const attemptSem: SemesterValue =
        semResult.semesterNumber !== null ? semResult.semesterNumber : subjMeta.semester;
      const semPrefix = typeof attemptSem === 'number' ? `S${attemptSem}` : String(attemptSem);

      stuAttempts.push({
        id: 'att_' + Date.now() + '_' + recordsCount + '_' + idx + '_' + Math.random().toString(36).substring(2, 6),
        studentId: stuIdPlaceholder,
        registerNumber: regNo,
        subjectCode: code,
        semester: attemptSem,
        scheme: attScheme,
        termContext: `${semPrefix} (${ay}) - ${attScheme} Scheme`,
        academicYear: ay,
        examMonthYear: examSession,
        attemptType: 'regular',
        grade: normalizedGrade,
        gradePoint: schemeInfo.points,
        isPass: schemeInfo.isPass,
        earnedCredits: schemeInfo.isPass ? getDefaultKtuCourseCredits(code, attScheme) : 0,
        timestamp: new Date().toISOString(),
      });
    });

    parsedStudents.push({
      registerNumber: regNo,
      studentName,
      branchCode: detectedBranch,
      batchName: detectedBatch,
      semester,
      academicYear: ay,
      examMonthYear: examSession,
      admissionType: regNo.startsWith('L') ? 'lateral_entry' : 'regular',
      attempts: stuAttempts,
    });

    recordsCount++;
  }

  if (recordsCount === 0) {
    throw new Error(`Parsing completed with 0 student records found in "${fileName}". Hash not registered.`);
  }

  const emittedGcSubjectKeys = new Set<string>();
  seenCodes.forEach((code) => {
    const resolvedTitle = extractedTitles.get(code) || KTU_STANDARD_SUBJECT_NAMES[code] || code;
    const subScheme: KtuScheme = subjectSchemeSeen.get(code) || explicitGcScheme || inferSchemeFromCourseCode(code) || gcSchemeHint;
    const brSet = subjectBranchesSeen.get(code);
    const targetBranches: StudentBranchCode[] =
      brSet && brSet.size > 0 ? Array.from(brSet) : [branchCode];
    targetBranches.forEach((targetBr) => {
      const subjMeta = resolveSubjectSemesterAndBranch(code, {
        headerSemester: semester,
        currentBranch: targetBr,
        scheme: subScheme,
      });
      const key = `${code}|${subjMeta.branchCode}|${subScheme}`;
      if (emittedGcSubjectKeys.has(key)) return;
      emittedGcSubjectKeys.add(key);
      const credits = getDefaultKtuCourseCredits(code, subScheme);
      const isLab = /^[A-Z]{1,4}L[0-9]{3}$/.test(code) || /^(?:PH|CY)110$/.test(code);
      subjects.push({
        id:
          subjMeta.branchCode !== 'UNASSIGNED'
            ? `sub_${code}_${subjMeta.branchCode}_${subScheme}`
            : `sub_${code}_${subScheme}`,
        code,
        name: resolvedTitle,
        semester: subjMeta.semester,
        credits,
        scheme: subScheme,
        isLab,
        branchCode: subjMeta.branchCode,
        courseCategory: inferCourseCategory(code, resolvedTitle, isLab, credits, subScheme),
        isNonCredit: isAuditOrNonCreditCourse(code, subScheme, resolvedTitle) || credits === 0,
      });
    });
  });

  const fileMeta: UploadedFile = {
    id: 'f_' + Date.now(),
    fileName,
    fileHash,
    fileType: 'semester_grade_card',
    sizeBytes: fileSize,
    recordsParsed: recordsCount,
    status: 'success',
    uploadedAt: new Date().toISOString(),
  };

  const matchOutcome = dbService.ingestPdfResultsWithMatching({
    sourceType: 'semester_grade_card',
    subjects,
    parsedStudents,
    file: fileMeta,
    adminUser,
    forceReingest,
  });

  if (matchOutcome.queuedForReview > 0) {
    warnings.push(
      `${matchOutcome.queuedForReview} student(s) could not be unambiguously matched to the Excel list and were queued in Data Verification → Match Review.`
    );
  }
  if (matchOutcome.attemptsSkippedDuplicate > 0 && !matchOutcome.duplicateHandled) {
    warnings.push(
      `${matchOutcome.attemptsSkippedDuplicate} duplicate result attempt(s) already existed and were skipped.`
    );
  }

  return {
    fileType: 'semester_grade_card',
    recordsParsed: matchOutcome.duplicateHandled ? 0 : recordsCount,
    recordsSkipped: matchOutcome.attemptsSkippedDuplicate,
    studentsAdded: 0,
    attemptsAdded: matchOutcome.attemptsAdded,
    attemptsUpdated: matchOutcome.attemptsUpdated,
    attemptsSkippedDuplicate: matchOutcome.attemptsSkippedDuplicate,
    teachersAdded: 0,
    autoLinked: matchOutcome.autoLinked,
    matchedExisting: matchOutcome.matchedExisting,
    queuedForReview: matchOutcome.queuedForReview,
    duplicateHandled: matchOutcome.duplicateHandled,
    message: matchOutcome.message,
    semester,
    semesterSource: semResult.source,
    warnings,
    details: `${matchOutcome.matchedExisting} existing, ${matchOutcome.autoLinked} auto-linked, ${matchOutcome.queuedForReview} in Match Review`,
  };
}

// 3. University Result Sheet Parser (NEVER silently creates students — uses Match Review)
function parseUniversityResultSheetText(
  fileName: string,
  fileHash: string,
  fileSize: number,
  text: string,
  metadata: PdfDocumentMetadataLike | null,
  adminUser: { id: string; name: string },
  forceReingest: boolean = false
): ParseResult {
  const warnings: string[] = [];
  const semResult = extractSemesterWithFallback({
    text,
    fileName,
    metadata,
    defaultValue: 'Unknown',
  });
  const headerSem = semResult.semester;
  if (semResult.warning) {
    warnings.push(semResult.warning);
  }

  const examSession = detectExamSessionFromHeader(text);
  const rawHeaderAy = detectAcademicYearFromHeader(text);
  const headerAy = rawHeaderAy ? normalizeAcademicYearFull(rawHeaderAy) : '';
  const sessionAy = deriveAcademicYearFromExamSession(examSession);
  const headerBranch = detectBranchFromHeaderText(text.slice(0, 800)) || 'UNASSIGNED';
  const extractedTitles = extractSubjectTitlesFromText(text);
  const explicitResultScheme = detectExplicitSchemeFromText(text, fileName);

  // Detect Regular "(R)", Mixed "(R,S)", or pure Supplementary "(S)" / "(FE)" from exam title
  const examTitleSlice = text.slice(0, 1200);
  const hasExplicitRegParen = /\(\s*R(?:\s*,\s*(?:S|FE))*\s*\)/i.test(examTitleSlice);
  const hasSuppTokenInParen = /\(\s*(?:R\s*,\s*)?(?:S|FE)(?:\s*,\s*(?:R|S|FE))*\s*\)/i.test(examTitleSlice);
  const isPureRegularExamTitle = hasExplicitRegParen && !hasSuppTokenInParen;
  const isMixedRegularAndSuppExam = hasExplicitRegParen && hasSuppTokenInParen;
  const examSessionAy = headerAy || sessionAy;

  // Track branch section headers across pages so multi-branch result PDFs assign branch context accurately
  const branchSectionRegex =
    /(?:^|\n|\s{2,})([A-Z][A-Z\s&]+?ENGINEERING)\s*\[Full Time\]/gi;
  const branchMarkers: Array<{ index: number; branch: BranchCode }> = [];
  let bMatch;
  while ((bMatch = branchSectionRegex.exec(text)) !== null) {
    const bCode = detectBranchFromHeaderText(bMatch[1]);
    if (bCode) branchMarkers.push({ index: bMatch.index, branch: bCode });
  }
  const getSectionBranchAt = (idx: number): BranchCode | null => {
    let found: BranchCode | null = null;
    for (const marker of branchMarkers) {
      if (marker.index <= idx) found = marker.branch;
      else break;
    }
    return found;
  };

  // Anchor strictly on each student register number (any KTU college code) so rows never bleed across adjacent students or skip transfer students
  const regAnchors = Array.from(text.matchAll(/\b(L?[A-Z]{3}[0-9]{2}[A-Z]{2,3}[0-9]{1,4})\b/g));
  const byReg = new Map<
    string,
    {
      registerNumber: string;
      branchCode: StudentBranchCode;
      batchName: string;
      attempts: ResultAttempt[];
      seenAttemptKeys: Set<string>;
    }
  >();

  let sittingCount = 0;
  let skippedNoChangeCount = 0;
  let skippedUnknownGradeCount = 0;
  const skippedUnknownTokens = new Set<string>();

  for (let i = 0; i < regAnchors.length; i++) {
    const anchor = regAnchors[i];
    const regNo = anchor[1].trim().toUpperCase();
    const startIdx = (anchor.index ?? 0) + anchor[0].length;
    const nextAnchorIdx =
      i + 1 < regAnchors.length ? (regAnchors[i + 1].index ?? text.length) : text.length;
    const rawSegment = text.slice(startIdx, nextAnchorIdx);
    const boundedSegment = rawSegment.split(
      /\b(?:Course\s*Code\s+Course|Register\s*No|Controller\s+of\s+Examinations|[A-Z][A-Z\s&]+?ENGINEERING\s*\[Full\s*Time\])/i
    )[0];

    const sectionBranch = getSectionBranchAt(anchor.index ?? 0);
    const detectedBatch = detectBatchFromRegNo(regNo) || 'Unassigned';
    const branchCode: StudentBranchCode = normalizeStoredBranchCode(
      detectBranchFromRegNo(regNo) || sectionBranch || headerBranch,
      regNo
    );

    let studentAttemptType: 'regular' | 'supplementary' = 'supplementary';
    if (isPureRegularExamTitle) {
      studentAttemptType = 'regular';
    } else if (isMixedRegularAndSuppExam && semResult.semesterNumber !== null && examSessionAy) {
      const cohortRegularAy = computeAcademicYearForBatchSem(detectedBatch, semResult.semesterNumber);
      if (cohortRegularAy && academicYearsEqual(cohortRegularAy, examSessionAy)) {
        studentAttemptType = 'regular';
      }
    }

    let ay = '';
    if (studentAttemptType === 'regular') {
      ay =
        computeAcademicYearForBatchSem(detectedBatch, semResult.semesterNumber) ||
        headerAy ||
        sessionAy ||
        'Unassigned';
    } else {
      ay =
        headerAy ||
        sessionAy ||
        computeAcademicYearForBatchSem(detectedBatch, semResult.semesterNumber) ||
        'Unassigned';
    }

    let entry = byReg.get(regNo);
    if (!entry) {
      entry = {
        registerNumber: regNo,
        branchCode,
        batchName: detectedBatch,
        attempts: [],
        seenAttemptKeys: new Set<string>(),
      };
      byReg.set(regNo, entry);
    }

    const gradeMatches = boundedSegment.matchAll(/([A-Z0-9]{5,9})\s*\(\s*([^)]+)\s*\)/g);
    for (const gm of gradeMatches) {
      const courseCode = gm[1].trim().toUpperCase();
      if (!isValidKtuCourseCode(courseCode)) continue;
      const attScheme: KtuScheme =
        explicitResultScheme ||
        inferSchemeFromCourseCode(courseCode) ||
        inferSchemeFromBatchName(detectedBatch) ||
        '2019';
      const rawGrade = gm[2].replace(/\s+/g, ' ').trim();
      const upperGrade = rawGrade.toUpperCase();

      // Revaluation PDFs emit "(No Change)" for unchanged courses; never overwrite existing grades or create bogus rows.
      if (isNonGradeStatusToken(upperGrade)) {
        skippedNoChangeCount++;
        continue;
      }
      if (!isRecognizedKtuGradeToken(upperGrade)) {
        skippedUnknownGradeCount++;
        if (skippedUnknownTokens.size < 8) skippedUnknownTokens.add(rawGrade);
        continue;
      }

      const grade = (
        upperGrade === 'AB' || upperGrade === 'ABSENT'
          ? 'Absent'
          : upperGrade === 'WITHHELD' || upperGrade === 'TBP' || upperGrade === 'TBP*'
          ? 'TBP*'
          : upperGrade
      ) as GradeLetter;
      const schemeInfo = getGradePointsForScheme(grade, attScheme);
      const isPass = schemeInfo.isPass;

      const resolvedAttemptSem: SemesterValue =
        studentAttemptType === 'regular' && semResult.semesterNumber !== null
          ? semResult.semesterNumber
          : 'Unknown';

      const dedupeKey = `${courseCode}|${resolvedAttemptSem}|${studentAttemptType}|${grade}`;
      if (entry.seenAttemptKeys.has(dedupeKey)) continue;
      entry.seenAttemptKeys.add(dedupeKey);

      const semContextLabel =
        typeof resolvedAttemptSem === 'number'
          ? `S${resolvedAttemptSem}`
          : studentAttemptType === 'supplementary'
          ? 'Supp'
          : String(resolvedAttemptSem);

      entry.attempts.push({
        id: 'att_' + Date.now() + '_' + sittingCount + '_' + Math.random().toString(36).substring(2, 6),
        studentId: 's_' + regNo,
        registerNumber: regNo,
        subjectCode: courseCode,
        semester: resolvedAttemptSem,
        scheme: attScheme,
        termContext: `${semContextLabel} (${ay}) - ${attScheme} Scheme`,
        academicYear: ay,
        examMonthYear: examSession,
        attemptType: studentAttemptType,
        grade,
        gradePoint: schemeInfo.points,
        isPass,
        earnedCredits: isPass ? getDefaultKtuCourseCredits(courseCode, attScheme) : 0,
        timestamp: new Date().toISOString(),
      });
      sittingCount++;
    }
  }

  if (skippedNoChangeCount > 0) {
    warnings.push(
      `Skipped ${skippedNoChangeCount} revaluation "No Change" entr${skippedNoChangeCount === 1 ? 'y' : 'ies'} (existing grades preserved).`
    );
  }
  if (skippedUnknownGradeCount > 0) {
    warnings.push(
      `Skipped ${skippedUnknownGradeCount} unrecognized grade token(s): ${Array.from(skippedUnknownTokens).join(', ')}.`
    );
  }

  if (sittingCount === 0) {
    if (skippedNoChangeCount > 0) {
      return {
        fileType: 'university_result',
        recordsParsed: 0,
        recordsSkipped: skippedNoChangeCount + skippedUnknownGradeCount,
        studentsAdded: 0,
        attemptsAdded: 0,
        attemptsUpdated: 0,
        attemptsSkippedDuplicate: skippedNoChangeCount,
        teachersAdded: 0,
        autoLinked: 0,
        matchedExisting: 0,
        queuedForReview: 0,
        duplicateHandled: false,
        message: `No grade changes found in "${fileName}" (${skippedNoChangeCount} "No Change" entries skipped; existing grades preserved).`,
        semester: headerSem,
        semesterSource: semResult.source,
        warnings,
        details: `${skippedNoChangeCount} unchanged revaluation entries skipped`,
      };
    }
    throw new Error(`Parsing completed with 0 result entries found in "${fileName}". Hash not registered.`);
  }

  const subjects: Subject[] = [];
  const subjectByKey = new Map<string, Subject>();
  const parsedStudents = Array.from(byReg.values()).map((item) => {
    item.attempts.forEach((att) => {
      const resolvedTitle =
        extractedTitles.get(att.subjectCode) ||
        KTU_STANDARD_SUBJECT_NAMES[att.subjectCode] ||
        att.subjectCode;
      const subScheme: KtuScheme =
        att.scheme ||
        explicitResultScheme ||
        inferSchemeFromCourseCode(att.subjectCode) ||
        inferSchemeFromBatchName(item.batchName) ||
        '2019';
      const subjMeta = resolveSubjectSemesterAndBranch(att.subjectCode, {
        headerSemester: att.semester,
        currentBranch: item.branchCode,
        scheme: subScheme,
      });
      const key = `${att.subjectCode}|${subjMeta.branchCode}|${subScheme}`;
      const existingSub = subjectByKey.get(key);
      if (!existingSub) {
        const credits = getDefaultKtuCourseCredits(att.subjectCode, subScheme);
        const isLab = /^[A-Z]{1,4}L[0-9]{3}$/.test(att.subjectCode) || /^(?:PH|CY)110$/.test(att.subjectCode);
        const subObj: Subject = {
          id:
            subjMeta.branchCode !== 'UNASSIGNED'
              ? `sub_${att.subjectCode}_${subjMeta.branchCode}_${subScheme}`
              : `sub_${att.subjectCode}_${subScheme}`,
          code: att.subjectCode,
          name: resolvedTitle,
          semester: subjMeta.semester,
          credits,
          scheme: subScheme,
          isLab,
          branchCode: subjMeta.branchCode,
          courseCategory: inferCourseCategory(att.subjectCode, resolvedTitle, isLab, credits, subScheme),
          isNonCredit: isAuditOrNonCreditCourse(att.subjectCode, subScheme, resolvedTitle) || credits === 0,
        };
        subjectByKey.set(key, subObj);
        subjects.push(subObj);
      } else if (existingSub.semester === 'Unknown' && typeof subjMeta.semester === 'number') {
        existingSub.semester = subjMeta.semester;
      }
    });
    return {
      registerNumber: item.registerNumber,
      studentName: '',
      branchCode: item.branchCode,
      batchName: item.batchName,
      semester: headerSem,
      academicYear: headerAy || sessionAy || 'Unassigned',
      examMonthYear: examSession,
      admissionType: (item.registerNumber.startsWith('L') ? 'lateral_entry' : 'regular') as 'regular' | 'lateral_entry',
      attempts: item.attempts,
    };
  });

  const fileMeta: UploadedFile = {
    id: 'f_' + Date.now(),
    fileName,
    fileHash,
    fileType: 'university_result',
    sizeBytes: fileSize,
    recordsParsed: sittingCount,
    status: 'success',
    uploadedAt: new Date().toISOString(),
  };

  const matchOutcome = dbService.ingestPdfResultsWithMatching({
    sourceType: 'university_result',
    subjects,
    parsedStudents,
    file: fileMeta,
    adminUser,
    forceReingest,
  });

  if (matchOutcome.queuedForReview > 0) {
    warnings.push(
      `${matchOutcome.queuedForReview} unknown register number(s) were queued in Data Verification → Match Review instead of creating placeholder students.`
    );
  }
  if (matchOutcome.attemptsSkippedDuplicate > 0 && !matchOutcome.duplicateHandled) {
    warnings.push(
      `${matchOutcome.attemptsSkippedDuplicate} duplicate result attempt(s) already existed and were skipped.`
    );
  }

  return {
    fileType: 'university_result',
    recordsParsed: matchOutcome.duplicateHandled ? 0 : sittingCount,
    recordsSkipped: matchOutcome.attemptsSkippedDuplicate,
    studentsAdded: 0,
    attemptsAdded: matchOutcome.attemptsAdded,
    attemptsUpdated: matchOutcome.attemptsUpdated,
    attemptsSkippedDuplicate: matchOutcome.attemptsSkippedDuplicate,
    teachersAdded: 0,
    autoLinked: matchOutcome.autoLinked,
    matchedExisting: matchOutcome.matchedExisting,
    queuedForReview: matchOutcome.queuedForReview,
    duplicateHandled: matchOutcome.duplicateHandled,
    message: matchOutcome.message,
    semester: headerSem,
    semesterSource: semResult.source,
    warnings,
    details: `${matchOutcome.matchedExisting} existing, ${matchOutcome.queuedForReview} in Match Review`,
  };
}
