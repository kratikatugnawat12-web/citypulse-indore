"use client";

import {
  ClipboardList,
  FilePlus2,
  Map as MapIcon,
  Settings2,
  ShieldAlert,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { IndoreMapCanvas, type OptionalGeoJson } from "@/components/indore-map-canvas";
import { TopStatusBar } from "@/components/top-status-bar";
import { getActiveCity } from "@/config/city.config";
import { useCurrentUser } from "@/lib/auth";
import type { IncidentSummary } from "@/lib/incidents";
import type { SelectedRiskHex } from "@/lib/risk";

interface CommandShellProps {
  children: ReactNode;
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
  ];

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-surface-base">
      <TopStatusBar onOpenShortcuts={() => setShortcutsOpen(true)} />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Docked left navigation rail */}
        <nav
          aria-label="Primary navigation"
          className="z-20 flex w-14 shrink-0 flex-col border-r border-line-subtle bg-surface-raised py-2 sm:w-48"
        >
          <div className="flex flex-col gap-0.5 px-1.5">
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
                    className={`flex items-center gap-2.5 rounded-sm px-2.5 py-2 text-xs transition-colors ${
                      active
                        ? "border border-line-strong bg-surface-panel font-medium text-ink-primary"
                        : "border border-transparent text-ink-secondary hover:bg-surface-hover hover:text-ink-primary"
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${active ? "text-signal" : "text-ink-muted"}`}
                      strokeWidth={1.5}
                    />
                    <span className="hidden truncate sm:inline">{item.label}</span>
                  </Link>
                );
              })}
          </div>

          <div className="mt-auto hidden border-t border-line-subtle px-3 pt-2.5 sm:block">
            <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              {city.municipalBody}
            </div>
            <div className="mt-1 font-mono text-[10px] tabular-nums text-ink-muted">
              H3 RES-{city.h3Resolution} / BBOX
            </div>
          </div>
        </nav>

        {/* Full-height map base or operational content area */}
        <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden md:flex-row">
          {showMapBase ? (
            <>
              <div className="relative min-h-[45vh] flex-1 md:min-h-0">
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
                {/* Live cursor coordinates readout */}
                <div className="pointer-events-none absolute bottom-3 right-3 z-10 rounded-sm border border-line-subtle bg-surface-raised/95 px-2.5 py-1 font-mono text-[11px] tabular-nums text-ink-secondary">
                  {cursorCoords.lat.toFixed(5)}N, {cursorCoords.lon.toFixed(5)}E
                </div>
              </div>
              <aside className="z-20 flex max-h-[50vh] w-full shrink-0 flex-col overflow-y-auto border-t border-line-subtle bg-surface-raised md:max-h-none md:w-96 md:border-l md:border-t-0">
                {children}
              </aside>
            </>
          ) : (
            <div className="flex-1 overflow-y-auto bg-surface-base p-4 sm:p-6">{children}</div>
          )}
        </main>
      </div>

      {/* Keyboard shortcuts modal */}
      {shortcutsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("shortcuts.title")}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-sm rounded-sm border border-line-strong bg-surface-panel p-4">
            <div className="mb-3 flex items-center justify-between border-b border-line-subtle pb-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-primary">
                {t("shortcuts.title")}
              </h2>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                aria-label={t("shortcuts.close")}
                className="text-ink-muted hover:text-ink-primary"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
            <dl className="space-y-2 text-xs">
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
                  <dd className="rounded-sm border border-line-subtle bg-surface-base px-1.5 py-0.5 font-mono text-[11px] text-ink-primary">
                    {keys}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}
