"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { ApiError, apiFetch } from "@/lib/api";

export type UserRole = "citizen" | "field_officer" | "admin";

export interface User {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: UserRole;
  locale: "en" | "hi";
  email_verified_at: string | null;
  created_at: string;
}

export interface SessionResponse {
  user: User;
  access_expires_in: number;
}

export interface ProvidersResponse {
  password: boolean;
  google: boolean;
}

export interface ServiceStatus {
  name: string;
  status: "up" | "down";
  latency_ms: number | null;
  detail?: string | null;
}

export interface SystemStatusResponse {
  checked_at: string;
  city: string;
  services: ServiceStatus[];
}

export const AUTH_QUERY_KEY = ["auth", "me"] as const;

export function useCurrentUser() {
  return useQuery<User | null>({
    queryKey: AUTH_QUERY_KEY,
    queryFn: async () => {
      try {
        return await apiFetch<User>("/api/auth/me");
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          return null;
        }
        throw err;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

export function useAuthProviders() {
  return useQuery<ProvidersResponse>({
    queryKey: ["auth", "providers"],
    queryFn: () => apiFetch<ProvidersResponse>("/api/auth/providers", { skipRefresh: true }),
    staleTime: 300_000,
    retry: false,
  });
}

export function useSystemStatus() {
  return useQuery<SystemStatusResponse>({
    queryKey: ["system", "status"],
    queryFn: () => apiFetch<SystemStatusResponse>("/api/system/status", { skipRefresh: true }),
    refetchInterval: 30_000,
    retry: false,
  });
}

export function useLogout() {
  const qc = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: () => apiFetch<void>("/api/auth/logout", { method: "POST", skipRefresh: true }),
    onSettled: () => {
      qc.setQueryData(AUTH_QUERY_KEY, null);
      qc.invalidateQueries({ queryKey: AUTH_QUERY_KEY });
      router.push("/login");
      router.refresh();
    },
  });
}
