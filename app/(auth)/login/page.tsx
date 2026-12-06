import type { Metadata } from "next";
import { safeNextPath } from "@/lib/auth/paths";
import LoginCard from "./_components/LoginCard";

export const metadata: Metadata = {
  title: "Ingresar | Dedun",
  description: "Ingresá a Dedun con tu cuenta de Google",
};

type SearchParams = Promise<{ error?: string; next?: string }>;

export default async function LoginPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const { error, next } = await searchParams;
  return <LoginCard next={safeNextPath(next)} failed={Boolean(error)} />;
}
