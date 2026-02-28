import { NextRequest, NextResponse } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];

/** CORS: comma-separated origins, e.g. https://panel-tau-beige.vercel.app,https://localhost:3000. Use * to allow any. */
function getCorsHeaders(request: NextRequest): Record<string, string> {
  const allowed = process.env.CORS_ORIGINS?.trim();
  const origin = request.headers.get("origin") ?? "";
  const allowOrigin =
    !allowed || allowed === "*"
      ? "*"
      : allowed.split(",").map((o) => o.trim()).includes(origin)
        ? origin
        : allowed.split(",")[0]?.trim() ?? "*";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
  };
}

function jsonWithCors(
  data: object,
  init: { status: number; headers?: Record<string, string> },
  request: NextRequest
): NextResponse {
  const headers = new Headers(init.headers);
  Object.entries(getCorsHeaders(request)).forEach(([k, v]) => headers.set(k, v));
  return NextResponse.json(data, { ...init, headers });
}

function getConvexClient() {
  const url = process.env.CONVEX_URL_SERVER;
  if (!url) {
    throw new Error("CONVEX_URL_SERVER must be set");
  }
  return new ConvexHttpClient(url);
}

/**
 * OPTIONS /api/upload — CORS preflight
 */
export async function OPTIONS(request: NextRequest) {
  const headers = new Headers(getCorsHeaders(request));
  return new NextResponse(null, { status: 204, headers });
}

/**
 * POST /api/upload
 * Accepts multipart/form-data with a single file field "file".
 * Uploads to Convex storage and returns { storageId, url }.
 * url is the full image URL — store it in MongoDB and use it as the image src
 * as-is; no base URL or URL structuring needed.
 */
export async function POST(request: NextRequest) {
  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.includes("multipart/form-data")) {
      return jsonWithCors(
        { error: "Content-Type must be multipart/form-data" },
        { status: 400 },
        request
      );
    }

    const formData = await request.formData();
    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return jsonWithCors(
        { error: "Missing or invalid 'file' field" },
        { status: 400 },
        request
      );
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      return jsonWithCors(
        { error: `File too large. Max size: ${MAX_FILE_SIZE_BYTES / 1024 / 1024}MB` },
        { status: 400 },
        request
      );
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return jsonWithCors(
        { error: `Invalid file type. Allowed: ${ALLOWED_TYPES.join(", ")}` },
        { status: 400 },
        request
      );
    }

    const client = getConvexClient();
    const uploadUrl = await client.mutation(api.images.generateUploadUrl, {});

    const uploadResponse = await fetch(uploadUrl, {
      method: "POST",
      headers: { "Content-Type": file.type },
      body: file,
    });

    if (!uploadResponse.ok) {
      const text = await uploadResponse.text();
      console.error("[image-server] Convex upload failed:", uploadResponse.status, text);
      return jsonWithCors(
        { error: "Upload to storage failed" },
        { status: 502 },
        request
      );
    }

    const body = (await uploadResponse.json()) as { storageId?: Id<"_storage"> };
    const storageId = body?.storageId;
    if (!storageId) {
      return jsonWithCors(
        { error: "No storageId in upload response" },
        { status: 502 },
        request
      );
    }

    const baseUrl = process.env.IMAGE_SERVER_URL;
    if (!baseUrl) {
      return jsonWithCors(
        { error: "IMAGE_SERVER_URL must be set" },
        { status: 500 },
        request
      );
    }
    const url = `${baseUrl}/api/image/${storageId}`;

    return jsonWithCors({ storageId, url }, { status: 200 }, request);
  } catch (err) {
    console.error("[image-server] Upload error:", err);
    const message = err instanceof Error ? err.message : "Upload failed";
    return jsonWithCors({ error: message }, { status: 500 }, request);
  }
}
