"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import { useState, type ReactNode } from "react";
import { PaperGrainOverlay } from "@/components/editorial-visuals";
import { PulseFloatingWidget } from "@/components/pulse-floating-widget";

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnWindowFocus: false,
            staleTime: 30_000,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <PaperGrainOverlay />
        {children}
        <PulseFloatingWidget />
      </MotionConfig>
    </QueryClientProvider>
  );
}
