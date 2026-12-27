import type { NextRequest } from "next/server";
import { requireVaultAuth } from "@/lib/server/auth";
import { getVaultTree } from "@/lib/server/github";
import { jsonOk, routeErrorResponse } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/**
 * GET /api/tree[?refresh=1]
 * Returns the vault's recursive Git tree (filtered to hide `.obsidian`,
 * `.git`, `node_modules` and other dot-paths). Cached briefly in memory.
 */
export async function GET(req: NextRequest): Promise<Response> {
  const authResult = await requireVaultAuth(req);
  if (!authResult.ok) return authResult.response;

  try {
    const refresh = req.nextUrl.searchParams.get("refresh") === "1";
    const tree = await getVaultTree(authResult.octokit, { refresh });
    return jsonOk(tree);
  } catch (error) {
    return routeErrorResponse(error);
  }
}
