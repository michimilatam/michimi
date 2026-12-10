import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { SuborderCard, SUBORDER_SELECT, type SuborderData } from "@/components/b2b/SuborderCard";
import { fmtDate } from "@/lib/b2b";
import { ShippingForm, PartialDelivery, InvoiceForm } from "./Forms";

export const metadata: Metadata = { title: "Pedido recibido", robots: { index: false } };

export default async function SubPedido({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data } = await supabase.from("b2b_suborders").select(`${SUBORDER_SELECT},distributor_id,created_at,order_number`).eq("id", id).maybeSingle();
  if (!data) notFound();
  const s = data as unknown as SuborderData & { distributor_id: string; created_at: string; order_number: number };
  const perm = async (p: string) => (await supabase.rpc("b2b_has_perm", { p_org: s.distributor_id, p_perm: p })).data === true;
  const [process, logistics, payments] = await Promise.all([perm("suborders.process"), perm("logistics.manage"), perm("payments.verify")]);
  return (
    <div className="space-y-4">
      <header>
        <Link href={`/mayoristas/distribuidor?org=${s.distributor_id}`} className="text-sm text-ink-soft hover:underline">← Pedidos</Link>
        <h1 className="text-2xl font-bold">Pedido {s.order_number}</h1>
        <p className="text-sm text-ink-soft">{fmtDate(s.created_at)}</p>
      </header>
      <SuborderCard s={s} side="distribuidor" canAct={process || logistics} canPay={payments}>
        {logistics && ["ACCEPTED", "PREPARING", "READY_FOR_DISPATCH", "DISPATCHED", "IN_DELIVERY", "DELIVERY_FAILED"].includes(s.status) && (
          <div className="space-y-3 border-t border-line p-4">
            <ShippingForm id={s.id} carrier={s.carrier} tracking={s.tracking_code} eta={s.estimated_delivery} />
            {["DISPATCHED", "IN_DELIVERY"].includes(s.status) && <PartialDelivery id={s.id} items={s.b2b_order_items.map((i) => ({ id: i.id, label: `${i.snapshot.product_name} · ${i.snapshot.presentation}`, qty: i.qty }))} />}
          </div>
        )}
        {payments && ["ACCEPTED", "PREPARING", "READY_FOR_DISPATCH", "DISPATCHED", "IN_DELIVERY", "DELIVERED", "PARTIALLY_DELIVERED"].includes(s.status) && (
          <div className="border-t border-line p-4"><InvoiceForm suborderId={s.id} distributorId={s.distributor_id} /></div>
        )}
      </SuborderCard>
    </div>
  );
}
