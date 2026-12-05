"use client";

import { ArrowUpRight, Compass, Database, Flame, Layers, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CommandShell } from "@/components/command-shell";
import { EditorialPageBanner } from "@/components/editorial-visuals";
import { SurfaceFade } from "@/components/motion-primitives";
import { PulseAssistantPanel } from "@/components/pulse-assistant-panel";
import { useCurrentUser } from "@/lib/auth";
import { useIncidents } from "@/lib/incidents";
import { useDataSources, useHotspots } from "@/lib/layers";
import { useRiskCastHexes } from "@/lib/risk";

const PROMPT_GROUPS = [
  {
    heading: "Sanitation & Area Insights",
    prompts: [
      "Which areas have the highest garbage complaints?",
      "Which areas have the highest waterlogging complaints?",
      "Summarise all current Indore civic complaints and statuses",
    ],
  },
  {
    heading: "Geospatial & ML Intelligence",
    prompts: [
      "Where are the active urban hotspots in Indore?",
      "Explain the 48h RiskCast ML predictions and limitations",
      "What does live Indore weather and monsoon data show?",
    ],
  },
  {
    heading: "Municipal Operations & Tracking",
    prompts: [
      "Which unresolved cases should officers prioritise first?",
      "Show the status of my submitted reports",
    ],
  },
];

export default function AssistantPage() {
  const { data: user } = useCurrentUser();
  const { data: incidents } = useIncidents({});
  const { data: hotspots } = useHotspots(true);
  const { data: sources } = useDataSources();
  const { data: riskcast } = useRiskCastHexes("WTR", 48, true);

  const [queuedPrompt, setQueuedPrompt] = useState<{ id: number; text: string } | null>(null);

  const activeSources = (sources ?? []).filter((s) => s.status === "ok").length;
  const totalSources = sources?.length ?? 4;

  function triggerPrompt(text: string) {
    setQueuedPrompt({ id: Date.now(), text });
  }

  return (
    <CommandShell showMapBase={false}>
      <SurfaceFade className="mx-auto max-w-6xl space-y-5 pb-6">
        <EditorialPageBanner
          kicker="Urban Intelligence Studio"
          title="PulseAI"
          italicAccent="Your Urban Intelligence Assistant"
          description="Query live Indore civic complaints, ward and area patterns, DBSCAN hotspots, RiskCast ML forecasts, and PriorityAI triage rankings directly from verified CityPulse data."
          image="/images/indore-cartography-atlas.jpg"
          tone="forest"
          rightSlot={
            <Link
              href="/"
              className="inline-flex h-9 items-center gap-1.5 rounded-sm bg-ivory px-4 text-xs font-semibold text-forest transition-colors hover:bg-ivory-bright"
            >
              <span>Open Live Map</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-signal" strokeWidth={1.7} />
            </Link>
          }
        />

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left 4 cols: Live Real Telemetry Context + Categorized Prompt Library */}
          <aside className="space-y-4 lg:col-span-4">
            {/* Live Grounded Telemetry Card */}
            <section className="editorial-card rounded-sm p-4">
              <div className="flex items-center justify-between border-b border-line-subtle pb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
                <span className="inline-flex items-center gap-1.5">
                  <Compass className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
                  <span>Connected Live Context</span>
                </span>
                <span className="text-forest">{user ? user.role.toUpperCase() : "PUBLIC"}</span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums">
                <div className="rounded-sm border border-line-subtle bg-surface-base p-2.5">
                  <div className="flex items-center gap-1 text-[9px] uppercase tracking-wider text-ink-muted">
                    <Layers className="h-3 w-3 text-signal" strokeWidth={1.6} />
                    <span>Open Cases</span>
                  </div>
                  <div className="mt-1 font-serif text-xl font-medium text-forest">
                    {incidents?.stats ? incidents.stats.open_count : "--"}
                  </div>
                </div>
                <div className="rounded-sm border border-line-subtle bg-surface-base p-2.5">
                  <div className="flex items-center gap-1 text-[9px] uppercase tracking-wider text-ink-muted">
                    <Flame className="h-3 w-3 text-signal" strokeWidth={1.6} />
                    <span>Hotspots</span>
                  </div>
                  <div className="mt-1 font-serif text-xl font-medium text-forest">
                    {hotspots ? hotspots.dbscan_clusters.length : "--"}
                  </div>
                </div>
                <div className="rounded-sm border border-line-subtle bg-surface-base p-2.5">
                  <div className="flex items-center gap-1 text-[9px] uppercase tracking-wider text-ink-muted">
                    <Database className="h-3 w-3 text-gold" strokeWidth={1.6} />
                    <span>Data Feeds</span>
                  </div>
                  <div className="mt-1 font-serif text-xl font-medium text-forest">
                    {activeSources}/{totalSources}
                  </div>
                </div>
                <div className="rounded-sm border border-line-subtle bg-surface-base p-2.5">
                  <div className="flex items-center gap-1 text-[9px] uppercase tracking-wider text-ink-muted">
                    <ShieldAlert className="h-3 w-3 text-gold" strokeWidth={1.6} />
                    <span>RiskCast 48h</span>
                  </div>
                  <div className="mt-1 font-serif text-xl font-medium text-signal">
                    {riskcast && riskcast.status === "trained" && riskcast.total_hexes > 0
                      ? riskcast.high_risk_hex_count
                      : "--"}
                  </div>
                </div>
              </div>

              <p className="mt-3 text-[11px] leading-relaxed text-ink-muted">
                PulseAI reads live PostGIS records and ML endpoints on the server, respects your
                account role, and never exposes private citizen details or fabricated statistics.
              </p>
            </section>

            {/* Categorized Prompt Library */}
            <section className="editorial-card rounded-sm p-4 space-y-4">
              <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
                Intelligence Prompts
              </div>
              {PROMPT_GROUPS.map((group) => (
                <div key={group.heading} className="space-y-1.5">
                  <div className="font-serif text-xs font-medium text-forest">{group.heading}</div>
                  <div className="flex flex-col gap-1.5">
                    {group.prompts.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => triggerPrompt(p)}
                        className="rounded-sm border border-line-subtle bg-surface-base px-3 py-2 text-left text-[11px] text-ink-secondary transition-all duration-150 hover:border-signal hover:bg-signal-muted hover:text-forest"
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          </aside>

          {/* Right 8 cols: Full-Screen PulseAI Studio */}
          <div className="lg:col-span-8">
            <PulseAssistantPanel mode="fullscreen" externalPrompt={queuedPrompt} />
          </div>
        </div>
      </SurfaceFade>
    </CommandShell>
  );
}
