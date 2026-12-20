/**
 * Communaute aura-lis.ca/communaute -- questions-reponses entre membres
 * (AURALIS_COMMUNAUTE_V1, 2026-12-19). Tables : migrations/0005_communaute.sql.
 *
 * - Lecture : publique, sans compte.
 * - Ecriture : compte gratuit. Connexion = courriel + code a 6 chiffres, avec
 *   le meme envoi que /connexion (POST /api/auth/code), puis verification ici
 *   (/api/forum/login) qui ouvre une session FORUM (table forum_sessions,
 *   cookie aur_f). Elle ne compte jamais dans la limite d'appareils de
 *   l'abonnement et n'ouvre jamais /app. Un abonne deja connecte au site
 *   (cookie aur_s) est reconnu sans nouveau code.
 * - Le courriel n'est jamais renvoye a quelqu'un d'autre : seul le pseudo
 *   (forum_members.name) est public.
 * - Publication immediate. Garde-fous : limites par jour, 2 liens max par
 *   message, bouton Signaler ; l'equipe retire un message ou bloque un membre
 *   depuis /communaute/admin (meme mot de passe que /stats).
 * - Courriels (Resend, comme les codes) : a l'auteur d'une question quand
 *   quelqu'un y repond (au plus un toutes les 30 min par question). Si la
 *   variable FORUM_ALERT_EMAIL existe, l'equipe y recoit chaque nouvelle
 *   question et chaque signalement.
 */

import { readCode } from "./web-auth.js";

const COOKIE = "aur_f";
const APP_COOKIE = "aur_s";
const SESSION_DAYS = 365;
const PAGE = 20;
const TITLE_MIN = 8, TITLE_MAX = 140, BODY_MIN = 2, BODY_MAX = 5000;
const TOPICS_PER_DAY = 5, REPLIES_PER_DAY = 40, MIN_GAP = 20; // secondes entre deux messages
const MAX_LINKS = 2;
const NOTIFY_GAP = 30 * 60;
const SITE = "https://aura-lis.ca";

const now = () => Math.floor(Date.now() / 1000);

function json(obj, status = 200, headers = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function getCookie(request, name) {
  const c = request.headers.get("cookie") || "";
  for (const part of c.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

function cookie(value, maxAge) {
  return `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

function sameOrigin(request) {
  return request.headers.get("origin") === new URL(request.url).origin;
}

async function readJson(request, max = 16384) {
  if (Number(request.headers.get("content-length") || 0) > max) return null;
  try { return await request.json(); } catch (e) { return null; }
}

function langOf(v) { return v === "en" || v === "es" ? v : "fr"; }

/* Texte propre : sans caracteres de controle, fins de ligne unifiees, pas plus
   de 2 lignes vides de suite. */
function clean(s, max) {
  if (typeof s !== "string") return "";
  return s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮]/g, "")
    .replace(/\n{4,}/g, "\n\n\n").trim().slice(0, max + 1);
}

function linkCount(s) { return (s.match(/https?:\/\/|www\./gi) || []).length; }

function nameKey(n) {
  return n.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}
const RESERVED = /auralis|admin|moderat|equipe|support|staff/;

/* ---- Qui ecrit ---- */

/* Renvoie {email, member} ou null. Session forum d'abord, sinon session du
   site (abonne deja connecte a /compte ou /app). */
async function whoAmI(request, env) {
  const t = now();
  const tok = getCookie(request, COOKIE);
  /* FORUM_LOGOUT_V1 : apres « Deconnexion », aur_f=off -> on n'utilise plus la
     session de l'app (aur_s) ; sinon le membre restait connecte. La session de
     l'app n'est pas touchee (pas d'appareil perdu). Un nouveau code remplace off. */
  if (tok === "off") return null;
  let email = null;
  if (tok) {
    const h = await sha256(tok);
    const s = await env.DB.prepare("SELECT email, last_seen FROM forum_sessions WHERE token_hash = ?").bind(h).first();
    if (s && t - s.last_seen <= SESSION_DAYS * 86400) {
      email = s.email;
      if (t - s.last_seen > 86400) await env.DB.prepare("UPDATE forum_sessions SET last_seen = ? WHERE token_hash = ?").bind(t, h).run();
    }
  }
  if (!email) {
    const at = getCookie(request, APP_COOKIE);
    if (at) {
      const s = await env.DB.prepare("SELECT email, last_seen FROM sessions WHERE token_hash = ?").bind(await sha256(at)).first();
      if (s && t - s.last_seen <= 180 * 86400) email = s.email;
    }
  }
  if (!email) return null;
  const member = await env.DB.prepare("SELECT * FROM forum_members WHERE email = ?").bind(email).first();
  return { email, member };
}

/* ---- Courriels ---- */

const MAIL = {
  fr: { subj: "Nouvelle réponse à votre question", intro: "Quelqu'un a répondu à votre question sur la communauté Auralis :", btn: "Voir la réponse", stop: "Pour ne plus recevoir ces courriels, décochez l'option dans la page Communauté (votre pseudo, en haut)." },
  en: { subj: "New answer to your question", intro: "Someone answered your question in the Auralis community:", btn: "See the answer", stop: "To stop these emails, untick the option on the Community page (your nickname, at the top)." },
  es: { subj: "Nueva respuesta a su pregunta", intro: "Alguien respondió a su pregunta en la comunidad Auralis:", btn: "Ver la respuesta", stop: "Para no recibir más estos correos, desmarque la opción en la página Comunidad (su seudónimo, arriba)." },
};

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function sendMail(env, to, subject, html, text) {
  if (!env.RESEND_API_KEY) { console.log("[forum] courriel non envoye (pas de RESEND_API_KEY) :", subject); return; }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: env.MAIL_FROM || "Auralis <connexion@mail.aura-lis.ca>", to: [to], subject, html, text }),
  });
  if (!r.ok) console.log("[forum] Resend", r.status, await r.text());
}

function mailFrame(inner) {
  return `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:520px;margin:auto;padding:24px;color:#111">
<p style="font-size:20px;font-weight:700;letter-spacing:3px;margin:0 0 18px"><span style="color:#4aa8d0">AURA</span><span style="color:#b57fc4">LIS</span></p>${inner}</div>`;
}

async function notifyAuthor(env, topic, replierName) {
  const m = await env.DB.prepare("SELECT lang, notify, banned FROM forum_members WHERE email = ?").bind(topic.email).first();
  if (!m || !m.notify || m.banned) return;
  const L = MAIL[langOf(m.lang)], link = `${SITE}/communaute?sujet=${topic.id}`;
  const html = mailFrame(`<p>${L.intro}</p><p style="font-size:17px;font-weight:600">« ${esc(topic.title)} »</p>
<p style="color:#555">${esc(replierName)}</p>
<p><a href="${link}" style="display:inline-block;background:#4aa8d0;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">${L.btn}</a></p>
<p style="color:#888;font-size:13px">${L.stop}</p>`);
  await sendMail(env, topic.email, L.subj, html, `${L.intro}\n\n« ${topic.title} »\n\n${link}\n\n${L.stop}`);
}

async function alertTeam(env, subject, lines) {
  if (!env.FORUM_ALERT_EMAIL) return;
  const html = mailFrame(lines.map((l) => `<p>${esc(l)}</p>`).join("") +
    `<p><a href="${SITE}/communaute/admin">${SITE}/communaute/admin</a></p>`);
  await sendMail(env, env.FORUM_ALERT_EMAIL, "[Communauté] " + subject, html, lines.join("\n\n") + `\n\n${SITE}/communaute/admin`);
}

function later(ctx, p) {
  const safe = p.catch((e) => console.log("[forum] courriel", e && e.message));
  if (ctx && ctx.waitUntil) ctx.waitUntil(safe);
}

/* ---- Lecture publique ---- */

const AUTHOR = "COALESCE(m.name, 'Membre') AS name, COALESCE(m.staff, 0) AS staff";

async function listTopics(request, env) {
  const u = new URL(request.url);
  const page = Math.max(0, Math.min(500, parseInt(u.searchParams.get("page") || "0", 10) || 0));
  const q = clean(u.searchParams.get("q") || "", 80);
  let where = "t.hidden = 0", binds = [];
  if (q.length >= 2) {
    where += " AND (t.title LIKE ? ESCAPE '\\' OR t.body LIKE ? ESCAPE '\\')";
    const like = "%" + q.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
    binds = [like, like];
  }
  const r = await env.DB.prepare(
    `SELECT t.id, t.title, substr(t.body, 1, 220) AS excerpt, t.created_at, t.last_at, t.replies, t.pinned, ${AUTHOR}
     FROM forum_topics t LEFT JOIN forum_members m ON m.email = t.email
     WHERE ${where} ORDER BY t.pinned DESC, t.last_at DESC LIMIT ? OFFSET ?`
  ).bind(...binds, PAGE + 1, page * PAGE).all();
  const rows = r.results || [];
  return json({ topics: rows.slice(0, PAGE), more: rows.length > PAGE });
}

async function getTopic(env, id, me) {
  const t = await env.DB.prepare(
    `SELECT t.id, t.email, t.title, t.body, t.created_at, t.last_at, t.replies, t.pinned, t.hidden, ${AUTHOR}
     FROM forum_topics t LEFT JOIN forum_members m ON m.email = t.email WHERE t.id = ?`
  ).bind(id).first();
  if (!t || t.hidden) return json({ error: "notfound" }, 404);
  const r = await env.DB.prepare(
    `SELECT r.id, r.email, r.body, r.created_at, ${AUTHOR}
     FROM forum_replies r LEFT JOIN forum_members m ON m.email = r.email
     WHERE r.topic_id = ? AND r.hidden = 0 ORDER BY r.created_at ASC, r.id ASC LIMIT 500`
  ).bind(id).all();
  const mine = (e) => !!(me && me.email === e);
  const strip = (o) => { const x = { ...o, mine: mine(o.email) }; delete x.email; delete x.hidden; return x; };
  return json({ topic: strip(t), replies: (r.results || []).map(strip) });
}

/* ---- Compte ---- */

async function handleLogin(request, env) {
  const c = await readCode(request, env);
  if (c.error) return c.error;
  const t = now(), tok = randomToken();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM login_codes WHERE email = ?").bind(c.email),
    env.DB.prepare("INSERT INTO forum_sessions (token_hash, email, created_at, last_seen) VALUES (?, ?, ?, ?)").bind(await sha256(tok), c.email, t, t),
  ]);
  return json({ ok: true }, 200, { "set-cookie": cookie(tok, SESSION_DAYS * 86400) });
}

async function handleLogout(request, env) {
  const tok = getCookie(request, COOKIE);
  if (tok && tok !== "off") await env.DB.prepare("DELETE FROM forum_sessions WHERE token_hash = ?").bind(await sha256(tok)).run();
  return json({ ok: true }, 200, { "set-cookie": cookie("off", SESSION_DAYS * 86400) });
}

function meOut(me) {
  if (!me) return { logged: false };
  const m = me.member;
  return { logged: true, email: me.email, name: m ? m.name : null, notify: m ? !!m.notify : true,
    staff: !!(m && m.staff), banned: !!(m && m.banned) };
}

async function handleProfile(request, env, me) {
  const b = await readJson(request);
  if (!b) return json({ error: "bad" }, 400);
  const name = clean(b.name, 24).replace(/\s+/g, " ");
  const notify = b.notify === false ? 0 : 1, lang = langOf(b.lang);
  if (name.length < 3 || name.length > 24 || !/^[\p{L}\p{N} ._'-]+$/u.test(name) || !/\p{L}/u.test(name)) return json({ error: "name" }, 400);
  const key = nameKey(name);
  const staff = !!(me.member && me.member.staff);
  if (!staff && RESERVED.test(key.replace(/[^a-z]/g, ""))) return json({ error: "reserved" }, 400);
  const taken = await env.DB.prepare("SELECT email FROM forum_members WHERE name_key = ?").bind(key).first();
  if (taken && taken.email !== me.email) return json({ error: "taken" }, 409);
  await env.DB.prepare(
    "INSERT INTO forum_members (email, name, name_key, lang, notify, created_at) VALUES (?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT(email) DO UPDATE SET name = excluded.name, name_key = excluded.name_key, lang = excluded.lang, notify = excluded.notify"
  ).bind(me.email, name, key, lang, notify, now()).run();
  return json({ ok: true, name });
}

/* ---- Ecriture ---- */

async function canWrite(env, me, kind) {
  if (!me) return "auth";
  if (!me.member) return "profile";
  if (me.member.banned) return "banned";
  if (me.member.staff) return null;
  const t = now();
  const last = await env.DB.prepare(
    "SELECT MAX(c) AS c FROM (SELECT MAX(created_at) AS c FROM forum_topics WHERE email = ?1 UNION ALL SELECT MAX(created_at) FROM forum_replies WHERE email = ?1)"
  ).bind(me.email).first();
  if (last && last.c && t - last.c < MIN_GAP) return "wait";
  const table = kind === "topic" ? "forum_topics" : "forum_replies";
  const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE email = ? AND created_at > ?`).bind(me.email, t - 86400).first();
  if (n && n.n >= (kind === "topic" ? TOPICS_PER_DAY : REPLIES_PER_DAY)) return "limit";
  return null;
}

function tooManyLinks(me, ...texts) {
  return !(me.member && me.member.staff) && texts.reduce((a, s) => a + linkCount(s), 0) > MAX_LINKS;
}

async function handleNewTopic(request, env, ctx, me) {
  const no = await canWrite(env, me, "topic");
  if (no) return json({ error: no }, no === "auth" ? 401 : 403);
  const b = await readJson(request);
  const title = clean(b && b.title, TITLE_MAX).replace(/\s+/g, " "), body = clean(b && b.body, BODY_MAX);
  if (title.length < TITLE_MIN || title.length > TITLE_MAX) return json({ error: "title" }, 400);
  if (body.length < BODY_MIN || body.length > BODY_MAX) return json({ error: "body" }, 400);
  if (tooManyLinks(me, title, body)) return json({ error: "links" }, 400);
  const t = now();
  const r = await env.DB.prepare("INSERT INTO forum_topics (email, title, body, created_at, last_at) VALUES (?, ?, ?, ?, ?)")
    .bind(me.email, title, body, t, t).run();
  const id = r.meta && r.meta.last_row_id;
  later(ctx, alertTeam(env, "Nouvelle question", [`${me.member.name} : « ${title} »`, body.slice(0, 600), `${SITE}/communaute?sujet=${id}`]));
  return json({ ok: true, id });
}

async function handleReply(request, env, ctx, me, id) {
  const no = await canWrite(env, me, "reply");
  if (no) return json({ error: no }, no === "auth" ? 401 : 403);
  const topic = await env.DB.prepare("SELECT id, email, title, hidden, notified_at FROM forum_topics WHERE id = ?").bind(id).first();
  if (!topic || topic.hidden) return json({ error: "notfound" }, 404);
  const b = await readJson(request);
  const body = clean(b && b.body, BODY_MAX);
  if (body.length < BODY_MIN || body.length > BODY_MAX) return json({ error: "body" }, 400);
  if (tooManyLinks(me, body)) return json({ error: "links" }, 400);
  const t = now();
  const notify = topic.email !== me.email && (!topic.notified_at || t - topic.notified_at > NOTIFY_GAP);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO forum_replies (topic_id, email, body, created_at) VALUES (?, ?, ?, ?)").bind(id, me.email, body, t),
    env.DB.prepare("UPDATE forum_topics SET replies = replies + 1, last_at = ?" + (notify ? ", notified_at = ?" : "") + " WHERE id = ?")
      .bind(...(notify ? [t, t, id] : [t, id])),
  ]);
  if (notify) later(ctx, notifyAuthor(env, topic, me.member.name));
  return json({ ok: true });
}

/* L'auteur retire son propre message (hidden = 2). */
async function handleDelete(request, env, me) {
  if (!me) return json({ error: "auth" }, 401);
  const b = await readJson(request);
  const id = parseInt(b && b.id, 10);
  if (!id) return json({ error: "bad" }, 400);
  if (b.kind === "topic") {
    const r = await env.DB.prepare("UPDATE forum_topics SET hidden = 2 WHERE id = ? AND email = ? AND hidden = 0").bind(id, me.email).run();
    return json({ ok: !!(r.meta && r.meta.changes) });
  }
  const row = await env.DB.prepare("SELECT topic_id FROM forum_replies WHERE id = ? AND email = ? AND hidden = 0").bind(id, me.email).first();
  if (!row) return json({ ok: false });
  await env.DB.batch([
    env.DB.prepare("UPDATE forum_replies SET hidden = 2 WHERE id = ?").bind(id),
    env.DB.prepare("UPDATE forum_topics SET replies = MAX(0, replies - 1) WHERE id = ?").bind(row.topic_id),
  ]);
  return json({ ok: true });
}

async function handleReport(request, env, ctx, me) {
  if (!me) return json({ error: "auth" }, 401);
  const b = await readJson(request);
  const kind = b && b.kind === "reply" ? "reply" : "topic", id = parseInt(b && b.id, 10);
  if (!id) return json({ error: "bad" }, 400);
  const reason = clean(b.reason, 300);
  const r = await env.DB.prepare("INSERT INTO forum_reports (kind, target, email, reason, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING")
    .bind(kind, id, me.email, reason, now()).run();
  if (r.meta && r.meta.changes) later(ctx, alertTeam(env, "Message signalé", [`${kind} #${id}`, reason || "(sans raison)"]));
  return json({ ok: true });
}

/* ---- Administration (/communaute/admin, mot de passe de /stats) ---- */

async function adminData(env) {
  const [reports, topics, replies, members] = await Promise.all([
    env.DB.prepare(
      `SELECT p.id, p.kind, p.target, p.reason, p.created_at,
         CASE p.kind WHEN 'topic' THEN (SELECT title || ' — ' || substr(body,1,300) FROM forum_topics WHERE id = p.target)
                     ELSE (SELECT substr(body,1,400) FROM forum_replies WHERE id = p.target) END AS text,
         CASE p.kind WHEN 'topic' THEN p.target ELSE (SELECT topic_id FROM forum_replies WHERE id = p.target) END AS topic_id,
         CASE p.kind WHEN 'topic' THEN (SELECT hidden FROM forum_topics WHERE id = p.target) ELSE (SELECT hidden FROM forum_replies WHERE id = p.target) END AS hidden
       FROM forum_reports p WHERE p.done = 0 ORDER BY p.created_at DESC LIMIT 100`).all(),
    env.DB.prepare(
      `SELECT t.id, t.email, t.title, substr(t.body,1,300) AS body, t.created_at, t.replies, t.hidden, t.pinned, COALESCE(m.name,'?') AS name
       FROM forum_topics t LEFT JOIN forum_members m ON m.email = t.email ORDER BY t.created_at DESC LIMIT 60`).all(),
    env.DB.prepare(
      `SELECT r.id, r.topic_id, r.email, substr(r.body,1,300) AS body, r.created_at, r.hidden, COALESCE(m.name,'?') AS name
       FROM forum_replies r LEFT JOIN forum_members m ON m.email = r.email ORDER BY r.created_at DESC LIMIT 60`).all(),
    env.DB.prepare(
      `SELECT m.email, m.name, m.staff, m.banned, m.created_at,
         (SELECT COUNT(*) FROM forum_topics WHERE email = m.email) AS topics,
         (SELECT COUNT(*) FROM forum_replies WHERE email = m.email) AS replies
       FROM forum_members m ORDER BY m.created_at DESC LIMIT 200`).all(),
  ]);
  return json({ reports: reports.results, topics: topics.results, replies: replies.results, members: members.results });
}

async function recount(env, topicId) {
  await env.DB.prepare("UPDATE forum_topics SET replies = (SELECT COUNT(*) FROM forum_replies WHERE topic_id = ?1 AND hidden = 0) WHERE id = ?1").bind(topicId).run();
}

async function adminAction(request, env) {
  const b = await readJson(request);
  if (!b) return json({ error: "bad" }, 400);
  const id = parseInt(b.id, 10), email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  switch (b.act) {
    case "hide": case "show": {
      const v = b.act === "hide" ? 1 : 0;
      if (b.kind === "topic") await env.DB.prepare("UPDATE forum_topics SET hidden = ? WHERE id = ?").bind(v, id).run();
      else {
        await env.DB.prepare("UPDATE forum_replies SET hidden = ? WHERE id = ?").bind(v, id).run();
        const r = await env.DB.prepare("SELECT topic_id FROM forum_replies WHERE id = ?").bind(id).first();
        if (r) await recount(env, r.topic_id);
      }
      await env.DB.prepare("UPDATE forum_reports SET done = 1 WHERE kind = ? AND target = ?").bind(b.kind === "topic" ? "topic" : "reply", id).run();
      break;
    }
    case "pin": case "unpin":
      await env.DB.prepare("UPDATE forum_topics SET pinned = ? WHERE id = ?").bind(b.act === "pin" ? 1 : 0, id).run(); break;
    case "done":
      await env.DB.prepare("UPDATE forum_reports SET done = 1 WHERE id = ?").bind(id).run(); break;
    case "ban": case "unban": case "staff": case "unstaff": {
      if (!email) return json({ error: "email" }, 400);
      const col = b.act.endsWith("ban") ? "banned" : "staff", v = b.act.startsWith("un") ? 0 : 1;
      const r = await env.DB.prepare(`UPDATE forum_members SET ${col} = ? WHERE email = ?`).bind(v, email).run();
      if (!(r.meta && r.meta.changes)) return json({ error: "member" }, 404);
      if (b.act === "ban" && b.purge) {
        await env.DB.batch([
          env.DB.prepare("UPDATE forum_topics SET hidden = 1 WHERE email = ? AND hidden = 0").bind(email),
          env.DB.prepare("UPDATE forum_replies SET hidden = 1 WHERE email = ? AND hidden = 0").bind(email),
          env.DB.prepare("DELETE FROM forum_sessions WHERE email = ?").bind(email),
        ]);
        const ts = await env.DB.prepare("SELECT DISTINCT topic_id FROM forum_replies WHERE email = ?").bind(email).all();
        for (const row of ts.results || []) await recount(env, row.topic_id);
      }
      break;
    }
    default: return json({ error: "act" }, 400);
  }
  return json({ ok: true });
}

/* ---- Point d'entree (appele par worker.js) ---- */

export async function handleForum(request, env, ctx, isAdmin, unauthorized) {
  const url = new URL(request.url), p = url.pathname;
  /* Administration : tout sous /communaute/admin, pour que le navigateur
     renvoie le mot de passe deja saisi (meme espace protege). */
  if (p === "/communaute/admin" || p.startsWith("/communaute/admin/")) {
    if (!isAdmin(request, env)) return unauthorized();
    if (p === "/communaute/admin") return new Response(ADMIN_HTML, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    if (!env.DB) return json({ error: "indisponible" }, 503);
    try {
      if (request.method === "GET" && p === "/communaute/admin/data") return await adminData(env);
      if (request.method === "POST" && p === "/communaute/admin/action") {
        if (!sameOrigin(request)) return json({ error: "origin" }, 403);
        return await adminAction(request, env);
      }
    } catch (e) {
      console.log("[forum] erreur admin", p, e && e.message);
      return json({ error: "server" }, 500);
    }
    return json({ error: "not found" }, 404);
  }
  if (!p.startsWith("/api/forum/")) return null;
  if (!env.DB) return json({ error: "indisponible" }, 503);
  const post = request.method === "POST";
  if (post && !sameOrigin(request)) return json({ error: "origin" }, 403);
  try {
    if (!post && p === "/api/forum/topics") return await listTopics(request, env);
    if (post && p === "/api/forum/login") return await handleLogin(request, env);
    if (post && p === "/api/forum/logout") return await handleLogout(request, env);
    const me = await whoAmI(request, env);
    if (!post && p === "/api/forum/me") return json(meOut(me));
    let m = /^\/api\/forum\/topic\/(\d+)$/.exec(p);
    if (!post && m) return await getTopic(env, parseInt(m[1], 10), me);
    if (!post) return json({ error: "not found" }, 404);
    if (p === "/api/forum/profile") return me ? await handleProfile(request, env, me) : json({ error: "auth" }, 401);
    if (p === "/api/forum/topics") return await handleNewTopic(request, env, ctx, me);
    m = /^\/api\/forum\/topic\/(\d+)\/reply$/.exec(p);
    if (m) return await handleReply(request, env, ctx, me, parseInt(m[1], 10));
    if (p === "/api/forum/delete") return await handleDelete(request, env, me);
    if (p === "/api/forum/report") return await handleReport(request, env, ctx, me);
  } catch (e) {
    console.log("[forum] erreur", p, e && e.message);
    return json({ error: "server" }, 500);
  }
  return json({ error: "not found" }, 404);
}

/* Page d'administration : liste des signalements, des derniers messages et des
   membres, avec les actions. Aucune donnee dans le HTML : tout vient de
   /communaute/admin/data (meme authentification). */
const ADMIN_HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Communauté — administration</title>
<style>
:root{--bg:#0b1622;--pan:#13263a;--line:#ffffff1f;--text:#eef3f7;--dim:#9fb2c2;--cyan:#7fd8f0;--mauve:#c7a6e8;--red:#f5a3a3}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 Segoe UI,Arial,sans-serif;padding:16px;max-width:980px;margin:auto}
h1{font-size:1.3rem}h2{font-size:1rem;color:var(--mauve);margin:0 0 10px}
section{background:var(--pan);border:1px solid var(--line);border-radius:12px;padding:12px;margin-bottom:16px}
.item{border-top:1px solid var(--line);padding:10px 0;display:flex;gap:12px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap}
.item:first-of-type{border-top:0}.txt{flex:1 1 420px;min-width:0;white-space:pre-wrap;overflow-wrap:anywhere}
.meta{color:var(--dim);font-size:.82rem}.off{opacity:.45}
button{background:transparent;color:var(--cyan);border:1px solid var(--cyan);border-radius:8px;padding:5px 10px;font:inherit;font-size:.85rem;cursor:pointer;margin:2px}
button.red{color:var(--red);border-color:var(--red)}a{color:var(--cyan)}
input{background:#0b1622;color:var(--text);border:1px solid var(--line);border-radius:8px;padding:7px 9px;font:inherit;min-width:0;width:260px;max-width:100%}
.empty{color:var(--dim)}
</style></head><body>
<h1>Communauté — administration</h1>
<p class="meta">Retirer = le message disparaît du site (réversible). Bloquer = le membre ne peut plus écrire ; « bloquer et tout retirer » retire aussi tous ses messages.</p>
<section><h2>Équipe et blocage par courriel</h2>
<input id="em" type="email" placeholder="courriel du membre">
<button data-a="staff">Badge Équipe</button><button data-a="unstaff">Retirer le badge</button>
<button class="red" data-a="ban">Bloquer</button><button data-a="unban">Débloquer</button>
<p class="meta">Pour répondre avec le badge « Équipe Auralis » : connecte-toi d'abord sur /communaute avec ton courriel et choisis ton pseudo, puis donne-toi le badge ici.</p></section>
<div id="out">Chargement…</div>
<script>
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e;}
function d(s){return new Date(s*1000).toLocaleString("fr-CA",{dateStyle:"medium",timeStyle:"short"});}
function act(o){return fetch("/communaute/admin/action",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(o)}).then(function(r){return r.json();}).then(function(r){if(!r.ok)alert("Erreur : "+(r.error||"?"));load();});}
function btn(label,o,red){var b=el("button",red?"red":null,label);b.onclick=function(){if(o.confirm&&!confirm(o.confirm))return;act(o);};return b;}
document.querySelectorAll("[data-a]").forEach(function(b){b.onclick=function(){var e=document.getElementById("em").value.trim();if(!e)return;
  var o={act:b.dataset.a,email:e};if(o.act==="ban"&&confirm("Retirer aussi tous ses messages ?"))o.purge=true;act(o);};});
function sec(title,rows,render,empty){var s=el("section");s.appendChild(el("h2",null,title));if(!rows.length)s.appendChild(el("p","empty",empty||"Rien."));rows.forEach(function(r){s.appendChild(render(r));});return s;}
function item(text,meta,off,btns){var i=el("div","item"+(off?" off":""));var t=el("div","txt");t.appendChild(el("div","meta",meta));t.appendChild(el("div",null,text));i.appendChild(t);var b=el("div");btns.forEach(function(x){b.appendChild(x);});i.appendChild(b);return i;}
function load(){fetch("/communaute/admin/data").then(function(r){return r.json();}).then(function(D){var out=document.getElementById("out");out.innerHTML="";
  out.appendChild(sec("Signalements à traiter ("+D.reports.length+")",D.reports,function(r){var k=r.kind==="topic"?"topic":"reply";
    return item(r.text||"(introuvable)","Signalé "+d(r.created_at)+" · "+(r.kind==="topic"?"question":"réponse")+" #"+r.target+(r.reason?" · raison : "+r.reason:""),r.hidden,
      [btn("Voir",{act:"noop"}),btn(r.hidden?"Remettre":"Retirer",{act:r.hidden?"show":"hide",kind:k,id:r.target},!r.hidden),btn("Rien à faire",{act:"done",id:r.id})]);},"Aucun signalement."));
  out.lastChild.querySelectorAll(".item").forEach(function(it,i){var r=D.reports[i];it.querySelector("button").onclick=function(){window.open("/communaute?sujet="+r.topic_id,"_blank");};});
  out.appendChild(sec("Dernières questions",D.topics,function(t){return item(t.title+"\\n"+t.body,d(t.created_at)+" · "+t.name+" ("+t.email+") · "+t.replies+" réponse(s)"+(t.hidden===2?" · supprimée par l'auteur":t.hidden?" · retirée":"")+(t.pinned?" · épinglée":""),t.hidden,
    [btn("Voir",{}),btn(t.hidden?"Remettre":"Retirer",{act:t.hidden?"show":"hide",kind:"topic",id:t.id},!t.hidden),btn(t.pinned?"Désépingler":"Épingler",{act:t.pinned?"unpin":"pin",id:t.id})]);}));
  out.lastChild.querySelectorAll(".item").forEach(function(it,i){it.querySelector("button").onclick=function(){window.open("/communaute?sujet="+D.topics[i].id,"_blank");};});
  out.appendChild(sec("Dernières réponses",D.replies,function(r){return item(r.body,d(r.created_at)+" · "+r.name+" ("+r.email+") · question #"+r.topic_id+(r.hidden===2?" · supprimée par l'auteur":r.hidden?" · retirée":""),r.hidden,
    [btn("Voir",{}),btn(r.hidden?"Remettre":"Retirer",{act:r.hidden?"show":"hide",kind:"reply",id:r.id},!r.hidden)]);}));
  out.lastChild.querySelectorAll(".item").forEach(function(it,i){it.querySelector("button").onclick=function(){window.open("/communaute?sujet="+D.replies[i].topic_id,"_blank");};});
  out.appendChild(sec("Membres ("+D.members.length+")",D.members,function(m){return item(m.name,m.email+" · depuis "+d(m.created_at)+" · "+m.topics+" question(s), "+m.replies+" réponse(s)"+(m.staff?" · ÉQUIPE":"")+(m.banned?" · BLOQUÉ":""),m.banned,
    [btn(m.staff?"Retirer le badge":"Badge Équipe",{act:m.staff?"unstaff":"staff",email:m.email}),btn(m.banned?"Débloquer":"Bloquer",{act:m.banned?"unban":"ban",email:m.email,confirm:m.banned?null:"Bloquer "+m.name+" ?"},!m.banned)]);}));
}).catch(function(e){document.getElementById("out").textContent="Erreur : "+e;});}
load();
</script></body></html>`;
