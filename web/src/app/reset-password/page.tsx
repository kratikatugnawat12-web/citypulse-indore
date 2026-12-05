"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { AuthSplitShell } from "@/components/auth-split-shell";
import { ApiError, apiFetch } from "@/lib/api";

const schema = z.object({
  password: z
    .string()
    .min(10, "password_too_short")
    .max(128, "password_too_long")
    .refine((v) => v.trim() === v, { message: "password_whitespace" }),
});

type Values = z.infer<typeof schema>;

function ResetPasswordInner() {
  const t = useTranslations("auth");
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get("token");
  const [errCode, setErrCode] = useState<string | null>(token ? null : "missingToken");

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema) });

  async function onSubmit(values: Values) {
    if (!token) return;
    setErrCode(null);
    try {
      await apiFetch("/api/auth/reset-password", {
        method: "POST",
        body: { token, password: values.password },
        skipRefresh: true,
      });
      router.push("/login?reset=1");
    } catch (err) {
      setErrCode(err instanceof ApiError ? err.detail.code : "generic");
    }
  }

  return (
    <AuthSplitShell title={t("resetTitle")} subtitle={t("resetSubtitle")}>
      {errCode && (
        <div
          role="alert"
          data-testid="reset-error"
          className="mb-4 flex items-start gap-2 rounded-sm border border-sev-critical/50 bg-sev-critical/10 px-3 py-2.5 text-xs text-ink-primary"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-sev-critical"
            strokeWidth={1.5}
          />
          <span>
            {errCode === "missingToken"
              ? t("missingToken")
              : t(`errors.${errCode}` as never, { defaultValue: t("errors.generic") })}
          </span>
        </div>
      )}

      {token ? (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="password"
              className="mb-1.5 block text-xs font-medium text-ink-secondary"
            >
              {t("newPassword")}
            </label>
            <input
              id="password"
              type="password"
              autoComplete="new-password"
              {...register("password")}
              className="h-9 w-full rounded-sm border border-line-subtle bg-surface-raised px-3 text-sm text-ink-primary focus:border-signal focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-ink-muted">{t("passwordHint")}</p>
            {errors.password?.message && (
              <p className="mt-1 text-xs text-sev-critical">
                {t(`errors.${errors.password.message}` as never, {
                  defaultValue: t("errors.password_too_short"),
                })}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            data-testid="reset-submit"
            className="h-10 w-full rounded-sm bg-forest text-xs font-semibold tracking-wide text-ivory transition-all duration-200 hover:bg-forest-hover disabled:opacity-50"
          >
            {isSubmitting ? t("submitting") : t("submitReset")}
          </button>
        </form>
      ) : null}

      <p className="mt-6 text-xs text-ink-muted">
        <Link href="/login" className="font-medium text-ink-primary hover:text-signal">
          {t("backToLogin")}
        </Link>
      </p>
    </AuthSplitShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-surface-base" />}>
      <ResetPasswordInner />
    </Suspense>
  );
}
