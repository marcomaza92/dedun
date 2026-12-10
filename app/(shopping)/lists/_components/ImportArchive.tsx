"use client";

import { useRef, useState } from "react";
import { parseArchive } from "../_lib/archive";
import { today } from "../_lib/format";
import type { PurchaseImport } from "../_lib/model";
import { useSavedSessions } from "../_lib/sessions";
import Button from "./Button";
import ErrorBanner from "./ErrorBanner";
import ImportSheet from "./ImportSheet";
import { Upload } from "./icons";

type Archive = { sessions: PurchaseImport[]; source: string };

type Props = {
  /** Called when the preview closes, if it saved any purchase. */
  onImported: (count: number) => void;
};

/**
 * "Importar archivo anterior": previews what the old calculator left in this
 * browser, or a file exported from it.
 */
export default function ImportArchive({ onImported }: Props) {
  const saved = useSavedSessions();
  const [archive, setArchive] = useState<Archive | null>(null);
  const [problem, setProblem] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  // Reported only on closing: refreshing the history underneath an open preview
  // could swap the empty screen for the full one and take the preview with it.
  const imported = useRef(0);

  const close = () => {
    setArchive(null);
    if (imported.current > 0) onImported(imported.current);
    imported.current = 0;
  };

  const pickFile = () => fileInput.current?.click();

  const open = () => {
    setProblem("");
    if (Array.isArray(saved) && saved.length > 0) {
      setArchive({ sessions: saved, source: "este navegador" });
    } else {
      pickFile();
    }
  };

  const readFile = async (file: File) => {
    setProblem("");
    const sessions = parseArchive(await file.text().catch(() => ""), today());
    // A readable file replaces any open preview without closing it, for the
    // same reason `imported` is only reported on closing.
    if (sessions && sessions.length > 0) {
      setArchive({ sessions, source: file.name });
      return;
    }
    close();
    setProblem(
      sessions
        ? "Ese archivo no tiene sesiones con productos."
        : "Ese archivo no es un archivo de la calculadora anterior.",
    );
  };

  return (
    <>
      {saved === "error" && (
        <ErrorBanner title="No pudimos leer el archivo anterior">
          No se puede leer lo que está guardado en este navegador. Podés elegir un archivo.
        </ErrorBanner>
      )}
      {problem && <ErrorBanner title="No pudimos importar el archivo">{problem}</ErrorBanner>}
      <Button variant="link" onClick={open} disabled={saved === "loading"}>
        <Upload size={20} /> Importar archivo anterior
      </Button>
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        aria-label="Archivo anterior"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Allow selecting the same file again.
          event.target.value = "";
          if (file) void readFile(file);
        }}
      />
      {archive && (
        <ImportSheet
          // A new file starts a new preview.
          key={`${archive.source}:${archive.sessions.map((s) => s.key).join()}`}
          sessions={archive.sessions}
          source={archive.source}
          onPickFile={pickFile}
          onSaved={(count) => {
            imported.current += count;
          }}
          onClose={close}
        />
      )}
    </>
  );
}
