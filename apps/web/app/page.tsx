import Link from "next/link";
import { CATEGORIES, CONDITIONS, subcategoryLabel, type CategorySlug, COUNTRIES, CURRENCIES, currenciesFor, flag } from "@michimi/core";
import { supabaseServer } from "@/lib/supabase/server";
import { currentCountry } from "@/lib/country";
import { ListingCard, type ListingCardData } from "@/components/ListingCard";
import { ServiceCard, type ServiceCardData } from "@/components/ServiceCard";
import { SaveSearch } from "@/components/SaveSearch";
import { AutoFilterForm } from "@/components/AutoFilterForm";

const M2 = [
  { v: "100", l: "Hasta 100 m²", min: 0, max: 100 },
  { v: "100-300", l: "100 a 300 m²", min: 100, max: 300 },
  { v: "300-1000", l: "300 a 1.000 m²", min: 300, max: 1000 },
  { v: "1000-10000", l: "1.000 m² a 1 ha", min: 1000, max: 10000 },
  { v: "10000", l: "Más de 1 ha", min: 10000, max: 0 },
];

type SP = Promise<{ q?: string; cat?: string; sub?: string; cond?: string; cur?: string; orden?: string; region?: string; tipo?: string; op?: string; dorm?: string; m2?: string }>;

export default async function Home({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const servicios = sp.tipo === "servicios";
  const mixed = !!sp.q && !sp.tipo; // búsqueda desde el header: productos y servicios, separados
  const country = await currentCountry();
  const c = COUNTRIES[country];
  const supabase = await supabaseServer();
  const SELECT = "id,title,price_amount,price_type,currency,condition,city,region,status,seller_id,coverage_regions,subcategory,listing_photos(path,thumb_path,position),seller:profiles!listings_seller_id_fkey(display_name,avatar_url,profession,professional_status)";
  // Portada sin filtros ni orden: mezcla aleatoria, así cada visita muestra productos distintos.
  const random = !servicios && !sp.q && !sp.op && !sp.dorm && !sp.m2 && !sp.cat && !sp.sub && !sp.region && !sp.cond && !sp.cur && !sp.orden;
  let randomIds: string[] | null = null;
  if (random) {
    const { data: ids } = await supabase.from("listings").select("id").eq("country", country).eq("kind", "producto").eq("status", "activa").order("created_at", { ascending: false }).limit(3000);
    const pool = (ids ?? []).map((x) => x.id as string);
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    randomIds = pool.slice(0, 48);
  }

  let query = supabase
    .from("listings")
    .select("id,title,price_amount,price_type,currency,condition,city,region,status,seller_id,coverage_regions,subcategory,listing_photos(path,thumb_path,position),seller:profiles!listings_seller_id_fkey(display_name,avatar_url,profession,professional_status)")
    .eq("country", country)
    .eq("kind", servicios ? "servicio" : "producto")
    .in("status", ["activa", "reservada"])
    .limit(48);
  if (sp.q) query = query.textSearch("search", sp.q, { type: "websearch", config: "spanish" });
  if (sp.region) query = servicios ? query.or(`region.eq.${sp.region},coverage_regions.cs.{"${sp.region}"}`) : query.eq("region", sp.region);
  const cat = servicios ? "servicios" : sp.cat;
  if (cat && !servicios) query = query.eq("category", cat);
  if (cat && sp.sub) query = query.eq("subcategory", sp.sub);
  if (!servicios && sp.cond) query = query.eq("condition", sp.cond);
  if (sp.cur) query = query.eq("currency", sp.cur);
  // Filtros propios de inmuebles
  if (cat === "inmuebles") {
    if (sp.op === "venta") query = query.ilike("attributes->>operacion", "%venta%");
    if (sp.op === "alquiler") query = query.in("attributes->>operacion", ["Alquiler", "Venta o alquiler"]);
    if (sp.op === "temporario") query = query.eq("attributes->>operacion", "Alquiler temporario");
    if (Number(sp.dorm) > 0) query = query.gte("dormitorios_n", Number(sp.dorm));
    const m2 = M2.find((x) => x.v === sp.m2);
    if (m2) { if (m2.min) query = query.gte("superficie_n", m2.min); if (m2.max) query = query.lt("superficie_n", m2.max); }
  }
  if (randomIds) query = query.in("id", randomIds.length ? randomIds : ["00000000-0000-0000-0000-000000000000"]);
  query = sp.orden === "precio" ? query.order("price_amount", { nullsFirst: false }) : query.order("created_at", { ascending: false });
  const { data: raw, error } = await query;
  const order = new Map((randomIds ?? []).map((id, i) => [id, i]));
  const data = randomIds && raw ? [...raw].sort((a, b) => (order.get(a.id as string) ?? 0) - (order.get(b.id as string) ?? 0)) : raw;

  // Búsqueda mixta: además de productos, traemos los servicios que coinciden (sección aparte).
  let svcData: typeof data = null;
  if (mixed) {
    let sq = supabase.from("listings")
      .select("id,title,price_amount,price_type,currency,condition,city,region,status,seller_id,coverage_regions,subcategory,listing_photos(path,thumb_path,position),seller:profiles!listings_seller_id_fkey(display_name,avatar_url,profession,professional_status)")
      .eq("country", country).eq("kind", "servicio").eq("status", "activa")
      .textSearch("search", sp.q!, { type: "websearch", config: "spanish" }).order("created_at", { ascending: false }).limit(12);
    if (sp.region) sq = sq.or(`region.eq.${sp.region},coverage_regions.cs.{"${sp.region}"}`);
    svcData = (await sq).data;
  }
  const all = [...(data ?? []), ...(svcData ?? [])];

  const { data: auth } = await supabase.auth.getUser();
  const favs = new Set<string>();
  if (auth.user && all.length) {
    const { data: f } = await supabase.from("favorites").select("listing_id").eq("user_id", auth.user.id).in("listing_id", all.map((l) => l.id as string));
    for (const x of f ?? []) favs.add(x.listing_id);
  }
  const filters = { tipo: servicios ? "servicio" : "producto", cat: servicios ? "" : sp.cat ?? "", sub: sp.sub ?? "", region: sp.region ?? "", cond: sp.cond ?? "", cur: sp.cur ?? "" };
  const hasFilter = !!(sp.q || sp.cat || sp.sub || sp.region || sp.cond || sp.cur);

  // Reputación de los profesionales (para las tarjetas de servicio)
  const rep = new Map<string, { avg: number | null; count: number; done: number }>();
  const svcRows = servicios ? data ?? [] : svcData ?? [];
  if (svcRows.length) {
    const ids = [...new Set(svcRows.map((l) => l.seller_id as string))];
    const { data: reps } = await supabase.from("user_reputation").select("user_id,seller_avg,seller_count,sales_completed").in("user_id", ids);
    for (const r of reps ?? []) rep.set(r.user_id, { avg: r.seller_avg ? Number(r.seller_avg) : null, count: Number(r.seller_count), done: Number(r.sales_completed) });
  }


  return (
    <div className="space-y-3 md:space-y-5">
      <h1 className="sr-only">{servicios ? `Servicios y profesionales en ${c.name}` : `Compra y venta de productos usados y nuevos en ${c.name}`}</h1>

      {servicios && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-line bg-card px-3 py-2 text-sm">
          <span className="font-semibold">¿Necesitás un profesional?</span>
          <Link href="/pedidos/nuevo" className="font-semibold underline decoration-lima decoration-2 underline-offset-4">Pedí presupuestos gratis</Link>
          <span className="text-ink-soft">·</span>
          <Link href="/pedidos" className="text-ink-soft hover:text-ink hover:underline">Soy profesional: ver pedidos</Link>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-[220px_1fr] md:gap-6">
        <aside>
          <input id="ver-filtros" type="checkbox" className="peer sr-only" />
          <label htmlFor="ver-filtros" className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold md:hidden">
            Filtros <span className="text-ink-soft" aria-hidden="true">▾</span>
          </label>
          <AutoFilterForm className="mt-3 hidden space-y-4 peer-checked:block md:mt-0 md:block">
            {servicios && <input type="hidden" name="tipo" value="servicios" />}
            {sp.q && <input type="hidden" name="q" value={sp.q} />}
            <div>
              <label className="label" htmlFor="region">{c.regionLabel}</label>
              <select id="region" name="region" defaultValue={sp.region ?? ""} className="field">
                <option value="">Todo {c.name}</option>
                {c.regions.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            {servicios ? (
              <div>
                <label className="label" htmlFor="sub">Tipo de servicio</label>
                <select id="sub" name="sub" defaultValue={sp.sub ?? ""} className="field">
                  <option value="">Todos</option>
                  {CATEGORIES.servicios.subs.map((x) => <option key={x.slug} value={x.slug}>{x.label}</option>)}
                </select>
              </div>
            ) : (
              <>
                <div>
                  <label className="label" htmlFor="cat">Categoría</label>
                  <select id="cat" name="cat" defaultValue={sp.cat ?? ""} className="field">
                    <option value="">Todas</option>
                    {Object.entries(CATEGORIES).filter(([k]) => k !== "servicios").map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                </div>
                {sp.cat && sp.cat in CATEGORIES && (
                  <div>
                    <label className="label" htmlFor="sub">Subcategoría</label>
                    <select id="sub" name="sub" defaultValue={sp.sub ?? ""} className="field">
                      <option value="">Todas</option>
                      {CATEGORIES[sp.cat as CategorySlug].subs.map((x) => <option key={x.slug} value={x.slug}>{x.label}</option>)}
                    </select>
                  </div>
                )}
                {sp.cat === "inmuebles" && (
                  <>
                    <div>
                      <label className="label" htmlFor="op">Operación</label>
                      <select id="op" name="op" defaultValue={sp.op ?? ""} className="field">
                        <option value="">Venta y alquiler</option>
                        <option value="venta">Venta</option>
                        <option value="alquiler">Alquiler</option>
                        <option value="temporario">Alquiler temporario</option>
                      </select>
                    </div>
                    <div>
                      <label className="label" htmlFor="dorm">Dormitorios</label>
                      <select id="dorm" name="dorm" defaultValue={sp.dorm ?? ""} className="field">
                        <option value="">Cualquiera</option>
                        {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}{n === 4 ? " o más" : "+"}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="label" htmlFor="m2">Superficie</label>
                      <select id="m2" name="m2" defaultValue={sp.m2 ?? ""} className="field">
                        <option value="">Cualquiera</option>
                        {M2.map((x) => <option key={x.v} value={x.v}>{x.l}</option>)}
                      </select>
                    </div>
                  </>
                )}
                {sp.cat !== "inmuebles" && <div>
                  <label className="label" htmlFor="cond">Estado</label>
                  <select id="cond" name="cond" defaultValue={sp.cond ?? ""} className="field">
                    <option value="">Cualquiera</option>
                    {Object.entries(CONDITIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>}
              </>
            )}
            <div>
              <label className="label" htmlFor="cur">Moneda</label>
              <select id="cur" name="cur" defaultValue={sp.cur ?? ""} className="field">
                <option value="">{CURRENCIES[c.local].symbol} y US$</option>
                {currenciesFor(country).map((k) => <option key={k} value={k}>{CURRENCIES[k].label} ({CURRENCIES[k].symbol})</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="orden">Ordenar</label>
              <select id="orden" name="orden" defaultValue={sp.orden ?? ""} className="field">
                <option value="">{servicios ? "Más recientes" : "Variados"}</option>
                {!servicios && <option value="recientes">Más recientes</option>}
                <option value="precio">Menor precio</option>
              </select>
            </div>
          </AutoFilterForm>
        </aside>

        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            {sp.q ? <h1 className="text-xl font-bold">Resultados para “{sp.q}”</h1> : <span />}
            {hasFilter && <SaveSearch query={sp.q ?? ""} filters={filters} country={country} loggedIn={!!auth.user} />}
          </div>
          {error && <p className="text-bad">No pudimos cargar las publicaciones. Probá de nuevo en un momento.</p>}
          {mixed ? (
            <div className="space-y-6">
              {!all.length && <p className="rounded-card border border-dashed border-line p-10 text-center text-ink-soft">No encontramos productos ni servicios para “{sp.q}”. Probá con otras palabras.</p>}
              {!!data?.length && (
                <div>
                  <h2 className="mb-2 flex items-baseline justify-between text-lg font-semibold">Productos <span className="text-sm font-normal text-ink-soft">{data.length}</span></h2>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                    {(data as unknown as ListingCardData[]).map((l) => <ListingCard key={l.id} l={l} faved={auth.user ? favs.has(l.id) : undefined} />)}
                  </div>
                </div>
              )}
              {!!svcData?.length && (
                <div>
                  <h2 className="mb-2 flex items-baseline justify-between text-lg font-semibold">Servicios <Link href={`/?tipo=servicios&q=${encodeURIComponent(sp.q!)}`} className="text-sm font-normal underline">Ver todos ({svcData.length})</Link></h2>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {(svcData as unknown as ServiceCardData[]).map((l) => <ServiceCard key={l.id} l={l} rep={rep.get(l.seller_id)} faved={auth.user ? favs.has(l.id) : undefined} />)}
                  </div>
                </div>
              )}
            </div>
          ) : <>
          {data && data.length === 0 && (
            <div className="rounded-card border border-dashed border-line p-10 text-center">
              <p className="text-lg font-semibold">Todavía no hay nada con esos filtros.</p>
              <p className="mt-1 text-ink-soft">{servicios ? "¿Sos profesional? Ofrecé tu servicio gratis." : "Sé el primero en publicar: vender en Michimi es gratis."}</p>
              <Link href={servicios ? "/publicar?tipo=servicio" : "/publicar"} className="btn-primary mt-4">{servicios ? "Ofrecer un servicio" : "Publicar un producto"}</Link>
            </div>
          )}
          {servicios ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(data as unknown as ServiceCardData[] | null)?.map((l) => <ServiceCard key={l.id} l={l} rep={rep.get(l.seller_id)} faved={auth.user ? favs.has(l.id) : undefined} />)}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {(data as unknown as ListingCardData[] | null)?.map((l, i) => <ListingCard key={l.id} l={l} priority={i < 4} faved={auth.user ? favs.has(l.id) : undefined} />)}
            </div>
          )}
          </>}
        </section>
      </div>
    </div>
  );
}
