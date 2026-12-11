import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ORDER_LABEL, type OrderStatus } from "@michimi/core";
import { supabaseServer } from "@/lib/supabase/server";
import { fmtDate, gs } from "@/lib/b2b";
import { RepeatOrder } from "@/components/b2b/RepeatOrder";
import { SuborderCard, SUBORDER_SELECT, type SuborderData } from "@/components/b2b/SuborderCard";

export const metadata: Metadata = { title: "Pedido mayorista", robots: { index: false } };

export default async function Pedido({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data: o } = await supabase.from("b2b_orders").select(`id,number,status,total_amount,placed_at,notes,branch_id,branch_snapshot,b2b_suborders(${SUBORDER_SELECT})`).eq("id", id).maybeSingle();
  if (!o) notFound();
  const [{ data: canPlace }, { data: canPay }] = await Promise.all([
    supabase.rpc("b2b_can_branch", { p_branch: o.branch_id, p_perm: "orders.place" }),
    supabase.rpc("b2b_can_branch", { p_branch: o.branch_id, p_perm: "payments.declare" }),
  ]);
  const subs = (o.b2b_suborders ?? []) as unknown as SuborderData[];
  const b = o.branch_snapshot as { name: string; address: string; city: string };
  return (
    <div className="space-y-4">
      <header>
        <Link href="/mayoristas/pedidos" className="text-sm text-ink-soft hover:underline">← Mis pedidos</Link>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl font-bold">Pedido {o.number}</h1>
          <span className="font-semibold">{ORDER_LABEL[o.status as OrderStatus]}</span>
        </div>
        <p className="text-sm text-ink-soft">{fmtDate(o.placed_at)} · {b.name}, {b.address}, {b.city} · Total {gs(o.total_amount)}</p>
        {o.notes && <p className="text-sm text-ink-soft">Nota: {o.notes}</p>}
        {canPlace && <div className="mt-3"><RepeatOrder orderId={o.id} /></div>}
      </header>
      <p className="text-sm text-ink-soft">Cada distribuidor maneja su parte por separado: puede que lleguen en días distintos.</p>
      {subs.map((s) => <SuborderCard key={s.id} s={s} side="minorista" canAct={!!canPlace} canPay={!!canPay} />)}
    </div>
  );
}
