#!/usr/bin/env python3
"""
Michimi · Panel de agentes
==========================
Ventana para correr el pipeline de comercios sin usar la consola.
Doble clic en panel.py (o:  py panel.py). Tiene que estar en la misma carpeta
que pipeline_tiendas.py, catalogo_local.py y tiendas.csv.

Si los buscadores bloquean tu IP, el panel te avisa: reiniciás el router,
esperás a que vuelva internet y apretás "Continuar". Sigue donde quedó.
"""
from __future__ import annotations

import os
import queue
import subprocess
import sys
import threading
import tkinter as tk
from tkinter import messagebox, scrolledtext

CARPETA = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(CARPETA, "pipeline_tiendas.py")
VERDE, LIMA, GRIS = "#1f3d2b", "#c6f432", "#f4f4f0"

ETAPAS = [
    ("1. Buscar negocios", "buscar", "Busca negocios nuevos en la web y los agrega a tiendas.csv."),
    ("2. Revisar webs", "revisar", "Mira si cada web funciona y cuántos productos tiene (marca apta)."),
    ("3. Buscar emails", "emails", "Busca el email de contacto en la web de cada negocio."),
    ("4. Invitar", "invitar", "Crea la invitación en Michimi de cada negocio apto o marcado con si."),
    ("5. Catalogar", "catalogar", "Baja los productos (primero los marcados con si, al azar). Usa Ollama."),
    ("6. Reporte", "reporte", "Genera reporte.csv con links de reclamo y vista previa."),
    ("Reclasificar catalogados", "reclasificar", "Vuelve a clasificar los productos ya cargados (arregla los que quedaron en una categoría equivocada)."),
]


class Panel:
    def __init__(self, root: tk.Tk):
        self.root = root
        self.proc: subprocess.Popen | None = None
        self.cola: queue.Queue[str] = queue.Queue()
        root.title("Michimi · Agentes de comercios")
        root.geometry("900x640")
        root.configure(bg=GRIS)

        top = tk.Frame(root, bg=VERDE)
        top.pack(fill="x")
        tk.Label(top, text="Michimi · Agentes de comercios", bg=VERDE, fg=LIMA,
                 font=("Segoe UI", 15, "bold"), pady=10).pack(side="left", padx=14)

        opciones = tk.Frame(root, bg=GRIS, pady=6)
        opciones.pack(fill="x", padx=12)
        tk.Label(opciones, text="Negocios nuevos por búsqueda:", bg=GRIS).pack(side="left")
        self.nuevos = tk.Spinbox(opciones, from_=10, to=5000, increment=50, width=6)
        self.nuevos.delete(0, "end"); self.nuevos.insert(0, "500")
        self.nuevos.pack(side="left", padx=(4, 18))
        tk.Label(opciones, text="Tiendas por lote al catalogar:", bg=GRIS).pack(side="left")
        self.lote = tk.Spinbox(opciones, from_=1, to=500, width=5)
        self.lote.delete(0, "end"); self.lote.insert(0, "20")
        self.lote.pack(side="left", padx=(4, 18))
        tk.Label(opciones, text="Modelo:", bg=GRIS).pack(side="left")
        self.modelo = tk.Entry(opciones, width=14)
        self.modelo.insert(0, "qwen2.5:7b")
        self.modelo.pack(side="left", padx=4)

        botones = tk.Frame(root, bg=GRIS)
        botones.pack(fill="x", padx=12)
        self.btn_etapas = []
        for i, (titulo, etapa, ayuda) in enumerate(ETAPAS):
            b = tk.Button(botones, text=titulo, width=20, bg="white", relief="groove",
                          command=lambda e=etapa: self.correr(e))
            b.grid(row=i // 3, column=i % 3, padx=4, pady=3, sticky="we")
            b.bind("<Enter>", lambda _e, t=ayuda: self.estado.set(t))
            self.btn_etapas.append(b)
        for c in range(3):
            botones.columnconfigure(c, weight=1)

        acciones = tk.Frame(root, bg=GRIS, pady=6)
        acciones.pack(fill="x", padx=12)
        self.btn_continuar = tk.Button(acciones, text="▶ Continuar (ya reinicié el router)", state="disabled",
                                       bg=LIMA, font=("Segoe UI", 10, "bold"), command=self.continuar)
        self.btn_continuar.pack(side="left")
        self.btn_parar = tk.Button(acciones, text="■ Parar", state="disabled", command=self.parar)
        self.btn_parar.pack(side="left", padx=8)
        tk.Button(acciones, text="Abrir tiendas.csv",
                  command=lambda: os.startfile(os.path.join(CARPETA, "tiendas.csv")) if os.name == "nt" else None
                  ).pack(side="right")

        self.aviso = tk.Label(root, text="", bg=GRIS, fg="#b00020", font=("Segoe UI", 11, "bold"))
        self.aviso.pack(fill="x", padx=12)

        self.log = scrolledtext.ScrolledText(root, font=("Consolas", 9), bg="#111", fg="#ddd", wrap="word")
        self.log.pack(fill="both", expand=True, padx=12, pady=(4, 4))

        self.estado = tk.StringVar(value="Elegí una etapa. Pasá el mouse por un botón para ver qué hace.")
        tk.Label(root, textvariable=self.estado, bg=VERDE, fg="white", anchor="w", padx=10).pack(fill="x")

        root.protocol("WM_DELETE_WINDOW", self.cerrar)
        self.root.after(100, self.leer_cola)

    # ------------------------------------------------------------ proceso
    def correr(self, etapa: str):
        if self.proc:
            return
        with open(SCRIPT, encoding="utf-8") as f:
            soporta_panel = "--panel" in f.read()
        if not soporta_panel:
            messagebox.showwarning("Michimi", "Tu pipeline_tiendas.py es una versión vieja: reemplazalo por el último "
                                   "que te pasé. Mientras tanto corre igual, pero sin el botón Continuar.")
        args = [sys.executable, "-u", SCRIPT, etapa, "--modelo", self.modelo.get().strip() or "qwen2.5:7b"]
        if soporta_panel:
            args.append("--panel")
        if etapa == "buscar":
            args += ["--nuevos", self.nuevos.get()]
        if etapa == "catalogar":
            args += ["--lote", self.lote.get()]
        self.log.insert("end", f"\n===== {etapa.upper()} =====\n")
        self.log.see("end")
        env = dict(os.environ, PYTHONIOENCODING="utf-8")
        flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
        self.proc = subprocess.Popen(args, cwd=CARPETA, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace",
                                     bufsize=1, env=env, creationflags=flags)
        self.ocupado(True, f"Corriendo: {etapa}…")
        threading.Thread(target=self.lector, daemon=True).start()

    def lector(self):
        assert self.proc and self.proc.stdout
        for linea in self.proc.stdout:
            self.cola.put(linea)
        code = self.proc.wait()
        self.cola.put(f"@@FIN@@{code}")

    def leer_cola(self):
        try:
            while True:
                linea = self.cola.get_nowait()
                if linea.startswith("@@BLOQUEO@@"):
                    self.bloqueo()
                elif linea.startswith("@@FIN@@"):
                    code = linea[7:]
                    self.log.insert("end", "\n✔ Terminó.\n" if code == "0" else f"\n✖ Se detuvo (código {code}). Leé el mensaje de arriba.\n")
                    self.proc = None
                    self.ocupado(False, "Listo. Podés correr otra etapa.")
                else:
                    self.log.insert("end", linea)
                self.log.see("end")
        except queue.Empty:
            pass
        self.root.after(150, self.leer_cola)

    def bloqueo(self):
        self.aviso.config(text="⚠ Los buscadores bloquearon tu IP. Reiniciá el router, esperá a que vuelva internet "
                               "y apretá «Continuar».")
        self.btn_continuar.config(state="normal")
        self.estado.set("En pausa por bloqueo de IP.")
        self.root.bell()
        try:
            self.root.deiconify(); self.root.lift(); self.root.attributes("-topmost", True)
            self.root.after(500, lambda: self.root.attributes("-topmost", False))
        except tk.TclError:
            pass

    def continuar(self):
        if self.proc and self.proc.stdin:
            self.proc.stdin.write("continuar\n")
            self.proc.stdin.flush()
        self.aviso.config(text="")
        self.btn_continuar.config(state="disabled")
        self.estado.set("Continuando…")

    def parar(self):
        if self.proc:
            self.proc.terminate()
            self.log.insert("end", "\n■ Parado. Lo hecho quedó guardado; la próxima vez sigue donde quedó.\n")
        self.aviso.config(text="")
        self.btn_continuar.config(state="disabled")

    def ocupado(self, si: bool, msg: str):
        for b in self.btn_etapas:
            b.config(state="disabled" if si else "normal")
        self.btn_parar.config(state="normal" if si else "disabled")
        self.estado.set(msg)

    def cerrar(self):
        if self.proc and not messagebox.askyesno("Michimi", "Hay una etapa corriendo. ¿Pararla y cerrar?"):
            return
        if self.proc:
            self.proc.terminate()
        self.root.destroy()


if __name__ == "__main__":
    raiz = tk.Tk()
    Panel(raiz)
    raiz.mainloop()
