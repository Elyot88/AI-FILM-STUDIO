-- AI FILM STUDIO : table des films (Supabase / PostgreSQL)
-- A executer une fois dans Supabase > SQL Editor.
create table if not exists public.film_projects (
  id text primary key,
  title text not null,
  status text not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists film_projects_updated_at on public.film_projects (updated_at desc);
-- Acces serveur uniquement (cle service_role) : RLS active, aucune policy publique.
alter table public.film_projects enable row level security;
