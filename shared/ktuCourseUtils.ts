/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BranchCode, CourseCategory, KtuScheme, SemesterValue, StudentBranchCode } from './types';
import {
  COMMON_FIRST_YEAR_SWAPPABLE_CODES,
  KTU_2019_CORE_SUBJECT_NAMES,
  KTU_CANONICAL_CREDITS,
  KTU_CANONICAL_CREDITS_BY_SCHEME,
  KTU_STANDARD_SUBJECT_CATALOG,
  KTU_STANDARD_SUBJECT_NAMES,
  type KtuCourseMeta,
} from './ktuConstants';

export {
  COMMON_FIRST_YEAR_SWAPPABLE_CODES,
  KTU_2019_CORE_SUBJECT_NAMES,
  KTU_CANONICAL_CREDITS,
  KTU_CANONICAL_CREDITS_BY_SCHEME,
  KTU_STANDARD_SUBJECT_CATALOG,
  KTU_STANDARD_SUBJECT_NAMES,
  type KtuCourseMeta,
};

// Supports 2015 (MA101/CS201), 2019 (MAT101/CST201), and 2024 (GYMAT101/PBCST304) schemes
export const KTU_COURSE_CODE_REGEX = /^[A-Z]{2,5}[0-9]{3}$/;

const JUNK_COURSE_PREFIXES = new Set([
  'SUB',
  'PAGE',
  'SEM',
  'SLOT',
  'FIG',
  'COL',
  'ROW',
  'EXAM',
  'YEAR',
  'REG',
  'ADM',
  'KTU',
  'AVG',
  'MIN',
  'MAX',
  'GPA',
  'TOT',
  'BATCH',
]);

export function isValidKtuCourseCode(courseCode: string | undefined | null): boolean {
  const clean = String(courseCode || '').trim().toUpperCase();
  if (!KTU_COURSE_CODE_REGEX.test(clean)) return false;
  const prefixMatch = /^([A-Z]+)[0-9]{3}$/.exec(clean);
  if (prefixMatch && JUNK_COURSE_PREFIXES.has(prefixMatch[1])) return false;
  return true;
}

export function inferSchemeFromCourseCode(courseCode: string | undefined | null): KtuScheme | null {
  const code = String(courseCode || '').trim().toUpperCase();
  if (!code) return null;
  const catalogHit = KTU_STANDARD_SUBJECT_CATALOG[code];
  if (catalogHit?.scheme) return catalogHit.scheme;
  if (/^[A-Z]{4,5}[0-9]{3}$/.test(code)) return '2024';
  if (/^[A-Z]{3}[0-9]{3}$/.test(code)) return '2019';
  if (/^[A-Z]{2}[0-9]{3}$/.test(code)) return '2015';
  return null;
}

export function isAuditOrNonCreditCourse(
  courseCode: string | undefined | null,
  scheme?: KtuScheme | string | null,
  courseName?: string | null
): boolean {
  const code = String(courseCode || '').trim().toUpperCase();
  if (!code) return false;
  const cat = KTU_STANDARD_SUBJECT_CATALOG[code];
  if (cat && (cat.category === 'audit' || cat.category === 'mandatory_non_credit' || cat.credits === 0)) {
    return true;
  }
  if (/^(?:HUN101|HUN102|MCN\d{3}|HS210|MC\d{3}|UCSEM\d{3}|UCHUT209)$/.test(code)) {
    return true;
  }
  const upperName = String(courseName || '').trim().toUpperCase();
  if (upperName && (/\bAUDIT\b/.test(upperName) || /\bNON[\s\-]?CREDIT\b/.test(upperName))) {
    return true;
  }
  if (scheme === '2015' && /^(?:MC|HS210)/.test(code)) return true;
  return false;
}

export function inferCourseCategory(
  courseCode: string | undefined | null,
  courseName?: string | null,
  isLab?: boolean,
  credits?: number,
  scheme?: KtuScheme | string | null
): CourseCategory {
  const code = String(courseCode || '').trim().toUpperCase();
  const catHit = KTU_STANDARD_SUBJECT_CATALOG[code];
  if (catHit?.category) return catHit.category;
  if (isAuditOrNonCreditCourse(code, scheme, courseName) || credits === 0) {
    if (/^MCN|^HUN|^HS210|^UCSEM/.test(code)) return 'mandatory_non_credit';
    return 'audit';
  }
  if (isLab || /^[A-Z]{1,4}L\d{3}$/.test(code) || /^(PH|CY)110$/.test(code)) return 'lab';
  if (/^[A-Z]{1,4}[QP]\d{3}$/.test(code) || /^PE[A-Z]*\d{3}$/.test(code)) {
    return /^[A-Z]{1,4}Q\d{3}$/.test(code) ? 'project_seminar' : 'elective';
  }
  // 2019/2015/2024 program electives & open electives
  if (
    /^[A-Z]{2}(?:T|E)[2-4][6-9]\d$/.test(code) ||
    /^P[EO][A-Z]{2,3}\d{3}$/.test(code) ||
    /\bELECTIVE\b/i.test(String(courseName || ''))
  ) {
    return 'elective';
  }
  return 'core';
}

const ROMAN_SEM_MAP: Record<string, number> = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
  VI: 6,
  VII: 7,
  VIII: 8,
};

export function parseNumericSemester(sem: unknown): number | null {
  if (typeof sem === 'number' && Number.isInteger(sem) && sem >= 1 && sem <= 8) {
    return sem;
  }
  const clean = String(sem ?? '').trim().toUpperCase();
  if (!clean) return null;
  const m = /^(?:SEM(?:ESTER)?[\s\-:]*)?S?0?([1-8])$/.exec(clean);
  if (m) return parseInt(m[1], 10);
  if (clean in ROMAN_SEM_MAP) return ROMAN_SEM_MAP[clean];
  return null;
}

export function getCanonicalKnownCredits(
  courseCode: string | undefined | null,
  scheme?: KtuScheme | string | null
): number | null {
  const code = String(courseCode || '').trim().toUpperCase();
  if (!code) return null;
  const normScheme = scheme === '2015' || scheme === '2019' || scheme === '2024' ? scheme : null;
  if (normScheme && code in KTU_CANONICAL_CREDITS_BY_SCHEME[normScheme]) {
    return KTU_CANONICAL_CREDITS_BY_SCHEME[normScheme][code];
  }
  if (code in KTU_CANONICAL_CREDITS) return KTU_CANONICAL_CREDITS[code];
  if (/^MCN\d{3}$/.test(code) || /^HUN10[12]$/.test(code)) return 0;
  return null;
}

export function getDefaultKtuCourseCredits(
  courseCode: string | undefined | null,
  scheme?: KtuScheme | string | null
): number {
  const code = String(courseCode || '').trim().toUpperCase();
  if (!code) return 4;
  const known = getCanonicalKnownCredits(code, scheme);
  if (known !== null) return known;
  if (isAuditOrNonCreditCourse(code, scheme)) return 0;
  if (/^[A-Z]{2,4}Q\d{3}$/.test(code)) return 2;
  if (/^[A-Z]{1,4}L1\d{2}$/.test(code)) return 1;
  if (/^[A-Z]{1,4}L[2-9]\d{2}$/.test(code) || /^[A-Z]{2}110$/.test(code)) return 2;
  // 2019/2024 electives typically carry 3 credits in S5-S8
  if (/^[A-Z]{2,4}T[34][6-9]\d$/.test(code) || /^P[EO][A-Z]{2,3}\d{3}$/.test(code)) return 3;
  // 2015 S3-S8 standard theory courses often carry 3 or 4 credits; fallback 3 for 2015 electives / upper sems if code digits end in 6x
  if ((scheme === '2015' || /^[A-Z]{2}\d{3}$/.test(code)) && /^[A-Z]{2}[34][6-9]\d$/.test(code)) return 3;
  return 4;
}

export function normalizeAcademicYearFull(ay: string | undefined | null): string {
  const clean = String(ay || '').trim();
  if (!clean || /^unassigned$/i.test(clean) || /^unknown$/i.test(clean)) return 'Unassigned';
  const full = clean.match(/^(20\d{2})\s*[-–\/]\s*(20\d{2})$/);
  if (full) {
    return `${full[1]}-${full[2]}`;
  }
  const short = clean.match(/^(20\d{2})\s*[-–\/]\s*(\d{2})$/);
  if (short) {
    const startCentury = short[1].slice(0, 2);
    return `${short[1]}-${startCentury}${short[2]}`;
  }
  return clean;
}

export function formatAcademicYearShort(ay: string | undefined | null): string {
  const full = normalizeAcademicYearFull(ay);
  const m = full.match(/^(20\d{2})-(\d{2})(\d{2})$/);
  return m ? `${m[1]}-${m[3]}` : full;
}

export function academicYearsEqual(a: string | undefined | null, b: string | undefined | null): boolean {
  const na = normalizeAcademicYearFull(a);
  const nb = normalizeAcademicYearFull(b);
  if (na === 'Unassigned' || nb === 'Unassigned') return false;
  return na === nb;
}

export function computeAcademicYearForBatchSem(
  batchName: string | undefined | null,
  semester: SemesterValue | null | undefined
): string | null {
  if (!batchName || /^unassigned$/i.test(batchName.trim())) return null;
  if (typeof semester !== 'number' || !Number.isInteger(semester) || semester < 1 || semester > 8) {
    return null;
  }
  const m = batchName.trim().match(/^(20\d{2})\s*[-–]/);
  if (!m) return null;
  const admYr = parseInt(m[1], 10);
  if (Number.isNaN(admYr) || admYr < 2000 || admYr > 2099) return null;
  const yrOffset = Math.floor((semester - 1) / 2);
  const ayStart = admYr + yrOffset;
  return `${ayStart}-${ayStart + 1}`;
}

export function deriveAcademicYearFromExamSession(examSession: string | undefined | null): string | null {
  const clean = String(examSession || '').trim();
  if (!clean || /^unknown/i.test(clean)) return null;
  const m = clean.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(20\d{2})\b/i
  );
  if (!m) return null;
  const monthToken = m[1].slice(0, 3).toLowerCase();
  const year = parseInt(m[2], 10);
  const firstHalfMonths = new Set(['jan', 'feb', 'mar', 'apr', 'may', 'jun']);
  if (firstHalfMonths.has(monthToken)) {
    return `${year - 1}-${year}`;
  }
  return `${year}-${year + 1}`;
}

export function inferBranchFromCourseCode(courseCode: string | undefined | null): BranchCode | 'COMMON' | null {
  const code = String(courseCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!code) return null;

  const catalogHit = KTU_STANDARD_SUBJECT_CATALOG[code];
  if (catalogHit) return catalogHit.branchCode;

  if (/^(MA|PH|ES|HU|BE|HS)/.test(code)) return 'COMMON';
  if (/^MC100$/.test(code)) return 'COMMON';
  if (/^CY[TL]?1\d{2}$/.test(code)) return 'COMMON';
  if (/^MCN\d{3}$/.test(code)) return 'COMMON';
  if (/^UC[A-Z]{3}\d{3}$/.test(code)) return 'COMMON';

  if (/^[A-Z]{2}(MAT|PHT|PHL|CYT1|CYL1|EST|ESL|HUN|HUT|MCN|SEM)\d*/.test(code)) {
    if (!/CY[TL][2-9]/.test(code)) return 'COMMON';
  }
  if (/^(?:[A-Z]{2})?(?:CS|CST|CSL|CSD|CSQ|CSR|CSP|CSI)\d/.test(code)) return 'CS';
  if (/^(?:[A-Z]{2})?(?:CE|CET|CEL|CED|CEQ|CER|CEP|CEI)\d/.test(code)) return 'CE';
  if (/^(?:[A-Z]{2})?(?:ME|MET|MEL|MED|MEQ|MER|MEP|MEI)\d/.test(code)) return 'ME';
  if (/^(?:[A-Z]{2})?(?:MC[TLDPQR]|MR[TLDPQR]|MCTR)\d/.test(code)) return 'MC';
  if (/^(?:[A-Z]{2})?(?:AD|AI|ADT|ADL|ADD|ADQ|ADR|ADP)\d/.test(code)) return 'AD';
  if (/^(?:[A-Z]{2})?(?:CY[TLDPQR][2-9]|CC[TLDPQR]?)\d/.test(code)) return 'CY';

  if (code.startsWith('CS')) return 'CS';
  if (code.startsWith('CE')) return 'CE';
  if (code.startsWith('ME')) return 'ME';
  if (code.startsWith('MR') || (code.startsWith('MC') && !code.startsWith('MCN'))) return 'MC';
  if (code.startsWith('AD')) return 'AD';
  if (code.startsWith('CC')) return 'CY';
  if (code.startsWith('CY') && !/^CY[TL]?1/.test(code)) return 'CY';

  return null;
}

export function isSharedCommonCourse(courseCode: string | undefined | null): boolean {
  return inferBranchFromCourseCode(courseCode) === 'COMMON';
}

export function getValidSemesterPairForCourseCode(courseCode: string | undefined | null): [number, number] | null {
  const code = String(courseCode || '').trim().toUpperCase();
  const m = /^[A-Z]{2,5}(\d)(\d{2})$/.exec(code);
  if (!m) return null;
  const yr = parseInt(m[1], 10);
  if (yr === 1) return [1, 2];
  if (yr === 2) return [3, 4];
  if (yr === 3) return [5, 6];
  if (yr === 4) return [7, 8];
  return null;
}

export function isCommonFirstYearSwappableCode(courseCode: string | undefined | null): boolean {
  const code = String(courseCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!code) return false;
  if (COMMON_FIRST_YEAR_SWAPPABLE_CODES.has(code)) return true;
  const m = /^(EST|ESL|PHT|PHL|CYT|CYL|PH|CY|BE)1([0-9]{2})$/.exec(code);
  if (m && m[2].endsWith('0')) return true;
  return false;
}

export function inferSemesterFromKtu2019Pattern(courseCode: string | undefined | null): number | null {
  const code = String(courseCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!code) return null;
  if (isCommonFirstYearSwappableCode(code)) return null;

  const catalogHit = KTU_STANDARD_SUBJECT_CATALOG[code];
  if (catalogHit && catalogHit.semester !== null) return catalogHit.semester;

  const m = /^[A-Z]{2,5}(\d)(\d{2})$/.exec(code);
  if (!m) return null;
  const yr = parseInt(m[1], 10);
  const num = parseInt(m[2], 10);

  if (yr === 1) {
    if (num % 10 === 0) return null;
    return num % 2 === 1 ? 1 : 2;
  }
  if (yr === 2) return num % 2 === 1 ? 3 : 4;
  if (yr === 3) return num % 2 === 1 ? 5 : 6;
  if (yr === 4) return num % 2 === 1 ? 7 : 8;
  return null;
}

export function inferSemesterFromCourseCode(courseCode: string | undefined | null): number | null {
  return inferSemesterFromKtu2019Pattern(courseCode);
}

export function resolveSubjectSemesterAndBranch(
  courseCode: string,
  options: {
    regularModeSemester?: SemesterValue | null;
    currentSemester?: SemesterValue | null;
    headerSemester?: SemesterValue | null;
    allocationSemester?: SemesterValue | null;
    currentBranch?: StudentBranchCode | string | null;
    allocationBranch?: StudentBranchCode | string | null;
    scheme?: KtuScheme | string | null;
  } = {}
): { semester: SemesterValue; branchCode: StudentBranchCode } {
  const code = String(courseCode || '').trim().toUpperCase();
  const inferredBranch = inferBranchFromCourseCode(code);
  const validPair = getValidSemesterPairForCourseCode(code);
  const inferredSem = inferSemesterFromCourseCode(code);

  const isValidSemForCode = (sem: SemesterValue | null | undefined): sem is number => {
    const parsed = parseNumericSemester(sem);
    if (parsed === null) return false;
    if (!validPair) return true;
    return parsed === validPair[0] || parsed === validPair[1];
  };

  let resolvedSem: SemesterValue = 'Unknown';
  const regMode = parseNumericSemester(options.regularModeSemester);
  const allocSem = parseNumericSemester(options.allocationSemester);
  const headerSem = parseNumericSemester(options.headerSemester);
  const curSem = parseNumericSemester(options.currentSemester);

  if (regMode !== null && isValidSemForCode(regMode)) {
    resolvedSem = regMode;
  } else if (allocSem !== null && isValidSemForCode(allocSem)) {
    resolvedSem = allocSem;
  } else if (headerSem !== null && isValidSemForCode(headerSem)) {
    resolvedSem = headerSem;
  } else if (curSem !== null && isValidSemForCode(curSem)) {
    resolvedSem = curSem;
  } else if (inferredSem !== null) {
    resolvedSem = inferredSem;
  } else if (curSem !== null && !validPair) {
    resolvedSem = curSem;
  }

  let resolvedBranch: StudentBranchCode = 'UNASSIGNED';
  if (inferredBranch && inferredBranch !== 'COMMON') {
    resolvedBranch = inferredBranch;
  } else {
    const candidates = [options.allocationBranch, options.currentBranch];
    for (const cand of candidates) {
      const upper = String(cand || '').trim().toUpperCase();
      if (upper && upper !== 'UNASSIGNED' && upper !== 'COMMON') {
        resolvedBranch = (upper === 'CC' ? 'CY' : upper) as StudentBranchCode;
        break;
      }
    }
  }

  return { semester: resolvedSem, branchCode: resolvedBranch };
}

const STRONG_GRADE_TOKENS = new Set(['FE', 'F', 'LP', 'AB', 'ABSENT', 'TBP*', 'A+', 'B+', 'C+']);
const ALL_GRADE_TOKENS = new Set([
  'O', 'S', 'A+', 'A', 'B+', 'B', 'C+', 'C', 'D', 'P', 'LP', 'FE', 'F', 'AB', 'ABSENT', 'TBP*',
]);
const NON_GRADE_STATUS_TOKENS = new Set([
  'NO CHANGE',
  'NO-CHANGE',
  'NOCHANGE',
  'UNCHANGED',
  'NOT CHANGED',
  'N/C',
  'NC',
]);
const RECOGNIZED_KTU_GRADE_TOKENS = new Set([
  'O', 'S', 'A+', 'A', 'B+', 'B', 'C+', 'C', 'D', 'P', 'LP', 'F', 'FE', 'AB', 'ABSENT', 'TBP', 'TBP*', 'WITHHELD',
]);
const PASSING_SINGLE_CHAR_GRADES = new Set(['O', 'S', 'A', 'B', 'C', 'D', 'P']);

export function isNonGradeStatusToken(raw: string | undefined | null): boolean {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (!clean) return true;
  if (NON_GRADE_STATUS_TOKENS.has(clean)) return true;
  return /\bNO[\s\-]*CHANGE\b|\bUNCHANGED\b/.test(clean);
}

export function isRecognizedKtuGradeToken(raw: string | undefined | null): boolean {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (!clean) return false;
  return RECOGNIZED_KTU_GRADE_TOKENS.has(clean);
}

export function stripTrailingGradesFromStudentName(rawName: string | undefined | null): string {
  const collapsed = String(rawName || '').replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  if (/^Student\s*\(/i.test(collapsed)) return collapsed;

  const tokens = collapsed.split(' ');
  if (tokens.length <= 1) return collapsed;

  let tailStart = tokens.length;
  for (let i = tokens.length - 1; i >= 1; i--) {
    const cleanTok = tokens[i].replace(/[,;]+$/g, '').toUpperCase();
    if (ALL_GRADE_TOKENS.has(cleanTok) || cleanTok === '-' || cleanTok === '--' || cleanTok === '...') {
      tailStart = i;
    } else {
      break;
    }
  }

  if (tailStart >= tokens.length) return collapsed;

  const candidateTail = tokens.slice(tailStart).map((t) => t.replace(/[,;]+$/g, '').toUpperCase());
  const nonDashCount = candidateTail.filter((t) => t !== '-' && t !== '--' && t !== '...').length;

  const hasUnmistakable = candidateTail.some((t) => t !== 'F' && STRONG_GRADE_TOKENS.has(t));
  const hasMultipleWithF = nonDashCount >= 2 && candidateTail.includes('F');
  if (!hasUnmistakable && !hasMultipleWithF) {
    return collapsed;
  }

  let cut = tailStart;
  if (
    cut >= 2 &&
    tokens[cut - 1].replace(/\./g, '').length === 1 &&
    PASSING_SINGLE_CHAR_GRADES.has(candidateTail[0])
  ) {
    cut += 1;
  } else if (
    cut >= 1 &&
    tokens[cut - 1].replace(/\./g, '').length >= 2 &&
    candidateTail.length >= 3 &&
    PASSING_SINGLE_CHAR_GRADES.has(candidateTail[0]) &&
    PASSING_SINGLE_CHAR_GRADES.has(candidateTail[1]) &&
    STRONG_GRADE_TOKENS.has(candidateTail[2])
  ) {
    cut += 2;
  }

  const finalTail = tokens.slice(cut).map((t) => t.replace(/[,;]+$/g, '').toUpperCase());
  if (finalTail.length === 0) return collapsed;
  const finalHasStrong = finalTail.some((t) => STRONG_GRADE_TOKENS.has(t));
  if (!finalHasStrong) return collapsed;

  const cleaned = tokens.slice(0, cut).join(' ').replace(/[\s\-:]+$/, '').trim();
  return cleaned || collapsed;
}
