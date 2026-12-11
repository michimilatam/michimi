"use client";
import { useEffect, useRef } from "react";
import type { Map as LMap, Marker } from "leaflet";
import "leaflet/dist/leaflet.css";

export type LatLng = { lat: number; lng: number };
const PY: LatLng = { lat: -23.44, lng: -58.44 };

/**
 * Mapa (OpenStreetMap, gratis) para marcar o corregir el local: se hace clic en el mapa o se
 * arrastra el pin. Si `value` cambia desde afuera (GPS), el pin se mueve.
 */
export function MapPicker({ value, onChange, className = "h-72" }: { value: LatLng | null; onChange: (p: LatLng) => void; className?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const pin = useRef<Marker | null>(null);
  const put = useRef<((p: LatLng, zoom: boolean) => void) | null>(null);
  const cb = useRef(onChange);
  cb.current = onChange;

  useEffect(() => {
    let alive = true;
    import("leaflet").then((L) => {
      if (!alive || !el.current || map.current) return;
      const start = value ?? PY;
      const m = L.map(el.current).setView([start.lat, start.lng], value ? 17 : 6);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
      const icon = L.divIcon({ html: '<span style="font-size:32px;line-height:32px">📍</span>', className: "", iconSize: [32, 32], iconAnchor: [16, 32] });
      put.current = (p, zoom) => {
        if (!pin.current) {
          pin.current = L.marker([p.lat, p.lng], { draggable: true, icon }).addTo(m);
          pin.current.on("dragend", () => { const ll = pin.current!.getLatLng(); cb.current({ lat: ll.lat, lng: ll.lng }); });
        } else pin.current.setLatLng([p.lat, p.lng]);
        if (zoom) m.setView([p.lat, p.lng], 17);
      };
      if (value) put.current(value, false);
      m.on("click", (e) => { put.current!(e.latlng, false); cb.current({ lat: e.latlng.lat, lng: e.latlng.lng }); });
      map.current = m;
    });
    return () => { alive = false; map.current?.remove(); map.current = null; pin.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!value || !pin.current || !put.current) { if (value && put.current) put.current(value, true); return; }
    const cur = pin.current.getLatLng();
    if (Math.abs(cur.lat - value.lat) > 1e-7 || Math.abs(cur.lng - value.lng) > 1e-7) put.current(value, true);
  }, [value]);

  return <div ref={el} className={`z-0 w-full overflow-hidden rounded-card border border-line ${className}`} role="application" aria-label="Mapa para marcar el local" />;
}
