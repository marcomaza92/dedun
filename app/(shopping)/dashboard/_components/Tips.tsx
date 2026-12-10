import { sizeLabel } from "../../lists/[id]/choose/_lib/options";
import { Store } from "../../favorites/_components/icons";
import { formatMoney, formatUnitPrice } from "../../lists/_lib/format";
import type { Tip } from "../_lib/model";
import styles from "./Tips.module.css";
import { Package, PiggyBank, Split, Tag } from "./icons";
import { STORE_NAMES } from "./stores";

function content(tip: Tip) {
  switch (tip.kind) {
    case "split":
      return {
        icon: <Split size={18} />,
        label: "Comprar en los dos",
        title: "Repartí la compra entre Dino y Carrefour",
        body: "En tu última compra, cada producto en el súper donde sale menos.",
        saving: formatMoney(tip.saving),
      };
    case "store":
      return {
        icon: <Store size={18} />,
        label: "Otro súper",
        title: tip.name,
        body: `En ${STORE_NAMES[tip.cheaper.store]} sale ${formatMoney(tip.cheaper.price)}. En ${STORE_NAMES[tip.usual.store]}, ${formatMoney(tip.usual.price)}.`,
        saving: formatMoney(tip.saving),
      };
    case "brand":
      return {
        icon: <Tag size={18} />,
        label: "Otra marca",
        title: `${tip.category}: probá ${tip.name}`,
        body: `${formatUnitPrice(tip.unitPrice)}, contra ${formatMoney(tip.than.price)} de ${tip.than.brand}.`,
        saving: formatUnitPrice({ price: tip.saving, per: tip.unitPrice.per }),
      };
    case "size":
      return {
        icon: <Package size={18} />,
        label: "Tamaño más grande",
        title: tip.name,
        body: `${formatUnitPrice(tip.unitPrice)}, contra ${formatMoney(tip.than.price)} el de ${sizeLabel(tip.than.size)}.`,
        saving: formatUnitPrice({ price: tip.saving, per: tip.unitPrice.per }),
      };
  }
}

/** Keeps "$" on the same line as its number. */
const unbroken = (text: string) => text.replaceAll("$ ", "$\u00a0");

export default function Tips({ tips }: { tips: Tip[] }) {
  return (
    <ul className={styles.tips}>
      {tips.map((tip) => {
        const { icon, label, title, body, saving } = content(tip);
        return (
          <li
            key={tip.kind}
            className={`${styles.tip} ${tip.kind === "split" ? styles.highlight : ""}`}
          >
            <p className={styles.label}>
              {icon} {label}
            </p>
            <h3 className={styles.title}>{title}</h3>
            <p className={styles.body}>{unbroken(body)}</p>
            <p className={styles.saving}>
              <PiggyBank size={18} /> Ahorrás {unbroken(saving)}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
