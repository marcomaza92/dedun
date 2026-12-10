import { STORE_IDS } from "@/lib/stores/types";
import { formatMoney, formatUnitPrice, plural } from "../../../_lib/format";
import { dinoPriceAge } from "../../../_lib/pricing-copy";
import type { Option } from "../_lib/options";
import StoreName, { STORE_NAMES } from "./StoreName";
import styles from "./OptionCard.module.css";
import { BadgeCheck, Check, History, Package, Ruler } from "./icons";

type Props = {
  option: Option;
  cheapest: boolean;
  selected: boolean;
  /** When the price was saved, for a store that could not be asked just now. */
  savedAt?: string;
  onSelect: () => void;
};

export default function OptionCard({ option, cheapest, selected, savedAt, onSelect }: Props) {
  const { product, unitPrice, timesBought, otherSize } = option;
  const age = savedAt ? dinoPriceAge(savedAt) : null;
  const other = STORE_IDS.find((store) => store !== product.store)!;

  return (
    <button type="button" className={styles.card} aria-pressed={selected} onClick={onSelect}>
      <span className={styles.picture} aria-hidden="true">
        <Package />
      </span>
      <span className={styles.body}>
        <span className={styles.name}>{product.name}</span>
        {(cheapest || timesBought > 0 || otherSize || age) && (
          <span className={styles.badges}>
            {cheapest && (
              <span className={`${styles.badge} ${styles.cheapest}`}>
                <BadgeCheck size={16} /> Más barato
              </span>
            )}
            {timesBought > 0 && (
              <span className={`${styles.badge} ${styles.bought}`}>
                <History size={16} /> La compraste {plural(timesBought, "vez", "veces")}
              </span>
            )}
            {otherSize && (
              <span className={`${styles.badge} ${styles.size}`}>
                <Ruler size={16} /> Otro tamaño: {otherSize}
              </span>
            )}
            {age && (
              <span className={`${styles.badge} ${age.old ? styles.old : styles.age}`}>
                <History size={16} /> {age.label}
              </span>
            )}
          </span>
        )}
        <span className={styles.footer}>
          <StoreName store={product.store} />
          <span className={styles.prices}>
            <span className={styles.price}>{formatMoney(product.price)}</span>
            <span className={styles.unitPrice}>
              {unitPrice ? formatUnitPrice(unitPrice) : "Tamaño desconocido"}
            </span>
          </span>
        </span>
        {selected && (
          <span className={styles.chosen}>
            <Check size={18} />
            {product.barcode ? `Elegido. También lo buscamos en ${STORE_NAMES[other]}.` : "Elegido."}
          </span>
        )}
      </span>
      <span className={styles.radio} aria-hidden="true">
        {selected && <Check size={16} />}
      </span>
    </button>
  );
}
