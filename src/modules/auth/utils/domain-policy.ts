export const ALLOWED_EMAIL_DOMAIN = "@sece.ac.in";

/**
 * Enforces institutional `@sece.ac.in` email addresses for sign-in and session access.
 */
export function isAllowedInstitutionalEmail(email: string | null | undefined): boolean {
  const normalized = email?.trim().toLowerCase() ?? "";
  return normalized.length > ALLOWED_EMAIL_DOMAIN.length && normalized.endsWith(ALLOWED_EMAIL_DOMAIN);
}
