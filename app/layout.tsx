import type { Metadata } from "next";
import { Nunito } from "next/font/google";
import { cookies } from "next/headers";
import { THEME_COOKIE, themeAttribute } from "@/lib/theme";
import "./globals.css";

const nunitoSans = Nunito({
  variable: "--font-nunito",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Dedun",
  description: "Tu asistente de compras",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const theme = themeAttribute((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <html lang="es" className={nunitoSans.variable} data-theme={theme}>
      <body>{children}</body>
    </html>
  );
}
