import type { Metadata } from "next";
import Link from "next/link";
import { isOnlyRetailer, ORG_KIND_LABEL, ORG_STATUS_LABEL } from "@michimi/core";
import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { myOrgs } from "@/lib/b2b";

export const metadata: Metadata = {
  title: "Mayoristas: abastecé tu negocio con productos a precio mayorista",
  description: "Despensas, autoservicios, supermercados, copetines, comedores y kioscos de Paraguay piden desde acá. Los distribuidores autorizados de su zona les entregan, facturan y cobran directamente.",
  alternates: { canonical: "/mayoristas" },
};

const STEPS = [
  ["Registrá tu negocio", "Con tu RUC o tu cédula. Revisamos los datos y validamos la ubicación de cada local."],
  ["Ves lo que llega a tu zona", "Solo aparecen las marcas con distribuidor autorizado para tu sucursal, con tu precio."],
  ["Un carrito, varios distribuidores", "Al confirmar, cada distribuidor recibe su parte por separado."],
  ["Cada uno entrega y cobra lo suyo", "Pagás directo a cada distribuidor y seguís cada entrega desde tu celular."],
];

export default async function Mayoristas() {
  const supabase = await supabaseServer();
  const { data: u } = await supabase.auth.getUser();
  const orgs = u.user ? await myOrgs(supabase, u.user.id) : [];
  // El comercio no ve la portada: entra directo a los productos que tiene a disposición.
  if (isOnlyRetailer(orgs.map((o) => o.kind))) redirect("/mayoristas/catalogo");

  return (
    <div className="space-y-10">
      <section className="rounded-card bg-ink p-6 text-white md:p-10">
        <p className="text-sm font-semibold text-lima">Michimi Mayoristas</p>
        <h1 className="mt-2 max-w-3xl text-3xl font-bold md:text-4xl">Abastecé tu negocio con productos a precio mayorista</h1>
        <p className="mt-3 max-w-2xl text-white/80">
          Despensas, autoservicios, supermercados, copetines, comedores y kioscos piden desde acá. Los distribuidores autorizados de tu zona te entregan, te facturan y te cobran directamente.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          {orgs.length > 0 ? (
            <Link href="/mayoristas/panel" className="btn-primary">Ir a mi panel</Link>
          ) : (
            <>
              <Link href="/mayoristas/registro?tipo=minorista" className="btn-primary">Registrar mi negocio</Link>
              <Link href="/mayoristas/registro?tipo=distribuidor" className="inline-flex h-11 items-center rounded-full border border-white/30 px-5 font-semibold hover:border-white">Soy distribuidor</Link>
              <Link href="/mayoristas/registro?tipo=fabricante" className="inline-flex h-11 items-center rounded-full px-3 font-semibold text-white/80 hover:text-white">Soy marca o importadora</Link>
            </>
          )}
        </div>
      </section>

      {orgs.length > 0 && (
        <section className="rounded-card border border-line bg-card p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Tus organizaciones</h2>
            <Link href="/mayoristas/panel" className="text-sm font-semibold underline">Ir al panel</Link>
          </div>
          <ul className="mt-2 divide-y divide-line">
            {orgs.map((o) => (
              <li key={o.id} className="flex justify-between py-2"><span>{o.trade_name} <span className="text-ink-soft">· {ORG_KIND_LABEL[o.kind]}</span></span><span className="text-sm text-ink-soft">{ORG_STATUS_LABEL[o.status]}</span></li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="text-xl font-bold">Cómo funciona</h2>
        <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(([t, d], i) => (
            <li key={t} className="rounded-card border border-line bg-card p-4">
              <span className="text-sm font-bold text-lima-deep">{i + 1}</span>
              <h3 className="mt-1 font-semibold">{t}</h3>
              <p className="mt-1 text-sm text-ink-soft">{d}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-3 md:grid-cols-3">
        <div className="rounded-card border border-line bg-card p-4">
          <h2 className="font-semibold">Para comercios</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-soft">
            <li>Tu precio, según tus condiciones con cada distribuidor.</li>
            <li>Ves costo de envío, pedido mínimo y medios de pago de cada uno antes de confirmar.</li>
            <li>Historial de compras de todas tus sucursales en un solo lugar.</li>
          </ul>
        </div>
        <div className="rounded-card border border-line bg-card p-4">
          <h2 className="font-semibold">Para distribuidores</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-soft">
            <li>Pedidos ordenados en vez de mensajes sueltos de WhatsApp.</li>
            <li>Tus precios privados y tus clientes los ves solo vos.</li>
            <li>Seguís facturando, cobrando y entregando como siempre.</li>
          </ul>
        </div>
        <div className="rounded-card border border-line bg-card p-4">
          <h2 className="font-semibold">Para marcas</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-soft">
            <li>Catálogo maestro único de tus productos.</li>
            <li>Distribuidores autorizados por zona, con exclusividad y vigencia.</li>
            <li>Cobertura visible por departamento.</li>
          </ul>
        </div>
      </section>

      <p className="text-sm text-ink-soft">
        Michimi no vende la mercadería ni cobra por ella: cada distribuidor es el vendedor de sus productos. Michimi conecta, ordena el pedido y te da seguimiento.
      </p>
    </div>
  );
}
