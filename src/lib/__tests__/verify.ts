import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import {
  resolveServiceAccountCredentials,
  GOOGLE_SERVICE_ACCOUNT_SCOPES,
} from "../google";
import {
  addDaysToDateStr,
  buildZonedIso,
  DEFAULT_TIMEZONE,
  getMondayOfWeek,
  getZonedParts,
} from "../date";
import {
  analyzeTranscriptLocally,
  DEMO_MEETING_SAMPLES,
  parseAssistantIntentLocally,
} from "../intelligence";
import { generateDailyPlan, generateWeeklyPlan } from "../planner";
import {
  buildTaskCompletionReminders,
  buildWeeklySummaryReport,
  evaluateDueReminders,
} from "../reminders";
import { buildSeedStore, deleteMeetingFromStore } from "../store";
import {
  acquireOfflineMicrophoneSession,
  acquireOnlineTabSession,
  CaptureError,
  MAX_MEETING_AUDIO_BYTES,
  ONLINE_PLATFORM_GUIDES,
  validateAudioPayload,
  type AudioContextLike,
  type MediaStreamLike,
  type TrackLike,
} from "../meetingRecorder";

function makeMockTrack(kind: "audio" | "video"): TrackLike & { stopped: boolean } {
  const track = {
    kind,
    stopped: false,
    onended: null as (() => void) | null,
    stop() {
      track.stopped = true;
    },
  };
  return track;
}

function makeMockStream(tracks: TrackLike[]): MediaStreamLike {
  return {
    getAudioTracks: () => tracks.filter((t) => t.kind === "audio"),
    getVideoTracks: () => tracks.filter((t) => t.kind === "video"),
    getTracks: () => tracks,
  };
}

async function run() {
  const store = buildSeedStore();
  const rahul = store.employees.find((e) => e.id === "emp-rahul")!;
  const settings = store.settings[rahul.id];
  const monday = getMondayOfWeek(getZonedParts(new Date(), DEFAULT_TIMEZONE).dateStr);
  const tuesday = addDaysToDateStr(monday, 1);
  const friday = addDaysToDateStr(monday, 4);

  // 1. Test English meeting analysis (distinguishing team lead vs Rahul & Priya + dependencies)
  const enSample = DEMO_MEETING_SAMPLES[0];
  const enAnalysis = analyzeTranscriptLocally({
    segments: enSample.segments,
    speakerMappings: enSample.suggestedMappings,
    employees: store.employees,
    baseDateStr: monday,
  });

  const rahulIntegration = enAnalysis.taskDrafts.find(
    (d) => d.assignedEmployeeId === "emp-rahul" && /backend api integration/i.test(d.title)
  );
  const priyaDesign = enAnalysis.taskDrafts.find(
    (d) => d.assignedEmployeeId === "emp-priya" && /ui designs/i.test(d.title)
  );
  assert.ok(rahulIntegration, "Rahul should own backend API integration");
  assert.ok(priyaDesign, "Priya should own UI designs");
  assert.notEqual(
    rahulIntegration.assignedEmployeeId,
    "emp-ananya",
    "Must not assign task to meeting organizer Ananya"
  );
  assert.ok(
    rahulIntegration.dependsOnDraftIds.includes(priyaDesign.draftId),
    "Rahul's integration task must depend on Priya's UI designs"
  );
  assert.ok(enAnalysis.followUps.length >= 1, "HR API format follow-up should be extracted");

  // 2. Test Kannada-English (Kanglish) & Hindi-English (Hinglish) extraction + uncertainty detection
  const knAnalysis = analyzeTranscriptLocally({
    segments: DEMO_MEETING_SAMPLES[1].segments,
    speakerMappings: DEMO_MEETING_SAMPLES[1].suggestedMappings,
    employees: store.employees,
    baseDateStr: monday,
  });
  assert.ok(knAnalysis.taskDrafts.length >= 2, "Kanglish sample should extract tasks");

  const hiAnalysis = analyzeTranscriptLocally({
    segments: DEMO_MEETING_SAMPLES[2].segments,
    speakerMappings: DEMO_MEETING_SAMPLES[2].suggestedMappings,
    employees: store.employees,
    baseDateStr: monday,
  });
  assert.ok(
    hiAnalysis.taskDrafts.some((d) => d.needsConfirmation),
    "Ambiguous owner/deadline in Hinglish sample must set needsConfirmation=true"
  );

  // 3. Test Weekly & Daily Planner dependency ordering and insufficient-time warning
  const tuesdayNow = new Date(buildZonedIso(tuesday, "09:15", DEFAULT_TIMEZONE));
  const weekly = generateWeeklyPlan({
    employeeId: rahul.id,
    settings,
    tasks: store.tasks,
    followUps: store.followUps,
    calendarEvents: store.calendarEvents,
    now: tuesdayNow,
    weekStartOverride: monday,
  });
  assert.equal(weekly.days.length, 5, "Weekly planner must have Mon-Fri (5 days)");
  const daily = generateDailyPlan({
    employeeId: rahul.id,
    settings,
    tasks: store.tasks,
    followUps: store.followUps,
    calendarEvents: store.calendarEvents,
    now: tuesdayNow,
    targetDate: tuesday,
  });
  assert.ok(
    daily.day.blocks.some((b) => b.kind === "meeting" && b.title.includes("HR")),
    "Daily planner must include calendar meetings"
  );

  // Test insufficient time warning when adding an overloaded 12-hour task due today
  const overloadedWeekly = generateWeeklyPlan({
    employeeId: rahul.id,
    settings,
    tasks: [
      ...store.tasks,
      {
        id: "task-huge",
        title: "Impossible 12-hour migration today",
        description: "",
        assignedEmployeeId: rahul.id,
        createdByEmployeeId: "emp-ananya",
        sourceMeetingId: null,
        deadlineDate: tuesday,
        deadlineTime: "17:00",
        priority: "urgent",
        estimatedMinutes: 720,
        status: "pending",
        dependsOnTaskIds: [],
        createdAt: tuesdayNow.toISOString(),
      },
    ],
    followUps: store.followUps,
    calendarEvents: store.calendarEvents,
    now: tuesdayNow,
    weekStartOverride: monday,
  });
  assert.ok(
    overloadedWeekly.insufficientTimeWarning,
    "Planner must emit insufficientTimeWarning rather than faking impossible schedule"
  );

  // 4. Test Task Completion Follow-Up + Next-Action + Dependency-Unblocking Reminders (C & D)
  const designTask = store.tasks.find((t) => t.id === "task-1")!;
  designTask.status = "completed";
  const prereqTask = store.tasks.find((t) => t.id === "task-2")!;
  prereqTask.status = "completed";
  prereqTask.completedAt = tuesdayNow.toISOString();
  const completionReminders = buildTaskCompletionReminders(store, prereqTask);
  assert.ok(
    completionReminders.some((r) => r.type === "follow_up"),
    "Completing task-2 must trigger pending HR/Priya follow-up reminder"
  );
  assert.ok(
    completionReminders.some((r) => r.type === "next_action"),
    "Completing task-2 must trigger next-action planner reminder"
  );
  assert.ok(
    completionReminders.some((r) => r.title.includes("Dependency Unblocked")),
    "Completing task-2 (with task-1 done) must trigger dependency unblocked reminder for task-3"
  );

  // 5. Test 4:00 PM EOD Reminder & Deduplication (A)
  store.simulatedNowIso = buildZonedIso(tuesday, "16:00", DEFAULT_TIMEZONE);
  const eodEval1 = evaluateDueReminders(store, rahul.id);
  assert.ok(
    eodEval1.newlyCreated.some((r) => r.type === "end_of_day"),
    "4:00 PM must generate end-of-day reminder"
  );
  // Mark delivered and re-evaluate -> should NOT create duplicate
  for (const r of eodEval1.dueNow) {
    r.status = "delivered";
    r.deliveredAt = store.simulatedNowIso;
  }
  const eodEval2 = evaluateDueReminders(store, rahul.id);
  assert.equal(
    eodEval2.newlyCreated.filter((r) => r.type === "end_of_day").length,
    0,
    "Must not create duplicate EOD reminder on same day"
  );

  // 6. Test Friday Morning & Weekly Summary (E)
  store.simulatedNowIso = buildZonedIso(friday, "09:15", DEFAULT_TIMEZONE);
  const friEval = evaluateDueReminders(store, rahul.id);
  assert.ok(
    friEval.newlyCreated.some((r) => r.type === "friday_morning"),
    "Friday 9:15 AM must trigger Friday morning progress check"
  );
  const summary = buildWeeklySummaryReport({
    employee: rahul,
    settings,
    tasks: store.tasks,
    followUps: store.followUps,
    now: new Date(store.simulatedNowIso),
  });
  assert.ok(summary.tasksPending.length > 0, "Incomplete tasks must remain pending in Friday summary");

  // 7. Test Voice Assistant Intent Parsing (English + Multilingual)
  assert.equal(
    parseAssistantIntentLocally("Show me my tasks for today").intent,
    "list_today_tasks"
  );
  assert.equal(
    parseAssistantIntentLocally("Aaj ke tasks dikhao").intent,
    "list_today_tasks"
  );
  assert.equal(
    parseAssistantIntentLocally("Ivattu tasks enu").intent,
    "list_today_tasks"
  );
  assert.equal(
    parseAssistantIntentLocally("Mark backend integration as completed").requiresConfirmation,
    true
  );
  assert.equal(
    parseAssistantIntentLocally("Prepare my weekly progress report").intent,
    "prepare_weekly_report"
  );

  // 8. Test dynamic employee recognition beyond default 4 names
  const customAnalysis = analyzeTranscriptLocally({
    segments: [
      {
        id: "c-1",
        speakerLabel: "Speaker 0",
        startSec: 0,
        endSec: 8,
        text: "Kiran, verify the billing webhook by Thursday.",
        language: "en-IN",
      },
    ],
    speakerMappings: { "Speaker 0": "emp-ananya" },
    employees: [
      ...store.employees,
      {
        id: "emp-kiran",
        name: "Kiran Kumar",
        email: "kiran@huddlepilot.demo",
        role: "employee",
        jobTitle: "QA Engineer",
        speakerAliases: ["Kiran"],
        avatarInitials: "KK",
      },
    ],
    baseDateStr: monday,
  });
  assert.ok(
    customAnalysis.taskDrafts.some(
      (d) => d.assignedEmployeeId === "emp-kiran" && !d.title.toLowerCase().startsWith("kiran")
    ),
    "Must dynamically assign and clean task title for newly added employees"
  );

  // 9. Test Offline Microphone Recording acquisition & error handling (mocked)
  const micTrack = makeMockTrack("audio");
  const offlineSession = await acquireOfflineMicrophoneSession({
    hasMediaRecorder: true,
    mediaDevices: {
      getUserMedia: async () => makeMockStream([micTrack]),
    },
  });
  assert.equal(offlineSession.platform, "in_person");
  assert.equal(offlineSession.recordingStream.getAudioTracks().length, 1);
  offlineSession.cleanup();
  assert.equal(micTrack.stopped, true, "Offline cleanup must stop mic track");

  await assert.rejects(
    () =>
      acquireOfflineMicrophoneSession({
        hasMediaRecorder: true,
        mediaDevices: {
          getUserMedia: async () => {
            const err = new Error("Denied");
            err.name = "NotAllowedError";
            throw err;
          },
        },
      }),
    (err: unknown) => err instanceof CaptureError && err.code === "mic_permission_denied"
  );

  // 10. Test Online Tab Audio Recording (Google Meet, Teams, Zoom) + video track stop + share-ended detection
  for (const platform of ["google_meet", "microsoft_teams", "zoom"] as const) {
    const tabAudio = makeMockTrack("audio");
    const tabVideo = makeMockTrack("video");
    let shareEndedFired = false;

    const onlineSession = await acquireOnlineTabSession({
      platform,
      includeMic: false,
      env: {
        hasMediaRecorder: true,
        createMediaStream: (tracks) => makeMockStream(tracks),
        mediaDevices: {
          getDisplayMedia: async () => makeMockStream([tabVideo, tabAudio]),
        },
      },
    });
    assert.equal(onlineSession.platform, platform);
    assert.equal(onlineSession.includedMic, false);
    assert.equal(tabVideo.stopped, true, "Unnecessary video track must be stopped after audio validation");
    assert.equal(onlineSession.recordingStream.getAudioTracks().length, 1);

    onlineSession.attachShareEndedListener(() => {
      shareEndedFired = true;
    });
    tabAudio.onended?.();
    assert.equal(shareEndedFired, true, "Stopping tab sharing must trigger stop-sharing callback");
    onlineSession.cleanup();
    assert.equal(tabAudio.stopped, true);
  }

  // 11. Test Missing Tab Audio Track (must fail cleanly and NEVER fall back to mic)
  const videoOnlyTrack = makeMockTrack("video");
  let micRequestedOnMissingTabAudio = false;
  await assert.rejects(
    () =>
      acquireOnlineTabSession({
        platform: "google_meet",
        includeMic: true,
        env: {
          hasMediaRecorder: true,
          mediaDevices: {
            getDisplayMedia: async () => makeMockStream([videoOnlyTrack]),
            getUserMedia: async () => {
              micRequestedOnMissingTabAudio = true;
              return makeMockStream([makeMockTrack("audio")]);
            },
          },
        },
      }),
    (err: unknown) =>
      err instanceof CaptureError &&
      err.code === "missing_tab_audio" &&
      err.message.includes("Share tab audio")
  );
  assert.equal(videoOnlyTrack.stopped, true, "Video track must be stopped when tab audio is missing");
  assert.equal(micRequestedOnMissingTabAudio, false, "Must never fall back to microphone when tab audio is missing");

  // 12. Test Optional Mic + Tab Audio Mixing via AudioContext & MediaStreamAudioDestinationNode
  const mixTabAudio = makeMockTrack("audio");
  const mixTabVideo = makeMockTrack("video");
  const mixMicAudio = makeMockTrack("audio");
  const mixedDestTrack = makeMockTrack("audio");
  let connectedCount = 0;
  let audioCtxClosed = false;

  const mockAudioCtx: AudioContextLike = {
    createMediaStreamSource: () => ({
      connect: () => {
        connectedCount += 1;
      },
    }),
    createMediaStreamDestination: () => ({
      stream: makeMockStream([mixedDestTrack]),
    }),
    close: () => {
      audioCtxClosed = true;
    },
  };

  const mixedSession = await acquireOnlineTabSession({
    platform: "google_meet",
    includeMic: true,
    env: {
      hasMediaRecorder: true,
      createMediaStream: (tracks) => makeMockStream(tracks),
      createAudioContext: () => mockAudioCtx,
      mediaDevices: {
        getDisplayMedia: async () => makeMockStream([mixTabVideo, mixTabAudio]),
        getUserMedia: async () => makeMockStream([mixMicAudio]),
      },
    },
  });
  assert.equal(mixedSession.includedMic, true);
  assert.equal(connectedCount, 2, "Both tab and mic sources must connect to MediaStreamAudioDestinationNode");
  assert.equal(mixedSession.recordingStream.getAudioTracks()[0], mixedDestTrack);
  mixedSession.cleanup();
  assert.equal(audioCtxClosed, true, "AudioContext must close on cleanup");
  assert.equal(mixMicAudio.stopped, true, "Mic track must stop on cleanup");

  // 13. Test graceful tab-only continuation if Include My Microphone permission is denied
  const fallbackTabAudio = makeMockTrack("audio");
  const tabOnlyFallbackSession = await acquireOnlineTabSession({
    platform: "google_meet",
    includeMic: true,
    env: {
      hasMediaRecorder: true,
      createMediaStream: (tracks) => makeMockStream(tracks),
      createAudioContext: () => mockAudioCtx,
      mediaDevices: {
        getDisplayMedia: async () => makeMockStream([fallbackTabAudio]),
        getUserMedia: async () => {
          const err = new Error("Mic denied");
          err.name = "NotAllowedError";
          throw err;
        },
      },
    },
  });
  assert.equal(tabOnlyFallbackSession.includedMic, false);
  assert.ok(tabOnlyFallbackSession.micWarning, "Must emit micWarning when continuing tab-only");
  tabOnlyFallbackSession.cleanup();

  // 14. Test audio payload validation & platform instructions
  assert.equal(validateAudioPayload({ size: 0, mimeType: "audio/webm" }).valid, false);
  assert.equal(
    validateAudioPayload({ size: 100, mimeType: "audio/webm", isLiveRecording: true }).valid,
    false
  );
  assert.equal(
    validateAudioPayload({ size: MAX_MEETING_AUDIO_BYTES + 1, mimeType: "audio/webm" }).valid,
    false
  );
  assert.equal(
    validateAudioPayload({ size: 4096, mimeType: "video/mp4" }).valid,
    false
  );
  assert.equal(
    validateAudioPayload({ size: 4096, mimeType: "audio/webm;codecs=opus", isLiveRecording: true }).valid,
    true
  );
  assert.ok(ONLINE_PLATFORM_GUIDES.google_meet.instruction.includes("Share tab audio"));

  // 15. Test Multilingual Voice Commands across all 5 languages + Code-Switching
  const knSchedule = parseAssistantIntentLocally(
    "ನಾಳೆ ಬೆಳಿಗ್ಗೆ 10 ಗಂಟೆಗೆ ಪ್ರಾಜೆಕ್ಟ್ ಮೀಟಿಂಗ್ ಶೆಡ್ಯೂಲ್ ಮಾಡು."
  );
  assert.equal(knSchedule.intent, "schedule_meeting");
  assert.equal(knSchedule.detectedLanguage, "kn-IN");
  assert.equal(knSchedule.dateHint, "tomorrow");
  assert.equal(knSchedule.timeText, "10:00 AM");

  const hiSchedule = parseAssistantIntentLocally(
    "कल सुबह 10 बजे प्रोजेक्ट मीटिंग शेड्यूल करो।"
  );
  assert.equal(hiSchedule.intent, "schedule_meeting");
  assert.equal(hiSchedule.detectedLanguage, "hi-IN");
  assert.equal(hiSchedule.timeText, "10:00 AM");

  const taSchedule = parseAssistantIntentLocally(
    "நாளை காலை 10 மணிக்கு project meeting schedule செய்."
  );
  assert.equal(taSchedule.intent, "schedule_meeting");
  assert.equal(taSchedule.detectedLanguage, "ta-IN");
  assert.equal(taSchedule.timeText, "10:00 AM");

  const teSchedule = parseAssistantIntentLocally(
    "రేపు ఉదయం 10 గంటలకు project meeting schedule చేయి."
  );
  assert.equal(teSchedule.intent, "schedule_meeting");
  assert.equal(teSchedule.detectedLanguage, "te-IN");
  assert.equal(teSchedule.timeText, "10:00 AM");

  const knAssign = parseAssistantIntentLocally(
    "ನಾಳೆ project deployment ಇದೆ, ಅದಕ್ಕೆ Rahul ಗೆ task assign ಮಾಡು"
  );
  assert.equal(knAssign.intent, "assign_task");
  assert.equal(knAssign.assigneeName, "Rahul");
  assert.equal(knAssign.detectedLanguage, "kn-IN");

  const availCmd = parseAssistantIntentLocally("Check whether I am free at 3 PM.");
  assert.equal(availCmd.intent, "check_availability");
  assert.equal(availCmd.timeText, "3 PM");

  const moveCmd = parseAssistantIntentLocally("Move my team meeting to 4 PM.");
  assert.equal(moveCmd.intent, "update_meeting");

  const cancelCmd = parseAssistantIntentLocally("Cancel tomorrow's project meeting.");
  assert.equal(cancelCmd.intent, "cancel_meeting");

  // 16. Test Multilingual Reminder Generation across all 5 languages (preserving English technical terms)
  for (const lang of ["en-IN", "kn-IN", "hi-IN", "ta-IN", "te-IN"] as const) {
    const langStore = buildSeedStore();
    langStore.settings[rahul.id].preferredLanguage = lang;
    langStore.simulatedNowIso = buildZonedIso(tuesday, "16:00", DEFAULT_TIMEZONE);
    const evalRes = evaluateDueReminders(langStore, rahul.id);
    const eodRem = evalRes.newlyCreated.find((r) => r.type === "end_of_day");
    assert.ok(eodRem, `EOD reminder must be generated for ${lang}`);
    assert.equal(eodRem.language, lang);
    assert.ok(
      eodRem.message.includes("task") || eodRem.message.includes("workday"),
      `Reminder for ${lang} should preserve natural workplace technical terms`
    );
  }

  // 17. Test Service Account credential resolution, .gitignore exclusions, and .env.example consistency
  const parsedSa = resolveServiceAccountCredentials({
    GOOGLE_SERVICE_ACCOUNT_EMAIL: "huddlepilot@demo-project.iam.gserviceaccount.com",
    GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: '"-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----\\n"',
  });
  assert.ok(parsedSa, "Must parse inline service account email and escaped private key");
  assert.equal(parsedSa.clientEmail, "huddlepilot@demo-project.iam.gserviceaccount.com");
  assert.ok(parsedSa.privateKey.includes("\nABC\n"), "Must unescape \\n in private key");
  assert.equal(resolveServiceAccountCredentials({}), null, "Missing SA credentials must cleanly return null");
  assert.ok(
    GOOGLE_SERVICE_ACCOUNT_SCOPES.includes("https://www.googleapis.com/auth/drive"),
    "Service account scopes must include drive for shared folder doc creation"
  );

  const rootDir = process.cwd();
  const gitignore = fs.readFileSync(path.join(rootDir, ".gitignore"), "utf8");
  assert.ok(gitignore.includes(".env*.local"), ".gitignore must exclude .env.local");
  assert.ok(gitignore.includes("*service-account*.json"), ".gitignore must exclude service account JSON keys");

  const envExample = fs.readFileSync(path.join(rootDir, ".env.example"), "utf8");
  for (const key of [
    "GOOGLE_SERVICE_ACCOUNT_EMAIL=",
    "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY=",
    "GOOGLE_SERVICE_ACCOUNT_KEY_FILE=",
    "GOOGLE_CALENDAR_ID=",
    "GOOGLE_SHEETS_SPREADSHEET_ID=",
    "GOOGLE_DOCS_FOLDER_ID=",
  ]) {
    assert.ok(envExample.includes(key), `.env.example must document ${key}`);
  }

  // 18. Test contextual Task Review extraction, acknowledgement filtering, clean titles & dynamic employees
  const dynamicEmployees = [
    ...store.employees,
    {
      id: "emp-meera",
      name: "Meera Nair",
      email: "meera@huddlepilot.dev",
      role: "employee" as const,
      jobTitle: "Data Analyst",
      department: "Analytics",
      speakerAliases: ["Meera"],
      preferredLanguage: "en-IN" as const,
      timezone: DEFAULT_TIMEZONE,
      googleCalendarConnected: false,
      avatarInitials: "MN",
    },
  ];
  const contextualAnalysis = analyzeTranscriptLocally({
    segments: [
      {
        id: "ctx-1",
        speakerLabel: "Speaker 0",
        startSec: 0,
        endSec: 12,
        text: "Priya, prepare the UI designs and share them with Rahul. We discussed the UI designs yesterday. Maybe we could add dark mode later.",
        language: "en-IN",
      },
      {
        id: "ctx-2",
        speakerLabel: "Speaker 1",
        startSec: 13,
        endSec: 20,
        text: "Okay. Yes, I'll do that. I'll finish it.",
        language: "en-IN",
      },
      {
        id: "ctx-3",
        speakerLabel: "Speaker 0",
        startSec: 21,
        endSec: 30,
        text: "Meera, verify the analytics dashboard by Friday. Sure.",
        language: "en-IN",
      },
      {
        id: "ctx-4",
        speakerLabel: "Speaker 2",
        startSec: 31,
        endSec: 38,
        text: "Hey Priya, could you please update the onboarding checklist by Thursday?",
        language: "en-IN",
      },
    ],
    speakerMappings: {},
    employees: dynamicEmployees,
    baseDateStr: monday,
  });

  assert.equal(
    contextualAnalysis.taskDrafts.length,
    3,
    "Acknowledgements, past-tense, and casual suggestions must NOT produce extra tasks"
  );
  const uiDesignDraft = contextualAnalysis.taskDrafts[0];
  assert.equal(uiDesignDraft.assignedEmployeeId, "emp-priya", "Task must be assigned to Priya, not Rahul");
  assert.equal(
    uiDesignDraft.title,
    "Prepare the UI designs and share them with Rahul.",
    "Task title must exclude leading employee name"
  );
  assert.equal(uiDesignDraft.needsConfirmation, true, "Missing deadline must flag needsConfirmation");

  const meeraDraft = contextualAnalysis.taskDrafts[1];
  assert.equal(meeraDraft.assignedEmployeeId, "emp-meera", "Newly added employee Meera must be recognized dynamically");
  assert.equal(meeraDraft.title, "Verify the analytics dashboard.", "Task title must exclude Meera's name and deadline phrase");

  const checklistDraft = contextualAnalysis.taskDrafts[2];
  assert.equal(checklistDraft.assignedEmployeeId, "emp-priya");
  assert.equal(
    checklistDraft.title,
    "Update the onboarding checklist",
    "Conversational phrases ('Hey Priya, could you please') must be stripped from task title"
  );

  // 19. Test complete meeting -> confirm -> planner -> delete workflow (in-memory store)
  const workflowStore = buildSeedStore();
  const workflowMeetingId = "mtg-workflow-test";
  const workflowAnalysis = analyzeTranscriptLocally({
    segments: [
      {
        id: "wf-1",
        speakerLabel: "Speaker 0",
        startSec: 0,
        endSec: 10,
        text: "Assign the API documentation to Priya by Dec 4.",
        language: "en-IN",
      },
      {
        id: "wf-2",
        speakerLabel: "Speaker 1",
        startSec: 11,
        endSec: 15,
        text: "Okay, I will finish it.",
        language: "en-IN",
      },
    ],
    speakerMappings: {},
    employees: workflowStore.employees,
    baseDateStr: monday,
  });

  assert.equal(workflowAnalysis.taskDrafts.length, 1, "Only 1 genuine task should be extracted");
  const wfDraft = workflowAnalysis.taskDrafts[0];
  assert.equal(wfDraft.assignedEmployeeId, "emp-priya", "'Assign X to Priya' must assign to Priya");
  assert.ok(wfDraft.deadlineDate?.endsWith("-12-04"), "Explicit 'Dec 4' deadline must be extracted");
  assert.equal(wfDraft.confirmed, true);

  workflowStore.meetings.unshift({
    id: workflowMeetingId,
    title: "Workflow Test Meeting",
    organizerEmployeeId: "emp-ananya",
    recordedAt: tuesdayNow.toISOString(),
    durationSeconds: 15,
    consentObtained: true,
    sourceMode: "live_recording",
    languageMode: "en-IN",
    transcriptProvider: "browser_speech",
    transcriptSegments: [],
    speakerMappings: {},
    analysis: workflowAnalysis,
    status: "confirmed",
  });

  const confirmedTaskId = "task-wf-confirmed-1";
  workflowStore.tasks.push({
    id: confirmedTaskId,
    title: wfDraft.title,
    description: wfDraft.description,
    assignedEmployeeId: wfDraft.assignedEmployeeId!,
    createdByEmployeeId: workflowStore.activeEmployeeId,
    sourceMeetingId: workflowMeetingId,
    sourceMeetingTitle: "Workflow Test Meeting",
    deadlineDate: tuesday,
    deadlineTime: "17:00",
    priority: wfDraft.priority,
    estimatedMinutes: wfDraft.estimatedMinutes,
    status: "pending",
    dependsOnTaskIds: [],
    createdAt: tuesdayNow.toISOString(),
  });

  const priyaSettings = workflowStore.settings["emp-priya"];
  const priyaPlan = generateDailyPlan({
    employeeId: "emp-priya",
    settings: priyaSettings,
    tasks: workflowStore.tasks,
    followUps: workflowStore.followUps,
    calendarEvents: workflowStore.calendarEvents,
    now: tuesdayNow,
    targetDate: tuesday,
  });
  assert.ok(
    priyaPlan.day.blocks.some((b) => b.taskId === confirmedTaskId),
    "Confirmed task must appear in Priya's daily planner"
  );

  // Deleting the meeting must remove the meeting & its unconfirmed analysis, while keeping confirmed tasks
  const deletedOk = deleteMeetingFromStore(workflowStore, workflowMeetingId);
  assert.equal(deletedOk, true, "deleteMeetingFromStore must return true for existing meeting");
  assert.equal(
    workflowStore.meetings.some((m) => m.id === workflowMeetingId),
    false,
    "Deleted meeting must be removed from meetings list"
  );
  assert.equal(
    workflowStore.tasks.some((t) => t.id === confirmedTaskId),
    true,
    "Already confirmed tasks must be preserved after deleting the source meeting"
  );

  // Test ASR phonetic name matching ("Raul" -> Rahul) and "with the HR" follow-up context resolution
  const asrAnalysis = analyzeTranscriptLocally({
    segments: [
      {
        id: "asr-1",
        speakerLabel: "Speaker 0",
        startSec: 0,
        endSec: 25,
        text: "Raul, complete the back end API integration by Wednesday. Okay. I'll finish it by Wednesday. Priya, prepare the UI designs by Tuesday and share them with Raul. Once Priya shares the design, I'll continue with the integration. Before finalizing the integration, discuss the API response format with the HR and confirm the requirements.",
        language: "en",
      },
    ],
    speakerMappings: {},
    employees: workflowStore.employees,
    baseDateStr: monday,
  });
  assert.equal(asrAnalysis.taskDrafts.length, 3, "ASR transcript must extract all 3 genuine tasks without duplicates");
  assert.equal(asrAnalysis.taskDrafts[0].assignedEmployeeId, "emp-rahul", "Phonetic 'Raul' must resolve to Rahul");
  assert.equal(asrAnalysis.taskDrafts[1].assignedEmployeeId, "emp-priya", "Priya must own UI designs");
  assert.equal(asrAnalysis.taskDrafts[2].assignedEmployeeId, "emp-rahul", "'Before finalizing the integration...' with 'the HR' must belong to Rahul, not HR");

  console.log("All HuddlePilot engine, capture, calendar & multilingual verification tests passed!");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
