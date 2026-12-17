import { z } from 'zod';

export function isSafeHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return (u.protocol === 'http:' || u.protocol === 'https:') && !u.username && !u.password;
  } catch {
    return false;
  }
}

export function hasUnsafeUrlChars(value: string): boolean {
  if (/[\\\s]/.test(value)) return true;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export const safeHttpUrl = z.url().refine(isSafeHttpUrl, 'http/httpsのURLを入力してください');

export function isEbayHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'ebay.com' || host.endsWith('.ebay.com');
}

export function isEbayUrl(value: string): boolean {
  if (!isSafeHttpUrl(value)) return false;
  try {
    return isEbayHost(new URL(value).hostname);
  } catch {
    return false;
  }
}

export function localDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function dayDiff(laterDay: string, earlierDay: string): number {
  const later = Date.parse(laterDay + 'T00:00:00Z');
  const earlier = Date.parse(earlierDay + 'T00:00:00Z');
  if (!Number.isFinite(later) || !Number.isFinite(earlier)) return Number.NaN;
  return Math.round((later - earlier) / 86400000);
}
