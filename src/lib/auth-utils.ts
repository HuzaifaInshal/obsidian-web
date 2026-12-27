/**
 * Case-insensitive allow-list check for the single GitHub account that may
 * access this vault. Reads ALLOWED_GITHUB_USERNAME at runtime on the server.
 */
export function getAllowedGithubUsername(): string | null {
  const allowed = process.env.ALLOWED_GITHUB_USERNAME?.trim().toLowerCase();
  return allowed ? allowed : null;
}

export function isAllowedGithubLogin(login: string | null | undefined): boolean {
  const allowed = getAllowedGithubUsername();
  if (!allowed || typeof login !== "string") return false;
  const normalized = login.trim().toLowerCase();
  return normalized.length > 0 && normalized === allowed;
}
