"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { priceListBatch } from "@/lib/pricing/actions";
import { createIndexedDbStorage } from "@/lib/pricing/storage";
import { runPricing, summarize } from "@/lib/pricing/run";
import type {
  ItemPricing,
  PauseReason,
  PricingItem,
  PricingProgress,
  PricingRunResult,
  PricingStorage,
} from "@/lib/pricing/types";

export type PricingStatus = "idle" | "running" | "paused" | "incomplete" | "complete";

export interface PricingView {
  status: PricingStatus;
  progress: PricingProgress;
  reason?: PauseReason;
  /** False when results could not be written to the browser and will not survive a reload. */
  saved: boolean;
  /** False until what an earlier visit saved has been read. */
  loaded: boolean;
  results: ReadonlyMap<string, ItemPricing>;
  start: () => void;
  cancel: () => void;
}

const NO_RESULTS: ReadonlyMap<string, ItemPricing> = new Map();

/**
 * Prices a list and keeps the answers in the browser. Starting again resumes:
 * saved answers are loaded first, so only what is missing is asked.
 */
export function usePricing(listId: string, items: readonly PricingItem[]): PricingView {
  const [results, setResults] = useState<ReadonlyMap<string, ItemPricing>>(NO_RESULTS);
  const [running, setRunning] = useState(false);
  const [last, setLast] = useState<PricingRunResult>();
  const [batch, setBatch] = useState({ done: 0, total: 0 });
  const [saved, setSaved] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const storage = useRef<PricingStorage>(undefined);
  const controller = useRef<AbortController>(undefined);
  const runningRef = useRef(false);

  const getStorage = useCallback(() => (storage.current ??= createIndexedDbStorage()), []);

  // Show what an earlier visit already priced, so "Continuar" is honest about what is left.
  useEffect(() => {
    let cancelled = false;
    getStorage()
      .load(listId)
      .then((stored) => {
        if (!cancelled) setResults((current) => (current.size > 0 ? current : stored));
      })
      .catch(() => {
        if (!cancelled) setSaved(false);
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
      controller.current?.abort();
    };
  }, [listId, getStorage]);

  const progress = useMemo(
    () => summarize(items, results, batch),
    [items, results, batch],
  );

  const start = useCallback(() => {
    if (runningRef.current) return;
    runningRef.current = true;
    const abort = new AbortController();
    controller.current = abort;
    setRunning(true);
    setLast(undefined);
    runPricing({
      listId,
      items,
      priceBatch: priceListBatch,
      storage: getStorage(),
      signal: abort.signal,
      onProgress: (next, current) => {
        setBatch({ done: next.batch, total: next.batches });
        setResults(new Map(current));
      },
    })
      .then((result) => {
        setLast(result);
        setSaved(result.saved);
      })
      .finally(() => {
        runningRef.current = false;
        setRunning(false);
      });
  }, [getStorage, items, listId]);

  const cancel = useCallback(() => controller.current?.abort(), []);

  let status: PricingStatus = "idle";
  if (running) status = "running";
  else if (last?.status === "paused") status = "paused";
  else if (progress.total > 0 && progress.done === progress.total) status = "complete";
  else if (progress.done + progress.failed > 0) status = "incomplete";

  return {
    status,
    progress,
    reason: last?.status === "paused" ? last.reason : undefined,
    saved,
    loaded,
    results,
    start,
    cancel,
  };
}
