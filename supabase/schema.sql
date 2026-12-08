-- Daydream schema. Run this whole file in Supabase > SQL Editor.

create table if not exists public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject text not null,
  hours numeric not null check (hours > 0),
  note text default '',
  session_date date not null default current_date,
  created_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  task_date date not null,
  priority text not null default 'medium',
  category text not null default 'Personal',
  completed boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.deadlines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  subject text not null,
  type text not null default 'Exam',
  due_date date not null,
  priority text not null default 'Medium',
  completed boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  completed_date date,            -- habit is "done today" when this equals today
  created_at timestamptz not null default now()
);

create table if not exists public.memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  storage_path text not null,
  caption text default '',
  memory_date date not null,
  created_at timestamptz not null default now()
);

create index if not exists study_sessions_user_idx on public.study_sessions(user_id, session_date desc);
create index if not exists tasks_user_idx on public.tasks(user_id, task_date);
create index if not exists deadlines_user_idx on public.deadlines(user_id, due_date);
create index if not exists habits_user_idx on public.habits(user_id);
create index if not exists memories_user_idx on public.memories(user_id, memory_date desc);

-- Row Level Security: every user can only touch their own rows
do $$
declare t text;
begin
  foreach t in array array['study_sessions','tasks','deadlines','habits','memories'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
       using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- Private storage bucket for memory photos
insert into storage.buckets (id, name, public)
values ('memories', 'memories', false)
on conflict (id) do nothing;

drop policy if exists "memories read own" on storage.objects;
drop policy if exists "memories insert own" on storage.objects;
drop policy if exists "memories delete own" on storage.objects;

create policy "memories read own" on storage.objects for select to authenticated
  using (bucket_id = 'memories' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "memories insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'memories' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "memories delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'memories' and (storage.foldername(name))[1] = auth.uid()::text);
