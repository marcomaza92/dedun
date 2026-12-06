import type { Metadata } from "next";
import GroceryCalculator from "./_components/GroceryCalculator";

export const metadata: Metadata = {
  title: "Listas | Dedun",
  description: "Calculadora de compras con reparto por persona",
};

export default function Lists() {
  return <GroceryCalculator />;
}
