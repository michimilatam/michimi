import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { b2bErrorMessage, parseMoney, PRICE_SCOPE_LABEL, type PriceScope } from "@michimi/core";
import { supabase } from "@/lib/supabase";
import { fmtDate, gs, useLoad } from "@/lib/b2b";
import { Hint, RpcButton } from "@/components/b2b";
import { Button } from "@/components/ui";
import { int, money, PhotoPicker, Pill, ProductCard, TAXES, UNITS, uploadProductPhotos, type MyOffer } from "@/components/b2bProductos";
import { c, s } from "@/lib/theme";

type Opt = { id: string; label: string };
type Rule = { id: string; scope: PriceScope; kind: string; value: number; min_qty: number; ends_at: string | null; active: boolean; label: string | null; retailer_id: string | null; target: string };

/** La distribuidora maneja desde el celular sus productos, precio de lista, stock y precios especiales. */
export default function Ofertas() {
  const { org } = useLocalSearchParams<{ org: string }>();
  const [tab, setTab] = useState<"productos" | "nuevo" | "precios">("productos");
  const [q, setQ] = useState("");
  const [fBrand, setFBrand] = useState<string | null>(null);
  const [fCat, setFCat] = useState<string | null>(null);
  const { data, reload } = useLoad(async () => {
    const has = async (p: string) => (await supabase.rpc("b2b_has_perm", { p_org: org, p_perm: p })).data === true;
    const [canCatalog, canPrices, { data: offers }, { data: ags }, { data: rules }, { data: customers }, { data: cats }] = await Promise.all([
      has("catalog.manage"), has("prices.manage"),
      supabase.rpc("b2b_my_offers", { p_distributor: org }),
      supabase.rpc("b2b_distributor_brands", { p_distributor: org }),
      supabase.from("b2b_price_rules").select("id,scope,kind,value,min_qty,ends_at,active,label,retailer_id,category,offer:b2b_offers(variant:b2b_variants(presentation,product:b2b_products(name)))").eq("distributor_id", org).order("created_at", { ascending: false }),
      supabase.rpc("b2b_my_customers", { p_distributor: org }),
      supabase.from("b2b_categories").select("slug,label").order("position"),
    ]);
    const list = (offers ?? []) as MyOffer[];
    const myBrands = ((ags ?? []) as { brand_id: string; brand_name: string; departments: string[] | null }[]).filter((b) => (b.departments ?? []).length > 0);
    const brandIds = myBrands.map((b) => b.brand_id);
    const { data: variants } = brandIds.length
      ? await supabase.from("b2b_variants").select("id,master_sku,presentation,product:b2b_products!inner(name,brand_id,brand:b2b_brands(name))").eq("status", "activo").in("product.brand_id", brandIds).limit(1000)
      : { data: [] };
    const have = new Set(list.map((o) => o.master_sku));
    const options: Opt[] = ((variants ?? []) as unknown as { id: string; master_sku: string; presentation: string; product: { name: string; brand: { name: string } } }[])
      .filter((v) => !have.has(v.master_sku)).map((v) => ({ id: v.id, label: `${v.product.brand.name} · ${v.product.name} · ${v.presentation}` })).sort((a, b) => a.label.localeCompare(b.label));
    const cust: Opt[] = ((customers ?? []) as { retailer_id: string; trade_name: string }[]).map((x) => ({ id: x.retailer_id, label: x.trade_name }));
    const custName = new Map(cust.map((x) => [x.id, x.label]));
    const rl: Rule[] = (rules ?? []).map((r) => {
      const off = r.offer as unknown as { variant: { presentation: string; product: { name: string } } } | null;
      return { ...(r as unknown as Rule), target: off ? `${off.variant.product.name} · ${off.variant.presentation}` : r.category ? `Categoría ${r.category}` : "Todo el catálogo", label: r.scope === "cliente" ? `${custName.get(r.retailer_id as string) ?? "cliente"}${r.label ? ` · ${r.label}` : ""}` : r.label };
    });
    return { canCatalog, canPrices, offers: list, options, customers: cust, rules: rl, noAgreements: brandIds.length === 0, brands: myBrands.map((b) => ({ id: b.brand_id, label: b.brand_name })), categories: (cats ?? []).map((x) => ({ id: x.slug as string, label: x.label as string })) };
  }, [org]);

  if (!data) return <View style={s.screen} />;
  const shown = data.offers.filter((o) => (!fBrand || o.brand_id === fBrand) && (!fCat || o.category === fCat)
    && `${o.product_name} ${o.presentation} ${o.brand_name} ${o.barcode ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  const usedBrands = [...new Map(data.offers.map((o) => [o.brand_id, o.brand_name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const usedCats = data.categories.filter((x) => data.offers.some((o) => o.category === x.id));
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
      {data.noAgreements && <Hint tone="box">Todavía no marcaste en “Marcas y zonas” qué marcas manejás y en qué departamentos entregás. Tus productos solo los ven los comercios de esos departamentos.</Hint>}

      {tab === "productos" && (
        <>
          <TextInput value={q} onChangeText={setQ} placeholder="Buscar producto o código" style={s.field} />
          {usedBrands.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              <Pill on={!fBrand} label="Todas las marcas" onPress={() => setFBrand(null)} />
              {usedBrands.map(([id, name]) => <Pill key={id} on={fBrand === id} label={name} onPress={() => setFBrand(fBrand === id ? null : id)} />)}
            </ScrollView>
          )}
          {usedCats.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              <Pill on={!fCat} label="Todas las categorías" onPress={() => setFCat(null)} />
              {usedCats.map((x) => <Pill key={x.id} on={fCat === x.id} label={x.label} onPress={() => setFCat(fCat === x.id ? null : x.id)} />)}
            </ScrollView>
          )}
          <Text style={s.soft}>{shown.length} de {data.offers.length} productos</Text>
          {shown.length === 0 && <Text style={s.soft}>Sin productos{q || fBrand || fCat ? " con ese filtro" : ""}.</Text>}
          {shown.map((o) => <ProductCard key={o.offer_id} o={o} brands={data.brands} categories={data.categories} canEdit={data.canCatalog} onChanged={reload} />)}
        </>
      )}
      {tab === "nuevo" && (
        <>
          <CreateProduct orgId={org} brands={data.brands} categories={data.categories} onSaved={reload} />
          <Text style={[s.h2, { marginTop: 8 }]}>O elegí uno que ya existe en Michimi</Text>
          <NewOffer orgId={org} options={data.options} onSaved={() => { reload(); setTab("productos"); }} />
        </>
      )}
      {tab === "precios" && (
        <>
          <Hint>Orden en que se aplica: sucursal › cliente › grupo › segmento › promoción para todos › precio de lista. Cada comercio ve solo su precio final.</Hint>
          {data.canPrices && <NewRule orgId={org} offers={data.offers.map((o) => ({ id: o.offer_id, label: `${o.brand_name} · ${o.product_name} · ${o.presentation}` }))} customers={data.customers} onSaved={reload} />}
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
        <Hint>Productos de tus marcas que otro distribuidor ya cargó. Los que ya publicaste no aparecen acá.</Hint>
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


/** El distribuidor carga un producto nuevo a su catálogo: queda publicado al instante en los departamentos de esa marca. */
function CreateProduct({ orgId, brands, categories, onSaved }: { orgId: string; brands: Opt[]; categories: Opt[]; onSaved: () => void }) {
  const empty = { name: "", presentation: "", units: "1", barcode: "", price: "", sku: "", min: "1", mult: "1" };
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(empty);
  const [brand, setBrand] = useState<string | null>(null);
  const [cat, setCat] = useState<string | null>(null);
  const [unit, setUnit] = useState("unidad");
  const [tax, setTax] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [kept, setKept] = useState<string[]>([]);
  const [assets, setAssets] = useState<{ uri: string; mimeType?: string | null }[]>([]);
  if (!open) return <Button title="+ Cargar un producto nuevo" onPress={() => { setOpen(true); setOk(false); }} />;
  if (brands.length === 0) return <Hint tone="box">Primero agregá en “Marcas y zonas” la marca del producto y los departamentos donde la entregás.</Hint>;
  async function save() {
    const price = money(f.price);
    if (!brand) return setError("Elegí la marca.");
    if (!cat) return setError("Elegí la categoría.");
    if (!price) return setError("Escribí el precio en guaraníes.");
    setBusy(true); setError(null);
    const args = {
      p_brand: brand, p_name: f.name, p_category: cat, p_presentation: f.presentation, p_unit: unit,
      p_units_per_pack: int(f.units, 1), p_barcode: f.barcode.trim() || null, p_tax_rate: tax, p_price: price,
      p_min: int(f.min, 1), p_multiple: int(f.mult, 1), p_sku: f.sku.trim() || null,
    };
    const { data: offerId, error } = await supabase.rpc("b2b_create_product", { p_distributor: orgId, ...args });
    if (error || !offerId) { setBusy(false); return setError(b2bErrorMessage(error?.message)); }
    if (assets.length) {
      const up = await uploadProductPhotos(assets);
      if (up.paths.length) await supabase.rpc("b2b_update_product", { p_offer: offerId, ...args, p_description: null, p_images: up.paths, p_stock: null, p_status: "publicada" });
    }
    setBusy(false);
    setF(empty); setAssets([]); setOk(true); onSaved();
  }
  const pill = (on: boolean, label: string, press: () => void) => (
    <Pressable key={label} onPress={press} style={[{ borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 }, on ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: c.line, backgroundColor: c.card }]}>
      <Text style={{ color: on ? "#fff" : c.ink }}>{label}</Text>
    </Pressable>
  );
  const input = (label: string, k: keyof typeof f, kb: "number-pad" | "default" = "default", ph?: string) => (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={[s.soft, { fontSize: 12 }]}>{label}</Text>
      <TextInput value={f[k]} onChangeText={(v) => setF({ ...f, [k]: v })} keyboardType={kb} placeholder={ph} style={[s.field, { height: 42 }]} />
    </View>
  );
  return (
    <View style={[s.card, { gap: 8 }]}>
      <Text style={s.h2}>Cargar un producto nuevo</Text>
      <Hint>Queda publicado al guardar. Lo ven los comercios de los departamentos donde entregás esa marca. Si ponés el código de barras y el producto ya existe en Michimi, usamos ese mismo.</Hint>
      <PhotoPicker kept={kept} setKept={setKept} assets={assets} setAssets={setAssets} />
      <Text style={{ fontWeight: "600" }}>Marca</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{brands.map((b) => pill(brand === b.id, b.label, () => setBrand(b.id)))}</View>
      <Text style={{ fontWeight: "600" }}>Categoría</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{categories.map((x) => pill(cat === x.id, x.label, () => setCat(x.id)))}</View>
      {input("Nombre del producto", "name", "default", "Gaseosa cola")}
      {input("Presentación", "presentation", "default", "Botella 2 L")}
      <Text style={{ fontWeight: "600" }}>Se vende por</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{UNITS.map((u) => pill(unit === u, u, () => setUnit(u)))}</View>
      <View style={{ flexDirection: "row", gap: 8 }}>{input("Unidades por bulto", "units", "number-pad")}{input("Código de barras (opcional)", "barcode", "number-pad")}</View>
      <View style={{ flexDirection: "row", gap: 6 }}>{TAXES.map(([v, l]) => pill(tax === v, l, () => setTax(v)))}</View>
      <View style={{ flexDirection: "row", gap: 8 }}>{input("Precio de lista ₲ (IVA incl.)", "price", "number-pad", "12.500")}{input("Tu código (opcional)", "sku")}</View>
      <View style={{ flexDirection: "row", gap: 8 }}>{input("Mínimo por pedido", "min", "number-pad")}{input("Se vende de a", "mult", "number-pad")}</View>
      {error && <Hint tone="error">{error}</Hint>}
      {ok && <Text style={{ color: c.ok, fontWeight: "600" }}>Producto publicado. Podés cargar otro.</Text>}
      <Button title={busy ? "Guardando…" : "Publicar producto"} onPress={save} disabled={busy} />
      <Button title="Cerrar" kind="ghost" onPress={() => setOpen(false)} />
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
