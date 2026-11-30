import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// Without this, twMerge reads `text-label-md` as a colour and drops `text-primary-foreground`.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        {
          text: [
            "display-lg", "headline-lg", "headline-md", "headline-sm", "title-md",
            "body-lg", "body-md", "body-sm", "label-md", "label-sm",
          ],
        },
      ],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Trim a string value and enforce a maximum length. Returns empty string for non-strings. */
export function sanitize(value: unknown, maxLen = 255): string {
  if (value === null || value === undefined) return "";
  return String(value).trim().slice(0, maxLen);
}

/** Basic email format validation. */
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/** Check a string matches an alphanumeric reference format (letters, digits, hyphens). */
export function isValidRef(ref: string): boolean {
  return /^[A-Za-z0-9\-]{3,30}$/.test(ref);
}

/** Normalize appointment refs: trim, uppercase, remove spaces/hyphens (APT-202606297 → APT202606297). */
export function normalizeAppointmentReference(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s-]/g, "");
}
