"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  ChevronDown,
  Clock,
  Keyboard,
  LogIn,
  LogOut,
  MapPin,
  Shield,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CityPulseEmblem } from "@/components/editorial-visuals";
import { LocaleToggle } from "@/components/locale-toggle";
import { EDITORIAL_EASE } from "@/components/motion-primitives";
import { formatCityTime, getActiveCity } from "@/config/city.config";
import { useCurrentUser, useLogout, useSystemStatus } from "@/lib/auth";
import { useDataSources } from "@/lib/layers";

interface TopStatusBarProps {
  onOpenShortcuts?: () => void;
}

export function TopStatusBar({ onOpenShortcuts }: TopStatusBarProps) {
  const t = useTranslations();
  const locale = useLocale();
  const city = getActiveCity();
  const { data: user, isLoading: userLoading } = useCurrentUser();
  const { data: sys, isLoading: sysLoading } = useSystemStatus();
  const { data: sources } = useDataSources();
  const logout = useLogout();

  const activeSources = (sources ?? []).filter((s) => s.status === "ok" && s.last_updated_at);
  const newestUpdate = activeSources
    .map((s) => s.last_updated_at as string)
    .sort()
    .at(-1);
  const [healthOpen, setHealthOpen] = useState(false);
  const [clock, setClock] = useState<string>("");

  useEffect(() => {
    const update = () => setClock(formatCityTime(new Date(), false));
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, []);

  const allUp = sys ? sys.services.every((s) => s.status === "up") : null;
  const cityDisplay = locale === "hi" ? city.nameHi : city.name;

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between border-b border-line-subtle bg-surface-raised/95 px-4 text-xs backdrop-blur-sm">
      <div className="flex items-center gap-3.5 overflow-hidden">
        <Link
          href="/"
          className="group flex items-center gap-2.5 text-forest transition-opacity hover:opacity-90"
        >
          <CityPulseEmblem className="h-7 w-7 shrink-0 transition-transform duration-300 group-hover:scale-105" />
          <div className="flex items-baseline gap-1.5">
            <span className="font-serif text-lg font-semibold tracking-tight text-forest">
              {t("app.name")}
            </span>
            <span className="hidden font-serif text-xs italic text-gold sm:inline">
              {cityDisplay}
            </span>
          </div>
        </Link>

        <span className="h-4 w-px bg-line-subtle" aria-hidden="true" />

        <div className="flex items-center gap-1.5 font-mono text-[11px] text-ink-secondary">
          <MapPin className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
          <span className="font-medium text-ink-primary sm:hidden">{cityDisplay}</span>
          <span className="hidden tabular-nums text-ink-muted sm:inline">
            {city.centerLat.toFixed(4)}N {city.centerLon.toFixed(4)}E
          </span>
        </div>

        <span className="hidden h-4 w-px bg-line-subtle md:inline-block" aria-hidden="true" />

        <span
          data-testid="topbar-data-freshness"
          className="hidden truncate font-mono text-[11px] tabular-nums text-ink-muted md:inline"
        >
          {activeSources.length > 0 && newestUpdate
            ? `Layers ${activeSources.length}/${sources?.length ?? 4} · ${formatCityTime(newestUpdate, false)}`
            : t("statusBar.dataFreshness")}
        </span>
      </div>

      <div className="flex items-center gap-2">
        {/* Live IST 24h clock */}
        <div className="hidden items-center gap-1.5 rounded-sm border border-line-subtle/80 bg-surface-base px-2.5 py-1 font-mono text-[11px] tabular-nums text-ink-secondary lg:flex">
          <Clock className="h-3.5 w-3.5 text-gold" strokeWidth={1.5} />
          <span>{clock || "--:--:-- IST"}</span>
        </div>

        {/* System Health Indicator */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setHealthOpen((v) => !v)}
            aria-expanded={healthOpen}
            className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-line-subtle bg-surface-base px-2.5 font-mono text-[11px] text-ink-secondary transition-all duration-200 hover:border-gold hover:bg-surface-panel hover:text-ink-primary"
          >
            <Activity
              className={`h-3.5 w-3.5 ${
                allUp === true
                  ? "text-sev-ok"
                  : allUp === false
                    ? "text-sev-critical"
                    : "text-ink-muted"
              }`}
              strokeWidth={1.6}
            />
            <span className="hidden sm:inline">
              {sysLoading
                ? t("statusBar.checking")
                : allUp
                  ? t("statusBar.systemHealthy")
                  : t("statusBar.systemDegraded")}
            </span>
            <ChevronDown
              className={`h-3 w-3 text-ink-muted transition-transform duration-200 ${
                healthOpen ? "rotate-180" : ""
              }`}
              strokeWidth={1.5}
            />
          </button>

          <AnimatePresence>
            {healthOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.98 }}
                transition={{ duration: 0.2, ease: EDITORIAL_EASE }}
                className="absolute right-0 top-10 w-68 rounded-sm border border-line-strong bg-surface-raised p-3 shadow-editorial-lg"
              >
                <div className="mb-2.5 flex items-center justify-between border-b border-line-subtle pb-2 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                  <span>{t("statusBar.lastChecked")}</span>
                  <span className="tabular-nums text-ink-secondary">
                    {sys ? formatCityTime(sys.checked_at, false) : "--"}
                  </span>
                </div>
                <div className="space-y-2">
                  {(sys?.services ?? []).map((svc) => (
                    <div
                      key={svc.name}
                      className="flex items-center justify-between font-mono text-[11px]"
                    >
                      <span className="text-ink-primary">
                        {t(`statusBar.services.${svc.name}` as never)}
                      </span>
                      <span className="flex items-center gap-2.5 tabular-nums">
                        <span className="text-ink-muted">
                          {svc.latency_ms !== null ? `${svc.latency_ms.toFixed(1)}ms` : "--"}
                        </span>
                        <span
                          className={`rounded-sm border px-1.5 py-0.5 text-[10px] font-medium ${
                            svc.status === "up"
                              ? "border-sev-ok/30 bg-forest-muted text-sev-ok"
                              : "border-sev-critical/30 bg-sev-critical/10 text-sev-critical"
                          }`}
                        >
                          {svc.status === "up"
                            ? t("statusBar.serviceUp")
                            : t("statusBar.serviceDown")}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {onOpenShortcuts && (
          <button
            type="button"
            onClick={onOpenShortcuts}
            aria-label={t("nav.shortcuts")}
            className="hidden h-8 items-center gap-1 rounded-sm border border-line-subtle bg-surface-base px-2.5 font-mono text-[11px] text-ink-muted transition-all duration-200 hover:border-gold hover:bg-surface-panel hover:text-ink-primary sm:inline-flex"
          >
            <Keyboard className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>?</span>
          </button>
        )}

        <Link
          href="/assistant"
          data-testid="topbar-assistant-link"
          className="hidden h-8 items-center rounded-sm border border-transparent px-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-signal transition-colors hover:border-line-subtle hover:bg-surface-base hover:text-forest md:inline-flex"
        >
          {t("nav.assistant")}
        </Link>

        <Link
          href="/about"
          data-testid="topbar-about-link"
          className="hidden h-8 items-center rounded-sm border border-transparent px-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-ink-secondary transition-colors hover:border-line-subtle hover:bg-surface-base hover:text-forest sm:inline-flex"
        >
          {t("nav.about")}
        </Link>

        <LocaleToggle isAuthenticated={Boolean(user)} />

        {!userLoading && user ? (
          <div className="flex items-center gap-1.5">
            <span className="hidden items-center gap-1.5 rounded-sm border border-line-subtle bg-surface-base px-2.5 py-1 font-mono text-[11px] text-ink-secondary md:inline-flex">
              <Shield className="h-3 w-3 text-forest" strokeWidth={1.6} />
              <span data-testid="current-user-email" className="max-w-[140px] truncate text-ink-primary">
                {user.email}
              </span>
              <span className="text-gold">({user.role})</span>
            </span>
            <button
              type="button"
              onClick={() => logout.mutate()}
              disabled={logout.isPending}
              data-testid="logout-button"
              className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-line-subtle bg-surface-base px-2.5 text-xs font-medium text-ink-secondary transition-all duration-200 hover:border-forest hover:bg-forest hover:text-ivory"
            >
              <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span className="hidden sm:inline">{t("nav.logout")}</span>
            </button>
          </div>
        ) : !userLoading ? (
          <Link
            href="/login"
            data-testid="topbar-login-link"
            className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-forest px-3.5 text-xs font-medium text-ivory transition-all duration-200 hover:bg-forest-hover"
          >
            <LogIn className="h-3.5 w-3.5 text-gold-bright" strokeWidth={1.6} />
            <span>{t("nav.login")}</span>
          </Link>
        ) : null}
      </div>
    </header>
  );
}
