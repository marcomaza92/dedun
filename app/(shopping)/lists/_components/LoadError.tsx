"use client";

import Button from "./Button";
import ErrorBanner from "./ErrorBanner";
import styles from "./LoadError.module.css";

/** A failed load is its own state: it never looks like "nothing here yet". */
export default function LoadError({ title, message }: { title: string; message: string }) {
  return (
    <div className={styles.wrapper}>
      <div className={styles.card}>
        <ErrorBanner title={title}>{message}</ErrorBanner>
        <div className={styles.action}>
          {/* A full reload: `router.refresh` sometimes leaves the error up (DED-53). */}
          <Button variant="primary" onClick={() => window.location.reload()}>
            Intentar de nuevo
          </Button>
        </div>
      </div>
    </div>
  );
}
