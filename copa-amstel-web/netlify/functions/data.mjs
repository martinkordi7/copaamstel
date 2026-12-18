// API de la Copa: GET devuelve todos los datos; POST los modifica (requiere PIN de organizador).
import { getStore } from "@netlify/blobs";
import SEED from "../lib/seed.mjs";

const KEY = "datos";
const json = (o, status = 200) =>
  new Response(JSON.stringify(o), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const getPin = () => {
  try { if (globalThis.Netlify?.env?.get) return Netlify.env.get("ADMIN_PIN"); } catch {}
  return process.env.ADMIN_PIN;
};

const clone = (o) => JSON.parse(JSON.stringify(o));
const txt = (v, max = 80) => String(v ?? "").trim().slice(0, max);
const goles = (v) => (v === null || v === "" || v === undefined ? null : Math.max(0, Math.min(99, Math.floor(Number(v)) || 0)));
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

function valid(d) {
  return d && typeof d === "object" && d.config && Array.isArray(d.equipos) && Array.isArray(d.partidos);
}

export function apply(cur, body) {
  const d = clone(cur);
  const op = body.op;
  if (op === "partido") {
    const p = d.partidos.find((x) => x.id === body.id);
    if (!p) throw new Error("No existe ese partido");
    const c = body.cambios || {};
    if ("gl" in c) p.gl = goles(c.gl);
    if ("gv" in c) p.gv = goles(c.gv);
    if ("jugado" in c) p.jugado = !!c.jugado && p.gl !== null && p.gv !== null;
    if ("hora" in c && HORA.test(c.hora)) p.hora = c.hora;
    if ("cancha" in c) p.cancha = Math.max(1, Math.min(9, Number(c.cancha) || 1));
    if ("local" in c && d.equipos.some((e) => e.id === c.local)) p.local = c.local;
    if ("visitante" in c && d.equipos.some((e) => e.id === c.visitante)) p.visitante = c.visitante;
  } else if (op === "equipo") {
    const e = d.equipos.find((x) => x.id === body.id);
    if (!e) throw new Error("No existe ese equipo");
    const c = body.cambios || {};
    if ("nombre" in c && txt(c.nombre)) e.nombre = txt(c.nombre, 40);
    if ("grupo" in c && /^[A-Z]$/.test(c.grupo)) e.grupo = c.grupo;
    if ("categoria" in c && (c.categoria === "Masculino" || c.categoria === "Femenino")) e.categoria = c.categoria;
    if ("logo" in c) {
      const l = String(c.logo ?? "").trim();
      if (l === "" || l.startsWith("https://")) e.logo = l.slice(0, 400);
      else if (/^data:image\/(png|jpe?g|webp);base64,/.test(l) && l.length <= 300000) e.logo = l;
    }
  } else if (op === "config") {
    const c = body.cambios || {};
    for (const k of ["titulo", "subtitulo", "categoria", "dia"]) if (k in c) d.config[k] = txt(c[k]);
    if ("clasifican" in c) d.config.clasifican = Math.max(0, Math.min(4, Number(c.clasifican) || 0));
    if (Array.isArray(c.campeones)) d.config.campeones = c.campeones.slice(0, 30).map((x) => {
      const o = { edicion: txt(x && x.edicion, 40), equipo: txt(x && x.equipo, 40) };
      const l = String((x && x.logo) ?? "").trim();
      if (l.startsWith("https://")) o.logo = l.slice(0, 400);
      else if (/^data:image\/(png|jpe?g|webp);base64,/.test(l) && l.length <= 300000) o.logo = l;
      return o;
    }).filter((x) => x.equipo);
  } else if (op === "sincronizar") {
    // Aplica la estructura de playoffs del seed (cruces y femenino con descenso)
    // sin borrar los resultados de grupos ya cargados.
    const seed = clone(SEED);
    const haveE = new Set(d.equipos.map((e) => e.id));
    for (const e of seed.equipos) if (!haveE.has(e.id)) d.equipos.push(e);
    const haveP = new Set(d.partidos.map((p) => p.id));
    for (const m of seed.partidos) if (!m.bracket && !haveP.has(m.id)) d.partidos.push(m);
    d.partidos = d.partidos.filter((m) => !m.bracket).concat(seed.partidos.filter((m) => m.bracket));
  } else if (op === "restaurar") {
    if (!valid(body.datos)) throw new Error("El archivo no tiene el formato de la Copa");
    return { ...clone(body.datos), updated: Date.now() };
  } else if (op === "reiniciar") {
    return { ...clone(SEED), updated: Date.now() };
  } else {
    throw new Error("Operación desconocida");
  }
  d.updated = Date.now();
  return d;
}

export default async (req) => {
  const store = getStore({ name: "copa-amstel", consistency: "strong" });
  if (req.method === "GET") {
    const d = await store.get(KEY, { type: "json" });
    return json(d || SEED);
  }
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  let body;
  try { body = await req.json(); } catch { return json({ error: "Pedido inválido" }, 400); }
  const pin = getPin();
  if (!pin) return json({ error: "Falta configurar la variable ADMIN_PIN en Netlify" }, 500);
  if (String(body.pin ?? "") !== String(pin)) {
    await new Promise((r) => setTimeout(r, 800)); // frena intentos repetidos
    return json({ error: "PIN incorrecto" }, 401);
  }
  if (body.op === "check") return json({ ok: true });
  try {
    const cur = (await store.get(KEY, { type: "json" })) || SEED;
    const next = apply(cur, body);
    await store.setJSON(KEY, next);
    return json(next);
  } catch (e) {
    return json({ error: e.message || "No se pudo guardar" }, 400);
  }
};

export const config = { path: "/api/data" };
