import type { NextRequest } from "next/server";
import { MAX_UPLOAD_BYTES } from "@/lib/constants";
import { bytesToBase64, isEncryptedPayload } from "@/lib/crypto";
import {
  getBaseName,
  getParentDir,
  isEncryptedPath,
  validateVaultPath,
} from "@/lib/paths";
import { requireVaultAuth } from "@/lib/server/auth";
import { getVaultConfig, invalidateTreeCache } from "@/lib/server/config";
import { readVaultFile } from "@/lib/server/github";
import { HttpError, getErrorStatus, jsonError, jsonOk, routeErrorResponse } from "@/lib/server/http";
import type { DeleteFileResponse, PutFileResponse } from "@/types/vault";

export const dynamic = "force-dynamic";

const SHA_PATTERN = /^[0-9a-f]{7,64}$/i;

async function readJsonBody(req: NextRequest): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }
  return body as Record<string, unknown>;
}

function normalizeSha(value: unknown, fieldName = "sha"): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") {
    throw new HttpError(400, `'${fieldName}' must be a string.`);
  }
  const sha = value.trim();
  if (!sha) return undefined;
  if (!SHA_PATTERN.test(sha)) {
    throw new HttpError(400, `'${fieldName}' is not a valid Git object SHA.`);
  }
  return sha;
}

function normalizeMessage(value: unknown, fallback: string): string {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.replace(/\s+/g, " ").trim().slice(0, 200);
  }
  return fallback;
}

/**
 * GET /api/file?path=folder/note.md
 * Returns the decoded content plus the blob `sha` needed for updates/deletes.
 */
export async function GET(req: NextRequest): Promise<Response> {
  const authResult = await requireVaultAuth(req);
  if (!authResult.ok) return authResult.response;

  try {
    const rawPath = req.nextUrl.searchParams.get("path");
    const validated = validateVaultPath(rawPath);
    if (!validated.ok) return jsonError(validated.error, 400, "INVALID_PATH");

    const file = await readVaultFile(authResult.octokit, validated.path);
    return jsonOk(file);
  } catch (error) {
    return routeErrorResponse(error);
  }
}

/**
 * PUT /api/file
 * Body: { path, content, sha?, message? }
 * Creates (no sha) or updates (with sha) a file via the GitHub Contents API.
 * `.mdenc` files must contain a valid encrypted envelope — the server never
 * sees plaintext or passwords.
 */
export async function PUT(req: NextRequest): Promise<Response> {
  const authResult = await requireVaultAuth(req);
  if (!authResult.ok) return authResult.response;

  try {
    const body = await readJsonBody(req);
    const rawPath = body.path;
    const allowGitkeep =
      typeof rawPath === "string" && /(^|\/)\.gitkeep$/.test(rawPath.trim());
    const validated = validateVaultPath(rawPath, { allowGitkeep });
    if (!validated.ok) return jsonError(validated.error, 400, "INVALID_PATH");
    const path = validated.path;

    if (typeof body.content !== "string") {
      return jsonError("Missing 'content' string.", 400, "INVALID_CONTENT");
    }
    const content = body.content;
    const bytes = new TextEncoder().encode(content);
    if (bytes.byteLength > MAX_UPLOAD_BYTES) {
      return jsonError(
        "This note is too large to commit (GitHub's Contents API accepts files up to 1 MB).",
        413,
        "TOO_LARGE",
      );
    }

    const sha = normalizeSha(body.sha);
    const isGitkeep = path.endsWith("/.gitkeep");
    const encrypted = isEncryptedPath(path);

    // Zero-knowledge guard: never allow plaintext to be committed to a .mdenc path.
    if (encrypted) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(content);
      } catch {
        return jsonError(
          "Encrypted notes must contain a valid encrypted .mdenc JSON payload. Encrypt the note in the browser before saving.",
          400,
          "INVALID_MDENEC",
        );
      }
      if (!isEncryptedPayload(parsed)) {
        return jsonError(
          "Encrypted notes must contain a valid AES-256-GCM .mdenc payload (v, alg, salt, iv, data).",
          400,
          "INVALID_MDENEC",
        );
      }
    }

    const fileName = getBaseName(path);
    const fallbackMessage = isGitkeep
      ? `chore: create folder ${getParentDir(path)}`
      : `${sha ? "docs: update" : "docs: create"} ${fileName}`;
    const message = normalizeMessage(body.message, fallbackMessage);

    const { owner, repo, branch } = getVaultConfig();
    const { data } = await authResult.octokit.repos.createOrUpdateFileContents({
      owner,
      repo,
      path,
      message,
      content: bytesToBase64(bytes),
      branch,
      ...(sha ? { sha } : {}),
    });

    invalidateTreeCache();

    const result: PutFileResponse = {
      path: data.content?.path ?? path,
      sha: data.content?.sha ?? "",
      commitSha: data.commit.sha ?? "",
      message: data.commit.message ?? message,
    };
    return jsonOk(result);
  } catch (error) {
    return routeErrorResponse(error);
  }
}

/**
 * DELETE /api/file
 * Body: { path, sha?, message? }
 * Deletes a file via the GitHub Contents API. If `sha` is omitted the current
 * blob sha is looked up first.
 */
export async function DELETE(req: NextRequest): Promise<Response> {
  const authResult = await requireVaultAuth(req);
  if (!authResult.ok) return authResult.response;

  try {
    const body = await readJsonBody(req);
    const validated = validateVaultPath(body.path);
    if (!validated.ok) return jsonError(validated.error, 400, "INVALID_PATH");
    const path = validated.path;

    const { owner, repo, branch } = getVaultConfig();
    let sha = normalizeSha(body.sha);

    if (!sha) {
      const { data } = await authResult.octokit.repos.getContent({
        owner,
        repo,
        path,
        ref: branch,
      });
      if (Array.isArray(data) || data.type !== "file") {
        return jsonError("This path is not a file.", 400, "INVALID_PATH");
      }
      sha = data.sha;
    }

    const message = normalizeMessage(
      body.message,
      `docs: delete ${getBaseName(path)}`,
    );

    try {
      const { data } = await authResult.octokit.repos.deleteFile({
        owner,
        repo,
        path,
        message,
        sha,
        branch,
      });
      invalidateTreeCache();
      const result: DeleteFileResponse = {
        ok: true,
        path,
        commitSha: data.commit.sha ?? "",
        message: data.commit.message ?? message,
      };
      return jsonOk(result);
    } catch (error) {
      // GitHub returns 404/422 when the sha is stale or already deleted.
      const status = getErrorStatus(error);
      if (status === 404) {
        return jsonError(
          "The file no longer exists on GitHub. Refresh the vault to update your tree.",
          404,
          "NOT_FOUND",
        );
      }
      throw error;
    }
  } catch (error) {
    return routeErrorResponse(error);
  }
}

// Keep Next.js from trying to prerender this route at build time.
export const runtime = "nodejs";
