import type { NextRequest } from "next/server";
import { refreshVaultSession } from "@/lib/server/auth";
import { jsonOk } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/auth/refresh
 * Refreshes an expiring GitHub OAuth access token and re-issues the encrypted
 * Auth.js session cookie. Called by the browser API client after a data route
 * answers `401 REFRESH_REQUIRED`; calls are serialised across tabs so GitHub's
 * rotating refresh token is only exchanged once.
 */
export async function POST(req: NextRequest): Promise<Response> {
  const result = await refreshVaultSession(req);
  if (!result.ok) return result.response;

  const response = jsonOk({ ok: true, refreshed: result.refreshed });
  if (result.cookie) {
    response.cookies.set(result.cookie.name, result.cookie.value, result.cookie.options);
  }
  return response;
}
