"use client";

import { MapPin } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import type { ReactNode } from "react";
import { IndoreMapCanvas } from "@/components/indore-map-canvas";
import { LocaleToggle } from "@/components/locale-toggle";
import { getActiveCity } from "@/config/city.config";

interface AuthSplitShellProps {
  title: string;
  subtitle: string;
  children: ReactNode;
}

export function AuthSplitShell({ title, subtitle, children }: AuthSplitShellProps) {
  const t = useTranslations();
  const city = getActiveCity();
  const hasMapbox = Boolean(process.env.NEXT_PUBLIC_MAPBOX_TOKEN?.trim());

  return (
    <div className="grid min-h-screen grid-cols-1 bg-surface-base lg:grid-cols-12">
      {/* Left: real Indore map backdrop with operational bounding box context (no fake stats) */}
      <section
        aria-label={t("auth.mapPanelTitle")}
        className="relative hidden border-r border-line-subtle lg:col-span-7 lg:flex lg:flex-col"
      >
        <IndoreMapCanvas interactive={false} className="absolute inset-0" />

        <div className="relative z-10 flex items-center justify-between border-b border-line-subtle bg-surface-raised/90 px-5 py-3">
          <Link href="/" className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
            <span className="inline-block h-2 w-2 rounded-sm bg-signal" />
            <span>{t("app.name")}</span>
          </Link>
          <span className="font-mono text-[11px] tabular-nums text-ink-secondary">
            {city.name.toUpperCase()} / {city.centerLat.toFixed(4)}N {city.centerLon.toFixed(4)}E
          </span>
        </div>

        <div className="relative z-10 mt-auto border-t border-line-subtle bg-surface-raised/95 px-5 py-4">
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-signal">
            <MapPin className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>{t("auth.mapPanelTitle")}</span>
          </div>
          <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-ink-secondary">
            {t("auth.mapPanelNote")}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px] text-ink-muted">
            <span>
              {t("auth.basemapLabel")}:{" "}
              <span className="text-ink-secondary">
                {hasMapbox ? t("auth.basemapMapbox") : t("auth.basemapOsm")}
              </span>
            </span>
            <span>TZ: {city.timezone} (24h)</span>
            <span>GRID: H3 RES-{city.h3Resolution}</span>
          </div>
        </div>
      </section>

      {/* Right: focused minimal auth form */}
      <section className="flex flex-col justify-between bg-surface-base px-6 py-6 sm:px-10 lg:col-span-5">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-2 text-sm font-semibold text-ink-primary lg:invisible"
          >
            <span className="inline-block h-2 w-2 rounded-sm bg-signal" />
            <span>{t("app.name")}</span>
          </Link>
          <LocaleToggle />
        </div>

        <div className="mx-auto my-auto w-full max-w-sm py-8">
          <h1 className="text-lg font-semibold tracking-tight text-ink-primary">{title}</h1>
          <p className="mt-1 text-xs leading-relaxed text-ink-secondary">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </div>

        <div className="border-t border-line-subtle pt-4 font-mono text-[11px] text-ink-muted">
          {city.name}, {city.state} ({city.phoneCountryCode})
        </div>
      </section>
    </div>
  );
}
