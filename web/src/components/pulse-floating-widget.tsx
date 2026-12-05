"use client";

import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { EDITORIAL_EASE } from "@/components/motion-primitives";
import { PulseAssistantPanel } from "@/components/pulse-assistant-panel";
import { PulseAiCrest } from "@/components/pulse-rich-blocks";

export function PulseFloatingWidget() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // Close with Escape
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  // Hide floating widget on the dedicated full-screen /assistant page
  if (pathname === "/assistant" || pathname.startsWith("/assistant/")) {
    return null;
  }

  return (
    <div className="fixed bottom-4 right-4 z-40 sm:bottom-5 sm:right-5">
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.96 }}
            transition={{ duration: 0.28, ease: EDITORIAL_EASE }}
            className="mb-3 h-[min(76vh,620px)] w-[calc(100vw-2rem)] sm:w-[440px]"
          >
            <PulseAssistantPanel mode="floating" onClose={() => setOpen(false)} />
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex justify-end">
        <motion.button
          type="button"
          onClick={() => setOpen((v) => !v)}
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.97 }}
          aria-expanded={open}
          aria-label={open ? "Close PulseAI Assistant" : "Open PulseAI Assistant"}
          data-testid="pulseai-floating-btn"
          className="group inline-flex h-12 items-center gap-2.5 rounded-sm border border-gold/65 bg-forest px-4 text-ivory shadow-forest-panel transition-colors hover:bg-forest-hover"
        >
          {open ? (
            <X className="h-4 w-4 text-gold-bright" strokeWidth={1.8} />
          ) : (
            <PulseAiCrest className="h-5 w-5 transition-transform duration-300 group-hover:rotate-12" />
          )}
          <div className="text-left">
            <div className="font-serif text-sm font-medium leading-none tracking-tight text-ivory">
              PulseAI
            </div>
            <div className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-gold-bright">
              {open ? "Close Assistant" : "Urban Intelligence"}
            </div>
          </div>
        </motion.button>
      </div>
    </div>
  );
}
