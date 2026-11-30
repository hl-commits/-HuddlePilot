import fs from "fs";
import path from "path";
import { google } from "googleapis";
import type { CalendarEvent, Task, WeeklySummaryReport } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const TOKEN_FILE = path.join(DATA_DIR, "huddlepilot-google-tokens.json");

export const GOOGLE_SERVICE_ACCOUNT_SCOPES = [
  "https://www.googleapis.com/auth/calendar",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/documents",
  "https://www.googleapis.com/auth/drive",
];

export interface ServiceAccountCredentials {
  clientEmail: string;
  privateKey: string;
}

function normalizePrivateKey(raw: string): string {
  return raw.trim().replace(/^["']|["']$/g, "").replace(/\\n/g, "\n");
}

export function resolveServiceAccountCredentials(
  env: Record<string, string | undefined> = process.env,
  cwd: string = process.cwd()
): ServiceAccountCredentials | null {
  const inlineEmail = env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  const inlineKey = env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.trim();
  if (inlineEmail && inlineKey) {
    return {
      clientEmail: inlineEmail,
      privateKey: normalizePrivateKey(inlineKey),
    };
  }

  const keyFile = env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE?.trim();
  if (keyFile) {
    try {
      const resolvedPath = path.isAbsolute(keyFile) ? keyFile : path.join(cwd, keyFile);
      if (fs.existsSync(resolvedPath)) {
        const parsed = JSON.parse(fs.readFileSync(resolvedPath, "utf8")) as {
          client_email?: string;
          private_key?: string;
        };
        if (parsed.client_email && parsed.private_key) {
          return {
            clientEmail: parsed.client_email.trim(),
            privateKey: normalizePrivateKey(parsed.private_key),
          };
        }
      }
    } catch {
      return null;
    }
  }

  return null;
}

interface StoredGoogleTokens {
  access_token?: string | null;
  refresh_token?: string | null;
  expiry_date?: number | null;
  scope?: string | null;
  email?: string | null;
  updated_at?: string;
}

function readStoredTokens(): StoredGoogleTokens | null {
  try {
    if (!fs.existsSync(TOKEN_FILE)) return null;
    const raw = fs.readFileSync(TOKEN_FILE, "utf8");
    return JSON.parse(raw) as StoredGoogleTokens;
  } catch {
    return null;
  }
}

function writeStoredTokens(tokens: StoredGoogleTokens): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(
    TOKEN_FILE,
    JSON.stringify({ ...tokens, updated_at: new Date().toISOString() }, null, 2),
    "utf8"
  );
}

export function saveGoogleTokens(tokens: StoredGoogleTokens): void {
  const existing = readStoredTokens() ?? {};
  writeStoredTokens({
    ...existing,
    ...tokens,
    refresh_token: tokens.refresh_token || existing.refresh_token || null,
  });
}

export function hasOAuthTokens(): boolean {
  const hasOAuthClient = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
  );
  if (!hasOAuthClient) return false;
  if (process.env.GOOGLE_REFRESH_TOKEN) return true;
  const stored = readStoredTokens();
  return Boolean(stored?.refresh_token || stored?.access_token);
}

export function getGoogleAuthMode(): "service_account" | "oauth" | "none" {
  if (resolveServiceAccountCredentials()) return "service_account";
  if (hasOAuthTokens()) return "oauth";
  return "none";
}

export function hasGoogleTokens(): boolean {
  return getGoogleAuthMode() !== "none";
}

export function getGoogleServiceAccountEmail(): string | null {
  return resolveServiceAccountCredentials()?.clientEmail ?? null;
}

export function getGoogleConnectedEmail(): string | null {
  const saEmail = getGoogleServiceAccountEmail();
  if (saEmail) return saEmail;
  return readStoredTokens()?.email ?? null;
}

export function getOAuthClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI || "http://localhost:3000/api/google/callback";

  if (!clientId || !clientSecret) {
    return null;
  }

  const oauth2Client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
  const stored = readStoredTokens();
  const refreshToken = stored?.refresh_token || process.env.GOOGLE_REFRESH_TOKEN;

  if (stored?.access_token || refreshToken) {
    oauth2Client.setCredentials({
      access_token: stored?.access_token ?? undefined,
      refresh_token: refreshToken ?? undefined,
      expiry_date: stored?.expiry_date ?? undefined,
    });
  }

  oauth2Client.on("tokens", (newTokens) => {
    saveGoogleTokens({
      access_token: newTokens.access_token ?? undefined,
      refresh_token: newTokens.refresh_token ?? undefined,
      expiry_date: newTokens.expiry_date ?? undefined,
      scope: newTokens.scope ?? undefined,
    });
  });

  return oauth2Client;
}

function getActiveGoogleAuth() {
  const sa = resolveServiceAccountCredentials();
  if (sa) {
    return {
      mode: "service_account" as const,
      email: sa.clientEmail,
      auth: new google.auth.JWT({
        email: sa.clientEmail,
        key: sa.privateKey,
        scopes: GOOGLE_SERVICE_ACCOUNT_SCOPES,
      }),
    };
  }
  const oauth = getOAuthClient();
  if (oauth && hasOAuthTokens()) {
    return {
      mode: "oauth" as const,
      email: readStoredTokens()?.email ?? null,
      auth: oauth,
    };
  }
  return null;
}

function getTargetCalendarId(mode: "service_account" | "oauth"): string | null {
  const configured = process.env.GOOGLE_CALENDAR_ID?.trim();
  if (configured) return configured;
  return mode === "oauth" ? "primary" : null;
}

export function getGoogleAuthUrl(scopeMode: "calendar" | "workspace" = "workspace"): string | null {
  const client = getOAuthClient();
  if (!client) return null;

  const scopes =
    scopeMode === "calendar"
      ? [
          "https://www.googleapis.com/auth/calendar",
          "https://www.googleapis.com/auth/userinfo.email",
        ]
      : [
          "https://www.googleapis.com/auth/calendar",
          "https://www.googleapis.com/auth/spreadsheets",
          "https://www.googleapis.com/auth/documents",
          "https://www.googleapis.com/auth/userinfo.email",
        ];

  return client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: scopes,
  });
}

export async function exchangeGoogleCode(code: string) {
  const client = getOAuthClient();
  if (!client) {
    throw new Error("Google OAuth client credentials are missing.");
  }
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);

  let email: string | null = null;
  try {
    const oauth2 = google.oauth2({ version: "v2", auth: client });
    const me = await oauth2.userinfo.get();
    email = me.data.email ?? null;
  } catch {
    email = null;
  }

  saveGoogleTokens({
    access_token: tokens.access_token ?? null,
    refresh_token: tokens.refresh_token ?? null,
    expiry_date: tokens.expiry_date ?? null,
    scope: tokens.scope ?? null,
    email,
  });

  return { ...tokens, email };
}

export async function disconnectGoogleOAuth(): Promise<{ ok: boolean; detail: string }> {
  const stored = readStoredTokens();
  const client = getOAuthClient();
  const tokenToRevoke = stored?.refresh_token || stored?.access_token;

  if (client && tokenToRevoke) {
    try {
      await client.revokeToken(tokenToRevoke);
    } catch {
      // Ignore revoke errors
    }
  }

  if (fs.existsSync(TOKEN_FILE)) {
    fs.unlinkSync(TOKEN_FILE);
  }

  return {
    ok: true,
    detail: "Google OAuth session tokens removed.",
  };
}

export interface GoogleActionResult<T = unknown> {
  connected: boolean;
  status: "success" | "not_connected" | "error";
  detail: string;
  data?: T;
}

export async function getGoogleCalendarUserTimeZone(): Promise<string | null> {
  const active = getActiveGoogleAuth();
  if (!active) return null;
  const calendarId = getTargetCalendarId(active.mode);
  if (!calendarId) return null;
  try {
    const cal = google.calendar({ version: "v3", auth: active.auth });
    const res = await cal.calendars.get({ calendarId });
    return res.data.timeZone ?? null;
  } catch {
    return null;
  }
}

export async function fetchGoogleCalendarEvents(
  timeMinIso: string,
  timeMaxIso: string
): Promise<GoogleActionResult<CalendarEvent[]>> {
  const active = getActiveGoogleAuth();
  if (!active) {
    return {
      connected: false,
      status: "not_connected",
      detail:
        "Google Calendar is not configured. Add Service Account credentials and GOOGLE_CALENDAR_ID in .env.local.",
    };
  }
  const calendarId = getTargetCalendarId(active.mode);
  if (!calendarId) {
    return {
      connected: false,
      status: "not_connected",
      detail: `Service Account (${active.email}) is active, but GOOGLE_CALENDAR_ID is not set in .env.local. Share a Google Calendar with ${active.email} and set GOOGLE_CALENDAR_ID.`,
    };
  }
  try {
    const cal = google.calendar({ version: "v3", auth: active.auth });
    const res = await cal.events.list({
      calendarId,
      timeMin: timeMinIso,
      timeMax: timeMaxIso,
      singleEvents: true,
      orderBy: "startTime",
    });
    const items: CalendarEvent[] = (res.data.items ?? []).map((ev) => ({
      id: `gcal-${ev.id}`,
      title: ev.summary || "Untitled Event",
      description: ev.description || undefined,
      startAt: ev.start?.dateTime || ev.start?.date || timeMinIso,
      endAt: ev.end?.dateTime || ev.end?.date || timeMaxIso,
      timeZone: ev.start?.timeZone || undefined,
      attendeeEmployeeIds: [],
      attendeeNames: (ev.attendees ?? []).map((a) => a.displayName || a.email || "Attendee"),
      location: ev.hangoutLink || ev.location || "Google Calendar",
      source: "google_calendar" as const,
      googleEventId: ev.id ?? null,
      htmlLink: ev.htmlLink ?? null,
      idempotencyKey: ev.extendedProperties?.private?.huddlepilotKey ?? null,
      createdByEmployeeId: "",
    }));
    return {
      connected: true,
      status: "success",
      detail: `Fetched ${items.length} event(s) from Google Calendar (${calendarId}).`,
      data: items,
    };
  } catch (err) {
    return {
      connected: true,
      status: "error",
      detail: err instanceof Error ? err.message : "Failed to query Google Calendar.",
    };
  }
}

export async function checkGoogleCalendarAvailability(params: {
  timeMinIso: string;
  timeMaxIso: string;
  timeZone?: string;
}): Promise<
  GoogleActionResult<{
    available: boolean;
    busySlots: Array<{ start: string; end: string }>;
    conflictingEvents: CalendarEvent[];
  }>
> {
  const active = getActiveGoogleAuth();
  if (!active) {
    return {
      connected: false,
      status: "not_connected",
      detail: "Google Calendar is not configured.",
    };
  }
  const calendarId = getTargetCalendarId(active.mode);
  if (!calendarId) {
    return {
      connected: false,
      status: "not_connected",
      detail: `GOOGLE_CALENDAR_ID is not set in .env.local.`,
    };
  }
  try {
    const cal = google.calendar({ version: "v3", auth: active.auth });
    const [fbRes, listRes] = await Promise.all([
      cal.freebusy.query({
        requestBody: {
          timeMin: params.timeMinIso,
          timeMax: params.timeMaxIso,
          timeZone: params.timeZone || "Asia/Kolkata",
          items: [{ id: calendarId }],
        },
      }),
      cal.events.list({
        calendarId,
        timeMin: params.timeMinIso,
        timeMax: params.timeMaxIso,
        singleEvents: true,
        orderBy: "startTime",
      }),
    ]);

    const busySlots = (fbRes.data.calendars?.[calendarId]?.busy ?? []).map((b) => ({
      start: b.start || params.timeMinIso,
      end: b.end || params.timeMaxIso,
    }));

    const conflictingEvents: CalendarEvent[] = (listRes.data.items ?? []).map((ev) => ({
      id: `gcal-${ev.id}`,
      title: ev.summary || "Busy",
      description: ev.description || undefined,
      startAt: ev.start?.dateTime || ev.start?.date || params.timeMinIso,
      endAt: ev.end?.dateTime || ev.end?.date || params.timeMaxIso,
      attendeeEmployeeIds: [],
      attendeeNames: (ev.attendees ?? []).map((a) => a.displayName || a.email || "Attendee"),
      source: "google_calendar" as const,
      googleEventId: ev.id ?? null,
      htmlLink: ev.htmlLink ?? null,
      createdByEmployeeId: "",
    }));

    const available = busySlots.length === 0 && conflictingEvents.length === 0;
    return {
      connected: true,
      status: "success",
      detail: available
        ? "You are free during the requested time."
        : `Found ${Math.max(busySlots.length, conflictingEvents.length)} conflict(s) in Google Calendar.`,
      data: { available, busySlots, conflictingEvents },
    };
  } catch (err) {
    return {
      connected: true,
      status: "error",
      detail: err instanceof Error ? err.message : "Failed to check Google Calendar availability.",
    };
  }
}

export async function createGoogleCalendarEvent(params: {
  title: string;
  startAt: string;
  endAt: string;
  timeZone?: string;
  attendeeEmails?: string[];
  description?: string;
  idempotencyKey?: string;
}): Promise<GoogleActionResult<{ googleEventId: string; htmlLink: string; deduplicated?: boolean }>> {
  const active = getActiveGoogleAuth();
  if (!active) {
    return {
      connected: false,
      status: "not_connected",
      detail: "Google Calendar is not configured. Event saved locally only.",
    };
  }
  const calendarId = getTargetCalendarId(active.mode);
  if (!calendarId) {
    return {
      connected: false,
      status: "not_connected",
      detail: `GOOGLE_CALENDAR_ID is not set in .env.local. Share a calendar with ${active.email} and set GOOGLE_CALENDAR_ID.`,
    };
  }
  try {
    const cal = google.calendar({ version: "v3", auth: active.auth });

    const windowMin = new Date(new Date(params.startAt).getTime() - 60000).toISOString();
    const windowMax = new Date(new Date(params.endAt).getTime() + 60000).toISOString();
    const existing = await cal.events.list({
      calendarId,
      timeMin: windowMin,
      timeMax: windowMax,
      singleEvents: true,
    });
    const duplicate = (existing.data.items ?? []).find((ev) => {
      if (
        params.idempotencyKey &&
        ev.extendedProperties?.private?.huddlepilotKey === params.idempotencyKey
      ) {
        return true;
      }
      const sameTitle =
        (ev.summary || "").trim().toLowerCase() === params.title.trim().toLowerCase();
      const evStart = ev.start?.dateTime ? new Date(ev.start.dateTime).getTime() : 0;
      const targetStart = new Date(params.startAt).getTime();
      return sameTitle && Math.abs(evStart - targetStart) < 60000;
    });

    if (duplicate) {
      return {
        connected: true,
        status: "success",
        detail: `Event "${params.title}" already exists in Google Calendar (duplicate prevented).`,
        data: {
          googleEventId: duplicate.id || "",
          htmlLink: duplicate.htmlLink || "",
          deduplicated: true,
        },
      };
    }

    const tz = params.timeZone || (await getGoogleCalendarUserTimeZone()) || "Asia/Kolkata";
    const emails = (params.attendeeEmails ?? []).filter(Boolean);
    const fullDescription =
      active.mode === "service_account" && emails.length > 0
        ? `${params.description || "Scheduled via HuddlePilot"}\nParticipants: ${emails.join(", ")}`
        : params.description;

    // Service Accounts without Domain-Wide Delegation cannot send attendee invites directly
    const res = await cal.events.insert({
      calendarId,
      requestBody: {
        summary: params.title,
        description: fullDescription,
        start: { dateTime: params.startAt, timeZone: tz },
        end: { dateTime: params.endAt, timeZone: tz },
        attendees:
          active.mode === "oauth" ? emails.map((email) => ({ email })) : undefined,
        extendedProperties: params.idempotencyKey
          ? { private: { huddlepilotKey: params.idempotencyKey } }
          : undefined,
      },
    });
    return {
      connected: true,
      status: "success",
      detail: `Created Google Calendar event "${params.title}".`,
      data: {
        googleEventId: res.data.id || "",
        htmlLink: res.data.htmlLink || "",
      },
    };
  } catch (err) {
    return {
      connected: true,
      status: "error",
      detail: err instanceof Error ? err.message : "Failed to create Google Calendar event.",
    };
  }
}

export async function updateGoogleCalendarEvent(params: {
  googleEventId: string;
  title?: string;
  startAt?: string;
  endAt?: string;
  timeZone?: string;
  description?: string;
  attendeeEmails?: string[];
}): Promise<GoogleActionResult<{ googleEventId: string; htmlLink: string }>> {
  const active = getActiveGoogleAuth();
  if (!active) {
    return {
      connected: false,
      status: "not_connected",
      detail: "Google Calendar is not configured.",
    };
  }
  const calendarId = getTargetCalendarId(active.mode);
  if (!calendarId) {
    return {
      connected: false,
      status: "not_connected",
      detail: "GOOGLE_CALENDAR_ID is not set in .env.local.",
    };
  }
  try {
    const cal = google.calendar({ version: "v3", auth: active.auth });
    const tz = params.timeZone || (await getGoogleCalendarUserTimeZone()) || "Asia/Kolkata";
    const requestBody: Record<string, unknown> = {};
    if (params.title) requestBody.summary = params.title;
    if (params.description !== undefined) requestBody.description = params.description;
    if (params.startAt) requestBody.start = { dateTime: params.startAt, timeZone: tz };
    if (params.endAt) requestBody.end = { dateTime: params.endAt, timeZone: tz };
    if (params.attendeeEmails && active.mode === "oauth") {
      requestBody.attendees = params.attendeeEmails.filter(Boolean).map((email) => ({ email }));
    }

    const res = await cal.events.patch({
      calendarId,
      eventId: params.googleEventId,
      requestBody,
    });

    return {
      connected: true,
      status: "success",
      detail: `Updated Google Calendar event "${res.data.summary || params.title || "Event"}".`,
      data: {
        googleEventId: res.data.id || params.googleEventId,
        htmlLink: res.data.htmlLink || "",
      },
    };
  } catch (err) {
    return {
      connected: true,
      status: "error",
      detail: err instanceof Error ? err.message : "Failed to update Google Calendar event.",
    };
  }
}

export async function deleteGoogleCalendarEvent(
  googleEventId: string
): Promise<GoogleActionResult<{ deleted: boolean }>> {
  const active = getActiveGoogleAuth();
  if (!active) {
    return {
      connected: false,
      status: "not_connected",
      detail: "Google Calendar is not configured.",
    };
  }
  const calendarId = getTargetCalendarId(active.mode);
  if (!calendarId) {
    return {
      connected: false,
      status: "not_connected",
      detail: "GOOGLE_CALENDAR_ID is not set in .env.local.",
    };
  }
  try {
    const cal = google.calendar({ version: "v3", auth: active.auth });
    await cal.events.delete({
      calendarId,
      eventId: googleEventId,
    });
    return {
      connected: true,
      status: "success",
      detail: "Cancelled and deleted event from Google Calendar.",
      data: { deleted: true },
    };
  } catch (err) {
    return {
      connected: true,
      status: "error",
      detail: err instanceof Error ? err.message : "Failed to delete Google Calendar event.",
    };
  }
}

export async function syncTasksToGoogleSheet(params: {
  tasks: Task[];
  employeeNamesById: Record<string, string>;
}): Promise<GoogleActionResult<{ updatedRows: number }>> {
  const active = getActiveGoogleAuth();
  const spreadsheetId = process.env.GOOGLE_SHEETS_SPREADSHEET_ID?.trim();
  if (!active || !spreadsheetId) {
    return {
      connected: false,
      status: "not_connected",
      detail:
        "Google Sheets is not configured. Set Service Account credentials and GOOGLE_SHEETS_SPREADSHEET_ID in .env.local, and share the spreadsheet with the Service Account email.",
    };
  }
  try {
    const sheets = google.sheets({ version: "v4", auth: active.auth });
    let sheetTitle = "Sheet1";
    try {
      const meta = await sheets.spreadsheets.get({ spreadsheetId });
      const firstTitle = meta.data.sheets?.[0]?.properties?.title;
      if (firstTitle) sheetTitle = firstTitle;
    } catch {
      // Fall back to Sheet1
    }

    const rows = [
      ["Task ID", "Title", "Assigned To", "Deadline", "Priority", "Status", "Completed At"],
      ...params.tasks.map((t) => [
        t.id,
        t.title,
        params.employeeNamesById[t.assignedEmployeeId] ?? t.assignedEmployeeId,
        `${t.deadlineDate} ${t.deadlineTime}`,
        t.priority,
        t.status,
        t.completedAt ?? "",
      ]),
    ];
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `${sheetTitle}!A1`,
      valueInputOption: "USER_ENTERED",
      requestBody: { values: rows },
    });
    return {
      connected: true,
      status: "success",
      detail: `Synced ${params.tasks.length} task(s) to Google Sheet (${sheetTitle}).`,
      data: { updatedRows: rows.length },
    };
  } catch (err) {
    return {
      connected: true,
      status: "error",
      detail: err instanceof Error ? err.message : "Failed to update Google Sheet.",
    };
  }
}

export async function createGoogleDocWeeklyReport(
  report: WeeklySummaryReport
): Promise<GoogleActionResult<{ documentId: string; url: string }>> {
  const active = getActiveGoogleAuth();
  const folderId = process.env.GOOGLE_DOCS_FOLDER_ID?.trim();

  if (!active) {
    return {
      connected: false,
      status: "not_connected",
      detail:
        "Google Docs is not configured. Set Service Account credentials and GOOGLE_DOCS_FOLDER_ID in .env.local.",
    };
  }

  if (active.mode === "service_account" && !folderId) {
    return {
      connected: false,
      status: "not_connected",
      detail: `GOOGLE_DOCS_FOLDER_ID is not set. Share a Google Drive folder with ${active.email} (Editor) and set GOOGLE_DOCS_FOLDER_ID in .env.local.`,
    };
  }

  try {
    const title = `HuddlePilot Weekly Progress Report - ${report.employeeName} (${report.weekStartDate})`;
    let documentId = "";

    if (folderId) {
      const drive = google.drive({ version: "v3", auth: active.auth });
      const fileRes = await drive.files.create({
        requestBody: {
          name: title,
          mimeType: "application/vnd.google-apps.document",
          parents: [folderId],
        },
        supportsAllDrives: true,
        fields: "id, webViewLink",
      });
      documentId = fileRes.data.id!;
    } else {
      const docs = google.docs({ version: "v1", auth: active.auth });
      const created = await docs.documents.create({ requestBody: { title } });
      documentId = created.data.documentId!;
    }

    const docs = google.docs({ version: "v1", auth: active.auth });
    const bodyText =
      `${title}\n\n` +
      `Completed: ${report.tasksCompleted} / ${report.tasksTotal}\n` +
      `Pending: ${report.tasksPending.length}\n` +
      `Overdue: ${report.tasksOverdue.length}\n` +
      `Follow-ups Completed: ${report.followUpsCompleted}\n\n` +
      `Pending / Carried Forward Tasks:\n` +
      (report.tasksPending.length > 0
        ? report.tasksPending.map((t) => `- ${t.title} (Due ${t.deadlineDate})`).join("\n")
        : "- None") +
      `\n\nSummary:\n${report.summaryText}\n`;

    await docs.documents.batchUpdate({
      documentId,
      requestBody: {
        requests: [{ insertText: { location: { index: 1 }, text: bodyText } }],
      },
    });

    return {
      connected: true,
      status: "success",
      detail: `Created Google Doc "${title}"${folderId ? ` in shared folder ${folderId}` : ""}.`,
      data: {
        documentId,
        url: `https://docs.google.com/document/d/${documentId}/edit`,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to create Google Doc.";
    const quotaHint = /storage quota|quota/i.test(msg)
      ? " Note: Service Accounts have 0 GB personal Drive quota on standard @gmail.com folders unless using a Google Workspace Shared Drive or updating an existing shared Doc."
      : "";
    return {
      connected: true,
      status: "error",
      detail: `${msg}${quotaHint}`,
    };
  }
}
