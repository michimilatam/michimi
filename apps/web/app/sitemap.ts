import type { MetadataRoute } from "next";
import { createClient } from "@supabase/supabase-js";
import { CATEGORIES, COUNTRIES, type CategorySlug } from "@michimi/core";
import { SITE, SEO_COUNTRY, productUrl, serviceUrl } from "@/lib/seo";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  // La API devuelve como máximo 1000 filas por pedido: se piden por páginas.
  type Row = { id: string; kind: string; category: string; subcategory: string | null; region: string | null; coverage_regions: string[] | null; updated_at: string | null };
  const data: Row[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data: page } = await supabase.from("listings").select("id,kind,category,subcategory,region,coverage_regions,updated_at:availability_confirmed_at")
      .eq("country", SEO_COUNTRY).in("status", ["activa", "reservada"]).order("created_at", { ascending: false }).range(from, from + 999);
    data.push(...((page ?? []) as Row[]));
    if (!page || page.length < 1000) break;
  }
  const { data: stores } = await supabase.from("stores").select("slug").is("deleted_at", null);
  const regions = new Set<string>(COUNTRIES[SEO_COUNTRY].regions);
  // Solo páginas que tienen publicaciones: las vacías no aportan y gastan rastreo.
  const urls = new Map<string, number>();
  const add = (u: string, prio: number) => urls.set(u, Math.max(urls.get(u) ?? 0, prio));
  for (const l of data ?? []) {
    if (l.kind === "servicio") {
      if (!l.subcategory) continue;
      add(serviceUrl(l.subcategory), 0.8);
      for (const r of [l.region, ...(l.coverage_regions ?? [])]) if (r && regions.has(r)) { add(serviceUrl(l.subcategory, r), 0.7); add(serviceUrl(undefined, r), 0.7); }
    } else {
      const cat = l.category as CategorySlug;
      if (!CATEGORIES[cat]) continue;
      add(productUrl(cat), 0.8);
      if (l.subcategory) add(productUrl(cat, l.subcategory), 0.6);
      if (l.region && regions.has(l.region)) add(productUrl(cat, undefined, l.region), 0.6);
    }
  }
  const out: MetadataRoute.Sitemap = [
    { url: SITE, changeFrequency: "hourly", priority: 1 },
    { url: `${SITE}/servicios`, changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE}/pedidos`, changeFrequency: "hourly", priority: 0.6 },
    { url: `${SITE}/mayoristas`, changeFrequency: "weekly", priority: 0.7 },
    ...[...urls].map(([u, priority]) => ({ url: SITE + u, changeFrequency: "daily" as const, priority })),
  ];
  for (const st of stores ?? []) out.push({ url: `${SITE}/tienda/${st.slug}`, changeFrequency: "daily", priority: 0.7 });
  for (const l of data ?? []) out.push({ url: `${SITE}/publicacion/${l.id}`, lastModified: l.updated_at ?? undefined, changeFrequency: "daily", priority: 0.7 });
  return out;
}
