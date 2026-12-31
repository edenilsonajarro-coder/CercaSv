begin;
alter table public.territorios drop constraint if exists territorios_tipo_check;
alter table public.territorios add constraint territorios_tipo_check check (tipo = any (array['departamento','municipio','distrito','zona']));
alter table public.territorios drop constraint if exists territorios_parent_by_type;
alter table public.territorios add constraint territorios_parent_by_type check ((tipo='departamento' and parent_id is null) or (tipo in ('municipio','zona','distrito') and parent_id is not null));
insert into public.territorios(tipo,nombre,codigo,activo,orden) values
('departamento','Ahuachapán','ahuachapan',false,1),('departamento','Santa Ana','santa-ana',false,2),('departamento','Sonsonate','sonsonate',false,3),('departamento','Chalatenango','chalatenango',false,4),('departamento','La Libertad','la-libertad',false,5),('departamento','San Salvador','san-salvador',false,6),('departamento','Cuscatlán','cuscatlan',false,7),('departamento','La Paz','la-paz',false,8),('departamento','San Vicente','san-vicente',false,9),('departamento','Usulután','usulutan',false,10),('departamento','San Miguel','san-miguel',false,11),('departamento','Morazán','morazan',false,12),('departamento','La Unión','la-union',false,13)
on conflict(codigo) do update set nombre=excluded.nombre,activo=false,orden=excluded.orden;
update public.territorios set activo=true,orden=14 where codigo='cabanas';
with m(dept,nombre,codigo,activo,orden) as (values
('ahuachapan','Ahuachapán Norte','ahuachapan-norte',false,1),('ahuachapan','Ahuachapán Centro','ahuachapan-centro',false,2),('ahuachapan','Ahuachapán Sur','ahuachapan-sur',false,3),
('san-salvador','San Salvador Norte','san-salvador-norte',false,1),('san-salvador','San Salvador Oeste','san-salvador-oeste',false,2),('san-salvador','San Salvador Este','san-salvador-este',false,3),('san-salvador','San Salvador Centro','san-salvador-centro',false,4),('san-salvador','San Salvador Sur','san-salvador-sur',false,5),
('la-libertad','La Libertad Norte','la-libertad-norte',false,1),('la-libertad','La Libertad Centro','la-libertad-centro',false,2),('la-libertad','La Libertad Oeste','la-libertad-oeste',false,3),('la-libertad','La Libertad Este','la-libertad-este',false,4),('la-libertad','La Libertad Costa','la-libertad-costa',false,5),('la-libertad','La Libertad Sur','la-libertad-sur',false,6),
('chalatenango','Chalatenango Norte','chalatenango-norte',false,1),('chalatenango','Chalatenango Centro','chalatenango-centro',false,2),('chalatenango','Chalatenango Sur','chalatenango-sur',false,3),
('cuscatlan','Cuscatlán Norte','cuscatlan-norte',false,1),('cuscatlan','Cuscatlán Sur','cuscatlan-sur',false,2),
('cabanas','Cabañas Este','cabanas-este',true,1),('cabanas','Cabañas Oeste','cabanas-oeste',true,2),
('la-paz','La Paz Oeste','la-paz-oeste',false,1),('la-paz','La Paz Centro','la-paz-centro',false,2),('la-paz','La Paz Este','la-paz-este',false,3),
('la-union','La Unión Norte','la-union-norte',false,1),('la-union','La Unión Sur','la-union-sur',false,2),
('usulutan','Usulután Norte','usulutan-norte',false,1),('usulutan','Usulután Este','usulutan-este',false,2),('usulutan','Usulután Oeste','usulutan-oeste',false,3),
('sonsonate','Sonsonate Norte','sonsonate-norte',false,1),('sonsonate','Sonsonate Centro','sonsonate-centro',false,2),('sonsonate','Sonsonate Este','sonsonate-este',false,3),('sonsonate','Sonsonate Oeste','sonsonate-oeste',false,4),
('santa-ana','Santa Ana Norte','santa-ana-norte',false,1),('santa-ana','Santa Ana Centro','santa-ana-centro',false,2),('santa-ana','Santa Ana Este','santa-ana-este',false,3),('santa-ana','Santa Ana Oeste','santa-ana-oeste',false,4),
('san-vicente','San Vicente Norte','san-vicente-norte',false,1),('san-vicente','San Vicente Sur','san-vicente-sur',false,2),
('san-miguel','San Miguel Norte','san-miguel-norte',false,1),('san-miguel','San Miguel Centro','san-miguel-centro',false,2),('san-miguel','San Miguel Oeste','san-miguel-oeste',false,3),
('morazan','Morazán Norte','morazan-norte',false,1),('morazan','Morazán Sur','morazan-sur',false,2))
insert into public.territorios(parent_id,tipo,nombre,codigo,activo,orden)
select d.id,'municipio',m.nombre,m.codigo,m.activo,m.orden from m join public.territorios d on d.codigo=m.dept and d.tipo='departamento'
on conflict(codigo) do update set parent_id=excluded.parent_id,nombre=excluded.nombre,activo=excluded.activo,orden=excluded.orden,tipo='municipio';
update public.territorios t set tipo='distrito',parent_id=case when t.nombre in ('Cinquera','Ilobasco','Jutiapa','Tejutepeque') then (select id from public.territorios where codigo='cabanas-oeste') when t.nombre in ('Dolores','Guacotecti','San Isidro','Sensuntepeque','Victoria') then (select id from public.territorios where codigo='cabanas-este') end,activo=true
where t.tipo='municipio' and t.parent_id=(select id from public.territorios where codigo='cabanas') and t.nombre in ('Cinquera','Dolores','Guacotecti','Ilobasco','Jutiapa','San Isidro','Sensuntepeque','Tejutepeque','Victoria');
update public.negocios_cobertura set territorio_id=(select id from public.territorios where codigo='cabanas-oeste') where territorio_id=(select id from public.territorios where codigo='cabanas-ilobasco');
commit;