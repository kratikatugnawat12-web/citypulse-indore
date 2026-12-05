"use client";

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
import { LocaleToggle } from "@/components/locale-toggle";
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
    <header className="relative z-30 flex h-11 shrink-0 items-center justify-between border-b border-line-subtle bg-surface-raised px-3 text-xs">
      <div className="flex items-center gap-3 overflow-hidden">
        <Link
          href="/"
          className="flex items-center gap-2 font-semibold tracking-tight text-ink-primary"
        >
          <span className="inline-block h-2 w-2 rounded-sm bg-signal" />
          <span>{t("app.name")}</span>
        </Link>

        <span className="h-3.5 w-px bg-line-subtle" aria-hidden="true" />

        <div className="flex items-center gap-1.5 font-mono text-[11px] text-ink-secondary">
          <MapPin className="h-3.5 w-3.5 text-signal" strokeWidth={1.5} />
          <span>{cityDisplay}</span>
          <span className="hidden text-ink-muted sm:inline">
            {city.centerLat.toFixed(4)}N {city.centerLon.toFixed(4)}E
          </span>
        </div>

        <span className="hidden h-3.5 w-px bg-line-subtle md:inline-block" aria-hidden="true" />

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
        <div className="hidden items-center gap-1 font-mono text-[11px] tabular-nums text-ink-secondary lg:flex">
          <Clock className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.5} />
          <span>{clock || "--:--:-- IST"}</span>
        </div>

        {/* System Health Indicator */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setHealthOpen((v) => !v)}
            aria-expanded={healthOpen}
            className="inline-flex h-7 items-center gap-1.5 rounded-sm border border-line-subtle bg-surface-base px-2 font-mono text-[11px] text-ink-secondary hover:border-line-strong hover:text-ink-primary"
          >
            <Activity
              className={`h-3.5 w-3.5 ${
                allUp === true
                  ? "text-sev-ok"
                  : allUp === false
                    ? "text-sev-critical"
                    : "text-ink-muted"
              }`}
              strokeWidth={1.5}
            />
            <span className="hidden sm:inline">
              {sysLoading
                ? t("statusBar.checking")
                : allUp
                  ? t("statusBar.systemHealthy")
                  : t("statusBar.systemDegraded")}
            </span>
            <ChevronDown className="h-3 w-3 text-ink-muted" strokeWidth={1.5} />
          </button>

          {healthOpen && (
            <div className="absolute right-0 top-9 w-64 rounded-sm border border-line-strong bg-surface-panel p-2.5">
              <div className="mb-2 flex items-center justify-between border-b border-line-subtle pb-1.5 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                <span>{t("statusBar.lastChecked")}</span>
                <span className="tabular-nums">
                  {sys ? formatCityTime(sys.checked_at, false) : "--"}
                </span>
              </div>
              <div className="space-y-1.5">
                {(sys?.services ?? []).map((svc) => (
                  <div
                    key={svc.name}
                    className="flex items-center justify-between font-mono text-[11px]"
                  >
                    <span className="text-ink-secondary">
                      {t(`statusBar.services.${svc.name}` as never)}
                    </span>
                    <span className="flex items-center gap-2 tabular-nums">
                      <span className="text-ink-muted">
                        {svc.latency_ms !== null ? `${svc.latency_ms.toFixed(1)}ms` : "--"}
                      </span>
                      <span
                        className={
                          svc.status === "up"
                            ? "text-sev-ok"
                            : "text-sev-critical"
                        }
                      >
                        {svc.status === "up"
                          ? t("statusBar.serviceUp")
                          : t("statusBar.serviceDown")}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {onOpenShortcuts && (
          <button
            type="button"
            onClick={onOpenShortcuts}
            aria-label={t("nav.shortcuts")}
            className="hidden h-7 items-center gap-1 rounded-sm border border-line-subtle bg-surface-base px-2 font-mono text-[11px] text-ink-muted hover:border-line-strong hover:text-ink-primary sm:inline-flex"
          >
            <Keyboard className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>?</span>
          </button>
        )}

        <LocaleToggle isAuthenticated={Boolean(user)} />

        {!userLoading && user ? (
          <div className="flex items-center gap-1.5">
            <span className="hidden items-center gap-1 rounded-sm border border-line-subtle bg-surface-base px-2 py-1 font-mono text-[11px] text-ink-secondary md:inline-flex">
              <Shield className="h-3 w-3 text-signal" strokeWidth={1.5} />
              <span data-testid="current-user-email" className="max-w-[140px] truncate">
                {user.email}
              </span>
              <span className="text-ink-muted">({user.role})</span>
            </span>
            <button
              type="button"
              onClick={() => logout.mutate()}
              disabled={logout.isPending}
              data-testid="logout-button"
              className="inline-flex h-7 items-center gap-1.5 rounded-sm border border-line-subtle bg-surface-base px-2 text-xs text-ink-secondary hover:border-line-strong hover:text-ink-primary"
            >
              <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span className="hidden sm:inline">{t("nav.logout")}</span>
            </button>
          </div>
        ) : !userLoading ? (
          <Link
            href="/login"
            data-testid="topbar-login-link"
            className="inline-flex h-7 items-center gap-1.5 rounded-sm bg-signal px-2.5 text-xs font-medium text-surface-base hover:bg-signal-hover"
          >
            <LogIn className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>{t("nav.login")}</span>
          </Link>
        ) : null}
      </div>
    </header>
  );
}
