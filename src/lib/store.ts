import fs from "fs";
import path from "path";
import type {
  DemoStore,
  Employee,
  EmployeeSettings,
  Task,
  FollowUp,
  CalendarEvent,
  ReminderRecord,
  Meeting,
} from "./types";
import { addDaysToDateStr, buildZonedIso, DEFAULT_TIMEZONE, getEffectiveNow, getMondayOfWeek, getZonedParts } from "./date";

const DATA_DIR = path.join(process.cwd(), "data");
const STORE_PATH = path.join(DATA_DIR, "huddlepilot-demo.json");

export function createDefaultSettings(employeeId: string): EmployeeSettings {
  return {
    employeeId,
    workdayStart: "09:00",
    workdayEnd: "17:00",
    workingDays: [1, 2, 3, 4, 5],
    timezone: DEFAULT_TIMEZONE,
    preferredLanguage: "en-IN",
    spokenRemindersEnabled: true,
    reminderVolume: 0.9,
    meetingReminderAdvanceMinutes: 15,
    motivationalMessagesEnabled: true,
    browserNotificationsEnabled: true,
  };
}

export function buildSeedStore(): DemoStore {
  const nowParts = getZonedParts(getEffectiveNow(null), DEFAULT_TIMEZONE);
  const monday = getMondayOfWeek(nowParts.dateStr);
  const tuesday = addDaysToDateStr(monday, 1);
  const wednesday = addDaysToDateStr(monday, 2);
  const thursday = addDaysToDateStr(monday, 3);
  const friday = addDaysToDateStr(monday, 4);

  const employees: Employee[] = [
    {
      id: "emp-rahul",
      name: "Rahul Sharma",
      email: "rahul@huddlepilot.demo",
      role: "employee",
      jobTitle: "Backend Engineer",
      speakerAliases: ["Rahul", "Speaker 1"],
      avatarInitials: "RS",
    },
    {
      id: "emp-priya",
      name: "Priya Nair",
      email: "priya@huddlepilot.demo",
      role: "employee",
      jobTitle: "UI/UX Designer",
      speakerAliases: ["Priya", "Speaker 2"],
      avatarInitials: "PN",
    },
    {
      id: "emp-ananya",
      name: "Ananya Rao",
      email: "ananya@huddlepilot.demo",
      role: "team_lead",
      jobTitle: "Engineering Team Lead",
      speakerAliases: ["Ananya", "Team Lead", "Speaker 0"],
      avatarInitials: "AR",
    },
    {
      id: "emp-hr",
      name: "Vikram Menon",
      email: "hr@huddlepilot.demo",
      role: "manager",
      jobTitle: "HR & Operations Lead",
      speakerAliases: ["Vikram", "HR", "Speaker 3"],
      avatarInitials: "VM",
    },
  ];

  const settings: Record<string, EmployeeSettings> = {};
  for (const emp of employees) {
    settings[emp.id] = createDefaultSettings(emp.id);
  }

  const tasks: Task[] = [
    {
      id: "task-1",
      title: "Prepare UI designs for Sprint Portal",
      description: "Complete Figma wireframes and component specs by Tuesday and share with Rahul.",
      assignedEmployeeId: "emp-priya",
      createdByEmployeeId: "emp-ananya",
      sourceMeetingId: "mtg-seed-1",
      sourceMeetingTitle: "Sprint Kickoff & API Alignment",
      deadlineDate: tuesday,
      deadlineTime: "15:00",
      priority: "urgent",
      estimatedMinutes: 120,
      status: "completed",
      dependsOnTaskIds: [],
      completedAt: buildZonedIso(tuesday, "14:30", DEFAULT_TIMEZONE),
      createdAt: buildZonedIso(monday, "09:30", DEFAULT_TIMEZONE),
    },
    {
      id: "task-2",
      title: "Discuss API response format with HR & Priya",
      description: "Confirm JSON payload schema and employee status fields before finalizing backend integration.",
      assignedEmployeeId: "emp-rahul",
      createdByEmployeeId: "emp-ananya",
      sourceMeetingId: "mtg-seed-1",
      sourceMeetingTitle: "Sprint Kickoff & API Alignment",
      deadlineDate: tuesday,
      deadlineTime: "17:00",
      priority: "high",
      estimatedMinutes: 60,
      status: "pending",
      dependsOnTaskIds: [],
      createdAt: buildZonedIso(monday, "09:30", DEFAULT_TIMEZONE),
    },
    {
      id: "task-3",
      title: "Complete backend API integration",
      description: "Implement REST endpoints and authentication middleware after UI specs and API format confirmation.",
      assignedEmployeeId: "emp-rahul",
      createdByEmployeeId: "emp-ananya",
      sourceMeetingId: "mtg-seed-1",
      sourceMeetingTitle: "Sprint Kickoff & API Alignment",
      deadlineDate: wednesday,
      deadlineTime: "17:00",
      priority: "urgent",
      estimatedMinutes: 150,
      status: "pending",
      dependsOnTaskIds: ["task-1", "task-2"],
      createdAt: buildZonedIso(monday, "09:30", DEFAULT_TIMEZONE),
    },
    {
      id: "task-4",
      title: "Run end-to-end API & UI integration tests",
      description: "Verify edge cases, multilingual payloads, and error responses before release.",
      assignedEmployeeId: "emp-rahul",
      createdByEmployeeId: "emp-ananya",
      sourceMeetingId: "mtg-seed-1",
      sourceMeetingTitle: "Sprint Kickoff & API Alignment",
      deadlineDate: thursday,
      deadlineTime: "16:00",
      priority: "medium",
      estimatedMinutes: 90,
      status: "pending",
      dependsOnTaskIds: ["task-3"],
      createdAt: buildZonedIso(monday, "09:30", DEFAULT_TIMEZONE),
    },
    {
      id: "task-5",
      title: "Review final integrated interface",
      description: "Check responsive spacing and accessibility across desktop and mobile.",
      assignedEmployeeId: "emp-priya",
      createdByEmployeeId: "emp-ananya",
      sourceMeetingId: "mtg-seed-1",
      sourceMeetingTitle: "Sprint Kickoff & API Alignment",
      deadlineDate: thursday,
      deadlineTime: "17:00",
      priority: "medium",
      estimatedMinutes: 60,
      status: "pending",
      dependsOnTaskIds: ["task-3"],
      createdAt: buildZonedIso(monday, "09:30", DEFAULT_TIMEZONE),
    },
    {
      id: "task-6",
      title: "Finalize API documentation & weekly summary",
      description: "Document endpoints and submit Friday weekly progress report to team lead.",
      assignedEmployeeId: "emp-rahul",
      createdByEmployeeId: "emp-ananya",
      sourceMeetingId: "mtg-seed-1",
      sourceMeetingTitle: "Sprint Kickoff & API Alignment",
      deadlineDate: friday,
      deadlineTime: "16:30",
      priority: "medium",
      estimatedMinutes: 60,
      status: "pending",
      dependsOnTaskIds: ["task-4"],
      createdAt: buildZonedIso(monday, "09:30", DEFAULT_TIMEZONE),
    },
  ];

  const followUps: FollowUp[] = [
    {
      id: "fu-1",
      description: "Discuss the API response format with Priya & HR before continuing with final integration",
      ownerEmployeeId: "emp-rahul",
      withEmployeeId: "emp-priya",
      withEmployeeName: "Priya Nair & HR",
      prerequisiteTaskId: "task-2",
      sourceMeetingId: "mtg-seed-1",
      status: "pending",
      createdAt: buildZonedIso(monday, "09:30", DEFAULT_TIMEZONE),
    },
  ];

  const calendarEvents: CalendarEvent[] = [
    {
      id: "evt-1",
      title: "HR API Requirements Sync",
      startAt: buildZonedIso(tuesday, "15:00", DEFAULT_TIMEZONE),
      endAt: buildZonedIso(tuesday, "15:45", DEFAULT_TIMEZONE),
      attendeeEmployeeIds: ["emp-rahul", "emp-priya", "emp-hr"],
      attendeeNames: ["Rahul Sharma", "Priya Nair", "Vikram Menon (HR)"],
      location: "Google Meet",
      source: "local",
      createdByEmployeeId: "emp-ananya",
    },
    {
      id: "evt-2",
      title: "Sprint Mid-Week Checkpoint",
      startAt: buildZonedIso(wednesday, "11:00", DEFAULT_TIMEZONE),
      endAt: buildZonedIso(wednesday, "11:30", DEFAULT_TIMEZONE),
      attendeeEmployeeIds: ["emp-rahul", "emp-priya", "emp-ananya"],
      attendeeNames: ["Rahul Sharma", "Priya Nair", "Ananya Rao"],
      location: "Room B / Meet",
      source: "local",
      createdByEmployeeId: "emp-ananya",
    },
  ];

  const meetings: Meeting[] = [
    {
      id: "mtg-seed-1",
      title: "Sprint Kickoff & API Alignment",
      organizerEmployeeId: "emp-ananya",
      recordedAt: buildZonedIso(monday, "09:00", DEFAULT_TIMEZONE),
      durationSeconds: 185,
      consentObtained: true,
      sourceMode: "demo_sample",
      languageMode: "en-IN + kn-IN",
      transcriptProvider: "demo_sample",
      transcriptSegments: [
        {
          id: "seg-1",
          speakerLabel: "Speaker 0",
          startSec: 0,
          endSec: 9,
          text: "Rahul, complete the backend API integration by Wednesday.",
          language: "en-IN",
        },
        {
          id: "seg-2",
          speakerLabel: "Speaker 1",
          startSec: 10,
          endSec: 15,
          text: "Okay, I will finish it by Wednesday.",
          language: "en-IN",
        },
        {
          id: "seg-3",
          speakerLabel: "Speaker 0",
          startSec: 16,
          endSec: 25,
          text: "Priya, prepare the UI designs by Tuesday and share them with Rahul.",
          language: "en-IN",
        },
        {
          id: "seg-4",
          speakerLabel: "Speaker 1",
          startSec: 26,
          endSec: 34,
          text: "Once Priya shares the designs, I will continue with the integration.",
          language: "en-IN",
        },
        {
          id: "seg-5",
          speakerLabel: "Speaker 0",
          startSec: 35,
          endSec: 46,
          text: "Before finalizing the integration, discuss the API response format with HR and confirm the requirements.",
          language: "en-IN",
        },
      ],
      speakerMappings: {
        "Speaker 0": "emp-ananya",
        "Speaker 1": "emp-rahul",
        "Speaker 2": "emp-priya",
      },
      analysis: {
        importantDiscussions: [
          "Backend API integration depends on Priya's UI designs and HR response format confirmation.",
          "Wednesday target set for backend integration; Tuesday target set for UI designs.",
        ],
        decisions: [
          "Priya will deliver UI designs by Tuesday.",
          "Rahul will confirm API response format with HR before finalizing integration on Wednesday.",
        ],
        taskDrafts: [],
        followUps: [],
        meetingsToSchedule: [
          {
            title: "HR API Requirements Sync",
            participants: ["Rahul Sharma", "Priya Nair", "Vikram Menon"],
            suggestedDate: tuesday,
            suggestedTime: "15:00",
            reason: "Confirm API response format before integration",
          },
        ],
        commitments: [
          {
            description: "Confirm API response format with HR and Priya before finalizing integration",
            ownerEmployeeName: "Rahul Sharma",
            dueLabel: "Tuesday",
          },
        ],
        provider: "demo_local",
        analyzedAt: buildZonedIso(monday, "09:10", DEFAULT_TIMEZONE),
      },
      status: "confirmed",
    },
  ];

  const reminders: ReminderRecord[] = [
    {
      id: "rem-seed-1",
      employeeId: "emp-rahul",
      type: "upcoming_meeting",
      title: "Upcoming Meeting: HR API Requirements Sync",
      message: "Reminder: You have a meeting with Priya and the HR team at 3:00 PM on Tuesday. Please be ready.",
      dueAt: buildZonedIso(tuesday, "14:45", DEFAULT_TIMEZONE),
      status: "pending",
      dedupeKey: `upcoming-evt-1-${tuesday}`,
      relatedEventId: "evt-1",
      createdAt: buildZonedIso(monday, "09:30", DEFAULT_TIMEZONE),
    },
  ];

  return {
    activeEmployeeId: "emp-rahul",
    simulatedNowIso: buildZonedIso(tuesday, "09:15", DEFAULT_TIMEZONE),
    employees,
    settings,
    meetings,
    tasks,
    followUps,
    calendarEvents,
    reminders,
    googleSyncLog: [],
  };
}

function ensureStoreFile(): DemoStore {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const seed = buildSeedStore();
    fs.writeFileSync(STORE_PATH, JSON.stringify(seed, null, 2), "utf8");
    return seed;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, "utf8");
    return JSON.parse(raw) as DemoStore;
  } catch {
    const seed = buildSeedStore();
    fs.writeFileSync(STORE_PATH, JSON.stringify(seed, null, 2), "utf8");
    return seed;
  }
}

export function readStore(): DemoStore {
  return ensureStoreFile();
}

export function writeStore(store: DemoStore): DemoStore {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), "utf8");
  return store;
}

export function resetDemoStore(): DemoStore {
  const seed = buildSeedStore();
  return writeStore(seed);
}

export function mutateStore<T>(fn: (store: DemoStore) => T): T {
  const store = readStore();
  const result = fn(store);
  writeStore(store);
  return result;
}

/**
 * Delete a recorded meeting (its transcript, AI analysis, and unconfirmed drafts)
 * while preserving all already-confirmed tasks in My Tasks and My Planner.
 */
export function deleteMeetingFromStore(store: DemoStore, meetingId: string): boolean {
  const idx = store.meetings.findIndex((m) => m.id === meetingId);
  if (idx === -1) return false;
  store.meetings.splice(idx, 1);
  return true;
}
