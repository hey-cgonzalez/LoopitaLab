-- T20-I4 / T10b: display_name sin caracteres de control ni de formato invisibles.
--
-- El nombre visible se muestra en patrones públicos (fase 7). Un control, una marca bidireccional (U+202E invierte el
-- texto) o un carácter de formato invisible (U+200B) permite falsear cómo se ve un nombre o hacerlo parecer vacío.
--
-- · Conjunto prohibido: \p{Cc}, \p{Cf}, \p{Zl} y \p{Zp}, salvo ZWNJ (U+200C) y ZWJ (U+200D), que arman emoji
--   compuestos. NUL no puede estar en un text. La clase sale de `FORBIDDEN_RANGES` en
--   apps/web/src/lib/profile/display-name.ts (`sqlForbiddenClass`), y una prueba exige que esta migración la traiga tal
--   cual: no se edita a mano. Solo ASCII: ningún carácter invisible en este archivo.
-- · La acción del perfil y el registro (apps/web, `parseDisplayName`) rechazan el mismo conjunto con un mensaje; el
--   CHECK es la segunda capa para quien escriba directo contra la API.
-- · handle_new_user sanea en vez de fallar: un nombre con esos caracteres en los metadatos del registro no debe impedir
--   crear la cuenta (el registro va directo a Supabase Auth).
-- · Los perfiles existentes se sanean antes de agregar el CHECK.
-- · strip_display_controls no se expone por la API (revoke): solo la usa handle_new_user (security definer).

create or replace function public.strip_display_controls(value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(trim(regexp_replace(value, '[\u0001-\u001F\u007F-\u009F\u00AD\u0600-\u0605\u061C\u06DD\u070F\u0890-\u0891\u08E2\u180E\u200B\u200E-\u200F\u2028-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB\U000110BD\U000110CD\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0001\U000E0020-\U000E007F]', '', 'g')), '');
$$;

revoke execute on function public.strip_display_controls(text) from public, anon, authenticated;

update public.profiles
   set display_name = left(public.strip_display_controls(display_name), 80)
 where display_name ~ '[\u0001-\u001F\u007F-\u009F\u00AD\u0600-\u0605\u061C\u06DD\u070F\u0890-\u0891\u08E2\u180E\u200B\u200E-\u200F\u2028-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB\U000110BD\U000110CD\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0001\U000E0020-\U000E007F]';

alter table public.profiles
  add constraint profiles_display_name_sin_controles
  check (display_name !~ '[\u0001-\u001F\u007F-\u009F\u00AD\u0600-\u0605\u061C\u06DD\u070F\u0890-\u0891\u08E2\u180E\u200B\u200E-\u200F\u2028-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB\U000110BD\U000110CD\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0001\U000E0020-\U000E007F]');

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
