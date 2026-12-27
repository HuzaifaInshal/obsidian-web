import type { NextRequest } from "next/server";
import { requireVaultAuth } from "@/lib/server/auth";
import { getVaultTree } from "@/lib/server/github";
import { jsonOk, routeErrorResponse } from "@/lib/server/http";
import { buildVaultGraph, findBacklinks, searchVault } from "@/lib/server/search";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * GET /api/search
 *
 * Query modes:
 *  - `?q=text`             filename matches (fast; tree only)
 *  - `?q=text&content=1`   filename + note-content matches (scans text blobs)
 *  - `?backlink=Note+Name` notes that contain a `[[Note Name]]` wikilink
 *  - `?graph=1`            nodes + wikilink edges for the graph view
 *
 * Optional: `limit` (1–200, default 60), `refresh=1` to bypass the tree cache.
 * Encrypted `.mdenc` files are never fetched or indexed for content.
 */
export async function GET(req: NextRequest): Promise<Response> {
  const authResult = await requireVaultAuth(req);
  if (!authResult.ok) return authResult.response;

  try {
    const params = req.nextUrl.searchParams;
    const refresh = params.get("refresh") === "1";
    const tree = await getVaultTree(authResult.octokit, { refresh });
    const graph = params.get("graph");
    const backlink = params.get("backlink");

    if (graph === "1" || graph === "true") {
      const result = await buildVaultGraph(authResult.octokit, tree.entries, {
        treeTruncated: tree.truncated,
      });
      return jsonOk(result);
    }

    if (backlink !== null) {
      const result = await findBacklinks(authResult.octokit, tree.entries, {
        title: backlink,
        treeTruncated: tree.truncated,
      });
      return jsonOk(result);
    }

    const query = params.get("q") ?? "";
    const includeContent = params.get("content") === "1" || params.get("content") === "true";
    const rawLimit = Number(params.get("limit") ?? "60");
    const limit = Number.isFinite(rawLimit) ? rawLimit : 60;

    const result = await searchVault(authResult.octokit, tree.entries, {
      query,
      includeContent,
      limit,
      treeTruncated: tree.truncated,
    });
    return jsonOk(result);
  } catch (error) {
    return routeErrorResponse(error);
  }
}
