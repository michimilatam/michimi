import type { Metadata } from "next";
import Link from "next/link";
import { ORDER_LABEL, type OrderStatus } from "@michimi/core";
import { supabaseServer } from "@/lib/supabase/server";
import { fmtDate, gs } from "@/lib/b2b";
import { RepeatOrder } from "@/components/b2b/RepeatOrder";

export const metadata: Metadata = { title: "Mis pedidos mayoristas", robots: { index: false } };

export default async function Pedidos() {
  const supabase = await supabaseServer();
  const { data } = await supabase.from("b2b_orders")
    .select("id,number,status,total_amount,placed_at,branch_snapshot,b2b_suborders(id,status,seller_snapshot)")
    .order("placed_at", { ascending: false }).limit(100);
  return (
    <div className="space-y-4">
      <header className="flex items-end justify-between">
        <h1 className="text-2xl font-bold">Mis pedidos</h1>
        <Link href="/mayoristas/catalogo" className="btn-primary h-10 px-4 text-sm">Nuevo pedido</Link>
      </header>
      {(data ?? []).length === 0 && <p className="rounded-card border border-dashed border-line p-8 text-center text-ink-soft">Todavía no hiciste pedidos.</p>}
      <ul className="divide-y divide-line rounded-card border border-line bg-card">
        {(data ?? []).map((o) => {
          const subs = (o.b2b_suborders ?? []) as { id: string; seller_snapshot: { trade_name: string } }[];
          return (
            <li key={o.id}>
              <Link href={`/mayoristas/pedidos/${o.id}`} className="flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-paper">
                <span>
                  <b>Pedido {o.number}</b> <span className="text-sm text-ink-soft">· {(o.branch_snapshot as { name: string }).name} · {fmtDate(o.placed_at)}</span>
                  <span className="block text-sm text-ink-soft">{subs.map((s) => s.seller_snapshot.trade_name).join(", ")}</span>
                </span>
                <span className="text-right">
                  <span className="block font-semibold tabular-nums">{gs(o.total_amount)}</span>
                  <span className="text-sm text-ink-soft">{ORDER_LABEL[o.status as OrderStatus]}</span>
                </span>
              </Link>
              <div className="px-4 pb-3"><RepeatOrder orderId={o.id} compact /></div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
