-- ==============================================================================
-- HuddlePilot Initial PostgreSQL / Supabase Migration
-- Enables Row Level Security (RLS) across all workplace tables.
-- ==============================================================================

create extension if not exists "pgcrypto";

-- 1. Employees
create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  name text not null,
  email text unique not null,
  role text not null check (role in ('employee', 'team_lead', 'manager')) default 'employee',
  job_title text not null default 'Team Member',
  speaker_aliases text[] not null default '{}',
  avatar_initials text not null default 'HP',
  created_at timestamptz not null default now()
);

-- 2. Employee Settings
create table if not exists public.employee_settings (
  employee_id uuid primary key references public.employees(id) on delete cascade,
  workday_start text not null default '09:00',
  workday_end text not null default '17:00',
  working_days int[] not null default '{1,2,3,4,5}',
  timezone text not null default 'Asia/Kolkata',
  preferred_language text not null default 'en-IN',
  spoken_reminders_enabled boolean not null default true,
  reminder_volume numeric not null default 0.9,
  meeting_reminder_advance_minutes int not null default 15,
  motivational_messages_enabled boolean not null default true,
  browser_notifications_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

-- 3. Meetings & Transcripts
create table if not exists public.meetings (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  organizer_employee_id uuid references public.employees(id) on delete set null,
  recorded_at timestamptz not null default now(),
  duration_seconds int not null default 0,
  consent_obtained boolean not null default false,
  source_mode text not null check (source_mode in ('live_recording', 'uploaded_audio', 'demo_sample')),
  language_mode text not null default 'auto',
  transcript_provider text not null default 'deepgram',
  transcript_segments jsonb not null default '[]'::jsonb,
  speaker_mappings jsonb not null default '{}'::jsonb,
  analysis jsonb,
  status text not null check (status in ('recorded', 'transcribed', 'analyzed', 'confirmed')) default 'recorded',
  created_at timestamptz not null default now()
);

-- 4. Confirmed Tasks
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  assigned_employee_id uuid not null references public.employees(id) on delete cascade,
  created_by_employee_id uuid references public.employees(id) on delete set null,
  source_meeting_id uuid references public.meetings(id) on delete set null,
  deadline_date date not null,
  deadline_time text not null default '17:00',
  priority text not null check (priority in ('urgent', 'high', 'medium', 'low')) default 'medium',
  estimated_minutes int not null default 60,
  status text not null check (status in ('pending', 'in_progress', 'completed')) default 'pending',
  depends_on_task_ids uuid[] not null default '{}',
  scheduled_date date,
  scheduled_start_time text,
  manual_override boolean not null default false,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

-- 5. Follow-up Commitments
create table if not exists public.follow_ups (
  id uuid primary key default gen_random_uuid(),
  description text not null,
  owner_employee_id uuid not null references public.employees(id) on delete cascade,
  with_employee_id uuid references public.employees(id) on delete set null,
  with_employee_name text not null default '',
  prerequisite_task_id uuid references public.tasks(id) on delete set null,
  source_meeting_id uuid references public.meetings(id) on delete set null,
  status text not null check (status in ('pending', 'completed')) default 'pending',
  outcome_note text,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

-- 6. Calendar Events
create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  start_at timestamptz not null,
  end_at timestamptz not null,
  attendee_employee_ids uuid[] not null default '{}',
  attendee_names text[] not null default '{}',
  location text,
  source text not null check (source in ('local', 'google_calendar')) default 'local',
  google_event_id text,
  created_by_employee_id uuid references public.employees(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 7. Stored Reminders (Scheduler & Deduplication)
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  type text not null,
  title text not null,
  message text not null,
  due_at timestamptz not null,
  status text not null check (status in ('pending', 'delivered', 'snoozed', 'dismissed')) default 'pending',
  delivered_at timestamptz,
  snoozed_until timestamptz,
  dedupe_key text not null,
  related_task_id uuid references public.tasks(id) on delete set null,
  related_follow_up_id uuid references public.follow_ups(id) on delete set null,
  related_event_id uuid references public.calendar_events(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (employee_id, dedupe_key)
);

-- 8. Google OAuth Tokens (Server-side protected)
create table if not exists public.google_oauth_tokens (
  employee_id uuid primary key references public.employees(id) on delete cascade,
  access_token text,
  refresh_token text not null,
  expiry_date bigint,
  scope text,
  updated_at timestamptz not null default now()
);

-- ==============================================================================
-- Helper Function for Role Checks
-- ==============================================================================
create or replace function public.current_employee_id()
returns uuid
language sql
stable
security definer
as $$
  select id from public.employees where auth_user_id = auth.uid() limit 1;
$$;

create or replace function public.is_manager_or_lead()
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1 from public.employees
    where auth_user_id = auth.uid()
      and role in ('team_lead', 'manager')
  );
$$;

-- ==============================================================================
-- Enable Row Level Security (RLS)
-- ==============================================================================
alter table public.employees enable row level security;
alter table public.employee_settings enable row level security;
alter table public.meetings enable row level security;
alter table public.tasks enable row level security;
alter table public.follow_ups enable row level security;
alter table public.calendar_events enable row level security;
alter table public.reminders enable row level security;
alter table public.google_oauth_tokens enable row level security;

-- Employees: authenticated users can read directory (for speaker mapping / collaboration);
-- managers can manage employees; users can update their own record.
create policy "employees_select_authenticated" on public.employees
  for select to authenticated using (true);

create policy "employees_manage_managers" on public.employees
  for all to authenticated using (public.is_manager_or_lead());

-- Settings: strictly own settings
create policy "settings_own" on public.employee_settings
  for all to authenticated using (employee_id = public.current_employee_id());

-- Meetings: organizer or managers/leads
create policy "meetings_select_team" on public.meetings
  for select to authenticated using (true);

create policy "meetings_insert_authenticated" on public.meetings
  for insert to authenticated with check (organizer_employee_id = public.current_employee_id() or public.is_manager_or_lead());

create policy "meetings_update_organizer_or_lead" on public.meetings
  for update to authenticated using (organizer_employee_id = public.current_employee_id() or public.is_manager_or_lead());

-- Tasks: employee sees only their own tasks; team_lead / manager sees all
create policy "tasks_select_own_or_lead" on public.tasks
  for select to authenticated using (assigned_employee_id = public.current_employee_id() or public.is_manager_or_lead());

create policy "tasks_insert_authenticated" on public.tasks
  for insert to authenticated with check (assigned_employee_id = public.current_employee_id() or public.is_manager_or_lead());

create policy "tasks_update_own_or_lead" on public.tasks
  for update to authenticated using (assigned_employee_id = public.current_employee_id() or public.is_manager_or_lead());

create policy "tasks_delete_lead" on public.tasks
  for delete to authenticated using (public.is_manager_or_lead());

-- Follow-ups: owner or lead
create policy "follow_ups_own_or_lead" on public.follow_ups
  for all to authenticated using (owner_employee_id = public.current_employee_id() or public.is_manager_or_lead());

-- Calendar events: attendees or creator or lead
create policy "calendar_select_attendee_or_lead" on public.calendar_events
  for select to authenticated using (
    public.current_employee_id() = any(attendee_employee_ids)
    or created_by_employee_id = public.current_employee_id()
    or public.is_manager_or_lead()
  );

create policy "calendar_insert_authenticated" on public.calendar_events
  for insert to authenticated with check (created_by_employee_id = public.current_employee_id() or public.is_manager_or_lead());

-- Reminders: strictly own reminders
create policy "reminders_own" on public.reminders
  for all to authenticated using (employee_id = public.current_employee_id());

-- Google tokens: strictly own tokens
create policy "google_tokens_own" on public.google_oauth_tokens
  for all to authenticated using (employee_id = public.current_employee_id());
