do $publication$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'delivery_assignments'
     ) then
    alter publication supabase_realtime add table public.delivery_assignments;
  end if;
end;
$publication$;
