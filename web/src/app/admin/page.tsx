"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Cpu,
  Database,
  Play,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Upload,
  UserCog,
  Users,
  XCircle,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { CommandShell } from "@/components/command-shell";
import { EditorialPageBanner } from "@/components/editorial-visuals";
import { SurfaceFade } from "@/components/motion-primitives";
import {
  formatCityTime,
  INCIDENT_CATEGORIES,
  type CategoryCode,
} from "@/config/city.config";
import { ApiError, apiFetch } from "@/lib/api";
import { useCurrentUser } from "@/lib/auth";

type UserRole = "citizen" | "field_officer" | "admin";
import { useDataSources, useTriggerIngest, useUploadWards } from "@/lib/layers";
import {
  useAdminModels,
  useModerateIncident,
  useModerationQueue,
} from "@/lib/ml";
import {
  usePriorityWeights,
  useTriggerRiskCastRun,
  useUpdatePriorityWeights,
} from "@/lib/risk";

interface AdminOverview {
  city: string;
  role: string;
  total_users: number;
  verified_users: number;
  users_by_role: Record<string, number>;
}

interface AdminUserItem {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: UserRole;
  is_active: boolean;
  email_verified_at: string | null;
  created_at: string;
  incident_count: number;
}

export default function AdminPage() {
  const t = useTranslations("workspace");
  const tInc = useTranslations("incidents");
  const locale = useLocale();
  const qc = useQueryClient();
  const { data: currentUser } = useCurrentUser();

  const [userSearch, setUserSearch] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState<UserRole | "ALL">("ALL");
  const [userFeedback, setUserFeedback] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery<AdminOverview>({
    queryKey: ["admin", "overview"],
    queryFn: () => apiFetch<AdminOverview>("/api/admin/overview"),
  });
  const { data: adminUsers, isLoading: usersLoading } = useQuery<AdminUserItem[]>({
    queryKey: ["admin", "users", userRoleFilter, userSearch.trim()],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (userRoleFilter !== "ALL") qs.set("role", userRoleFilter);
      if (userSearch.trim()) qs.set("q", userSearch.trim());
      const q = qs.toString();
      return apiFetch<AdminUserItem[]>(`/api/admin/users${q ? `?${q}` : ""}`);
    },
  });
  const updateUser = useMutation({
    mutationFn: ({
      userId,
      role,
      is_active,
    }: {
      userId: string;
      role?: UserRole;
      is_active?: boolean;
    }) =>
      apiFetch<AdminUserItem>(`/api/admin/users/${userId}`, {
        method: "PATCH",
        body: {
          ...(role !== undefined ? { role } : {}),
          ...(is_active !== undefined ? { is_active } : {}),
        },
      }),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["admin", "users"] });
      qc.invalidateQueries({ queryKey: ["admin", "overview"] });
      setUserFeedback(
        `Updated ${updated.email}: role=${updated.role}, active=${updated.is_active ? "yes" : "no"}.`,
      );
    },
    onError: (err) => {
      setUserFeedback(err instanceof ApiError ? err.detail.message : "Could not update account.");
    },
  });
  const { data: sources } = useDataSources();
  const { data: moderationItems, isLoading: modLoading } = useModerationQueue("pending_review");
  const { data: modelsData, isLoading: modelsLoading } = useAdminModels();
  const { data: prioWeights } = usePriorityWeights(true);

  const triggerIngest = useTriggerIngest();
  const uploadWards = useUploadWards();
  const moderateIncident = useModerateIncident();
  const triggerRiskCast = useTriggerRiskCastRun();
  const updatePriorityWeights = useUpdatePriorityWeights();

  const [wardMessage, setWardMessage] = useState<string | null>(null);
  const [catOverrides, setCatOverrides] = useState<Record<string, CategoryCode>>({});
  const [modNotes, setModNotes] = useState<Record<string, string>>({});
  const [modFeedback, setModFeedback] = useState<string | null>(null);
  const [riskRunMessage, setRiskRunMessage] = useState<string | null>(null);
  const [weightForm, setWeightForm] = useState({
    severity: 30,
    reporters: 20,
    criticality: 20,
    age: 15,
    hex_risk: 15,
  });
  const [weightFeedback, setWeightFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!prioWeights) return;
    setWeightForm({
      severity: Math.round(prioWeights.severity * 100),
      reporters: Math.round(prioWeights.reporters * 100),
      criticality: Math.round(prioWeights.criticality * 100),
      age: Math.round(prioWeights.age * 100),
      hex_risk: Math.round(prioWeights.hex_risk * 100),
    });
  }, [prioWeights]);

  async function handleRunRiskCast() {
    setRiskRunMessage(null);
    try {
      const res = await triggerRiskCast.mutateAsync();
      setRiskRunMessage(res.message);
    } catch (err) {
      setRiskRunMessage(err instanceof ApiError ? err.detail.message : "RiskCast run failed.");
    }
  }

  async function handleSaveWeights(e: React.FormEvent) {
    e.preventDefault();
    setWeightFeedback(null);
    try {
      const saved = await updatePriorityWeights.mutateAsync(weightForm);
      setWeightFeedback(
        `Saved normalized weights: Sev ${Math.round(saved.severity * 100)}% / Rep ${Math.round(
          saved.reporters * 100,
        )}% / OSM ${Math.round(saved.criticality * 100)}% / Age ${Math.round(
          saved.age * 100,
        )}% / Risk ${Math.round(saved.hex_risk * 100)}%.`,
      );
    } catch (err) {
      setWeightFeedback(
        err instanceof ApiError ? err.detail.message : "Could not save PriorityAI weights.",
      );
    }
  }

  async function handleWardUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setWardMessage(null);
    try {
      const res = await uploadWards.mutateAsync(file);
      setWardMessage(`Imported ${res.record_count} ward polygon(s).`);
    } catch (err) {
      setWardMessage(err instanceof ApiError ? err.detail.message : "Ward import failed.");
    }
  }

  async function handleModerationAction(
    incidentId: string,
    shortCode: string,
    currentCategory: CategoryCode,
    decision: "approved" | "rejected",
  ) {
    setModFeedback(null);
    try {
      await moderateIncident.mutateAsync({
        incidentId,
        decision,
        correctedCategory: catOverrides[incidentId] ?? currentCategory,
        note: modNotes[incidentId],
      });
      setModFeedback(`${shortCode} marked ${decision}.`);
    } catch (err) {
      setModFeedback(err instanceof ApiError ? err.detail.message : "Moderation action failed.");
    }
  }

  return (
    <CommandShell showMapBase={false}>
      <SurfaceFade className="mx-auto max-w-5xl space-y-5 pb-8">
        <EditorialPageBanner
          kicker="Municipal Control Ledger"
          title={t("adminTitle")}
          description="Manage live Indore data ingestion, RiskCast scoring, human moderation, ML model registry, PriorityAI weights, and operator accounts."
          image="/images/indore-cartography-atlas.jpg"
          tone="forest"
        />

        {isLoading ? (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-sm border border-line-subtle bg-surface-raised"
              />
            ))}
          </div>
        ) : isError || !data ? (
          <div className="rounded-sm border border-sev-critical/40 bg-sev-critical/10 p-4 text-xs text-ink-primary">
            Failed to load administration telemetry from the API.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div className="editorial-card rounded-sm p-5">
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-gold">
                <Users className="h-3.5 w-3.5" strokeWidth={1.6} />
                <span>{t("adminUsersTotal")}</span>
              </div>
              <div className="mt-2 font-serif text-3xl font-medium tabular-nums text-forest">
                {data.total_users}
              </div>
            </div>

            <div className="editorial-card rounded-sm p-5">
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-gold">
                {t("adminUsersVerified")}
              </div>
              <div className="mt-2 font-serif text-3xl font-medium tabular-nums text-forest">
                {data.verified_users}
              </div>
            </div>

            <div className="editorial-card rounded-sm p-5">
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-gold">
                {t("adminRoleBreakdown")}
              </div>
              <div className="mt-2.5 space-y-1 font-mono text-xs tabular-nums">
                {Object.entries(data.users_by_role).map(([role, count]) => (
                  <div key={role} className="flex justify-between">
                    <span className="text-ink-secondary">
                      {t(`roleLabels.${role}` as never)}
                    </span>
                    <span className="font-semibold text-forest">{count}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Phase 4: Human Moderator Review Queue */}
        <section
          data-testid="admin-moderation-queue"
          className="rounded-sm border border-line-subtle bg-surface-raised p-5"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-signal">
              <ShieldAlert className="h-4 w-4" strokeWidth={1.5} />
              <span>{t("moderationQueueTitle")}</span>
            </div>
            <span className="rounded-sm border border-line-strong bg-surface-base px-2 py-0.5 font-mono text-[11px] tabular-nums text-ink-primary">
              Pending: {moderationItems?.length ?? 0}
            </span>
          </div>

          {modFeedback && (
            <div
              data-testid="moderation-feedback"
              className="mb-3 rounded-sm border border-line-strong bg-surface-panel px-3 py-2 font-mono text-[11px] text-ink-primary"
            >
              {modFeedback}
            </div>
          )}

          {modLoading ? (
            <div className="h-20 animate-pulse rounded-sm bg-surface-panel" />
          ) : !moderationItems || moderationItems.length === 0 ? (
            <p className="rounded-sm border border-line-subtle bg-surface-base p-4 text-xs text-ink-muted">
              {t("moderationQueueEmpty")}
            </p>
          ) : (
            <div className="divide-y divide-line-subtle">
              {moderationItems.map((inc) => {
                const chosenCat = catOverrides[inc.id] ?? inc.category;
                return (
                  <div
                    key={inc.id}
                    data-testid={`mod-item-${inc.short_code}`}
                    className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="flex min-w-0 gap-3">
                      {inc.thumbnail_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={inc.thumbnail_url}
                          alt={inc.short_code}
                          className="h-16 w-20 shrink-0 rounded-sm border border-line-subtle object-cover"
                        />
                      ) : (
                        <div className="flex h-16 w-20 shrink-0 items-center justify-center rounded-sm border border-line-subtle bg-surface-base font-mono text-xs text-ink-muted">
                          {inc.category}
                        </div>
                      )}
                      <div className="min-w-0 text-xs">
                        <div className="flex flex-wrap items-center gap-2 font-mono">
                          <span className="font-semibold text-ink-primary">{inc.short_code}</span>
                          <span className="rounded-sm border border-line-strong bg-surface-base px-1.5 py-0.5 text-[10px] text-signal">
                            {inc.category}
                          </span>
                          <span className="text-[10px] text-ink-muted">
                            AI:{" "}
                            {inc.ai_suggested_category
                              ? `${inc.ai_suggested_category} (${
                                  inc.ai_confidence !== null
                                    ? `${Math.round(inc.ai_confidence * 100)}%`
                                    : "--"
                                })`
                              : inc.ai_model_status}
                          </span>
                        </div>
                        <p className="mt-1 text-ink-secondary">
                          {inc.description || inc.address_hint || "No note attached."}
                        </p>
                        <div className="mt-1 font-mono text-[10px] tabular-nums text-ink-muted">
                          {formatCityTime(inc.created_at)} · {inc.lat.toFixed(4)}N,{" "}
                          {inc.lon.toFixed(4)}E
                          {inc.ai_severity_cues?.matched_cues &&
                            inc.ai_severity_cues.matched_cues.length > 0 && (
                              <span className="ml-2 text-signal">
                                Cues: {inc.ai_severity_cues.matched_cues.join(", ")}
                              </span>
                            )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col gap-2 sm:w-64">
                      <select
                        aria-label={`Category override for ${inc.short_code}`}
                        value={chosenCat}
                        onChange={(e) =>
                          setCatOverrides((prev) => ({
                            ...prev,
                            [inc.id]: e.target.value as CategoryCode,
                          }))
                        }
                        className="h-7 rounded-sm border border-line-strong bg-surface-base px-2 font-mono text-[11px] text-ink-primary"
                      >
                        {INCIDENT_CATEGORIES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} - {locale === "hi" ? c.labelHi : c.labelEn}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        placeholder="Optional moderator note"
                        value={modNotes[inc.id] ?? ""}
                        onChange={(e) =>
                          setModNotes((prev) => ({ ...prev, [inc.id]: e.target.value }))
                        }
                        className="h-7 rounded-sm border border-line-subtle bg-surface-base px-2 text-[11px] text-ink-primary placeholder:text-ink-muted"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={moderateIncident.isPending}
                          data-testid={`mod-approve-${inc.short_code}`}
                          onClick={() =>
                            handleModerationAction(inc.id, inc.short_code, inc.category, "approved")
                          }
                          className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-sm bg-sev-ok px-2 font-mono text-[11px] font-semibold text-surface-base hover:opacity-90 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                          <span>{tInc("moderationStates.approved")}</span>
                        </button>
                        <button
                          type="button"
                          disabled={moderateIncident.isPending}
                          data-testid={`mod-reject-${inc.short_code}`}
                          onClick={() =>
                            handleModerationAction(inc.id, inc.short_code, inc.category, "rejected")
                          }
                          className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-sm border border-sev-critical/50 bg-sev-critical/10 px-2 font-mono text-[11px] text-sev-critical hover:bg-sev-critical/20 disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" strokeWidth={1.5} />
                          <span>{tInc("moderationStates.rejected")}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Phase 4: Real ML Model Registry & Local Indore Training Counts */}
        <section
          data-testid="admin-models-panel"
          className="rounded-sm border border-line-subtle bg-surface-raised p-5"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-signal">
              <Cpu className="h-4 w-4" strokeWidth={1.5} />
              <span>{t("adminModelsTitle")}</span>
            </div>
            <button
              type="button"
              disabled={triggerRiskCast.isPending}
              data-testid="admin-run-riskcast-btn"
              onClick={handleRunRiskCast}
              className="inline-flex h-7 items-center gap-1.5 rounded-sm border border-line-strong bg-surface-panel px-2.5 font-mono text-[11px] text-ink-primary hover:bg-surface-hover disabled:opacity-50"
            >
              <Play className="h-3 w-3 text-signal" strokeWidth={1.5} />
              <span>{triggerRiskCast.isPending ? "Scoring..." : "Run RiskCast scoring"}</span>
            </button>
          </div>
          {riskRunMessage && (
            <div
              data-testid="admin-riskcast-feedback"
              className="mb-3 rounded-sm border border-line-strong bg-surface-panel px-3 py-2 font-mono text-[11px] text-ink-primary"
            >
              {riskRunMessage}
            </div>
          )}

          {modelsLoading || !modelsData ? (
            <div className="h-28 animate-pulse rounded-sm bg-surface-panel" />
          ) : (
            <div className="space-y-4">
              <div className="divide-y divide-line-subtle rounded-sm border border-line-subtle bg-surface-base font-mono text-xs">
                {modelsData.models.map((m) => (
                  <div
                    key={m.module}
                    data-testid={`model-row-${m.module}`}
                    className="flex flex-wrap items-start justify-between gap-3 p-3.5"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink-primary">{m.name}</span>
                        <span
                          className={`rounded-sm border px-1.5 py-0.5 text-[10px] uppercase ${
                            m.status === "trained"
                              ? "border-sev-ok/50 bg-sev-ok/10 text-sev-ok"
                              : "border-line-strong bg-surface-panel text-ink-muted"
                          }`}
                        >
                          {m.status}
                        </span>
                        {m.is_baseline && (
                          <span className="rounded-sm border border-sev-high/40 bg-sev-high/10 px-1.5 py-0.5 text-[10px] text-signal">
                            BASELINE
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-ink-secondary">{m.message}</p>
                      <div className="text-[10px] text-ink-muted">
                        Version: {m.version ?? "--"} · Trained:{" "}
                        {m.trained_at ? formatCityTime(m.trained_at) : "never"} · Artifact:{" "}
                        {m.artifact_path ?? "--"}
                      </div>
                    </div>

                    <div className="text-right text-[11px] tabular-nums">
                      <div className="text-ink-muted">Held-out Macro F1</div>
                      <div className="mt-0.5 text-sm font-semibold text-ink-primary">
                        {m.metrics?.macro_f1 !== undefined
                          ? `${(m.metrics.macro_f1 * 100).toFixed(1)}%`
                          : "--"}
                      </div>
                      {m.metrics?.eval_samples !== undefined && (
                        <div className="text-[10px] text-ink-muted">
                          n={m.metrics.eval_samples}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between font-mono text-[11px] text-ink-muted">
                  <span className="uppercase tracking-wider">{t("localDatasetTitle")}</span>
                  <span className="tabular-nums text-signal">
                    Total: {modelsData.local_training.total}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {INCIDENT_CATEGORIES.map((cat) => (
                    <div
                      key={cat.code}
                      className="rounded-sm border border-line-subtle bg-surface-base p-2.5 text-center font-mono"
                    >
                      <div className="text-[11px] text-signal">{cat.code}</div>
                      <div className="mt-1 text-base tabular-nums text-ink-primary">
                        {modelsData.local_training.by_class[cat.code] ?? 0}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Phase 5: PriorityAI Configurable Scoring Weights */}
        <section
          data-testid="admin-priority-weights-panel"
          className="rounded-sm border border-line-subtle bg-surface-raised p-5"
        >
          <div className="mb-3 flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-signal">
            <Sliders className="h-4 w-4" strokeWidth={1.5} />
            <span>{t("priorityWeightsTitle")}</span>
          </div>
          <p className="text-xs text-ink-secondary">
            Configure relative PriorityAI factor weights for the Indore Officer Queue. Saved values
            are automatically normalized to 100%; while RiskCast is untrained, the remaining four
            live weights renormalize cleanly.
          </p>

          <form onSubmit={handleSaveWeights} className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
              {(
                [
                  ["severity", "Severity"],
                  ["reporters", "Reporters"],
                  ["criticality", "OSM Criticality"],
                  ["age", "Open Age"],
                  ["hex_risk", "RiskCast 48h"],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="rounded-sm border border-line-subtle bg-surface-base p-2.5 font-mono text-xs"
                >
                  <span className="block text-[10px] uppercase text-ink-muted">{label}</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    data-testid={`priority-weight-${key}`}
                    value={weightForm[key]}
                    onChange={(e) =>
                      setWeightForm((prev) => ({
                        ...prev,
                        [key]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                      }))
                    }
                    className="mt-1.5 h-8 w-full rounded-sm border border-line-strong bg-surface-raised px-2 tabular-nums text-ink-primary focus:border-signal focus:outline-none"
                  />
                </label>
              ))}
            </div>

            {weightFeedback && (
              <div
                data-testid="priority-weights-feedback"
                className="rounded-sm border border-line-strong bg-surface-panel px-3 py-2 font-mono text-[11px] text-ink-primary"
              >
                {weightFeedback}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={updatePriorityWeights.isPending}
                data-testid="priority-weights-save"
                className="inline-flex h-9 items-center rounded-sm bg-forest px-5 font-mono text-xs font-semibold text-ivory transition-colors hover:bg-forest-hover disabled:opacity-50"
              >
                {updatePriorityWeights.isPending ? "Saving..." : "Save PriorityAI weights"}
              </button>
            </div>
          </form>
        </section>

        {/* Phase 6: Users & Role Management */}
        <section
          data-testid="admin-users-panel"
          className="rounded-sm border border-line-subtle bg-surface-raised p-5"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-signal">
              <UserCog className="h-4 w-4" strokeWidth={1.5} />
              <span>{t("adminUsersManageTitle")}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                aria-label="Search users"
                data-testid="admin-users-search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search name or email"
                className="h-7 rounded-sm border border-line-strong bg-surface-base px-2.5 text-xs text-ink-primary placeholder:text-ink-muted focus:border-signal focus:outline-none"
              />
              <select
                aria-label="Filter role"
                value={userRoleFilter}
                onChange={(e) => setUserRoleFilter(e.target.value as UserRole | "ALL")}
                className="h-7 rounded-sm border border-line-strong bg-surface-base px-2 font-mono text-[11px] text-ink-primary"
              >
                <option value="ALL">All roles</option>
                <option value="citizen">{t("roleLabels.citizen")}</option>
                <option value="field_officer">{t("roleLabels.field_officer")}</option>
                <option value="admin">{t("roleLabels.admin")}</option>
              </select>
            </div>
          </div>

          {userFeedback && (
            <div
              data-testid="admin-users-feedback"
              className="mb-3 rounded-sm border border-line-strong bg-surface-panel px-3 py-2 font-mono text-[11px] text-ink-primary"
            >
              {userFeedback}
            </div>
          )}

          {usersLoading ? (
            <div className="h-20 animate-pulse rounded-sm bg-surface-panel" />
          ) : !adminUsers || adminUsers.length === 0 ? (
            <p className="rounded-sm border border-line-subtle bg-surface-base p-4 text-xs text-ink-muted">
              No matching user accounts found.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-sm border border-line-subtle bg-surface-base">
              <table className="w-full text-left font-mono text-[11px]">
                <thead className="border-b border-line-subtle bg-surface-panel text-[10px] uppercase text-ink-muted">
                  <tr>
                    <th className="px-3 py-2">Account</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Reports</th>
                    <th className="px-3 py-2">Role</th>
                    <th className="px-3 py-2 text-right">Access</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {adminUsers.map((u) => {
                    const isSelf = currentUser?.id === u.id;
                    return (
                      <tr key={u.id} data-testid={`admin-user-row-${u.email}`}>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5 text-ink-primary">
                            <span className="font-sans text-xs font-medium">{u.full_name}</span>
                            {isSelf && (
                              <span className="rounded-sm border border-line-strong bg-surface-panel px-1 py-0.5 text-[9px] text-signal">
                                YOU
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-ink-muted">
                            {u.email} · {formatCityTime(u.created_at)}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            <span
                              className={`rounded-sm border px-1.5 py-0.5 text-[9px] ${
                                u.email_verified_at
                                  ? "border-sev-ok/40 bg-sev-ok/10 text-sev-ok"
                                  : "border-sev-high/40 bg-sev-high/10 text-signal"
                              }`}
                            >
                              {u.email_verified_at ? "VERIFIED" : "UNVERIFIED"}
                            </span>
                            {!u.is_active && (
                              <span className="rounded-sm border border-sev-critical/50 bg-sev-critical/10 px-1.5 py-0.5 text-[9px] text-sev-critical">
                                DISABLED
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 tabular-nums text-ink-secondary">
                          {u.incident_count}
                        </td>
                        <td className="px-3 py-2.5">
                          <select
                            aria-label={`Role for ${u.email}`}
                            data-testid={`admin-user-role-${u.email}`}
                            disabled={isSelf || updateUser.isPending}
                            value={u.role}
                            onChange={(e) =>
                              updateUser.mutate({ userId: u.id, role: e.target.value as UserRole })
                            }
                            className="h-7 rounded-sm border border-line-strong bg-surface-raised px-2 text-[11px] text-ink-primary disabled:opacity-50"
                          >
                            <option value="citizen">{t("roleLabels.citizen")}</option>
                            <option value="field_officer">{t("roleLabels.field_officer")}</option>
                            <option value="admin">{t("roleLabels.admin")}</option>
                          </select>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            disabled={isSelf || updateUser.isPending}
                            data-testid={`admin-user-toggle-${u.email}`}
                            onClick={() =>
                              updateUser.mutate({ userId: u.id, is_active: !u.is_active })
                            }
                            className={`h-7 rounded-sm border px-2.5 text-[10px] disabled:opacity-40 ${
                              u.is_active
                                ? "border-sev-critical/40 bg-sev-critical/10 text-sev-critical hover:bg-sev-critical/20"
                                : "border-sev-ok/40 bg-sev-ok/10 text-sev-ok hover:bg-sev-ok/20"
                            }`}
                          >
                            {u.is_active ? "Disable" : "Re-enable"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Real External Data Sources & Ingestion Controls */}
        <section className="rounded-sm border border-line-subtle bg-surface-raised p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-signal">
              <Database className="h-4 w-4" strokeWidth={1.5} />
              <span>{t("dataSourcesTitle")}</span>
            </div>
            <button
              type="button"
              disabled={triggerIngest.isPending}
              onClick={() => triggerIngest.mutate("all")}
              className="inline-flex h-7 items-center gap-1.5 rounded-sm border border-line-strong bg-surface-panel px-2.5 font-mono text-[11px] text-ink-primary hover:bg-surface-hover disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${triggerIngest.isPending ? "animate-spin" : ""}`}
                strokeWidth={1.5}
              />
              <span>Refresh all feeds</span>
            </button>
          </div>

          <div className="divide-y divide-line-subtle font-mono text-xs">
            {(sources ?? []).map((src) => (
              <div
                key={src.source_key}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div>
                  <div className="text-ink-primary">{src.source_name}</div>
                  <div className="mt-0.5 text-[11px] tabular-nums text-ink-muted">
                    Status:{" "}
                    <span
                      className={
                        src.status === "ok"
                          ? "text-sev-ok"
                          : src.status === "error"
                            ? "text-sev-critical"
                            : "text-ink-secondary"
                      }
                    >
                      {src.status.toUpperCase()}
                    </span>{" "}
                    · Records: {src.record_count} · Updated:{" "}
                    {src.last_updated_at ? formatCityTime(src.last_updated_at) : "never"}
                  </div>
                  {src.error_message && (
                    <div className="mt-1 text-[11px] text-sev-critical">{src.error_message}</div>
                  )}
                </div>

                {src.source_key === "wards_indore" ? (
                  <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm border border-line-strong bg-surface-panel px-2.5 text-[11px] text-ink-primary hover:bg-surface-hover">
                    <Upload className="h-3.5 w-3.5 text-signal" strokeWidth={1.5} />
                    <span>{uploadWards.isPending ? "Importing..." : "Upload GeoJSON"}</span>
                    <input
                      type="file"
                      accept=".geojson,.json,application/geo+json,application/json"
                      onChange={handleWardUpload}
                      className="sr-only"
                    />
                  </label>
                ) : (
                  <button
                    type="button"
                    disabled={triggerIngest.isPending}
                    onClick={() => triggerIngest.mutate(src.source_key)}
                    className="inline-flex h-7 items-center gap-1.5 rounded-sm border border-line-subtle bg-surface-base px-2.5 text-[11px] text-ink-secondary hover:border-line-strong hover:text-ink-primary disabled:opacity-50"
                  >
                    <RefreshCw className="h-3 w-3" strokeWidth={1.5} />
                    <span>Refresh</span>
                  </button>
                )}
              </div>
            ))}
          </div>

          {wardMessage && (
            <div className="mt-3 rounded-sm border border-line-strong bg-surface-panel px-3 py-2 font-mono text-[11px] text-ink-primary">
              {wardMessage}
            </div>
          )}
          <p className="mt-3 font-mono text-[11px] text-ink-muted">
            CLI Shapefile/GeoJSON import:{" "}
            <code className="text-ink-secondary">
              python -m app.cli import-wards --file indore_wards.shp
            </code>
          </p>
        </section>
      </SurfaceFade>
    </CommandShell>
  );
}
