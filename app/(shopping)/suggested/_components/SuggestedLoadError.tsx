"use client";

import Button from "../../lists/_components/Button";
import ErrorBanner from "../../lists/_components/ErrorBanner";
import Footer from "./Footer";
import styles from "./SuggestedLoadError.module.css";

/** A failed load is its own state: it never looks like "not enough information". */
export default function SuggestedLoadError() {
  return (
    <>
      <main className={styles.page}>
        <ErrorBanner title="No pudimos armar tu lista sugerida">
          Revisá tu conexión e intentá de nuevo. Tus compras siguen guardadas.
        </ErrorBanner>
      </main>
      <Footer>
        {/* A full reload: `router.refresh` sometimes leaves the error up (DED-53). */}
        <Button variant="primary" onClick={() => window.location.reload()}>
          Intentar de nuevo
        </Button>
      </Footer>
    </>
  );
}
