"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  BookOpen,
  ClipboardList,
  Clock,
  Cpu,
  FilePlus2,
  FileText,
  Globe2,
  Map as MapIcon,
  Recycle,
  Settings2,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  CompassReticle,
  EditorialFooter,
  TopographicContours,
} from "@/components/editorial-visuals";
import { IndoreMapCanvas, type OptionalGeoJson } from "@/components/indore-map-canvas";
import { EDITORIAL_EASE } from "@/components/motion-primitives";
import { TopStatusBar } from "@/components/top-status-bar";
import { getActiveCity } from "@/config/city.config";
import { useCurrentUser } from "@/lib/auth";
import type { IncidentSummary } from "@/lib/incidents";
import type { SelectedRiskHex } from "@/lib/risk";

interface CommandShellProps {
  children: ReactNode;
  heroSlot?: ReactNode;
  showMapBase?: boolean;
  mapIncidents?: IncidentSummary[];
  selectedIncidentId?: string | null;
  onSelectIncident?: (id: string) => void;
  onSelectRiskHex?: (hex: SelectedRiskHex) => void;
  showIncidentsLayer?: boolean;
  showBoundaryLayer?: boolean;
  showWaterwaysLayer?: boolean;
  showLowLyingLayer?: boolean;
  showHotspotsLayer?: boolean;
  showWardsLayer?: boolean;
  showRiskLayer?: boolean;
  waterwaysGeoJson?: OptionalGeoJson;
  lowLyingGeoJson?: OptionalGeoJson;
  hotspotsGeoJson?: OptionalGeoJson;
  wardsGeoJson?: OptionalGeoJson;
  riskGeoJson?: OptionalGeoJson;
  mapOverlayTop?: ReactNode;
}

export function CommandShell({
  children,
  heroSlot,
  showMapBase = true,
  mapIncidents = [],
  selectedIncidentId = null,
  onSelectIncident,
  onSelectRiskHex,
  showIncidentsLayer = true,
  showBoundaryLayer = true,
  showWaterwaysLayer = false,
  showLowLyingLayer = false,
  showHotspotsLayer = false,
  showWardsLayer = false,
  showRiskLayer = false,
  waterwaysGeoJson,
  lowLyingGeoJson,
  hotspotsGeoJson,
  wardsGeoJson,
  riskGeoJson,
  mapOverlayTop,
}: CommandShellProps) {
  const t = useTranslations();
  const pathname = usePathname();
  const router = useRouter();
  const { data: user } = useCurrentUser();
  const city = getActiveCity();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lon: number }>({
    lat: city.centerLat,
    lon: city.centerLon,
  });
  const pendingG = useRef(false);
  const pendingTimer = useRef<number | null>(null);

  const handleCursor = useCallback((coords: { lat: number; lon: number }) => {
    setCursorCoords(coords);
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Escape") {
        setShortcutsOpen(false);
        return;
      }
      if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (e.key.toLowerCase() === "g" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        pendingG.current = true;
        if (pendingTimer.current) window.clearTimeout(pendingTimer.current);
        pendingTimer.current = window.setTimeout(() => {
          pendingG.current = false;
        }, 900);
        return;
      }
      if (pendingG.current) {
        pendingG.current = false;
        const k = e.key.toLowerCase();
        if (k === "m") router.push("/");
        else if (k === "r") router.push("/report");
        else if (k === "y") router.push("/my-reports");
        else if (k === "o") router.push("/officer");
        else if (k === "a") router.push("/admin");
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router]);

  const navItems = [
    { href: "/", label: t("nav.liveMap"), icon: MapIcon, visible: true },
    { href: "/report", label: t("nav.reportIssue"), icon: FilePlus2, visible: true },
    { href: "/my-reports", label: t("nav.myReports"), icon: ClipboardList, visible: true },
    {
      href: "/officer",
      label: t("nav.officerQueue"),
      icon: ShieldAlert,
      visible: !user || user.role === "field_officer" || user.role === "admin",
    },
    {
      href: "/admin",
      label: t("nav.adminConsole"),
      icon: Settings2,
      visible: !user || user.role === "admin",
    },
    {
      href: "/assistant",
      label: t("nav.assistant"),
      icon: Sparkles,
      visible: true,
    },
    {
      href: "/about",
      label: t("nav.about"),
      icon: BookOpen,
      visible: true,
    },
  ];

  const intelligenceNavItems = [
    { href: "/cleanliness", label: "Cleanliness", icon: Recycle },
    { href: "/intelligence", label: "Explainable AI", icon: Cpu },
    { href: "/time-travel", label: "Time-Travel Map", icon: Clock },
    { href: "/digital-twin", label: "Digital Twin", icon: Globe2 },
    { href: "/reports", label: "Civic Reports", icon: FileText },
  ];

  const hasHeroFlow = Boolean(heroSlot && showMapBase);

  return (
    <div
      className={`flex flex-col bg-surface-base ${
        hasHeroFlow ? "min-h-screen" : "h-screen overflow-hidden"
      }`}
    >
      <TopStatusBar onOpenShortcuts={() => setShortcutsOpen(true)} />

      <div
        className={`relative flex flex-1 ${
          hasHeroFlow ? "min-h-[calc(100vh-3.5rem)]" : "min-h-0 overflow-hidden"
        }`}
      >
        {/* Architectural Deep Forest Left Navigation Rail */}
        <nav
          aria-label="Primary navigation"
          className={`relative z-20 flex w-14 shrink-0 flex-col overflow-hidden border-r border-gold/25 bg-forest py-4 text-ivory sm:w-52 ${
            hasHeroFlow ? "sticky top-14 h-[calc(100vh-3.5rem)]" : ""
          }`}
        >
          <TopographicContours stroke="#D8C6AA" opacity={0.07} />

          <div className="relative z-10 mb-3 hidden px-4 sm:block">
            <div className="font-mono text-[9px] uppercase tracking-[0.22em] text-gold-bright/85">
              Navigation
            </div>
          </div>

          <div className="relative z-10 flex flex-col gap-1 px-2">
            {navItems
              .filter((item) => item.visible)
              .map((item) => {
                const active =
                  item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`group relative flex items-center gap-3 rounded-sm px-2.5 py-2.5 text-xs transition-all duration-200 ${
                      active
                        ? "bg-forest-deep/90 font-medium text-ivory shadow-sm"
                        : "text-sandstone/80 hover:bg-forest-hover/70 hover:text-ivory"
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-1.5 left-0 w-0.5 rounded-r bg-gold-bright"
                      />
                    )}
                    <Icon
                      className={`h-4 w-4 shrink-0 transition-colors ${
                        active ? "text-gold-bright" : "text-sandstone/60 group-hover:text-gold-bright"
                      }`}
                      strokeWidth={1.6}
                    />
                    <span className="hidden truncate sm:inline">{item.label}</span>
                  </Link>
                );
              })}
          </div>

          <div className="relative z-10 mt-4 border-t border-gold/20 pt-3">
            <div className="mb-2 hidden px-4 font-mono text-[9px] uppercase tracking-[0.22em] text-gold-bright/85 sm:block">
              Intelligence Suite
            </div>
            <div className="flex flex-col gap-0.5 px-2">
              {intelligenceNavItems.map((item) => {
                const active = pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`group relative flex items-center gap-3 rounded-sm px-2.5 py-2 text-xs transition-all duration-200 ${
                      active
                        ? "bg-forest-deep/90 font-medium text-ivory shadow-sm"
                        : "text-sandstone/75 hover:bg-forest-hover/70 hover:text-ivory"
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-1.5 left-0 w-0.5 rounded-r bg-gold-bright"
                      />
                    )}
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 transition-colors ${
                        active ? "text-gold-bright" : "text-sandstone/60 group-hover:text-gold-bright"
                      }`}
                      strokeWidth={1.6}
                    />
                    <span className="hidden truncate sm:inline">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="relative z-10 mt-auto hidden border-t border-gold/20 px-4 pt-3.5 sm:block">
            <div className="font-serif text-xs italic text-ivory/90">{city.name} Edition</div>
            <div className="mt-1 font-mono text-[10px] uppercase tracking-wider text-sandstone/70">
              {city.municipalBody}
            </div>
            <div className="mt-1 font-mono text-[10px] tabular-nums text-gold-bright/80">
              H3 RES-{city.h3Resolution} · BBOX
            </div>
          </div>
        </nav>

        {/* Main Workspace */}
        <main
          className={`relative flex min-w-0 flex-1 flex-col ${
            hasHeroFlow ? "" : "overflow-hidden md:flex-row"
          }`}
        >
          {showMapBase ? (
            <>
              {heroSlot}
              <div
                id="citytwin-workspace"
                className={`relative flex min-w-0 flex-1 flex-col md:flex-row ${
                  hasHeroFlow
                    ? "h-[calc(100vh-3.5rem)] border-t border-line-strong"
                    : "min-h-0 overflow-hidden"
                }`}
              >
                <div className="relative min-h-[50vh] flex-1 md:min-h-0">
                  <IndoreMapCanvas
                    interactive
                    incidents={mapIncidents}
                    selectedIncidentId={selectedIncidentId}
                    onSelectIncident={onSelectIncident}
                    showIncidentsLayer={showIncidentsLayer}
                    showBoundaryLayer={showBoundaryLayer}
                    showWaterwaysLayer={showWaterwaysLayer}
                    showLowLyingLayer={showLowLyingLayer}
                    showHotspotsLayer={showHotspotsLayer}
                    showWardsLayer={showWardsLayer}
                    showRiskLayer={showRiskLayer}
                    waterwaysGeoJson={waterwaysGeoJson}
                    lowLyingGeoJson={lowLyingGeoJson}
                    hotspotsGeoJson={hotspotsGeoJson}
                    wardsGeoJson={wardsGeoJson}
                    riskGeoJson={riskGeoJson}
                    onSelectRiskHex={onSelectRiskHex}
                    onCursorMove={handleCursor}
                  />
                  {mapOverlayTop}
                  {/* Refined Cartographic Cursor Coordinates Readout */}
                  <div className="pointer-events-none absolute bottom-3 right-3 z-10 flex items-center gap-2 rounded-sm border border-line-strong bg-surface-raised/95 px-3 py-1.5 font-mono text-[11px] tabular-nums text-forest shadow-editorial backdrop-blur-sm">
                    <CompassReticle className="h-4 w-4 shrink-0" />
                    <span>
                      {cursorCoords.lat.toFixed(5)}N, {cursorCoords.lon.toFixed(5)}E
                    </span>
                  </div>
                </div>
                <aside className="z-20 flex max-h-[54vh] w-full shrink-0 flex-col overflow-y-auto border-t border-line-strong bg-surface-raised md:max-h-none md:w-[404px] md:border-l md:border-t-0">
                  {children}
                </aside>
              </div>
            </>
          ) : (
            <div className="flex-1 overflow-y-auto bg-surface-base bg-paper-grid px-4 py-6 sm:px-8 sm:py-7">
              {children}
              <div className="mx-auto max-w-6xl">
                <EditorialFooter />
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Keyboard shortcuts modal */}
      <AnimatePresence>
        {shortcutsOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            role="dialog"
            aria-modal="true"
            aria-label={t("shortcuts.title")}
            className="fixed inset-0 z-50 flex items-center justify-center bg-charcoal/65 p-4 backdrop-blur-xs"
          >
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.98 }}
              transition={{ duration: 0.24, ease: EDITORIAL_EASE }}
              className="w-full max-w-sm rounded-sm border border-line-strong bg-surface-raised p-5 shadow-editorial-lg"
            >
              <div className="mb-3.5 flex items-center justify-between border-b border-line-subtle pb-2.5">
                <h2 className="font-serif text-base font-medium text-forest">
                  {t("shortcuts.title")}
                </h2>
                <button
                  type="button"
                  onClick={() => setShortcutsOpen(false)}
                  aria-label={t("shortcuts.close")}
                  className="rounded-sm p-1 text-ink-muted transition-colors hover:bg-surface-panel hover:text-ink-primary"
                >
                  <X className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </div>
              <dl className="space-y-2.5 text-xs">
                {[
                  ["G M", t("shortcuts.map")],
                  ["G R", t("shortcuts.report")],
                  ["G Y", t("shortcuts.myReports")],
                  ["G O", t("shortcuts.officer")],
                  ["G A", t("shortcuts.admin")],
                  ["?", t("shortcuts.help")],
                ].map(([keys, desc]) => (
                  <div key={keys} className="flex items-center justify-between">
                    <dt className="text-ink-secondary">{desc}</dt>
                    <dd className="rounded-sm border border-line-strong bg-surface-panel px-2 py-0.5 font-mono text-[11px] font-medium text-forest">
                      {keys}
                    </dd>
                  </div>
                ))}
              </dl>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
