-- Estado de seguridad de la base, en texto estable: una línea por objeto, siempre en el mismo orden.
--
-- Sirve para comparar el proyecto real con lo que dejan las migraciones. La CI aplica las migraciones sobre
-- los stubs, corre esta consulta y exige que la salida sea idéntica a `20_estado_seguridad.esperado.txt`. Ese
-- archivo sale del proyecto real. Si alguien cambia algo a mano en el panel de Supabase (una política, un
-- permiso, el cuerpo de una función), o si una migración no se aplicó igual, la comparación falla.
--
-- Solo lee: se puede correr contra el proyecto real (como `postgres`).
--   psql "$DATABASE_URL" -qAt -f supabase/checks/20_estado_seguridad.sql
--
-- Alcance: objetos de la aplicación (esquema public, triggers sobre auth.users, políticas y RLS de storage.objects,
-- el bucket de subidas y cualquier bucket público). Los permisos se miran para anon, authenticated y PUBLIC: lo que puede tocar quien llama
-- a la API. No cubre service_role ni los objetos internos de Supabase, que difieren entre el proyecto real y los
-- stubs de la CI. La tarea programada (pg_cron) se revisa aparte: los stubs no tienen pg_cron.

set search_path = "$user", public;

with
roles(r) as (values ('anon'), ('authenticated')),
tablas as (
  select c.oid, c.relname, c.relrowsecurity, c.relforcerowsecurity, c.relacl
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p')
),
lineas(l) as (
  -- RLS por tabla.
  select format('rls|%s|activa=%s|forzada=%s', relname, relrowsecurity, relforcerowsecurity) from tablas
  union all
  -- Permisos de tabla para anon, authenticated y PUBLIC.
  select format('tabla|%s|%s|%s', t.relname, coalesce(g.rolname, 'PUBLIC'), string_agg(a.privilege_type, ',' order by a.privilege_type))
  from tablas t
  cross join lateral aclexplode(coalesce(t.relacl, acldefault('r', (select relowner from pg_class where oid = t.oid)))) a
  left join pg_roles g on g.oid = a.grantee
  where a.grantee = 0 or g.rolname in (select r from roles)
  group by t.relname, g.rolname
  union all
  -- Permisos por columna (los INSERT y UPDATE acotados).
  select format('columna|%s|%s|%s|%s', t.relname, coalesce(g.rolname, 'PUBLIC'), a.privilege_type, string_agg(att.attname, ',' order by att.attname))
  from tablas t
  join pg_attribute att on att.attrelid = t.oid and att.attnum > 0 and not att.attisdropped and att.attacl is not null
  cross join lateral aclexplode(att.attacl) a
  left join pg_roles g on g.oid = a.grantee
  where a.grantee = 0 or g.rolname in (select r from roles)
  group by t.relname, g.rolname, a.privilege_type
  union all
  -- Políticas de public y de storage.
  select format('politica|%s.%s|%s|%s|%s|%s|using=%s|check=%s', schemaname, tablename, policyname, cmd, permissive,
                array_to_string(roles, ','), coalesce(qual, '-'), coalesce(with_check, '-'))
  from pg_policies where schemaname in ('public', 'storage')
  union all
  -- Funciones: security definer, search_path, hash del cuerpo y quién puede ejecutarlas. El hash ignora las líneas
  -- que son solo un comentario `--`: algunas funciones se aplicaron en el proyecto real sin ellos.
  select format('funcion|%s(%s)|definer=%s|config=%s|cuerpo=%s|anon=%s|authenticated=%s',
                p.proname, pg_get_function_identity_arguments(p.oid), p.prosecdef,
                coalesce(array_to_string(p.proconfig, ','), '-'), md5(regexp_replace(p.prosrc, '\n[ \t]*--[^\n]*', '', 'g')),
                has_function_privilege('anon', p.oid, 'execute'), has_function_privilege('authenticated', p.oid, 'execute'))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
  union all
  -- Triggers de la aplicación (incluido el que crea el perfil al registrarse).
  select format('trigger|%s.%s|%s|%s|%s', n.nspname, c.relname, tg.tgname, tg.tgenabled, tg.tgfoid::regproc)
  from pg_trigger tg
  join pg_class c on c.oid = tg.tgrelid join pg_namespace n on n.oid = c.relnamespace
  where not tg.tgisinternal and (n.nspname = 'public' or (n.nspname = 'auth' and c.relname = 'users'))
  union all
  -- Restricciones CHECK (cuotas, nombre visible, formatos).
  -- Hash de la definición: la del nombre visible lleva escapes Unicode largos.
  select format('check|%s|%s|%s', c.relname, con.conname, md5(pg_get_constraintdef(con.oid)))
  from pg_constraint con join pg_class c on c.oid = con.conrelid join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and con.contype = 'c'
  union all
  -- Permisos sobre el esquema public.
  select format('esquema|public|%s|usage=%s|create=%s', r, has_schema_privilege(r, 'public', 'usage'), has_schema_privilege(r, 'public', 'create'))
  from roles
  union all
  -- El bucket de subidas.
  select format('bucket|%s|publico=%s|limite=%s|tipos=%s', id, public, file_size_limit, array_to_string(allowed_mime_types, ','))
  from storage.buckets where id = 'uploads' or public
  union all
  -- RLS de storage.objects.
  select format('rls|storage.objects|activa=%s', relrowsecurity) from pg_class where oid = 'storage.objects'::regclass
)
select string_agg(l, E'\n' order by l collate "C") from lineas;
