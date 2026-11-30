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

## Database Setup (Supabase)

To connect a live Supabase project:
1. Create a Supabase project and set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`.
2. Set `HUDDLEPILOT_DEMO_MODE=false`.
3. Apply `supabase/migrations/001_initial_schema.sql` via the Supabase SQL Editor or CLI (`supabase db push`).
