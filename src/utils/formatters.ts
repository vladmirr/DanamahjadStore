// Currency and formatting utilities for Kurdish Sorani, Iraqi Dinar (IQD), and US Dollar (USD)
import { Currency } from '../types';

/**
 * Format number into US Dollar string (e.g. $1,450.00)
 */
export function formatUSD(amount: number | null | undefined): string {
  const val = Number(amount) || 0;
  return '$' + new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
}

/**
 * Format number into Iraqi Dinar string (e.g. 25,000 د.ع)
 */
export function formatIQD(amount: number | null | undefined): string {
  const val = Number(amount) || 0;
  return new Intl.NumberFormat('en-US').format(Math.round(val)) + ' د.ع';
}

/**
 * Format amount by its exact currency
 */
export function formatCurrency(
  amount: number | null | undefined,
  currency: Currency | string = 'IQD'
): string {
  if (currency === 'USD') {
    return formatUSD(amount);
  }
  return formatIQD(amount);
}

/**
 * Get currency symbol ($ or د.ع)
 */
export function getCurrencySymbol(currency: Currency | string = 'IQD'): string {
  return currency === 'USD' ? '$' : 'د.ع';
}

/**
 * Get Kurdish Sorani currency label
 */
export function getCurrencyLabel(currency: Currency | string = 'IQD'): string {
  return currency === 'USD' ? 'دۆلار ($ USD)' : 'دینار (د.ع IQD)';
}

/**
 * Clean floating-point precision artifacts (e.g. 99.85000000000001 -> 99.85)
 */
export function roundPrecision(num: number | null | undefined, decimals: number = 2): number {
  const val = Number(num);
  if (isNaN(val)) return 0;
  return Number(Math.round(Number(val + 'e' + decimals)) + 'e-' + decimals);
}

/**
 * Format raw number with comma separators (e.g. 1,500 or 99.85)
 * Strips floating-point noise like 99.85000000000001
 */
export function formatNumber(num: number | null | undefined, maxDecimals: number = 2): string {
  const val = Number(num);
  if (isNaN(val)) return '0';
  const cleanVal = roundPrecision(val, maxDecimals);
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: maxDecimals,
  }).format(cleanVal);
}

/**
 * Count decimal places in a numeric string or number (capped at 6 for safe integer scaling)
 */
export function getDecimalPlaces(val: string | number | null | undefined): number {
  if (val === null || val === undefined) return 0;
  const str = String(val).trim();
  const dotIdx = str.indexOf('.');
  if (dotIdx === -1) return 0;
  return Math.min(6, Math.max(0, str.length - dotIdx - 1));
}

/**
 * Sum decimal numbers cleanly using integer scaling to prevent floating-point artifacts
 * (e.g., 26.584 + 25.900 = 52.484 instead of 52.484000000000005 or rounding to 52.48).
 */
export function sumExactDecimals(
  items: Array<number | string | null | undefined>
): number {
  let maxScale = 0;
  const nums: number[] = [];

  for (const item of items) {
    const n = Number(item);
    if (!isNaN(n)) {
      nums.push(n);
      const dec = getDecimalPlaces(item);
      if (dec > maxScale) maxScale = dec;
    }
  }

  const scale = Math.min(6, Math.max(maxScale, 3));
  const factor = Math.pow(10, scale);
  let scaledSum = 0;
  for (const n of nums) {
    scaledSum += Math.round(n * factor);
  }
  return scaledSum / factor;
}

/**
 * Subtract two decimal numbers cleanly without floating-point artifacts (a - b)
 */
export function subtractExactDecimals(a: number, b: number): number {
  const scale = Math.min(6, Math.max(getDecimalPlaces(a), getDecimalPlaces(b), 3));
  const factor = Math.pow(10, scale);
  return (Math.round((Number(a) || 0) * factor) - Math.round((Number(b) || 0) * factor)) / factor;
}

/**
 * Format exact tonnage totals with thousand separators while preserving up to 6 decimals
 * (never truncates 3-decimal weights like 52.484 down to 52.48).
 */
export function formatExactTonnage(num: number | null | undefined): string {
  const val = Number(num);
  if (isNaN(val)) return '0';
  const cleanVal = roundPrecision(val, 6);
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 6,
  }).format(cleanVal);
}

/**
 * Build an Excel number format string matching the exact decimal places of a raw string
 * (e.g. "25.90" -> "#,##0.00", "25.900" -> "#,##0.000", "26" -> "#,##0").
 */
export function getExcelNumFmtForRaw(raw: string | number | undefined): string {
  const dec = getDecimalPlaces(raw);
  if (dec <= 0) return '#,##0';
  return `#,##0.${'0'.repeat(dec)}`;
}

/**
 * Format date into Kurdish friendly readable string
 */
export function formatDateKurdish(dateString: string): string {
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return dateString;

    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');

    return `${year}/${month}/${day} ${hours}:${minutes}`;
  } catch {
    return dateString;
  }
}

/**
 * Format short date (YYYY/MM/DD)
 */
export function formatShortDate(dateString: string): string {
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return dateString;
    return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
  } catch {
    return dateString;
  }
}

/**
 * Generate clean readable IDs
 */
export function generateInvoiceNumber(existingCount: number): string {
  const num = (existingCount + 1).toString().padStart(4, '0');
  const year = new Date().getFullYear();
  return `INV-${year}-${num}`;
}

export function generateVoucherNumber(existingCount: number): string {
  const num = (existingCount + 1).toString().padStart(4, '0');
  const year = new Date().getFullYear();
  return `REC-${year}-${num}`;
}

/**
 * Audio feedback synthesizer using native Web Audio API
 */
export function playSound(type: 'success' | 'click' | 'error' | 'delete') {
  try {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;

    if (type === 'success') {
      // Pleasant dual tone chime
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now); // D5
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.12); // A5
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.start(now);
      osc.stop(now + 0.35);
    } else if (type === 'click') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, now);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.start(now);
      osc.stop(now + 0.08);
    } else if (type === 'error') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.setValueAtTime(160, now + 0.1);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.start(now);
      osc.stop(now + 0.3);
    } else if (type === 'delete') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(300, now);
      osc.frequency.exponentialRampToValueAtTime(100, now + 0.18);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.start(now);
      osc.stop(now + 0.2);
    }
  } catch {
    // Ignore audio failures if browser blocks autoplay
  }
}

/**
 * Recursively removes all undefined keys and values from an object or array
 * so that Firebase Firestore setDoc/updateDoc never throws "Unsupported field value: undefined"
 */
export function cleanForFirestore<T>(data: T): T {
  if (data === null || data === undefined) return data;
  if (Array.isArray(data)) {
    return data.map((item) => cleanForFirestore(item)) as unknown as T;
  }
  if (typeof data === 'object' && !(data instanceof Date)) {
    const cleaned: Record<string, any> = {};
    for (const [key, value] of Object.entries(data as Record<string, any>)) {
      if (value !== undefined) {
        cleaned[key] = cleanForFirestore(value);
      }
    }
    return cleaned as T;
  }
  return data;
}

