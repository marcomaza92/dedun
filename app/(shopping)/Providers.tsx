"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";

export default function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Lists can change on another device: ask again on every visit and
            // when the tab gets focus, and never show a copy from a past visit.
            gcTime: 0,
            refetchOnMount: "always",
            refetchOnWindowFocus: "always",
            retry: 1,
          },
        },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
