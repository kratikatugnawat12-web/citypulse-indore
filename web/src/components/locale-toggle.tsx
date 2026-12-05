"use client";

import { Languages } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { apiFetch } from "@/lib/api";

interface LocaleToggleProps {
  isAuthenticated?: boolean;
}

export function LocaleToggle({ isAuthenticated = false }: LocaleToggleProps) {
  const locale = useLocale();
  const t = useTranslations("app");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const nextLocale = locale === "hi" ? "en" : "hi";

  function handleSwitch() {
    document.cookie = `cp_locale=${nextLocale}; path=/; max-age=31536000; samesite=lax`;
    if (isAuthenticated) {
      apiFetch("/api/auth/me/locale", {
        method: "PATCH",
        body: { locale: nextLocale },
        skipRefresh: true,
      }).catch(() => {});
    }
    startTransition(() => {
      router.refresh();
    });
  }

  return (
    <button
      type="button"
      onClick={handleSwitch}
      disabled={pending}
      aria-label={t("switchLocaleAria")}
      data-testid="locale-toggle"
      className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-line-subtle bg-surface-raised px-2.5 font-mono text-[11px] text-ink-secondary transition-all duration-200 hover:border-gold hover:bg-surface-panel hover:text-forest disabled:opacity-50"
    >
      <Languages className="h-3.5 w-3.5" strokeWidth={1.5} />
      <span>{t("switchLocale")}</span>
    </button>
  );
}
