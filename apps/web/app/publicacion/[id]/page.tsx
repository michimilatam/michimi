import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { notFound } from "next/navigation";
import { FIELD_LABEL, CATEGORIES, CONDITIONS, subcategoryLabel, formatMoney, formatPrice, summarize, BADGE_LABEL, type CategorySlug, type Condition, type CurrencyCode } from "@michimi/core";
import { supabaseServer } from "@/lib/supabase/server";
import { photoUrl } from "@/lib/photo";
import { ContactButtons } from "./ContactButtons";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { StoreBadge } from "@/components/StoreBadge";
import { ShareButtons } from "@/components/ShareButtons";
import { FavoriteButton } from "@/components/FavoriteButton";
import { ReportButton } from "@/components/ReportButton";
import { ViewTracker } from "@/components/ViewTracker";
import { StatsPanel, statsTips, getStats } from "@/components/ListingStats";
import { ListingCard, type ListingCardData } from "@/components/ListingCard";
import { SITE, productUrl, serviceUrl } from "@/lib/seo";

type P = Promise<{ id: string }>;
type SP = Promise<{ fotos_fallidas?: string }>;

async function load(id: string) {
  const supabase = await supabaseServer();
  const { data } = await supabase
    .from("listings")
    .select("*, listing_photos(path,position), seller:profiles!listings_seller_id_fkey(id,display_name,avatar_url,created_at,last_active_at,profession,professional_status), store:stores(id,slug,name,avatar_url,created_at)")
    .eq("id", id)
    .maybeSingle();
  return { supabase, l: data };
}

export async function generateMetadata({ params }: { params: P }): Promise<Metadata> {
  const { l } = await load((await params).id);
  if (!l) return {};
  const cover = [...(l.listing_photos ?? [])].sort((a: { position: number }, b: { position: number }) => a.position - b.position)[0];
  const price = formatPrice({ priceType: l.price_type, amount: l.price_amount, currency: l.currency }, (a) => formatMoney({ amount: a, currency: l.currency as CurrencyCode }));
  const where = [l.city, l.region].filter(Boolean).join(", ");
  const title = `${l.title} – ${price} en ${l.city}`;
  const description = `${l.title} en ${where}. ${price}. ${(l.description || "").slice(0, 110)} Contactá ${l.kind === "servicio" ? "al profesional" : "al vendedor"} por chat en Michimi.`.trim();
  return { title, description, alternates: { canonical: `/publicacion/${l.id}` },
    robots: l.status === "pausada" ? { index: false } : undefined,
    openGraph: { title, description, ...(cover ? { images: [photoUrl(cover.path)] } : {}) } };
}

export default async function Publicacion({ params, searchParams }: { params: P; searchParams: SP }) {
  const { id } = await params;
  const { fotos_fallidas } = await searchParams;
  const { supabase, l } = await load(id);
  if (!l) notFound();
  const { data: auth } = await supabase.auth.getUser();
  const { data: rep } = await supabase.from("user_reputation").select("*").eq("user_id", l.seller.id).maybeSingle();
  const { data: sellerRatings } = await supabase.from("ratings").select("score").eq("ratee_id", l.seller.id).eq("role", "seller");
  const r = summarize((sellerRatings ?? []).map((x) => x.score));
  const photos = [...l.listing_photos].sort((a: { position: number }, b: { position: number }) => a.position - b.position);
  const attrs = Object.entries((l.attributes ?? {}) as Record<string, string>);
  const { data: canManage } = auth.user ? await supabase.rpc("can_manage_listing", { p_listing: l.id }) : { data: false };
  const isOwner = !!canManage;
  const svc = l.kind === "servicio";
  const { data: fav } = auth.user ? await supabase.from("favorites").select("listing_id").eq("user_id", auth.user.id).eq("listing_id", l.id).maybeSingle() : { data: null };
  const days = Math.floor((Date.now() - new Date(l.availability_confirmed_at).getTime()) / 86_400_000);
  // Publicaciones parecidas: enlaces internos que ayudan a Google a descubrir y valorar cada página.
  const { data: related } = await supabase.from("listings")
    .select("id,title,price_amount,price_type,currency,condition,city,region,status,seller_id,coverage_regions,subcategory,listing_photos(path,thumb_path,position),seller:profiles!listings_seller_id_fkey(display_name,avatar_url,profession,professional_status)")
    .eq("category", l.category).eq("status", "activa").is("deleted_at", null).neq("id", l.id)
    .eq(l.subcategory ? "subcategory" : "category", l.subcategory ?? l.category)
    .order("created_at", { ascending: false }).limit(8);
  const catLabel = CATEGORIES[l.category as CategorySlug]?.label;
  const subLabel = subcategoryLabel(l.category, l.subcategory);
  const catHref = svc ? serviceUrl() : productUrl(l.category);
  const subHref = l.subcategory ? (svc ? serviceUrl(l.subcategory) : productUrl(l.category, l.subcategory)) : null;
  const regionHref = l.region ? (svc ? serviceUrl(l.subcategory ?? undefined, l.region) : productUrl(l.category, l.subcategory ?? undefined, l.region)) : null;
  const crumbs = [
    { name: "Inicio", url: SITE },
    { name: svc ? "Servicios" : catLabel, url: SITE + catHref },
    ...(subHref && subLabel ? [{ name: subLabel, url: SITE + subHref }] : []),
    { name: l.title, url: `${SITE}/publicacion/${l.id}` },
  ];

  return (
    <>
    <article className="grid gap-8 lg:grid-cols-[1.4fr_1fr]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({
        "@context": "https://schema.org", "@type": "BreadcrumbList",
        itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.url })),
      }) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(svc ? {
        "@context": "https://schema.org", "@type": "Service", name: l.title, description: l.description || l.title,
        serviceType: subcategoryLabel(l.category, l.subcategory) ?? "Servicio",
        areaServed: (l.coverage_regions?.length ? l.coverage_regions : [l.region ?? l.city]).map((a: string) => ({ "@type": "AdministrativeArea", name: a })),
        provider: { "@type": "Person", name: l.seller.display_name },
        ...(photos[0] ? { image: photos.map((p: { path: string }) => photoUrl(p.path)) } : {}),
        ...(l.price_amount ? { offers: { "@type": "Offer", price: (l.price_amount / 10 ** (l.currency === "PYG" ? 0 : 2)).toString(), priceCurrency: l.currency } } : {}),
      } : {
        "@context": "https://schema.org", "@type": "Product", name: l.title, description: l.description || l.title,
        category: subcategoryLabel(l.category, l.subcategory) ?? CATEGORIES[l.category as CategorySlug]?.label,
        ...(photos[0] ? { image: photos.map((p: { path: string }) => photoUrl(p.path)) } : {}),
        offers: { "@type": "Offer", url: `https://www.michimi.com/publicacion/${l.id}`, price: ((l.price_amount ?? 0) / 10 ** (l.currency === "PYG" ? 0 : 2)).toString(), priceCurrency: l.currency,
          itemCondition: l.condition === "nuevo" ? "https://schema.org/NewCondition" : "https://schema.org/UsedCondition",
          availability: l.status === "activa" ? "https://schema.org/InStock" : "https://schema.org/SoldOut",
          areaServed: l.city, seller: { "@type": "Person", name: l.seller.display_name } },
      }) }} />
      <div className="grid grid-cols-2 gap-2 content-start">
        {fotos_fallidas && <p className="col-span-2 rounded-xl bg-warn/10 p-3 text-sm text-warn">La publicación se creó, pero {fotos_fallidas} foto(s) no se pudieron subir.</p>}
        {photos.length === 0 && <div className="col-span-2 flex aspect-[4/3] items-center justify-center rounded-xl bg-line text-ink-soft">Sin fotos todavía</div>}
        {photos.map((p: { path: string }, i: number) => (
          <img key={p.path} src={photoUrl(p.path)} alt={`${l.title} — foto ${i + 1}`} className={`w-full rounded-xl object-cover ${i === 0 ? "col-span-2 aspect-[4/3]" : "aspect-square"}`} />
        ))}
      </div>

      <div className="space-y-5">
        <div>
          <nav aria-label="Ubicación en el sitio" className="text-sm text-ink-soft">
            <Link href={catHref} className="hover:underline">{svc ? "Servicios" : catLabel}</Link>
            {subHref && subLabel && <> › <Link href={subHref} className="hover:underline">{subLabel}</Link></>}
            {" · "}{regionHref ? <Link href={regionHref} className="hover:underline">{l.city}{l.region && l.region !== l.city ? `, ${l.region}` : ""}</Link> : l.city}
          </nav>
          <div className="flex items-start justify-between gap-3"><h1 className="text-2xl font-bold">{l.title}</h1>{!isOwner && <FavoriteButton listingId={l.id} initial={!!fav} loggedIn={!!auth.user} />}</div>
          <p className="mt-2 text-3xl font-bold tabular-nums">{formatPrice({ priceType: l.price_type, amount: l.price_amount, currency: l.currency }, (a) => formatMoney({ amount: a, currency: l.currency as CurrencyCode }))}</p>
          <p className="mt-1 text-sm">
            {!svc && <span className="rounded-full bg-ink px-2 py-0.5 text-lima">{CONDITIONS[l.condition as Condition]}</span>}
            <span className="ml-2 text-ink-soft">Disponibilidad confirmada {days === 0 ? "hoy" : `hace ${days} días`}</span>
          </p>
        </div>

        {/* Publicación transparente: qué afirma, qué demuestra, qué falta verificar */}
        {svc ? (
        <section className="rounded-card border border-line bg-card p-4 text-[15px]">
          <h2 className="font-semibold">El servicio</h2>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-ink-soft">Atiende en</dt><dd>{(l.coverage_regions?.length ? l.coverage_regions : [l.region ?? l.city]).join(", ")}</dd>
            {l.schedule && (<><dt className="text-ink-soft">Horario</dt><dd>{l.schedule}</dd></>)}
            <dt className="text-ink-soft">Trabajos</dt><dd>{rep?.sales_completed ?? 0} completados en Michimi</dd>
          </dl>
          <p className="mt-3 text-sm text-ink-soft">Acordá el precio por chat. Cuando aceptes el presupuesto, recibís un PIN: dáselo al profesional solo cuando el trabajo esté terminado.</p>
        </section>
        ) : (
        <section className="rounded-card border border-line bg-card p-4 text-[15px]">
          <h2 className="font-semibold">Ficha</h2>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">
            {attrs.map(([k, v]) => (<Fragment key={k}><dt className="text-ink-soft">{FIELD_LABEL[k] ?? k.replace("_", " ")}</dt><dd>{v}</dd></Fragment>))}
            <dt className="text-ink-soft">Fotos</dt><dd>{photos.length} {photos.length === 1 ? "foto" : "fotos"}</dd>
            {l.accessories && (<><dt className="text-ink-soft">Incluye</dt><dd>{l.accessories}</dd></>)}
          </dl>
          <p className="mt-3 text-sm"><b>Defectos declarados:</b> {l.defects || "El vendedor no declaró defectos."}</p>
        </section>
        )}

        {l.web_source ? (
          <div className="space-y-2">
            <p className="rounded-xl bg-line/60 p-3 text-sm">
              Producto encontrado en la web:{" "}
              {/^https?:\/\//.test(l.web_source)
                ? <a href={l.web_source} target="_blank" rel="nofollow noopener" className="break-all font-semibold underline">{l.web_source.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</a>
                : <b>{l.web_source}</b>}
              . Este comercio todavía no vende por Michimi, por eso no podés consultar ni ofertar acá.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled className="btn-primary cursor-not-allowed opacity-50">Hacer una oferta</button>
              <button type="button" disabled className="btn-ghost cursor-not-allowed opacity-50">Preguntar</button>
            </div>
            <p className="text-xs text-ink-soft">¿Es tu comercio? Escribinos a <a href="mailto:comercios@michimi.com" className="underline">comercios@michimi.com</a> y la reclamás gratis.</p>
          </div>
        ) : (
          <ContactButtons service={svc} listingId={l.id} currency={l.currency} price={l.price_amount} isOwner={isOwner} loggedIn={!!auth.user} status={l.status} />
        )}

        {isOwner && <Link href={`/publicacion/${l.id}/editar`} className="btn-ghost w-full">Editar publicación</Link>}
        {isOwner && <StatsPanel listingId={l.id} tips={statsTips((await getStats([l.id])).get(l.id) ?? { views: 0, views_7d: 0, views_today: 0, shares: 0, favorites: 0, chats: 0, offers: 0 }, { photos: photos.length, daysOnline: Math.floor((Date.now() - new Date(l.created_at).getTime()) / 86_400_000), service: svc, hasDescription: !!l.description })} />}
        {!isOwner && <ViewTracker listingId={l.id} />}
        <ShareButtons path={`/publicacion/${l.id}`} title={l.title} />
        {!isOwner && <ReportButton listingId={l.id} sellerId={l.seller_id} loggedIn={!!auth.user} />}

        <Link href={l.store ? `/tienda/${l.store.slug}` : `/perfil/${l.seller.id}`} className="flex items-center gap-3 rounded-card border border-line bg-card p-4">
          {l.store ? (l.store.avatar_url ? <img src={l.store.avatar_url} alt="" className="h-12 w-12 rounded-full object-cover" /> : <div className="grid h-12 w-12 place-items-center rounded-full bg-ink text-lg font-bold text-lima">{l.store.name.slice(0, 1)}</div>) : l.seller.avatar_url ? <img src={l.seller.avatar_url} alt="" className="h-12 w-12 rounded-full" /> : <div className="h-12 w-12 rounded-full bg-line" />}
          <div>
            <p className="flex items-center gap-1.5 font-semibold">{l.store ? <>{l.store.name}<StoreBadge label /></> : <>{l.seller.display_name}{l.seller.professional_status === "verificado" && <VerifiedBadge label />}</>}</p>
            {svc && l.seller.profession && <p className="text-sm">{l.seller.profession}</p>}
            <p className="text-sm text-ink-soft">
              {svc ? "Profesional" : "Vendedor"}: {r.count ? `${r.score.toFixed(1)}★` : "sin calificaciones"} · {BADGE_LABEL[r.badge]} · {rep?.sales_completed ?? 0} {svc ? "trabajos" : "ventas"}
            </p>
            <p className="text-xs text-ink-soft">En Michimi desde {new Date((l.store ?? l.seller).created_at).toLocaleDateString("es-PY", { month: "long", year: "numeric" })}</p>
          </div>
        </Link>

        {l.description && <section>
          <h2 className="font-semibold">Descripción</h2>
          <p className="mt-1 whitespace-pre-line text-[15px] leading-relaxed">{l.description}</p>
        </section>}
      </div>
    </article>
    {!!related?.length && (
      <section className="mt-10">
        <h2 className="mb-3 flex items-baseline justify-between text-lg font-semibold">
          <span>Más {svc ? "servicios" : "publicaciones"} de {subLabel ?? catLabel}</span>
          <Link href={subHref ?? catHref} className="text-sm font-normal underline">Ver todas</Link>
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {(related as unknown as ListingCardData[]).map((x) => <ListingCard key={x.id} l={x} />)}
        </div>
      </section>
    )}
    </>
  );
}
