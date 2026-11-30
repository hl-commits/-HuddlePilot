export type EmployeeRole = "employee" | "team_lead" | "manager";

export type SupportedLanguage = "en-IN" | "kn-IN" | "hi-IN" | "ta-IN" | "te-IN";

export type TaskPriority = "urgent" | "high" | "medium" | "low";

export type TaskStatus = "pending" | "in_progress" | "completed";

export type ReminderType =
  | "end_of_day"
  | "upcoming_meeting"
  | "deadline_upcoming"
  | "overdue_task"
  | "follow_up"
  | "next_action"
  | "friday_morning"
  | "friday_closing"
  | "custom_voice"
  | "motivational";

export type ReminderStatus = "pending" | "delivered" | "snoozed" | "dismissed";

export interface Employee {
  id: string;
  name: string;
  email: string;
  role: EmployeeRole;
  jobTitle: string;
  speakerAliases: string[];
  avatarInitials: string;
  authUserId?: string | null;
}

export interface EmployeeSettings {
  employeeId: string;
  workdayStart: string; // HH:mm
  workdayEnd: string; // HH:mm
  workingDays: number[]; // 1=Mon .. 5=Fri, 6=Sat, 0=Sun
  timezone: string; // Default: Asia/Kolkata
  preferredLanguage: SupportedLanguage;
  spokenRemindersEnabled: boolean;
  reminderVolume: number; // 0..1
  meetingReminderAdvanceMinutes: number; // 15, 30, etc.
  motivationalMessagesEnabled: boolean;
  browserNotificationsEnabled: boolean;
}

export interface TranscriptSegment {
  id: string;
  speakerLabel: string;
  startSec: number;
  endSec: number;
  text: string;
  language?: string;
}

export interface ExtractedTaskDraft {
  draftId: string;
  title: string;
  description: string;
  assignedEmployeeId: string | null;
  assignedEmployeeName: string;
  deadlineDate: string | null; // YYYY-MM-DD
  deadlineTime: string | null; // HH:mm
  priority: TaskPriority;
  estimatedMinutes: number;
  dependsOnDraftIds: string[];
  dependsOnTaskTitles: string[];
  followUpPrompt?: string;
  followUpWithEmployeeId?: string | null;
  needsConfirmation: boolean;
  uncertaintyReason?: string;
  confirmed: boolean;
}

export interface ExtractedFollowUpDraft {
  draftId: string;
  description: string;
  ownerEmployeeId: string | null;
  ownerEmployeeName: string;
  withEmployeeId: string | null;
  withEmployeeName: string;
  prerequisiteTaskDraftId: string | null;
  prerequisiteTaskTitle: string | null;
  needsConfirmation: boolean;
}

export interface ExtractedMeetingSuggestion {
  title: string;
  participants: string[];
  suggestedDate: string | null;
  suggestedTime: string | null;
  reason: string;
}

export interface MeetingAnalysis {
  importantDiscussions: string[];
  decisions: string[];
  taskDrafts: ExtractedTaskDraft[];
  followUps: ExtractedFollowUpDraft[];
  meetingsToSchedule: ExtractedMeetingSuggestion[];
  commitments: {
    description: string;
    ownerEmployeeName: string;
    dueLabel: string;
  }[];
  provider: "openai" | "gemini" | "demo_local";
  analyzedAt: string;
}

export type MeetingRecordingMode = "offline_mic" | "online_tab";

export type MeetingPlatform =
  | "in_person"
  | "google_meet"
  | "microsoft_teams"
  | "zoom"
  | "upload"
  | "demo";

export interface Meeting {
  id: string;
  title: string;
  organizerEmployeeId: string;
  recordedAt: string; // ISO
  durationSeconds: number;
  consentObtained: boolean;
  sourceMode: "live_recording" | "uploaded_audio" | "demo_sample";
  recordingMode?: MeetingRecordingMode;
  meetingPlatform?: MeetingPlatform;
  includedMicInOnline?: boolean;
  languageMode: string;
  transcriptProvider: "deepgram" | "browser_speech" | "demo_sample" | "manual";
  transcriptSegments: TranscriptSegment[];
  speakerMappings: Record<string, string>; // speakerLabel -> employeeId
  analysis: MeetingAnalysis | null;
  status: "recorded" | "transcribed" | "analyzed" | "confirmed";
}

export interface Task {
  id: string;
  title: string;
  description: string;
  assignedEmployeeId: string;
  createdByEmployeeId: string;
  sourceMeetingId: string | null;
  sourceMeetingTitle?: string | null;
  deadlineDate: string; // YYYY-MM-DD
  deadlineTime: string; // HH:mm
  priority: TaskPriority;
  estimatedMinutes: number;
  status: TaskStatus;
  dependsOnTaskIds: string[];
  scheduledDate?: string | null; // manual override date YYYY-MM-DD
  scheduledStartTime?: string | null; // manual override HH:mm
  manualOverride?: boolean;
  completedAt?: string | null;
  createdAt: string;
}

export interface FollowUp {
  id: string;
  description: string;
  ownerEmployeeId: string;
  withEmployeeId: string | null;
  withEmployeeName: string;
  prerequisiteTaskId: string | null;
  sourceMeetingId: string | null;
  status: "pending" | "completed";
  outcomeNote?: string | null;
  completedAt?: string | null;
  createdAt: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  description?: string;
  startAt: string; // ISO
  endAt: string; // ISO
  timeZone?: string;
  attendeeEmployeeIds: string[];
  attendeeNames: string[];
  location?: string;
  source: "local" | "google_calendar";
  googleEventId?: string | null;
  htmlLink?: string | null;
  relatedTaskId?: string | null;
  idempotencyKey?: string | null;
  createdByEmployeeId: string;
}

export interface ReminderRecord {
  id: string;
  employeeId: string;
  type: ReminderType;
  language?: SupportedLanguage;
  title: string;
  message: string;
  dueAt: string; // ISO
  status: ReminderStatus;
  deliveredAt?: string | null;
  snoozedUntil?: string | null;
  dedupeKey: string;
  relatedTaskId?: string | null;
  relatedFollowUpId?: string | null;
  relatedEventId?: string | null;
  createdAt: string;
}

export interface PlannedBlock {
  id: string;
  kind: "task" | "meeting" | "reminder";
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  title: string;
  subtitle?: string;
  taskId?: string;
  eventId?: string;
  priority?: TaskPriority;
  status?: TaskStatus;
  isOverdue?: boolean;
  blockedByDependency?: boolean;
  dependencyTitles?: string[];
  manualOverride?: boolean;
}

export interface DayPlan {
  date: string; // YYYY-MM-DD
  dayLabel: string; // e.g., "Monday"
  isWorkingDay: boolean;
  totalAvailableMinutes: number;
  totalScheduledTaskMinutes: number;
  totalMeetingMinutes: number;
  isOverloaded: boolean;
  overloadMinutes: number;
  blocks: PlannedBlock[];
}

export interface WeeklyPlanResult {
  employeeId: string;
  weekStartDate: string; // Monday YYYY-MM-DD
  weekEndDate: string; // Friday YYYY-MM-DD
  days: DayPlan[];
  unscheduledTasks: {
    task: Task;
    reason: string;
  }[];
  insufficientTimeWarning: string | null;
  overdueCount: number;
}

export interface WeeklySummaryReport {
  employeeId: string;
  employeeName: string;
  weekStartDate: string;
  weekEndDate: string;
  tasksCompleted: number;
  tasksTotal: number;
  tasksPending: Task[];
  tasksOverdue: Task[];
  followUpsCompleted: number;
  followUpsPending: FollowUp[];
  carriedForwardTasks: Task[];
  summaryText: string;
}

export interface IntegrationStatus {
  mode: "demo" | "supabase";
  supabaseConfigured: boolean;
  deepgramConfigured: boolean;
  llmProvider: "openai" | "gemini" | "demo_local";
  googleWorkspaceConfigured: boolean;
  googleConnected: boolean;
  googleAuthMode: "service_account" | "oauth" | "none";
  googleServiceAccountEmail?: string | null;
  googleCalendarConfigured: boolean;
  googleCalendarConnected: boolean;
  googleAccountEmail?: string | null;
  googleSpreadsheetConfigured: boolean;
  googleDocsConfigured: boolean;
}

export interface DemoStore {
  activeEmployeeId: string;
  simulatedNowIso: string | null;
  employees: Employee[];
  settings: Record<string, EmployeeSettings>;
  meetings: Meeting[];
  tasks: Task[];
  followUps: FollowUp[];
  calendarEvents: CalendarEvent[];
  reminders: ReminderRecord[];
  googleSyncLog: {
    id: string;
    service: "calendar" | "sheets" | "docs";
    action: string;
    status: "success" | "not_connected" | "error";
    detail: string;
    timestamp: string;
  }[];
}
