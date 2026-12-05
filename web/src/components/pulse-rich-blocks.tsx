"use client";

import { motion } from "framer-motion";
import { ArrowUpRight, BarChart3, MapPin, Table2 } from "lucide-react";
import Link from "next/link";
import { IndoreMapCanvas } from "@/components/indore-map-canvas";
import { EDITORIAL_EASE } from "@/components/motion-primitives";
import type {
  AssistantChart,
  AssistantMapHighlight,
  AssistantTable,
} from "@/lib/assistant";
import type { IncidentSummary } from "@/lib/incidents";

/**
 * Bespoke geometric compass-spark emblem for PulseAI (no generic robot/bubble icon).
 */
export function PulseAiCrest({
  className = "h-5 w-5",
  tone = "ivory",
}: {
  className?: string;
  tone?: "ivory" | "forest";
}) {
  const stroke = tone === "ivory" ? "#F5F0E7" : "#173D32";
  return (
    <svg viewBox="0 0 28 28" fill="none" aria-hidden="true" className={className}>
      <circle cx="14" cy="14" r="11" stroke="#A68A55" strokeWidth="1.2" strokeOpacity="0.8" />
      <path
        d="M14 4.5L16.4 11.6L23.5 14L16.4 16.4L14 23.5L11.6 16.4L4.5 14L11.6 11.6L14 4.5Z"
        stroke={stroke}
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <circle cx="14" cy="14" r="2.2" fill="#B86F50" />
    </svg>
  );
}

/**
 * Animated horizontal editorial bar chart for live CityPulse aggregations.
 */
export function AssistantChartBlock({ chart }: { chart: AssistantChart }) {
  const maxVal = Math.max(...chart.bars.map((b) => b.value), 1);

  const barColors: Record<string, string> = {
    forest: "bg-forest",
    terracotta: "bg-signal",
    gold: "bg-gold",
    crimson: "bg-sev-critical",
  };

  return (
    <div
      data-testid="pulseai-chart-block"
      className="mt-3 rounded-sm border border-line-subtle bg-surface-base p-3.5"
    >
      <div className="flex items-start justify-between gap-2 border-b border-line-subtle pb-2">
        <div>
          <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-gold">
            <BarChart3 className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
            <span>{chart.title}</span>
          </div>
          {chart.subtitle && (
            <div className="mt-0.5 font-mono text-[10px] text-ink-muted">{chart.subtitle}</div>
          )}
        </div>
        <span className="font-mono text-[10px] uppercase text-ink-muted">{chart.unit}</span>
      </div>

      <div className="mt-3 space-y-2.5">
        {chart.bars.map((bar, idx) => {
          const pct = Math.max(4, Math.min(100, (bar.value / maxVal) * 100));
          const fillClass = barColors[bar.accent ?? "forest"] ?? "bg-forest";
          return (
            <div key={`${bar.label}-${idx}`} className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 text-[11px]">
                <span className="truncate font-medium text-ink-primary">{bar.label}</span>
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-forest">
                  {bar.value}
                  {bar.detail ? (
                    <span className="ml-1.5 text-[10px] text-ink-muted">({bar.detail})</span>
                  ) : null}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-sm bg-surface-panel">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${pct}%` }}
                  transition={{ duration: 0.55, delay: idx * 0.05, ease: EDITORIAL_EASE }}
                  className={`h-full rounded-sm ${fillClass}`}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Editorial ledger table for structured rankings, statuses, and SHAP factors.
 */
export function AssistantTableBlock({ table }: { table: AssistantTable }) {
  return (
    <div
      data-testid="pulseai-table-block"
      className="mt-3 overflow-hidden rounded-sm border border-line-subtle bg-surface-base"
    >
      <div className="flex items-center gap-1.5 border-b border-line-subtle bg-surface-panel/60 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.16em] text-forest">
        <Table2 className="h-3.5 w-3.5 text-gold" strokeWidth={1.6} />
        <span>{table.title}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[11px]">
          <thead>
            <tr className="border-b border-line-subtle bg-surface-raised font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              {table.columns.map((col) => (
                <th key={col} className="px-3 py-2 font-medium">
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle/70">
            {table.rows.map((row, rIdx) => (
              <tr key={rIdx} className="transition-colors hover:bg-surface-panel/45">
                {row.map((cell, cIdx) => (
                  <td
                    key={cIdx}
                    className={`px-3 py-2 ${
                      cIdx === 0
                        ? "font-mono font-semibold text-forest"
                        : "text-ink-secondary tabular-nums"
                    }`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Live interactive mini-map preview showing the exact locations PulseAI referenced,
 * with a one-click jump to highlight those locations on the main CityTwin map.
 */
export function AssistantMapPreviewBlock({
  highlight,
  onNavigate,
}: {
  highlight: AssistantMapHighlight;
  onNavigate?: () => void;
}) {
  const previewIncidents: IncidentSummary[] = highlight.points.map((p, idx) => ({
    id: p.id || `preview-${idx}`,
    short_code: p.short_code,
    city_slug: "indore",
    category: p.category,
    status: (p.status as IncidentSummary["status"]) || "reported",
    moderation_status: "approved",
    moderated_at: null,
    moderation_note: null,
    ai_suggested_category: null,
    ai_confidence: null,
    ai_model_status: "not_trained",
    ai_severity_cues: null,
    ai_boxes: null,
    severity: null,
    description: p.label,
    address_hint: p.label,
    lat: p.lat,
    lon: p.lon,
    h3_index: null,
    location_source: "pin",
    reporter_count: p.reporter_count ?? 1,
    assigned_to_id: null,
    assigned_to_name: null,
    thumbnail_url: null,
    photo_count: 0,
    priority: null,
    resolved_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }));

  return (
    <div
      data-testid="pulseai-map-block"
      className="mt-3 overflow-hidden rounded-sm border border-line-strong bg-surface-base"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle bg-forest px-3 py-2 text-ivory">
        <div>
          <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-gold-bright">
            <MapPin className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
            <span>{highlight.title}</span>
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-sandstone/85">{highlight.subtitle}</div>
        </div>
        <Link
          href={highlight.mapHref}
          onClick={onNavigate}
          className="inline-flex items-center gap-1 rounded-sm border border-gold/50 bg-forest-deep px-2.5 py-1 font-mono text-[10px] font-medium text-ivory transition-colors hover:border-gold-bright hover:bg-forest-hover"
        >
          <span>Highlight on Map</span>
          <ArrowUpRight className="h-3 w-3 text-gold-bright" strokeWidth={1.6} />
        </Link>
      </div>

      <div className="h-44 w-full">
        <IndoreMapCanvas
          interactive={false}
          incidents={previewIncidents}
          showIncidentsLayer={previewIncidents.length > 0}
          showBoundaryLayer
        />
      </div>

      {highlight.points.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-t border-line-subtle bg-surface-raised px-3 py-2">
          {highlight.points.slice(0, 5).map((pt) => (
            <Link
              key={pt.short_code}
              href={pt.id ? `/?incident=${pt.id}` : highlight.mapHref}
              onClick={onNavigate}
              className="inline-flex items-center gap-1 rounded-sm border border-line-subtle bg-surface-base px-2 py-0.5 font-mono text-[10px] text-forest transition-colors hover:border-signal hover:text-signal"
            >
              <span className="font-semibold">{pt.short_code}</span>
              <span className="max-w-[120px] truncate text-ink-muted">{pt.label}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
