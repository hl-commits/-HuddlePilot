# HuddlePilot – Your Voice-Powered AI Workplace Agent

HuddlePilot listens to workplace conversations, understands who must do what, creates an achievable daily & weekly work plan, tracks progress, and proactively reminds each employee what they need to do next through natural voice.

## Technology Stack

- **Framework**: Next.js 15 (App Router, TypeScript)
- **Styling & Icons**: Tailwind CSS v4 + Lucide React
- **Database & Auth**: Supabase PostgreSQL + RLS (`supabase/migrations/001_initial_schema.sql`), with local JSON persistence (`data/huddlepilot-demo.json`) for zero-key Demo Mode
- **Speech-to-Text**: Deepgram Nova-2 (diarization + multilingual detection) + browser Web Speech API fallback
- **Meeting Intelligence & Voice Intent**: OpenAI / Gemini server-side LLM, with a deterministic local multilingual analyzer for offline Demo Mode
- **Voice Output**: Browser `SpeechSynthesis` + Web Audio chime + browser `Notification` API
- **Google Workspace**: Google Calendar, Google Sheets, and Google Docs via `googleapis`

## Quick Start (Windows PowerShell)

1. Copy `.env.example` to `.env.local` (all external API keys are optional—Demo Mode works locally out of the box):

```powershell
Copy-Item .env.example .env.local
```

2. Install dependencies:

```powershell
npm install
```

3. Run verification tests & typecheck:

```powershell
npm test
npm run typecheck
```

4. Start the development server (or production build):

```powershell
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Production Run

```powershell
npm run build
npm run start
```

### Docker Compose

```powershell
docker compose up --build
```

## Pilot – Hands-Free Desktop Assistant

Pilot runs in the background on Windows and talks to you. You don't need to open the website or type anything.

1. **Turn on the laptop.** Pilot starts at login (once installed) and says *"Pilot is ready."*
2. **Press `Ctrl + Alt + P` from any window**, wait for the beep, then speak your request. Pilot only uses the microphone after you press the shortcut. Pressing it while Pilot is talking stops it and starts listening.
3. **What you can say:**
   - *"Brief me"*: the meetings and tasks completed on the **last working day**, tasks still open, and today's meetings, deadlines and follow-ups.
   - *"Finalize API documentation is done"* / *"I finished the API testing"* / *"Mark the login page as done"* → the task is ticked in HuddlePilot.
   - *"What's pending?"*, *"Undo"*
   - Any other HuddlePilot voice command (*"Schedule a meeting with Priya tomorrow at 3"*, *"What meetings do I have tomorrow?"*). When Pilot asks you to confirm, answer *yes* or *no* after the beep.
4. **Auto-detection.** Every 10 minutes Pilot checks this laptop for finished work:
   - a **git commit** whose message matches a task (or contains its id, e.g. `task-6`) → the task is ticked automatically and Pilot tells you (*"say undo if that was wrong"*);
   - a **saved file** whose name matches a task → Pilot asks *"Is it done?"* and you answer yes or no.
   Configure what it watches with `JARVIS_GIT_REPOS` / `JARVIS_WATCH_FOLDERS` in `.env.local`.

Pilot runs hidden, with only an icon in the system tray (right-click it: *Talk to Pilot*, *Brief me now*, *Test microphone*, *Open HuddlePilot*, *Open log*, *Exit Pilot*). The shortcut works from any window. To use a different shortcut, run `.\jarvis\start-jarvis.ps1 -Hotkey "Ctrl+Shift+Space"`.

Pilot uses the speech recognizer and voices built into Windows, so it works offline with no API keys.

```powershell
# Try it now (starts the server if it isn't running):
powershell -ExecutionPolicy Bypass -File .\jarvis\start-jarvis.ps1

# Start automatically at every login (Startup-folder shortcut, no admin needed):
powershell -ExecutionPolicy Bypass -File .\jarvis\install-startup.ps1

# Remove from login:
powershell -ExecutionPolicy Bypass -File .\jarvis\uninstall-startup.ps1

# Test without a microphone (type what you would say):
powershell -ExecutionPolicy Bypass -File .\jarvis\jarvis.ps1 -TextMode
```

API used by the agent: `GET /api/jarvis/briefing`, `POST /api/jarvis/command` (`{ text }` or `{ confirm, decision }`), `POST /api/jarvis/auto-check`. The log is in `data/jarvis.log`.

## Database Setup (Supabase)

To connect a live Supabase project:
1. Create a Supabase project and set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`.
2. Set `HUDDLEPILOT_DEMO_MODE=false`.
3. Apply `supabase/migrations/001_initial_schema.sql` via the Supabase SQL Editor or CLI (`supabase db push`).
