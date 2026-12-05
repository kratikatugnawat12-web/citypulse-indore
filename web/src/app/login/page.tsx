"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, CheckCircle2, Mail } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { AuthSplitShell } from "@/components/auth-split-shell";
import { formatCityTime } from "@/config/city.config";
import { ApiError, apiFetch } from "@/lib/api";
import { AUTH_QUERY_KEY, useAuthProviders, type SessionResponse } from "@/lib/auth";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

type LoginFormValues = z.infer<typeof loginSchema>;

function LoginForm() {
  const t = useTranslations("auth");
  const router = useRouter();
  const searchParams = useSearchParams();
  const qc = useQueryClient();
  const { data: providers } = useAuthProviders();

  const nextPath = searchParams.get("next");
  const resetDone = searchParams.get("reset") === "1";
  const oauthError = searchParams.get("error") === "google_failed";

  const [serverError, setServerError] = useState<{
    code: string;
    extra?: string;
    showResend?: boolean;
  } | null>(oauthError ? { code: "google_failed" } : null);
  const [resendSent, setResendSent] = useState(false);
  const [resending, setResending] = useState(false);

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  });

  async function onSubmit(values: LoginFormValues) {
    setServerError(null);
    setResendSent(false);
    try {
      const data = await apiFetch<SessionResponse>("/api/auth/login", {
        method: "POST",
        body: values,
        skipRefresh: true,
      });
      qc.setQueryData(AUTH_QUERY_KEY, data.user);
      const safeNext =
        nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//") ? nextPath : "/";
      router.push(safeNext);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        const { code, attempts_remaining, locked_until, retry_after } = err.detail;
        let extra: string | undefined;
        if (code === "invalid_credentials" && typeof attempts_remaining === "number") {
          extra = t("errors.attempts_remaining", { count: attempts_remaining });
        } else if (code === "account_locked" && locked_until) {
          extra = t("errors.locked_until", { time: formatCityTime(locked_until) });
        } else if (code === "rate_limited" && typeof retry_after === "number") {
          extra = t("errors.rate_limited", { seconds: retry_after });
        }
        setServerError({
          code,
          extra,
          showResend: code === "email_not_verified",
        });
      } else {
        setServerError({ code: "generic" });
      }
    }
  }

  async function handleResend() {
    const email = getValues("email");
    if (!email) return;
    setResending(true);
    try {
      await apiFetch("/api/auth/resend-verification", {
        method: "POST",
        body: { email },
        skipRefresh: true,
      });
      setResendSent(true);
    } finally {
      setResending(false);
    }
  }

  const errorMessage = serverError
    ? serverError.code === "rate_limited" && serverError.extra
      ? serverError.extra
      : t(`errors.${serverError.code}` as never, {
          defaultValue: t("errors.generic"),
        })
    : null;

  return (
    <AuthSplitShell title={t("loginTitle")} subtitle={t("loginSubtitle")}>
      {resetDone && (
        <div
          role="status"
          className="mb-4 flex items-start gap-2 rounded-sm border border-sev-ok/40 bg-sev-ok/10 px-3 py-2.5 text-xs text-ink-primary"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-sev-ok" strokeWidth={1.5} />
          <span>{t("resetSuccessBanner")}</span>
        </div>
      )}

      {serverError && (
        <div
          role="alert"
          data-testid="auth-error"
          className="mb-4 rounded-sm border border-sev-critical/50 bg-sev-critical/10 px-3 py-2.5 text-xs text-ink-primary"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-sev-critical"
              strokeWidth={1.5}
            />
            <div className="space-y-1">
              <p>{errorMessage}</p>
              {serverError.extra && serverError.code !== "rate_limited" && (
                <p className="font-mono text-[11px] text-ink-secondary">{serverError.extra}</p>
              )}
              {serverError.showResend && (
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={resending}
                  className="mt-1 inline-flex items-center gap-1.5 font-medium text-signal underline-offset-2 hover:underline"
                >
                  <Mail className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>{t("resendVerification")}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {resendSent && (
        <div
          role="status"
          className="mb-4 rounded-sm border border-line-strong bg-surface-panel px-3 py-2 text-xs text-ink-secondary"
        >
          {t("verificationResent")}
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <div>
          <label htmlFor="email" className="mb-1.5 block text-xs font-medium text-ink-secondary">
            {t("email")}
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            {...register("email")}
            className="h-9 w-full rounded-sm border border-line-subtle bg-surface-raised px-3 text-sm text-ink-primary placeholder:text-ink-muted focus:border-signal focus:outline-none"
          />
          {errors.email && (
            <p className="mt-1 text-xs text-sev-critical">{t("errors.invalid_credentials")}</p>
          )}
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="password" className="text-xs font-medium text-ink-secondary">
              {t("password")}
            </label>
            <Link
              href="/forgot-password"
              className="text-xs text-ink-muted hover:text-signal"
            >
              {t("forgotLink")}
            </Link>
          </div>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            {...register("password")}
            className="h-9 w-full rounded-sm border border-line-subtle bg-surface-raised px-3 text-sm text-ink-primary placeholder:text-ink-muted focus:border-signal focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          data-testid="login-submit"
          className="h-10 w-full rounded-sm bg-forest text-xs font-semibold tracking-wide text-ivory transition-all duration-200 hover:bg-forest-hover disabled:opacity-50"
        >
          {isSubmitting ? t("submitting") : t("submitLogin")}
        </button>
      </form>

      {providers?.google && (
        <>
          <div className="my-5 flex items-center gap-3 text-[11px] uppercase text-ink-muted">
            <span className="h-px flex-1 bg-line-subtle" />
            <span>{t("orSeparator")}</span>
            <span className="h-px flex-1 bg-line-subtle" />
          </div>
          <a
            href={`/api/auth/google/start?next=${encodeURIComponent(nextPath || "/")}`}
            className="flex h-9 w-full items-center justify-center rounded-sm border border-line-strong bg-surface-raised text-xs font-medium text-ink-primary hover:bg-surface-hover"
          >
            {t("continueWithGoogle")}
          </a>
        </>
      )}

      <p className="mt-6 text-xs text-ink-muted">
        {t("noAccount")}{" "}
        <Link href="/signup" className="font-medium text-ink-primary hover:text-signal">
          {t("submitSignup")}
        </Link>
      </p>
    </AuthSplitShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-surface-base" />}>
      <LoginForm />
    </Suspense>
  );
}
