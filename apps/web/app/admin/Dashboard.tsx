import Link from "next/link";
import { CATEGORIES, formatMoney, type CategorySlug, type CurrencyCode } from "@michimi/core";
import { supabaseServer } from "@/lib/supabase/server";
import { photoUrl } from "@/lib/photo";

type Dia = { dia: string; usuarios: number; publicaciones: number; visitas: number; consultas: number; robots: number; total_publicaciones: number };
type K = Record<string, number>;
type Data = {
  dias: number; kpis: K; serie: Dia[];
  top_vistos: { id: string; title: string; price_amount: number | null; currency: CurrencyCode; status: string; vitrina: boolean; foto: string | null; visitas: number }[];
  top_categorias: { category: string; visitas: number }[];
  top_consultados: { id: string; title: string; consultas: number }[];
  robots_por_tipo: { bot: string; visitas: number }[];
};

const PERIODOS = [[7, "7 días"], [30, "30 días"], [90, "90 días"], [365, "1 año"]] as const;
const n = (x: number | undefined) => (x ?? 0).toLocaleString("es-PY");

function Var({ ahora, antes }: { ahora: number; antes: number }) {
  if (!antes) return ahora ? <span className="text-xs text-ink-soft">nuevo</span> : null;
  const p = Math.round(((ahora - antes) / antes) * 100);
  return <span className={`text-xs font-semibold ${p >= 0 ? "text-green-700" : "text-red-700"}`}>{p >= 0 ? "▲" : "▼"} {Math.abs(p)}% vs. período anterior</span>;
}

function Kpi({ label, valor, sub }: { label: string; valor: number; sub?: React.ReactNode }) {
  return (
    <div className="rounded-card border border-line bg-card p-3">
      <p className="text-xs text-ink-soft">{label}</p>
      <p className="text-2xl font-bold tabular-nums">{n(valor)}</p>
      {sub && <div className="mt-0.5">{sub}</div>}
    </div>
  );
}

/** Gráfico de línea o barras en SVG, dibujado en el servidor (sin librerías). */
function Grafico({ titulo, serie, campo, tipo = "linea" }: { titulo: string; serie: Dia[]; campo: keyof Dia; tipo?: "linea" | "barras" }) {
  const W = 640, H = 180, P = 28;
  const vals = serie.map((d) => Number(d[campo]) || 0);
  const max = Math.max(1, ...vals);
  const min = tipo === "linea" ? Math.min(...vals) * 0.95 : 0;
  const x = (i: number) => P + (i * (W - P * 2)) / Math.max(1, vals.length - 1);
  const y = (v: number) => H - P - ((v - min) / Math.max(1, max - min)) * (H - P * 2);
  const etiquetas = [0, Math.floor((vals.length - 1) / 2), vals.length - 1];
  const fecha = (s: string) => new Date(s + "T12:00:00").toLocaleDateString("es-PY", { day: "numeric", month: "short" });
  const total = vals.reduce((a, b) => a + b, 0);
  return (
    <figure className="rounded-card border border-line bg-card p-3">
      <figcaption className="flex items-baseline justify-between text-sm font-semibold">
        <span>{titulo}</span>
        <span className="tabular-nums text-ink-soft">{tipo === "linea" ? `hoy: ${n(vals.at(-1))}` : `total: ${n(total)}`}</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 h-auto w-full" role="img" aria-label={titulo}>
        <line x1={P} x2={W - P} y1={H - P} y2={H - P} stroke="currentColor" opacity=".15" />
        <text x={P - 4} y={y(max) + 4} fontSize="10" textAnchor="end" fill="currentColor" opacity=".55">{n(max)}</text>
        {tipo === "linea" ? (
          <>
            <path d={`M${x(0)},${H - P} ` + vals.map((v, i) => `L${x(i)},${y(v)}`).join(" ") + ` L${x(vals.length - 1)},${H - P} Z`} fill="#c6f432" opacity=".35" />
            <polyline points={vals.map((v, i) => `${x(i)},${y(v)}`).join(" ")} fill="none" stroke="#1f3d2b" strokeWidth="2" />
          </>
        ) : (
          vals.map((v, i) => {
            const w = Math.max(1, ((W - P * 2) / vals.length) * 0.7);
            return <rect key={i} x={x(i) - w / 2} y={y(v)} width={w} height={H - P - y(v)} fill="#1f3d2b" rx="1"><title>{`${fecha(serie[i].dia)}: ${v}`}</title></rect>;
          })
        )}
        {etiquetas.map((i) => serie[i] && (
          <text key={i} x={x(i)} y={H - 8} fontSize="10" textAnchor="middle" fill="currentColor" opacity=".55">{fecha(serie[i].dia)}</text>
        ))}
      </svg>
    </figure>
  );
}

export async function Dashboard({ dias }: { dias: number }) {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("admin_dashboard", { p_days: dias });
  if (error || !data) return <p className="text-red-700">No pude cargar el tablero: {error?.message}</p>;
  const d = data as Data;
  const k = d.kpis;
  const maxCat = Math.max(1, ...d.top_categorias.map((c) => c.visitas));

  return (
    <div className="space-y-4">
      <nav className="flex flex-wrap gap-2 text-sm">
        {PERIODOS.map(([v, l]) => (
          <Link key={v} href={`/admin?t=tablero&d=${v}`} aria-current={dias === v ? "page" : undefined}
            className={`rounded-full px-3 py-1 ${dias === v ? "bg-ink text-lima" : "border border-line bg-card"}`}>{l}</Link>
        ))}
      </nav>

      <section className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Kpi label={`Usuarios nuevos (${dias} d)`} valor={k.usuarios_nuevos} sub={<Var ahora={k.usuarios_nuevos} antes={k.usuarios_nuevos_prev} />} />
        <Kpi label="Usuarios activos (7 d / 30 d)" valor={k.activos_7d} sub={<span className="text-xs text-ink-soft">{n(k.activos_30d)} en 30 días · {n(k.usuarios)} en total</span>} />
        <Kpi label={`Visitas a publicaciones (${dias} d)`} valor={k.visitas} sub={<><Var ahora={k.visitas} antes={k.visitas_prev} /><p className="text-xs text-ink-soft">{n(k.visitantes)} visitantes únicos</p></>} />
        <Kpi label={`Consultas (${dias} d)`} valor={k.consultas} sub={<><Var ahora={k.consultas} antes={k.consultas_prev} /><p className="text-xs text-ink-soft">{n(k.ofertas)} ofertas · {n(k.operaciones_completadas)} ventas cerradas</p></>} />
        <Kpi label="Publicaciones activas" valor={k.publicaciones_activas} sub={<span className="text-xs text-ink-soft">{n(k.publicaciones_usuarios)} de personas · {n(k.publicaciones_tiendas)} de tiendas · {n(k.publicaciones_vitrina)} vitrina</span>} />
        <Kpi label={`Publicaciones nuevas (${dias} d)`} valor={k.publicaciones_nuevas} sub={<Var ahora={k.publicaciones_nuevas} antes={k.publicaciones_nuevas_prev} />} />
        <Kpi label="Tiendas" valor={k.tiendas} sub={<span className="text-xs text-ink-soft">{n(k.tiendas_reclamadas)} reclamadas de {n(k.invitaciones)} invitadas</span>} />
        <Kpi label={`Visitas de robots (${dias} d)`} valor={k.robots} sub={<><Var ahora={k.robots} antes={k.robots_prev} /><p className="text-xs text-ink-soft">buscadores rastreando el sitio (no cuentan como visitas)</p></>} />
        <Kpi label="Conversión visita → consulta" valor={k.visitas ? Math.round((k.consultas / k.visitas) * 1000) / 10 : 0} sub={<span className="text-xs text-ink-soft">% de visitas que terminan en consulta</span>} />
      </section>

      <section className="grid gap-3 md:grid-cols-2">
        <Grafico titulo="Total de publicaciones en el sitio" serie={d.serie} campo="total_publicaciones" />
        <Grafico titulo="Visitas por día" serie={d.serie} campo="visitas" tipo="barras" />
        <Grafico titulo="Usuarios nuevos por día" serie={d.serie} campo="usuarios" tipo="barras" />
        <Grafico titulo="Publicaciones nuevas por día" serie={d.serie} campo="publicaciones" tipo="barras" />
        <Grafico titulo="Visitas de robots por día (Google, Bing, IA…)" serie={d.serie} campo="robots" tipo="barras" />
        <div className="rounded-card border border-line bg-card p-3">
          <h2 className="mb-2 text-sm font-semibold">Robots que nos visitan ({dias} d)</h2>
          {(d.robots_por_tipo ?? []).map((b) => (
            <div key={b.bot} className="mb-1.5">
              <div className="flex justify-between text-xs"><span>{b.bot}</span><span className="tabular-nums">{n(b.visitas)}</span></div>
              <div className="h-1.5 rounded bg-line"><div className="h-1.5 rounded bg-ink" style={{ width: `${(b.visitas / Math.max(1, ...(d.robots_por_tipo ?? []).map((x) => x.visitas))) * 100}%` }} /></div>
            </div>
          ))}
          {!d.robots_por_tipo?.length && <p className="text-sm text-ink-soft">Sin visitas de robots en este período.</p>}
          <p className="mt-2 text-xs text-ink-soft">Que Google pase seguido es buena señal: está indexando las publicaciones.</p>
        </div>
      </section>

      <section className="grid gap-3 md:grid-cols-3">
        <div className="rounded-card border border-line bg-card p-3 md:col-span-2">
          <h2 className="mb-2 text-sm font-semibold">Productos más vistos</h2>
          {!d.top_vistos.length ? <p className="text-sm text-ink-soft">Todavía no hay visitas en este período.</p> : (
            <ol className="divide-y divide-line">
              {d.top_vistos.map((l, i) => (
                <li key={l.id} className="flex items-center gap-3 py-1.5">
                  <span className="w-5 text-right text-xs text-ink-soft">{i + 1}</span>
                  {l.foto ? <img src={photoUrl(l.foto)} alt="" className="h-9 w-9 rounded object-cover" loading="lazy" /> : <span className="h-9 w-9 rounded bg-line" />}
                  <Link href={`/publicacion/${l.id}`} className="min-w-0 flex-1 truncate text-sm hover:underline">{l.title}</Link>
                  {l.vitrina && <span className="rounded bg-line px-1.5 text-[10px]">vitrina</span>}
                  {l.price_amount ? <span className="hidden text-xs tabular-nums text-ink-soft sm:inline">{formatMoney({ amount: l.price_amount, currency: l.currency })}</span> : null}
                  <span className="w-14 text-right text-sm font-semibold tabular-nums">{n(l.visitas)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className="space-y-3">
          <div className="rounded-card border border-line bg-card p-3">
            <h2 className="mb-2 text-sm font-semibold">Categorías más vistas</h2>
            {d.top_categorias.map((c) => (
              <div key={c.category} className="mb-1.5">
                <div className="flex justify-between text-xs"><span>{CATEGORIES[c.category as CategorySlug]?.label ?? c.category}</span><span className="tabular-nums">{n(c.visitas)}</span></div>
                <div className="h-1.5 rounded bg-line"><div className="h-1.5 rounded bg-ink" style={{ width: `${(c.visitas / maxCat) * 100}%` }} /></div>
              </div>
            ))}
            {!d.top_categorias.length && <p className="text-sm text-ink-soft">Sin datos.</p>}
          </div>
          <div className="rounded-card border border-line bg-card p-3">
            <h2 className="mb-2 text-sm font-semibold">Más consultados</h2>
            {d.top_consultados.map((l) => (
              <p key={l.id} className="flex justify-between gap-2 text-sm"><Link href={`/publicacion/${l.id}`} className="truncate hover:underline">{l.title}</Link><span className="tabular-nums">{l.consultas}</span></p>
            ))}
            {!d.top_consultados.length && <p className="text-sm text-ink-soft">Sin consultas en este período.</p>}
          </div>
        </div>
      </section>
      <p className="text-xs text-ink-soft">Visitas: una por persona, por publicación y por día; no cuentan las del propio vendedor. Activos: usuarios que iniciaron sesión en el período. Robots: buscadores y vistas previas de links, medidos aparte.</p>
    </div>
  );
}
