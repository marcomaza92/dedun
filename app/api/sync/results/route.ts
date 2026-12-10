import { NextResponse } from "next/server";
import { createCatalogClient } from "@/lib/catalog/save";
import { hasSyncToken } from "@/lib/sync/auth";
import { parseResults } from "@/lib/sync/protocol";
import { saveResults } from "@/lib/sync/repository";

// Takes what `pnpm sync:prices` read from Dino and saves it to the shared catalog.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A full batch of real products is about 150 kB. */
const MAX_BODY_CHARS = 1_000_000;

export async function POST(request: Request) {
  if (!hasSyncToken(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) {
    return NextResponse.json({ error: "too-large" }, { status: 413 });
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  const results = parseResults(body);
  if (!results) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }

  try {
    await saveResults(createCatalogClient(), results);
  } catch (error) {
    console.error("[sync] could not save the results", error);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
  return NextResponse.json({ saved: results.length });
}
