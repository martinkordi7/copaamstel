// API de la Copa: GET devuelve todos los datos (vista pública); POST los modifica.
// Ops de organizador requieren PIN. Ops de prode de jugador usan el código del jugador.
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const catOf = (t) => t.categoria || "Masculino";
const mcat = (m) => m.categoria || "Masculino";

function valid(d) {
  return d && typeof d === "object" && d.config && Array.isArray(d.equipos) && Array.isArray(d.partidos);
}
function ensureProde(d) {
  if (!d.prode || typeof d.prode !== "object") d.prode = { abierto: true, reglas: { exacto: 3, ganador: 1, campeon: 5 }, jugadores: [] };
  if (!d.prode.reglas) d.prode.reglas = { exacto: 3, ganador: 1, campeon: 5 };
  if (!Array.isArray(d.prode.jugadores)) d.prode.jugadores = [];
  return d;
}

// ---- Resolución de llave (para saber el campeón real de cada copa) ----
function groupComplete(d, c, g) {
  const ms = d.partidos.filter((m) => mcat(m) === c && !m.bracket && m.grupo === g);
  return ms.length > 0 && ms.every((m) => m.jugado);
}
function catGroupsComplete(d, c) {
  const ms = d.partidos.filter((m) => mcat(m) === c && !m.bracket);
  return ms.length > 0 && ms.every((m) => m.jugado);
}
function cupStarted(d, c, br) {
  return d.partidos.some((m) => mcat(m) === c && m.bracket === br && m.jugado);
}
function standings(d, categoria, g) {
  const T = {};
  d.equipos.filter((t) => catOf(t) === categoria && t.grupo === g).forEach((t) => (T[t.id] = { t, gf: 0, gc: 0, pts: 0 }));
  const played = d.partidos.filter((m) => m.jugado && !m.bracket && T[m.local] && T[m.visitante]);
  for (const m of played) {
    const a = T[m.local], b = T[m.visitante], x = m.gl, y = m.gv;
    a.gf += x; a.gc += y; b.gf += y; b.gc += x;
    if (x > y) a.pts += 3; else if (x < y) b.pts += 3; else { a.pts++; b.pts++; }
  }
  const h2h = (a, b) => { let s = 0; for (const m of played) { if (m.local === a.t.id && m.visitante === b.t.id) s += Math.sign(m.gl - m.gv); if (m.local === b.t.id && m.visitante === a.t.id) s += Math.sign(m.gv - m.gl); } return s; };
  return Object.values(T).sort((a, b) => b.pts - a.pts || (b.gf - b.gc) - (a.gf - a.gc) || b.gf - a.gf || -h2h(a, b) || (a.t.orden || 0) - (b.t.orden || 0));
}
function resolveSide(d, ref, c, depth) {
  depth = depth || 0; if (depth > 14) return null;
  if (typeof ref === "string") return ref;
  if (!ref || typeof ref !== "object") return null;
  if (ref.from === "pos") { if (groupComplete(d, c, ref.grupo)) { const st = standings(d, c, ref.grupo), r = st[ref.pos - 1]; if (r) return r.t.id; } return null; }
  if (ref.from === "win" || ref.from === "lose") {
    const m = d.partidos.find((x) => x.id === ref.match);
    if (m && m.jugado && m.gl !== m.gv) { const w = m.gl > m.gv ? "local" : "visitante", l = m.gl > m.gv ? "visitante" : "local"; return resolveSide(d, m[ref.from === "win" ? w : l], c, depth + 1); }
    return null;
  }
  return null;
}
function championId(d, cat, br) {
  const f = d.partidos.find((m) => mcat(m) === cat && m.bracket === br && m.fase === "final");
  if (f && f.jugado && f.gl !== f.gv) return resolveSide(d, f.gl > f.gv ? f.local : f.visitante, cat);
  return null;
}

// ---- Puntaje de un jugador del prode ----
export function scoreJugador(d, j) {
  const R = d.prode.reglas || { exacto: 3, ganador: 1, campeon: 5 };
  let pts = 0, aciertos = 0, exactos = 0;
  for (const [mid, p] of Object.entries(j.preds || {})) {
    const m = d.partidos.find((x) => x.id === mid);
    if (!m || !m.jugado || !p || p.gl == null || p.gv == null) continue;
    if (p.gl === m.gl && p.gv === m.gv) { pts += R.exacto; exactos++; aciertos++; }
    else if (Math.sign(m.gl - m.gv) === Math.sign(p.gl - p.gv)) { pts += R.ganador; aciertos++; }
  }
  for (const [k, tid] of Object.entries(j.campeon || {})) {
    const [cat, br] = k.split("|");
    const champ = championId(d, cat, br);
    if (champ && champ === tid) { pts += R.campeon; aciertos++; }
  }
  return { pts, aciertos, exactos };
}

// ---- Vista pública: sin códigos, revelando sólo pronósticos de partidos ya jugados ----
export function publicView(d) {
  const v = clone(d);
  ensureProde(v);
  const src = d.prode && Array.isArray(d.prode.jugadores) ? d.prode.jugadores : [];
  v.prode.jugadores = src.map((j) => {
    const preds = {};
    for (const [mid, p] of Object.entries(j.preds || {})) { const m = d.partidos.find((x) => x.id === mid); if (m && m.jugado) preds[mid] = p; }
    const campeon = {};
    for (const [k, tid] of Object.entries(j.campeon || {})) { const [cat, br] = k.split("|"); if (cupStarted(d, cat, br)) campeon[k] = tid; }
    const s = scoreJugador(d, j);
    return { id: j.id, nombre: j.nombre, puntos: s.pts, aciertos: s.aciertos, exactos: s.exactos, preds, campeon };
  }).sort((a, b) => b.puntos - a.puntos || b.exactos - a.exactos || a.nombre.localeCompare(b.nombre));
  return v;
}

// ---- Ops de organizador (requieren PIN) ----
export function apply(cur, body) {
  const d = ensureProde(clone(cur));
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
  } else if (op === "prode_config") {
    const c = body.cambios || {};
    if ("abierto" in c) d.prode.abierto = !!c.abierto;
    if (typeof c.borrar === "string") d.prode.jugadores = d.prode.jugadores.filter((j) => j.id !== c.borrar);
    if (c.reglas && typeof c.reglas === "object") {
      const r = c.reglas, R = d.prode.reglas;
      if ("exacto" in r) R.exacto = Math.max(0, Math.min(20, Number(r.exacto) || 0));
      if ("ganador" in r) R.ganador = Math.max(0, Math.min(20, Number(r.ganador) || 0));
      if ("campeon" in r) R.campeon = Math.max(0, Math.min(50, Number(r.campeon) || 0));
    }
  } else if (op === "sincronizar") {
    const seed = clone(SEED);
    const haveE = new Set(d.equipos.map((e) => e.id));
    for (const e of seed.equipos) if (!haveE.has(e.id)) d.equipos.push(e);
    const haveP = new Set(d.partidos.map((p) => p.id));
    for (const m of seed.partidos) if (!m.bracket && !haveP.has(m.id)) d.partidos.push(m);
    d.partidos = d.partidos.filter((m) => !m.bracket).concat(seed.partidos.filter((m) => m.bracket));
  } else if (op === "restaurar") {
    if (!valid(body.datos)) throw new Error("El archivo no tiene el formato de la Copa");
    return ensureProde({ ...clone(body.datos), updated: Date.now() });
  } else if (op === "reiniciar") {
    return { ...clone(SEED), updated: Date.now() };
  } else {
    throw new Error("Operación desconocida");
  }
  d.updated = Date.now();
  return d;
}

// ---- Ops de prode de jugador (usan nombre + código, sin PIN de organizador) ----
export function applyProde(cur, body) {
  const d = ensureProde(clone(cur));
  const P = d.prode;
  const op = body.op;
  if (op === "prode_anotar") {
    if (!P.abierto) throw new Error("El prode está cerrado.");
    const nombre = txt(body.nombre, 24);
    const codigo = String(body.codigo ?? "").trim();
    if (nombre.length < 2) throw new Error("Poné tu nombre (mínimo 2 letras).");
    if (!/^[A-Za-z0-9]{4,8}$/.test(codigo)) throw new Error("El código debe tener 4 a 8 letras o números.");
    if (P.jugadores.some((j) => j.nombre.toLowerCase() === nombre.toLowerCase())) throw new Error("Ya hay alguien anotado con ese nombre. Usá otro.");
    if (P.jugadores.length >= 300) throw new Error("No se pueden anotar más jugadores.");
    const id = "j" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    P.jugadores.push({ id, nombre, codigo, preds: {}, campeon: {} });
    d.updated = Date.now();
    return { data: d, result: { ok: true, jugadorId: id, nombre, data: publicView(d) } };
  }
  const j = P.jugadores.find((x) => x.id === body.jugadorId);
  if (!j || String(body.codigo ?? "") !== String(j.codigo)) throw new Error("Nombre o código incorrecto.");
  if (op === "prode_mios") {
    return { data: null, result: { ok: true, nombre: j.nombre, preds: j.preds || {}, campeon: j.campeon || {} } };
  }
  if (op === "prode_guardar") {
    if (!P.abierto) throw new Error("El prode está cerrado.");
    const preds = body.preds || {}, campeon = body.campeon || {};
    for (const [mid, p] of Object.entries(preds)) {
      const m = d.partidos.find((x) => x.id === mid);
      if (!m || m.jugado) continue; // partido bloqueado o inexistente
      const gl = goles(p && p.gl), gv = goles(p && p.gv);
      if (gl === null || gv === null) { delete j.preds[mid]; continue; }
      j.preds[mid] = { gl, gv };
    }
    for (const [k, tid] of Object.entries(campeon)) {
      const [cat, br] = k.split("|");
      if (!["Masculino", "Femenino"].includes(cat) || !["oro", "plata"].includes(br)) continue;
      if (cupStarted(d, cat, br)) continue; // ya empezaron los playoffs de esa copa: bloqueado
      if (tid === "" || tid === null) { delete j.campeon[k]; continue; }
      if (d.equipos.some((e) => e.id === tid && catOf(e) === cat)) j.campeon[k] = tid;
    }
    d.updated = Date.now();
    return { data: d, result: { ok: true, preds: j.preds, campeon: j.campeon, data: publicView(d) } };
  }
  throw new Error("Operación de prode desconocida");
}

const PRODE_PLAYER = new Set(["prode_anotar", "prode_guardar", "prode_mios"]);

export default async (req) => {
  const store = getStore({ name: "copa-amstel", consistency: "strong" });
  if (req.method === "GET") {
    const d = ensureProde((await store.get(KEY, { type: "json" })) || clone(SEED));
    return json(publicView(d));
  }
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  let body;
  try { body = await req.json(); } catch { return json({ error: "Pedido inválido" }, 400); }

  // Ops de jugador del prode: no requieren PIN de organizador
  if (PRODE_PLAYER.has(body.op)) {
    try {
      const cur = ensureProde((await store.get(KEY, { type: "json" })) || clone(SEED));
      const { data, result } = applyProde(cur, body);
      if (data) await store.setJSON(KEY, data);
      return json(result);
    } catch (e) { return json({ error: e.message || "No se pudo guardar" }, 400); }
  }

  // Ops de organizador: requieren PIN
  const pin = getPin();
  if (!pin) return json({ error: "Falta configurar la variable ADMIN_PIN en Netlify" }, 500);
  if (String(body.pin ?? "") !== String(pin)) {
    await sleep(800);
    return json({ error: "PIN incorrecto" }, 401);
  }
  if (body.op === "check") return json({ ok: true });
  if (body.op === "prode_lista") {
    const cur = ensureProde((await store.get(KEY, { type: "json" })) || clone(SEED));
    const jugadores = (cur.prode.jugadores || []).map((j) => ({ id: j.id, nombre: j.nombre, codigo: j.codigo, puntos: scoreJugador(cur, j).pts }))
      .sort((a, b) => b.puntos - a.puntos || a.nombre.localeCompare(b.nombre));
    return json({ ok: true, jugadores });
  }
  try {
    const cur = ensureProde((await store.get(KEY, { type: "json" })) || clone(SEED));
    const next = apply(cur, body);
    await store.setJSON(KEY, next);
    return json(publicView(next));
  } catch (e) {
    return json({ error: e.message || "No se pudo guardar" }, 400);
  }
};

export const config = { path: "/api/data" };
