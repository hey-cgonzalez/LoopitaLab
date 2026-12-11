-- T20-I4 / T10b (fase 5): display_name sin caracteres de control (\p{Cc}) ni marcas bidireccionales.
--
-- El nombre visible se muestra en patrones públicos (fase 7). Un carácter de control o una marca bidireccional
-- (U+202E y similares) permite falsear cómo se ve un nombre (spoofing por bidi) o romper la presentación.
--
-- · Clase prohibida: C0 (U+0001–U+001F), DEL y C1 (U+007F–U+009F), ALM (U+061C), LRM y RLM (U+200E, U+200F),
--   incrustaciones y anulaciones (U+202A–U+202E) y aislamientos (U+2066–U+2069). NUL no puede estar en un text.
-- · La acción del perfil (apps/web, `cleanDisplayName`) rechaza el mismo conjunto con un mensaje; el CHECK es la
--   segunda capa para quien escriba directo contra la API.
-- · handle_new_user sanea en vez de fallar: un nombre con esos caracteres en los metadatos del registro no debe
--   impedir crear la cuenta (el registro va directo a Supabase Auth).
-- · Los perfiles existentes se sanean antes de agregar el CHECK.

create or replace function public.strip_display_controls(value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(trim(regexp_replace(value, '[\u0001-\u001F\u007F-\u009F؜‎‏‪-‮⁦-⁩]', '', 'g')), '');
$$;

update public.profiles
   set display_name = left(public.strip_display_controls(display_name), 80)
 where display_name ~ '[\u0001-\u001F\u007F-\u009F؜‎‏‪-‮⁦-⁩]';

alter table public.profiles
  add constraint profiles_display_name_sin_controles
  check (display_name !~ '[\u0001-\u001F\u007F-\u009F؜‎‏‪-‮⁦-⁩]');

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(public.strip_display_controls(new.raw_user_meta_data ->> 'display_name'), 80));
  return new;
end;
$$;

-- Reversión:
--   alter table public.profiles drop constraint profiles_display_name_sin_controles;
--   create or replace function public.handle_new_user() ... (versión de 20261104010000_esquema_inicial.sql)
--   drop function public.strip_display_controls(text);
