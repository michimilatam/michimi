import { useState } from "react";
import { Image, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { b2bErrorMessage, PRICE_SCOPE_LABEL, roundQty, type PriceScope } from "@michimi/core";
import { photoUrl, supabase } from "@/lib/supabase";
import { gs, loadBranches, useLoad } from "@/lib/b2b";
import { PriceLock, Stepper } from "@/components/b2b";
import { c, s } from "@/lib/theme";

interface Item {
  offer_id: string; product_name: string; presentation: string; unit: string; units_per_pack: number; barcode: string | null;
  brand_name: string; distributor_name: string; unit_price: number | null; price_scope: string | null; min_qty: number; multiple: number;
  available: boolean; lead_days: number; description: string | null; images: string[] | null; image_path: string | null; tax_rate: number;
}

/** Ficha del producto para la sucursal: fotos, datos y cada distribuidor que lo entrega, con su precio o por qué no se ve. */
export default function Producto() {
  const { variante, sucursal } = useLocalSearchParams<{ variante: string; sucursal?: string }>();
  const { width } = useWindowDimensions();
  const [photo, setPhoto] = useState(0);
  const { data, reload } = useLoad(async () => {
    const branches = await loadBranches();
    const current = branches.find((b) => b.id === sucursal) ?? branches[0] ?? null;
    if (!current) return null;
    const [{ data: rows }, { data: org }, { data: cart }] = await Promise.all([
      supabase.rpc("b2b_catalog_item", { p_branch: current.id, p_variant: variante }),
      supabase.from("b2b_organizations").select("status").eq("id", current.org_id).maybeSingle(),
      supabase.from("b2b_carts").select("b2b_cart_items(offer_id,qty)").eq("branch_id", current.id).maybeSingle(),
    ]);
    const inCart = new Map(((cart?.b2b_cart_items ?? []) as { offer_id: string; qty: number }[]).map((i) => [i.offer_id, i.qty]));
    return { current, rows: (rows ?? []) as Item[], approved: org?.status === "aprobada", inCart };
  }, [variante, sucursal]);

  if (data === null) return <View style={[s.screen, s.pad]}><Text style={s.body}>Necesitás un comercio registrado para ver productos mayoristas.</Text></View>;
  if (!data) return <View style={s.screen} />;
  const { current, rows, approved, inCart } = data;
  if (rows.length === 0) return <View style={[s.screen, s.pad]}><Text style={s.body}>Este producto no se entrega en tu departamento o ya no está publicado.</Text></View>;
  const p = rows[0]!;
  const imgs = p.images?.length ? p.images : p.image_path ? [p.image_path] : [];
  const priced = approved && !!current.location_verified_at;
  const size = width - 32;

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      {imgs.length > 0 ? (
        <View style={{ gap: 8 }}>
          <Image source={{ uri: photoUrl(imgs[Math.min(photo, imgs.length - 1)]!) }} style={{ width: size, height: size, borderRadius: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.line }} resizeMode="contain" />
          {imgs.length > 1 && (
            <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
              {imgs.map((x, i) => (
                <Pressable key={x} onPress={() => setPhoto(i)}>
                  <Image source={{ uri: photoUrl(x) }} style={{ width: 60, height: 60, borderRadius: 8, borderWidth: 2, borderColor: i === photo ? c.ink : c.line }} />
                </Pressable>
              ))}
            </ScrollView>
          )}
        </View>
      ) : <View style={{ width: size, height: size * 0.6, borderRadius: 14, borderWidth: 1, borderStyle: "dashed", borderColor: c.line, alignItems: "center", justifyContent: "center" }}><Text style={s.soft}>Sin foto</Text></View>}
      <View style={{ gap: 4 }}>
        <Text style={[s.soft, { fontWeight: "600" }]}>{p.brand_name}</Text>
        <Text style={s.h1}>{p.product_name}</Text>
        <Text style={[s.body, { fontSize: 17 }]}>{p.presentation}</Text>
        {p.description && <Text style={s.soft}>{p.description}</Text>}
        <Text style={s.soft}>Se vende por {p.unit}{p.units_per_pack > 1 ? ` de ${p.units_per_pack} unidades` : ""} · {p.tax_rate === 0 ? "Exento de IVA" : `IVA ${p.tax_rate} %`}{p.barcode ? ` · ${p.barcode}` : ""}</Text>
      </View>
      {!priced && <PriceLock approved={approved} located={!!current.location_verified_at} />}
      <Text style={s.h2}>Quién te lo entrega en {current.name}</Text>
      {rows.map((r) => <Seller key={r.offer_id} r={r} branchId={current.id} inCart={inCart.get(r.offer_id)} approved={approved} onAdded={reload} />)}
    </ScrollView>
  );
}

function Seller({ r, branchId, inCart, approved, onAdded }: { r: Item; branchId: string; inCart?: number; approved: boolean; onAdded: () => void }) {
  const [qty, setQty] = useState(inCart ?? roundQty(r.min_qty, r.min_qty, r.multiple));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function add() {
    setBusy(true); setError(null);
    const q = roundQty(qty, r.min_qty, r.multiple);
    setQty(q);
    let { data: cart } = await supabase.from("b2b_carts").select("id").eq("branch_id", branchId).maybeSingle();
    if (!cart) cart = (await supabase.from("b2b_carts").insert({ branch_id: branchId }).select("id").single()).data;
    if (!cart) { setBusy(false); return setError("No se pudo crear el carrito."); }
    const { error } = await supabase.from("b2b_cart_items").upsert({ cart_id: cart.id, offer_id: r.offer_id, qty: q });
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    onAdded();
  }
  return (
    <View style={[s.card, { gap: 6 }]}>
      <Text style={{ fontWeight: "700" }}>{r.distributor_name}</Text>
      <Text style={s.soft}>Llega en {r.lead_days === 0 ? "el día" : `${r.lead_days} día${r.lead_days > 1 ? "s" : ""}`}{r.min_qty > 1 || r.multiple > 1 ? ` · Mínimo ${r.min_qty}${r.multiple > 1 ? `, de a ${r.multiple}` : ""}` : ""}</Text>
      {r.unit_price == null ? <Text style={s.soft}>🔒 {approved ? "Precio al validar tu local" : "Precio al aprobarte"}</Text> : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <View>
              <Text style={[s.price, { fontSize: 19 }]}>{gs(r.unit_price)}</Text>
              <Text style={[s.soft, { fontSize: 12 }]}>{PRICE_SCOPE_LABEL[r.price_scope as PriceScope | "base"] ?? ""}</Text>
            </View>
            {r.available ? <Stepper value={qty} onChange={setQty} min={r.min_qty} step={r.multiple} /> : <Text style={{ color: c.warn }}>Sin stock</Text>}
          </View>
          {r.available && (
            <Pressable onPress={add} disabled={busy} style={[s.btn, { height: 42 }, inCart ? s.btnGhost : s.btnPrimary, { opacity: busy ? 0.7 : 1 }]}>
              <Text style={s.btnText}>{busy ? "…" : inCart ? `En el carrito (${inCart}) · Actualizar` : "Agregar al carrito"}</Text>
            </Pressable>
          )}
        </>
      )}
      {error && <Text style={s.error}>{error}</Text>}
    </View>
  );
}
