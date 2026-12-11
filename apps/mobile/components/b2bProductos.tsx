import { useState } from "react";
import { Image, Pressable, Text, TextInput, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { b2bErrorMessage, parseMoney } from "@michimi/core";
import { photoUrl, supabase } from "@/lib/supabase";
import { gs } from "@/lib/b2b";
import { Hint } from "@/components/b2b";
import { Button } from "@/components/ui";
import { c, s } from "@/lib/theme";

export interface MyOffer {
  offer_id: string; variant_id: string; product_name: string; description: string | null; category: string;
  brand_id: string; brand_name: string; presentation: string; unit: string; units_per_pack: number; barcode: string | null;
  tax_rate: number; images: string[]; master_sku: string; distributor_sku: string | null; base_price: number;
  min_qty: number; multiple: number; stock_qty: number | null; status: string; can_edit_product: boolean;
}
export type Opt = { id: string; label: string };
type Asset = { uri: string; mimeType?: string | null };

export const UNITS = ["unidad", "pack", "caja", "fardo", "bolsa", "kg", "litro", "docena", "display"];
export const TAXES: [number, string][] = [[10, "IVA 10 %"], [5, "IVA 5 %"], [0, "Exento"]];
export const MAX_FOTOS = 8;
const STATUS_LABEL: Record<string, string> = { publicada: "Publicada", pausada: "Pausada", borrador: "Borrador" };
export const money = (v: string) => parseMoney(v, "PYG")?.amount ?? null;
export const int = (v: string, d: number) => { const n = Number(v.replace(/\D/g, "")); return v.trim() !== "" && Number.isFinite(n) ? n : d; };

/** Sube fotos a listing-photos/<uid>/b2b/ y devuelve las rutas. */
export async function uploadProductPhotos(assets: Asset[]): Promise<{ paths: string[]; failed: number }> {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return { paths: [], failed: assets.length };
  const paths: string[] = [];
  let failed = 0;
  for (const a of assets) {
    const body = await (await fetch(a.uri)).arrayBuffer();
    const path = `${u.user.id}/b2b/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}.jpg`;
    const up = await supabase.storage.from("listing-photos").upload(path, body, { contentType: a.mimeType ?? "image/jpeg", cacheControl: "31536000" });
    if (up.error) failed++; else paths.push(path);
  }
  return { paths, failed };
}

export function Pill({ on, label, onPress, disabled }: { on: boolean; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable disabled={disabled} onPress={onPress} accessibilityState={{ selected: on }}
      style={[{ borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, opacity: disabled ? 0.5 : 1 }, on ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: c.line, backgroundColor: c.card }]}>
      <Text style={{ color: on ? "#fff" : c.ink }}>{label}</Text>
    </Pressable>
  );
}

/** Fotos actuales (quitar o pasar a primera) y nuevas desde la galería o la cámara. */
export function PhotoPicker({ kept, setKept, assets, setAssets }: { kept: string[]; setKept: (v: string[]) => void; assets: Asset[]; setAssets: (v: Asset[]) => void }) {
  const room = MAX_FOTOS - kept.length - assets.length;
  async function pick(camera: boolean) {
    if (camera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return;
    }
    const r = camera
      ? await ImagePicker.launchCameraAsync({ quality: 0.7 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, selectionLimit: room, quality: 0.7 });
    if (!r.canceled) setAssets([...assets, ...r.assets.slice(0, room)]);
  }
  const thumb = (uri: string, onRemove: () => void, onFirst?: () => void) => (
    <View key={uri} style={{ width: 76, gap: 2 }}>
      <Image source={{ uri }} style={{ width: 76, height: 76, borderRadius: 10, borderWidth: 1, borderColor: c.line }} />
      <Pressable onPress={onRemove} accessibilityLabel="Quitar foto"><Text style={{ color: c.bad, fontSize: 12, textAlign: "center" }}>Quitar</Text></Pressable>
      {onFirst && <Pressable onPress={onFirst}><Text style={{ fontSize: 12, textAlign: "center", textDecorationLine: "underline" }}>Primera</Text></Pressable>}
    </View>
  );
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontWeight: "600" }}>Fotos <Text style={s.soft}>(la primera es la que ven los comercios)</Text></Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {kept.map((p, i) => thumb(photoUrl(p), () => setKept(kept.filter((x) => x !== p)), i > 0 ? () => setKept([p, ...kept.filter((x) => x !== p)]) : undefined))}
        {assets.map((a, i) => thumb(a.uri, () => setAssets(assets.filter((_, j) => j !== i))))}
      </View>
      {room > 0 && (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}><Button title="📷 Sacar foto" kind="ghost" onPress={() => pick(true)} /></View>
          <View style={{ flex: 1 }}><Button title="🖼️ Galería" kind="ghost" onPress={() => pick(false)} /></View>
        </View>
      )}
    </View>
  );
}

/** Tarjeta de un producto del distribuidor: ver, editar todo y borrar. */
export function ProductCard({ o, brands, categories, canEdit, onChanged }: { o: MyOffer; brands: Opt[]; categories: Opt[]; canEdit: boolean; onChanged: () => void }) {
  const [mode, setMode] = useState<"ver" | "editar" | "borrar">("ver");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const catLabel = categories.find((x) => x.id === o.category)?.label ?? o.category;

  async function remove() {
    setBusy(true); setError(null);
    const { data, error } = await supabase.rpc("b2b_delete_offer", { p_offer: o.offer_id });
    if (error) { setBusy(false); return setError(b2bErrorMessage(error.message)); }
    const imgs = (data as { images?: string[] } | null)?.images ?? [];
    if (imgs.length) await supabase.storage.from("listing-photos").remove(imgs);
    setBusy(false); onChanged();
  }

  return (
    <View style={[s.card, { gap: 8 }]}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        {o.images[0] ? <Image source={{ uri: photoUrl(o.images[0]) }} style={{ width: 64, height: 64, borderRadius: 10, borderWidth: 1, borderColor: c.line }} />
          : <View style={{ width: 64, height: 64, borderRadius: 10, borderWidth: 1, borderStyle: "dashed", borderColor: c.line, alignItems: "center", justifyContent: "center" }}><Text style={[s.soft, { fontSize: 10 }]}>Sin foto</Text></View>}
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontWeight: "700" }}>{o.product_name} <Text style={s.soft}>· {o.presentation}</Text></Text>
          <Text style={s.soft}>{o.brand_name} · {catLabel}</Text>
          <Text style={s.body}>{gs(o.base_price)} <Text style={s.soft}>· mín. {o.min_qty}{o.multiple > 1 ? ` de a ${o.multiple}` : ""} · stock {o.stock_qty ?? "—"}</Text></Text>
          <Text style={{ color: o.status === "publicada" ? c.ok : c.warn, fontWeight: "600" }}>{STATUS_LABEL[o.status] ?? o.status}</Text>
        </View>
      </View>
      {canEdit && mode === "ver" && (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}><Button title="Editar" kind="ghost" onPress={() => setMode("editar")} /></View>
          <View style={{ flex: 1 }}><Button title="Borrar" kind="ghost" onPress={() => setMode("borrar")} /></View>
        </View>
      )}
      {mode === "borrar" && (
        <View style={{ gap: 6, borderWidth: 1, borderColor: c.bad, borderRadius: 12, padding: 10 }}>
          <Text style={s.body}>¿Borrar “{o.product_name}” de tu catálogo? Los comercios dejan de verlo. Los pedidos anteriores no cambian.</Text>
          <Pressable onPress={remove} disabled={busy} style={[s.btn, { backgroundColor: c.bad, opacity: busy ? 0.7 : 1 }]}><Text style={[s.btnText, { color: "#fff" }]}>{busy ? "Borrando…" : "Sí, borrar"}</Text></Pressable>
          <Button title="Cancelar" kind="ghost" onPress={() => setMode("ver")} />
          {error && <Hint tone="error">{error}</Hint>}
        </View>
      )}
      {mode === "editar" && <EditProduct o={o} brands={brands} categories={categories} onDone={() => { setMode("ver"); onChanged(); }} onCancel={() => setMode("ver")} />}
    </View>
  );
}

function EditProduct({ o, brands, categories, onDone, onCancel }: { o: MyOffer; brands: Opt[]; categories: Opt[]; onDone: () => void; onCancel: () => void }) {
  const own = o.can_edit_product;
  const [f, setF] = useState({
    name: o.product_name, description: o.description ?? "", presentation: o.presentation, units: String(o.units_per_pack), barcode: o.barcode ?? "",
    price: o.base_price.toLocaleString("es-PY"), min: String(o.min_qty), mult: String(o.multiple), stock: o.stock_qty == null ? "" : String(o.stock_qty), sku: o.distributor_sku ?? "",
  });
  const [brand, setBrand] = useState(o.brand_id);
  const [cat, setCat] = useState(o.category);
  const [unit, setUnit] = useState(o.unit);
  const [tax, setTax] = useState(o.tax_rate);
  const [status, setStatus] = useState(o.status === "pausada" ? "pausada" : "publicada");
  const [kept, setKept] = useState<string[]>(o.images);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const brandOpts = brands.some((b) => b.id === o.brand_id) ? brands : [{ id: o.brand_id, label: o.brand_name }, ...brands];

  async function save() {
    const price = money(f.price);
    if (!price) return setError("Escribí el precio en guaraníes.");
    setBusy(true); setError(null);
    let images = kept;
    if (own && assets.length) {
      const up = await uploadProductPhotos(assets);
      images = [...kept, ...up.paths];
    }
    const { error } = await supabase.rpc("b2b_update_product", {
      p_offer: o.offer_id, p_brand: brand, p_name: f.name, p_description: f.description, p_category: cat, p_presentation: f.presentation,
      p_unit: unit, p_units_per_pack: int(f.units, 1), p_barcode: f.barcode || null, p_tax_rate: tax, p_images: images, p_price: price,
      p_min: int(f.min, 1), p_multiple: int(f.mult, 1), p_stock: f.stock.trim() === "" ? null : int(f.stock, 0), p_sku: f.sku || null, p_status: status,
    });
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    const removed = o.images.filter((p) => !images.includes(p));
    if (own && removed.length) await supabase.storage.from("listing-photos").remove(removed);
    onDone();
  }
  const input = (label: string, k: keyof typeof f, opts: { kb?: "number-pad" | "default"; disabled?: boolean; multiline?: boolean } = {}) => (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={[s.soft, { fontSize: 12 }]}>{label}</Text>
      <TextInput value={f[k]} editable={!opts.disabled} multiline={opts.multiline} onChangeText={(v) => setF({ ...f, [k]: v })} keyboardType={opts.kb ?? "default"}
        style={[s.field, { minHeight: 42, opacity: opts.disabled ? 0.5 : 1 }, opts.multiline && { height: 80, textAlignVertical: "top", paddingTop: 8 }]} />
    </View>
  );
  return (
    <View style={{ gap: 8 }}>
      {!own && <Hint tone="box">Este producto también lo vende otro distribuidor o lo administra la marca: podés cambiar tu precio, stock, mínimo y estado. Nombre, fotos y datos del producto no.</Hint>}
      {own && <PhotoPicker kept={kept} setKept={setKept} assets={assets} setAssets={setAssets} />}
      {input("Nombre del producto", "name", { disabled: !own })}
      {input("Presentación", "presentation", { disabled: !own })}
      {input("Descripción (opcional)", "description", { disabled: !own, multiline: true })}
      {own && (
        <>
          <Text style={{ fontWeight: "600" }}>Marca</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{brandOpts.map((b) => <Pill key={b.id} on={brand === b.id} label={b.label} onPress={() => setBrand(b.id)} />)}</View>
          <Text style={{ fontWeight: "600" }}>Categoría</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{categories.map((x) => <Pill key={x.id} on={cat === x.id} label={x.label} onPress={() => setCat(x.id)} />)}</View>
          <Text style={{ fontWeight: "600" }}>Se vende por</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{UNITS.map((u) => <Pill key={u} on={unit === u} label={u} onPress={() => setUnit(u)} />)}</View>
          <View style={{ flexDirection: "row", gap: 6 }}>{TAXES.map(([v, l]) => <Pill key={v} on={tax === v} label={l} onPress={() => setTax(v)} />)}</View>
        </>
      )}
      <View style={{ flexDirection: "row", gap: 8 }}>{input("Unidades por bulto", "units", { kb: "number-pad", disabled: !own })}{input("Código de barras", "barcode", { kb: "number-pad", disabled: !own })}</View>
      <View style={{ flexDirection: "row", gap: 8 }}>{input("Precio de lista ₲ (IVA incl.)", "price", { kb: "number-pad" })}{input("Stock (vacío = no informo)", "stock", { kb: "number-pad" })}</View>
      <View style={{ flexDirection: "row", gap: 8 }}>{input("Mínimo por pedido", "min", { kb: "number-pad" })}{input("Se vende de a", "mult", { kb: "number-pad" })}</View>
      {input("Tu código (opcional)", "sku")}
      <View style={{ flexDirection: "row", gap: 6 }}>
        <Pill on={status === "publicada"} label="Publicada" onPress={() => setStatus("publicada")} />
        <Pill on={status === "pausada"} label="Pausada" onPress={() => setStatus("pausada")} />
      </View>
      <Hint>Pausada: los comercios no la ven hasta que la vuelvas a publicar.</Hint>
      {error && <Hint tone="error">{error}</Hint>}
      <Button title={busy ? "Guardando…" : "Guardar cambios"} onPress={save} disabled={busy} />
      <Button title="Cancelar" kind="ghost" onPress={onCancel} />
    </View>
  );
}
