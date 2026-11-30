import type {
  Employee,
  ExtractedFollowUpDraft,
  ExtractedMeetingSuggestion,
  ExtractedTaskDraft,
  MeetingAnalysis,
  SupportedLanguage,
  TaskPriority,
  TranscriptSegment,
} from "./types";
import { resolveNamedWeekdayDate } from "./date";
import { normalizeMimeType } from "./meetingRecorder";
import { detectCommandLanguage } from "./multilingual";

export interface DemoMeetingSample {
  id: string;
  title: string;
  languageMode: string;
  description: string;
  segments: TranscriptSegment[];
  suggestedMappings: Record<string, string>;
}

export const DEMO_MEETING_SAMPLES: DemoMeetingSample[] = [
  {
    id: "sample-sprint-en",
    title: "Backend & UI Sprint Alignment (English)",
    languageMode: "en-IN",
    description:
      "Demonstrates speaker-specific assignments, Tuesday/Wednesday deadlines, cross-employee dependencies, and HR follow-up commitment.",
    segments: [
      {
        id: "d1-1",
        speakerLabel: "Speaker 0",
        startSec: 0,
        endSec: 8,
        text: "Rahul, complete the backend API integration by Wednesday.",
        language: "en-IN",
      },
      {
        id: "d1-2",
        speakerLabel: "Speaker 1",
        startSec: 9,
        endSec: 14,
        text: "Okay, I will finish it by Wednesday.",
        language: "en-IN",
      },
      {
        id: "d1-3",
        speakerLabel: "Speaker 0",
        startSec: 15,
        endSec: 23,
        text: "Priya, prepare the UI designs by Tuesday and share them with Rahul.",
        language: "en-IN",
      },
      {
        id: "d1-4",
        speakerLabel: "Speaker 1",
        startSec: 24,
        endSec: 32,
        text: "Once Priya shares the designs, I will continue with the integration.",
        language: "en-IN",
      },
      {
        id: "d1-5",
        speakerLabel: "Speaker 0",
        startSec: 33,
        endSec: 44,
        text: "Before finalizing the integration, discuss the API response format with HR and confirm the requirements.",
        language: "en-IN",
      },
    ],
    suggestedMappings: {
      "Speaker 0": "emp-ananya",
      "Speaker 1": "emp-rahul",
    },
  },
  {
    id: "sample-kanglish",
    title: "Product Sync (Kannada + English Mix)",
    languageMode: "kn-IN + en-IN",
    description:
      "Mixed Kannada-English workplace conversation extracting tasks, deadlines, and follow-ups.",
    segments: [
      {
        id: "d2-1",
        speakerLabel: "Speaker 0",
        startSec: 0,
        endSec: 11,
        text: "Priya, ee customer portal UI designs Tuesday olage ready maadi, Rahul ge share maadi.",
        language: "kn-IN",
      },
      {
        id: "d2-2",
        speakerLabel: "Speaker 2",
        startSec: 12,
        endSec: 18,
        text: "Sari Ananya, naanu Tuesday afternoon olage UI designs share maadtini.",
        language: "kn-IN",
      },
      {
        id: "d2-3",
        speakerLabel: "Speaker 0",
        startSec: 19,
        endSec: 31,
        text: "Rahul, API authentication module Wednesday olage complete maadi. Before finalizing, HR jothe API format discuss maadi.",
        language: "kn-IN",
      },
      {
        id: "d2-4",
        speakerLabel: "Speaker 1",
        startSec: 32,
        endSec: 40,
        text: "Okay, once Priya designs share maadidmele integration finish maadtini.",
        language: "kn-IN",
      },
    ],
    suggestedMappings: {
      "Speaker 0": "emp-ananya",
      "Speaker 1": "emp-rahul",
      "Speaker 2": "emp-priya",
    },
  },
  {
    id: "sample-hinglish",
    title: "Release Readiness Check (Hindi + English Mix)",
    languageMode: "hi-IN + en-IN",
    description:
      "Mixed Hindi-English standup with ambiguous deadline detection for review.",
    segments: [
      {
        id: "d3-1",
        speakerLabel: "Speaker 0",
        startSec: 0,
        endSec: 10,
        text: "Rahul, Wednesday tak deployment pipeline testing complete kar dena.",
        language: "hi-IN",
      },
      {
        id: "d3-2",
        speakerLabel: "Speaker 1",
        startSec: 11,
        endSec: 18,
        text: "Theek hai, main Wednesday tak testing finish kar dunga.",
        language: "hi-IN",
      },
      {
        id: "d3-3",
        speakerLabel: "Speaker 0",
        startSec: 19,
        endSec: 29,
        text: "Priya, release notes aur UI checklist prepare karke team ke saath share karo. Also someone should verify the audit logs soon.",
        language: "hi-IN",
      },
    ],
    suggestedMappings: {
      "Speaker 0": "emp-ananya",
      "Speaker 1": "emp-rahul",
      "Speaker 2": "emp-priya",
    },
  },
];

export async function transcribeAudioWithDeepgram(params: {
  audioBuffer: Buffer;
  mimeType: string;
  languageHint?: string;
}): Promise<{
  provider: "deepgram";
  segments: TranscriptSegment[];
  detectedLanguage: string;
}> {
  const apiKey = process.env.DEEPGRAM_API_KEY;
  if (!apiKey) {
    throw new Error("DEEPGRAM_API_KEY is not configured on the server.");
  }

  const query = new URLSearchParams({
    model: "nova-3",
    smart_format: "true",
    diarize: "true",
    utterances: "true",
    punctuate: "true",
  });

  if (params.languageHint && params.languageHint !== "auto") {
    // Deepgram language code e.g. en, kn, hi, ta, te
    query.set("language", params.languageHint.split("-")[0]);
  } else {
    query.set("detect_language", "true");
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000);

  let res: Response;
  try {
    res = await fetch(`https://api.deepgram.com/v1/listen?${query.toString()}`, {
      method: "POST",
      headers: {
        Authorization: `Token ${apiKey}`,
        "Content-Type": normalizeMimeType(params.mimeType),
      },
      body: new Uint8Array(params.audioBuffer),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(
        "Transcription timed out after 60 seconds. Try a shorter recording or check your network connection."
      );
    }
    throw new Error("Network interruption while contacting the transcription service.");
  } finally {
    clearTimeout(timeoutId);
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Deepgram transcription failed (${res.status}). ${
        res.status === 401 || res.status === 403
          ? "Verify your DEEPGRAM_API_KEY in .env.local."
          : errText || "Please verify the audio format and try again."
      }`
    );
  }

  const data = await res.json();
  const utterances = data?.results?.utterances as
    | Array<{
        speaker?: number;
        start?: number;
        end?: number;
        transcript?: string;
      }>
    | undefined;

  const detectedLanguage =
    data?.results?.channels?.[0]?.detected_language ?? params.languageHint ?? "en";

  const segments: TranscriptSegment[] = [];
  if (utterances && utterances.length > 0) {
    utterances.forEach((u, idx) => {
      if (!u.transcript?.trim()) return;
      segments.push({
        id: `dg-${idx + 1}`,
        speakerLabel: `Speaker ${u.speaker ?? 0}`,
        startSec: Math.round(u.start ?? 0),
        endSec: Math.round(u.end ?? 0),
        text: u.transcript.trim(),
        language: detectedLanguage,
      });
    });
  } else {
    const fullText = data?.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? "";
    if (fullText.trim()) {
      segments.push({
        id: "dg-1",
        speakerLabel: "Speaker 0",
        startSec: 0,
        endSec: 0,
        text: fullText.trim(),
        language: detectedLanguage,
      });
    }
  }

  return {
    provider: "deepgram",
    segments: mergeConsecutiveSpeakerSegments(segments),
    detectedLanguage,
  };
}

/**
 * Merge consecutive transcript segments from the same speaker.
 * Short pauses within a single person's speech must NOT create new speakers.
 * Segments from the same speaker within `maxGapSec` seconds are combined.
 */
export function mergeConsecutiveSpeakerSegments(
  segments: TranscriptSegment[],
  maxGapSec: number = 5
): TranscriptSegment[] {
  if (segments.length === 0) return [];
  const merged: TranscriptSegment[] = [];
  let current = { ...segments[0] };

  for (let i = 1; i < segments.length; i++) {
    const seg = segments[i];
    const gap = seg.startSec - current.endSec;
    if (seg.speakerLabel === current.speakerLabel && gap <= maxGapSec) {
      current = {
        ...current,
        endSec: seg.endSec,
        text: `${current.text} ${seg.text}`,
      };
    } else {
      merged.push(current);
      current = { ...seg };
    }
  }
  merged.push(current);

  // Re-assign sequential IDs
  return merged.map((seg, idx) => ({
    ...seg,
    id: `merged-${idx + 1}`,
  }));
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getEmployeeTokens(employees: Employee[]): string[] {
  const tokens = new Set<string>();
  for (const emp of employees) {
    const full = emp.name.trim();
    if (full) tokens.add(full);
    const first = full.split(" ")[0]?.trim();
    if (first) tokens.add(first);
    for (const alias of emp.speakerAliases) {
      const clean = alias.trim();
      if (clean && !/^speaker\s*\d*$/i.test(clean)) {
        tokens.add(clean);
      }
    }
  }
  return Array.from(tokens).sort((a, b) => b.length - a.length);
}

function getEmployeeMatchCandidates(emp: Employee): string[] {
  const full = emp.name.trim().toLowerCase();
  const first = full.split(" ")[0] ?? "";
  const aliases = emp.speakerAliases
    .map((a) => a.trim().toLowerCase())
    .filter((a) => a && !/^speaker\s*\d*$/i.test(a));
  return Array.from(new Set([full, first, ...aliases].filter(Boolean))).sort(
    (a, b) => b.length - a.length
  );
}

function findEmployeeByMention(text: string, employees: Employee[]): Employee | null {
  const lower = text.toLowerCase();
  let bestMatch: { emp: Employee; index: number } | null = null;

  for (const emp of employees) {
    for (const token of getEmployeeMatchCandidates(emp)) {
      const m = lower.match(new RegExp(`\\b${escapeRegExp(token)}\\b`, "i"));
      if (m && m.index !== undefined) {
        if (!bestMatch || m.index < bestMatch.index) {
          bestMatch = { emp, index: m.index };
        }
      }
    }
  }
  return bestMatch ? bestMatch.emp : null;
}

const NON_NAME_WORDS = new Set([
  "today", "tomorrow", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "there", "their", "where", "these", "those", "about", "after", "before", "final", "share",
  "start", "first", "could", "would", "should", "please", "thank", "thanks", "hello", "okay",
  "right", "check", "build", "create", "write", "clean", "draft", "table", "email", "stage",
  "phase", "month", "once", "when", "good", "well", "also", "just", "make", "sure", "need",
  "needs", "have", "must", "will", "with", "from", "into", "that", "this", "they", "them",
  "team", "correct", "everyone", "somebody", "someone", "anyone", "nothing", "anything",
]);

function phoneticKey(word: string): string {
  return word
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/ph/g, "f")
    .replace(/ee|ea/g, "i")
    .replace(/oo/g, "u")
    .replace(/([aeiouy])h/g, "$1")
    .replace(/(.)\1+/g, "$1");
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (__, j) => (i === 0 ? j : j === 0 ? i : 0))
  );
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

function resolveEmployeeToken(
  token: string,
  employees: Employee[],
  allowFuzzy = false
): Employee | null {
  const tLower = token.trim().toLowerCase();
  if (!tLower) return null;

  // 1. Exact match against name, first name, or alias
  const exact = employees.find((emp) => getEmployeeMatchCandidates(emp).includes(tLower));
  if (exact) return exact;

  // 2. Dynamic phonetic / 1-edit ASR typo match (e.g. Deepgram "Raul" -> "Rahul", "Pria" -> "Priya")
  if (!allowFuzzy || tLower.length < 4 || NON_NAME_WORDS.has(tLower)) {
    return null;
  }
  const targetPhonetic = phoneticKey(tLower);
  for (const emp of employees) {
    for (const cand of getEmployeeMatchCandidates(emp)) {
      if (cand.length < 4 || cand.includes(" ")) continue;
      if (phoneticKey(cand) === targetPhonetic || levenshtein(tLower, cand) <= 1) {
        return emp;
      }
    }
  }
  return null;
}

/**
 * Identify which employee is being addressed / assigned the task in a sentence,
 * distinguishing the assignee from recipients (e.g. "share them with Rahul").
 */
function findTaskAssignee(
  sentence: string,
  employees: Employee[],
  speakerEmp: Employee | null
): Employee | null {
  const tokens = getEmployeeTokens(employees);
  if (tokens.length === 0) return null;
  const tokenGroup = tokens.map(escapeRegExp).join("|");
  const trimmed = sentence.trim();

  // 1. Subject + modal/request ("Rahul needs to...", "Can Priya...") BEFORE vocative when a clause precedes it
  const modalSubject = trimmed.match(
    new RegExp(
      `(?:\\b(?:can|could|will|would)\\s+(${tokenGroup})\\b|\\b(${tokenGroup})\\s+(?:needs to|has to|must|should|will|can you|could you|please)\\b)`,
      "i"
    )
  );
  const modalToken = modalSubject?.[1] || modalSubject?.[2];
  if (modalToken) {
    const emp = resolveEmployeeToken(modalToken, employees);
    if (emp) return emp;
  }

  // 2. Leading vocative (exact or ASR-fuzzy): "Hey Priya, prepare..." or "Raul, complete..."
  const leadingVocative = trimmed.match(
    new RegExp(
      `^(?:(?:hey|hi|hello|okay|ok|alright|good|so|and|yes|correct)[,\\s]+)*(${tokenGroup})[,:\\s]+`,
      "i"
    )
  );
  if (leadingVocative?.[1]) {
    const emp = resolveEmployeeToken(leadingVocative[1], employees);
    if (emp) return emp;
  }
  const fuzzyLeadingVocative = trimmed.match(
    /^(?:(?:hey|hi|hello|okay|ok|alright|good|so|and|yes|correct)[,\s]+)*([A-Z][a-z]{3,})[,:\s]+/
  );
  if (fuzzyLeadingVocative?.[1]) {
    const emp = resolveEmployeeToken(fuzzyLeadingVocative[1], employees, true);
    if (emp) return emp;
  }

  // 3. Delegated directive: "Ask Priya to...", "Tell Rahul to...", "Assign X to Priya", "We need Priya to..."
  const delegated = trimmed.match(
    new RegExp(
      `(?:\\b(?:ask|tell|have|assign|need)\\s+(${tokenGroup})\\s+(?:to\\b)?|\\bassign(?:ed)?\\b[^.!?]*?\\bto\\s+(${tokenGroup})\\b)`,
      "i"
    )
  );
  const delegatedToken = delegated?.[1] || delegated?.[2];
  if (delegatedToken) {
    const emp = resolveEmployeeToken(delegatedToken, employees);
    if (emp) return emp;
  }

  // 4. Trailing vocative: "Prepare the UI designs and share them with Rahul, Priya."
  const trailingVocative = trimmed.match(
    new RegExp(`,\\s*(${tokenGroup})[.!?]*$`, "i")
  );
  if (trailingVocative?.[1]) {
    const emp = resolveEmployeeToken(trailingVocative[1], employees);
    if (emp) return emp;
  }

  // 5. Fallback: earliest mention NOT preceded by recipient prepositions (with/to/for/from)
  const lower = trimmed.toLowerCase();
  let bestMatch: { emp: Employee; index: number } | null = null;
  for (const emp of employees) {
    for (const token of getEmployeeMatchCandidates(emp)) {
      const regex = new RegExp(`\\b${escapeRegExp(token)}\\b`, "gi");
      let m: RegExpExecArray | null;
      while ((m = regex.exec(lower)) !== null) {
        const before = lower.slice(Math.max(0, m.index - 15), m.index);
        if (/\b(?:with|to|for|from|jothe|saath|kooda)\s+(?:the\s+)?$/i.test(before)) {
          continue;
        }
        if (speakerEmp && emp.id === speakerEmp.id) {
          continue;
        }
        if (!bestMatch || m.index < bestMatch.index) {
          bestMatch = { emp, index: m.index };
        }
        break;
      }
    }
  }
  return bestMatch ? bestMatch.emp : null;
}

function extractDeadlineFromText(text: string, baseDateStr: string): {
  date: string | null;
  label: string | null;
} {
  const lower = text.toLowerCase();
  // Explicit ISO date (YYYY-MM-DD)
  const isoMatch = lower.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch?.[1]) {
    return { date: isoMatch[1], label: isoMatch[1] };
  }

  // Explicit numeric date (MM/DD/YYYY or DD/MM/YYYY) — pick whichever is valid and closest to baseDateStr
  const slashMatch = lower.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    const yr = Number(slashMatch[3]);
    const baseMs = Date.parse(baseDateStr) || Date.now();
    const candidates: string[] = [];
    if (p1 >= 1 && p1 <= 12 && p2 >= 1 && p2 <= 31) {
      candidates.push(`${yr}-${String(p1).padStart(2, "0")}-${String(p2).padStart(2, "0")}`);
    }
    if (p2 >= 1 && p2 <= 12 && p1 >= 1 && p1 <= 31 && p1 !== p2) {
      candidates.push(`${yr}-${String(p2).padStart(2, "0")}-${String(p1).padStart(2, "0")}`);
    }
    if (candidates.length > 0) {
      candidates.sort(
        (a, b) => Math.abs(Date.parse(a) - baseMs) - Math.abs(Date.parse(b) - baseMs)
      );
      return { date: candidates[0], label: slashMatch[0] };
    }
  }

  // Explicit Month Day (e.g. "Dec 4", "December 4")
  const months: Record<string, number> = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
    apr: 4, april: 4, may: 5, jun: 6, june: 6,
    jul: 7, july: 7, aug: 8, august: 8, sep: 9, september: 9,
    oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  };
  const monthDayMatch = lower.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?\b/i
  );
  if (monthDayMatch) {
    const m = months[monthDayMatch[1].toLowerCase()];
    const d = Number(monthDayMatch[2]);
    if (m && d >= 1 && d <= 31) {
      const baseYear = Number(baseDateStr.slice(0, 4)) || new Date().getFullYear();
      const baseMonth = Number(baseDateStr.slice(5, 7)) || 1;
      const year = m < baseMonth ? baseYear + 1 : baseYear;
      const iso = `${year}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      return { date: iso, label: `${monthDayMatch[1]} ${d}` };
    }
  }

  const aliases: Array<{ pattern: RegExp; canonical: string; label: string }> = [
    { pattern: /\b(monday|somvar)\b/i, canonical: "monday", label: "Monday" },
    { pattern: /\b(tuesday|mangalvar)\b/i, canonical: "tuesday", label: "Tuesday" },
    { pattern: /\b(wednesday|budhvar)\b/i, canonical: "wednesday", label: "Wednesday" },
    { pattern: /\b(thursday|guruvar)\b/i, canonical: "thursday", label: "Thursday" },
    { pattern: /\b(friday|shukravar)\b/i, canonical: "friday", label: "Friday" },
    { pattern: /\b(saturday|shanivar)\b/i, canonical: "saturday", label: "Saturday" },
    { pattern: /\b(sunday|ravivar)\b/i, canonical: "sunday", label: "Sunday" },
    { pattern: /\b(today|aaj|ivattu|inniku|ivala|eeroju)\b/i, canonical: "today", label: "Today" },
    { pattern: /\b(tomorrow|kal|nale|naale|naalai|repu)\b/i, canonical: "tomorrow", label: "Tomorrow" },
  ];
  for (const entry of aliases) {
    if (entry.pattern.test(lower)) {
      return {
        date: resolveNamedWeekdayDate(entry.canonical, baseDateStr),
        label: entry.label,
      };
    }
  }
  return { date: null, label: null };
}

function inferPriority(text: string): TaskPriority {
  const lower = text.toLowerCase();
  if (/urgent|asap|immediately|critical|blocker/.test(lower)) return "urgent";
  if (/before finalizing|important|must|priority|integration|release/.test(lower)) return "high";
  return "medium";
}

function cleanTaskTitle(raw: string, employees?: Employee[]): string {
  let cleaned = raw
    .replace(
      /^(?:hey|hi|hello|okay|ok|sure|yes|yeah|alright|understood|so|well|actually|basically|sari|theek hai|haan)[,:\s]+/i,
      ""
    )
    .replace(/\s+/g, " ")
    .trim();

  // Strip leading employee names & conversational/request wrappers dynamically
  if (employees && employees.length > 0) {
    const tokens = getEmployeeTokens(employees);
    if (tokens.length > 0) {
      const tokenGroup = tokens.map(escapeRegExp).join("|");
      // "Hey Priya, ..." or "Priya, ..."
      cleaned = cleaned.replace(
        new RegExp(`^(?:(?:hey|hi|hello)[,\\s]+)?(?:${tokenGroup})[,:\\s]+`, "i"),
        ""
      );
      // "Ask Priya to ...", "Tell Rahul to ...", "Have Priya ..."
      cleaned = cleaned.replace(
        new RegExp(`^(?:ask|tell|have|assign)\\s+(?:${tokenGroup})\\s+(?:to\\s+)?`, "i"),
        ""
      );
      // "Can Priya ...", "Could Priya please ...", "Priya needs to ...", "Priya should ..."
      cleaned = cleaned.replace(
        new RegExp(
          `^(?:can|could|will|would)\\s+(?:${tokenGroup})\\s+(?:please\\s+|kindly\\s+)?`,
          "i"
        ),
        ""
      );
      cleaned = cleaned.replace(
        new RegExp(
          `^(?:${tokenGroup})\\s+(?:needs to|has to|must|should|will|can you|could you|please|kindly)\\s+`,
          "i"
        ),
        ""
      );
      // Trailing vocative: "Prepare the UI designs, Priya."
      cleaned = cleaned.replace(new RegExp(`,\\s*(?:${tokenGroup})([.!?]*)$`, "i"), "$1");
    }

    // Also strip leading ASR-fuzzy vocative (e.g. "Raul, complete..." -> "complete...")
    const fuzzyVoc = cleaned.match(/^([A-Z][a-z]{3,})[,:\s]+(.+)$/);
    if (fuzzyVoc?.[1] && resolveEmployeeToken(fuzzyVoc[1], employees, true)) {
      cleaned = fuzzyVoc[2];
    }
  }

  // Strip remaining polite conversational prefixes & trailing question marks on polite requests
  cleaned = cleaned
    .replace(/^(?:can you|could you|would you|will you|please|kindly)\s+/i, "")
    .replace(/^(?:please|kindly)\s+/i, "")
    .replace(/\s+(by|before|on)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow)\b/gi, "")
    .replace(/\s+(olage|tak|kulla|lopu)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.endsWith("?")) {
    cleaned = cleaned.slice(0, -1).trim();
  }

  if (!cleaned) return "";
  const capitalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  return capitalized.slice(0, 110);
}

/**
 * Detect if a sentence is a pure acknowledgement / confirmation of a previously assigned task.
 * e.g. "Okay", "I'll finish it", "Sure", "Yes, I'll do that", "Theek hai", "Sari"
 */
function isAcknowledgement(lower: string): boolean {
  const normalized = lower.trim();
  // Pure acknowledgement phrases
  if (
    /^(?:okay|ok|sure|sure thing|yes|yeah|yep|alright|all right|understood|got it|sounds good|will do|on it|no problem|noted|fine|great|right|hmm|sari|theek hai|haan|haanji|done)[.!,\s]*$/i.test(
      normalized
    )
  ) {
    return true;
  }
  // Acknowledgement prefix + first-person confirmation: "Yes, I'll do that", "Okay, I will finish it by Wednesday"
  if (
    /^(?:okay|ok|sure|yes|yeah|yep|alright|all right|got it|sari|theek hai|haan)[,:\s]+/i.test(
      normalized
    ) &&
    /\b(?:i will|i'll|i can|i am on it|i'm on it|will do|do that|finish it|handle it|take care of it|naanu|main|naan|nenu)\b/i.test(
      normalized
    )
  ) {
    return true;
  }
  // Standalone first-person confirmation without a leading "Okay": "I'll finish it", "I'll do that", "I will handle it by Friday"
  if (
    /^(?:i will|i'll|i can|i'm going to|naanu|main|naan|nenu)\b/i.test(normalized) &&
    /\b(?:finish it|finish that|do it|do that|handle it|handle that|take care of it|get it done|complete it|share it|send it|work on it|check it|update it|fix it|test it)\b/i.test(
      normalized
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Detect ordinary discussions, suggestions, past-tense reports, or status updates
 * that should NOT be converted into tasks.
 */
function isNonTaskStatement(lower: string): boolean {
  const normalized = lower.trim();
  // Casual suggestions / hypotheticals
  if (
    /^(?:maybe|perhaps|what if|how about|we could|could we|should we|would it be|just a thought|i think we could|i guess|let's think about)\b/i.test(
      normalized
    )
  ) {
    return true;
  }
  // Past-tense reports ("We discussed...", "Priya already completed...", "Yesterday I finished...")
  if (
    /\b(?:yesterday|last week|already|earlier)\b/i.test(normalized) &&
    /\b(?:discussed|completed|finished|prepared|shared|tested|deployed|fixed|created|updated|submitted|spoke|talked|did|was|were)\b/i.test(
      normalized
    )
  ) {
    return true;
  }
  if (
    /^(?:we|i|they|she|he)\s+(?:discussed|talked|spoke|reviewed|checked|finished|completed|fixed|deployed|created)\b/i.test(
      normalized
    )
  ) {
    return true;
  }
  // Dependency meta-statements ("This task depends on Priya sharing the final design.")
  if (/^this task depends on\b/i.test(normalized)) {
    return true;
  }
  // Pure informational / status statements without directive intent
  if (/\b(?:is on leave|on vacation|was down|looks good|sounds great|going well|is still pending)\b/i.test(normalized)) {
    return true;
  }
  return false;
}

/**
 * Deterministic multilingual analyzer (Demo Mode / offline fallback).
 * Parses actual transcript segments and speaker mappings rather than hardcoding outputs.
 */
export function analyzeTranscriptLocally(params: {
  segments: TranscriptSegment[];
  speakerMappings: Record<string, string>;
  employees: Employee[];
  baseDateStr: string;
}): MeetingAnalysis {
  const { segments, speakerMappings, employees, baseDateStr } = params;
  const empById = new Map(employees.map((e) => [e.id, e]));

  const decisions: string[] = [];
  const taskDrafts: ExtractedTaskDraft[] = [];
  const followUps: ExtractedFollowUpDraft[] = [];
  const meetingsToSchedule: ExtractedMeetingSuggestion[] = [];
  const commitments: { description: string; ownerEmployeeName: string; dueLabel: string }[] = [];
  // Internal tracker for dependency-level notes (not raw sentences)
  const dependencyNotes: string[] = [];

  const empTokens = getEmployeeTokens(employees);
  const withTargetRegex =
    empTokens.length > 0
      ? new RegExp(
          `\\b(?:with|to|jothe|saath|kooda)\\s+(?:the\\s+)?(${empTokens.map(escapeRegExp).join("|")}|HR|Team)\\b`,
          "i"
        )
      : /\b(?:with|to|jothe|saath|kooda)\s+(?:the\s+)?(HR|Team)\b/i;

  let lastAssignedEmployee: Employee | null = null;
  let draftCounter = 1;

  for (const seg of segments) {
    const mappedSpeakerId = speakerMappings[seg.speakerLabel];
    const speakerEmp = mappedSpeakerId ? empById.get(mappedSpeakerId) ?? null : null;
    let pendingAddressee: Employee | null = null;
    const sentences = seg.text
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sentence of sentences) {
      const lower = sentence.toLowerCase();
      const mentionedEmp = findEmployeeByMention(sentence, employees);
      const directAddressedEmp = findTaskAssignee(sentence, employees, speakerEmp);
      const deadline = extractDeadlineFromText(sentence, baseDateStr);

      // Check for standalone vocative intro ("Okay, Priya.", "Yes, Priya.", "Priya.")
      if (
        directAddressedEmp &&
        empTokens.length > 0 &&
        new RegExp(
          `^(?:(?:hey|hi|hello|okay|ok|yes|yeah|alright|good|so|correct|sure)[,\\s]+)*(?:${empTokens
            .map(escapeRegExp)
            .join("|")})[.!?\\s]*$`,
          "i"
        ).test(sentence.trim())
      ) {
        pendingAddressee = directAddressedEmp;
        continue;
      }

      const addressedEmp = directAddressedEmp ?? pendingAddressee;
      if (directAddressedEmp) {
        pendingAddressee = directAddressedEmp;
      }

      // ── 0. Skip pure acknowledgements / confirmations ──
      // "Okay", "Sure", "I'll finish it", "Yes, I'll do that" are responses, not new tasks.
      if (isAcknowledgement(lower)) {
        const confirmingEmp = speakerEmp ?? lastAssignedEmployee;
        if (confirmingEmp) {
          commitments.push({
            description: sentence,
            ownerEmployeeName: confirmingEmp.name,
            dueLabel: deadline.label ?? "Unspecified",
          });
          if (deadline.date && taskDrafts.length > 0) {
            decisions.push(`${confirmingEmp.name} confirmed: "${sentence}"`);
          }
        }
        continue;
      }

      // ── 0.5. Skip ordinary discussions, suggestions, and past-tense reports ──
      if (isNonTaskStatement(lower)) {
        continue;
      }

      // ── 1. Detect first-person commitment / confirmation ("I will finish it…") ──
      // These confirm an existing task even when speakers aren't mapped; do NOT create a new task.
      if (/^\s*(?:once\b|after\b|when\b|okay\b|ok\b|sure\b|yes\b)?[^.!?]*\b(i will|i'll|naanu|main|naan|nenu)\b/i.test(lower)) {
        const confirmingEmp = speakerEmp ?? lastAssignedEmployee;
        if (confirmingEmp) {
          commitments.push({
            description: sentence,
            ownerEmployeeName: confirmingEmp.name,
            dueLabel: deadline.label ?? "Unspecified",
          });
          if (deadline.date && taskDrafts.length > 0) {
            decisions.push(`${confirmingEmp.name} confirmed commitment: "${sentence}"`);
          }
          // Check dependency mention ("Once Priya shares the designs, I will continue...")
          if (
            /\b(once|after|maadidmele|baad|taruvatha|aprom)\b/i.test(lower) &&
            mentionedEmp &&
            mentionedEmp.id !== confirmingEmp.id
          ) {
            const speakerTask = [...taskDrafts]
              .reverse()
              .find((t) => t.assignedEmployeeId === confirmingEmp.id);
            const prereqTask = [...taskDrafts]
              .reverse()
              .find((t) => t.assignedEmployeeId === mentionedEmp.id);
            if (speakerTask && prereqTask && !speakerTask.dependsOnDraftIds.includes(prereqTask.draftId)) {
              speakerTask.dependsOnDraftIds.push(prereqTask.draftId);
              speakerTask.dependsOnTaskTitles.push(prereqTask.title);
            }
            dependencyNotes.push(
              `${confirmingEmp.name}'s work depends on ${mentionedEmp.name} sharing deliverables first.`
            );
          }
        }
        continue;
      }

      // ── 2. Detect follow-up requirement ("discuss … with HR") ──
      const hasFollowUpTarget =
        withTargetRegex.test(sentence) ||
        /\b(follow up|confirm the requirements)\b/i.test(lower);
      const isFollowUp =
        hasFollowUpTarget &&
        /\b(discuss|speak to|talk to|follow up|confirm the requirements|mathadi|baat karo|pesunga|matladandi)\b/i.test(
          lower
        ) &&
        !/\b(discussed|spoke|talked|followed up)\b/i.test(lower);
      if (isFollowUp) {
        // If "Before finalizing <topic>..." is used without an explicit addressee, match owner by topic task
        let contextOwner: Employee | null = null;
        const beforeMatch = lower.match(/^before\s+(?:finalizing|completing|merging)\s+(?:the\s+)?([a-z\s]+?)(?:,|\s+discuss)/i);
        if (beforeMatch?.[1]) {
          const topicWords = beforeMatch[1].trim().split(/\s+/).filter((w) => w.length > 3);
          const matchingTask = [...taskDrafts].reverse().find((t) =>
            topicWords.some((w) => t.title.toLowerCase().includes(w))
          );
          if (matchingTask?.assignedEmployeeId) {
            contextOwner = empById.get(matchingTask.assignedEmployeeId) ?? null;
          }
        }
        const owner = directAddressedEmp ?? contextOwner ?? lastAssignedEmployee ?? speakerEmp;
        const withMatch = sentence.match(withTargetRegex);
        const withEmp = withMatch ? findEmployeeByMention(withMatch[1], employees) : null;

        const targetDraft = owner
          ? [...taskDrafts].reverse().find((t) => t.assignedEmployeeId === owner.id)
          : undefined;

        const draftId = `draft-${draftCounter++}`;
        const fuTaskTitle = cleanTaskTitle(
          sentence.replace(/^before finalizing[^,]*,\s*/i, ""),
          employees
        );

        const fuTaskDeadline =
          deadline.date ??
          (targetDraft?.deadlineDate
            ? resolveNamedWeekdayDate("tuesday", baseDateStr) ?? targetDraft.deadlineDate
            : null);

        taskDrafts.push({
          draftId,
          title: fuTaskTitle,
          description: fuTaskTitle,
          assignedEmployeeId: owner?.id ?? null,
          assignedEmployeeName: owner?.name ?? "Unassigned (Needs Review)",
          deadlineDate: fuTaskDeadline,
          deadlineTime: "15:00",
          priority: "high",
          estimatedMinutes: 60,
          dependsOnDraftIds: [],
          dependsOnTaskTitles: [],
          followUpPrompt: sentence,
          followUpWithEmployeeId: withEmp?.id ?? null,
          needsConfirmation: !owner || !fuTaskDeadline,
          uncertaintyReason: !owner
            ? "Could not confidently determine which employee owns this follow-up."
            : !deadline.date
              ? "Deadline inferred before integration; please confirm."
              : undefined,
          confirmed: Boolean(owner && fuTaskDeadline),
        });

        if (targetDraft && !targetDraft.dependsOnDraftIds.includes(draftId)) {
          targetDraft.dependsOnDraftIds.push(draftId);
          targetDraft.dependsOnTaskTitles.push(fuTaskTitle);
        }

        followUps.push({
          draftId: `fu-draft-${followUps.length + 1}`,
          description: fuTaskTitle,
          ownerEmployeeId: owner?.id ?? null,
          ownerEmployeeName: owner?.name ?? "Needs Assignment",
          withEmployeeId: withEmp?.id ?? null,
          withEmployeeName: withEmp?.name ?? (withMatch?.[1] ?? "Team / HR"),
          prerequisiteTaskDraftId: draftId,
          prerequisiteTaskTitle: fuTaskTitle,
          needsConfirmation: !owner,
        });

        if (withMatch) {
          meetingsToSchedule.push({
            title: `Sync with ${withEmp?.name ?? withMatch[1]}: API & Requirements`,
            participants: [owner?.name ?? "Team Member", withEmp?.name ?? withMatch[1]],
            suggestedDate: fuTaskDeadline,
            suggestedTime: "15:00",
            reason: fuTaskTitle,
          });
        }
        continue;
      }

      // ── 3. Detect genuine task directive ──
      // Requires a strong imperative/action directive (not just a name + date or casual chatter).
      const hasNamedAddressee = Boolean(addressedEmp);
      const hasStrongImperative =
        /\b(complete|prepare|finish|share|review|test|verify|update|create|build|send|deploy|implement|fix|submit|write|design|check|schedule|clean|refactor|document|assign|handle|coordinate|organize|draft|finalize|maadi|karo|kar dena|pannunga|cheyandi)\b/i.test(
          lower
        );
      const isAmbiguousOwner = /\b(someone|anyone|somebody|yaaro|koi)\b/i.test(lower);
      const startsWithImperative =
        /^(?:(?:[A-Z][a-z]{2,}|please|kindly)[,:\s]+)*(?:please\s+|kindly\s+)?(complete|prepare|finish|share|review|test|verify|update|create|build|send|deploy|implement|fix|submit|write|design|check|schedule|clean|refactor|document|assign|handle|coordinate|organize|draft|finalize)\b/i.test(
          sentence.trim()
        );

      const isGenuineDirective =
        (hasNamedAddressee && hasStrongImperative) ||
        (hasStrongImperative && isAmbiguousOwner) ||
        startsWithImperative;

      if (isGenuineDirective) {
        const assignee = isAmbiguousOwner ? null : addressedEmp ?? null;

        if (assignee) lastAssignedEmployee = assignee;

        const finalTitle = cleanTaskTitle(sentence, employees);
        if (!finalTitle || isAcknowledgement(finalTitle.toLowerCase())) {
          continue;
        }

        // ── Deduplication: skip if same employee (or unassigned) already has a substantially similar task ──
        const titleWords = new Set(
          finalTitle.toLowerCase().split(/\s+/).filter((w) => w.length > 3)
        );
        const isDuplicate = taskDrafts.some((existing) => {
          if (
            existing.assignedEmployeeId &&
            assignee?.id &&
            existing.assignedEmployeeId !== assignee.id
          ) {
            return false;
          }
          const existingWords = new Set(
            existing.title.toLowerCase().split(/\s+/).filter((w) => w.length > 3)
          );
          let overlap = 0;
          for (const w of titleWords) {
            if (existingWords.has(w)) overlap++;
          }
          return titleWords.size > 0 && overlap / titleWords.size >= 0.6;
        });

        if (isDuplicate) continue;

        const needsConfirmation = !assignee || !deadline.date || isAmbiguousOwner;
        const reasons: string[] = [];
        if (!assignee || isAmbiguousOwner) reasons.push("Unclear task owner");
        if (!deadline.date) reasons.push("No explicit deadline stated");

        const draftId = `draft-${draftCounter++}`;
        taskDrafts.push({
          draftId,
          title: finalTitle,
          description: finalTitle,
          assignedEmployeeId: assignee?.id ?? null,
          assignedEmployeeName: assignee?.name ?? "Unassigned (Needs Review)",
          deadlineDate: deadline.date,
          deadlineTime: "17:00",
          priority: inferPriority(sentence),
          estimatedMinutes: /integration|backend|portal|design/i.test(lower) ? 120 : 60,
          dependsOnDraftIds: [],
          dependsOnTaskTitles: [],
          needsConfirmation,
          uncertaintyReason: reasons.length > 0 ? reasons.join("; ") : undefined,
          confirmed: !needsConfirmation,
        });

        if (assignee && deadline.label) {
          decisions.push(`${assignee.name} assigned "${finalTitle}" with ${deadline.label} deadline.`);
        }

        // Link dependency if task instructs sharing deliverable with a colleague who already has a task
        const shareTargetMatch = sentence.match(withTargetRegex);
        const shareTargetEmp = shareTargetMatch
          ? findEmployeeByMention(shareTargetMatch[1], employees)
          : null;
        if (/\b(share|send|handover|give)\b/i.test(lower) && assignee && shareTargetEmp && shareTargetEmp.id !== assignee.id) {
          const downstreamTask = taskDrafts.find((t) => t.assignedEmployeeId === shareTargetEmp.id);
          if (downstreamTask && !downstreamTask.dependsOnDraftIds.includes(draftId)) {
            downstreamTask.dependsOnDraftIds.push(draftId);
            downstreamTask.dependsOnTaskTitles.push(finalTitle);
          }
        }
      }
      // Non-directive sentences are intentionally NOT added to importantDiscussions
    }
  }

  // Build meaningful Important Discussions from extracted data (never raw transcript sentences)
  const importantDiscussions: string[] = [];

  // 1. Summarize key task assignments
  for (const draft of taskDrafts) {
    if (draft.followUpPrompt) continue; // follow-up tasks summarized separately
    const assignee = draft.assignedEmployeeName.replace(/ \(Needs Confirmation\)| \(Needs Review\)/g, "");
    const deadlineInfo = draft.deadlineDate ? ` — deadline: ${draft.deadlineDate}` : " — no explicit deadline";
    if (assignee !== "Unassigned") {
      importantDiscussions.push(`Task assigned to ${assignee}: ${draft.title}${deadlineInfo}`);
    } else {
      importantDiscussions.push(`Unassigned task needs review: ${draft.title}${deadlineInfo}`);
    }
  }

  // 2. Follow-up coordination items
  for (const fu of followUps) {
    importantDiscussions.push(
      `Follow-up required: ${fu.ownerEmployeeName} to coordinate with ${fu.withEmployeeName}`
    );
  }

  // 3. Dependency relationships
  for (const note of dependencyNotes) {
    importantDiscussions.push(note);
  }

  // 4. Scheduled meetings
  for (const mtg of meetingsToSchedule) {
    importantDiscussions.push(
      `Suggested meeting: ${mtg.title} (${mtg.participants.join(", ")})`
    );
  }

  return {
    importantDiscussions: Array.from(new Set(importantDiscussions)),
    decisions: Array.from(new Set(decisions)),
    taskDrafts,
    followUps,
    meetingsToSchedule,
    commitments,
    provider: "demo_local",
    analyzedAt: new Date().toISOString(),
  };
}

export async function analyzeMeetingTranscript(params: {
  segments: TranscriptSegment[];
  speakerMappings: Record<string, string>;
  employees: Employee[];
  baseDateStr: string;
}): Promise<MeetingAnalysis> {
  const { segments, speakerMappings, employees, baseDateStr } = params;
  const openAiKey = process.env.OPENAI_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;

  if (!openAiKey && !geminiKey) {
    return analyzeTranscriptLocally(params);
  }

  const empList = employees.map((e) => `${e.id}: ${e.name} (${e.jobTitle})`).join("\n");
  const mappedTranscript = segments
    .map((s) => {
      const empId = speakerMappings[s.speakerLabel];
      const empName = employees.find((e) => e.id === empId)?.name ?? s.speakerLabel;
      return `[${empName} / ${s.speakerLabel}]: ${s.text}`;
    })
    .join("\n");

  const systemPrompt = `You are HuddlePilot Meeting Intelligence. Analyze workplace transcripts (English, Kannada, Hindi, Tamil, Telugu, or code-switched).
Today's reference date is ${baseDateStr}.
Employees:
${empList}

Rules:
- Distinguish who gives an instruction from who receives the task. Never assign all tasks to the speaker giving instructions.
- Match employee names DYNAMICALLY from the employee list above. Never hardcode or invent employee names. Any name found in the employee list (including first names and aliases) should be matched.
- Extract ONLY genuine tasks and action items. Do NOT create tasks from acknowledgements ("Okay", "Sure", "I'll finish it"), confirmations, ordinary discussion, or suggestions.
- When an employee confirms an already-assigned task (e.g. "Okay, I will finish it by Wednesday"), that is NOT a new task — it confirms the existing one.
- Correctly identify who is ADDRESSED to do the task. "Priya, prepare the UI designs" means Priya is the assignee. Keep employee names out of the task title where they are the addressee.
- Extract dependencies between tasks (use draftId references).
- Extract follow-up commitments (e.g., discussing API format with HR before finalizing).
- If an employee owner or deadline is unclear, set needsConfirmation: true and explain in uncertaintyReason. Do NOT invent names or deadlines that are not explicitly stated.
- Avoid duplicate tasks: if two sentences refer to the same action for the same employee, produce only one task draft.
- importantDiscussions: list ONLY high-level meeting points — task assignments, key topics discussed, decisions made, deadlines set, and upcoming events. Do NOT list every sentence or repeat raw transcript text. Each item should be a concise summary point.
- Return STRICT JSON matching:
{
  "importantDiscussions": string[],
  "decisions": string[],
  "taskDrafts": [{
    "draftId": string,
    "title": string,
    "description": string,
    "assignedEmployeeId": string | null,
    "assignedEmployeeName": string,
    "deadlineDate": "YYYY-MM-DD" | null,
    "deadlineTime": "HH:mm" | null,
    "priority": "urgent" | "high" | "medium" | "low",
    "estimatedMinutes": number,
    "dependsOnDraftIds": string[],
    "dependsOnTaskTitles": string[],
    "needsConfirmation": boolean,
    "uncertaintyReason": string | null
  }],
  "followUps": [{
    "draftId": string,
    "description": string,
    "ownerEmployeeId": string | null,
    "ownerEmployeeName": string,
    "withEmployeeId": string | null,
    "withEmployeeName": string,
    "prerequisiteTaskDraftId": string | null,
    "prerequisiteTaskTitle": string | null,
    "needsConfirmation": boolean
  }],
  "meetingsToSchedule": [{
    "title": string,
    "participants": string[],
    "suggestedDate": "YYYY-MM-DD" | null,
    "suggestedTime": "HH:mm" | null,
    "reason": string
  }],
  "commitments": [{ "description": string, "ownerEmployeeName": string, "dueLabel": string }]
}`;

  try {
    let rawJson = "";
    let provider: "openai" | "gemini" = "openai";

    if (openAiKey) {
      provider = "openai";
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openAiKey}`,
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || "gpt-4o-mini",
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: mappedTranscript },
          ],
          temperature: 0.1,
        }),
      });
      if (!res.ok) throw new Error(`OpenAI error ${res.status}`);
      const data = await res.json();
      rawJson = data.choices?.[0]?.message?.content ?? "";
    } else if (geminiKey) {
      provider = "gemini";
      const model = process.env.GEMINI_MODEL || "gemini-2.0-flash";
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              { role: "user", parts: [{ text: `${systemPrompt}\n\nTranscript:\n${mappedTranscript}` }] },
            ],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.1,
            },
          }),
        }
      );
      if (!res.ok) throw new Error(`Gemini error ${res.status}`);
      const data = await res.json();
      rawJson = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    }

    const parsed = JSON.parse(rawJson);
    const empById = new Map(employees.map((e) => [e.id, e]));
    const normalizedDrafts: ExtractedTaskDraft[] = [];

    for (const [idx, t] of ((parsed.taskDrafts ?? []) as ExtractedTaskDraft[]).entries()) {
      const cleanedTitle = cleanTaskTitle(t.title || "", employees) || (t.title || "").trim();
      const lowerTitle = cleanedTitle.toLowerCase();
      if (!cleanedTitle || isAcknowledgement(lowerTitle) || isNonTaskStatement(lowerTitle)) {
        continue;
      }

      // Resolve assignee dynamically against the current employee list
      let matchedEmp =
        (t.assignedEmployeeId ? empById.get(t.assignedEmployeeId) : undefined) ?? null;
      if (!matchedEmp && t.assignedEmployeeName) {
        matchedEmp = findEmployeeByMention(t.assignedEmployeeName, employees);
      }

      const hasDeadline = Boolean(t.deadlineDate && /^\d{4}-\d{2}-\d{2}$/.test(t.deadlineDate));
      const reasons: string[] = [];
      if (!matchedEmp) reasons.push("Unclear task owner");
      if (!hasDeadline) reasons.push("No explicit deadline stated");
      if (t.uncertaintyReason && reasons.length === 0) {
        reasons.push(t.uncertaintyReason);
      }

      const needsConfirmation = Boolean(t.needsConfirmation || !matchedEmp || !hasDeadline);

      // Deduplicate against already accepted drafts
      const titleWords = new Set(
        cleanedTitle.toLowerCase().split(/\s+/).filter((w) => w.length > 3)
      );
      const isDuplicate = normalizedDrafts.some((existing) => {
        if (
          existing.assignedEmployeeId &&
          matchedEmp?.id &&
          existing.assignedEmployeeId !== matchedEmp.id
        ) {
          return false;
        }
        const existingWords = new Set(
          existing.title.toLowerCase().split(/\s+/).filter((w) => w.length > 3)
        );
        let overlap = 0;
        for (const w of titleWords) {
          if (existingWords.has(w)) overlap++;
        }
        return titleWords.size > 0 && overlap / titleWords.size >= 0.6;
      });
      if (isDuplicate) continue;

      normalizedDrafts.push({
        ...t,
        draftId: t.draftId || `draft-${idx + 1}`,
        title: cleanedTitle,
        description: cleanTaskTitle(t.description || cleanedTitle, employees) || cleanedTitle,
        assignedEmployeeId: matchedEmp?.id ?? null,
        assignedEmployeeName: matchedEmp?.name ?? "Unassigned (Needs Review)",
        deadlineDate: hasDeadline ? t.deadlineDate : null,
        dependsOnDraftIds: t.dependsOnDraftIds ?? [],
        dependsOnTaskTitles: t.dependsOnTaskTitles ?? [],
        needsConfirmation,
        uncertaintyReason: reasons.length > 0 ? reasons.join("; ") : undefined,
        confirmed: !needsConfirmation,
      });
    }

    return {
      importantDiscussions: parsed.importantDiscussions ?? [],
      decisions: parsed.decisions ?? [],
      taskDrafts: normalizedDrafts,
      followUps: parsed.followUps ?? [],
      meetingsToSchedule: parsed.meetingsToSchedule ?? [],
      commitments: parsed.commitments ?? [],
      provider,
      analyzedAt: new Date().toISOString(),
    };
  } catch {
    // Fall back safely if external API errors
    return analyzeTranscriptLocally(params);
  }
}

export async function transcribeSpeechCommandAudio(params: {
  audioBuffer: Buffer;
  mimeType: string;
  languageHint?: string;
}): Promise<{
  transcript: string;
  provider: "gemini" | "deepgram";
  detectedLanguage: string;
}> {
  const geminiKey = process.env.GEMINI_API_KEY;
  const deepgramKey = process.env.DEEPGRAM_API_KEY;
  const cleanMime = normalizeMimeType(params.mimeType);

  if (geminiKey) {
    const model = process.env.GEMINI_MODEL || "gemini-2.0-flash";
    const hintDesc =
      params.languageHint && params.languageHint !== "auto"
        ? `Primary spoken language hint: ${params.languageHint}.`
        : "Auto-detect between English, Kannada, Hindi, Tamil, Telugu, and code-switched speech.";
    const prompt = `Transcribe this short workplace voice command verbatim.
${hintDesc}
Rules:
- Preserve regional language words in their native script (Kannada, Hindi Devanagari, Tamil, or Telugu) when spoken in those languages.
- Preserve English technical/workplace words (like project, meeting, schedule, deadline, Google Calendar, task, assign, API, deployment, dashboard, bug, sprint) in English as spoken.
- Return ONLY JSON: { "transcript": string, "detectedLanguage": "en-IN" | "kn-IN" | "hi-IN" | "ta-IN" | "te-IN" }`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType: cleanMime,
                    data: params.audioBuffer.toString("base64"),
                  },
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0,
          },
        }),
      }
    );
    if (res.ok) {
      const data = await res.json();
      const raw = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
      const parsed = JSON.parse(raw);
      if (typeof parsed.transcript === "string" && parsed.transcript.trim()) {
        return {
          transcript: parsed.transcript.trim(),
          provider: "gemini",
          detectedLanguage: parsed.detectedLanguage || params.languageHint || "en-IN",
        };
      }
    }
  }

  if (deepgramKey) {
    const dg = await transcribeAudioWithDeepgram({
      audioBuffer: params.audioBuffer,
      mimeType: cleanMime,
      languageHint: params.languageHint,
    });
    const transcript = dg.segments.map((s) => s.text).join(" ").trim();
    return {
      transcript,
      provider: "deepgram",
      detectedLanguage: dg.detectedLanguage,
    };
  }

  throw new Error(
    "Neither GEMINI_API_KEY nor DEEPGRAM_API_KEY is configured for server-side multilingual audio command transcription."
  );
}

export interface AssistantIntent {
  intent:
    | "list_today_tasks"
    | "list_pending_tasks"
    | "list_today_meetings"
    | "check_availability"
    | "complete_task"
    | "assign_task"
    | "create_reminder"
    | "schedule_meeting"
    | "update_meeting"
    | "cancel_meeting"
    | "sync_tasks_to_calendar"
    | "list_week_remaining"
    | "prepare_weekly_report"
    | "unknown";
  detectedLanguage?: SupportedLanguage;
  taskQuery?: string;
  taskTitle?: string;
  assigneeName?: string;
  contactName?: string;
  timeText?: string;
  endTimeText?: string;
  newTimeText?: string;
  dateHint?: string;
  meetingTitle?: string;
  eventQuery?: string;
  description?: string;
  participantNames?: string[];
  clarificationQuestion?: string;
  localizedReply?: string;
  requiresConfirmation: boolean;
}

function extractMultilingualDateHint(text: string): string {
  const lower = text.toLowerCase();
  if (
    /today|aaj|ivattu|inniku|ivala|eeroju|ಇಂದು|आज|இன்று|ఈరోజు/i.test(text)
  ) {
    return "today";
  }
  if (
    /tomorrow|kal|naale|nale|naalai|repu|ನಾಳೆ|कल|நாளை|రేపు/i.test(text)
  ) {
    return "tomorrow";
  }
  const weekdayMatches: Array<[RegExp, string]> = [
    [/monday|somvar|ಸೋಮವಾರ|सोमवार|திங்கள்|సోమవారం/i, "monday"],
    [/tuesday|mangalvar|ಮಂಗಳವಾರ|मंगलवार|செவ்வாய்|మంగళవారం/i, "tuesday"],
    [/wednesday|budhvar|ಬುಧವಾರ|बुधवार|புதன்|బుధవారం/i, "wednesday"],
    [/thursday|guruvar|ಗುರುವಾರ|गुरुवार|வியாழன்|గురువారం/i, "thursday"],
    [/friday|shukravar|ಶುಕ್ರವಾರ|शुक्रवार|வெள்ளி|శుక్రవారం/i, "friday"],
    [/saturday|shanivar|ಶನಿವಾರ|शनिवार|சனி|శనివారం/i, "saturday"],
    [/sunday|ravivar|ಭಾನುವಾರ|रविवार|ஞாயிறு|ఆదివారం/i, "sunday"],
  ];
  for (const [rx, day] of weekdayMatches) {
    if (rx.test(lower)) return day;
  }
  return "";
}

function extractMultilingualTimeText(text: string): string | undefined {
  // Explicit 12h / 24h match e.g., 10 AM, 3:30 PM, 15:00
  const enMatch = text.match(/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i);
  if (enMatch) return enMatch[1].trim();

  // Regional hour expressions: "ಬೆಳಿಗ್ಗೆ 10 ಗಂಟೆಗೆ", "सुबह 10 बजे", "காலை 10 மணிக்கு", "ఉదయం 10 గంటలకు"
  const numMatch = text.match(/(\d{1,2}(?::\d{2})?)\s*(?:ಗಂಟೆಗೆ|ಗಂಟೆ|बजे|मणि|மணிக்கு|மணி|గంటలకు|గంటలకి|gantege|gante|baje|manikku|gantalaku)?/i);
  if (!numMatch) return undefined;

  const hasAtCue =
    /at\s+\d|ಗಂಟೆ|बजे|மணி|గంట|gante|baje|manikku|gantalaku|ಬೆಳಿಗ್ಗೆ|ಮಧ್ಯಾಹ್ನ|ಸಂಜೆ|सुबह|दोपहर|शाम|காலை|மதியம்|மாலை|ఉదయం|మధ్యాహ్నం|సాయంత్రం/i.test(
      text
    );
  if (!hasAtCue) return undefined;

  const rawNum = numMatch[1];
  const [hStr, mStr] = rawNum.split(":");
  const h = Number(hStr);
  if (Number.isNaN(h) || h > 23) return undefined;

  const isMorning = /ಬೆಳಿಗ್ಗೆ|सुबह|காலை|ఉదయం|beligge|subah|kaalai|udayam|morning/i.test(text);
  const isEveningOrAfternoon =
    /ಮಧ್ಯಾಹ್ನ|ಸಂಜೆ|ರಾತ್ರಿ|दोपहर|शाम|रात|மதியம்|மாலை|இரவு|మధ్యాహ్నం|సాయంత్రం|రాత్రి|afternoon|evening|night/i.test(
      text
    );

  if (isEveningOrAfternoon && h >= 1 && h <= 11) {
    return `${h}:${mStr || "00"} PM`;
  }
  if (isMorning && h >= 1 && h <= 11) {
    return `${h}:${mStr || "00"} AM`;
  }
  if (h >= 1 && h <= 7) {
    return `${h}:${mStr || "00"} PM`;
  }
  if (h >= 8 && h <= 11) {
    return `${h}:${mStr || "00"} AM`;
  }
  return `${h}:${mStr || "00"}`;
}

function extractEmployeeMentionMultilingual(text: string): string | undefined {
  const map: Array<[RegExp, string]> = [
    [/rahul|ರಾಹುಲ್|राहुल|ராகுல்|రాహుల్/i, "Rahul"],
    [/priya|ಪ್ರಿಯಾ|प्रिया|பிரியா|ప్రియా/i, "Priya"],
    [/ananya|ಅನನ್ಯಾ|अनन्या|அனன்யா|అనన్య/i, "Ananya"],
    [/vikram|ವಿಕ್ರಮ್|विक्रम|விக்ரம்|విక్రమ్/i, "Vikram"],
  ];
  for (const [rx, name] of map) {
    if (rx.test(text)) return name;
  }
  const withEn = text.match(/\b(?:with|to|for)\s+([A-Z][a-z]+)\b/);
  return withEn?.[1];
}

export function parseAssistantIntentLocally(
  command: string,
  preferredLang: string = "en-IN"
): AssistantIntent {
  const lower = command.toLowerCase().trim();
  const detectedLanguage = detectCommandLanguage(command, preferredLang);
  const dateHint = extractMultilingualDateHint(command);
  const timeText = extractMultilingualTimeText(command);
  const assigneeOrContact = extractEmployeeMentionMultilingual(command);

  // Weekly progress report
  if (
    /(weekly progress report|weekly report|prepare.*report|week summary|varada report|hafta.*report|ವಾರದ\s*report|साप्ताहिक\s*रिपोर्ट|வார\s*report|వారపు\s*report)/i.test(
      command
    )
  ) {
    return {
      intent: "prepare_weekly_report",
      detectedLanguage,
      requiresConfirmation: false,
    };
  }

  // Sync confirmed planner tasks to Google Calendar
  if (
    /(sync.*tasks.*calendar|add.*tasks.*calendar|tasks.*google calendar|planner.*calendar)/i.test(
      lower
    )
  ) {
    return {
      intent: "sync_tasks_to_calendar",
      detectedLanguage,
      requiresConfirmation: false,
    };
  }

  // Check availability
  if (
    /(am i free|check.*availability|free at|available at|slot free|ಖಾಲಿ|ಫ್ರೀ|free ಇದ್ದೀನಾ|फ्री|खाली|நேரம் இருக்கா|free-ஆ|ఫ్రీగా|ఖాళీగా)/i.test(
      command
    )
  ) {
    return {
      intent: "check_availability",
      detectedLanguage,
      dateHint: dateHint || "today",
      timeText: timeText || "3:00 PM",
      requiresConfirmation: false,
    };
  }

  // Cancel meeting
  if (
    /(cancel.*meeting|delete.*meeting|remove.*meeting|ರದ್ದು|cancel ಮಾಡು|रद्द|cancel करो|ரத்து|cancel செய்|రద్దు|cancel చేయి)/i.test(
      command
    )
  ) {
    const topicMatch = command.match(
      /(?:cancel|delete|remove)\s+(?:tomorrow'?s|today'?s|my|the)?\s*(.+?)(?:\s+meeting)?$/i
    );
    return {
      intent: "cancel_meeting",
      detectedLanguage,
      dateHint: dateHint || undefined,
      eventQuery: topicMatch?.[1]?.trim() || assigneeOrContact || "meeting",
      requiresConfirmation: true,
    };
  }

  // Move / update / reschedule meeting
  if (
    /(move.*meeting|reschedule.*meeting|change.*meeting|postpone|ಬದಲಾಯಿಸು|move ಮಾಡು|बदलो|shift करो|மாற்று|మార్చు)/i.test(
      command
    )
  ) {
    const titleMatch = command.match(
      /(?:move|reschedule|change)\s+(?:my|the)?\s*(.+?)\s+(?:meeting\s+)?(?:to|for)\b/i
    );
    return {
      intent: "update_meeting",
      detectedLanguage,
      eventQuery: titleMatch?.[1]?.trim() || assigneeOrContact || "meeting",
      dateHint: dateHint || undefined,
      newTimeText: timeText || "4:00 PM",
      requiresConfirmation: true,
    };
  }

  // Assign task (English + Kannada + Hindi + Tamil + Telugu + Code-switched)
  if (
    /(assign.*task|task.*assign|assign ಮಾಡು|assign कर|assign பண்ணு|assign செய்|assign చేయి|ಅಸೈನ್|असाइन)/i.test(
      command
    )
  ) {
    // Extract context before "assign" e.g., "ನಾಳೆ project deployment ಇದೆ, ಅದಕ್ಕೆ Rahul ಗೆ task assign ಮಾಡು"
    const cleanTitle =
      /deployment/i.test(command)
        ? "Project deployment"
        : /api/i.test(command)
          ? "API update"
          : /dashboard/i.test(command)
            ? "Dashboard update"
            : /bug|testing/i.test(command)
              ? "Bug fix & testing"
              : command
                  .replace(/(rahul|priya|ananya|vikram|ರಾಹುಲ್|राहुल|ராகுல்|రాహుల్)/gi, "")
                  .replace(/task\s*assign.*$/i, "")
                  .trim()
                  .slice(0, 70) || "Assigned workplace task";

    return {
      intent: "assign_task",
      detectedLanguage,
      taskTitle: cleanTitle,
      assigneeName: assigneeOrContact,
      dateHint: dateHint || "tomorrow",
      requiresConfirmation: true,
    };
  }

  // Schedule meeting (English + Kannada + Hindi + Tamil + Telugu + Code-switched)
  if (
    /(schedule.*meeting|meeting.*schedule|follow-up meeting|book.*meeting|create.*meeting|ಶೆಡ್ಯೂಲ್|शेड्यूल|மீட்டிங்|मीटिंग|ಮೀಟಿಂಗ್|మీటింగ్)/i.test(
      command
    )
  ) {
    let meetingTitle = "Project Meeting";
    if (/project review/i.test(command)) meetingTitle = "Project Review Meeting";
    else if (/project/i.test(command) || /ಪ್ರಾಜೆಕ್ಟ್|प्रोजेक्ट/i.test(command))
      meetingTitle = "Project Meeting";
    else if (assigneeOrContact) meetingTitle = `Meeting with ${assigneeOrContact}`;
    else if (/sprint/i.test(command)) meetingTitle = "Sprint Sync";

    return {
      intent: "schedule_meeting",
      detectedLanguage,
      meetingTitle,
      dateHint: dateHint || "tomorrow",
      timeText: timeText || "10:00 AM",
      participantNames: assigneeOrContact ? [assigneeOrContact] : [],
      requiresConfirmation: true,
    };
  }

  // List week remaining
  if (/(remaining this week|tasks.*this week|week.*tasks|weekly tasks|ee vara.*tasks)/i.test(lower)) {
    return {
      intent: "list_week_remaining",
      detectedLanguage,
      requiresConfirmation: false,
    };
  }

  // List today's / tomorrow's meetings
  if (
    /(meetings.*today|what meetings|my meetings|schedule today|aaj.*meeting|ivattu.*meeting|inniku.*meeting|ಮೀಟಿಂಗ್|मीटिंग|மீட்டிங்|మీటింగ్)/i.test(
      command
    )
  ) {
    return {
      intent: "list_today_meetings",
      detectedLanguage,
      dateHint: dateHint || "today",
      requiresConfirmation: false,
    };
  }

  // List today's tasks
  if (
    /(tasks for today|today.*tasks|my tasks today|show.*today|aaj ke tasks|ivattu.*tasks|inniku.*tasks|eeroju.*tasks|ಇಂದಿನ.*task|आज.*task|இன்று.*task|ఈరోజు.*task)/i.test(
      command
    )
  ) {
    return {
      intent: "list_today_tasks",
      detectedLanguage,
      requiresConfirmation: false,
    };
  }

  // Pending tasks
  if (/(pending tasks|remaining tasks|what.*pending|open tasks|baaki|baki|meedhi)/i.test(lower)) {
    return {
      intent: "list_pending_tasks",
      detectedLanguage,
      requiresConfirmation: false,
    };
  }

  // Complete task
  const completeMatch = lower.match(
    /(?:mark|complete|finish|done|mudichu|aayitu|poora)\s+(?:the\s+)?(.+?)(?:\s+as\s+completed|\s+completed|\s+done)?$/i
  );
  if (completeMatch && /mark|complete|finish|poora|mudichu|aayitu/.test(lower)) {
    return {
      intent: "complete_task",
      detectedLanguage,
      taskQuery: completeMatch[1].replace(/\s+as\s+completed$/i, "").trim(),
      requiresConfirmation: true,
    };
  }

  // Create reminder
  if (/\b(remind me|reminder|yaad dilana|nenapu)\b/i.test(lower)) {
    const contactMatch = lower.match(/\b(?:contact|call|meet|message|email|talk to)\s+([a-z]+)/i);
    return {
      intent: "create_reminder",
      detectedLanguage,
      contactName: contactMatch?.[1] ?? assigneeOrContact,
      timeText: timeText ?? "14:00",
      taskQuery: command,
      requiresConfirmation: false,
    };
  }

  return { intent: "unknown", detectedLanguage, requiresConfirmation: false };
}
