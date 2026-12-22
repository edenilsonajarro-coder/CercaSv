-- Publish buyer-owned delivery confirmation code changes for live buyer order refresh.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'delivery_confirmation_codes'
  ) then
    alter publication supabase_realtime add table public.delivery_confirmation_codes;
  end if;
end
$$;
