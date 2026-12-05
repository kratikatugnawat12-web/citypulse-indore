"use client";

import { MapPin } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  CityPulseEmblem,
  CompassReticle,
  TopographicContours,
} from "@/components/editorial-visuals";
import { IndoreMapCanvas } from "@/components/indore-map-canvas";
import { LocaleToggle } from "@/components/locale-toggle";
import { EditorialImageReveal, EditorialReveal } from "@/components/motion-primitives";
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
      {/* Left: Deep Forest Editorial Cartography + Real Indore Map Backdrop */}
      <section
        aria-label={t("auth.mapPanelTitle")}
        className="relative hidden overflow-hidden border-r border-gold/30 bg-forest-deep text-ivory lg:col-span-7 lg:flex lg:flex-col"
      >
        {/* Real Indore operational map underneath */}
        <IndoreMapCanvas interactive={false} className="absolute inset-0 opacity-55" />

        {/* Art-directed topographic atlas overlay blending deep forest & antique gold */}
        <EditorialImageReveal className="pointer-events-none absolute inset-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/indore-cartography-atlas.jpg"
            alt=""
            className="h-full w-full object-cover opacity-55 mix-blend-lighten"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-forest-deep via-forest-deep/55 to-forest-deep/75" />
        </EditorialImageReveal>

        {/* Top bar */}
        <div className="relative z-10 flex items-center justify-between border-b border-gold/25 bg-forest-deep/70 px-7 py-4 backdrop-blur-sm">
          <Link href="/" className="flex items-center gap-2.5 text-ivory">
            <CityPulseEmblem className="h-7 w-7" tone="ivory" />
            <span className="font-serif text-lg font-semibold tracking-tight">
              {t("app.name")}
            </span>
          </Link>
          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-sandstone">
            <CompassReticle className="h-4 w-4" />
            <span>
              {city.name.toUpperCase()} · {city.centerLat.toFixed(4)}N {city.centerLon.toFixed(4)}E
            </span>
          </div>
        </div>

        {/* Center editorial statement */}
        <div className="relative z-10 my-auto max-w-xl px-8 py-10">
          <EditorialReveal delay={0.05}>
            <div className="flex items-center gap-2.5 font-mono text-[10px] uppercase tracking-[0.22em] text-gold-bright">
              <span className="inline-block h-px w-6 bg-gold-bright" />
              <span>Indore Civic Intelligence</span>
            </div>
            <h2 className="mt-4 font-serif text-4xl font-medium leading-[1.12] tracking-tight text-ivory xl:text-5xl">
              Understand Indore.
              <span className="block italic text-sandstone">Before it changes.</span>
            </h2>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-sandstone/85">
              {t("auth.mapPanelNote")}
            </p>
          </EditorialReveal>
        </div>

        {/* Bottom real telemetry footer */}
        <div className="relative z-10 border-t border-gold/25 bg-forest-deep/85 px-7 py-4 backdrop-blur-sm">
          <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-gold-bright">
            <MapPin className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
            <span>{t("auth.mapPanelTitle")}</span>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-x-6 gap-y-1 font-mono text-[11px] text-sandstone/80">
            <span>
              {t("auth.basemapLabel")}:{" "}
              <span className="text-ivory">
                {hasMapbox ? t("auth.basemapMapbox") : t("auth.basemapOsm")}
              </span>
            </span>
            <span>TZ: {city.timezone} (24h)</span>
            <span>GRID: H3 RES-{city.h3Resolution}</span>
          </div>
        </div>
      </section>

      {/* Right: Warm Ivory Archival Form Studio */}
      <section className="relative flex flex-col justify-between overflow-hidden bg-surface-base px-6 py-6 sm:px-12 lg:col-span-5">
        <TopographicContours stroke="#A68A55" opacity={0.11} />

        <div className="relative z-10 flex items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-2 text-forest lg:invisible"
          >
            <CityPulseEmblem className="h-6 w-6" tone="forest" />
            <span className="font-serif text-base font-semibold">{t("app.name")}</span>
          </Link>
          <LocaleToggle />
        </div>

        <EditorialReveal delay={0.08} className="relative z-10 mx-auto my-auto w-full max-w-sm py-8">
          <div className="mb-3 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-gold">
            <span className="inline-block h-px w-4 bg-gold" />
            <span>{city.name} Operations</span>
          </div>
          <h1 className="font-serif text-2xl font-medium tracking-tight text-forest sm:text-3xl">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-2 text-xs leading-relaxed text-ink-secondary">{subtitle}</p>
          )}
          <div className="mt-7 rounded-sm border border-line-subtle bg-surface-raised p-6 shadow-editorial">
            {children}
          </div>
        </EditorialReveal>

        <div className="relative z-10 border-t border-line-subtle pt-4 font-mono text-[11px] text-ink-muted">
          {city.name}, {city.state} ({city.phoneCountryCode}) · {city.municipalBody}
        </div>
      </section>
    </div>
  );
}
