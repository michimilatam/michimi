#!/usr/bin/env python3
"""
Michimi · Pipeline de comercios por etapas (para 200+ tiendas, en tu PC)
========================================================================

Usa catalogo_local.py (tiene que estar en la misma carpeta) y Ollama.
Cada etapa guarda su avance en tiendas.csv: si se corta la luz o cerrás la
ventana, volvés a correr la misma etapa y sigue donde quedó.

ETAPAS
  00. buscar     Agente buscador: busca en la web negocios de Paraguay de todas las
                 categorías de Michimi (productos y servicios) y los agrega a
                 tiendas.csv con nombre, web, email, teléfono, Instagram, ciudad,
                 rubro y categoría. Nunca repite búsquedas ya hechas
                 (busquedas_hechas.txt) ni negocios que ya están en la planilla.
                 Necesita: pip install ddgs
  0. plantilla   Crea tiendas.csv vacío con las columnas. Lo llenás vos
                 (nombre, web, instagram, ciudad, rubro). Podés pegar desde Excel.
  1b. emails     Busca el email de contacto publicado en cada web y lo carga en Michimi.
  1. revisar     Entra a cada web: ¿responde?, ¿qué plataforma usa?, ¿cuántos
                 productos tiene? Sin IA, rápido. Marca apta = si / no.
  2. invitar     Crea la invitación en Michimi para cada tienda apta que no
                 tenga código. Guarda el código en el CSV.
  3. catalogar   Arma el catálogo de las tiendas invitadas, de a --lote por vez
                 (por defecto 20). Es la etapa larga: usa Ollama. Va al azar y
                 primero las que tienen catalogar = si.
                 Si una tienda que tenía productos da 0 (corte de internet,
                 bloqueo), queda en la cola y se reintenta hasta 3 veces.
  4. reporte     Genera reporte.csv con link de reclamo, vista previa y cantidad
                 de productos de cada tienda, listo para la etapa de correos.

USO
  python pipeline_tiendas.py buscar --nuevos 500
  python pipeline_tiendas.py plantilla
  python pipeline_tiendas.py revisar
  python pipeline_tiendas.py invitar
  python pipeline_tiendas.py catalogar --lote 20
  python pipeline_tiendas.py reporte

  Opciones: --csv otro.csv   --modelo qwen2.5:3b   --max 1000 (productos por tienda)
            --minimo 5 (productos mínimos para considerar apta una tienda)
            --nuevos 500 (negocios nuevos por corrida de buscar)

COLUMNA catalogar (la decidís vos en Excel)
  si        → se invita y se cataloga aunque "apta" diga no.
  no        → no se invita ni se cataloga.
  servicio  → prestador de servicios: se registra, no se cataloga (la pone el buscador).
  (vacío)   → decide la columna "apta" (automático, etapa revisar).

Variables de entorno: las mismas de catalogo_local.py
  MICHIMI_SUPABASE_URL y MICHIMI_SERVICE_KEY (etapas invitar y catalogar).
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import random
import re
import sys
import time
import unicodedata
import urllib.parse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import catalogo_local as cl  # noqa: E402

COLUMNAS = [
    "nombre", "web", "instagram", "telefono", "ciudad", "rubro",          # las llenás vos (o el buscador)
    "categoria", "tipo", "catalogar", "fuente",                           # buscador / tu decisión
    "email",                                                              # etapa emails (o a mano)
    "estado_web", "plataforma", "productos_estimados", "apta",            # etapa 1
    "codigo", "slug",                                                     # etapa 2
    "productos_cargados", "con_precio", "catalogado_el", "error",         # etapa 3
    "reclasificado_el",                                                   # reclasificar
]


INTERACTIVO = False   # True cuando lo corre panel.py (botón "Continuar" ante bloqueos)


# ---------------------------------------------------------------- CSV
def leer(path: str) -> list[dict]:
    if not os.path.exists(path):
        sys.exit(f"No existe {path}. Corré primero: python pipeline_tiendas.py plantilla")
    with open(path, newline="", encoding="utf-8-sig") as f:
        muestra = f.read(4096)
        f.seek(0)
        sep = ";" if muestra.count(";") > muestra.count(",") else ","   # Excel en español usa ;
        filas = list(csv.DictReader(f, delimiter=sep))
    for r in filas:
        for c in COLUMNAS:
            r.setdefault(c, "")
            r[c] = (r[c] or "").strip()
    return [r for r in filas if r["nombre"]]


def guardar(path: str, filas: list[dict]):
    tmp = path + ".tmp"
    # Columnas que agregaste vos en Excel (notas, etc.) se conservan al final: nunca se borran.
    extra = list(dict.fromkeys(k for r in filas for k in r if k and k not in COLUMNAS))
    with open(tmp, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNAS + extra, delimiter=";", extrasaction="ignore", restval="")
        w.writeheader()
        w.writerows(filas)
    # nunca deja el CSV a medio escribir. En Windows, OneDrive o Excel a veces
    # bloquean el archivo un instante: reintenta antes de rendirse.
    for intento in range(10):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            time.sleep(1 + intento)
    sys.exit(f"No pude guardar {path}: está abierto en Excel o bloqueado por OneDrive. "
             f"Cerralo y volvé a correr la misma etapa (no se pierde nada; lo último quedó en {tmp}).")


def slugify(s: str) -> str:
    s = unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode().lower().replace("&", "y")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:40].strip("-")
    return s if len(s) >= 3 else (s + "-py")


def quiere(r: dict) -> bool:
    """¿Esta fila entra a invitar/catalogar? Tu columna catalogar manda; vacía = decide apta."""
    c = r["catalogar"].lower()
    if c in ("no", "servicio"):
        return False
    return c == "si" or r["apta"] == "si"


# ---------------------------------------------------------------- etapa 00: agente buscador
SERVICIOS = ["Electricistas", "Plomería y gas", "Albañilería y construcción", "Pintura", "Carpintería y muebles a medida",
             "Herrería y soldadura", "Aire acondicionado y refrigeración", "Reparación de electrodomésticos",
             "Reparación de celulares y computadoras", "Cerrajería", "Jardinería y paisajismo", "Limpieza del hogar y oficinas",
             "Fumigación y control de plagas", "Piscinas", "Mudanzas y fletes", "Mecánica y servicios para vehículos",
             "Clases particulares", "Idiomas", "Entrenamiento personal", "Peluquería y estética", "Cuidado de adultos mayores",
             "Peluquería canina y veterinaria", "Eventos", "Fotografía y video", "Diseño gráfico y web",
             "Desarrollo de software", "Marketing y redes sociales", "Contabilidad e impuestos", "Asesoría legal y trámites",
             "Costura y arreglos de ropa"]
CIUDADES = ["Asunción", "San Lorenzo", "Luque", "Capiatá", "Lambaré", "Fernando de la Mora", "Limpio", "Ñemby",
            "Mariano Roque Alonso", "Villa Elisa", "San Antonio", "Encarnación", "Ciudad del Este", "Hernandarias",
            "Presidente Franco", "Minga Guazú", "Pedro Juan Caballero", "Coronel Oviedo", "Concepción", "Villarrica",
            "Caaguazú", "Itauguá", "Areguá", "Caacupé", "Pilar", "Salto del Guairá", "Villa Hayes", "Paraguarí"]
# Sitios que no son negocios propios: redes, marketplaces, directorios, medios, gobierno.
NO_NEGOCIO = re.compile(r"(facebook|instagram|tiktok|youtube|twitter|x\.com|linkedin|pinterest|whatsapp|wa\.me|"
                        r"mercadolibre|mercadolivre|clasipar|clasificados|olx|amazon|aliexpress|temu|shein|ebay|"
                        r"google|wikipedia|tripadvisor|yelp|paginasamarillas|guia|directorio|infonegocios|cylex|"
                        r"abc\.com\.py|ultimahora|lanacion\.com\.py|hoy\.com\.py|npy|unicanal|telefuturo|"
                        r"\.gov\.py|\.edu\.py|\.mil\.py|blogspot|wordpress\.com|wixsite|linktr\.ee|computrabajo|"
                        r"reddit|quora|scribd|issuu|tuugo|empresite|dnb\.com|bumeran|kompass|foursquare|"
                        r"infocasas|properati|zonaprop|inmuebles24|encuentra24|argenprop|lamudi|trovit|mitula|nuroa)", re.I)
TEL = re.compile(r"(?:\+?595[\s-]?|\b0)(9[6-9]\d|21|61|71|336|521)[\s-]?\d{3}[\s-]?\d{3,4}\b")
IG = re.compile(r"instagram\.com/([A-Za-z0-9_.]{2,30})", re.I)


def consultas() -> list[tuple[str, str, str, str]]:
    """(consulta, rubro, categoria, tipo). Primero las nacionales por subcategoría, después por ciudad."""
    out = []
    # Inmobiliarias: búsquedas propias (una "tienda de casas" no existe; se busca la inmobiliaria).
    for q in ["inmobiliaria Paraguay", "inmobiliarias en Asunción", "venta de terrenos en cuotas Paraguay",
              "loteamiento terrenos Paraguay", "alquiler de departamentos Asunción inmobiliaria",
              "venta de casas Paraguay inmobiliaria", "desarrolladora inmobiliaria Paraguay",
              "venta de campos y estancias Paraguay", "alquiler de locales comerciales Paraguay"]:
        out.append((q, "Inmuebles y terrenos", "inmuebles", "inmobiliaria"))
    for slug, c in cl.CATEGORIAS.items():
        if slug in ("otros", "inmuebles"):
            continue
        for sub in c["subs"].values():
            out.append((f"tienda {sub.lower()} Paraguay", c["label"], slug, "producto"))
            out.append((f"{sub.lower()} venta online Paraguay", c["label"], slug, "producto"))
    for sv in SERVICIOS:
        out.append((f"{sv.lower()} Paraguay", "Servicios: " + sv, "servicios", "servicio"))
    for ciudad in CIUDADES:
        out.append((f"inmobiliaria en {ciudad}", "Inmuebles y terrenos", "inmuebles", "inmobiliaria"))
        for slug, c in cl.CATEGORIAS.items():
            if slug not in ("otros", "inmuebles"):
                out.append((f"tienda de {c['label'].lower()} en {ciudad}", c["label"], slug, "producto"))
        for sv in SERVICIOS:
            out.append((f"{sv.lower()} en {ciudad} Paraguay", "Servicios: " + sv, "servicios", "servicio"))
    return out


def dominio(url: str) -> str:
    host = urllib.parse.urlparse(url if "//" in url else "https://" + url).netloc.lower()
    return host[4:] if host.startswith("www.") else host


def nombre_de(titulo: str, dom: str) -> str:
    partes = [p.strip() for p in re.split(r"\s[|\-–—:·]\s", titulo or "") if p.strip()]
    partes = [p for p in partes if p.lower() not in ("inicio", "home", "tienda online", "tienda", "bienvenidos")]
    # el nombre es la parte del título que más se parece al dominio ("Inicio | Casa Mayor - Galería" + casamayor.com.py)
    raiz = re.sub(r"[^a-z0-9]", "", dom.split(".")[0])
    plano = lambda t: re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", t.lower()).encode("ascii", "ignore").decode())
    n = max(partes, key=lambda t: (sum(1 for w in re.findall(r"\w+", t.lower()) if len(w) > 2 and plano(w) in raiz), -len(t)), default="")
    if not n or len(n) > 60:
        n = dom.split(".")[0].replace("-", " ").title()
    return n[:80]


def ficha(url: str, ciudades: list[str]) -> dict | None:
    """Entra a la web y saca contacto. Devuelve None si no parece un negocio de Paraguay."""
    w = cl.Web(cl.origen(url))
    html = w.get(w.base + "/") or ""
    if not html:
        return None
    texto = re.sub(r"<[^>]+>", " ", html)
    es_py = (".py" in w.base) or re.search(r"paraguay|\+595|guaran[ií]es|\bgs\.?\s?\d", texto, re.I)
    if not es_py:
        return None
    tel = TEL.search(texto)
    ig = next((u for u in IG.findall(html) if u.lower() not in ("p", "explore", "accounts", "reel", "stories")), "")
    ciudad = next((c for c in ciudades if re.search(r"\b" + re.escape(c) + r"\b", texto, re.I)), "")
    try:
        mail = buscar_email(w.base)
    except Exception:
        mail = ""
    return {"telefono": re.sub(r"\s+", " ", tel.group(0)).strip() if tel else "", "instagram": ig,
            "ciudad": ciudad, "email": mail}


def buscar(path: str, nuevos: int):
    try:
        from ddgs import DDGS
    except ImportError:
        sys.exit("Falta el buscador. Instalalo con:  pip install ddgs")
    filas = leer(path) if os.path.exists(path) else []
    ya = {dominio(r["web"]) for r in filas if r["web"]}
    nombres = {r["nombre"].strip().lower() for r in filas}
    log_path = os.path.join(os.path.dirname(os.path.abspath(path)), "busquedas_hechas.txt")
    hechas = set()
    if os.path.exists(log_path):
        with open(log_path, encoding="utf-8") as f:
            for l in f:
                partes = l.rstrip("\n").split("\t")
                if len(partes) >= 3 and partes[1] == "0":
                    continue           # búsqueda que no trajo nada (posible bloqueo): se reintenta
                if partes[-1].strip():
                    hechas.add(partes[-1].strip())
    pend = [q for q in consultas() if q[0] not in hechas]
    print(f"{len(pend)} búsquedas sin hacer · {len(filas)} negocios ya en la planilla · meta: {nuevos} nuevos")
    if not pend:
        print("Ya se hicieron todas las búsquedas. Para seguir, sumá ciudades o rubros en CIUDADES / SERVICIOS.")
        return
    agregados, ddg, fallas = 0, DDGS(timeout=20), 0
    for n, (q, rubro, cat, tipo) in enumerate(pend, 1):
        if agregados >= nuevos:
            break
        print(f"\n[{n}/{len(pend)}] {q}")
        try:
            # backend="auto" reparte entre varios buscadores (DuckDuckGo, Bing, Brave, Mojeek…).
            res = ddg.text(q, region="py-es", max_results=20, backend="auto") or []
        except Exception as e:
            res, msg = [], str(e)
        else:
            msg = "sin resultados"
        if not res:
            # Varias búsquedas seguidas vacías = nos están bloqueando, no es que no haya negocios.
            fallas += 1
            print(f"   0 resultados ({msg[:70]})")
            if fallas >= 4 and INTERACTIVO:
                # Desde el panel: avisa y espera a que reinicies el router y aprietes "Continuar".
                print("@@BLOQUEO@@", flush=True)
                input()
                fallas = 0
                print("   continúo con la IP nueva…", flush=True)
            elif fallas >= 4:
                if fallas >= 12:
                    guardar(path, filas)
                    sys.exit("\nLos buscadores nos siguen bloqueando. Quedó todo guardado: esperá unas horas "
                             "(o probá desde otra conexión, por ejemplo los datos del celular) y volvé a correr el mismo comando.")
                espera = min(60 * 2 ** (fallas - 4), 1800)   # 1, 2, 4, 8, 16, 30 min
                print(f"   parece un bloqueo de los buscadores: espero {espera // 60} min y sigo…")
                time.sleep(espera)
            with open(log_path, "a", encoding="utf-8") as lf:
                lf.write(f"{time.strftime('%Y-%m-%d')}\t0\t{q}\n")
            continue
        fallas = 0
        for x in res:
            url = x.get("href") or ""
            dom = dominio(url)
            if not dom or dom in ya or NO_NEGOCIO.search(dom):
                continue
            ya.add(dom)            # aunque se descarte, no lo volvemos a mirar en esta corrida
            try:
                f = ficha(url, CIUDADES)
            except Exception:
                f = None
            if not f:
                continue
            nombre = nombre_de(x.get("title", ""), dom)
            if nombre.strip().lower() in nombres:
                continue
            nombres.add(nombre.strip().lower())
            filas.append({**{c: "" for c in COLUMNAS}, "nombre": nombre, "web": dom, "rubro": rubro, "categoria": cat,
                          "tipo": tipo, "catalogar": "servicio" if tipo == "servicio" else "", "fuente": q, **f})
            agregados += 1
            print(f"   + {nombre} · {dom} · {f['email'] or 'sin email'} · {f['ciudad'] or 's/ciudad'}")
            guardar(path, filas)
            if agregados >= nuevos:
                break
        with open(log_path, "a", encoding="utf-8") as lf:
            lf.write(f"{time.strftime('%Y-%m-%d')}\t{len(res)}\t{q}\n")
        time.sleep(random.uniform(8, 15))   # ritmo humano: los buscadores bloquean a quien va muy rápido
    guardar(path, filas)
    print(f"\nListo: {agregados} negocios nuevos. Abrí {path}, revisá la columna catalogar y después corré: revisar")
    resumen(filas)


# ---------------------------------------------------------------- etapa 0
def plantilla(path: str):
    if os.path.exists(path):
        sys.exit(f"{path} ya existe: no lo piso.")
    guardar(path, [{"nombre": "Ejemplo Muebles (borrá esta fila)", "web": "ejemplo.com.py", "instagram": "ejemplo",
                    "telefono": "0981 000-000", "ciudad": "Asunción", "rubro": "Muebles"}])
    print(f"Creado {path}. Abrilo en Excel, completá una fila por comercio y guardalo como CSV.")


# ---------------------------------------------------------------- etapa 1
def contar(w, ruta: str, por_pagina: int, lista, paginas: int = 10) -> int | None:
    """Cuenta los productos recorriendo páginas (antes solo miraba la primera: 250 o 100 como tope).
    None = la web no tiene ese tipo de catálogo."""
    total = None
    for page in range(1, paginas + 1):
        t = w.get(w.base + ruta.format(page), json_ok=True)
        try:
            prods = lista(json.loads(t)) if t else None
        except json.JSONDecodeError:
            prods = None
        if prods is None:
            return total
        total = (total or 0) + len(prods)
        if len(prods) < por_pagina:
            break
    return total


def detectar(web: str) -> tuple[str, str, int]:
    """Devuelve (estado_web, plataforma, productos_estimados) sin usar IA."""
    w = cl.Web(cl.origen(web))
    home = w.get(w.base + "/")
    if home is None:
        return "no responde", "", 0
    n = contar(w, "/products.json?limit=250&page={}", 250, lambda d: d.get("products") if isinstance(d, dict) else None)
    if n is not None:
        return "ok", "shopify", n
    n = contar(w, "/wp-json/wc/store/v1/products?per_page=100&page={}", 100, lambda d: d if isinstance(d, list) else None)
    if n is not None:
        return "ok", "woocommerce", n
    urls = cl.urls_de_sitemap(w, 500)
    if urls:
        return "ok", "sitemap (usa IA)", len(urls)
    return "ok", "sin catálogo", 0


def revisar(path: str, minimo: int):
    filas = leer(path)
    pend = [r for r in filas if r["web"] and not r["estado_web"] and r["catalogar"].lower() not in ("no", "servicio")]
    print(f"{len(pend)} tiendas por revisar (de {len(filas)})")
    for n, r in enumerate(pend, 1):
        print(f"[{n}/{len(pend)}] {r['nombre']} · {r['web']}")
        try:
            r["estado_web"], r["plataforma"], cant = detectar(r["web"])
            r["productos_estimados"] = str(cant)
            r["apta"] = "si" if r["estado_web"] == "ok" and cant >= minimo else "no"
        except Exception as e:  # una web rota no frena al resto
            r["estado_web"], r["apta"], r["error"] = "error", "no", str(e)[:200]
        print(f"   {r['estado_web']} · {r['plataforma']} · {r['productos_estimados']} · apta: {r['apta']}")
        guardar(path, filas)
    for r in filas:
        if not r["web"] and not r["apta"]:
            r["apta"] = "sin web"
    guardar(path, filas)
    resumen(filas)


# ---------------------------------------------------------------- etapa 2
def invitar(path: str):
    filas = leer(path)
    m = cl.Michimi()
    previas = m.req("GET", "store_invites?select=code,slug,name") or []
    existentes = {i["slug"]: i["code"] for i in previas}
    por_nombre = {i["name"].strip().lower(): (i["slug"], i["code"]) for i in previas}
    pend = [r for r in filas if quiere(r) and not r["codigo"]]
    print(f"{len(pend)} invitaciones por crear")
    for r in pend:
        if r["slug"] and r["slug"] in existentes:      # quedó a medias en una corrida anterior
            r["codigo"] = existentes[r["slug"]]
            slug = r["slug"]
        elif r["nombre"].strip().lower() in por_nombre:   # se creó pero el CSV no llegó a guardarse
            slug, r["codigo"] = por_nombre[r["nombre"].strip().lower()]
        else:
            base = slugify(r["nombre"])
            slug, k = base, 2
            while slug in existentes:
                slug = f"{base[:37]}-{k}"
                k += 1
            fila = {"name": r["nombre"][:80], "slug": slug, "website": r["web"] or None,
                    "instagram": r["instagram"].lstrip("@") or None, "phone": r["telefono"] or None,
                    "city": r["ciudad"] or None, "email": r["email"] or None, "note": (r["rubro"] or "") + " · pipeline"}
            res = m.req("POST", "store_invites", fila, {"Prefer": "return=representation"})
            r["codigo"] = res[0]["code"]
            existentes[slug] = r["codigo"]
        r["slug"] = slug
        print(f"   {r['nombre']} → /reclamar/{r['codigo']}")
        guardar(path, filas)
    resumen(filas)


# ---------------------------------------------------------------- etapa 3
MAX_INTENTOS = 3


def intentos(r: dict) -> int:
    mt = re.match(r"intento (\d+)", r["error"] or "")
    return int(mt.group(1)) if mt else 0


def catalogar(path: str, modelo: str, maximo: int, lote: int):
    filas = leer(path)
    m = cl.Michimi()
    elegibles = [r for r in filas if r["codigo"] and r["web"] and not r["catalogado_el"] and quiere(r)]
    # Primero los que marcaste catalogar = si, después el resto; dentro de cada grupo, al azar
    # (así cada lote mezcla rubros en vez de catalogar 20 tiendas de ropa seguidas).
    marcados = [r for r in elegibles if r["catalogar"].lower() == "si"]
    resto = [r for r in elegibles if r["catalogar"].lower() != "si"]
    random.shuffle(marcados)
    random.shuffle(resto)
    # Las que ya fallaron alguna vez van al final, para no trabar el lote con la misma web caída.
    elegibles = sorted(marcados + resto, key=lambda r: intentos(r) > 0)
    pend, quedan = elegibles[:lote], len(elegibles)
    print(f"{len(marcados)} marcadas con catalogar = si (van primero) · {len(resto)} aptas automáticas")
    print(f"Lote de {len(pend)} tiendas (quedan {quedan} en total)")
    for n, r in enumerate(pend, 1):
        print(f"\n[{n}/{len(pend)}] === {r['nombre']} ===")
        inicio = time.time()
        prods, motivo = [], ""
        try:
            prods = cl.armar(r["web"], modelo, maximo, r["categoria"] or r["rubro"] or "hogar")
            if prods:
                m.cargar(r["codigo"], prods)
            else:
                motivo = "0 productos"
        except SystemExit as e:      # errores de Supabase: frenan todo (clave, permisos)
            guardar(path, filas)
            raise e
        except Exception as e:
            motivo = str(e)[:150]
            print(f"   error: {e}")
        r["productos_cargados"] = str(len(prods))
        r["con_precio"] = str(sum(1 for p in prods if p["price_amount"]))
        # Una tienda que en "revisar" mostraba productos y ahora da 0 casi siempre es un corte de internet
        # o un bloqueo momentáneo: queda en la cola y se reintenta en otra corrida (hasta 3 veces).
        esperaba = int(r["productos_estimados"] or 0) >= 5
        if motivo and esperaba and intentos(r) + 1 < MAX_INTENTOS:
            r["error"] = f"intento {intentos(r) + 1}: {motivo}"
            print(f"   ⚠ {motivo}: queda en la cola para reintentar ({r['error']})")
            guardar(path, filas)
            continue
        r["error"] = f"intento {intentos(r) + 1}: {motivo}" if motivo else ""
        r["catalogado_el"] = time.strftime("%Y-%m-%d %H:%M")
        guardar(path, filas)
        print(f"   {r['productos_cargados'] or 0} productos en {int(time.time() - inicio)} s")
    if quedan > len(pend):
        print(f"\nQuedan {quedan - len(pend)}. Volvé a correr: python pipeline_tiendas.py catalogar --lote {lote}")
    resumen(filas)


# ---------------------------------------------------------------- etapa emails
MAL = re.compile(r"(example|sentry|wixpress|shopify|domain\.com|email\.com|tu@|tuemail|@2x|\.(png|jpe?g|webp|gif|svg)$)", re.I)


def buscar_email(web: str) -> str:
    """Busca un email de contacto publicado en la web del comercio (inicio y página de contacto)."""
    w = cl.Web(cl.origen(web))
    host = w.base.split("//")[1].replace("www.", "")
    vistos: list[str] = []
    for ruta in ("/", "/pages/contact", "/pages/contacto", "/contacto", "/contact"):
        html = w.get(w.base + ruta)
        if not html:
            continue
        for e in re.findall(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", html):
            e = e.strip(".").lower()
            if not MAL.search(e) and e not in vistos:
                vistos.append(e)
        if vistos:
            break
    # preferimos el del propio dominio (ventas@tienda.com.py) sobre un gmail
    propios = [e for e in vistos if e.endswith("@" + host)]
    return (propios or vistos or [""])[0]


def emails(path: str):
    filas = leer(path)
    m = None
    pend = [r for r in filas if r["web"] and not r["email"] and (quiere(r) or r["catalogar"] == "servicio")]
    print(f"{len(pend)} tiendas sin email (busco en su web)")
    for n, r in enumerate(pend, 1):
        try:
            r["email"] = buscar_email(r["web"])
        except Exception as e:
            r["error"] = str(e)[:200]
        print(f"[{n}/{len(pend)}] {r['nombre']}: {r['email'] or 'no encontrado'}")
        if r["email"] and r["codigo"]:
            m = m or cl.Michimi()
            m.req("PATCH", f"store_invites?code=eq.{r['codigo']}", {"email": r["email"]}, {"Prefer": "return=minimal"})
        guardar(path, filas)
    con = sum(1 for r in filas if r["email"])
    print(f"\nCon email: {con} de {len(filas)}. Los que faltan: buscá el email en su Instagram o llamá.")


# ---------------------------------------------------------------- reclasificar
def reclasificar(path: str, modelo: str):
    """Vuelve a clasificar los productos ya catalogados (en Michimi y en la vitrina publicada)
    con la clasificación en dos pasos. Sirve para arreglar los que quedaron en Hogar por error."""
    import urllib.parse as up
    filas = leer(path)
    m = cl.Michimi()
    pend = [r for r in filas if r["codigo"] and r["catalogado_el"] and not r["reclasificado_el"]]
    random.shuffle(pend)
    print(f"{len(pend)} tiendas por reclasificar")
    for n, r in enumerate(pend, 1):
        print(f"\n[{n}/{len(pend)}] === {r['nombre']} ===")
        prods = m.req("GET", f"store_products?select=id,title,category,subcategory,listing_id&invite_code=eq.{r['codigo']}&limit=1000") or []
        if not prods:
            r["reclasificado_el"] = time.strftime("%Y-%m-%d %H:%M")
            guardar(path, filas)
            continue
        items = [{"id": p["id"], "title": p["title"], "hint": "", "listing_id": p.get("listing_id"),
                  "antes": (p["category"], p["subcategory"])} for p in prods]
        cl.clasificar_lote(modelo, items, cl.categorias_de(r["categoria"] or r["rubro"]))
        grupos: dict[tuple, list[dict]] = {}
        for it in items:
            if (it["category"], it["subcategory"]) != it["antes"]:
                grupos.setdefault((it["category"], it["subcategory"]), []).append(it)
        cambios = sum(len(v) for v in grupos.values())
        for (cat, sub), its in grupos.items():
            for i in range(0, len(its), 80):
                parte = its[i:i + 80]
                ids = ",".join(x["id"] for x in parte)
                m.req("PATCH", f"store_products?id=in.({ids})", {"category": cat, "subcategory": sub}, {"Prefer": "return=minimal"})
                lids = ",".join(x["listing_id"] for x in parte if x["listing_id"])
                if lids:
                    m.req("PATCH", f"listings?id=in.({lids})&web_source=not.is.null", {"category": cat, "subcategory": sub},
                          {"Prefer": "return=minimal"})
        print(f"   {cambios} de {len(items)} productos cambiaron de categoría")
        r["reclasificado_el"] = time.strftime("%Y-%m-%d %H:%M")
        guardar(path, filas)
    resumen(filas)


# ---------------------------------------------------------------- etapa 4
def reporte(path: str):
    filas = leer(path)
    out = "reporte.csv"
    with open(out, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["nombre", "email", "ciudad", "rubro", "productos", "con_precio", "link_reclamo", "vista_previa",
                    "instagram", "telefono", "web", "nota"])
        for r in sorted(filas, key=lambda x: -int(x["productos_cargados"] or 0)):
            if not r["codigo"]:
                continue
            n = int(r["productos_cargados"] or 0)
            nota = "Tienda armada: mandar vista previa" if n >= 10 else ("Pocos productos: ofrecer carga" if n else "Sin productos: ofrecer carga")
            w.writerow([r["nombre"], r["email"], r["ciudad"], r["rubro"], n, r["con_precio"] or 0,
                        f"https://www.michimi.com/reclamar/{r['codigo']}",
                        f"https://www.michimi.com/reclamar/{r['codigo']}/vista" if n else "",
                        r["instagram"], r["telefono"], r["web"], nota])
    print(f"Listo: {out}")
    resumen(filas)


def resumen(filas: list[dict]):
    tot = len(filas)
    rev = sum(1 for r in filas if r["estado_web"])
    apt = sum(1 for r in filas if r["apta"] == "si")
    inv = sum(1 for r in filas if r["codigo"])
    cat = sum(1 for r in filas if r["catalogado_el"])
    prods = sum(int(r["productos_cargados"] or 0) for r in filas)
    srv = sum(1 for r in filas if r["catalogar"] == "servicio")
    print(f"\nResumen: {tot} negocios ({srv} servicios) · {rev} revisadas · {apt} aptas · {inv} invitadas · {cat} catalogadas · {prods} productos")


def main():
    ap = argparse.ArgumentParser(description="Pipeline de comercios de Michimi")
    ap.add_argument("etapa", choices=["buscar", "reclasificar", "plantilla", "revisar", "emails", "invitar", "catalogar", "reporte"])
    ap.add_argument("--csv", default="tiendas.csv")
    ap.add_argument("--modelo", default="qwen2.5:7b")
    ap.add_argument("--max", type=int, default=1000)
    ap.add_argument("--lote", type=int, default=20)
    ap.add_argument("--minimo", type=int, default=5)
    ap.add_argument("--nuevos", type=int, default=500)
    ap.add_argument("--panel", action="store_true", help=argparse.SUPPRESS)
    a = ap.parse_args()
    global INTERACTIVO
    INTERACTIVO = a.panel
    if a.etapa == "buscar":
        buscar(a.csv, a.nuevos)
    elif a.etapa == "reclasificar":
        reclasificar(a.csv, a.modelo)
    elif a.etapa == "plantilla":
        plantilla(a.csv)
    elif a.etapa == "revisar":
        revisar(a.csv, a.minimo)
    elif a.etapa == "emails":
        emails(a.csv)
    elif a.etapa == "invitar":
        invitar(a.csv)
    elif a.etapa == "catalogar":
        catalogar(a.csv, a.modelo, a.max, a.lote)
    else:
        reporte(a.csv)


if __name__ == "__main__":
    main()
