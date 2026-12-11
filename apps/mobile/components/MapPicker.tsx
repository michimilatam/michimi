import { useEffect, useRef, type ForwardRefExoticComponent, type RefAttributes } from "react";
import { View } from "react-native";
import { WebView, type WebViewMessageEvent, type WebViewProps } from "react-native-webview";

// Los tipos de react-native-webview 14 dan `never` con TS 6 (Props & undefined); se tipa a mano.
type Handle = { injectJavaScript: (script: string) => void };
const Web = WebView as unknown as ForwardRefExoticComponent<WebViewProps & RefAttributes<Handle>>;
import { c } from "@/lib/theme";

export type LatLng = { lat: number; lng: number };

/** Centro de Paraguay para arrancar cuando todavía no hay ubicación. */
const PY = { lat: -23.44, lng: -58.44 };

const html = (p: LatLng | null) => `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>html,body,#m{height:100%;margin:0}</style></head><body><div id="m"></div><script>
var start=${JSON.stringify(p ?? PY)}, has=${p ? "true" : "false"};
var map=L.map('m',{zoomControl:true}).setView([start.lat,start.lng], has?17:6);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(map);
var mk=has?L.marker([start.lat,start.lng],{draggable:true}).addTo(map):null;
function send(ll){window.ReactNativeWebView.postMessage(JSON.stringify({lat:ll.lat,lng:ll.lng}));}
function put(ll){ if(!mk){mk=L.marker(ll,{draggable:true}).addTo(map);mk.on('dragend',function(){send(mk.getLatLng());});} else mk.setLatLng(ll); }
if(mk) mk.on('dragend',function(){send(mk.getLatLng());});
map.on('click',function(e){put(e.latlng);send(e.latlng);});
window.setPos=function(lat,lng){put({lat:lat,lng:lng});map.setView([lat,lng],17);};
</script></body></html>`;

/**
 * Mapa (OpenStreetMap, gratis) para marcar o corregir el local: se toca el mapa o se arrastra el pin.
 * `value` que llega de afuera (por ejemplo el GPS) mueve el pin.
 */
export function MapPicker({ value, onChange, height = 280 }: { value: LatLng | null; onChange: (p: LatLng) => void; height?: number }) {
  const ref = useRef<Handle>(null);
  const first = useRef(value);
  const last = useRef<string>(value ? `${value.lat},${value.lng}` : "");
  useEffect(() => {
    if (!value) return;
    const k = `${value.lat},${value.lng}`;
    if (k === last.current) return;
    last.current = k;
    ref.current?.injectJavaScript(`window.setPos && window.setPos(${value.lat},${value.lng}); true;`);
  }, [value]);
  return (
    <View style={{ height, borderRadius: 14, overflow: "hidden", borderWidth: 1, borderColor: c.line }}>
      <Web ref={ref} originWhitelist={["*"]} source={{ html: html(first.current), baseUrl: "https://www.michimi.com" }}
        onMessage={(e: WebViewMessageEvent) => {
          try {
            const p = JSON.parse(e.nativeEvent.data) as LatLng;
            last.current = `${p.lat},${p.lng}`;
            onChange({ lat: p.lat, lng: p.lng });
          } catch { /* mensaje ajeno */ }
        }} />
    </View>
  );
}
