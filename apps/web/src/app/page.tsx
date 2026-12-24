import Link from "next/link";
import { BetaBadge } from "@/components/BetaBadge";
import { KnitFabric } from "@/components/KnitFabric";
import { createClient } from "@/lib/supabase/server";

export default async function Home() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <div className="flex flex-1 flex-col">
      <p role="note" data-testid="beta-notice" className="bg-mostaza px-6 py-2.5 text-center text-marino">
        <strong>Versión beta.</strong> LoopitaLab está en pruebas: puede tener errores y cambiar. Exporta tus diseños importantes y
        cuéntanos qué falla en{" "}
        <a href="mailto:contacto@loopitalab.cl" className="font-bold underline underline-offset-4">contacto@loopitalab.cl</a>.
      </p>
      <section className="relative isolate flex flex-1 flex-col overflow-hidden bg-marino text-white">
        <KnitFabric rows={34} cols={48} className="absolute inset-0 -z-10 h-full w-full" />
        <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-6 py-5 lg:py-6">
          <div className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-2.5">
              <span className="font-display text-2xl font-bold tracking-tight">LoopitaLab</span>
              <BetaBadge dark />
            </span>
            <Link href={user ? "/proyectos" : "/ingresar"} className="rounded-full bg-white/10 px-4 py-2 font-bold backdrop-blur hover:bg-white/20">
              {user ? "Mis proyectos" : "Ingresar"}
            </Link>
          </div>
          <div className="my-auto max-w-xl rounded-3xl bg-marino/90 p-6 backdrop-blur-sm sm:p-8">
            <h1 className="font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl xl:[@media(min-height:820px)]:text-6xl">Diseña tu próximo tejido, punto a punto.</h1>
            <p className="mt-4 max-w-prose text-lg text-white/85">
              Patrones de colorwork a palillo y de amigurumi a crochet, con conteos que se revisan solos y el avance de cada proyecto guardado.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href={user ? "/proyectos" : "/registro"}
                className="rounded-full bg-mostaza px-6 py-3 font-display text-lg font-semibold text-marino hover:bg-white"
              >
                {user ? "Ir a mis proyectos" : "Crear cuenta gratis"}
              </Link>
            </div>
          </div>
        </div>
      </section>
      <section className="mx-auto grid w-full max-w-6xl gap-x-10 gap-y-5 px-6 py-7 sm:grid-cols-3 lg:py-8">
        <div>
          <h2 className="font-display text-xl font-bold">Colorwork</h2>
          <p className="mt-1 text-tinta-suave">Dibuja un motivo, repítelo y míralo tejido en tus colores antes de montar un solo punto.</p>
        </div>
        <div>
          <h2 className="font-display text-xl font-bold">Amigurumi</h2>
          <p className="mt-1 text-tinta-suave">Escribe cada vuelta como en un patrón de papel y el conteo se revisa al instante.</p>
        </div>
        <div>
          <h2 className="font-display text-xl font-bold">Tus proyectos</h2>
          <p className="mt-1 text-tinta-suave">Guarda dónde quedaste y retoma desde el celular o el computador.</p>
        </div>
        <p className="text-sm text-tinta-suave sm:col-span-3" data-testid="beta-note">
          LoopitaLab está en beta: los estudios de colorwork y amigurumi ya funcionan, y vamos sumando cosas con lo que nos cuentan
          las tejedoras. Las vistas previas son aproximadas: teje siempre una muestra para comprobar la tensión y las medidas.
        </p>
      </section>
    </div>
  );
}
