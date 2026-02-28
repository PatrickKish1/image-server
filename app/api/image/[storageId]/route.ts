import { NextRequest, NextResponse } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

function getConvexClient() {
  const url = process.env.CONVEX_URL_SERVER;
  if (!url) {
    throw new Error("CONVEX_URL_SERVER must be set");
  }
  return new ConvexHttpClient(url);
}

/**
 * GET /api/image/[storageId]
 * Serves the image by redirecting to Convex. The full URL to this route (e.g.
 * https://your-image-server.com/api/image/k57abc...) is the same URL returned
 * from POST /api/upload — store that single url in MongoDB and use it as the
 * image src; no base URL or URL structuring needed on the client.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ storageId: string }> }
) {
  try {
    const { storageId } = await params;
    if (!storageId) {
      return NextResponse.json({ error: "Missing storageId" }, { status: 400 });
    }

    const client = getConvexClient();
    const imageUrl = await client.query(api.images.getImageUrl, {
      storageId: storageId as Id<"_storage">,
    });

    if (!imageUrl) {
      return NextResponse.json({ error: "Image not found" }, { status: 404 });
    }

    return NextResponse.redirect(imageUrl, 302);
  } catch (err) {
    console.error("[image-server] Get image error:", err);
    return NextResponse.json({ error: "Failed to get image" }, { status: 500 });
  }
}
