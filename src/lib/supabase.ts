import { createClient, SupabaseClient } from "@supabase/supabase-js";
import type { IntegrationStatus } from "./types";

export function getIntegrationStatus(opts?: {
  googleConnected?: boolean;
  googleAuthMode?: "service_account" | "oauth" | "none";
  googleServiceAccountEmail?: string | null;
  googleAccountEmail?: string | null;
}): IntegrationStatus {
  const supabaseConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
  const deepgramConfigured = Boolean(process.env.DEEPGRAM_API_KEY);
  const llmProvider = process.env.OPENAI_API_KEY
    ? "openai"
    : process.env.GEMINI_API_KEY
      ? "gemini"
      : "demo_local";

  const authMode = opts?.googleAuthMode ?? "none";
  const googleConnected = Boolean(opts?.googleConnected);
  const googleCalendarConfigured = Boolean(
    process.env.GOOGLE_CALENDAR_ID?.trim() || authMode === "oauth"
  );

  const forceDemo = process.env.HUDDLEPILOT_DEMO_MODE === "true";

  return {
    mode: "demo",
    supabaseConfigured: supabaseConfigured && !forceDemo,
    deepgramConfigured,
    llmProvider,
    googleWorkspaceConfigured: authMode !== "none",
    googleConnected,
    googleAuthMode: authMode,
    googleServiceAccountEmail: opts?.googleServiceAccountEmail ?? null,
    googleCalendarConfigured,
    googleCalendarConnected: googleConnected && googleCalendarConfigured,
    googleAccountEmail: opts?.googleAccountEmail ?? null,
    googleSpreadsheetConfigured: Boolean(process.env.GOOGLE_SHEETS_SPREADSHEET_ID?.trim()),
    googleDocsConfigured: Boolean(process.env.GOOGLE_DOCS_FOLDER_ID?.trim()),
  };
}

export function getSupabaseAdminClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function getSupabaseBrowserEnv() {
  return {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  };
}
