import Providers from "./Providers";

export default function ShoppingLayout({ children }: { children: React.ReactNode }) {
  return <Providers>{children}</Providers>;
}
