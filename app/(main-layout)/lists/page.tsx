import type { Metadata } from "next";
import GroceryCalculator from "./_components/GroceryCalculator";

export const metadata: Metadata = {
  title: "Lists | Dedun",
  description: "Grocery calculator with per-person distribution",
};

export default function Lists() {
  return <GroceryCalculator />;
}
