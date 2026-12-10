"use client";

import { downloadFile } from "../_lib/download";
import { useSessionHistory } from "../_lib/sessions";
import Button from "./Button";
import ErrorBanner from "./ErrorBanner";
import { Download } from "./icons";

/**
 * The old calculator kept its sessions in this browser. Until they can be
 * imported (DEV-05), let the user take them out as a file.
 */
export default function OldSessions() {
  const sessions = useSessionHistory();
  if (sessions === "loading") return null;
  if (sessions === "error") {
    return (
      <ErrorBanner title="No pudimos leer el archivo anterior">
        No se puede leer lo que está guardado en este navegador.
      </ErrorBanner>
    );
  }
  if (sessions.length === 0) return null;

  return (
    <Button
      variant="link"
      onClick={() =>
        downloadFile(
          JSON.stringify(sessions, null, 2),
          "grocery-sessions.json",
          "application/json",
        )
      }
    >
      <Download size={20} /> Descargar archivo anterior
    </Button>
  );
}
