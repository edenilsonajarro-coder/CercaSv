do $$
begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='courier_presence') then
  alter publication supabase_realtime add table public.courier_presence;
 end if;
end $$;
