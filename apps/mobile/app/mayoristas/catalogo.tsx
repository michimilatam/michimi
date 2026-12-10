import { useState } from "react";
import { FlatList, Pressable, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { b2bErrorMessage, PRICE_SCOPE_LABEL, roundQty, type PriceScope } from "@michimi/core";
import { supabase } from "@/lib/supabase";
import { gs, loadBranches, useLoad } from "@/lib/b2b";
import { BranchPicker, Stepper } from "@/components/b2b";
import { Button } from "@/components/ui";
import { c, s } from "@/lib/theme";

interface Row {
  offer_id: string; product_name: string; presentation: string; brand_name: string; distributor_name: string;
  unit_price: number; price_scope: string; min_qty: number; multiple: number; available: boolean; lead_days: number;
}

/** Catálogo de la sucursal: precios y marcas dependen de dónde está (cobertura) y de las reglas de cada distribuidor. */
export default function Catalogo() {
  const params = useLocalSearchParams<{ sucursal?: string }>();
  const [picked, setPicked] = useState<string | undefined>(params.sucursal);
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const { data, reload } = useLoad(async () => {
    const branches = await loadBranches();
    const current = branches.find((b) => b.id === picked) ?? branches[0] ?? null;
    if (!current) return { branches, current, rows: [] as Row[], inCart: new Map<string, number>(), uncovered: [] as { brand_id: string; brand_name: string }[] };
    const [cat, cov, { data: cart }] = await Promise.all([
      current.location_verified_at ? supabase.rpc("b2b_catalog", { p_branch: current.id, p_q: search || null, p_category: null, p_brand: null, p_limit: 120 }) : Promise.resolve({ data: [] }),
      supabase.rpc("b2b_coverage", { p_branch: current.id }),
      supabase.from("b2b_carts").select("b2b_cart_items(offer_id,qty)").eq("branch_id", current.id).maybeSingle(),
    ]);
    const inCart = new Map(((cart?.b2b_cart_items ?? []) as { offer_id: string; qty: number }[]).map((i) => [i.offer_id, i.qty]));
    const uncovered = ((cov.data ?? []) as { brand_id: string; brand_name: string; covered: boolean }[]).filter((b) => !b.covered);
    return { branches, current, rows: (cat.data ?? []) as Row[], inCart, uncovered };
  }, [picked, search]);

  if (!data) return <View style={s.screen} />;
  const { branches, current, rows, inCart, uncovered } = data;
  if (!current) {
    return (
      <View style={[s.screen, s.pad]}>
        <Text style={s.body}>Para ver el catálogo mayorista necesitás un comercio registrado con al menos una sucursal.</Text>
        <Button title="Volver" kind="ghost" onPress={() => router.back()} />
      </View>
    );
  }

  return (
    <FlatList
      style={s.screen}
      contentContainerStyle={s.pad}
      data={rows}
      keyExtractor={(r) => r.offer_id}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <View style={{ gap: 10 }}>
          <Text style={s.soft}>Precios para <Text style={{ fontWeight: "700", color: c.ink }}>{current.name}</Text> ({current.city}). Cambian según la sucursal.</Text>
          <BranchPicker branches={branches} current={current.id} onPick={setPicked} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <TextInput value={q} onChangeText={setQ} onSubmitEditing={() => setSearch(q.trim())} returnKeyType="search" placeholder="Producto, marca o código de barras" style={[s.field, { flex: 1 }]} />
          </View>
          <Button title={`Ver carrito${inCart.size ? ` (${inCart.size})` : ""}`} onPress={() => router.push(`/mayoristas/carrito?sucursal=${current.id}`)} />
          {!current.location_verified_at && <Text style={[s.card, { borderColor: c.warn }]}>La ubicación de esta sucursal todavía no está validada. Cuando la validemos vas a ver las marcas y los precios que te corresponden.</Text>}
          {current.location_verified_at && rows.length === 0 && <Text style={[s.soft, { textAlign: "center", padding: 16 }]}>{search ? "No encontramos productos con esa búsqueda para tu sucursal." : "Todavía no hay distribuidores con cobertura en tu zona."}</Text>}
        </View>
      }
      renderItem={({ item }) => <OfferRow r={item} branchId={current.id} inCart={inCart.get(item.offer_id)} onAdded={reload} />}
      ListFooterComponent={current.location_verified_at && uncovered.length > 0 ? (
        <View style={[s.card, { gap: 8 }]}>
          <Text style={s.h2}>Marcas sin cobertura en tu zona</Text>
          <Text style={s.soft}>Todavía no hay un distribuidor autorizado para tu sucursal. Pedila y le avisamos a la marca.</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {uncovered.map((b) => <AskCoverage key={b.brand_id} branchId={current.id} brandId={b.brand_id} name={b.brand_name} />)}
          </View>
        </View>
      ) : undefined}
    />
  );
}

function OfferRow({ r, branchId, inCart, onAdded }: { r: Row; branchId: string; inCart?: number; onAdded: () => void }) {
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
      <Text style={{ fontWeight: "700", fontSize: 15 }}>{r.product_name} <Text style={{ fontWeight: "400", color: c.inkSoft }}>· {r.presentation}</Text></Text>
      <Text style={s.soft}>
        {r.brand_name} · Distribuye {r.distributor_name} · Llega en {r.lead_days === 0 ? "el día" : `${r.lead_days} día${r.lead_days > 1 ? "s" : ""}`}
        {r.min_qty > 1 || r.multiple > 1 ? ` · Mínimo ${r.min_qty}${r.multiple > 1 ? `, de a ${r.multiple}` : ""}` : ""}
      </Text>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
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
      {error && <Text style={s.error}>{error}</Text>}
    </View>
  );
}

function AskCoverage({ branchId, brandId, name }: { branchId: string; brandId: string; name: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  async function ask() {
    setState("busy");
    const { error } = await supabase.from("b2b_coverage_requests").insert({ branch_id: branchId, brand_id: brandId });
    setState(error ? "idle" : "done");
  }
  return (
    <Pressable onPress={ask} disabled={state !== "idle"} style={{ borderWidth: 1, borderColor: c.line, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
      <Text>{name}{state === "done" ? " · pedida ✓" : " · pedir cobertura"}</Text>
    </Pressable>
  );
}
