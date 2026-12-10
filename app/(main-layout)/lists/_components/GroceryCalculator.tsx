"use client";

import { useMemo, useState } from "react";
import { parseCsv, toCsv } from "../_lib/csv";
import { downloadFile } from "../_lib/download";
import { importJson, saveSession, useSessionHistory } from "../_lib/sessions";
import type { GroceryList, GroceryRow } from "../_lib/types";
import { usePricing } from "../_lib/usePricing";
import GroceryTable from "./GroceryTable";
import PricingProgress from "./PricingProgress";
import SessionArchive from "./SessionArchive";
import Summary from "./Summary";
import Toolbar from "./Toolbar";
import styles from "./GroceryCalculator.module.css";

const EMPTY_LIST: GroceryList = { people: [], rows: [] };
// The calculator is one local list until lists move to the database (DEV-03).
const CALCULATOR_LIST_ID = "calculator";

const GroceryCalculator = () => {
  const [{ people, rows }, setList] = useState<GroceryList>(EMPTY_LIST);
  const [notice, setNotice] = useState("");
  const history = useSessionHistory();
  const pricingItems = useMemo(
    () => rows.map(({ id, name }) => ({ id, name })),
    [rows],
  );
  const pricing = usePricing(CALCULATOR_LIST_ID, pricingItems);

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
      setNotice(`Se cargó “${result.session.name}”`);
    } else if (result.kind === "archive") {
      setNotice(
        `Archivo importado: agregadas ${result.added}, omitidas ${result.skipped}`,
      );
    } else {
      setNotice("Ese archivo no es una sesión ni un archivo válido");
    }
  };

  return (
    <section className={styles.page}>
      <div className={styles.heading}>
        <h1>Calculadora de compras</h1>
        <p>Importación CSV · reparto por persona</p>
      </div>
      <SessionArchive
        history={history}
        hasDraft={rows.length > 0 || people.length > 0}
        onCreate={addRow}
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
      <PricingProgress pricing={pricing} />
      <p className={styles.hint}>
        Formato CSV — columnas: name, category, quantity, unit price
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
