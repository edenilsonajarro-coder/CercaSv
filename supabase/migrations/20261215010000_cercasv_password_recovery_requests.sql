begin;

create table if not exists public.cercasv_password_recovery_requests (
  id uuid primary key default gen_random_uuid(),
  request_email text not null check (char_length(request_email) between 3 and 254),
  user_id uuid,
  request_ip_hash text not null,
  status text not null default 'pending'
    check (status in ('pending','rejected','reset_issued','completed')),
  created_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  verification_method text check (verification_method in ('phone_call','in_person')),
  completed_at timestamptz
);

create index if not exists cercasv_password_recovery_email_created_idx
  on public.cercasv_password_recovery_requests (request_email, created_at desc);
create index if not exists cercasv_password_recovery_ip_created_idx
  on public.cercasv_password_recovery_requests (request_ip_hash, created_at desc);
create index if not exists cercasv_password_recovery_status_created_idx
  on public.cercasv_password_recovery_requests (status, created_at desc);
create unique index if not exists cercasv_password_recovery_one_pending_email_idx
  on public.cercasv_password_recovery_requests (request_email)
  where status = 'pending';

alter table public.cercasv_password_recovery_requests enable row level security;
revoke all on public.cercasv_password_recovery_requests from public, anon, authenticated;
grant all on public.cercasv_password_recovery_requests to service_role;

comment on table public.cercasv_password_recovery_requests is
'Private recovery queue. Only the password-reset Edge Function using service_role may read or mutate requests.';

commit;
