/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AdminTableName, GradeLetter } from '../../../shared/types';
import { VALID_EDITABLE_GRADES } from '../../../shared/ktuConstants';
import { isValidKtuCourseCode, parseNumericSemester } from '../../../shared/ktuCourseUtils';
import { apiStore } from '../../services/apiStore';

const REG_NO_REGEX = /^L?[A-Z]{2,4}\d{2}[A-Z]{2,3}\d{1,4}$/;
const VALID_SCHEMES = ['2015', '2019', '2024'];
const VALID_COURSE_CATEGORIES = ['core', 'elective', 'lab', 'audit', 'mandatory_non_credit', 'project_seminar'];

export function normalizeGradeInput(raw: unknown): GradeLetter | string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const upper = s.toUpperCase();
  if (upper === 'ABSENT' || upper === 'AB') return 'Absent';
  if (upper === 'TBP' || upper === 'TBP*') return 'TBP*';
  if (upper === 'WITHHELD') return 'TBP*';
  return upper;
}

export function validateTableCell(
  table: AdminTableName,
  rowId: string,
  field: string,
  value: unknown,
  allDraftRows: Record<string, unknown>[]
): string | null {
  if (table === 'uploaded_files') {
    return 'Uploaded Files table is view and delete only.';
  }

  const others = allDraftRows.filter((r) => String(r.id) !== String(rowId));

  if (table === 'batches') {
    if (field === 'name') {
      const name = String(value ?? '').trim();
      if (!name) return 'Batch name is required';
      if (others.some((b) => String(b.name || '').toLowerCase() === name.toLowerCase())) {
        return `Duplicate batch "${name}"`;
      }
    } else if (field === 'admissionYear' || field === 'graduationYear') {
      const num = Number(value);
      if (!Number.isInteger(num) || num < 2000 || num > 2100) return 'Enter a valid year';
      const self = allDraftRows.find((r) => String(r.id) === String(rowId));
      if (self) {
        const adm = field === 'admissionYear' ? num : Number(self.admissionYear);
        const grad = field === 'graduationYear' ? num : Number(self.graduationYear);
        if (Number.isInteger(adm) && Number.isInteger(grad) && grad <= adm) {
          return 'Graduation year must be after admission year';
        }
      }
    } else if (field === 'regulationScheme') {
      if (!['2015', '2019', '2024'].includes(String(value))) {
        return 'Scheme must be 2015, 2019, or 2024';
      }
    }
  }

  if (table === 'branches') {
    if (field === 'code') {
      const code = String(value ?? '').trim().toUpperCase();
      if (!/^[A-Z0-9]{2,10}$/.test(code)) return 'Branch code must be 2-10 uppercase chars';
      if (others.some((b) => String(b.code || '').toUpperCase() === code)) {
        return `Duplicate branch code "${code}"`;
      }
    } else if (field === 'name') {
      if (!String(value ?? '').trim()) return 'Branch name is required';
    }
  }

  if (table === 'students') {
    if (field === 'registerNumber') {
      const reg = String(value ?? '').trim().toUpperCase();
      if (!REG_NO_REGEX.test(reg) && !/^PENDING-\S/.test(reg)) {
        return 'Must match KTU format (e.g. NIE22CS001, SGI22CS013) or PENDING-...';
      }
      if (others.some((s) => String(s.registerNumber || '').toUpperCase() === reg)) {
        return `Duplicate register number ${reg}`;
      }
    } else if (field === 'admissionNumber') {
      return null;
    } else if (field === 'name') {
      if (!String(value ?? '').trim()) return 'Student name is required';
    } else if (field === 'branchCode') {
      const b = String(value ?? '').trim().toUpperCase();
      if (b !== 'UNASSIGNED' && !apiStore.getBranches().some((br) => br.code === b)) {
        return 'Select a valid branch';
      }
    } else if (field === 'batchName') {
      const batch = String(value ?? '').trim();
      if (batch !== 'Unassigned' && !apiStore.getBatches().some((ba) => ba.name === batch)) {
        return 'Select a valid batch';
      }
    } else if (field === 'admissionType') {
      if (!['regular', 'lateral_entry'].includes(String(value))) return 'Must be regular or lateral_entry';
    } else if (field === 'lateralJoinSemester') {
      if (value !== '' && value !== null && value !== undefined) {
        const sem = Number(value);
        if (!Number.isInteger(sem) || sem < 1 || sem > 8) return 'Join semester must be 1–8';
      }
    } else if (field === 'scheme') {
      if (value !== '' && value !== null && value !== undefined && !VALID_SCHEMES.includes(String(value))) {
        return 'Scheme must be 2015, 2019, or 2024';
      }
    } else if (field === 'priorScheme') {
      if (value !== '' && value !== null && value !== undefined && !VALID_SCHEMES.includes(String(value))) {
        return 'Prior scheme must be 2015, 2019, or 2024';
      }
    } else if (field === 'division') {
      const cleanDiv = String(value ?? '').trim();
      if (cleanDiv) {
        const self = allDraftRows.find((r) => String(r.id) === String(rowId));
        const br = String(self?.branchCode || '').trim().toUpperCase();
        if (br === 'CS' && !['A Batch', 'B Batch', 'A', 'B'].includes(cleanDiv)) {
          return 'For CS, division must be A Batch or B Batch';
        }
      }
    } else if (field === 'status') {
      if (!['active', 'graduated', 'inactive'].includes(String(value))) {
        return 'Must be active, graduated, or inactive';
      }
    }
  }

  if (table === 'subjects') {
    const normSubBranch = (val: unknown): string => {
      const b = String(val ?? '').trim().toUpperCase();
      return b || 'UNASSIGNED';
    };
    const isDupSubject = (code: string, branch: string, scheme: string, semVal?: unknown) => {
      const targetSem = parseNumericSemester(semVal);
      return others.some((s) => {
        if (
          String(s.code || '').trim().toUpperCase() !== code ||
          normSubBranch(s.branchCode) !== branch ||
          String(s.scheme || '2019') !== scheme
        ) {
          return false;
        }
        const otherSem = parseNumericSemester(s.semester);
        return targetSem === null || otherSem === null || targetSem === otherSem;
      });
    };

    if (field === 'code') {
      const code = String(value ?? '').trim().toUpperCase();
      if (!isValidKtuCourseCode(code)) {
        return 'Enter valid KTU course code (e.g. MA101, MAT101, GYMAT101)';
      }
      const self = allDraftRows.find((r) => String(r.id) === String(rowId));
      const scheme = String(self?.scheme || '2019');
      const branch = normSubBranch(self?.branchCode);
      if (isDupSubject(code, branch, scheme, self?.semester)) {
        return `Duplicate course code ${code} for branch ${branch} (${scheme})`;
      }
    } else if (field === 'name') {
      if (!String(value ?? '').trim()) return 'Course name is required';
    } else if (field === 'semester') {
      const sem = Number(value);
      if (!Number.isInteger(sem) || sem < 1 || sem > 8) return 'Semester must be 1-8';
    } else if (field === 'credits') {
      const cr = Number(value);
      if (Number.isNaN(cr) || cr < 0 || cr > 20) return 'Credits must be 0–20';
    } else if (field === 'scheme') {
      const scheme = String(value);
      if (!VALID_SCHEMES.includes(scheme)) return 'Invalid scheme';
      const self = allDraftRows.find((r) => String(r.id) === String(rowId));
      const code = String(self?.code || '').trim().toUpperCase();
      const branch = normSubBranch(self?.branchCode);
      if (code && isDupSubject(code, branch, scheme, self?.semester)) {
        return `Duplicate course code ${code} for branch ${branch} (${scheme})`;
      }
    } else if (field === 'courseCategory') {
      if (value && !VALID_COURSE_CATEGORIES.includes(String(value))) {
        return 'Invalid course category';
      }
    } else if (field === 'branchCode') {
      const b = String(value ?? '').trim().toUpperCase();
      if (b === 'COMMON') {
        return 'Select an individual branch (COMMON is removed)';
      }
      if (b && b !== 'UNASSIGNED' && !apiStore.getBranches().some((br) => br.code === b)) {
        return 'Select a valid branch';
      }
      const self = allDraftRows.find((r) => String(r.id) === String(rowId));
      const code = String(self?.code || '').trim().toUpperCase();
      const scheme = String(self?.scheme || '2019');
      const nextBranch = normSubBranch(b);
      if (code && isDupSubject(code, nextBranch, scheme, self?.semester)) {
        return `Duplicate course code ${code} for branch ${nextBranch} (${scheme})`;
      }
    } else if (field === 'facultyId') {
      const tid = String(value ?? '').trim();
      if (tid && !apiStore.getTeachers().some((t) => t.id === tid)) {
        return 'Select a valid teacher';
      }
    }
  }

  if (table === 'teachers') {
    if (field === 'ktuFacultyId') {
      const fid = String(value ?? '').trim().toUpperCase();
      if (!fid) return 'KTU Faculty ID is required';
      if (others.some((t) => String(t.ktuFacultyId || '').toUpperCase() === fid)) {
        return `Duplicate Faculty ID ${fid}`;
      }
    } else if (field === 'name') {
      if (!String(value ?? '').trim()) return 'Faculty name is required';
    } else if (field === 'departmentCode') {
      const d = String(value ?? '').trim().toUpperCase();
      if (d !== 'UNASSIGNED' && !apiStore.getBranches().some((br) => br.code === d)) {
        return 'Select a valid department';
      }
    }
  }

  if (table === 'allocations') {
    if (field === 'teacherId') {
      if (!apiStore.getTeachers().some((t) => t.id === String(value))) return 'Select valid teacher';
    } else if (field === 'subjectCode') {
      const code = String(value ?? '').trim().toUpperCase();
      if (!isValidKtuCourseCode(code) || !apiStore.getSubjects().some((s) => s.code === code)) {
        return 'Select valid subject code';
      }
    } else if (field === 'branchCode') {
      const d = String(value ?? '').trim().toUpperCase();
      if (!apiStore.getBranches().some((br) => br.code === d)) return 'Invalid branch';
    } else if (field === 'batchName') {
      if (!apiStore.getBatches().some((ba) => ba.name === String(value))) return 'Invalid batch';
    } else if (field === 'semester') {
      const sem = Number(value);
      if (!Number.isInteger(sem) || sem < 1 || sem > 8) return 'Semester must be 1-8';
    } else if (field === 'scheme') {
      if (value && !VALID_SCHEMES.includes(String(value))) return 'Scheme must be 2015, 2019, or 2024';
    } else if (field === 'academicYear') {
      if (!String(value ?? '').trim()) return 'Academic year required';
    }
  }

  if (table === 'result_attempts') {
    if (field === 'studentId') {
      if (!apiStore.getStudents().some((s) => s.id === String(value))) return 'Select valid student';
    } else if (field === 'subjectCode') {
      const code = String(value ?? '').trim().toUpperCase();
      if (!isValidKtuCourseCode(code) || !apiStore.getSubjects().some((s) => s.code === code)) {
        return 'Select valid subject code';
      }
    } else if (field === 'semester') {
      const sem = Number(value);
      if (!Number.isInteger(sem) || sem < 1 || sem > 8) return 'Semester must be 1-8';
    } else if (field === 'scheme') {
      if (value && !VALID_SCHEMES.includes(String(value))) return 'Scheme must be 2015, 2019, or 2024';
    } else if (field === 'grade') {
      const g = normalizeGradeInput(value) as GradeLetter;
      if (!VALID_EDITABLE_GRADES.includes(g)) {
        return 'Grade must be O, A+, A, B+, B, C+, C, D, P, F, FE, Absent, or TBP*';
      }
    } else if (field === 'attemptType') {
      if (!['regular', 'supplementary', 'revaluation'].includes(String(value))) {
        return 'Sitting must be regular, supplementary, or revaluation';
      }
    } else if (field === 'academicYear' || field === 'examMonthYear') {
      if (!String(value ?? '').trim()) return 'Value is required';
    }
  }

  if (table === 'semester_summaries') {
    if (['regularSgpa', 'effectiveSgpa', 'cgpa'].includes(field)) {
      const num = Number(value);
      if (Number.isNaN(num) || num < 0 || num > 10) return 'GPA must be 0.00–10.00';
    } else if (['totalRegistered', 'totalPassed', 'activeBacklogs'].includes(field)) {
      const num = Number(value);
      if (!Number.isInteger(num) || num < 0) return 'Must be integer >= 0';
    }
  }

  if (table === 'users') {
    if (field === 'name') {
      if (!String(value ?? '').trim()) return 'Name is required';
    } else if (field === 'email') {
      const email = String(value ?? '').trim();
      if (!email || !email.includes('@')) return 'Valid email required';
    } else if (field === 'role') {
      if (!['admin', 'principal'].includes(String(value))) return 'Role must be admin or principal';
    }
  }

  return null;
}

export function validateGradeCell(raw: unknown): string | null {
  const g = normalizeGradeInput(raw) as GradeLetter;
  if (!g) return null;
  if (!VALID_EDITABLE_GRADES.includes(g)) {
    return `Invalid grade "${raw}". Must be O, A+, A, B+, B, C+, C, D, P, F, FE, Absent, or TBP*`;
  }
  return null;
}
