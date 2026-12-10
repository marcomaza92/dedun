import { NextResponse } from "next/server";
import { createCatalogClient } from "@/lib/catalog/save";
import { hasSyncToken } from "@/lib/sync/auth";
import { readQueue } from "@/lib/sync/repository";

// What `pnpm sync:prices` should look up on Dino: typed product names and
// barcodes, with nothing about who typed them.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!hasSyncToken(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await readQueue(createCatalogClient()));
  } catch (error) {
    console.error("[sync] could not read the queue", error);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
