"use client";

import { useState } from "react";
import { parseCsv, toCsv } from "../_lib/csv";
import { downloadFile } from "../_lib/download";
import { importJson, saveSession, useSessions } from "../_lib/sessions";
import type { GroceryList, GroceryRow } from "../_lib/types";
import GroceryTable from "./GroceryTable";
import SessionArchive from "./SessionArchive";
import Summary from "./Summary";
import Toolbar from "./Toolbar";
import styles from "./GroceryCalculator.module.css";

const EMPTY_LIST: GroceryList = { people: [], rows: [] };

const GroceryCalculator = () => {
  const [{ people, rows }, setList] = useState<GroceryList>(EMPTY_LIST);
  const [notice, setNotice] = useState("");
  const sessions = useSessions();

  const addPerson = (name: string) => {
    const id = crypto.randomUUID();
    setList((list) => ({
      people: [...list.people, { id, name }],
      rows: list.rows.map((row) => ({
        ...row,
        distribution: { ...row.distribution, [id]: 0 },
      })),
    }));
  };

  const removePerson = (id: string) => {
    setList((list) => ({
      people: list.people.filter((person) => person.id !== id),
      rows: list.rows.map((row) => {
        const distribution = { ...row.distribution };
        delete distribution[id];
        return { ...row, distribution };
      }),
    }));
  };

  const addRow = () => {
    setList((list) => ({
      ...list,
      rows: [
        ...list.rows,
        {
          id: crypto.randomUUID(),
          name: "",
          category: "",
          quantity: 0,
          unitPrice: 0,
          distribution: Object.fromEntries(
            list.people.map((person) => [person.id, 0]),
          ),
        },
      ],
    }));
  };

  const updateRow = (id: string, changes: Partial<GroceryRow>) => {
    setList((list) => ({
      ...list,
      rows: list.rows.map((row) =>
        row.id === id ? { ...row, ...changes } : row,
      ),
    }));
  };

  const removeRow = (id: string) => {
    setList((list) => ({
      ...list,
      rows: list.rows.filter((row) => row.id !== id),
    }));
  };

  const importCsvFile = async (file: File) => {
    const list = parseCsv(await file.text());
    if (list) setList(list);
    setNotice("");
  };

  const importJsonFile = async (file: File) => {
    const result = importJson(await file.text());
    if (result.kind === "session") {
      const { people, rows } = result.session;
      setList({ people, rows });
      setNotice(`Loaded “${result.session.name}”`);
    } else if (result.kind === "archive") {
      setNotice(
        `Archive imported: ${result.added} added, ${result.skipped} skipped`,
      );
    } else {
      setNotice("That file is not a valid session or archive");
    }
  };

  return (
    <section className={styles.page}>
      <div className={styles.heading}>
        <h1>Grocery Calculator</h1>
        <p>CSV import · distribution by person</p>
      </div>
      <SessionArchive
        sessions={sessions}
        onLoad={({ people, rows }) => setList({ people, rows })}
      />
      <Summary people={people} rows={rows} />
      <Toolbar
        people={people}
        hasRows={rows.length > 0}
        onAddPerson={addPerson}
        onRemovePerson={removePerson}
        onAddRow={addRow}
        onImportCsv={importCsvFile}
        onImportJson={importJsonFile}
        onExportCsv={() =>
          downloadFile(
            toCsv({ people, rows }),
            `grocery-${Date.now()}.csv`,
            "text/csv",
          )
        }
        onSaveSession={(name) => saveSession({ name, people, rows })}
      />
      <p className={styles.hint}>
        CSV format — name, category, quantity, unit price
      </p>
      <p className={styles.notice} role="status">
        {notice}
      </p>
      <GroceryTable
        people={people}
        rows={rows}
        onUpdateRow={updateRow}
        onRemoveRow={removeRow}
      />
    </section>
  );
};

export default GroceryCalculator;
