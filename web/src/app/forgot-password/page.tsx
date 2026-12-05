"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { AuthSplitShell } from "@/components/auth-split-shell";
import { ApiError, apiFetch } from "@/lib/api";

const schema = z.object({
  email: z.string().email(),
});

type Values = z.infer<typeof schema>;

export default function ForgotPasswordPage() {
  const t = useTranslations("auth");
  const [sent, setSent] = useState(false);
  const [errCode, setErrCode] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema) });

  async function onSubmit(values: Values) {
    setErrCode(null);
    try {
      await apiFetch("/api/auth/forgot-password", {
        method: "POST",
        body: values,
        skipRefresh: true,
      });
      setSent(true);
    } catch (err) {
      setErrCode(err instanceof ApiError ? err.detail.code : "generic");
    }
  }

  return (
    <AuthSplitShell title={t("forgotTitle")} subtitle={t("forgotSubtitle")}>
      {sent ? (
        <div
          role="status"
          data-testid="forgot-confirmation"
          className="rounded-sm border border-line-strong bg-surface-panel p-4"
        >
          <div className="flex items-center gap-2 text-sm font-medium text-ink-primary">
            <CheckCircle2 className="h-4 w-4 text-sev-ok" strokeWidth={1.5} />
            <span>{t("resetSentTitle")}</span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-ink-secondary">{t("resetSentBody")}</p>
          <div className="mt-4">
            <Link href="/login" className="text-xs font-medium text-signal hover:underline">
              {t("backToLogin")}
            </Link>
          </div>
        </div>
      ) : (
        <>
          {errCode && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-sm border border-sev-critical/50 bg-sev-critical/10 px-3 py-2.5 text-xs text-ink-primary"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-sev-critical"
                strokeWidth={1.5}
              />
              <span>
                {t(`errors.${errCode}` as never, { defaultValue: t("errors.generic") })}
              </span>
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="email"
                className="mb-1.5 block text-xs font-medium text-ink-secondary"
              >
                {t("email")}
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                {...register("email")}
                className="h-9 w-full rounded-sm border border-line-subtle bg-surface-raised px-3 text-sm text-ink-primary focus:border-signal focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              data-testid="forgot-submit"
              className="h-10 w-full rounded-sm bg-forest text-xs font-semibold tracking-wide text-ivory transition-all duration-200 hover:bg-forest-hover disabled:opacity-50"
            >
              {isSubmitting ? t("submitting") : t("submitForgot")}
            </button>
          </form>

          <p className="mt-6 text-xs text-ink-muted">
            <Link href="/login" className="font-medium text-ink-primary hover:text-signal">
              {t("backToLogin")}
            </Link>
          </p>
        </>
      )}
    </AuthSplitShell>
  );
}
