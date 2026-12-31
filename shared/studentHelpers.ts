/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AdminTableName,
  Batch,
  BranchCode,
  GradeLetter,
  KtuScheme,
  LiveSemesterStanding,
  LiveStudentStanding,
  ResultAttempt,
  SemesterValue,
  Student,
  StudentBranchCode,
  StudentPreviewRow,
  Subject,
} from './types';
import {
  KTU_SCHEMES_BY_ID,
  KTU_SCHEME_2019,
  inferSchemeFromAdmissionYear,
} from './ktuConstants';
import {
  getCanonicalKnownCredits,
  getDefaultKtuCourseCredits,
  inferSchemeFromCourseCode,
  isAuditOrNonCreditCourse,
  parseNumericSemester,
} from './ktuCourseUtils';

export function mapBranchToken(token: string | undefined | null): BranchCode | null {
  const clean = String(token || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!clean) return null;
  if (clean === 'AD' || clean === 'AIDS' || clean === 'AIANDDS') return 'AD';
  if (clean === 'CE' || clean === 'CIVIL') return 'CE';
  if (clean === 'CS' || clean === 'CSE' || clean === 'CSEA' || clean === 'CSEB') return 'CS';
  if (clean === 'CY' || clean === 'CC' || clean === 'CYBER' || clean === 'CSCY') return 'CY';
  if (clean === 'MC' || clean === 'MCTR' || clean === 'MECHATRONICS' || clean === 'MT') return 'MC';
  if (clean === 'ME' || clean === 'MECH' || clean === 'MECHANICAL') return 'ME';
  return null;
}

export type StudentEntryCategory = 'regular' | 'lateral_entry' | 'college_transfer' | 'pending';

/**
 * Classifies a student strictly by their KTU register number prefix:
 * - Starts with "NIE"      -> 'regular' (started from S1, included in all semesters)
 * - Starts with "LNIE"     -> 'lateral_entry' (included from S3 onward)
 * - Starts with "PENDING-" -> 'pending' (unassigned placeholder)
 * - Any other KTU register number -> 'college_transfer' (included from enrolled semester onward)
 */
export function classifyStudentByRegisterNumber(regNo: string | undefined | null): StudentEntryCategory {
  const clean = String(regNo || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!clean || /^PENDING-/i.test(clean)) return 'pending';
  if (clean.startsWith('LNIE')) return 'lateral_entry';
  if (clean.startsWith('NIE')) return 'regular';
  if (/^(L)?([A-Z]{2,6})(\d{2})([A-Z]{2,3})(\d{1,4})$/.test(clean)) return 'college_transfer';
  return 'pending';
}

export function isCollegeTransferRegisterNumber(regNo: string | undefined | null): boolean {
  return classifyStudentByRegisterNumber(regNo) === 'college_transfer';
}

export function isCollegeTransferStudent(
  student: Pick<Partial<Student>, 'registerNumber' | 'isCollegeTransfer'>
): boolean {
  const category = classifyStudentByRegisterNumber(student.registerNumber);
  if (category === 'regular' || category === 'lateral_entry') return false;
  if (category === 'college_transfer') return true;
  return Boolean(student.isCollegeTransfer);
}

/**
 * Returns normalized admissionType, isCollegeTransfer, and lateralJoinSemester
 * derived from the student's register number prefix rule while preserving an
 * explicit enrolled semester (2..8) for college-transfer students.
 */
export function getNormalizedClassificationFields(
  regNo: string | undefined | null,
  current?: Pick<Partial<Student>, 'admissionType' | 'lateralJoinSemester' | 'isCollegeTransfer'>
): {
  admissionType: 'regular' | 'lateral_entry';
  isCollegeTransfer: boolean | undefined;
  lateralJoinSemester: number | undefined;
} {
  const category = classifyStudentByRegisterNumber(regNo);
  if (category === 'regular') {
    return {
      admissionType: 'regular',
      isCollegeTransfer: undefined,
      lateralJoinSemester: 1,
    };
  }
  if (category === 'lateral_entry') {
    return {
      admissionType: 'lateral_entry',
      isCollegeTransfer: undefined,
      lateralJoinSemester: 3,
    };
  }
  if (category === 'college_transfer') {
    const clean = String(regNo || '').trim().toUpperCase().replace(/\s+/g, '');
    const isLatTransfer = clean.startsWith('L');
    const explicitEnrolledSem =
      typeof current?.lateralJoinSemester === 'number' &&
      Number.isInteger(current.lateralJoinSemester) &&
      current.lateralJoinSemester >= 2 &&
      current.lateralJoinSemester <= 8
        ? current.lateralJoinSemester
        : undefined;
    return {
      admissionType: isLatTransfer ? 'lateral_entry' : (current?.admissionType || 'regular'),
      isCollegeTransfer: true,
      lateralJoinSemester: explicitEnrolledSem,
    };
  }
  return {
    admissionType: current?.admissionType === 'lateral_entry' ? 'lateral_entry' : 'regular',
    isCollegeTransfer: current?.isCollegeTransfer || undefined,
    lateralJoinSemester: current?.lateralJoinSemester,
  };
}

export function detectBranchFromRegNo(regNo: string | undefined | null): BranchCode | null {
  const clean = String(regNo || '').trim().toUpperCase().replace(/\s+/g, '');
  const match = /^L?[A-Z]{2,6}\d{2}(AD|CE|CS|CY|CC|MC|ME)\d{1,4}$/.exec(clean);
  if (!match) return null;
  return mapBranchToken(match[1]);
}

export function normalizeStoredBranchCode(
  rawBranch: string | undefined | null,
  regNo?: string | null
): StudentBranchCode {
  const fromReg = detectBranchFromRegNo(regNo);
  const rawUpper = String(rawBranch || '').trim().toUpperCase();
  const mappedRaw = mapBranchToken(rawUpper);
  if (mappedRaw === 'CY' || rawUpper === 'CC') return 'CY';
  if (fromReg === 'CY' && (!rawUpper || rawUpper === 'UNASSIGNED' || rawUpper === 'CC' || rawUpper === 'CY')) {
    return 'CY';
  }
  if (!rawUpper || rawUpper === 'UNASSIGNED') {
    return fromReg || 'UNASSIGNED';
  }
  return mappedRaw || (rawUpper as StudentBranchCode);
}

export function detectBatchFromRegNo(regNo: string | undefined | null): string | null {
  const clean = String(regNo || '').trim().toUpperCase().replace(/\s+/g, '');
  const match = /^L?[A-Z]{2,6}(\d{2})[A-Z]{2,3}\d{1,4}$/.exec(clean);
  if (!match) return null;
  const yy = parseInt(match[1], 10);
  if (Number.isNaN(yy) || yy < 10 || yy > 40) return null;
  return `20${yy}-20${yy + 4}`;
}

export function normalizeFullBatchName(batchName: string | undefined | null): string {
  const trimmed = String(batchName || '').trim();
  if (!trimmed || /^unassigned$/i.test(trimmed)) return 'Unassigned';
  const match = trimmed.match(/(20\d{2})\s*[-–\/]\s*(?:(20\d{2})|(\d{2}))\b/);
  if (match) {
    const y1 = match[1];
    const y2 = match[2] ? match[2] : `${y1.slice(0, 2)}${match[3]}`;
    return `${y1}-${y2}`;
  }
  return trimmed;
}

export function normalizeKtuScheme(raw: unknown, fallback: KtuScheme = '2019'): KtuScheme {
  const s = String(raw ?? '').trim();
  if (s === '2015' || s === '2019' || s === '2024') return s;
  return fallback;
}

export function inferSchemeFromBatchName(batchName: string | undefined | null): KtuScheme | null {
  const norm = normalizeFullBatchName(batchName);
  const m = /^(20\d{2})-20\d{2}$/.exec(norm);
  if (!m) return null;
  return inferSchemeFromAdmissionYear(parseInt(m[1], 10));
}

export function resolveEffectiveStudentScheme(
  student: Pick<Partial<Student>, 'scheme' | 'batchName' | 'registerNumber'>,
  batches: Batch[] = []
): KtuScheme {
  if (student.scheme === '2015' || student.scheme === '2019' || student.scheme === '2024') {
    return student.scheme;
  }
  const batchName = normalizeFullBatchName(student.batchName);
  const batch = batchName && batchName !== 'Unassigned'
    ? batches.find((b) => normalizeFullBatchName(b.name) === batchName)
    : undefined;
  if (batch?.regulationScheme) return normalizeKtuScheme(batch.regulationScheme);
  const fromBatch = inferSchemeFromBatchName(batchName);
  if (fromBatch) return fromBatch;
  const regBatch = detectBatchFromRegNo(student.registerNumber);
  const fromReg = inferSchemeFromBatchName(regBatch);
  return fromReg || '2019';
}

export function getStudentEffectiveJoinSemester(
  student: Pick<Partial<Student>, 'admissionType' | 'registerNumber' | 'lateralJoinSemester' | 'isCollegeTransfer'>
): number {
  const category = classifyStudentByRegisterNumber(student.registerNumber);
  // NIE regular students always start from S1; LNIE lateral entry students always start from S3
  if (category === 'regular') {
    return 1;
  }
  if (category === 'lateral_entry') {
    return 3;
  }
  if (
    typeof student.lateralJoinSemester === 'number' &&
    Number.isInteger(student.lateralJoinSemester) &&
    student.lateralJoinSemester >= 1 &&
    student.lateralJoinSemester <= 8
  ) {
    return student.lateralJoinSemester;
  }
  if (category === 'college_transfer' || student.isCollegeTransfer) {
    return /^L/i.test(String(student.registerNumber || '').trim()) ? 3 : 1;
  }
  const isLat = student.admissionType === 'lateral_entry' || /^L/i.test(String(student.registerNumber || '').trim());
  return isLat ? 3 : 1;
}

export function normalizeStudentPriorRegisterNumbers(
  priorRegs: unknown,
  activeRegNo?: string | null
): string[] {
  const activeUpper = String(activeRegNo || '').trim().toUpperCase().replace(/\s+/g, '');
  const list = Array.isArray(priorRegs)
    ? priorRegs
    : typeof priorRegs === 'string'
      ? priorRegs.split(/[,;\n]+/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const clean = String(item || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!clean || clean === activeUpper || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function studentMatchesRegisterNumber(
  student: Pick<Student, 'registerNumber' | 'priorRegisterNumbers'>,
  regNo: string | undefined | null
): boolean {
  const target = String(regNo || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!target) return false;
  if (String(student.registerNumber || '').trim().toUpperCase().replace(/\s+/g, '') === target) {
    return true;
  }
  return Array.isArray(student.priorRegisterNumbers) &&
    student.priorRegisterNumbers.some((p) => String(p || '').trim().toUpperCase().replace(/\s+/g, '') === target);
}

export function normalizeDivisionForBranch(
  rawDivision: string | undefined | null,
  branchCode?: string | null
): string | undefined {
  const clean = String(rawDivision || '').replace(/\s+/g, ' ').trim();
  if (!clean) return undefined;
  const branchUpper = String(branchCode || '').trim().toUpperCase();
  if (branchUpper === 'CS' || /\b(?:A|B)\s*BATCH\b/i.test(clean)) {
    const m = clean.match(/\b([AB])(?:\s*BATCH)?\b/i) || clean.match(/^(?:CS\s*[-\/]?\s*)?([AB])$/i);
    if (m) return `${m[1].toUpperCase()} Batch`;
  }
  if (/^[AB]$/i.test(clean)) {
    return branchUpper === 'CS' ? `${clean.toUpperCase()} Batch` : clean.toUpperCase();
  }
  return clean;
}

export function findScopedSubject(
  subjects: Subject[],
  courseCode: string,
  scope: {
    scheme?: KtuScheme | string | null;
    semester?: SemesterValue | null;
    branchCode?: StudentBranchCode | string | null;
  } = {}
): Subject | undefined {
  const code = String(courseCode || '').trim().toUpperCase();
  if (!code) return undefined;
  const matching = subjects.filter((s) => String(s.code || '').trim().toUpperCase() === code);
  if (matching.length === 0) return undefined;
  if (matching.length === 1) return matching[0];

  const targetScheme =
    scope.scheme === '2015' || scope.scheme === '2019' || scope.scheme === '2024'
      ? scope.scheme
      : null;
  const targetSem = parseNumericSemester(scope.semester);
  const targetBranch =
    scope.branchCode && scope.branchCode !== 'UNASSIGNED' && scope.branchCode !== 'COMMON'
      ? String(scope.branchCode).trim().toUpperCase()
      : null;

  let best: Subject | undefined;
  let bestScore = -1;
  for (const s of matching) {
    let score = 0;
    const sSem = parseNumericSemester(s.semester);
    const sBranch = String(s.branchCode || '').trim().toUpperCase();
    if (targetScheme && s.scheme === targetScheme) score += 8;
    else if (targetScheme && s.scheme && s.scheme !== targetScheme) score -= 4;
    if (targetSem !== null && sSem === targetSem) score += 4;
    else if (targetSem !== null && sSem !== null && sSem !== targetSem) score -= 2;
    if (targetBranch && sBranch === targetBranch) score += 3;
    else if (sBranch === 'COMMON') score += 1;
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best || matching[0];
}

export function getEffectiveSubjectCredits(
  subject: Pick<Partial<Subject>, 'credits' | 'courseCategory' | 'isNonCredit' | 'name'> | undefined,
  courseCode: string,
  scheme?: KtuScheme | string | null
): number {
  const code = String(courseCode || '').trim().toUpperCase();
  if (
    subject?.isNonCredit ||
    subject?.courseCategory === 'audit' ||
    subject?.courseCategory === 'mandatory_non_credit' ||
    isAuditOrNonCreditCourse(code, scheme, subject?.name)
  ) {
    return 0;
  }
  const canonical = getCanonicalKnownCredits(code, scheme);
  if (canonical === 0) return 0;
  if (subject && typeof subject.credits === 'number' && Number.isFinite(subject.credits) && subject.credits >= 0) {
    return subject.credits;
  }
  return canonical !== null ? canonical : getDefaultKtuCourseCredits(code, scheme);
}

export interface ParsedIdentifierMeta {
  branchCode: BranchCode | null;
  yearShort: string | null;
  batchName: string | null;
  seqNum: number | null;
  isLateral: boolean;
  directRegNo?: string;
}

export function parseRegisterNumberMeta(regNo: string | undefined | null): ParsedIdentifierMeta | null {
  const clean = String(regNo || '').trim().toUpperCase().replace(/\s+/g, '');
  const m = /^(L)?[A-Z]{2,6}(\d{2})([A-Z]{2,3})(\d{1,4})$/.exec(clean);
  if (!m) return null;
  const yy = parseInt(m[2], 10);
  return {
    branchCode: mapBranchToken(m[3]),
    yearShort: m[2],
    batchName: Number.isNaN(yy) ? null : `20${yy}-20${yy + 4}`,
    seqNum: parseInt(m[4], 10),
    isLateral: Boolean(m[1]),
    directRegNo: clean,
  };
}

export function parseAdmissionNumberMeta(admNo: string | undefined | null): ParsedIdentifierMeta | null {
  const raw = String(admNo || '').trim();
  if (!raw) return null;
  const upper = raw.toUpperCase();

  const slashMatch1 = upper.match(/^(?:[A-Z]+)[\/\-](\d{2})[\/\-](\d{1,4})[\/\-]([A-Z]{2,6})$/);
  if (slashMatch1) {
    const yy = parseInt(slashMatch1[1], 10);
    return {
      branchCode: mapBranchToken(slashMatch1[3]),
      yearShort: slashMatch1[1],
      batchName: !Number.isNaN(yy) && yy >= 10 && yy <= 40 ? `20${yy}-20${yy + 4}` : null,
      seqNum: parseInt(slashMatch1[2], 10),
      isLateral: false,
    };
  }

  const slashMatch2 = upper.match(/^(?:[A-Z]+)[\/\-](\d{2})[\/\-]([A-Z]{2,6})[\/\-](\d{1,4})$/);
  if (slashMatch2) {
    const yy = parseInt(slashMatch2[1], 10);
    return {
      branchCode: mapBranchToken(slashMatch2[2]),
      yearShort: slashMatch2[1],
      batchName: !Number.isNaN(yy) && yy >= 10 && yy <= 40 ? `20${yy}-20${yy + 4}` : null,
      seqNum: parseInt(slashMatch2[3], 10),
      isLateral: false,
    };
  }

  const compact = upper.replace(/[\s\-_\/]+/g, '');

  const nieMatch = /^(L)?NIE(\d{2})([A-Z]{2,6})(\d{1,4})$/.exec(compact);
  if (nieMatch) {
    const yy = parseInt(nieMatch[2], 10);
    const branchCode = mapBranchToken(nieMatch[3]);
    return {
      branchCode,
      yearShort: nieMatch[2],
      batchName: !Number.isNaN(yy) && yy >= 10 && yy <= 40 ? `20${yy}-20${yy + 4}` : null,
      seqNum: parseInt(nieMatch[4], 10),
      isLateral: Boolean(nieMatch[1]),
      directRegNo: branchCode ? `${nieMatch[1] || ''}NIE${nieMatch[2]}${branchCode}${nieMatch[4].padStart(3, '0')}` : undefined,
    };
  }

  const shortRoll = /^(\d{2})(L)?([A-Z]{2,6})(\d{1,4})$/.exec(compact);
  if (shortRoll) {
    const yy = parseInt(shortRoll[1], 10);
    const branchCode = mapBranchToken(shortRoll[3]);
    if (branchCode) {
      return {
        branchCode,
        yearShort: shortRoll[1],
        batchName: !Number.isNaN(yy) && yy >= 10 && yy <= 40 ? `20${yy}-20${yy + 4}` : null,
        seqNum: parseInt(shortRoll[4], 10),
        isLateral: Boolean(shortRoll[2]),
      };
    }
  }

  return null;
}

export function cleanCorruptedFacultyName(rawName: string | undefined | null): string {
  let s = String(rawName || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';

  const qpMatch = s.match(/^.*\bQP\s*Setter\b[\s:\-\|]*/i);
  if (qpMatch) {
    s = s.slice(qpMatch[0].length).trim();
  } else {
    if (/\bName\s+of\s+Faculty\b/i.test(s)) {
      s = s.replace(/^.*\bName\s+of\s+Faculty\b[\s:\-\|]*/i, '').trim();
    } else if (/^.*\b(?:Course\s*Name|Course\s*Code)\b.*\bMain\s*Faculty\b/i.test(s) || /^\s*\bMain\s*Faculty\b/i.test(s)) {
      s = s.replace(/^.*\bMain\s*Faculty\b[\s:\-\|]*/i, '').trim();
    } else if (/^\s*\b(?:Course\s*Name|Course\s*Code|Name\s+and\s+Year\s+of\s+Batch|Contact\s*Number|Email)\b/i.test(s)) {
      s = s
        .replace(/^\s*(?:\b(?:Course\s*Name|Course\s*Code|Name\s+of\s+Faculty|Contact\s*Number|Email|Name\s+and\s+Year\s+of\s+Batch|Main\s*Faculty)\b[\s:\-\|]*)+/i, '')
        .trim();
    }
  }

  s = s
    .replace(/^(?:Yes|No)\s+/i, '')
    .replace(
      /\s+\b(?:Course\s*Name|Course\s*Code|Name\s+of\s+Faculty|Contact\s*Number|Email|Name\s+and\s+Year\s+of\s+Batch|Main\s*Faculty|QP\s*Setter|Page\s*No|Slot)\b.*$/i,
      ''
    )
    .replace(/\s*\(KTU-F[0-9]+\).*$/i, '')
    .replace(/\s+[A-Za-z0-9._-]+@[A-Za-z0-9._-]+\.[A-Za-z0-9._-]+.*$/i, '')
    .replace(/\s+\b\d{10}\b.*$/i, '')
    .replace(/\b(?:Course\s*Name|Course\s*Code|Name\s+of\s+Faculty|Contact\s*Number|Email|Name\s+and\s+Year\s+of\s+Batch|Main\s*Faculty|QP\s*Setter)\b/gi, ' ')
    .replace(/^[\s:\-\|]+|[\s:\-\|]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return s;
}

export function isCorruptedTeacherName(name: string | undefined | null): boolean {
  const raw = String(name || '').replace(/\s+/g, ' ').trim();
  if (!raw) return false;
  if (
    /\b(?:QP\s*Setter|Course\s*Name|Course\s*Code|Name\s+of\s+Faculty|Contact\s*Number|Email|Name\s+and\s+Year\s+of\s+Batch|Main\s*Faculty)\b/i.test(
      raw
    )
  ) {
    return true;
  }
  if (/\(KTU-F[0-9]+\)/i.test(raw)) return true;
  if (/[A-Za-z0-9._-]+@[A-Za-z0-9._-]+\.[A-Za-z0-9._-]+/.test(raw)) return true;
  if (/\b\d{10}\b/.test(raw)) return true;
  const cleaned = cleanCorruptedFacultyName(raw);
  return Boolean(cleaned && cleaned !== raw);
}

export function cleanCourseNameNoise(rawName: string | undefined | null, fallbackCode: string): string {
  let s = String(rawName || '').replace(/\s+/g, ' ').trim();
  if (!s) return fallbackCode;
  s = s
    .replace(/\s*\b(?:Name\s+of\s+Faculty|Contact\s*Number|Email|Name\s+and\s+Year\s+of\s+Batch|Main\s*Faculty|QP\s*Setter|Page\s*No|Slot\s+[A-Z0-9]+)\b.*$/i, '')
    .replace(/^Course\s*Name\s*[:\-]?\s*/i, '')
    .replace(/^[\s:\-\|]+|[\s:\-\|]+$/g, '')
    .trim();
  return s || fallbackCode;
}

export function normalizePersonName(name: string | undefined | null): string {
  return String(name || '')
    .toLowerCase()
    .replace(/\./g, ' ')
    .replace(/,/g, ' ')
    .replace(/\b(mr|mrs|ms|miss|dr|prof|professor|shri|smt|sri|kumari)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) dp[j] = prev;
      else dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = temp;
    }
  }
  return dp[n];
}

function checkPrefixNameMatch(normA: string, normB: string): { matched: boolean; score: number } {
  if (!normA || !normB || normA === normB) return { matched: false, score: 0 };
  const tA = normA.split(' ').filter(Boolean);
  const tB = normB.split(' ').filter(Boolean);
  if (tA.length === 0 || tB.length === 0) return { matched: false, score: 0 };

  const shorter = tA.length <= tB.length ? tA : tB;
  const longer = tA.length <= tB.length ? tB : tA;

  if (shorter.length < longer.length) {
    const allPrefixTokensMatch = shorter.every((tok, idx) => tok === longer[idx]);
    if (allPrefixTokensMatch && (shorter[0].length >= 4 || shorter.length >= 2)) {
      const restAreInitials = longer.slice(shorter.length).every((tok) => tok.length <= 2);
      return { matched: true, score: restAreInitials ? 0.92 : 0.85 };
    }
  }

  const compactA = tA.join('');
  const compactB = tB.join('');
  const minCompact = compactA.length <= compactB.length ? compactA : compactB;
  const maxCompact = compactA.length <= compactB.length ? compactB : compactA;
  if (minCompact.length >= 5 && maxCompact.startsWith(minCompact) && maxCompact.length - minCompact.length <= 4) {
    return { matched: true, score: 0.90 };
  }

  return { matched: false, score: 0 };
}

export function computeNameSimilarity(rawA: string, rawB: string): number {
  const a = normalizePersonName(rawA);
  const b = normalizePersonName(rawB);
  if (!a || !b) return 0;
  if (a === b) return 1.0;

  const compactA = a.replace(/\s+/g, '');
  const compactB = b.replace(/\s+/g, '');
  if (compactA === compactB) return 0.98;

  const prefixCheck = checkPrefixNameMatch(a, b);
  const tokensA = a.split(' ').filter(Boolean);
  const tokensB = b.split(' ').filter(Boolean);

  const wordsA = tokensA.filter((t) => t.length >= 3);
  const wordsB = tokensB.filter((t) => t.length >= 3);
  let coreFuzzyScore = 0;
  if (wordsA.length > 0 && wordsB.length > 0) {
    const minWords = wordsA.length <= wordsB.length ? wordsA : wordsB;
    const maxWords = wordsA.length <= wordsB.length ? wordsB : wordsA;
    let sumBest = 0;
    minWords.forEach((w1) => {
      let best = 0;
      maxWords.forEach((w2) => {
        const ml = Math.max(w1.length, w2.length);
        const sim = ml > 0 ? 1 - levenshteinDistance(w1, w2) / ml : 0;
        if (sim > best) best = sim;
      });
      sumBest += best;
    });
    const avgBest = sumBest / minWords.length;
    const unmatchedLongWords = maxWords.length - minWords.length;
    const penalty = unmatchedLongWords * 0.22;

    const initA = tokensA.filter((t) => t.length <= 2);
    const initB = tokensB.filter((t) => t.length <= 2);
    const initBonus =
      initA.length > 0 && initB.length > 0 && initA.some((x) => initB.includes(x)) ? 0.04 : 0;

    coreFuzzyScore = Math.max(0, Math.min(0.95, avgBest - penalty + initBonus));
  }

  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let overlap = 0;
  setA.forEach((t) => {
    if (setB.has(t)) overlap++;
  });
  const unionSize = new Set([...tokensA, ...tokensB]).size;
  const jaccard = unionSize > 0 ? overlap / unionSize : 0;

  const maxLen = Math.max(compactA.length, compactB.length);
  const levSim = maxLen > 0 ? 1 - levenshteinDistance(compactA, compactB) / maxLen : 0;

  const longestA = tokensA.reduce((x, y) => (y.length > x.length ? y : x), '');
  const longestB = tokensB.reduce((x, y) => (y.length > x.length ? y : x), '');
  const primaryMatch = longestA.length >= 3 && longestA === longestB ? 0.2 : 0;

  const baseScore = Math.min(
    0.97,
    Math.max(jaccard * 0.65 + levSim * 0.35, levSim) + primaryMatch * 0.5
  );

  return Number(Math.max(prefixCheck.score, coreFuzzyScore, baseScore).toFixed(3));
}

export interface StudentMatchEvaluation {
  matched: boolean;
  score: number;
  confidencePct: number;
  matchType: 'exact_name' | 'number_and_name' | 'prefix_name' | 'fuzzy_name' | 'number_only' | 'branch_only';
  reason: string;
  warning?: string;
}

export function isPlaceholderStudentName(name: string | undefined | null): boolean {
  const trimmed = String(name || '').trim();
  if (!trimmed) return false;
  return (
    /^Student\s*(?:\(|L?NIE\d)/i.test(trimmed) ||
    /^L?NIE\d{2}[A-Z]{2,3}\d{1,4}$/i.test(trimmed.replace(/\s+/g, ''))
  );
}

export function formatReportStudentName(student: { name?: string | null; registerNumber: string }): string {
  const clean = String(student.name || '').trim();
  if (!clean || isPlaceholderStudentName(clean)) {
    return student.registerNumber;
  }
  return clean;
}

export function evaluateExcelToPdfStudentMatch(
  excelStudent: { name: string; admissionNumber?: string; branchCode: StudentBranchCode; batchName: string },
  pdfCandidate: { registerNumber: string; name: string; branchCode: StudentBranchCode; batchName: string }
): StudentMatchEvaluation {
  const regUpper = String(pdfCandidate.registerNumber || '').trim().toUpperCase();
  const regMeta = parseRegisterNumberMeta(regUpper);
  const admMeta = parseAdmissionNumberMeta(excelStudent.admissionNumber);

  const excelBranch =
    excelStudent.branchCode !== 'UNASSIGNED'
      ? excelStudent.branchCode
      : admMeta?.branchCode || 'UNASSIGNED';
  const pdfBranch =
    pdfCandidate.branchCode !== 'UNASSIGNED'
      ? pdfCandidate.branchCode
      : regMeta?.branchCode || 'UNASSIGNED';

  if (excelBranch !== 'UNASSIGNED' && pdfBranch !== 'UNASSIGNED' && excelBranch !== pdfBranch) {
    return { matched: false, score: 0, confidencePct: 0, matchType: 'branch_only', reason: 'Branch mismatch' };
  }

  const excelBatchNorm = normalizeFullBatchName(excelStudent.batchName);
  const pdfBatchNorm = normalizeFullBatchName(pdfCandidate.batchName);
  const batchCompatible =
    excelBatchNorm === 'Unassigned' ||
    pdfBatchNorm === 'Unassigned' ||
    excelBatchNorm === pdfBatchNorm;

  const admYy = admMeta?.yearShort ? parseInt(admMeta.yearShort, 10) : NaN;
  const regYy = regMeta?.yearShort ? parseInt(regMeta.yearShort, 10) : NaN;
  const lateralYearMatch =
    Boolean(admMeta?.isLateral && regMeta?.isLateral) &&
    !Number.isNaN(admYy) &&
    !Number.isNaN(regYy) &&
    (admYy === regYy || admYy === regYy + 1);

  const seqMatch = Boolean(
    admMeta?.branchCode &&
      regMeta?.branchCode &&
      admMeta.branchCode === regMeta.branchCode &&
      admMeta.seqNum !== null &&
      regMeta.seqNum !== null &&
      admMeta.seqNum === regMeta.seqNum &&
      (!admMeta.yearShort || !regMeta.yearShort || admMeta.yearShort === regMeta.yearShort || lateralYearMatch) &&
      admMeta.isLateral === regMeta.isLateral
  );

  const hasRealPdfName = Boolean(pdfCandidate.name) && !isPlaceholderStudentName(pdfCandidate.name);
  const normExcel = normalizePersonName(excelStudent.name);
  const normPdf = hasRealPdfName ? normalizePersonName(pdfCandidate.name) : '';

  const exactName = Boolean(hasRealPdfName && normExcel && normExcel === normPdf);
  const prefixCheck = hasRealPdfName ? checkPrefixNameMatch(normExcel, normPdf) : { matched: false, score: 0 };
  const nameSim = hasRealPdfName ? computeNameSimilarity(excelStudent.name, pdfCandidate.name) : 0;

  if (exactName && seqMatch) {
    return {
      matched: true,
      score: 0.99,
      confidencePct: 99,
      matchType: 'number_and_name',
      reason: `Exact name + Adm sequence #${String(admMeta!.seqNum).padStart(3, '0')} (${pdfBranch})`,
    };
  }

  if (seqMatch && (prefixCheck.matched || nameSim >= 0.72)) {
    const pct = Math.min(98, Math.max(92, Math.round(nameSim * 100)));
    return {
      matched: true,
      score: pct / 100,
      confidencePct: pct,
      matchType: 'number_and_name',
      reason: `Branch + Sequence #${String(admMeta!.seqNum).padStart(3, '0')} & ${prefixCheck.matched ? 'shortened prefix' : 'fuzzy'} name (${Math.round(nameSim * 100)}%)`,
      warning: `PDF name "${pdfCandidate.name}" vs Excel "${excelStudent.name}"`,
    };
  }

  if (seqMatch) {
    const score = hasRealPdfName ? 0.91 : 0.93;
    const confidencePct = Math.round(score * 100);
    return {
      matched: true,
      score,
      confidencePct,
      matchType: 'number_only',
      reason: `Matched 1st by ${pdfBranch} sequence #${String(admMeta!.seqNum).padStart(3, '0')} (${excelStudent.admissionNumber} → ${regUpper})`,
      warning: hasRealPdfName
        ? `Sequence number match (PDF name "${pdfCandidate.name}" → Excel "${excelStudent.name}" wins on merge)`
        : `PDF has waiting placeholder name — Excel name "${excelStudent.name}" will apply`,
    };
  }

  if (exactName) {
    const score = batchCompatible ? 0.89 : 0.85;
    return {
      matched: true,
      score,
      confidencePct: Math.round(score * 100),
      matchType: 'exact_name',
      reason: `Exact normalized name in ${pdfBranch}`,
    };
  }

  if (prefixCheck.matched && batchCompatible) {
    const score = Math.min(0.84, Number(prefixCheck.score.toFixed(3)));
    const pct = Math.round(score * 100);
    return {
      matched: true,
      score,
      confidencePct: pct,
      matchType: 'prefix_name',
      reason: `Shortened prefix name match (${pct}%) in ${pdfBranch}`,
      warning: `PDF shortened name "${pdfCandidate.name}" -> will restore Excel name "${excelStudent.name}"`,
    };
  }

  if (nameSim >= 0.8 && batchCompatible) {
    const score = Math.min(0.83, Number(nameSim.toFixed(3)));
    const pct = Math.round(score * 100);
    return {
      matched: true,
      score,
      confidencePct: pct,
      matchType: 'fuzzy_name',
      reason: `Fuzzy name similarity (${pct}%) in ${pdfBranch}`,
      warning: `PDF name "${pdfCandidate.name}" differs slightly — please confirm`,
    };
  }

  return {
    matched: false,
    score: nameSim,
    confidencePct: Math.round(nameSim * 100),
    matchType: 'branch_only',
    reason: 'No clear match',
  };
}

export function getAffectedTemplatesForTable(table: AdminTableName, fields?: string[]): number[] {
  if (table === 'students') return [2, 3, 4, 5];
  if (table === 'teachers') return [1, 5];
  if (table === 'allocations') return [1, 5];
  if (table === 'result_attempts' || table === 'semester_summaries') return [1, 2, 3, 4, 5];
  if (table === 'subjects') {
    if (fields && fields.length > 0 && fields.every((f) => f === 'facultyId')) {
      return [1, 5];
    }
    return [1, 2, 3, 4, 5];
  }
  return [1, 2, 3, 4, 5];
}

export function getGradePointsForScheme(grade: GradeLetter, scheme: string = '2019'): { points: number; isPass: boolean } {
  const normScheme = normalizeKtuScheme(scheme, '2019');
  const schemeDef = KTU_SCHEMES_BY_ID[normScheme] || KTU_SCHEME_2019;
  const info = schemeDef.grades[grade];
  if (info) {
    return { points: info.points, isPass: info.isPass };
  }
  const clean = String(grade || '').trim().toUpperCase();
  if (clean === 'AB' || clean === 'ABSENT') return { points: 0, isPass: false };
  const matched = (schemeDef.grades as Record<string, { points: number; isPass: boolean }>)[clean];
  if (matched) {
    return { points: matched.points, isPass: matched.isPass };
  }
  return { points: 0, isPass: false };
}

export function computeLiveStudentStandingFromData(
  attemptsForStudent: ResultAttempt[],
  subjects: Subject[],
  batches: Batch[],
  batchName?: string,
  studentMeta?: Pick<Partial<Student>, 'scheme' | 'admissionType' | 'lateralJoinSemester' | 'registerNumber' | 'branchCode' | 'isCollegeTransfer'>
): LiveStudentStanding {
  const effectiveStudentScheme = resolveEffectiveStudentScheme(
    {
      scheme: studentMeta?.scheme,
      batchName,
      registerNumber: studentMeta?.registerNumber || attemptsForStudent[0]?.registerNumber,
    },
    batches
  );
  const joinSem = studentMeta
    ? getStudentEffectiveJoinSemester(studentMeta)
    : /^L/i.test(String(attemptsForStudent[0]?.registerNumber || '').trim())
      ? 3
      : 1;

  const subjectMap: Record<string, ResultAttempt[]> = {};
  attemptsForStudent.forEach((att) => {
    const code = String(att.subjectCode || '').trim().toUpperCase();
    if (!code) return;
    if (!subjectMap[code]) subjectMap[code] = [];
    subjectMap[code].push(att);
  });

  const semStats: Record<
    number,
    {
      registered: number;
      passed: number;
      backlogs: number;
      regPoints: number;
      regCredits: number;
      effPoints: number;
      effCredits: number;
    }
  > = {};
  for (let sem = 1; sem <= 8; sem++) {
    semStats[sem] = {
      registered: 0,
      passed: 0,
      backlogs: 0,
      regPoints: 0,
      regCredits: 0,
      effPoints: 0,
      effCredits: 0,
    };
  }

  let totalPoints = 0;
  let totalCredits = 0;
  let activeBacklogsTotal = 0;
  const inferredBranch =
    (studentMeta?.branchCode && studentMeta.branchCode !== 'UNASSIGNED' ? studentMeta.branchCode : undefined) ||
    detectBranchFromRegNo(studentMeta?.registerNumber || attemptsForStudent[0]?.registerNumber) ||
    undefined;
  const isRegular = (att: ResultAttempt) => String(att.attemptType || '').toLowerCase() === 'regular';

  Object.keys(subjectMap).forEach((code) => {
    const subAttempts = subjectMap[code];
    const regularSem = subAttempts
      .filter((a) => isRegular(a))
      .map((a) => parseNumericSemester(a.semester))
      .find((s): s is number => s !== null);
    const anyAttemptSem = subAttempts
      .map((a) => parseNumericSemester(a.semester))
      .find((s): s is number => s !== null);
    const numericSem: number | null = regularSem ?? anyAttemptSem ?? null;

    // Lateral entry students begin curriculum at lateralJoinSemester (S3)
    if (numericSem !== null && numericSem < joinSem) {
      return;
    }

    const attemptScheme =
      subAttempts.find((a) => a.scheme)?.scheme ||
      inferSchemeFromCourseCode(code) ||
      effectiveStudentScheme;

    const subject = findScopedSubject(subjects, code, {
      scheme: attemptScheme,
      semester: numericSem,
      branchCode: inferredBranch,
    });
    const credits = getEffectiveSubjectCredits(subject, code, attemptScheme);
    const semBucket = numericSem !== null ? semStats[numericSem] : null;

    if (semBucket) {
      semBucket.registered += 1;
      semBucket.effCredits += credits;
    }

    const resolved = subAttempts.map((att) => {
      const attScheme = att.scheme || attemptScheme;
      const info = getGradePointsForScheme(att.grade, attScheme);
      return { att, points: info.points, isPass: info.isPass };
    });

    const passed = resolved.filter((r) => r.isPass);
    const bestPass =
      passed.length > 0
        ? passed.reduce((best, curr) => (curr.points >= best.points ? curr : best))
        : null;

    const regularAttempt = resolved.find((r) => isRegular(r.att));
    if (regularAttempt && semBucket) {
      semBucket.regCredits += credits;
      if (regularAttempt.isPass) {
        semBucket.regPoints += regularAttempt.points * credits;
      }
    }

    if (bestPass) {
      totalPoints += bestPass.points * credits;
      totalCredits += credits;
      if (semBucket) {
        semBucket.passed += 1;
        semBucket.effPoints += bestPass.points * credits;
      }
    } else {
      activeBacklogsTotal++;
      totalCredits += credits;
      if (semBucket) {
        semBucket.backlogs += 1;
      }
    }
  });

  const semesters: LiveSemesterStanding[] = [];
  let cumPoints = 0;
  let cumCredits = 0;
  for (let sem = 1; sem <= 8; sem++) {
    if (sem < joinSem) continue;
    const bucket = semStats[sem];
    if (bucket.registered > 0) {
      cumPoints += bucket.effPoints;
      cumCredits += bucket.effCredits;
      semesters.push({
        semester: sem,
        regularSgpa: bucket.regCredits > 0 ? Number((bucket.regPoints / bucket.regCredits).toFixed(2)) : 0,
        effectiveSgpa: bucket.effCredits > 0 ? Number((bucket.effPoints / bucket.effCredits).toFixed(2)) : 0,
        cgpa: cumCredits > 0 ? Number((cumPoints / cumCredits).toFixed(2)) : 0,
        totalRegistered: bucket.registered,
        totalPassed: bucket.passed,
        activeBacklogs: bucket.backlogs,
      });
    }
  }

  return {
    cgpa: totalCredits > 0 ? Number((totalPoints / totalCredits).toFixed(2)) : 0,
    totalBacklogs: activeBacklogsTotal,
    totalCourses: Object.keys(subjectMap).length,
    semesters,
  };
}

export function isSpreadsheetFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv');
}

export function computePreviewCounts(rows: StudentPreviewRow[]) {
  let newCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let reviewCount = 0;
  let unmatchedPendingCreate = 0;
  let errorCount = 0;

  rows.forEach((r) => {
    if (r.status === 'new') {
      newCount++;
    } else if (r.status === 'review' && r.reviewAction === 'create') {
      newCount++;
      reviewCount++;
      unmatchedPendingCreate++;
    } else if (r.status === 'update') {
      updatedCount++;
    } else if (r.status === 'review' && r.reviewAction === 'link' && r.matchedStudentId) {
      updatedCount++;
      reviewCount++;
    } else if (r.status === 'skip') {
      skippedCount++;
    } else if (r.status === 'review') {
      reviewCount++;
    } else if (r.status === 'error') {
      errorCount++;
    }
  });

  return {
    total: rows.length,
    new: newCount,
    updated: updatedCount,
    skipped: skippedCount,
    review: reviewCount,
    unmatchedPendingCreate,
    error: errorCount,
  };
}

export function cleanupLegacyLocalStorageBackups(): void {
  if (typeof localStorage === 'undefined') return;
  const legacyKeys = [
    'KTU_DATA_AUDIT_MIGRATION_BACKUP_V3',
    'KTU_DATA_AUDIT_MIGRATION_BACKUP_V2',
    'KTU_PRE_MIGRATION_BACKUP',
    'ktu_pre_migration_backup',
    'ktu_local_db_snapshot',
  ];
  for (const key of legacyKeys) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore storage access restrictions
    }
  }
}

