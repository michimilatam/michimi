import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { b2bErrorMessage, parseMoney, PRICE_SCOPE_LABEL, type PriceScope } from "@michimi/core";
import { supabase } from "@/lib/supabase";
import { fmtDate, gs, useLoad } from "@/lib/b2b";
import { Hint, RpcButton } from "@/components/b2b";
import { Button } from "@/components/ui";
import { c, s } from "@/lib/theme";

type Offer = { id: string; base_price: number; min_qty: number; multiple: number; stock_qty: number | null; status: string; label: string; sku: string };
type Opt = { id: string; label: string };
type Rule = { id: string; scope: PriceScope; kind: string; value: number; min_qty: number; ends_at: string | null; active: boolean; label: string | null; retailer_id: string | null; target: string };
const STATUS_LABEL: Record<string, string> = { publicada: "Publicada", pausada: "Pausada", borrador: "Borrador" };
const money = (v: string) => parseMoney(v, "PYG")?.amount ?? null;
const int = (v: string, d: number) => { const n = Number(v.replace(/\D/g, "")); return v.trim() !== "" && Number.isFinite(n) ? n : d; };

/** La distribuidora maneja desde el celular sus productos, precio de lista, stock y precios especiales. */
export default function Ofertas() {
  const { org } = useLocalSearchParams<{ org: string }>();
  const [tab, setTab] = useState<"productos" | "nuevo" | "precios">("productos");
  const [q, setQ] = useState("");
  const { data, reload } = useLoad(async () => {
    const has = async (p: string) => (await supabase.rpc("b2b_has_perm", { p_org: org, p_perm: p })).data === true;
    const [canCatalog, canPrices, { data: offers }, { data: ags }, { data: rules }, { data: customers }] = await Promise.all([
      has("catalog.manage"), has("prices.manage"),
      supabase.from("b2b_offers").select("id,base_price,min_qty,multiple,stock_qty,status,variant:b2b_variants(master_sku,presentation,product:b2b_products(name,brand:b2b_brands(name)))").eq("distributor_id", org).order("created_at", { ascending: false }),
      supabase.from("b2b_agreements").select("brand_id").eq("distributor_id", org).eq("status", "activo"),
      supabase.from("b2b_price_rules").select("id,scope,kind,value,min_qty,ends_at,active,label,retailer_id,category,offer:b2b_offers(variant:b2b_variants(presentation,product:b2b_products(name)))").eq("distributor_id", org).order("created_at", { ascending: false }),
      supabase.rpc("b2b_my_customers", { p_distributor: org }),
    ]);
    const list: Offer[] = (offers ?? []).map((o) => {
      const v = o.variant as unknown as { master_sku: string; presentation: string; product: { name: string; brand: { name: string } } };
      return { id: o.id, base_price: o.base_price, min_qty: o.min_qty, multiple: o.multiple, stock_qty: o.stock_qty, status: o.status, label: `${v.product.brand.name} · ${v.product.name} · ${v.presentation}`, sku: v.master_sku };
    });
    const brandIds = [...new Set((ags ?? []).map((a) => a.brand_id as string))];
    const { data: variants } = brandIds.length
      ? await supabase.from("b2b_variants").select("id,master_sku,presentation,product:b2b_products!inner(name,brand_id,brand:b2b_brands(name))").eq("status", "activo").in("product.brand_id", brandIds).limit(1000)
      : { data: [] };
    const have = new Set(list.map((o) => o.sku));
    const options: Opt[] = ((variants ?? []) as unknown as { id: string; master_sku: string; presentation: string; product: { name: string; brand: { name: string } } }[])
      .filter((v) => !have.has(v.master_sku)).map((v) => ({ id: v.id, label: `${v.product.brand.name} · ${v.product.name} · ${v.presentation}` })).sort((a, b) => a.label.localeCompare(b.label));
    const cust: Opt[] = ((customers ?? []) as { retailer_id: string; trade_name: string }[]).map((x) => ({ id: x.retailer_id, label: x.trade_name }));
    const custName = new Map(cust.map((x) => [x.id, x.label]));
    const rl: Rule[] = (rules ?? []).map((r) => {
      const off = r.offer as unknown as { variant: { presentation: string; product: { name: string } } } | null;
      return { ...(r as unknown as Rule), target: off ? `${off.variant.product.name} · ${off.variant.presentation}` : r.category ? `Categoría ${r.category}` : "Todo el catálogo", label: r.scope === "cliente" ? `${custName.get(r.retailer_id as string) ?? "cliente"}${r.label ? ` · ${r.label}` : ""}` : r.label };
    });
    return { canCatalog, canPrices, offers: list, options, customers: cust, rules: rl, noAgreements: brandIds.length === 0 };
  }, [org]);

  if (!data) return <View style={s.screen} />;
  const shown = data.offers.filter((o) => o.label.toLowerCase().includes(q.toLowerCase()));
  const chip = (k: typeof tab, label: string) => (
    <Pressable key={k} onPress={() => setTab(k)} style={[{ borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1 }, tab === k ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: c.line, backgroundColor: c.card }]}>
      <Text style={{ color: tab === k ? c.lima : c.ink, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
        {chip("productos", `Mis productos (${data.offers.length})`)}{data.canCatalog && chip("nuevo", "Agregar")}{chip("precios", "Precios especiales")}
      </View>
      {data.noAgreements && <Hint tone="box">Todavía no tenés acuerdos activos con marcas. Tus productos solo se muestran en las zonas donde una marca te autorizó.</Hint>}

      {tab === "productos" && (
        <>
          <TextInput value={q} onChangeText={setQ} placeholder="Buscar producto" style={s.field} />
          {shown.length === 0 && <Text style={s.soft}>Sin productos{q ? " con esa búsqueda" : ""}.</Text>}
          {shown.map((o) => <OfferCard key={o.id} o={o} canEdit={data.canCatalog} onSaved={reload} />)}
        </>
      )}
      {tab === "nuevo" && <NewOffer orgId={org} options={data.options} onSaved={() => { reload(); setTab("productos"); }} />}
      {tab === "precios" && (
        <>
          <Hint>Orden en que se aplica: sucursal › cliente › grupo › segmento › promoción para todos › precio de lista. Cada comercio ve solo su precio final.</Hint>
          {data.canPrices && <NewRule orgId={org} offers={data.offers.map((o) => ({ id: o.id, label: o.label }))} customers={data.customers} onSaved={reload} />}
          {data.rules.length === 0 && <Text style={s.soft}>Sin precios especiales: todos ven tu precio de lista.</Text>}
          {data.rules.map((r) => (
            <View key={r.id} style={[s.card, { gap: 4, opacity: r.active ? 1 : 0.5 }]}>
              <Text style={{ fontWeight: "700" }}>{r.kind === "precio_fijo" ? gs(r.value) : r.kind === "descuento_pct" ? `−${(r.value / 100).toLocaleString("es-PY")} %` : `−${gs(r.value)}`} · {r.target}</Text>
              <Text style={s.soft}>{PRICE_SCOPE_LABEL[r.scope]}{r.label ? ` (${r.label})` : ""}{r.min_qty > 1 ? ` · desde ${r.min_qty} u.` : ""}{r.ends_at ? ` · hasta ${fmtDate(r.ends_at)}` : ""}{!r.active ? " · inactiva" : ""}</Text>
              {data.canPrices && r.active && <DeactivateRule id={r.id} onDone={reload} />}
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
}

function OfferCard({ o, canEdit, onSaved }: { o: Offer; canEdit: boolean; onSaved: () => void }) {
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ price: o.base_price.toLocaleString("es-PY"), min: String(o.min_qty), mult: String(o.multiple), stock: o.stock_qty == null ? "" : String(o.stock_qty), status: o.status });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    const price = money(f.price);
    if (!price) return setError("Escribí el precio en guaraníes.");
    setBusy(true); setError(null);
    const { error } = await supabase.from("b2b_offers").update({ base_price: price, min_qty: int(f.min, 1), multiple: int(f.mult, 1), stock_qty: f.stock.trim() === "" ? null : int(f.stock, 0), status: f.status }).eq("id", o.id);
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    setEdit(false); onSaved();
  }
  const num = (label: string, k: "price" | "min" | "mult" | "stock", hint?: string) => (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={[s.soft, { fontSize: 12 }]}>{label}</Text>
      <TextInput value={f[k]} onChangeText={(v) => setF({ ...f, [k]: v })} keyboardType="number-pad" placeholder={hint} style={[s.field, { height: 42 }]} />
    </View>
  );
  return (
    <View style={[s.card, { gap: 6 }]}>
      <Text style={{ fontWeight: "700" }}>{o.label}</Text>
      {!edit ? (
        <>
          <Text style={s.body}>{gs(o.base_price)} <Text style={s.soft}>· mín. {o.min_qty}{o.multiple > 1 ? ` de a ${o.multiple}` : ""} · stock {o.stock_qty ?? "sin informar"}</Text></Text>
          <Text style={{ color: o.status === "publicada" ? c.ok : c.warn, fontWeight: "600" }}>{STATUS_LABEL[o.status] ?? o.status}</Text>
          {canEdit && <Button title="Editar precio y stock" kind="ghost" onPress={() => setEdit(true)} />}
        </>
      ) : (
        <>
          <View style={{ flexDirection: "row", gap: 8 }}>{num("Precio de lista ₲ (IVA incl.)", "price")}{num("Stock", "stock", "vacío = no informo")}</View>
          <View style={{ flexDirection: "row", gap: 8 }}>{num("Mínimo por pedido", "min")}{num("Se vende de a", "mult")}</View>
          <View style={{ flexDirection: "row", gap: 6 }}>
            {Object.entries(STATUS_LABEL).map(([k, l]) => (
              <Pressable key={k} onPress={() => setF({ ...f, status: k })} style={[{ flex: 1, alignItems: "center", borderWidth: 1, borderRadius: 999, paddingVertical: 8 }, f.status === k ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: c.line }]}>
                <Text style={{ color: f.status === k ? "#fff" : c.ink }}>{l}</Text>
              </Pressable>
            ))}
          </View>
          <Hint>Pausada: los comercios no la ven hasta que la vuelvas a publicar.</Hint>
          {error && <Hint tone="error">{error}</Hint>}
          <Button title={busy ? "Guardando…" : "Guardar"} onPress={save} disabled={busy} />
          <Button title="Cancelar" kind="ghost" onPress={() => setEdit(false)} />
        </>
      )}
    </View>
  );
}

function NewOffer({ orgId, options, onSaved }: { orgId: string; options: Opt[]; onSaved: () => void }) {
  const [q, setQ] = useState("");
  const [pick, setPick] = useState<Opt | null>(null);
  const [f, setF] = useState({ price: "", min: "1", mult: "1", sku: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase())).slice(0, 40);
  async function save() {
    const price = money(f.price);
    if (!pick) return setError("Elegí el producto.");
    if (!price) return setError("Escribí el precio en guaraníes.");
    setBusy(true); setError(null);
    const { error } = await supabase.from("b2b_offers").insert({ distributor_id: orgId, variant_id: pick.id, base_price: price, min_qty: int(f.min, 1), multiple: int(f.mult, 1), distributor_sku: f.sku || null, status: "publicada" });
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    setPick(null); setF({ price: "", min: "1", mult: "1", sku: "" }); onSaved();
  }
  if (!pick) {
    return (
      <View style={{ gap: 8 }}>
        <Hint>Elegí un producto de las marcas que te autorizaron. Los que ya publicaste no aparecen acá.</Hint>
        <TextInput value={q} onChangeText={setQ} placeholder="Buscar producto o marca" style={s.field} />
        {shown.map((o) => (
          <Pressable key={o.id} onPress={() => setPick(o)} style={[s.card, { paddingVertical: 10 }]}><Text>{o.label}</Text></Pressable>
        ))}
        {options.length === 0 && <Text style={s.soft}>No hay productos nuevos para agregar.</Text>}
      </View>
    );
  }
  const input = (label: string, k: keyof typeof f, kb: "number-pad" | "default" = "number-pad") => (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={[s.soft, { fontSize: 12 }]}>{label}</Text>
      <TextInput value={f[k]} onChangeText={(v) => setF({ ...f, [k]: v })} keyboardType={kb} style={[s.field, { height: 42 }]} />
    </View>
  );
  return (
    <View style={[s.card, { gap: 8 }]}>
      <Text style={{ fontWeight: "700" }}>{pick.label}</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>{input("Precio de lista ₲ (IVA incl.)", "price")}{input("Tu código (opcional)", "sku", "default")}</View>
      <View style={{ flexDirection: "row", gap: 8 }}>{input("Mínimo por pedido", "min")}{input("Se vende de a", "mult")}</View>
      {error && <Hint tone="error">{error}</Hint>}
      <Button title={busy ? "Publicando…" : "Publicar"} onPress={save} disabled={busy} />
      <Button title="Elegir otro producto" kind="ghost" onPress={() => setPick(null)} />
    </View>
  );
}

function NewRule({ orgId, offers, customers, onSaved }: { orgId: string; offers: Opt[]; customers: Opt[]; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"cliente" | "todos">("cliente");
  const [who, setWho] = useState<string | null>(null);
  const [target, setTarget] = useState<Opt | null>(null);
  const [kind, setKind] = useState<"descuento_pct" | "precio_fijo">("descuento_pct");
  const [value, setValue] = useState("");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) return <Button title="Nuevo precio especial" onPress={() => setOpen(true)} />;
  async function save() {
    const v = kind === "descuento_pct" ? Math.round(Number(value.replace(",", ".")) * 100) : money(value);
    if (!v || v <= 0) return setError(kind === "descuento_pct" ? "Escribí el porcentaje, por ejemplo 5." : "Escribí el precio en guaraníes.");
    if (scope === "cliente" && !who) return setError("Elegí el cliente.");
    if (kind === "precio_fijo" && !target) return setError("El precio fijo es para un solo producto: elegilo.");
    setBusy(true); setError(null);
    const { error } = await supabase.from("b2b_price_rules").insert({
      distributor_id: orgId, scope, kind, value: v, min_qty: 1, retailer_id: scope === "cliente" ? who : null, offer_id: target?.id ?? null,
    });
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    setOpen(false); setValue(""); setTarget(null); onSaved();
  }
  const pill = (on: boolean, label: string, press: () => void) => (
    <Pressable key={label} onPress={press} style={[{ borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 }, on ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: c.line, backgroundColor: c.card }]}>
      <Text style={{ color: on ? "#fff" : c.ink }}>{label}</Text>
    </Pressable>
  );
  const shown = offers.filter((o) => o.label.toLowerCase().includes(q.toLowerCase())).slice(0, 20);
  return (
    <View style={[s.card, { gap: 8 }]}>
      <Text style={s.h2}>Nuevo precio especial</Text>
      <Text style={{ fontWeight: "600" }}>¿Para quién?</Text>
      <View style={{ flexDirection: "row", gap: 6 }}>{pill(scope === "cliente", "Un cliente", () => setScope("cliente"))}{pill(scope === "todos", "Todos (promoción)", () => setScope("todos"))}</View>
      {scope === "cliente" && (customers.length === 0
        ? <Hint>Los clientes aparecen después de su primer pedido.</Hint>
        : <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{customers.map((x) => pill(who === x.id, x.label, () => setWho(x.id)))}</View>)}
      <Text style={{ fontWeight: "600" }}>¿Sobre qué producto?</Text>
      {target ? pill(true, `${target.label} ✕`, () => setTarget(null)) : (
        <>
          <Hint>Sin elegir producto, vale para todo tu catálogo.</Hint>
          <TextInput value={q} onChangeText={setQ} placeholder="Buscar producto" style={s.field} />
          {q.length > 0 && shown.map((o) => <Pressable key={o.id} onPress={() => { setTarget(o); setQ(""); }}><Text style={[s.body, { paddingVertical: 6 }]}>{o.label}</Text></Pressable>)}
        </>
      )}
      <Text style={{ fontWeight: "600" }}>¿Qué precio?</Text>
      <View style={{ flexDirection: "row", gap: 6 }}>{pill(kind === "descuento_pct", "Descuento %", () => setKind("descuento_pct"))}{pill(kind === "precio_fijo", "Precio fijo", () => setKind("precio_fijo"))}</View>
      <TextInput value={value} onChangeText={setValue} keyboardType="decimal-pad" placeholder={kind === "descuento_pct" ? "Ej.: 5" : "Ej.: 12.500"} style={s.field} />
      {error && <Hint tone="error">{error}</Hint>}
      <Button title={busy ? "Guardando…" : "Crear precio especial"} onPress={save} disabled={busy} />
      <Button title="Cancelar" kind="ghost" onPress={() => setOpen(false)} />
    </View>
  );
}

function DeactivateRule({ id, onDone }: { id: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Pressable disabled={busy} onPress={async () => { setBusy(true); await supabase.from("b2b_price_rules").update({ active: false }).eq("id", id); setBusy(false); onDone(); }}>
      <Text style={{ color: c.bad, textDecorationLine: "underline" }}>{busy ? "…" : "Desactivar"}</Text>
    </Pressable>
  );
}
