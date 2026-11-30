import type { SupportedLanguage } from "./types";

export const SUPPORTED_LANGUAGES: Array<{
  code: SupportedLanguage;
  name: string;
  nativeName: string;
}> = [
  { code: "en-IN", name: "English", nativeName: "English" },
  { code: "kn-IN", name: "Kannada", nativeName: "ಕನ್ನಡ" },
  { code: "hi-IN", name: "Hindi", nativeName: "हिन्दी" },
  { code: "ta-IN", name: "Tamil", nativeName: "தமிழ்" },
  { code: "te-IN", name: "Telugu", nativeName: "తెలుగు" },
];

export function detectCommandLanguage(
  text: string,
  preferred: string = "en-IN"
): SupportedLanguage {
  if (/[\u0C80-\u0CFF]/.test(text)) return "kn-IN"; // Kannada script
  if (/[\u0900-\u097F]/.test(text)) return "hi-IN"; // Devanagari (Hindi)
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta-IN"; // Tamil script
  if (/[\u0C00-\u0C7F]/.test(text)) return "te-IN"; // Telugu script

  const lower = text.toLowerCase();
  if (/\b(ivattu|naale|nale|maadu|maadi|beligge|gantege|gante|olage|jothe)\b/.test(lower)) {
    return "kn-IN";
  }
  if (/\b(aaj|kal|karo|karna|subah|baje|dikhao|mera|mere|kar do)\b/.test(lower)) {
    return "hi-IN";
  }
  if (/\b(inniku|naalai|pannunga|seiyunga|kaalai|manikku|enna)\b/.test(lower)) {
    return "ta-IN";
  }
  if (/\b(eeroju|ivala|repu|cheyyi|cheyandi|udayam|gantalaku)\b/.test(lower)) {
    return "te-IN";
  }

  const valid: SupportedLanguage[] = ["en-IN", "kn-IN", "hi-IN", "ta-IN", "te-IN"];
  return valid.includes(preferred as SupportedLanguage)
    ? (preferred as SupportedLanguage)
    : "en-IN";
}

export function localizedDateWord(dateHint: "today" | "tomorrow" | string, lang: SupportedLanguage): string {
  if (dateHint === "today") {
    switch (lang) {
      case "kn-IN":
        return "ಇಂದು";
      case "hi-IN":
        return "आज";
      case "ta-IN":
        return "இன்று";
      case "te-IN":
        return "ఈరోజు";
      default:
        return "today";
    }
  }
  if (dateHint === "tomorrow") {
    switch (lang) {
      case "kn-IN":
        return "ನಾಳೆ";
      case "hi-IN":
        return "कल";
      case "ta-IN":
        return "நாளை";
      case "te-IN":
        return "రేపు";
      default:
        return "tomorrow";
    }
  }
  return dateHint;
}

export function formatLocalizedReply(
  kind:
    | "confirm_schedule"
    | "scheduled_success"
    | "confirm_update"
    | "updated_success"
    | "confirm_cancel"
    | "cancelled_success"
    | "availability_free"
    | "availability_busy"
    | "confirm_assign_task"
    | "task_assigned"
    | "tasks_today"
    | "tasks_none"
    | "meetings_today"
    | "meetings_none"
    | "google_not_connected"
    | "clarification"
    | "unknown",
  lang: SupportedLanguage,
  params: {
    title?: string;
    dateLabel?: string;
    timeLabel?: string;
    assignee?: string;
    count?: number;
    itemsText?: string;
    googleSynced?: boolean;
    extra?: string;
  } = {}
): string {
  const title = params.title || "project meeting";
  const dateWord = localizedDateWord(params.dateLabel || "tomorrow", lang);
  const time = params.timeLabel || "10:00 AM";
  const assignee = params.assignee || "team member";

  switch (kind) {
    case "confirm_schedule":
      switch (lang) {
        case "kn-IN":
          return `Confirm ಮಾಡಿ: "${title}" ${dateWord} ${time} ಗಂಟೆಗೆ schedule ಮಾಡಬೇಕೇ?`;
        case "hi-IN":
          return `कृपया confirm करें: क्या "${title}" ${dateWord} ${time} बजे schedule कर दूँ?`;
        case "ta-IN":
          return `Confirm செய்யவும்: "${title}" ${dateWord} ${time} மணிக்கு schedule செய்யலாமா?`;
        case "te-IN":
          return `Confirm చేయండి: "${title}" ${dateWord} ${time} గంటలకు schedule చేయాలా?`;
        default:
          return `Please confirm: schedule "${title}" on ${params.dateLabel} at ${time}?`;
      }

    case "scheduled_success":
      switch (lang) {
        case "kn-IN":
          return `ನಿಮ್ಮ "${title}" ${dateWord} ${time} ಗಂಟೆಗೆ${params.googleSynced ? " Google Calendar ನಲ್ಲಿ" : ""} schedule ಆಗಿದೆ.`;
        case "hi-IN":
          return `आपकी "${title}" ${dateWord} ${time} बजे${params.googleSynced ? " Google Calendar में" : ""} schedule हो गई है।`;
        case "ta-IN":
          return `உங்கள் "${title}" ${dateWord} ${time} மணிக்கு${params.googleSynced ? " Google Calendar-ல்" : ""} schedule செய்யப்பட்டுள்ளது.`;
        case "te-IN":
          return `మీ "${title}" ${dateWord} ${time} గంటలకు${params.googleSynced ? " Google Calendar లో" : ""} schedule అయింది.`;
        default:
          return `Scheduled "${title}" on ${params.dateLabel} at ${time}${params.googleSynced ? " in Google Calendar" : ""}.`;
      }

    case "confirm_update":
      switch (lang) {
        case "kn-IN":
          return `Confirm ಮಾಡಿ: "${title}" meeting ಅನ್ನು ${dateWord} ${time} ಗಂಟೆಗೆ move ಮಾಡಬೇಕೇ?`;
        case "hi-IN":
          return `कृपया confirm करें: क्या "${title}" meeting को ${dateWord} ${time} बजे move कर दूँ?`;
        case "ta-IN":
          return `Confirm செய்யவும்: "${title}" meeting-ஐ ${dateWord} ${time} மணிக்கு மாற்றலாமா?`;
        case "te-IN":
          return `Confirm చేయండి: "${title}" meeting ని ${dateWord} ${time} గంటలకు మార్చాలా?`;
        default:
          return `Please confirm: move "${title}" to ${params.dateLabel} at ${time}?`;
      }

    case "updated_success":
      switch (lang) {
        case "kn-IN":
          return `"${title}" meeting ${dateWord} ${time} ಗಂಟೆಗೆ update ಆಗಿದೆ.`;
        case "hi-IN":
          return `"${title}" meeting ${dateWord} ${time} बजे update हो गई है।`;
        case "ta-IN":
          return `"${title}" meeting ${dateWord} ${time} மணிக்கு update செய்யப்பட்டது.`;
        case "te-IN":
          return `"${title}" meeting ${dateWord} ${time} గంటలకు update అయింది.`;
        default:
          return `Updated "${title}" to ${params.dateLabel} at ${time}.`;
      }

    case "confirm_cancel":
      switch (lang) {
        case "kn-IN":
          return `Confirm ಮಾಡಿ: "${title}" meeting ಅನ್ನು cancel ಮಾಡಬೇಕೇ?`;
        case "hi-IN":
          return `कृपया confirm करें: क्या "${title}" meeting cancel कर दूँ?`;
        case "ta-IN":
          return `Confirm செய்யவும்: "${title}" meeting-ஐ cancel செய்யலாமா?`;
        case "te-IN":
          return `Confirm చేయండి: "${title}" meeting ని cancel చేయాలా?`;
        default:
          return `Please confirm: cancel "${title}"?`;
      }

    case "cancelled_success":
      switch (lang) {
        case "kn-IN":
          return `"${title}" meeting cancel ಆಗಿದೆ.`;
        case "hi-IN":
          return `"${title}" meeting cancel कर दी गई है।`;
        case "ta-IN":
          return `"${title}" meeting cancel செய்யப்பட்டது.`;
        case "te-IN":
          return `"${title}" meeting cancel అయింది.`;
        default:
          return `Cancelled "${title}".`;
      }

    case "availability_free":
      switch (lang) {
        case "kn-IN":
          return `ಹೌದು, ${dateWord} ${time} ಗಂಟೆಗೆ ನೀವು free ಇದ್ದೀರಿ — ಯಾವುದೇ calendar conflict ಇಲ್ಲ.`;
        case "hi-IN":
          return `हाँ, ${dateWord} ${time} बजे आप free हैं — कोई calendar conflict नहीं है।`;
        case "ta-IN":
          return `ஆம், ${dateWord} ${time} மணிக்கு நீங்கள் free-ஆக உள்ளீர்கள் — எந்த calendar conflict-ம் இல்லை.`;
        case "te-IN":
          return `అవును, ${dateWord} ${time} గంటలకు మీరు free గా ఉన్నారు — ఎలాంటి calendar conflict లేదు.`;
        default:
          return `Yes, you are free on ${params.dateLabel} at ${time} with no calendar conflicts.`;
      }

    case "availability_busy":
      switch (lang) {
        case "kn-IN":
          return `${dateWord} ${time} ಗಂಟೆಗೆ calendar conflict ಇದೆ: ${params.itemsText}.`;
        case "hi-IN":
          return `${dateWord} ${time} बजे calendar conflict है: ${params.itemsText}।`;
        case "ta-IN":
          return `${dateWord} ${time} மணிக்கு calendar conflict உள்ளது: ${params.itemsText}.`;
        case "te-IN":
          return `${dateWord} ${time} గంటలకు calendar conflict ఉంది: ${params.itemsText}.`;
        default:
          return `You have a calendar conflict on ${params.dateLabel} at ${time}: ${params.itemsText}.`;
      }

    case "confirm_assign_task":
      switch (lang) {
        case "kn-IN":
          return `Confirm ಮಾಡಿ: "${title}" task ಅನ್ನು ${assignee} ಗೆ (${dateWord} deadline) assign ಮಾಡಬೇಕೇ?`;
        case "hi-IN":
          return `कृपया confirm करें: क्या "${title}" task ${assignee} को (${dateWord} deadline) assign कर दूँ?`;
        case "ta-IN":
          return `Confirm செய்யவும்: "${title}" task-ஐ ${assignee}-க்கு (${dateWord} deadline) assign செய்யலாமா?`;
        case "te-IN":
          return `Confirm చేయండి: "${title}" task ని ${assignee} కి (${dateWord} deadline) assign చేయాలా?`;
        default:
          return `Please confirm: assign task "${title}" to ${assignee} due ${params.dateLabel}?`;
      }

    case "task_assigned":
      switch (lang) {
        case "kn-IN":
          return `"${title}" task ${assignee} ಗೆ assign ಆಗಿದೆ ಮತ್ತು planner update ಆಗಿದೆ.`;
        case "hi-IN":
          return `"${title}" task ${assignee} को assign हो गया है और planner update हो गया है।`;
        case "ta-IN":
          return `"${title}" task ${assignee}-க்கு assign செய்யப்பட்டு planner update ஆகிவிட்டது.`;
        case "te-IN":
          return `"${title}" task ${assignee} కి assign అయింది మరియు planner update అయింది.`;
        default:
          return `Assigned task "${title}" to ${assignee} and updated the planner.`;
      }

    case "tasks_today":
      switch (lang) {
        case "kn-IN":
          return `ಇಂದಿನ ನಿಮ್ಮ ${params.count} task(s): ${params.itemsText}.`;
        case "hi-IN":
          return `आज आपके ${params.count} task(s) हैं: ${params.itemsText}।`;
        case "ta-IN":
          return `இன்று உங்களுக்கு ${params.count} task(s) உள்ளன: ${params.itemsText}.`;
        case "te-IN":
          return `ఈరోజు మీకు ${params.count} task(s) ఉన్నాయి: ${params.itemsText}.`;
        default:
          return `You have ${params.count} scheduled task(s) today: ${params.itemsText}.`;
      }

    case "tasks_none":
      switch (lang) {
        case "kn-IN":
          return `ಇಂದು ನಿಮಗೆ ಯಾವುದೇ pending task ಇಲ್ಲ.`;
        case "hi-IN":
          return `आज आपके कोई pending task नहीं हैं।`;
        case "ta-IN":
          return `இன்று உங்களுக்கு pending task எதுவும் இல்லை.`;
        case "te-IN":
          return `ఈరోజు మీకు ఎలాంటి pending tasks లేవు.`;
        default:
          return `You have no pending tasks scheduled for today.`;
      }

    case "meetings_today":
      switch (lang) {
        case "kn-IN":
          return `ನಿಮಗೆ ${params.count} meeting(s) ಇವೆ: ${params.itemsText}.`;
        case "hi-IN":
          return `आपकी ${params.count} meeting(s) हैं: ${params.itemsText}।`;
        case "ta-IN":
          return `உங்களுக்கு ${params.count} meeting(s) உள்ளன: ${params.itemsText}.`;
        case "te-IN":
          return `మీకు ${params.count} meeting(s) ఉన్నాయి: ${params.itemsText}.`;
        default:
          return `You have ${params.count} meeting(s): ${params.itemsText}.`;
      }

    case "meetings_none":
      switch (lang) {
        case "kn-IN":
          return `${dateWord} ನಿಮಗೆ ಯಾವುದೇ meeting schedule ಆಗಿಲ್ಲ.`;
        case "hi-IN":
          return `${dateWord} आपकी कोई meeting schedule नहीं है।`;
        case "ta-IN":
          return `${dateWord} உங்களுக்கு எந்த meeting-ம் schedule ஆகவில்லை.`;
        case "te-IN":
          return `${dateWord} మీకు ఎలాంటి meeting schedule కాలేదు.`;
        default:
          return `You have no meetings scheduled for ${params.dateLabel || "today"}.`;
      }

    case "google_not_connected":
      switch (lang) {
        case "kn-IN":
          return `Google Calendar connect ಆಗಿಲ್ಲ. ದಯವಿಟ್ಟು Calendar ಅಥವಾ Settings ಪುಟದಲ್ಲಿ Google Calendar connect ಮಾಡಿ.`;
        case "hi-IN":
          return `Google Calendar connected नहीं है। कृपया Calendar या Settings पेज से Google Calendar connect करें।`;
        case "ta-IN":
          return `Google Calendar connect ஆகவில்லை. தயவுசெய்து Calendar அல்லது Settings பக்கத்தில் Google Calendar connect செய்யவும்.`;
        case "te-IN":
          return `Google Calendar connect కాలేదు. దయచేసి Calendar లేదా Settings పేజీలో Google Calendar connect చేయండి.`;
        default:
          return `Google Calendar is not connected. Please connect your Google Calendar account in Calendar or Settings.`;
      }

    case "clarification":
      return params.extra || "Please clarify the meeting title, date, or time.";

    default:
      switch (lang) {
        case "kn-IN":
          return `ನಿಮ್ಮ command ಅರ್ಥವಾಗಲಿಲ್ಲ. ಇಂದಿನ tasks, meetings, Google Calendar schedule, ಅಥವಾ task assign ಬಗ್ಗೆ ಕೇಳಿ.`;
        case "hi-IN":
          return `मैं यह command समझ नहीं पाया। आप आज के tasks, meetings, Google Calendar schedule, या task assign के बारे में पूछ सकते हैं।`;
        case "ta-IN":
          return `உங்கள் command புரியவில்லை. இன்றைய tasks, meetings, Google Calendar schedule, அல்லது task assign பற்றி கேளுங்கள்.`;
        case "te-IN":
          return `మీ command అర్థం కాలేదు. ఈరోజు tasks, meetings, Google Calendar schedule, లేదా task assign గురించి అడగండి.`;
        default:
          return `I didn't catch a supported command. Try asking for today's tasks, checking availability, scheduling/updating/cancelling a Google Calendar meeting, or assigning a task.`;
      }
  }
}

export function formatLocalizedReminder(
  kind:
    | "upcoming_meeting"
    | "deadline_today"
    | "deadline_tomorrow"
    | "overdue_task"
    | "end_of_day_pending"
    | "end_of_day_done"
    | "follow_up"
    | "next_action"
    | "next_action_clear"
    | "dependency_unblocked_self"
    | "dependency_unblocked_colleague"
    | "friday_morning"
    | "friday_closing_pending"
    | "friday_closing_done"
    | "weekly_summary"
    | "motivational_general"
    | "motivational_friday",
  lang: SupportedLanguage,
  params: {
    firstName?: string;
    title?: string;
    others?: string;
    timeLabel?: string;
    endTimeLabel?: string;
    dateLabel?: string;
    count?: number;
    completedCount?: number;
    totalCount?: number;
    pendingCount?: number;
    overdueCount?: number;
    followUpsDone?: number;
    itemsText?: string;
    colleagueName?: string;
    prereqTitle?: string;
    followUpDesc?: string;
    weekStart?: string;
    weekEnd?: string;
    dayIndex?: number;
  } = {}
): string {
  const firstName = params.firstName || "Team Member";
  const title = params.title || "Task";
  const time = params.timeLabel || "3:00 PM";
  const endTime = params.endTimeLabel || "5:00 PM";
  const count = params.count ?? 1;
  const items = params.itemsText || title;

  switch (kind) {
    case "upcoming_meeting": {
      const withStr = params.others ? ` (${params.others})` : "";
      switch (lang) {
        case "kn-IN":
          return `Reminder: ನಿಮಗೆ ಇಂದು ${time} ಗಂಟೆಗೆ "${title}" meeting${withStr} ಇದೆ. ದಯವಿಟ್ಟು ready ಆಗಿರಿ.`;
        case "hi-IN":
          return `Reminder: आज ${time} बजे आपकी "${title}" meeting${withStr} है। कृपया तैयार रहें।`;
        case "ta-IN":
          return `Reminder: இன்று ${time} மணிக்கு உங்களுக்கு "${title}" meeting${withStr} உள்ளது. தயவுசெய்து தயாராக இருங்கள்.`;
        case "te-IN":
          return `Reminder: ఈరోజు ${time} గంటలకు మీకు "${title}" meeting${withStr} ఉంది. దయచేసి సిద్ధంగా ఉండండి.`;
        default:
          return `Reminder: You have a meeting "${title}"${params.others ? ` with ${params.others}` : ""} at ${time} today. Please be ready.`;
      }
    }

    case "deadline_today":
      switch (lang) {
        case "kn-IN":
          return `Deadline reminder: ನಿಮ್ಮ "${title}" project task deadline ಇಂದು ${time} ಗಂಟೆಗೆ ಇದೆ. ದಯವಿಟ್ಟು ಸಮಯಕ್ಕೆ task complete ಮಾಡಿ.`;
        case "hi-IN":
          return `Deadline reminder: आपके "${title}" project task की deadline आज ${time} बजे है। कृपया समय पर task complete करें।`;
        case "ta-IN":
          return `Deadline reminder: உங்கள் "${title}" project task deadline இன்று ${time} மணிக்கு உள்ளது. தயவுசெய்து task complete செய்யுங்கள்.`;
        case "te-IN":
          return `Deadline reminder: మీ "${title}" project task deadline ఈరోజు ${time} గంటలకు ఉంది. దయచేసి task complete చేయండి.`;
        default:
          return `Deadline reminder: Your task "${title}" is due today at ${time}.`;
      }

    case "deadline_tomorrow":
      switch (lang) {
        case "kn-IN":
          return `ನಿಮ್ಮ "${title}" project deadline ನಾಳೆ ಇದೆ. ದಯವಿಟ್ಟು task complete ಮಾಡಿ.`;
        case "hi-IN":
          return `आपकी "${title}" project deadline कल है। कृपया task complete कर लें।`;
        case "ta-IN":
          return `உங்கள் "${title}" project deadline நாளை உள்ளது. தயவுசெய்து task complete செய்யுங்கள்.`;
        case "te-IN":
          return `మీ "${title}" project deadline రేపు ఉంది. దయచేసి task complete చేయండి.`;
        default:
          return `Upcoming deadline: Your task "${title}" is due tomorrow (${params.dateLabel || ""}).`;
      }

    case "overdue_task":
      switch (lang) {
        case "kn-IN":
          return `Overdue reminder: ${firstName}, "${title}" task deadline (${params.dateLabel}) ದಾಟಿದೆ. ದಯವಿಟ್ಟು ಆದಷ್ಟು ಬೇಗ update ಮಾಡಿ.`;
        case "hi-IN":
          return `Overdue reminder: ${firstName}, "${title}" task की deadline (${params.dateLabel}) निकल चुकी है। कृपया इसे जल्द complete करें।`;
        case "ta-IN":
          return `Overdue reminder: ${firstName}, "${title}" task deadline (${params.dateLabel}) கடந்துவிட்டது. தயவுசெய்து விரைவில் update செய்யுங்கள்.`;
        case "te-IN":
          return `Overdue reminder: ${firstName}, "${title}" task deadline (${params.dateLabel}) దాటిపోయింది. దయచేసి త్వరగా complete చేయండి.`;
        default:
          return `Overdue task reminder: ${firstName}, "${title}" was due on ${params.dateLabel}. Please prioritize or reschedule it.`;
      }

    case "end_of_day_pending":
      switch (lang) {
        case "kn-IN":
          return `ನಮಸ್ಕಾರ ${firstName}, ನಿಮ್ಮ workday ಮುಗಿಯಲು ಇನ್ನೂ 1 ಗಂಟೆ ಬಾಕಿ ಇದೆ. ನಿಮಗೆ ${count} pending task ಇದೆ: ${items}. ${endTime} ಒಳಗೆ complete ಮಾಡಲು ಪ್ರಯತ್ನಿಸಿ.`;
        case "hi-IN":
          return `नमस्ते ${firstName}, आपका workday खत्म होने में 1 घंटा बाकी है। आपके ${count} pending task हैं: ${items}। ${endTime} से पहले complete करने की कोशिश करें।`;
        case "ta-IN":
          return `வணக்கம் ${firstName}, உங்கள் workday முடிய இன்னும் 1 மணி நேரம் உள்ளது. ${count} pending task உள்ளன: ${items}. ${endTime} முன் complete செய்யுங்கள்.`;
        case "te-IN":
          return `నమస్కారం ${firstName}, మీ workday ముగియడానికి ఇంకా 1 గంట ఉంది. మీకు ${count} pending task లు ఉన్నాయి: ${items}. ${endTime} లోపు complete చేయండి.`;
        default:
          return `Hello ${firstName}, you have one hour remaining before your workday ends. You still have ${count} pending ${count === 1 ? "task" : "tasks"}: ${items}. Try to complete ${count === 1 ? "it" : "them"} before ${endTime}.`;
      }

    case "end_of_day_done":
      switch (lang) {
        case "kn-IN":
          return `ಶಭಾಷ್ ${firstName}! ಇಂದಿನ ನಿಮ್ಮ ಎಲ್ಲಾ scheduled tasks complete ಆಗಿವೆ. ಈಗ ನಾಳೆಯ priorities check ಮಾಡಬಹುದು.`;
        case "hi-IN":
          return `बहुत बढ़िया ${firstName}! आज के आपके सभी scheduled tasks complete हो गए हैं। अब आप कल की priorities देख सकते हैं।`;
        case "ta-IN":
          return `சிறப்பு ${firstName}! இன்றைய உங்கள் அனைத்து scheduled tasks-ம் complete ஆகிவிட்டன. நாளைக்கான priorities-ஐ பார்க்கலாம்.`;
        case "te-IN":
          return `అద్భుతం ${firstName}! ఈరోజు మీ scheduled tasks అన్నీ complete అయ్యాయి. ఇప్పుడు రేపటి priorities చూడవచ్చు.`;
        default:
          return `Great work! You have completed all your scheduled tasks for today. You can now review tomorrow's priorities.`;
      }

    case "follow_up":
      switch (lang) {
        case "kn-IN":
          return `${firstName}, ನೀವು "${params.prereqTitle}" complete ಮಾಡಿದ್ದೀರಿ. ಮುಂದುವರಿಯುವ ಮೊದಲು ${params.colleagueName} ಅವರೊಂದಿಗೆ follow-up (${params.followUpDesc}) ಮಾಡಿ.`;
        case "hi-IN":
          return `${firstName}, आपने "${params.prereqTitle}" complete कर लिया है। आगे बढ़ने से पहले ${params.colleagueName} के साथ follow-up (${params.followUpDesc}) करें।`;
        case "ta-IN":
          return `${firstName}, நீங்கள் "${params.prereqTitle}" complete செய்துவிட்டீர்கள். தொடரும் முன் ${params.colleagueName}-உடன் follow-up (${params.followUpDesc}) செய்யுங்கள்.`;
        case "te-IN":
          return `${firstName}, మీరు "${params.prereqTitle}" complete చేశారు. కొనసాగే ముందు ${params.colleagueName} తో follow-up (${params.followUpDesc}) చేయండి.`;
        default:
          return `${firstName}, you have completed "${params.prereqTitle}". Before continuing, follow up with ${params.colleagueName}: ${params.followUpDesc}.`;
      }

    case "next_action":
      switch (lang) {
        case "kn-IN":
          return `ಶಭಾಷ್! "${params.prereqTitle}" complete ಆಗಿದೆ. ನಿಮ್ಮ ಮುಂದಿನ activity "${title}" ಇಂದು ${time} ಗಂಟೆಗೆ ಇದೆ.`;
        case "hi-IN":
          return `बहुत बढ़िया! "${params.prereqTitle}" complete हो गया है। आपकी अगली activity "${title}" आज ${time} बजे है।`;
        case "ta-IN":
          return `நன்று! "${params.prereqTitle}" complete ஆகிவிட்டது. உங்கள் அடுத்த activity "${title}" இன்று ${time} மணிக்கு உள்ளது.`;
        case "te-IN":
          return `బాగుంది! "${params.prereqTitle}" complete అయింది. మీ తదుపరి activity "${title}" ఈరోజు ${time} గంటలకు ఉంది.`;
        default:
          return `Well done! You have completed "${params.prereqTitle}". Your next activity is "${title}" at ${time} today.`;
      }

    case "next_action_clear":
      switch (lang) {
        case "kn-IN":
          return `ಶಭಾಷ್! "${params.prereqTitle}" complete ಆಗಿದೆ. ಇಂದಿಗೆ ಬೇರೆ scheduled tasks ಇಲ್ಲ.`;
        case "hi-IN":
          return `बहुत बढ़िया! "${params.prereqTitle}" complete हो गया है। आज के लिए और कोई scheduled tasks नहीं हैं।`;
        case "ta-IN":
          return `நன்று! "${params.prereqTitle}" complete ஆகிவிட்டது. இன்று வேறு scheduled tasks இல்லை.`;
        case "te-IN":
          return `బాగుంది! "${params.prereqTitle}" complete అయింది. ఈరోజు మరే scheduled tasks లేవు.`;
        default:
          return `Well done! You have completed "${params.prereqTitle}". You have no more scheduled tasks remaining for today.`;
      }

    case "dependency_unblocked_self":
      switch (lang) {
        case "kn-IN":
          return `${firstName}, "${title}" task ನ ಎಲ್ಲಾ dependencies complete ಆಗಿವೆ. ಈಗ ನೀವು ಅದನ್ನು start ಮಾಡಬಹುದು.`;
        case "hi-IN":
          return `${firstName}, "${title}" task की सभी dependencies complete हो गई हैं। अब आप इसे शुरू कर सकते हैं।`;
        case "ta-IN":
          return `${firstName}, "${title}" task-க்கான அனைத்து dependencies-ம் complete ஆகிவிட்டன. இப்போது தொடங்கலாம்.`;
        case "te-IN":
          return `${firstName}, "${title}" task యొక్క అన్ని dependencies complete అయ్యాయి. ఇప్పుడు మీరు దీనిని ప్రారంభించవచ్చు.`;
        default:
          return `${firstName}, all dependencies for "${title}" are now complete. You can proceed with it.`;
      }

    case "dependency_unblocked_colleague":
      switch (lang) {
        case "kn-IN":
          return `${firstName}, ${params.colleagueName} ಅವರು "${params.prereqTitle}" complete ಮಾಡಿದ್ದಾರೆ, ಆದ್ದರಿಂದ ನಿಮ್ಮ "${title}" task ಈಗ unblock ಆಗಿದೆ.`;
        case "hi-IN":
          return `${firstName}, ${params.colleagueName} ने "${params.prereqTitle}" complete कर दिया है, इसलिए आपका "${title}" task अब unblock हो गया है।`;
        case "ta-IN":
          return `${firstName}, ${params.colleagueName} "${params.prereqTitle}"-ஐ complete செய்துவிட்டார், எனவே உங்கள் "${title}" task இப்போது unblock ஆகிவிட்டது.`;
        case "te-IN":
          return `${firstName}, ${params.colleagueName} "${params.prereqTitle}" complete చేశారు, కాబట్టి మీ "${title}" task ఇప్పుడు unblock అయింది.`;
        default:
          return `${firstName}, ${params.colleagueName} completed "${params.prereqTitle}", so your dependent task "${title}" is now unblocked.`;
      }

    case "friday_morning":
      switch (lang) {
        case "kn-IN":
          return `ಶುಭೋದಯ ${firstName}! ಇಂದು Friday, ವಾರದ ಕೊನೆಯ working day. ನೀವು ${params.totalCount} ರಲ್ಲಿ ${params.completedCount} tasks complete ಮಾಡಿದ್ದೀರಿ, ${params.pendingCount} task pending ಇವೆ. ${endTime} ಒಳಗೆ complete ಮಾಡಿ weekly progress report submit ಮಾಡಿ.`;
        case "hi-IN":
          return `सुप्रभात ${firstName}! आज Friday है, सप्ताह का आखिरी working day। आपने ${params.totalCount} में से ${params.completedCount} tasks complete किए हैं और ${params.pendingCount} pending हैं। ${endTime} से पहले पूरा करके weekly progress report submit करें।`;
        case "ta-IN":
          return `காலை வணக்கம் ${firstName}! இன்று Friday, வாரத்தின் கடைசி working day. ${params.totalCount}-ல் ${params.completedCount} tasks complete செய்துள்ளீர்கள், ${params.pendingCount} pending உள்ளன. ${endTime} முன் முடித்து weekly progress report submit செய்யுங்கள்.`;
        case "te-IN":
          return `శుభోదయం ${firstName}! ఈరోజు Friday, వారం చివరి working day. మీరు ${params.totalCount} లో ${params.completedCount} tasks complete చేశారు, ${params.pendingCount} pending ఉన్నాయి. ${endTime} లోపు పూర్తి చేసి weekly progress report submit చేయండి.`;
        default:
          return `Good morning ${firstName}! It is Friday, the last working day of the week. You have completed ${params.completedCount} out of ${params.totalCount} assigned tasks. ${params.pendingCount} ${params.pendingCount === 1 ? "task is" : "tasks are"} still pending. Let's try to complete them before ${endTime} and submit your weekly progress report to your team lead.`;
      }

    case "friday_closing_pending":
      switch (lang) {
        case "kn-IN":
          return `ನಿಮ್ಮ workday ಮುಗಿಯುತ್ತಿದೆ. ಈ ವಾರ ${params.totalCount} ರಲ್ಲಿ ${params.completedCount} tasks complete ಆಗಿವೆ. ಬಾಕಿ tasks carry forward ಮಾಡಿ weekly progress report submit ಮಾಡಿ.`;
        case "hi-IN":
          return `आपका workday समाप्त होने वाला है। इस सप्ताह ${params.totalCount} में से ${params.completedCount} tasks complete हुए हैं। कृपया बाकी tasks carry forward करके weekly progress report submit करें।`;
        case "ta-IN":
          return `உங்கள் workday முடியப்போகிறது. இந்த வாரம் ${params.totalCount}-ல் ${params.completedCount} tasks complete ஆகியுள்ளன. மீதமுள்ள tasks-ஐ carry forward செய்து weekly progress report submit செய்யுங்கள்.`;
        case "te-IN":
          return `మీ workday ముగియనుంది. ఈ వారం ${params.totalCount} లో ${params.completedCount} tasks complete అయ్యాయి. దయచేసి మిగిలిన tasks carry forward చేసి weekly progress report submit చేయండి.`;
        default:
          return `Your workday is almost over. You completed ${params.completedCount} of ${params.totalCount} tasks this week. Please complete or carry forward your remaining ${params.pendingCount} task(s) and submit your weekly progress report before signing off.`;
      }

    case "friday_closing_done":
      switch (lang) {
        case "kn-IN":
          return `ಶಭಾಷ್ ${firstName}! ಈ ವಾರದ ಎಲ್ಲಾ ${params.totalCount} tasks complete ಆಗಿವೆ. Sign off ಮಾಡುವ ಮೊದಲು weekly progress report submit ಮಾಡಿ.`;
        case "hi-IN":
          return `बहुत बढ़िया ${firstName}! इस सप्ताह के सभी ${params.totalCount} tasks complete हो गए हैं। Sign off करने से पहले weekly progress report submit करें।`;
        case "ta-IN":
          return `சிறப்பு ${firstName}! இந்த வாரத்தின் அனைத்து ${params.totalCount} tasks-ம் complete ஆகிவிட்டன. Sign off முன் weekly progress report submit செய்யுங்கள்.`;
        case "te-IN":
          return `అద్భుతం ${firstName}! ఈ వారం అన్ని ${params.totalCount} tasks complete అయ్యాయి. Sign off ముందు weekly progress report submit చేయండి.`;
        default:
          return `Your workday is almost over. All ${params.totalCount} tasks are complete—please submit your weekly progress report before signing off.`;
      }

    case "weekly_summary":
      switch (lang) {
        case "kn-IN":
          return `${firstName} ಅವರ Weekly Summary (${params.weekStart} – ${params.weekEnd}): ${params.totalCount} ರಲ್ಲಿ ${params.completedCount} tasks complete, ${params.pendingCount} pending (${params.overdueCount} overdue), ${params.followUpsDone} follow-ups complete.${params.pendingCount ? ` Carried forward: ${items}.` : " ಎಲ್ಲಾ weekly priorities complete ಆಗಿವೆ!"}`;
        case "hi-IN":
          return `${firstName} की Weekly Summary (${params.weekStart} – ${params.weekEnd}): ${params.totalCount} में से ${params.completedCount} tasks complete, ${params.pendingCount} pending (${params.overdueCount} overdue), ${params.followUpsDone} follow-ups complete.${params.pendingCount ? ` Carried forward: ${items}.` : " सभी weekly priorities complete हो गई हैं!"}`;
        case "ta-IN":
          return `${firstName}-ன் Weekly Summary (${params.weekStart} – ${params.weekEnd}): ${params.totalCount}-ல் ${params.completedCount} tasks complete, ${params.pendingCount} pending (${params.overdueCount} overdue), ${params.followUpsDone} follow-ups complete.${params.pendingCount ? ` Carried forward: ${items}.` : " அனைத்து weekly priorities-ம் complete!"}`;
        case "te-IN":
          return `${firstName} యొక్క Weekly Summary (${params.weekStart} – ${params.weekEnd}): ${params.totalCount} లో ${params.completedCount} tasks complete, ${params.pendingCount} pending (${params.overdueCount} overdue), ${params.followUpsDone} follow-ups complete.${params.pendingCount ? ` Carried forward: ${items}.` : " అన్ని weekly priorities complete అయ్యాయి!"}`;
        default:
          return `${firstName}'s Weekly Summary (${params.weekStart} to ${params.weekEnd}): ${params.completedCount} of ${params.totalCount} tasks completed, ${params.pendingCount} pending (${params.overdueCount} overdue), ${params.followUpsDone} follow-ups completed. ${params.pendingCount ? `Carried forward: ${items}.` : "All weekly priorities are complete!"}`;
      }

    case "motivational_friday":
      switch (lang) {
        case "kn-IN":
          return `Weekend ಹತ್ತಿರದಲ್ಲಿದೆ! ಉಳಿದ priorities complete ಮಾಡಿ ಚೆನ್ನಾಗಿ ವಿಶ್ರಾಂತಿ ಪಡೆಯಿರಿ.`;
        case "hi-IN":
          return `Weekend बिल्कुल करीब है! अपनी बाकी priorities complete करें और अच्छे break का आनंद लें।`;
        case "ta-IN":
          return `Weekend நெருங்கிவிட்டது! மீதமுள்ள priorities-ஐ complete செய்து நல்ல ஓய்வு எடுங்கள்.`;
        case "te-IN":
          return `Weekend దగ్గరలోనే ఉంది! మిగిలిన priorities complete చేసి మంచి విశ్రాంతి తీసుకోండి.`;
        default:
          return `Your weekend is just around the corner! Complete your remaining priorities and enjoy a well-deserved break.`;
      }

    case "motivational_general":
    default: {
      const idx = (params.dayIndex ?? 0) % 2;
      switch (lang) {
        case "kn-IN":
          return idx === 0
            ? `ನೀವು ಉತ್ತಮ progress ಮಾಡುತ್ತಿದ್ದೀರಿ. ಹೀಗೆಯೇ ಮುಂದುವರಿಸಿ!`
            : `ಒಂದೊಂದೇ task complete ಮಾಡಿ—ನೀವು ಗುರಿಯ ಹತ್ತಿರದಲ್ಲಿದ್ದೀರಿ!`;
        case "hi-IN":
          return idx === 0
            ? `आप बहुत अच्छी progress कर रहे हैं। इसी तरह जारी रखें!`
            : `एक-एक करके task पूरा करें—आप लक्ष्य के बहुत करीब हैं!`;
        case "ta-IN":
          return idx === 0
            ? `நீங்கள் சிறப்பாக progress செய்து வருகிறீர்கள். தொடர்ந்து முன்னேறுங்கள்!`
            : `ஒவ்வொரு task-ஆக complete செய்யுங்கள்—இலக்கை நெருங்கிவிட்டீர்கள்!`;
        case "te-IN":
          return idx === 0
            ? `మీరు చాలా మంచి progress సాధిస్తున్నారు. ఇలాగే కొనసాగించండి!`
            : `ఒక్కొక్క task చొప్పున complete చేయండి—మీరు లక్ష్యానికి దగ్గరగా ఉన్నారు!`;
        default:
          return idx === 0
            ? `You're making good progress. Keep going!`
            : `One task at a time. You're almost there!`;
      }
    }
  }
}
