/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Branch,
  BranchCode,
  CourseCategory,
  GradeLetter,
  KTUSchemeDefinition,
  KtuScheme,
} from './types';

export const COLLEGE_TITLE_STANDARD =
  'NIRMALA COLLEGE OF ENGINEERING TECHNOLOGY AND MANAGEMENT';
export const COLLEGE_TITLE_T3 =
  'NIRMALA COLLEGE OF ENGINEERING & MANAGEMENT';

export const VALID_EDITABLE_GRADES: GradeLetter[] = [
  'S',
  'O',
  'A+',
  'A',
  'B+',
  'B',
  'C+',
  'C',
  'D',
  'P',
  'LP',
  'F',
  'FE',
  'Absent',
  'TBP*',
];

export const KTU_SCHEME_2015: KTUSchemeDefinition = {
  grades: {
    'O': { points: 10, isPass: true },
    'S': { points: 10, isPass: true },
    'A+': { points: 9, isPass: true },
    'A': { points: 8.5, isPass: true },
    'B+': { points: 8, isPass: true },
    'B': { points: 7, isPass: true },
    'C+': { points: 6.5, isPass: true },
    'C': { points: 6, isPass: true },
    'D': { points: 5.5, isPass: true },
    'P': { points: 5, isPass: true },
    'LP': { points: 4, isPass: true },
    'F': { points: 0, isPass: false },
    'FE': { points: 0, isPass: false },
    'Absent': { points: 0, isPass: false },
    'TBP*': { points: 0, isPass: false, isWithheld: true },
  },
  passThreshold: 5.0,
  totalCredits: 180,
};

export const KTU_SCHEME_2019: KTUSchemeDefinition = {
  grades: {
    'S': { points: 10, isPass: true },
    'O': { points: 10, isPass: true },
    'A+': { points: 9, isPass: true },
    'A': { points: 8.5, isPass: true },
    'B+': { points: 8, isPass: true },
    'B': { points: 7.5, isPass: true },
    'C+': { points: 7, isPass: true },
    'C': { points: 6.5, isPass: true },
    'D': { points: 6, isPass: true },
    'P': { points: 5.5, isPass: true },
    'LP': { points: 4, isPass: true },
    'F': { points: 0, isPass: false },
    'FE': { points: 0, isPass: false },
    'Absent': { points: 0, isPass: false },
    'TBP*': { points: 0, isPass: false, isWithheld: true },
  },
  passThreshold: 5.0,
  totalCredits: 160,
};

export const KTU_SCHEME_2024: KTUSchemeDefinition = {
  grades: {
    'S': { points: 10, isPass: true },
    'O': { points: 10, isPass: true },
    'A+': { points: 9, isPass: true },
    'A': { points: 8.5, isPass: true },
    'B+': { points: 8, isPass: true },
    'B': { points: 7.5, isPass: true },
    'C+': { points: 7, isPass: true },
    'C': { points: 6.5, isPass: true },
    'D': { points: 6, isPass: true },
    'P': { points: 5.5, isPass: true },
    'LP': { points: 4, isPass: true },
    'F': { points: 0, isPass: false },
    'FE': { points: 0, isPass: false },
    'Absent': { points: 0, isPass: false },
    'TBP*': { points: 0, isPass: false, isWithheld: true },
  },
  passThreshold: 5.0,
  totalCredits: 165,
};

export const KTU_SCHEMES_BY_ID: Record<KtuScheme, KTUSchemeDefinition> = {
  '2015': KTU_SCHEME_2015,
  '2019': KTU_SCHEME_2019,
  '2024': KTU_SCHEME_2024,
};

export function inferSchemeFromAdmissionYear(admissionYear: number): KtuScheme {
  if (admissionYear >= 2024) return '2024';
  if (admissionYear >= 2019) return '2019';
  return '2015';
}

export const BRANCHES_LIST: Branch[] = [
  { id: '1', code: 'AD', name: 'Artificial Intelligence & Data Science' },
  { id: '2', code: 'CE', name: 'Civil Engineering' },
  { id: '3', code: 'CS', name: 'Computer Science', divisions: ['A Batch', 'B Batch'] },
  { id: '4', code: 'CY', name: 'Cyber Security' },
  { id: '5', code: 'MC', name: 'Mechatronics Engineering' },
  { id: '6', code: 'ME', name: 'Mechanical Engineering' },
];

export const BRANCH_DISPLAY_ORDER: { code: BranchCode; label: string }[] = [
  { code: 'AD', label: 'Artificial Intelligence & Data Science' },
  { code: 'CE', label: 'Civil Engineering' },
  { code: 'CS', label: 'Computer Science' },
  { code: 'CY', label: 'Cyber Security' },
  { code: 'MC', label: 'Mechatronics Engineering' },
  { code: 'ME', label: 'Mechanical Engineering' },
];

export interface KtuCourseMeta {
  code: string;
  name: string;
  semester: number | null;
  branchCode: BranchCode | 'COMMON';
  scheme?: KtuScheme;
  credits?: number;
  category?: CourseCategory;
}

export const KTU_STANDARD_SUBJECT_CATALOG: Record<string, KtuCourseMeta> = {
  // 2019 Scheme S1 / S2 Common Core (Group A & Group B)
  MAT101: { code: 'MAT101', name: 'LINEAR ALGEBRA AND CALCULUS', semester: 1, branchCode: 'COMMON', scheme: '2019', credits: 4 },
  MAT102: { code: 'MAT102', name: 'VECTOR CALCULUS, DIFFERENTIAL EQUATIONS AND TRANSFORMS', semester: 2, branchCode: 'COMMON', scheme: '2019', credits: 4 },
  PHT100: { code: 'PHT100', name: 'ENGINEERING PHYSICS A', semester: null, branchCode: 'COMMON', scheme: '2019', credits: 4 },
  PHT110: { code: 'PHT110', name: 'ENGINEERING PHYSICS B', semester: null, branchCode: 'COMMON', scheme: '2019', credits: 4 },
  CYT100: { code: 'CYT100', name: 'ENGINEERING CHEMISTRY', semester: null, branchCode: 'COMMON', scheme: '2019', credits: 4 },
  EST100: { code: 'EST100', name: 'ENGINEERING MECHANICS', semester: null, branchCode: 'COMMON', scheme: '2019', credits: 3 },
  EST110: { code: 'EST110', name: 'ENGINEERING GRAPHICS', semester: null, branchCode: 'COMMON', scheme: '2019', credits: 3 },
  EST120: { code: 'EST120', name: 'BASICS OF CIVIL & MECHANICAL ENGINEERING', semester: null, branchCode: 'COMMON', scheme: '2019', credits: 4 },
  EST130: { code: 'EST130', name: 'BASICS OF ELECTRICAL & ELECTRONICS ENGINEERING', semester: null, branchCode: 'COMMON', scheme: '2019', credits: 4 },
  EST102: { code: 'EST102', name: 'PROGRAMMING IN C', semester: 2, branchCode: 'COMMON', scheme: '2019', credits: 4 },
  HUN101: { code: 'HUN101', name: 'LIFE SKILLS', semester: 1, branchCode: 'COMMON', scheme: '2019', credits: 0, category: 'mandatory_non_credit' },
  HUN102: { code: 'HUN102', name: 'PROFESSIONAL COMMUNICATION', semester: 2, branchCode: 'COMMON', scheme: '2019', credits: 0, category: 'mandatory_non_credit' },
  PHL120: { code: 'PHL120', name: 'ENGINEERING PHYSICS LAB', semester: null, branchCode: 'COMMON', scheme: '2019', credits: 1, category: 'lab' },
  CYL120: { code: 'CYL120', name: 'ENGINEERING CHEMISTRY LAB', semester: null, branchCode: 'COMMON', scheme: '2019', credits: 1, category: 'lab' },
  ESL120: { code: 'ESL120', name: 'CIVIL & MECHANICAL WORKSHOP', semester: null, branchCode: 'COMMON', scheme: '2019', credits: 1, category: 'lab' },
  ESL130: { code: 'ESL130', name: 'ELECTRICAL & ELECTRONICS WORKSHOP', semester: null, branchCode: 'COMMON', scheme: '2019', credits: 1, category: 'lab' },

  // 2019 Scheme Shared S3–S8 Common Math, Humanities & Mandatory Non-Credit Courses
  MAT201: { code: 'MAT201', name: 'PARTIAL DIFFERENTIAL EQUATION AND COMPLEX ANALYSIS', semester: 3, branchCode: 'COMMON', scheme: '2019', credits: 4 },
  MAT202: { code: 'MAT202', name: 'PROBABILITY, STATISTICS AND NUMERICAL METHODS', semester: 4, branchCode: 'COMMON', scheme: '2019', credits: 4 },
  MAT203: { code: 'MAT203', name: 'DISCRETE MATHEMATICAL STRUCTURES', semester: 3, branchCode: 'COMMON', scheme: '2019', credits: 4 },
  MAT204: { code: 'MAT204', name: 'PROBABILITY, RANDOM PROCESSES AND NUMERICAL METHODS', semester: 4, branchCode: 'COMMON', scheme: '2019', credits: 4 },
  MAT206: { code: 'MAT206', name: 'GRAPH THEORY', semester: 4, branchCode: 'COMMON', scheme: '2019', credits: 4 },
  MCN201: { code: 'MCN201', name: 'SUSTAINABLE ENGINEERING', semester: 3, branchCode: 'COMMON', scheme: '2019', credits: 0, category: 'mandatory_non_credit' },
  MCN202: { code: 'MCN202', name: 'CONSTITUTION OF INDIA', semester: 4, branchCode: 'COMMON', scheme: '2019', credits: 0, category: 'mandatory_non_credit' },
  HUT200: { code: 'HUT200', name: 'PROFESSIONAL ETHICS', semester: 3, branchCode: 'COMMON', scheme: '2019', credits: 2 },
  HUT300: { code: 'HUT300', name: 'INDUSTRIAL ECONOMICS & FOREIGN TRADE', semester: 5, branchCode: 'COMMON', scheme: '2019', credits: 3 },
  HUT310: { code: 'HUT310', name: 'MANAGEMENT FOR ENGINEERS', semester: 6, branchCode: 'COMMON', scheme: '2019', credits: 3 },
  MCN301: { code: 'MCN301', name: 'DISASTER MANAGEMENT', semester: 5, branchCode: 'COMMON', scheme: '2019', credits: 0, category: 'mandatory_non_credit' },
  MCN401: { code: 'MCN401', name: 'INDUSTRIAL SAFETY ENGINEERING', semester: 7, branchCode: 'COMMON', scheme: '2019', credits: 0, category: 'mandatory_non_credit' },

  // 2015 Scheme Common Core Courses
  MA101: { code: 'MA101', name: 'CALCULUS', semester: 1, branchCode: 'COMMON', scheme: '2015', credits: 4 },
  MA102: { code: 'MA102', name: 'DIFFERENTIAL EQUATIONS', semester: 2, branchCode: 'COMMON', scheme: '2015', credits: 4 },
  PH100: { code: 'PH100', name: 'ENGINEERING PHYSICS', semester: null, branchCode: 'COMMON', scheme: '2015', credits: 4 },
  CY100: { code: 'CY100', name: 'ENGINEERING CHEMISTRY', semester: null, branchCode: 'COMMON', scheme: '2015', credits: 4 },
  BE100: { code: 'BE100', name: 'ENGINEERING MECHANICS', semester: null, branchCode: 'COMMON', scheme: '2015', credits: 4 },
  BE110: { code: 'BE110', name: 'ENGINEERING GRAPHICS', semester: null, branchCode: 'COMMON', scheme: '2015', credits: 3 },
  BE101: { code: 'BE101', name: 'INTRODUCTION TO ENGINEERING', semester: 1, branchCode: 'COMMON', scheme: '2015', credits: 3 },
  BE102: { code: 'BE102', name: 'DESIGN & ENGINEERING', semester: 2, branchCode: 'COMMON', scheme: '2015', credits: 3 },
  BE103: { code: 'BE103', name: 'INTRODUCTION TO SUSTAINABLE ENGINEERING', semester: 1, branchCode: 'COMMON', scheme: '2015', credits: 3 },
  PH110: { code: 'PH110', name: 'ENGINEERING PHYSICS LAB', semester: null, branchCode: 'COMMON', scheme: '2015', credits: 1, category: 'lab' },
  CY110: { code: 'CY110', name: 'ENGINEERING CHEMISTRY LAB', semester: null, branchCode: 'COMMON', scheme: '2015', credits: 1, category: 'lab' },
  MA201: { code: 'MA201', name: 'LINEAR ALGEBRA & COMPLEX ANALYSIS', semester: 3, branchCode: 'COMMON', scheme: '2015', credits: 4 },
  MA202: { code: 'MA202', name: 'PROBABILITY DISTRIBUTIONS, TRANSFORMS AND NUMERICAL METHODS', semester: 4, branchCode: 'COMMON', scheme: '2015', credits: 4 },
  HS200: { code: 'HS200', name: 'BUSINESS ECONOMICS', semester: 3, branchCode: 'COMMON', scheme: '2015', credits: 3 },
  HS210: { code: 'HS210', name: 'LIFE SKILLS', semester: 4, branchCode: 'COMMON', scheme: '2015', credits: 0, category: 'mandatory_non_credit' },
  HS300: { code: 'HS300', name: 'PRINCIPLES OF MANAGEMENT', semester: 5, branchCode: 'COMMON', scheme: '2015', credits: 3 },

  // 2024 Scheme S1 / S2 Common Core Courses
  GYMAT101: { code: 'GYMAT101', name: 'MATHEMATICS FOR INFORMATION SCIENCE - 1', semester: 1, branchCode: 'COMMON', scheme: '2024', credits: 3 },
  GXMAT101: { code: 'GXMAT101', name: 'MATHEMATICS FOR ELECTRICAL AND PHYSICAL SCIENCE - 1', semester: 1, branchCode: 'COMMON', scheme: '2024', credits: 3 },
  GYMAT201: { code: 'GYMAT201', name: 'MATHEMATICS FOR INFORMATION SCIENCE - 2', semester: 2, branchCode: 'COMMON', scheme: '2024', credits: 3 },
  GAPHT121: { code: 'GAPHT121', name: 'PHYSICS FOR INFORMATION SCIENCE', semester: 1, branchCode: 'COMMON', scheme: '2024', credits: 4 },
  GBPHT121: { code: 'GBPHT121', name: 'PHYSICS FOR PHYSICAL SCIENCE & LIFE SCIENCE', semester: 1, branchCode: 'COMMON', scheme: '2024', credits: 4 },
  GXCYT122: { code: 'GXCYT122', name: 'CHEMISTRY FOR INFORMATION SCIENCE', semester: 2, branchCode: 'COMMON', scheme: '2024', credits: 4 },
  GXEST103: { code: 'GXEST103', name: 'ENGINEERING GRAPHICS AND COMPUTER AIDED DRAWING', semester: 1, branchCode: 'COMMON', scheme: '2024', credits: 3 },
  GXEST104: { code: 'GXEST104', name: 'INTRODUCTION TO ELECTRICAL AND ELECTRONICS ENGINEERING', semester: 1, branchCode: 'COMMON', scheme: '2024', credits: 4 },
  UCEST105: { code: 'UCEST105', name: 'ALGORITHMIC THINKING WITH PYTHON', semester: 1, branchCode: 'COMMON', scheme: '2024', credits: 4 },
  UCHUT128: { code: 'UCHUT128', name: 'LIFE SKILLS AND PROFESSIONAL COMMUNICATION', semester: 1, branchCode: 'COMMON', scheme: '2024', credits: 1 },
  UCSEM129: { code: 'UCSEM129', name: 'HEALTH AND WELLNESS', semester: 1, branchCode: 'COMMON', scheme: '2024', credits: 0, category: 'mandatory_non_credit' },
  UCHUT209: { code: 'UCHUT209', name: 'PROFESSIONAL ETHICS & SUSTAINABLE DEVELOPMENT', semester: 2, branchCode: 'COMMON', scheme: '2024', credits: 0, category: 'audit' },
};

export const KTU_2019_CORE_SUBJECT_NAMES: Record<string, string> = {
  // Civil Engineering (CE)
  CET201: 'MECHANICS OF SOLIDS',
  CET202: 'ENGINEERING GEOLOGY',
  CET203: 'FLUID MECHANICS AND HYDRAULICS',
  CET204: 'GEOTECHNICAL ENGINEERING I',
  CET205: 'SURVEYING AND GEOMATICS',
  CET206: 'TRANSPORTATION ENGINEERING',
  CEL201: 'CIVIL ENGINEERING PLANNING AND DRAFTING LAB',
  CEL202: 'MATERIAL TESTING LAB I',
  CEL203: 'SURVEYING LAB',
  CEL204: 'FLUID MECHANICS LAB',
  CET301: 'STRUCTURAL ANALYSIS I',
  CET302: 'STRUCTURAL ANALYSIS II',
  CET303: 'DESIGN OF CONCRETE STRUCTURES',
  CET304: 'ENVIRONMENTAL ENGINEERING',
  CET305: 'GEOTECHNICAL ENGINEERING II',
  CET306: 'DESIGN OF HYDRAULIC STRUCTURES',
  CEL331: 'MATERIALS TESTING LAB II',
  CEL332: 'TRANSPORTATION ENGINEERING LAB',
  CEQ413: 'SEMINAR',
  CET401: 'DESIGN OF STEEL STRUCTURES',
  CET402: 'QUANTITY SURVEYING AND VALUATION',

  // Computer Science & Engineering (CS)
  CST201: 'DISCRETE MATHEMATICAL STRUCTURES',
  CST202: 'COMPUTER ORGANIZATION AND ARCHITECTURE',
  CST203: 'LOGIC SYSTEM DESIGN',
  CST204: 'DATABASE MANAGEMENT SYSTEMS',
  CST205: 'OBJECT ORIENTED PROGRAMMING USING JAVA',
  CST206: 'OPERATING SYSTEMS',
  CSL201: 'DATA STRUCTURES LAB',
  CSL202: 'DIGITAL LAB',
  CSL203: 'OBJECT ORIENTED PROGRAMMING LAB',
  CSL204: 'OPERATING SYSTEMS LAB',
  CST301: 'FORMAL LANGUAGES AND AUTOMATA THEORY',
  CST302: 'COMPILER DESIGN',
  CST303: 'COMPUTER NETWORKS',
  CST304: 'COMPUTER GRAPHICS AND IMAGE PROCESSING',
  CST305: 'SYSTEM SOFTWARE',
  CST306: 'ALGORITHM ANALYSIS AND DESIGN',
  CST307: 'MICROPROCESSORS AND MICROCONTROLLERS',
  CST308: 'COMPREHENSIVE COURSE WORK',
  CST309: 'MANAGEMENT OF SOFTWARE SYSTEMS',
  CSL331: 'SYSTEM SOFTWARE AND MICROPROCESSORS LAB',
  CSL332: 'NETWORKING LAB',
  CSQ413: 'SEMINAR',
  CST401: 'ARTIFICIAL INTELLIGENCE',
  CST402: 'DISTRIBUTED COMPUTING',

  // Mechanical Engineering (ME)
  MET201: 'MECHANICS OF SOLIDS',
  MET202: 'ENGINEERING THERMODYNAMICS',
  MET203: 'MECHANICS OF FLUIDS',
  MET204: 'MANUFACTURING PROCESS',
  MET205: 'METALLURGY & MATERIAL SCIENCE',
  MET206: 'FLUID MACHINERY',
  MEL201: 'COMPUTER AIDED MACHINE DRAWING',
  MEL202: 'FM & HM LAB',
  MEL203: 'MATERIALS TESTING LAB',
  MEL204: 'MACHINE TOOLS LAB I',
  MET301: 'MECHANICS OF MACHINERY',
  MET302: 'HEAT & MASS TRANSFER',
  MET303: 'MACHINE TOOLS & METROLOGY',
  MET304: 'DYNAMICS & DESIGN OF MACHINERY',
  MET305: 'INDUSTRIAL & SYSTEMS ENGINEERING',
  MET306: 'ADVANCED MANUFACTURING ENGINEERING',
  MEL331: 'MACHINE TOOLS LAB II',
  MEL332: 'COMPUTER AIDED DESIGN & ANALYSIS LAB',
  MEQ413: 'SEMINAR',
  MET401: 'DESIGN OF MACHINE ELEMENTS',
  MET402: 'MECHATRONICS',

  // Mechatronics Engineering (MC)
  MCT201: 'ENGINEERING MECHANICS',
  MCT202: 'CIRCUITS AND NETWORKS',
  MCT203: 'FLUID MECHANICS AND MACHINERY',
  MCT204: 'ANALOG ELECTRONICS',
  MCT205: 'METALLURGY & MATERIAL SCIENCE',
  MCT206: 'DIGITAL ELECTRONICS',
  MCL201: 'FLUID MECHANICS LAB',
  MCL202: 'ANALOG ELECTRONICS LAB',
  MCL203: 'DIGITAL ELECTRONICS LAB',
  MCL204: 'MACHINE TOOLS LAB',
  MCT301: 'CONTROL SYSTEMS',
  MCT302: 'MICROPROCESSORS AND MICROCONTROLLERS',
  MCT303: 'SENSOR TECHNOLOGY',
  MCT304: 'HYDRAULICS AND PNEUMATICS',
  MCT305: 'ROBOTICS',
  MCT306: 'INDUSTRIAL AUTOMATION',
  MCL331: 'MICROPROCESSOR & MICROCONTROLLER LAB',
  MCL332: 'ROBOTICS AND AUTOMATION LAB',
  MCQ413: 'SEMINAR',
  MCT401: 'COMPUTER INTEGRATED MANUFACTURING',
  MCT402: 'MEMS AND MICROSYSTEMS',
};

export const KTU_STANDARD_SUBJECT_NAMES: Record<string, string> = {
  ...KTU_2019_CORE_SUBJECT_NAMES,
  ...Object.fromEntries(
    Object.entries(KTU_STANDARD_SUBJECT_CATALOG).map(([k, v]) => [k, v.name])
  ),
};

export const KTU_CANONICAL_CREDITS: Record<string, number> = {
  // 2019 Scheme
  MAT101: 4,
  MAT102: 4,
  PHT100: 4,
  PHT110: 4,
  CYT100: 4,
  EST100: 3,
  EST110: 3,
  EST120: 4,
  EST130: 4,
  EST102: 4,
  HUN101: 0,
  HUN102: 0,
  PHL120: 1,
  CYL120: 1,
  ESL120: 1,
  ESL130: 1,
  MCN201: 0,
  MCN202: 0,
  MCN301: 0,
  MCN401: 0,
  HUT200: 2,
  HUT300: 3,
  HUT310: 3,
  // 2015 Scheme
  MA101: 4,
  MA102: 4,
  PH100: 4,
  CY100: 4,
  BE100: 4,
  BE110: 3,
  BE101: 3,
  BE102: 3,
  BE103: 3,
  PH110: 1,
  CY110: 1,
  MA201: 4,
  MA202: 4,
  HS200: 3,
  HS210: 0,
  HS300: 3,
  // 2024 Scheme
  GYMAT101: 3,
  GXMAT101: 3,
  GYMAT201: 3,
  GAPHT121: 4,
  GBPHT121: 4,
  GXCYT122: 4,
  GXEST103: 3,
  GXEST104: 4,
  UCEST105: 4,
  UCHUT128: 1,
  UCSEM129: 0,
  UCHUT209: 0,
};

export const KTU_CANONICAL_CREDITS_BY_SCHEME: Record<KtuScheme, Record<string, number>> = {
  '2015': {
    MA101: 4,
    MA102: 4,
    PH100: 4,
    CY100: 4,
    BE100: 4,
    BE110: 3,
    BE101: 3,
    BE102: 3,
    BE103: 3,
    PH110: 1,
    CY110: 1,
    MA201: 4,
    MA202: 4,
    HS200: 3,
    HS210: 0,
    HS300: 3,
  },
  '2019': {
    MAT101: 4,
    MAT102: 4,
    PHT100: 4,
    PHT110: 4,
    CYT100: 4,
    EST100: 3,
    EST110: 3,
    EST120: 4,
    EST130: 4,
    EST102: 4,
    HUN101: 0,
    HUN102: 0,
    PHL120: 1,
    CYL120: 1,
    ESL120: 1,
    ESL130: 1,
    MCN201: 0,
    MCN202: 0,
    MCN301: 0,
    MCN401: 0,
    HUT200: 2,
    HUT300: 3,
    HUT310: 3,
  },
  '2024': {
    GYMAT101: 3,
    GXMAT101: 3,
    GYMAT201: 3,
    GAPHT121: 4,
    GBPHT121: 4,
    GXCYT122: 4,
    GXEST103: 3,
    GXEST104: 4,
    UCEST105: 4,
    UCHUT128: 1,
    UCSEM129: 0,
    UCHUT209: 0,
  },
};

export const COMMON_FIRST_YEAR_SWAPPABLE_CODES = new Set<string>([
  'EST100',
  'EST110',
  'EST120',
  'EST130',
  'ESL120',
  'ESL130',
  'PHT100',
  'PHT110',
  'CYT100',
  'PHL120',
  'CYL120',
  'PH100',
  'CY100',
  'BE100',
  'BE110',
  'PH110',
  'CY110',
]);

