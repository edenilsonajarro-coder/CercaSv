do $$
declare
  pol record;
  v_roles text;
  v_command text;
  v_sql text;
  v_qual text;
  v_check text;
begin
  for pol in
    select p.oid, n.nspname as schemaname, c.relname as tablename,
           p.polname as policyname, p.polcmd, p.polpermissive,
           p.polroles, pg_get_expr(p.polqual,p.polrelid) as qual,
           pg_get_expr(p.polwithcheck,p.polrelid) as with_check
    from pg_policy p
    join pg_class c on c.oid=p.polrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public'
      and (coalesce(pg_get_expr(p.polqual,p.polrelid),'') like '%auth.uid()%'
        or coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'') like '%auth.uid()%')
  loop
    select string_agg(case when r=0 then 'public' else quote_ident(pg_get_userbyid(r)) end, ', ')
      into v_roles from unnest(pol.polroles) as r;
    v_command := case pol.polcmd when 'r' then 'SELECT' when 'a' then 'INSERT'
      when 'w' then 'UPDATE' when 'd' then 'DELETE' else 'ALL' end;
    v_qual := pol.qual;
    v_check := pol.with_check;
    if v_qual is not null then v_qual := replace(v_qual, 'auth.uid()', '(SELECT auth.uid())'); end if;
    if v_check is not null then v_check := replace(v_check, 'auth.uid()', '(SELECT auth.uid())'); end if;
    execute format('drop policy %I on %I.%I',pol.policyname,pol.schemaname,pol.tablename);
    v_sql := format('create policy %I on %I.%I as %s for %s to %s',
      pol.policyname,pol.schemaname,pol.tablename,
      case when pol.polpermissive then 'permissive' else 'restrictive' end,
      v_command,coalesce(v_roles,'public'));
    if v_qual is not null then v_sql := v_sql || format(' using (%s)',v_qual); end if;
    if v_check is not null then v_sql := v_sql || format(' with check (%s)',v_check); end if;
    execute v_sql;
  end loop;
end $$;