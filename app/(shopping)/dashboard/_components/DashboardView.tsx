import Link from "next/link";
import screen from "../../lists/_components/Screen.module.css";
import type { Dashboard } from "../_lib/model";
import frame from "./DashboardFrame.module.css";
import DashboardHeader from "./DashboardHeader";
import EmptyBlock from "./EmptyBlock";
import PriceChanges from "./PriceChanges";
import Section from "./Section";
import Spending from "./Spending";
import Tips from "./Tips";
import { Chart, PiggyBank, Receipt, ThumbsUp } from "./icons";

export default function DashboardView({ data, name }: { data: Dashboard; name: string }) {
  const { priceChanges, spending, tips } = data;
  const hasChanges = priceChanges.rows.length > 0;
  const hasTips = tips !== null && tips.length > 0;
  const allEmpty = !hasChanges && !spending && tips === null;

  return (
    <div className={screen.screen}>
      <DashboardHeader name={name} />
      <main className={`${frame.page} ${allEmpty ? frame.allEmpty : ""}`}>
        <Section
          id="prices"
          className={frame.prices}
          title="Cómo cambiaron tus precios"
          subtitle={
            hasChanges
              ? `Los 5 productos que más usás: ${priceChanges.month} contra ${priceChanges.previousMonth}, en el mismo súper.`
              : undefined
          }
        >
          {hasChanges ? (
            <PriceChanges {...priceChanges} />
          ) : (
            <EmptyBlock
              icon={<Chart />}
              title="Falta un mes de precios"
              description="Todavía no hay información suficiente para comparar precios. Volvé el mes que viene."
            />
          )}
        </Section>

        <Section
          id="spending"
          className={frame.spending}
          title="En qué gastás más"
          subtitle={spending ? "Según las compras que marcaste." : undefined}
        >
          {spending ? (
            <Spending {...spending} />
          ) : (
            <EmptyBlock
              icon={<Receipt />}
              title="Todavía no hay compras"
              description="Todavía no hay información suficiente para mostrar esto."
            />
          )}
        </Section>

        <Section
          id="tips"
          className={frame.tips}
          title="Para gastar menos la próxima"
          subtitle={hasTips ? "Consejos según tus últimas compras." : undefined}
        >
          {hasTips ? (
            <Tips tips={tips} />
          ) : tips ? (
            <EmptyBlock
              icon={<ThumbsUp />}
              title="Venís comprando bien"
              description="No encontramos nada más barato esta vez."
            />
          ) : (
            <EmptyBlock
              icon={<PiggyBank />}
              title="Todavía no hay consejos de ahorro"
              description="Poné precio a una lista y marcala como comprada."
            />
          )}
        </Section>
      </main>
      <div className={frame.footer}>
        <Link href="/lists" className={frame.action}>
          Ir a mis listas
        </Link>
      </div>
    </div>
  );
}
