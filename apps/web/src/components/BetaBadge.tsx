/** Marca de versión beta junto al nombre. `dark`: sobre fondo marino. */
export function BetaBadge({ dark = false }: { dark?: boolean }) {
  return (
    <span
      data-testid="beta-badge"
      className={`shrink-0 rounded-full border-2 border-mostaza px-2 py-0.5 text-xs font-bold uppercase leading-tight tracking-wide ${dark ? "text-mostaza" : "bg-mostaza text-marino"}`}
    >
      Beta
    </span>
  );
}
