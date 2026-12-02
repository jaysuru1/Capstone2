/** Password policy used for admin creation and password changes. */
export function passwordProblems(pw: string): string[] {
  const problems: string[] = [];
  if (pw.length < 12) problems.push("at least 12 characters");
  if (pw.length > 72) problems.push("at most 72 characters");
  if (!/[a-z]/.test(pw)) problems.push("a lowercase letter");
  if (!/[A-Z]/.test(pw)) problems.push("an uppercase letter");
  if (!/[0-9]/.test(pw)) problems.push("a number");
  if (!/[^A-Za-z0-9]/.test(pw)) problems.push("a symbol");
  return problems;
}

export function passwordError(pw: string): string | null {
  const p = passwordProblems(pw);
  return p.length ? `Password must contain ${p.join(", ")}.` : null;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Detects obvious personal identifiers in free text (emails, PH mobile numbers). */
export function containsPersonalIdentifier(text: string): boolean {
  return /[^\s@]+@[^\s@]+\.[^\s@]+/.test(text) || /(\+?63|0)9\d{2}[\s-]?\d{3}[\s-]?\d{4}/.test(text);
}
