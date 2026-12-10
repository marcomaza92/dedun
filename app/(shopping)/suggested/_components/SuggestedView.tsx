"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import EmptyState from "@/app/_components/EmptyState";
import Button from "../../lists/_components/Button";
import ErrorBanner from "../../lists/_components/ErrorBanner";
import screen from "../../lists/_components/Screen.module.css";
import { plural } from "../../lists/_lib/format";
import { createSuggestedList, fetchSuggested, saveSeasonRules } from "../_lib/actions";
import { quantities } from "../_lib/derive";
import type { NewListRow, StartOption, Suggested } from "../_lib/model";
import { monthName, type SeasonRule } from "../_lib/season";
import Footer from "./Footer";
import SeasonEditor from "./SeasonEditor";
import SeasonSummary from "./SeasonSummary";
import StartOptions from "./StartOptions";
import SuggestedHeader from "./SuggestedHeader";
import styles from "./SuggestedView.module.css";
import SuggestionCard from "./SuggestionCard";
import { CalendarClock } from "./icons";

const KEY = ["suggested"];
const TITLE = "Lista sugerida";

type Props = { initial: Suggested; name: string };

export default function SuggestedView({ initial, name }: Props) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: KEY, queryFn: () => fetchSuggested(), initialData: initial });
  // In the address, so the browser's back button leaves the season factors.
  const editing = useSearchParams().get("view") === "season";
  const openedHere = useRef(false);
  /** What the user changed by hand, by product. */
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [start, setStart] = useState<StartOption["kind"]>("list");

  const create = useMutation({
    mutationFn: async ({ month, rows }: { month: number; rows: NewListRow[] }) => {
      const id = await createSuggestedList(month, rows);
      if (!id) throw new Error("not created");
      return id;
    },
    onSuccess: (id) => router.push(`/lists/${id}`),
  });
  // Stays disabled after success, until the new list opens.
  const creating = create.isPending || create.isSuccess;

  const showList = () => {
    if (openedHere.current) {
      openedHere.current = false;
      window.history.back();
    } else {
      window.history.replaceState(null, "", "/suggested");
    }
  };

  const save = useMutation({
    mutationFn: async (changes: SeasonRule[]) => {
      if (changes.length > 0 && !(await saveSeasonRules(changes))) throw new Error("not saved");
    },
    onSuccess: async (_result, changes) => {
      await queryClient.cancelQueries({ queryKey: KEY });
      queryClient.setQueryData<Suggested>(KEY, (before) => {
        if (before?.kind !== "ready") return before;
        const kept = before.rules.filter(
          (rule) =>
            !changes.some((c) => c.category === rule.category && c.month === rule.month),
        );
        return { ...before, rules: [...kept, ...changes] };
      });
      void queryClient.invalidateQueries({ queryKey: KEY });
      showList();
    },
  });

  if (data.kind === "no-purchases") {
    return (
      <div className={screen.screen}>
        <SuggestedHeader title={TITLE} name={name} />
        <main className={styles.empty}>
          <EmptyState
            icon={<CalendarClock />}
            title="Todavía no hay información suficiente para sugerirte una lista."
            description="Marcá una lista como comprada para empezar."
            action={{ label: "Ir a mis listas", href: "/lists" }}
          />
        </main>
      </div>
    );
  }

  const { month, candidates, rules, measureNames } = data;

  if (editing) {
    return (
      <SeasonEditor
        name={name}
        initialMonth={month}
        rules={rules}
        saving={save.isPending}
        failed={save.isError}
        onSave={(changes) => save.mutate(changes)}
        onBack={() => {
          save.reset();
          showList();
        }}
      />
    );
  }

  const error = create.isError && (
    <ErrorBanner title="No pudimos crear la lista">Revisá tu conexión e intentá de nuevo.</ErrorBanner>
  );
  const createButton = (rows: NewListRow[]) => (
    <Footer>
      <Button
        variant="primary"
        disabled={creating || rows.length === 0}
        onClick={() => create.mutate({ month, rows })}
      >
        {rows.length === 0
          ? "Crear lista"
          : `Crear lista con ${plural(rows.length, "producto", "productos")}`}
      </Button>
    </Footer>
  );

  if (candidates.length === 0) {
    const option = data.options.find((o) => o.kind === start) ?? data.options[0];
    return (
      <div className={screen.screen}>
        <SuggestedHeader title={TITLE} name={name} />
        <main className={styles.start}>
          {error}
          <StartOptions
            options={data.options}
            selected={option?.kind}
            onSelect={setStart}
            hasPattern={data.hasPattern}
            month={month}
          />
        </main>
        {option && createButton(option.rows)}
      </div>
    );
  }

  const shown = candidates.filter((candidate) => !removed.has(candidate.key));
  const rows = shown.map((candidate) => ({
    name: candidate.name,
    category: candidate.category,
    quantity: chosen[candidate.key] ?? quantities(candidate, rules, month).suggested,
    measureId: candidate.measureId,
  }));

  return (
    <div className={screen.screen}>
      <SuggestedHeader title={TITLE} name={name} />
      <main className={styles.page}>
        {error}
        <div className={styles.layout}>
          <SeasonSummary
            month={month}
            rules={rules}
            onEdit={() => {
              save.reset();
              openedHere.current = true;
              window.history.pushState(null, "", "/suggested?view=season");
              window.scrollTo(0, 0);
            }}
          />
          <section className={styles.list} aria-labelledby="suggestions-heading">
            <h2 id="suggestions-heading" className={styles.heading}>
              Para {monthName(month)} · {plural(shown.length, "producto", "productos")}
            </h2>
            {shown.length === 0 ? (
              <div className={styles.allRemoved}>
                <p>Quitaste todas las sugerencias.</p>
                <Button variant="link" onClick={() => setRemoved(new Set())}>
                  Volver a mostrarlas
                </Button>
              </div>
            ) : (
              <ul className={styles.grid}>
                {shown.map((candidate) => (
                  <li key={candidate.key}>
                    <SuggestionCard
                      candidate={candidate}
                      measure={candidate.measureId ? measureNames[candidate.measureId] : undefined}
                      rules={rules}
                      month={month}
                      chosen={chosen[candidate.key]}
                      onQuantity={(quantity) =>
                        setChosen((before) => ({ ...before, [candidate.key]: quantity }))
                      }
                      onRemove={() => setRemoved((before) => new Set(before).add(candidate.key))}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </main>
      {createButton(rows)}
    </div>
  );
}
