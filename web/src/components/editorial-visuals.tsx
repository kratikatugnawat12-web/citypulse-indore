"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { getActiveCity } from "@/config/city.config";

/**
 * Bespoke Indian heritage architectural crest (Rajwada / Malwa chhatri dome & arch).
 */
export function CityPulseEmblem({
  className = "h-7 w-7",
  tone = "forest",
}: {
  className?: string;
  tone?: "forest" | "ivory";
}) {
  const strokeMain = tone === "ivory" ? "#F5F0E7" : "#173D32";
  const strokeGold = "#A68A55";
  const strokeTerracotta = "#B86F50";

  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Left & right chhatri pavilions */}
      <path
        d="M6.5 19.5C6.5 17 8.2 15.5 10.2 15.5C12.2 15.5 13.9 17 13.9 19.5"
        stroke={strokeGold}
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path
        d="M26.1 19.5C26.1 17 27.8 15.5 29.8 15.5C31.8 15.5 33.5 17 33.5 19.5"
        stroke={strokeGold}
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path d="M10.2 13.5V15.5M29.8 13.5V15.5" stroke={strokeGold} strokeWidth="1.2" strokeLinecap="round" />

      {/* Central dome & finial */}
      <path d="M20 7V10.2" stroke={strokeGold} strokeWidth="1.4" strokeLinecap="round" />
      <path
        d="M14 17.5C14 13.2 16.7 10.2 20 10.2C23.3 10.2 26 13.2 26 17.5H14Z"
        stroke={strokeMain}
        strokeWidth="1.4"
      />

      {/* Cornice line */}
      <path d="M5 19.5H35" stroke={strokeGold} strokeWidth="1.2" strokeLinecap="round" />

      {/* Main palace facade & pillars */}
      <path
        d="M7.5 19.5V31.5H32.5V19.5"
        stroke={strokeMain}
        strokeWidth="1.35"
      />
      <path d="M12.5 19.5V31.5M27.5 19.5V31.5" stroke={strokeMain} strokeOpacity="0.45" strokeWidth="1" />

      {/* Central pointed terracotta gateway arch */}
      <path
        d="M16.2 31.5V25.2C16.2 23 17.9 21.4 20 21.4C22.1 21.4 23.8 23 23.8 25.2V31.5"
        stroke={strokeTerracotta}
        strokeWidth="1.5"
      />

      {/* Plinth rule */}
      <path d="M4 31.5H36" stroke={strokeGold} strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Fine architectural topographic contour pattern for subtle paper/atlas texture.
 */
export function TopographicContours({
  className = "pointer-events-none absolute inset-0 h-full w-full",
  stroke = "#A68A55",
  opacity = 0.12,
}: {
  className?: string;
  stroke?: string;
  opacity?: number;
}) {
  return (
    <svg
      viewBox="0 0 800 420"
      fill="none"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      className={className}
      style={{ opacity }}
    >
      <path
        d="M-40 310C80 280 130 190 250 185C370 180 420 265 560 250C680 237 740 140 840 120"
        stroke={stroke}
        strokeWidth="1"
      />
      <path
        d="M-40 345C95 312 155 225 275 218C395 211 450 295 585 278C705 262 755 175 840 155"
        stroke={stroke}
        strokeWidth="0.85"
      />
      <path
        d="M-40 275C75 245 120 155 230 148C345 140 405 225 535 210C655 196 710 102 840 82"
        stroke={stroke}
        strokeWidth="0.85"
      />
      <path
        d="M-40 235C65 205 110 112 225 104C340 96 398 180 518 165C632 151 695 62 840 42"
        stroke={stroke}
        strokeWidth="0.7"
      />
      <path
        d="M110 430C195 360 280 310 385 322C490 334 555 395 670 365C745 346 790 290 840 260"
        stroke={stroke}
        strokeWidth="0.7"
      />
      {/* Subtle coordinate crosshair marks */}
      <g stroke={stroke} strokeWidth="0.8" opacity="0.7">
        <path d="M160 72V84M154 78H166" />
        <path d="M620 292V304M614 298H626" />
        <path d="M410 134V146M404 140H416" />
      </g>
    </svg>
  );
}

/**
 * Minimalist antique-gold compass rose mark for map overlays and headers.
 */
export function CompassReticle({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" aria-hidden="true" className={className}>
      <circle cx="14" cy="14" r="10.5" stroke="#A68A55" strokeWidth="1" strokeOpacity="0.6" />
      <path d="M14 2V6M14 22V26M2 14H6M22 14H26" stroke="#A68A55" strokeWidth="1" />
      <path d="M14 7L16.2 14L14 12.6L11.8 14L14 7Z" fill="#B86F50" />
      <path d="M14 21L16.2 14L14 15.4L11.8 14L14 21Z" fill="#A68A55" fillOpacity="0.55" />
    </svg>
  );
}

/**
 * Subtle warm archival paper grain layer (CSS-free inline SVG data URI, GPU-light).
 */
export function PaperGrainOverlay() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-40 opacity-[0.025] mix-blend-multiply"
      style={{
        backgroundImage:
          "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")",
      }}
    />
  );
}

/**
 * Reusable architectural editorial page header banner for workspace routes.
 */
export function EditorialPageBanner({
  kicker,
  title,
  italicAccent,
  description,
  image = "/images/indore-stonework-arch.jpg",
  tone = "ivory",
  rightSlot,
}: {
  kicker: string;
  title: string;
  italicAccent?: string;
  description?: string;
  image?: string;
  tone?: "ivory" | "forest";
  rightSlot?: ReactNode;
}) {
  const isForest = tone === "forest";
  return (
    <header
      className={`relative overflow-hidden rounded-sm border ${
        isForest
          ? "border-forest bg-forest text-ivory shadow-forest-panel"
          : "border-line-subtle bg-surface-raised text-ink-primary shadow-editorial"
      }`}
    >
      {/* Subtle right-side architectural imagery with smooth fade */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 hidden w-2/5 sm:block"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={image}
          alt=""
          className={`h-full w-full object-cover ${isForest ? "opacity-30" : "opacity-35"}`}
        />
        <div
          className={`absolute inset-0 ${
            isForest
              ? "bg-gradient-to-r from-forest via-forest/85 to-forest/20"
              : "bg-gradient-to-r from-surface-raised via-surface-raised/85 to-surface-raised/15"
          }`}
        />
      </div>

      <TopographicContours
        stroke={isForest ? "#D8C6AA" : "#A68A55"}
        opacity={isForest ? 0.12 : 0.1}
      />

      <div className="relative z-10 flex flex-wrap items-end justify-between gap-4 px-5 py-5 sm:px-7 sm:py-6">
        <div className="max-w-2xl">
          <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-gold">
            <span className="inline-block h-px w-5 bg-gold" />
            <span>{kicker}</span>
          </div>
          <h1
            className={`mt-2 font-serif text-2xl font-medium leading-tight tracking-tight sm:text-3xl ${
              isForest ? "text-ivory" : "text-ink-primary"
            }`}
          >
            {title}
            {italicAccent ? (
              <span className="ml-2 italic text-signal">{italicAccent}</span>
            ) : null}
          </h1>
          {description && (
            <p
              className={`mt-2 max-w-xl text-xs leading-relaxed sm:text-[13px] ${
                isForest ? "text-sandstone/90" : "text-ink-secondary"
              }`}
            >
              {description}
            </p>
          )}
        </div>
        {rightSlot && <div className="shrink-0">{rightSlot}</div>}
      </div>
    </header>
  );
}

/**
 * Architectural editorial colophon footer for scrollable workspace pages.
 */
export function EditorialFooter() {
  const city = getActiveCity();
  return (
    <footer className="mt-10 border-t border-line-subtle pt-5 pb-4 text-[11px] text-ink-muted">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <CityPulseEmblem className="h-5 w-5" tone="forest" />
          <span className="font-serif text-sm font-medium text-forest">CityPulse</span>
          <span className="text-line-strong">/</span>
          <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
            {city.name}, {city.state}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] tabular-nums text-ink-muted">
          <Link href="/about" className="text-forest underline-offset-4 hover:text-signal hover:underline">
            About CityPulse
          </Link>
          <span>
            {city.centerLat.toFixed(4)}N {city.centerLon.toFixed(4)}E
          </span>
          <span>{city.municipalBody}</span>
          <span>H3 RES-{city.h3Resolution}</span>
          <span>{city.timezone}</span>
        </div>
      </div>
    </footer>
  );
}
