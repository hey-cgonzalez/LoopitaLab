"use client";

import type { Dialect } from "@loopitalab/pattern-core";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ERROR_EXAMPLES,
  NOT_ACCEPTED,
  LIMIT_ROWS,
  SYNTAX_CATEGORIES,
  errorHaystack,
  errorMessageOf,
  exampleHaystack,
  loopRows,
  matchesQuery,
  stitchRows,
  type ErrorExample,
  type Insertion,
  type SyntaxExample,
} from "@/lib/amigurumi/syntax-help.ts";
import { AMIGURUMI_TEXTS } from "@/lib/amigurumi/texts.ts";

const T = AMIGURUMI_TEXTS.ayudaSintaxis;
/** Botones de la ayuda: en pantallas táctiles (bajo 1280 px) miden al menos 44 px de alto. */
const BTN = "rounded-full border-2 border-marino px-3 py-1 text-sm font-bold enabled:hover:bg-marino enabled:hover:text-white disabled:opacity-40 max-xl:min-h-11 max-xl:px-4";
/** Desde este ancho la ayuda es una columna a la derecha; bajo él, una hoja inferior. */
const WIDE_QUERY = "(min-width: 1280px)";
const STORAGE_KEY = "loopitalab:amigurumi:ayuda-sintaxis";
const CODE = "overflow-x-auto rounded-lg border-2 border-linea bg-fondo px-2 py-1.5 font-mono text-sm whitespace-pre";

/**
 * Estado de la ayuda de sintaxis: abierta o cerrada (se recuerda en este equipo), el atajo Ctrl o Cmd + «/» y el foco:
 * al abrirla con el botón o el atajo, el foco pasa al buscador; al cerrarla, vuelve a donde estaba. Abrirla porque
 * quedó abierta la vez anterior no mueve el foco.
 */
export function useSyntaxHelp() {
  const [open, setOpen] = useState(false);
  const [focusSearch, setFocusSearch] = useState(false);
  const returnTo = useRef<HTMLElement | null>(null);
  const restoreFocus = useRef(false);

  useEffect(() => {
    try {
      // Solo se reabre sola en pantalla ancha: en el celular la hoja tapa la mitad del editor y se abre a propósito.
      if (window.localStorage.getItem(STORAGE_KEY) === "1" && window.matchMedia(WIDE_QUERY).matches) setOpen(true);
    } catch {
      /* sin almacenamiento: queda cerrada */
    }
  }, []);

  const set = useCallback((next: boolean) => {
    if (next) {
      returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setFocusSearch(true);
    } else {
      restoreFocus.current = true;
      setFocusSearch(false);
    }
    setOpen(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {
      /* sin almacenamiento */
    }
  }, []);

  useEffect(() => {
    if (open || !restoreFocus.current) return;
    restoreFocus.current = false;
    const back = returnTo.current;
    returnTo.current = null;
    if (back && back.isConnected && !back.hasAttribute("disabled")) back.focus();
  }, [open]);

  const toggle = useCallback(() => set(!open), [set, open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // Ctrl o Cmd + «/» (en varios teclados la barra pide Mayús o AltGr: con AltGr no se toma, porque ahí es escribir «/»)
      // y F1, que no depende de la distribución del teclado.
      const slash = (e.ctrlKey || e.metaKey) && !e.altKey && e.key === "/";
      const f1 = e.key === "F1" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
      if (!slash && !f1) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);

  return { open, focusSearch, toggle, close: useCallback(() => set(false), [set]) };
}

/** Botón que abre y cierra la ayuda. */
export function SyntaxHelpButton({ open, onClick, controls }: { open: boolean; onClick(): void; controls: string }) {
  return (
    <button
      type="button"
      className={`${BTN} ${open ? "bg-marino text-white" : ""}`}
      aria-expanded={open}
      aria-controls={controls}
      aria-keyshortcuts="Control+/ Meta+/ F1"
      onClick={onClick}
      data-testid="syntax-help-toggle"
      title={`${T.boton} (${T.atajo})`}
    >
      {T.boton}
      {/* El atajo se ve en el botón (solo con teclado físico probable); el lector lo oye por `aria-keyshortcuts`. */}
      <span aria-hidden="true" className="ml-1.5 hidden text-xs font-normal xl:inline">
        {T.atajoVisible}
      </span>
    </button>
  );
}

export const SYNTAX_HELP_ID = "syntax-help";

interface Props {
  dialect: Dialect;
  /** Se puede insertar en el texto (la pestaña «Texto» está abierta). */
  canInsert: boolean;
  focusSearch: boolean;
  onInsert(ins: Insertion): void;
  onClose(): void;
}

type Section = { id: string; title: string; body: React.ReactNode; count: number };

/**
 * Ayuda de sintaxis del editor de texto: panel NO modal (no tapa ni bloquea el texto, que se consulta mientras se
 * escribe). En escritorio es una columna a la derecha; en pantallas angostas, una hoja inferior. Secciones plegables
 * con `<details>`, buscador, y un botón «Insertar» por ejemplo que pega en el cursor del editor. Todo lo que muestra
 * sale de `syntax-help.ts`, cuyos ejemplos se prueban con el lector real.
 */
export function SyntaxHelp({ dialect, canInsert, focusSearch, onInsert, onClose }: Props) {
  const uid = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set(["parte-completa"]));
  const [said, setSaid] = useState("");
  const saidTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (focusSearch) searchRef.current?.focus();
  }, [focusSearch]);
  useEffect(
    () => () => {
      if (saidTimer.current) clearTimeout(saidTimer.current);
    },
    [],
  );

  const insert = useCallback(
    (ins: Insertion) => {
      onInsert(ins);
      // Un mismo mensaje dos veces seguidas no cambia la región y el lector lo callaría: se alterna un espacio invisible.
      const msg = T.insertado(ins.text, ins.kind === "line");
      setSaid((prev) => (prev === msg ? msg + String.fromCharCode(0x200b) : msg));
      if (saidTimer.current) clearTimeout(saidTimer.current);
      saidTimer.current = setTimeout(() => setSaid(""), 3000);
    },
    [onInsert],
  );

  const searching = query.trim() !== "";

  const sections = useMemo<Section[]>(() => {
    const out: Section[] = [];
    for (const cat of SYNTAX_CATEGORIES) {
      const whole = matchesQuery(cat.title, query);
      const items = cat.examples.filter((ex) => whole || matchesQuery(exampleHaystack(ex), query));
      if (items.length === 0) continue;
      out.push({
        id: cat.id,
        title: cat.title,
        count: items.length,
        body: (
          <>
            {cat.intro ? <p className="text-sm text-tinta-suave">{cat.intro}</p> : null}
            <ul className="grid gap-3">
              {items.map((ex) => (
                <ExampleCard key={ex.id} ex={ex} dialect={dialect} canInsert={canInsert} onInsert={insert} />
              ))}
            </ul>
          </>
        ),
      });
    }
    const stitchText = stitchRows()
      .flatMap((r) => [r.name, ...r.es, ...r.us, ...r.uk])
      .concat(loopRows().flatMap((r) => [r.name, ...r.es, ...r.us, ...r.uk]))
      .join(" ");
    if (matchesQuery(`${T.tablaTitulo} abreviaturas puntos ${stitchText}`, query)) {
      out.push({ id: "abreviaturas", title: T.tablaTitulo, count: 1, body: <AbbreviationTable dialect={dialect} /> });
    }
    const errors = ERROR_EXAMPLES.filter((e) => matchesQuery(T.errorTitulo, query) || matchesQuery(errorHaystack(e), query));
    if (errors.length > 0) {
      out.push({
        id: "errores",
        title: T.errorTitulo,
        count: errors.length,
        body: (
          <>
            <p className="text-sm text-tinta-suave">{T.errorIntro}</p>
            <ul className="grid gap-3">
              {errors.map((e) => (
                <ErrorCard key={e.id} ex={e} dialect={dialect} />
              ))}
            </ul>
          </>
        ),
      });
    }
    const notAccepted = NOT_ACCEPTED.filter((e) => matchesQuery(T.noAceptaTitulo, query) || matchesQuery(errorHaystack(e), query));
    if (notAccepted.length > 0) {
      out.push({
        id: "no-se-acepta",
        title: T.noAceptaTitulo,
        count: notAccepted.length,
        body: (
          <>
            <p className="text-sm text-tinta-suave">{T.noAceptaIntro}</p>
            <ul className="grid gap-3">
              {notAccepted.map((e) => (
                <ErrorCard key={e.id} ex={e} dialect={dialect} />
              ))}
            </ul>
          </>
        ),
      });
    }
    const limitText = LIMIT_ROWS.map((r) => r.label).join(" ");
    if (matchesQuery(`${T.limitesTitulo} ${limitText}`, query)) {
      out.push({ id: "limites", title: T.limitesTitulo, count: 1, body: <LimitsTable /> });
    }
    return out;
  }, [query, dialect, canInsert, insert]);

  const total = sections.reduce((s, x) => s + x.count, 0);

  // El conteo se anuncia con una pausa: así el lector no lo repite en cada tecla.
  const [countSaid, setCountSaid] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setCountSaid(searching ? T.resultados(total) : ""), 450);
    return () => clearTimeout(t);
  }, [searching, total]);

  function toggleSection(id: string, isOpen: boolean) {
    if (searching) return;
    setOpened((prev) => {
      if (prev.has(id) === isOpen) return prev;
      const next = new Set(prev);
      if (isOpen) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  return (
    <aside
      id={SYNTAX_HELP_ID}
      aria-labelledby={`${uid}-t`}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        e.stopPropagation();
        if (searching && e.target === searchRef.current) setQuery("");
        else onClose();
      }}
      className="fixed inset-x-0 bottom-0 z-40 flex h-[50dvh] min-h-0 flex-col gap-2 rounded-t-2xl border-2 border-marino bg-superficie p-3 shadow-2xl max-xl:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-xl:short:inset-y-0 max-xl:short:left-auto max-xl:short:right-0 max-xl:short:h-auto max-xl:short:w-[min(22rem,50vw)] max-xl:short:rounded-l-2xl max-xl:short:rounded-tr-none xl:inset-x-auto xl:bottom-3 xl:right-3 xl:top-20 xl:h-auto xl:w-[26rem] xl:rounded-2xl"
      data-testid="syntax-help"
    >
      <div className="flex shrink-0 items-start justify-between gap-2">
        <h2 id={`${uid}-t`} className="font-display text-base font-bold">
          {T.titulo}
        </h2>
        <button type="button" className={BTN} onClick={onClose} data-testid="syntax-help-close">
          {T.cerrar}
        </button>
      </div>
      <p className="shrink-0 text-sm text-tinta-suave">{T.intro}</p>
      <div className="grid shrink-0 gap-1">
        <label htmlFor={`${uid}-q`} className="text-sm font-bold">
          {T.buscar}
        </label>
        <input
          ref={searchRef}
          id={`${uid}-q`}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={T.buscarEjemplo}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={`${uid}-n`}
          className="w-full rounded-lg border-2 border-borde bg-superficie px-2 py-1.5 text-sm max-xl:min-h-11 max-xl:text-base"
          data-testid="syntax-help-search"
        />
        <p id={`${uid}-n`} role="status" className="min-h-5 text-sm text-tinta-suave" data-testid="syntax-help-count">
          {countSaid}
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1" data-testid="syntax-help-body">
        {canInsert ? <p className="mb-2 text-sm text-tinta-suave">{T.insertarAyuda}</p> : <p className="mb-2 text-sm text-tinta-suave">{T.insertarSoloTexto}</p>}
        {sections.length === 0 ? (
          <p className="text-sm" data-testid="syntax-help-empty">
            {T.sinResultados}
          </p>
        ) : null}
        <div className="grid gap-2">
          {sections.map((s) => (
            <details
              key={s.id}
              open={searching || opened.has(s.id)}
              onToggle={(e) => toggleSection(s.id, e.currentTarget.open)}
              className="rounded-xl border-2 border-linea px-2 py-1.5"
              data-testid="syntax-help-section"
              data-section={s.id}
            >
              <summary className="cursor-pointer py-2.5 font-bold">{s.title}</summary>
              <div className="mt-2 grid gap-2">{s.body}</div>
            </details>
          ))}
        </div>
      </div>
      <p role="status" aria-live="polite" className="min-h-5 shrink-0 text-sm font-bold text-exito" data-testid="syntax-help-said">
        {said}
      </p>
    </aside>
  );
}

function scopeNote(ex: SyntaxExample, dialect: Dialect): string | null {
  if (ex.scope === "uk" && dialect !== "uk") return T.soloUk;
  if (ex.scope === "us" && dialect === "uk") return T.soloUs;
  return null;
}

function ExampleCard({ ex, dialect, canInsert, onInsert }: { ex: SyntaxExample; dialect: Dialect; canInsert: boolean; onInsert(ins: Insertion): void }) {
  const scope = scopeNote(ex, dialect);
  return (
    <li className="grid gap-1.5 rounded-lg border-l-4 border-linea pl-2" data-testid="syntax-help-example" data-example={ex.id}>
      <pre tabIndex={0} role="group" aria-label={T.ejemplo} className={CODE}>
        <code>{ex.text}</code>
      </pre>
      <p className="text-sm">{ex.meaning}</p>
      <p className="text-sm text-tinta-suave" data-testid="syntax-help-count-result">
        {T.deja(ex.expect.produced)}
      </p>
      {ex.alts && ex.alts.length > 0 ? (
        <p className="text-sm">
          <span className="font-bold">{T.tambien}: </span>
          {ex.alts.map((a, i) => (
            <span key={a}>
              {i > 0 ? ", " : ""}
              <code className="rounded bg-fondo px-1 font-mono">{a}</code>
            </span>
          ))}
        </p>
      ) : null}
      {ex.blocks ? (
        <p className="text-sm">
          <span className="font-bold">{T.enBloques}: </span>
          {ex.blocks}
        </p>
      ) : null}
      {ex.note ? <p className="text-sm text-tinta-suave">{ex.note}</p> : null}
      {scope ? <p className="text-sm font-bold text-marino">{scope}</p> : null}
      {canInsert && ex.insert ? (
        <div>
          <button type="button" className={BTN} onClick={() => onInsert(ex.insert as Insertion)} aria-label={T.insertarEn(ex.insert.text)} data-testid="syntax-help-insert">
            {T.insertar}
          </button>
        </div>
      ) : null}
    </li>
  );
}

function ErrorCard({ ex, dialect }: { ex: ErrorExample; dialect: Dialect }) {
  const message = useMemo(() => errorMessageOf(ex), [ex]);
  const scope = ex.mode === "es-uk" && dialect !== "uk" ? T.soloUk : (ex.id === "htr-en-us" || ex.id === "ss-en-us" || ex.id === "miss-en-us") && dialect === "uk" ? T.soloUs : null;
  return (
    <li className="grid gap-1.5 rounded-lg border-l-4 border-error pl-2" data-testid="syntax-help-error" data-error={ex.id} data-code={ex.code}>
      <h3 className="text-sm font-bold">{ex.title}</h3>
      <p className="text-sm font-bold">{T.errorEscribiste}</p>
      <pre tabIndex={0} role="group" aria-label={T.errorEscribiste} className={CODE}>
        <code>{ex.bad}</code>
      </pre>
      <p className="text-sm">
        <span className="font-bold">{T.errorDice}: </span>
        {message}
      </p>
      <p className="text-sm">
        <span className="font-bold">{T.errorComoCorregir}: </span>
        {ex.how}
      </p>
      <p className="text-sm font-bold">{T.errorQueda}</p>
      <pre tabIndex={0} role="group" aria-label={T.errorQueda} className={CODE}>
        <code>{ex.fix}</code>
      </pre>
      {scope ? <p className="text-sm font-bold text-marino">{scope}</p> : null}
    </li>
  );
}

function Abbrs({ list }: { list: readonly string[] }) {
  return (
    <>
      {list.map((a, i) => (
        <span key={a}>
          {i > 0 ? ", " : ""}
          <code className="font-mono">{a}</code>
        </span>
      ))}
    </>
  );
}

function AbbreviationTable({ dialect }: { dialect: Dialect }) {
  const mine = dialect === "uk" ? "uk" : "us";
  const head = (key: "us" | "uk", label: string) => (
    <th scope="col" className="px-1.5 py-1 text-left">
      {label}
      {mine === key ? <span className="block text-xs font-normal text-tinta-suave">({T.tablaEnTuCuenta})</span> : null}
    </th>
  );
  return (
    <div className="grid gap-2">
      <p className="text-sm text-tinta-suave">{T.tablaIntro}</p>
      <p className="rounded-lg border-l-4 border-mostaza bg-fondo px-2 py-1.5 text-sm font-bold" data-testid="syntax-help-ojo">
        {T.tablaOjo}
      </p>
      <div tabIndex={0} role="group" aria-label={T.tablaTitulo} className="overflow-x-auto" data-testid="syntax-help-table">
        <table className="w-full min-w-[34rem] border-collapse text-sm">
          <thead>
            <tr className="border-b-2 border-linea">
              <th scope="col" className="px-1.5 py-1 text-left">
                {T.tablaPunto}
              </th>
              <th scope="col" className="px-1.5 py-1 text-left" title={T.tablaUsaAyuda}>
                {T.tablaUsa}
              </th>
              <th scope="col" className="px-1.5 py-1 text-left" title={T.tablaDejaAyuda}>
                {T.tablaDeja}
              </th>
              <th scope="col" className="px-1.5 py-1 text-left">
                {T.tablaEs}
              </th>
              {head("us", T.tablaUs)}
              {head("uk", T.tablaUk)}
            </tr>
          </thead>
          <tbody>
            {stitchRows().map((r) => (
              <tr key={r.code} className="border-b border-linea align-top" data-stitch={r.code}>
                <th scope="row" className="px-1.5 py-1 text-left font-normal">
                  {r.name}
                </th>
                <td className="px-1.5 py-1">{r.consumes}</td>
                <td className="px-1.5 py-1">{r.produces}</td>
                <td className="px-1.5 py-1">
                  <Abbrs list={r.es} />
                </td>
                <td className="px-1.5 py-1">
                  <Abbrs list={r.us} />
                </td>
                <td className="px-1.5 py-1">
                  <Abbrs list={r.uk} />
                </td>
              </tr>
            ))}
            {loopRows().map((r) => (
              <tr key={r.loop} className="border-b border-linea align-top" data-loop={r.loop}>
                <th scope="row" className="px-1.5 py-1 text-left font-normal">
                  {r.name}
                </th>
                <td className="px-1.5 py-1" colSpan={2}>
                  {T.tablaHebras}
                </td>
                <td className="px-1.5 py-1">
                  <Abbrs list={r.es} />
                </td>
                <td className="px-1.5 py-1">
                  <Abbrs list={r.us} />
                </td>
                <td className="px-1.5 py-1">
                  <Abbrs list={r.uk} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-tinta-suave">{T.tablaNota}</p>
    </div>
  );
}

function LimitsTable() {
  const fmt = (n: number) => n.toLocaleString("es-CL");
  return (
    <div className="grid gap-2">
      <p className="text-sm text-tinta-suave">{T.limitesIntro}</p>
      <table className="w-full border-collapse text-sm" data-testid="syntax-help-limits">
        <thead>
          <tr className="border-b-2 border-linea">
            <th scope="col" className="px-1.5 py-1 text-left">
              {T.limitesTitulo}
            </th>
            <th scope="col" className="px-1.5 py-1 text-right">
              Valor
            </th>
            <th scope="col" className="px-1.5 py-1 text-left">
              Tipo
            </th>
          </tr>
        </thead>
        <tbody>
          {LIMIT_ROWS.map((r) => (
            <tr key={`${r.kind}-${r.label}`} className="border-b border-linea">
              <th scope="row" className="px-1.5 py-1 text-left font-normal">
                {r.label}
              </th>
              <td className="px-1.5 py-1 text-right">{fmt(r.value)}</td>
              <td className="px-1.5 py-1">{r.kind === "hard" ? T.limiteTope : T.limiteRecomendado}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
