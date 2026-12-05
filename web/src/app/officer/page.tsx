"use client";

import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Database,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { CommandShell } from "@/components/command-shell";
import { EditorialPageBanner } from "@/components/editorial-visuals";
import { IncidentDetailPanel } from "@/components/incident-detail-panel";
import { SurfaceFade } from "@/components/motion-primitives";
import {
  formatCityTime,
  INCIDENT_CATEGORIES,
  type CategoryCode,
} from "@/config/city.config";
import { ApiError, apiFetch } from "@/lib/api";
import {
  INCIDENT_STATUSES,
  STATUS_COLORS,
  useIncidents,
  type IncidentStatus,
} from "@/lib/incidents";
import { useTrainingImageStats, useUploadTrainingImages } from "@/lib/ml";

interface OfficerOverview {
  city: string;
  role: string;
  active_officers: number;
}

export default function OfficerPage() {
  const t = useTranslations();
  const locale = useLocale();
  const [activeTab, setActiveTab] = useState<"queue" | "collect">("queue");
  const [selectedCategory, setSelectedCategory] = useState<CategoryCode | "ALL">("ALL");
  const [selectedStatus, setSelectedStatus] = useState<IncidentStatus | "ALL">("ALL");
  const [sortBy, setSortBy] = useState<"priority" | "newest">("priority");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Local Indore bulk training data state
  const [bulkLabel, setBulkLabel] = useState<CategoryCode>("WTR");
  const [bulkNotes, setBulkNotes] = useState("");
  const [bulkFiles, setBulkFiles] = useState<File[]>([]);
  const [bulkFeedback, setBulkFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null,
  );

  const { data: overview } = useQuery<OfficerOverview>({
    queryKey: ["officer", "overview"],
    queryFn: () => apiFetch<OfficerOverview>("/api/officer/overview"),
  });

  const { data: listData, isLoading } = useIncidents({
    categories: selectedCategory === "ALL" ? undefined : [selectedCategory],
    statuses: selectedStatus === "ALL" ? undefined : [selectedStatus],
    sort: sortBy,
  });

  const { data: trainingStats, isLoading: trainingLoading } = useTrainingImageStats();
  const uploadTraining = useUploadTrainingImages();

  const items = listData?.items ?? [];
  const activeId = selectedId ?? items[0]?.id ?? null;

  async function handleBulkUpload(e: React.FormEvent) {
    e.preventDefault();
    setBulkFeedback(null);
    if (bulkFiles.length === 0) {
      setBulkFeedback({ kind: "err", text: "Select at least one local Indore photo to upload." });
      return;
    }
    const fd = new FormData();
    fd.append("label", bulkLabel);
    if (bulkNotes.trim()) fd.append("notes", bulkNotes.trim());
    for (const file of bulkFiles) {
      fd.append("photos", file);
    }
    try {
      const created = await uploadTraining.mutateAsync(fd);
      setBulkFiles([]);
      setBulkNotes("");
      setBulkFeedback({
        kind: "ok",
        text: `Uploaded ${created.length} privacy-blurred photo(s) labelled ${bulkLabel}.`,
      });
    } catch (err) {
      setBulkFeedback({
        kind: "err",
        text: err instanceof ApiError ? err.detail.message : "Upload failed.",
      });
    }
  }

  return (
    <CommandShell showMapBase={false}>
      <SurfaceFade className="mx-auto flex max-w-6xl flex-col gap-5 pb-8">
        <EditorialPageBanner
          kicker="Field Dispatch & Triage"
          title={t("workspace.officerTitle")}
          description={t("workspace.officerBody", { count: overview?.active_officers ?? 0 })}
          image="/images/indore-cartography-atlas.jpg"
          tone="forest"
          rightSlot={
            <div className="flex items-center gap-1.5 rounded-sm border border-gold/35 bg-forest-deep/85 p-1 font-mono text-[11px]">
              <button
                type="button"
                data-testid="officer-tab-queue"
                onClick={() => setActiveTab("queue")}
                className={`rounded-sm px-3 py-1.5 transition-all duration-150 ${
                  activeTab === "queue"
                    ? "bg-ivory font-semibold text-forest"
                    : "text-sandstone hover:text-ivory"
                }`}
              >
                {t("workspace.officerTabQueue")}
              </button>
              <button
                type="button"
                data-testid="officer-tab-collect"
                onClick={() => setActiveTab("collect")}
                className={`inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 transition-all duration-150 ${
                  activeTab === "collect"
                    ? "bg-ivory font-semibold text-forest"
                    : "text-sandstone hover:text-ivory"
                }`}
              >
                <Database className="h-3.5 w-3.5" strokeWidth={1.6} />
                <span>{t("workspace.officerTabCollect")}</span>
                <span className="tabular-nums opacity-80">({trainingStats?.total ?? 0})</span>
              </button>
            </div>
          }
        />

        {activeTab === "queue" && (
          <div className="editorial-card flex flex-wrap items-center gap-2.5 rounded-sm px-4 py-3">
            <select
              aria-label="Filter category"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value as CategoryCode | "ALL")}
              className="h-8 rounded-sm border border-line-strong bg-surface-base px-2.5 font-mono text-xs text-ink-primary focus:border-signal focus:outline-none"
            >
              <option value="ALL">{t("incidents.allCategories")}</option>
              {INCIDENT_CATEGORIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} - {locale === "hi" ? c.labelHi : c.labelEn}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter status"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value as IncidentStatus | "ALL")}
              className="h-8 rounded-sm border border-line-strong bg-surface-base px-2.5 font-mono text-xs text-ink-primary focus:border-signal focus:outline-none"
            >
              <option value="ALL">{t("incidents.allStatuses")}</option>
              {INCIDENT_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {t(`incidents.statuses.${st}` as never)}
                </option>
              ))}
            </select>

            <select
              aria-label="Sort order"
              data-testid="officer-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "priority" | "newest")}
              className="h-8 rounded-sm border border-signal/50 bg-signal-muted px-2.5 font-mono text-xs font-medium text-signal focus:border-signal focus:outline-none"
            >
              <option value="priority">Sort: PriorityAI score</option>
              <option value="newest">Sort: Newest first</option>
            </select>
          </div>
        )}

        {activeTab === "queue" ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Incident Queue */}
            <div className="editorial-card rounded-sm lg:col-span-7">
              <div className="flex items-center justify-between border-b border-line-subtle bg-surface-panel/55 px-4 py-3 font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
                <span>
                  {t("workspace.openIncidents")}:{" "}
                  <strong className="text-forest">{listData?.stats.open_count ?? 0}</strong>
                </span>
                <span>
                  {t("workspace.resolvedIncidents")}:{" "}
                  <strong className="text-sev-ok">{listData?.stats.resolved_count ?? 0}</strong>
                </span>
              </div>

              {isLoading ? (
                <div className="space-y-2 p-4">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-14 animate-pulse rounded-sm bg-surface-panel" />
                  ))}
                </div>
              ) : items.length === 0 ? (
                <div className="p-6 text-xs text-ink-secondary">
                  {listData?.stats.total === 0
                    ? t("workspace.emptyMapTitle")
                    : t("incidents.noMatchesTitle")}
                </div>
              ) : (
                <ul className="divide-y divide-line-subtle">
                  {items.map((inc) => {
                    const selected = inc.id === activeId;
                    return (
                      <li key={inc.id}>
                        <button
                          type="button"
                          data-testid={`officer-row-${inc.short_code}`}
                          onClick={() => setSelectedId(inc.id)}
                          className={`flex w-full items-center justify-between gap-3 border-l-2 px-4 py-3.5 text-left text-xs transition-all duration-150 ${
                            selected
                              ? "border-l-signal bg-surface-panel/75"
                              : "border-l-transparent hover:border-l-gold hover:bg-surface-base/90"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-semibold text-ink-primary">
                                {inc.short_code}
                              </span>
                              <span className="rounded-sm border border-line-strong bg-surface-base px-1.5 py-0.5 font-mono text-[10px] text-signal">
                                {inc.category}
                              </span>
                              {inc.moderation_status === "pending_review" && (
                                <span className="rounded-sm border border-sev-high/40 bg-sev-high/10 px-1 py-0.5 font-mono text-[9px] text-signal">
                                  PENDING
                                </span>
                              )}
                              <span className="truncate text-ink-secondary">
                                {inc.address_hint || inc.description || "--"}
                              </span>
                            </div>
                            <div className="mt-1 font-mono text-[10px] tabular-nums text-ink-muted">
                              {formatCityTime(inc.created_at)} ·{" "}
                              {t("incidents.reportersCount", { count: inc.reporter_count })}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {inc.priority && (
                              <span
                                data-testid={`officer-prio-${inc.short_code}`}
                                className={`rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                                  inc.priority.band === "critical"
                                    ? "border-sev-critical/50 bg-sev-critical/10 text-sev-critical"
                                    : inc.priority.band === "high"
                                      ? "border-sev-high/50 bg-sev-high/10 text-signal"
                                      : "border-line-subtle bg-surface-base text-ink-secondary"
                                }`}
                              >
                                P {inc.priority.total_score.toFixed(0)}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1.5 rounded-sm border border-line-subtle bg-surface-base px-2 py-0.5 font-mono text-[10px] text-ink-primary">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: STATUS_COLORS[inc.status] }}
                              />
                              <span>{t(`incidents.statuses.${inc.status}` as never)}</span>
                            </span>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Click-through inspector, label correction & workflow controls */}
            <div className="rounded-sm border border-line-subtle bg-surface-raised lg:col-span-5">
              {activeId ? (
                <IncidentDetailPanel incidentId={activeId} />
              ) : (
                <div className="p-6 text-xs text-ink-muted">{t("workspace.noDataYet")}</div>
              )}
            </div>
          </div>
        ) : (
          /* Local Indore Data Collection mode */
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <section className="rounded-sm border border-line-subtle bg-surface-raised p-5 lg:col-span-5">
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-signal">
                <Camera className="h-4 w-4" strokeWidth={1.5} />
                <span>Bulk Upload Local Indore Photos</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                Build a local Indore fine-tuning dataset for UrbanEye across monsoon waterlogging,
                night streetlights, potholes, garbage, and road damage.
              </p>

              <form onSubmit={handleBulkUpload} className="mt-4 space-y-3.5">
                <div>
                  <label
                    htmlFor="bulk-label"
                    className="mb-1 block text-xs font-medium text-ink-secondary"
                  >
                    Class label
                  </label>
                  <select
                    id="bulk-label"
                    data-testid="bulk-label-select"
                    value={bulkLabel}
                    onChange={(e) => setBulkLabel(e.target.value as CategoryCode)}
                    className="h-9 w-full rounded-sm border border-line-strong bg-surface-base px-2.5 font-mono text-xs text-ink-primary focus:border-signal focus:outline-none"
                  >
                    {INCIDENT_CATEGORIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} - {locale === "hi" ? c.labelHi : c.labelEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="bulk-photos"
                    className="mb-1 block text-xs font-medium text-ink-secondary"
                  >
                    Local Indore photos (up to 10 per batch)
                  </label>
                  <input
                    id="bulk-photos"
                    data-testid="bulk-photos-input"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    onChange={(e) => setBulkFiles(Array.from(e.target.files ?? []))}
                    className="block w-full text-xs text-ink-secondary file:mr-2.5 file:rounded-sm file:border file:border-line-strong file:bg-surface-panel file:px-3 file:py-1.5 file:text-xs file:text-ink-primary"
                  />
                  {bulkFiles.length > 0 && (
                    <p className="mt-1 font-mono text-[10px] text-ink-muted">
                      {bulkFiles.length} file(s) selected
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="bulk-notes"
                    className="mb-1 block text-xs font-medium text-ink-secondary"
                  >
                    Field context note (optional)
                  </label>
                  <input
                    id="bulk-notes"
                    type="text"
                    maxLength={240}
                    value={bulkNotes}
                    onChange={(e) => setBulkNotes(e.target.value)}
                    placeholder="e.g. Rajwada night capture, heavy monsoon runoff"
                    className="h-9 w-full rounded-sm border border-line-subtle bg-surface-base px-3 text-xs text-ink-primary placeholder:text-ink-muted focus:border-signal focus:outline-none"
                  />
                </div>

                <div className="flex items-start gap-1.5 rounded-sm border border-line-subtle bg-surface-base p-2.5 font-mono text-[10px] text-ink-muted">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sev-ok" strokeWidth={1.5} />
                  <span>{t("incidents.privacyBlurNotice")}</span>
                </div>

                {bulkFeedback && (
                  <div
                    data-testid="bulk-upload-feedback"
                    className={`flex items-start gap-2 rounded-sm border px-3 py-2 text-xs ${
                      bulkFeedback.kind === "ok"
                        ? "border-sev-ok/40 bg-sev-ok/10 text-ink-primary"
                        : "border-sev-critical/50 bg-sev-critical/10 text-ink-primary"
                    }`}
                  >
                    {bulkFeedback.kind === "ok" ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-sev-ok" strokeWidth={1.5} />
                    ) : (
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0 text-sev-critical"
                        strokeWidth={1.5}
                      />
                    )}
                    <span>{bulkFeedback.text}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={uploadTraining.isPending || bulkFiles.length === 0}
                  data-testid="bulk-upload-submit"
                  className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-sm bg-signal text-xs font-semibold text-surface-base hover:bg-signal-hover disabled:opacity-50"
                >
                  {uploadTraining.isPending && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
                  )}
                  <span>Upload and label for Indore training</span>
                </button>
              </form>
            </section>

            <section className="rounded-sm border border-line-subtle bg-surface-raised p-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
                  {t("workspace.localDatasetTitle")}
                </h2>
                <span
                  data-testid="training-total-count"
                  className="font-mono text-xs tabular-nums text-signal"
                >
                  Total: {trainingStats?.total ?? 0}
                </span>
              </div>

              {trainingLoading ? (
                <div className="mt-4 h-24 animate-pulse rounded-sm bg-surface-panel" />
              ) : (
                <>
                  <div className="mt-3 grid grid-cols-5 gap-2">
                    {INCIDENT_CATEGORIES.map((cat) => (
                      <div
                        key={cat.code}
                        data-testid={`training-count-${cat.code}`}
                        className="rounded-sm border border-line-subtle bg-surface-base p-2.5 text-center font-mono"
                      >
                        <div className="text-[11px] text-signal">{cat.code}</div>
                        <div className="mt-1 text-lg tabular-nums text-ink-primary">
                          {trainingStats?.by_class[cat.code] ?? 0}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-3 flex flex-wrap gap-3 font-mono text-[11px] text-ink-muted">
                    <span>Bulk upload: {trainingStats?.by_source.bulk_upload ?? 0}</span>
                    <span>Officer corrections: {trainingStats?.by_source.officer_correction ?? 0}</span>
                    <span>Moderator verified: {trainingStats?.by_source.moderator_verified ?? 0}</span>
                  </div>

                  <div className="mt-4">
                    <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                      Recent labelled captures
                    </div>
                    {!trainingStats || trainingStats.recent.length === 0 ? (
                      <p className="rounded-sm border border-line-subtle bg-surface-base p-4 text-xs text-ink-muted">
                        No local Indore training images uploaded yet.
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                        {trainingStats.recent.map((img) => (
                          <div
                            key={img.id}
                            className="overflow-hidden rounded-sm border border-line-subtle bg-surface-base"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={img.url}
                              alt={img.label}
                              className="h-24 w-full object-cover"
                            />
                            <div className="flex items-center justify-between px-2 py-1 font-mono text-[10px]">
                              <span className="text-signal">{img.label}</span>
                              <span className="text-ink-muted">{img.source}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <p className="mt-4 font-mono text-[11px] text-ink-muted">
                    Export to local class folders for Colab / PyTorch fine-tuning:{" "}
                    <code className="text-ink-secondary">
                      python -m app.cli export-local-dataset --out data/local_indore
                    </code>
                  </p>
                </>
              )}
            </section>
          </div>
        )}
      </SurfaceFade>
    </CommandShell>
  );
}
