"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import Button from "./Button";
import ErrorBanner from "./ErrorBanner";
import styles from "./LoadError.module.css";

/** A failed load is its own state: it never looks like "nothing here yet". */
export default function LoadError({ title, message }: { title: string; message: string }) {
  const router = useRouter();
  const [retrying, startRetry] = useTransition();

  return (
    <div className={styles.wrapper}>
      <div className={styles.card}>
        <ErrorBanner title={title}>{message}</ErrorBanner>
        <div className={styles.action}>
          <Button
            variant="primary"
            disabled={retrying}
            onClick={() => startRetry(() => router.refresh())}
          >
            Intentar de nuevo
          </Button>
        </div>
      </div>
    </div>
  );
}
