"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/client";
import { ListingCard, type ListingCardData } from "@/components/ListingCard";

/**
 * "Más publicaciones de…": se carga en el navegador para no sumar trabajo al servidor
 * (el plan gratuito de Cloudflare corta los pedidos que pasan 10 ms de CPU).
 * Google igual ve los enlaces, porque ejecuta JavaScript al indexar.
 */
export function RelatedListings({ id, category, subcategory, title, href }: {
  id: string; category: string; subcategory: string | null; title: string; href: string;
}) {
  const [items, setItems] = useState<ListingCardData[] | null>(null);
  useEffect(() => {
    let q = supabaseBrowser().from("listings")
      .select("id,title,price_amount,price_type,currency,condition,city,region,status,listing_photos(path,thumb_path,position)")
      .eq("category", category).eq("status", "activa").is("deleted_at", null).neq("id", id);
    if (subcategory) q = q.eq("subcategory", subcategory);
    q.order("created_at", { ascending: false }).limit(8).then(({ data }) => setItems((data ?? []) as unknown as ListingCardData[]));
  }, [id, category, subcategory]);
  if (!items?.length) return null;
  return (
    <section className="mt-10">
      <h2 className="mb-3 flex items-baseline justify-between text-lg font-semibold">
        <span>{title}</span>
        <Link href={href} className="text-sm font-normal underline">Ver todas</Link>
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {items.map((x) => <ListingCard key={x.id} l={x} />)}
      </div>
    </section>
  );
}
