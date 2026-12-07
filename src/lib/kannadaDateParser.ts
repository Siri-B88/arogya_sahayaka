import type { Department, Doctor, SlotPeriod } from '../types/hospital.ts';

export const IST_TIMEZONE = 'Asia/Kolkata';

/**
 * Returns YYYY-MM-DD for a Date in Asia/Kolkata timezone.
 */
export function getISTDateString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Returns HH:MM (24h) for current time in Asia/Kolkata timezone.
 */
export function getISTTimeString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const hour = parts.find((p) => p.type === 'hour')?.value ?? '09';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour}:${minute}`;
}

/**
 * Adds N calendar days to a YYYY-MM-DD string safely using UTC noon to avoid DST shifts.
 */
export function addDaysToDateString(baseDateStr: string, days: number): string {
  const [y, m, d] = baseDateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/**
 * Returns true if dateStr (YYYY-MM-DD) is strictly before today in Asia/Kolkata.
 */
export function isPastISTDate(dateStr: string, referenceNow: Date = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return true;
  const todayIST = getISTDateString(referenceNow);
  return dateStr < todayIST;
}

/**
 * Returns true if slot (dateStr + timeStr) is in the past in Asia/Kolkata.
 */
export function isPastISTSlot(dateStr: string, timeStr: string, referenceNow: Date = new Date()): boolean {
  const todayIST = getISTDateString(referenceNow);
  if (dateStr < todayIST) return true;
  if (dateStr > todayIST) return false;
  const nowTime = getISTTimeString(referenceNow);
  return timeStr <= nowTime;
}

export function getPeriodFromTime(timeStr: string): SlotPeriod {
  const hour = Number(timeStr.split(':')[0] ?? '9');
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

const WEEKDAY_MAP: Array<{ patterns: string[]; dayIndex: number }> = [
  { patterns: ['ಭಾನುವಾರ', 'ರವಿವಾರ', 'sunday'], dayIndex: 0 },
  { patterns: ['ಸೋಮವಾರ', 'monday'], dayIndex: 1 },
  { patterns: ['ಮಂಗಳವಾರ', 'tuesday'], dayIndex: 2 },
  { patterns: ['ಬುಧವಾರ', 'wednesday'], dayIndex: 3 },
  { patterns: ['ಗುರುವಾರ', 'thursday'], dayIndex: 4 },
  { patterns: ['ಶುಕ್ರವಾರ', 'friday'], dayIndex: 5 },
  { patterns: ['ಶನಿವಾರ', 'saturday'], dayIndex: 6 },
];

export interface ParsedKannadaDateTime {
  date: string | null;
  time: string | null;
  period: SlotPeriod | null;
}

/**
 * Extracts natural Kannada & English date/time expressions relative to Asia/Kolkata.
 */
export function parseKannadaDateTime(text: string, referenceNow: Date = new Date()): ParsedKannadaDateTime {
  const normalized = text.trim().toLowerCase();
  const todayStr = getISTDateString(referenceNow);
  let resolvedDate: string | null = null;

  // Explicit YYYY-MM-DD
  const isoMatch = normalized.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    resolvedDate = isoMatch[1];
  } else if (
    normalized.includes('ನಾಡಿದ್ದು') ||
    normalized.includes('naadiddu') ||
    normalized.includes('day after tomorrow')
  ) {
    resolvedDate = addDaysToDateString(todayStr, 2);
  } else if (
    normalized.includes('ನಾಳೆ') ||
    normalized.includes('naale') ||
    normalized.includes('tomorrow')
  ) {
    resolvedDate = addDaysToDateString(todayStr, 1);
  } else if (
    normalized.includes('ಇಂದು') ||
    normalized.includes('ಈ ದಿನ') ||
    normalized.includes('ಇವತ್ತು') ||
    normalized.includes('ivattu') ||
    normalized.includes('today')
  ) {
    resolvedDate = todayStr;
  } else {
    // Check weekdays (e.g., ಮುಂದಿನ ಸೋಮವಾರ / next monday)
    const [y, m, d] = todayStr.split('-').map(Number);
    const currentDay = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
    for (const wd of WEEKDAY_MAP) {
      if (wd.patterns.some((p) => normalized.includes(p))) {
        let diff = (wd.dayIndex - currentDay + 7) % 7;
        if (diff === 0 || normalized.includes('ಮುಂದಿನ') || normalized.includes('next')) {
          if (diff === 0) diff = 7;
        }
        resolvedDate = addDaysToDateString(todayStr, diff);
        break;
      }
    }
  }

  // Time period extraction
  let resolvedPeriod: SlotPeriod | null = null;
  if (
    normalized.includes('ಬೆಳಿಗ್ಗೆ') ||
    normalized.includes('ಬೆಳಗ್ಗೆ') ||
    normalized.includes('beligge') ||
    normalized.includes('morning') ||
    normalized.includes('am')
  ) {
    resolvedPeriod = 'morning';
  } else if (
    normalized.includes('ಮಧ್ಯಾಹ್ನ') ||
    normalized.includes('madhyahna') ||
    normalized.includes('afternoon')
  ) {
    resolvedPeriod = 'afternoon';
  } else if (
    normalized.includes('ಸಂಜೆ') ||
    normalized.includes('sanje') ||
    normalized.includes('evening') ||
    normalized.includes('pm')
  ) {
    resolvedPeriod = 'evening';
  }

  // Explicit time extraction (e.g., 10:00, 11:30, 10 ಗಂಟೆ, 10 am, 4 pm)
  let resolvedTime: string | null = null;
  const hhmmMatch = normalized.match(/\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/i);
  if (hhmmMatch) {
    let h = Number(hhmmMatch[1]);
    const min = Number(hhmmMatch[2]);
    const ampm = hhmmMatch[3]?.toLowerCase();
    if (ampm === 'pm' && h < 12) h += 12;
    if (ampm === 'am' && h === 12) h = 0;
    if (!ampm && (resolvedPeriod === 'afternoon' || resolvedPeriod === 'evening') && h >= 1 && h <= 8) {
      h += 12;
    }
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
      resolvedTime = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
      resolvedPeriod = getPeriodFromTime(resolvedTime);
    }
  } else {
    const kannadaHourMatch = normalized.match(/\b(\d{1,2})\s*(?:ಗಂಟೆಗೆ|ಗಂಟೆ|ಕ್ಕೆ|am|pm|o'clock)(?![a-z0-9])/i);
    if (kannadaHourMatch) {
      let h = Number(kannadaHourMatch[1]);
      if (normalized.includes('pm') && h < 12) h += 12;
      if ((resolvedPeriod === 'afternoon' || resolvedPeriod === 'evening') && h >= 1 && h <= 8) {
        h += 12;
      }
      if (h >= 7 && h <= 21) {
        resolvedTime = `${String(h).padStart(2, '0')}:00`;
        resolvedPeriod = getPeriodFromTime(resolvedTime);
      }
    }
  }

  return {
    date: resolvedDate,
    time: resolvedTime,
    period: resolvedPeriod,
  };
}

export function matchDepartmentFromText(
  text: string,
  departments: Array<Pick<Department, 'departmentId' | 'nameEn' | 'nameKn' | 'keywords'>>
): string | null {
  const lower = text.trim().toLowerCase();
  for (const dept of departments) {
    if (
      lower.includes(dept.nameEn.toLowerCase()) ||
      lower.includes(dept.nameKn.toLowerCase())
    ) {
      return dept.departmentId;
    }
    if (dept.keywords?.some((kw) => lower.includes(kw.toLowerCase()))) {
      return dept.departmentId;
    }
  }
  return null;
}

export function matchDoctorFromText(
  text: string,
  doctors: Array<Pick<Doctor, 'doctorId' | 'nameEn' | 'nameKn'>>
): string | null {
  const lower = text.trim().toLowerCase();
  for (const doc of doctors) {
    const enLast = doc.nameEn.replace(/^dr\.?\s*/i, '').toLowerCase();
    const knLast = doc.nameKn.replace(/^ಡಾ\.?\s*/i, '').toLowerCase();
    if (
      lower.includes(doc.nameEn.toLowerCase()) ||
      lower.includes(doc.nameKn.toLowerCase()) ||
      (enLast.length > 3 && lower.includes(enLast)) ||
      (knLast.length > 3 && lower.includes(knLast))
    ) {
      return doc.doctorId;
    }
  }
  return null;
}

const KANNADA_MONTHS = [
  'ಜನವರಿ',
  'ಫೆಬ್ರವರಿ',
  'ಮಾರ್ಚ್',
  'ಏಪ್ರಿಲ್',
  'ಮೇ',
  'ಜೂನ್',
  'ಜುಲೈ',
  'ಆಗಸ್ಟ್',
  'ಸೆಪ್ಟೆಂಬರ್',
  'ಅಕ್ಟೋಬರ್',
  'ನವೆಂಬರ್',
  'ಡಿಸೆಂಬರ್',
];

const KANNADA_WEEKDAYS = [
  'ಭಾನುವಾರ',
  'ಸೋಮವಾರ',
  'ಮಂಗಳವಾರ',
  'ಬುಧವಾರ',
  'ಗುರುವಾರ',
  'ಶುಕ್ರವಾರ',
  'ಶನಿವಾರ',
];

export function formatDateDisplay(dateStr: string, lang: 'kn' | 'en'): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  if (lang === 'en') {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'UTC',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(dt);
  }
  const wd = KANNADA_WEEKDAYS[dt.getUTCDay()];
  const month = KANNADA_MONTHS[m - 1];
  return `${d} ${month} ${y} (${wd})`;
}

export function formatTimeDisplay(timeStr: string, lang: 'kn' | 'en'): string {
  const [hStr, mStr] = timeStr.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const minPart = m === 0 ? '' : `:${String(m).padStart(2, '0')}`;
  if (lang === 'en') {
    const suffix = h >= 12 ? 'PM' : 'AM';
    return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
  }
  const periodKn = h < 12 ? 'ಬೆಳಿಗ್ಗೆ' : h < 17 ? 'ಮಧ್ಯಾಹ್ನ' : 'ಸಂಜೆ';
  return `${periodKn} ${h12}${minPart}`;
}
