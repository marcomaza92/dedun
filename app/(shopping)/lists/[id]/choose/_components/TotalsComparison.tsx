import { STORE_IDS, type StoreId } from "@/lib/stores/types";
import { formatMoney, plural } from "../../../_lib/format";
import { dinoPriceAge, NOT_SYNCED_MESSAGE } from "../../../_lib/pricing-copy";
import type { Comparison } from "../_lib/choices";
import type { ChoiceItem } from "../_lib/model";
import { STORE_NAMES } from "./StoreName";
import styles from "./TotalsComparison.module.css";
import { AlertCircle, BadgeCheck, PiggyBank } from "./icons";

/** Past this many, the combined card counts products instead of naming them. */
const NAMED = 5;

const lower = (item: ChoiceItem) => item.name.charAt(0).toLowerCase() + item.name.slice(1);

const joined = (words: string[]) =>
  words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} y ${words.at(-1)}`;

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "Leche en Carrefour; yerba y huevos en Dino." */
function whereToBuy(from: Record<StoreId, ChoiceItem[]>): string {
  const used = STORE_IDS.filter((store) => from[store].length > 0).sort(
    (a, b) => from[a].length - from[b].length,
  );
  if (used.length === 0) return "";
  if (used.length === 1) return `Todo en ${STORE_NAMES[used[0]]}.`;
  const named = used.reduce((count, store) => count + from[store].length, 0) <= NAMED;
  const parts = used.map(
    (store) =>
      `${
        named ? joined(from[store].map(lower)) : plural(from[store].length, "producto", "productos")
      } en ${STORE_NAMES[store]}`,
  );
  return `${capitalized(named ? parts.join("; ") : joined(parts))}.`;
}

const missingLabel = (missing: ChoiceItem[]) =>
  `${missing.length === 1 ? "Falta" : "Faltan"}: ${joined(missing.map(lower))}`;

/** The age of the oldest Dino price among these products. */
function dinoAge(items: ChoiceItem[]) {
  const oldest = items.flatMap((item) => item.pricedAt?.dino ?? []).sort(
    (a, b) => Date.parse(a) - Date.parse(b),
  )[0];
  return oldest ? dinoPriceAge(oldest) : null;
}

type CardProps = {
  id: string;
  title: string;
  total: number;
  cheapest: boolean;
  description: string;
  missing: ChoiceItem[];
  /** Missing only because the Dino price has not been synced yet. */
  unsynced?: ChoiceItem[];
  age?: ReturnType<typeof dinoAge>;
  saving?: number;
};

function Card({
  id,
  title,
  total,
  cheapest,
  description,
  missing,
  unsynced = [],
  age,
  saving,
}: CardProps) {
  return (
    <section
      className={`${styles.card} ${cheapest ? styles.best : ""}`}
      aria-labelledby={`totals-${id}`}
    >
      <h3 id={`totals-${id}`} className={styles.title}>
        {title}
      </h3>
      <p className={styles.amount}>{formatMoney(total)}</p>
      {cheapest && (
        <p className={`${styles.chip} ${styles.cheapest}`}>
          <BadgeCheck size={18} />
          Más barato
        </p>
      )}
      <div className={styles.details}>
        {description && <p className={styles.description}>{description}</p>}
        {age && (
          <p className={age.old ? `${styles.chip} ${styles.missing}` : styles.description}>
            {age.label}
          </p>
        )}
        {!!saving && (
          <p className={`${styles.chip} ${styles.saving}`}>
            <PiggyBank size={18} />
            Ahorrás {formatMoney(saving)}
          </p>
        )}
        {missing.length > 0 && (
          <p className={`${styles.chip} ${styles.missing}`}>
            <AlertCircle size={18} />
            {missingLabel(missing)}
          </p>
        )}
        {unsynced.length > 0 && (
          <p className={`${styles.chip} ${styles.missing}`}>
            <AlertCircle size={18} />
            {NOT_SYNCED_MESSAGE}: {joined(unsynced.map(lower))}
          </p>
        )}
      </div>
    </section>
  );
}

/** D-04 "Comparing Store Totals": both stores combined, then each on its own. */
export default function TotalsComparison({
  comparison,
  unsynced,
}: {
  comparison: Comparison;
  /** Ids of products whose Dino price has not been synced yet. */
  unsynced: ReadonlySet<string>;
}) {
  const { chosen, combined, stores, cheapest, saving } = comparison;
  return (
    <div className={styles.cards}>
      <Card
        id="combined"
        title="Combinando las dos"
        total={combined.total}
        cheapest={cheapest === "combined"}
        description={whereToBuy(combined.from)}
        missing={combined.missing}
        age={dinoAge(combined.from.dino)}
        saving={cheapest === "combined" ? saving : 0}
      />
      {STORE_IDS.map((store) => {
        const { total, missing } = stores[store];
        const has = chosen.length - missing.length;
        const waiting = store === "dino" ? missing.filter((item) => unsynced.has(item.id)) : [];
        return (
          <Card
            key={store}
            id={store}
            title={`Todo en ${STORE_NAMES[store]}`}
            total={total}
            cheapest={cheapest === store}
            description={
              missing.length === 0
                ? chosen.length === 1
                  ? "Tiene el producto."
                  : `Tiene los ${chosen.length} productos.`
                : has === 0
                  ? "No suma ningún producto."
                  : `Suma solo ${plural(has, "producto", "productos")}.`
            }
            missing={missing.filter((item) => !waiting.includes(item))}
            unsynced={waiting}
            age={store === "dino" ? dinoAge(chosen) : null}
          />
        );
      })}
    </div>
  );
}
