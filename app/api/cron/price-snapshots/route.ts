import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseSnapshotRepository } from "@/lib/snapshots/repository";
import { runPriceSnapshots } from "@/lib/snapshots/run";
import { getStoreAdapters } from "@/lib/stores";

// Weekly price snapshot, started by Vercel Cron (see vercel.json). Cron sends
// `Authorization: Bearer $CRON_SECRET`; anything else is refused, and with no
// secret configured the route refuses everyone rather than running open.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The job stops itself at 240 s (DEFAULT_BUDGET_MS); the rest is for the last write.
export const maxDuration = 300;

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

function isAuthorized(request: NextRequest, secret: string): boolean {
  const header = request.headers.get("authorization") ?? "";
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("[snapshots] CRON_SECRET is not set; refusing to run");
    return NextResponse.json({ error: "not-configured" }, { status: 503 });
  }
  if (!isAuthorized(request, secret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    console.error("[snapshots] Supabase URL or service role key is missing");
    return NextResponse.json({ error: "not-configured" }, { status: 503 });
  }

  const stores = await runPriceSnapshots({
    adapters: getStoreAdapters(),
    repository: createSupabaseSnapshotRepository({ url, serviceRoleKey }),
    signal: request.signal,
  });

  for (const store of stores) {
    if (store.status !== "complete") console.error("[snapshots]", JSON.stringify(store));
  }
  // 200 even when partial: the next run finishes it. Failures show in the log and body.
  return NextResponse.json({ ok: stores.every((s) => s.status === "complete"), stores });
}
