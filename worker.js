/**
 * Collecteur de statistiques d'usage -- strictement anonyme (voir /confidentialite).
 *
 * Aucun identifiant n'est recu ni ecrit : pas de compte, pas d'identifiant
 * d'appareil ou publicitaire, pas d'IP (Analytics Engine ne l'enregistre que
 * si on la met explicitement dans un blob, ce qu'on ne fait pas ici). Chaque
 * evenement est ecrit seul, sans lien possible entre deux evenements d'une
 * meme personne au-dela du lot recu dans une seule requete.
 *
 * Le reste du site est un Worker "assets seulement" (voir wrangler.jsonc) :
 * ce script intercepte /api/e, /stats, /api/stats-data et les deux dossiers
 * audio servis depuis R2 (voir handleAudioFromR2 plus bas) -- tout le reste
 * passe par env.ASSETS.fetch, comportement identique a avant ce fichier.
 *
 * Schema d'un evenement, envoye en lot par le client (voir NA_STATS cote app) :
 *   {t:"screen", s:"<ecran>"}
 *   {t:"play",   k:"<freq|music|geo|proto|pulse|bin>", id:"<slug>"}
 *   {t:"end",    k:"<meme>",                            id:"<slug>", sec:<ecoute reelle>}
 *   {t:"open",   v:"<version de l'app>"}   (une fois par lancement, depuis la 1.0.3)
 *
 * blob4 = plateforme, deduite de l'en-tete Origin de la requete (aucune donnee
 * de l'appareil) : l'app Android tourne sur https://localhost, l'app iPhone
 * sur capacitor://localhost, la version web sur aura-lis.ca. Ajoute le
 * 2026-10-14 ; les evenements plus anciens ont un blob4 vide.
 *
 * `end` est ce qui compte le plus : une lecture coupee a 40 s et une lecture
 * ecoutee jusqu'au bout ont le meme evenement `play`, seul `end.sec` distingue
 * les deux.
 */

import { handleWeb } from "./web-auth.js";
import { handleOutil } from "./outil.js";
import { handleForum } from "./forum.js";

const MAX_EVENTS = 40;      // au-dela, lot suspect ou bogue cote client -- on tronque
const MAX_STR = 64;         // longueur max d'un champ texte, evite tout abus
const MAX_BODY = 8192;      // un lot de 40 evenements tient large dans 8 Ko

function clip(v) {
  return typeof v === "string" ? v.slice(0, MAX_STR) : "";
}

function platformOf(request) {
  const o = request.headers.get("Origin") || "";
  if (o === "https://localhost" || o === "http://localhost") return "android";
  if (o.startsWith("capacitor://") || o.startsWith("ionic://")) return "ios";
  if (/^https:\/\/([a-z0-9-]+\.)*aura-lis\.ca$/.test(o)) return "web";
  return "autre";
}

async function handleEvents(request, env) {
  const len = Number(request.headers.get("content-length") || 0);
  if (len > MAX_BODY) return new Response("payload too large", { status: 413 });

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return new Response("bad json", { status: 400 });
  }
  const events = Array.isArray(body && body.events) ? body.events.slice(0, MAX_EVENTS) : [];
  const plat = platformOf(request);
  if (!events.length) return new Response(null, { status: 204 });

  for (const e of events) {
    const t = clip(e && e.t);
    if (t !== "screen" && t !== "play" && t !== "end" && t !== "open") continue;

    const blobs = t === "screen" ? ["screen", clip(e.s), "", plat]
      : t === "open" ? ["open", clip(e.v), "", plat]
      : [t, clip(e.k), clip(e.id), plat];
    const doubles = t === "end" && isFinite(e.sec) ? [Math.max(0, Number(e.sec))] : [0];

    try {
      env.AE.writeDataPoint({ blobs, doubles, indexes: [t] });
    } catch (err) {
      // Analytics Engine indisponible (ex. juste apres un premier deploiement,
      // avant que le jeu de donnees existe) : on ne fait jamais echouer la
      // requete du client pour une statistique perdue.
    }
  }
  return new Response(null, { status: 204 });
}

/* L'app empaquetee s'execute depuis https://localhost (Android) ou
   capacitor://localhost (iOS) : ses envois sont cross-origin. Le client passe
   par sendBeacon en text/plain, ce qui reste une requete "simple" (aucun
   prevol), mais l'en-tete evite une erreur dans la console. `*` est sans
   consequence : l'endpoint n'accepte que des ecritures anonymes et ne renvoie
   aucune donnee. */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

/* ---- Page de lecture des statistiques (/stats) ----
   Protegee par mot de passe (STATS_PASS) via l'authentification Basic du
   navigateur : la premiere visite declenche l'invite native, le navigateur
   memorise ensuite les identifiants pour cette origine et les rejoue tout
   seul sur les appels fetch("/api/stats-data") qui suivent -- aucun
   formulaire ni cookie a gerer.

   Le compte Cloudflare n'est pas un secret (il apparait deja dans chaque URL
   du tableau de bord) ; seuls le jeton et le mot de passe le sont, et les
   deux restent cote serveur -- ni l'un ni l'autre ne descend jamais dans le
   navigateur. */
const ACCOUNT_ID = "24c1f2ab04e788d9f5e1c3c36a10c6a5";

function checkAuth(request, env) {
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Basic ") || !env.STATS_PASS) return false;
  let decoded;
  try { decoded = atob(auth.slice(6)); } catch (e) { return false; }
  const i = decoded.indexOf(":");
  const pass = i >= 0 ? decoded.slice(i + 1) : decoded;
  return pass === env.STATS_PASS;
}

function unauthorized() {
  return new Response("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Auralis stats"' },
  });
}

async function aeQuery(env, sql) {
  const r = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/analytics_engine/sql`,
    { method: "POST", headers: { Authorization: `Bearer ${env.CF_API_TOKEN}` }, body: sql }
  );
  if (!r.ok) {
    const txt = await r.text().catch(() => "");
    throw new Error(`requete Analytics Engine echouee (${r.status}): ${txt.slice(0, 300)}`);
  }
  const j = await r.json();
  return j.data || [];
}

/* `days` est valide en amont (1, 7 ou 30 uniquement) avant d'entrer dans le
   texte SQL : jamais de valeur non maitrisee interpolee dans une requete. */
async function handleStatsData(request, env) {
  const url = new URL(request.url);
  const raw = url.searchParams.get("range");
  const days = raw === "1" ? 1 : raw === "30" ? 30 : 7;
  try {
    const [screens, plays, ends, daily] = await Promise.all([
      aeQuery(env, `SELECT blob2 AS name, count() AS n FROM auralis_events WHERE blob1='screen' AND timestamp > NOW() - INTERVAL '${days}' DAY GROUP BY blob2 ORDER BY n DESC LIMIT 40`),
      aeQuery(env, `SELECT blob2 AS kind, blob3 AS id, count() AS n FROM auralis_events WHERE blob1='play' AND timestamp > NOW() - INTERVAL '${days}' DAY GROUP BY blob2, blob3 ORDER BY n DESC LIMIT 200`),
      aeQuery(env, `SELECT blob2 AS kind, blob3 AS id, count() AS n, sum(double1) AS total_sec, avg(double1) AS avg_sec FROM auralis_events WHERE blob1='end' AND timestamp > NOW() - INTERVAL '${days}' DAY GROUP BY blob2, blob3 ORDER BY total_sec DESC LIMIT 200`),
      /* Ouvertures (t=open) et arrivees sur l'accueil ou la page d'abonnement
         (premier ecran de chaque lancement), par heure et par plateforme.
         _sample_interval corrige l'echantillonnage d'Analytics Engine en cas
         de fort volume. Heures UTC : le navigateur les regroupe en jours locaux. */
      aeQuery(env, `SELECT toStartOfInterval(timestamp, INTERVAL '1' HOUR) AS h, blob1 AS t, blob4 AS plat, sum(_sample_interval) AS n FROM auralis_events WHERE (blob1='open' OR (blob1='screen' AND (blob2='home' OR blob2='paywall'))) AND timestamp > NOW() - INTERVAL '${days + 1}' DAY GROUP BY h, t, plat ORDER BY h DESC LIMIT 10000`)
        .catch((e) => [{ error: String((e && e.message) || e) }]), // ne jamais casser le reste de la page
    ]);
    return new Response(JSON.stringify({ days, screens, plays, ends, daily }), {
      headers: { "content-type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e && e.message) || e) }), {
      status: 502,
      headers: { "content-type": "application/json" },
    });
  }
}

const STATS_HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Auralis — Statistiques</title>
<style>
  :root{--bg:#070d1c;--pan:#111a33;--line:#26325a;--cyan:#7fd8f0;--mauve:#b98fe0;--gold:#e9c96a;--txt:#e8edf8;--dim:#93a2c2}
  *{box-sizing:border-box} body{margin:0;background:var(--bg);color:var(--txt);font:15px/1.5 -apple-system,system-ui,sans-serif;padding:20px 16px 60px}
  h1{font-size:1.3rem;margin:0 0 4px} .sub{color:var(--dim);font-size:.85rem;margin:0 0 20px}
  .range{display:flex;gap:8px;margin-bottom:22px}
  .range button{background:var(--pan);border:1px solid var(--line);color:var(--txt);padding:7px 14px;border-radius:10px;font:inherit;cursor:pointer}
  .range button.on{border-color:var(--cyan);color:var(--cyan)}
  section{background:var(--pan);border:1px solid var(--line);border-radius:14px;padding:14px 12px;margin-bottom:16px}
  h2{font-size:.95rem;margin:0 0 10px;color:var(--mauve)}
  table{width:100%;border-collapse:collapse;font-size:.86rem}
  th{text-align:left;color:var(--dim);font-weight:600;font-size:.72rem;text-transform:uppercase;letter-spacing:.03em;padding:4px 6px;border-bottom:1px solid var(--line)}
  td{padding:6px 6px;white-space:nowrap;border-bottom:1px solid #ffffff0c}
  td:first-child{white-space:normal}
  th.num{text-align:right}
  td.num{text-align:right;font-variant-numeric:tabular-nums;color:var(--cyan)}
  .empty{color:var(--dim);font-size:.85rem;padding:6px 8px}
  .err{color:#f5a3a3}
</style></head><body>
  <h1>Statistiques Auralis</h1>
  <p class="sub">Strictement anonyme — aucun identifiant, voir /confidentialite</p>
  <div class="range">
    <button data-r="1">24 heures</button>
    <button data-r="7" class="on">7 jours</button>
    <button data-r="30">30 jours</button>
  </div>
  <div id="out">Chargement…</div>
<script>
var KIND_LABEL = {freq:"Fr\u00e9quences",geo:"G\u00e9om\u00e9trie sacr\u00e9e",music:"Musiques",proto:"Protocoles",pulse:"432 Hz",bin:"Binauraux"};
var KIND_ORDER = ["freq","music","geo","proto","pulse","bin"];
/* Noms des ecrans tels qu'on les voit dans l'app (code envoye par l'app -> libelle). */
var SCREEN_LABEL = {
  home:"Accueil", protos:"Liste des protocoles", seq:"Lecteur de protocole",
  lib:"Liste des fréquences", play:"Lecteur de fréquence (et couleurs)", freqInfo:"Fiche d'une fréquence",
  geo:"Liste Géométrie (planètes, géométrie sacrée…)", geoPlay:"Lecteur Géométrie / planète",
  medmusic:"Musiques de méditation", chakras:"Chakras", pulse:"432 Hz pulsé", method:"Méthode (explication)",
  binInput:"Binauraux — choix de la fréquence", binCat:"Binauraux — catégories", binPlayer:"Binauraux — lecteur",
  binManual:"Binauraux — mode manuel", binAtelier:"Atelier binaural (Plus)", binError:"Binauraux — erreur",
  amb:"Ambiances", favList:"Mes favoris (liste)", favKeypad:"Favoris — clavier (ajout d'une fréquence)",
  favNext:"Favoris — ajouté à la séquence", favRecap:"Favoris — récapitulatif", favName:"Favoris — nommer",
  paywall:"Abonnement Auralis Plus", settings:"Réglages",
  shareIn:"Protocole reçu par lien ou QR", shareOut:"Partager un protocole"
};
function fmtDur(s){ s=Math.round(s||0); var h=Math.floor(s/3600),m=Math.floor((s%3600)/60),x=s%60;
  return h>0 ? (h+"h"+(m<10?"0":"")+m) : (m+":"+(x<10?"0":"")+x); }
function el(tag, cls, txt){ var e=document.createElement(tag); if(cls)e.className=cls; if(txt!=null)e.textContent=txt; return e; }
function table(headers, rows, empty){
  if(!rows.length) return el("p","empty",empty);
  var t=document.createElement("table");
  var thead=document.createElement("thead"), tr=document.createElement("tr");
  headers.forEach(function(h,i){ tr.appendChild(el("th", i>0?"num":null, h)); }); thead.appendChild(tr); t.appendChild(thead);
  var tbody=document.createElement("tbody");
  rows.forEach(function(r){ var row=document.createElement("tr");
    r.forEach(function(c,i){ row.appendChild(el("td", i>0?"num":null, String(c))); }); tbody.appendChild(row); });
  t.appendChild(tbody); return t;
}
var PLATS=[["android","Android"],["ios","iPhone"],["web","Web"]];
function dayKey(d){ return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
function dayLabel(k){ var d=new Date(k+"T12:00:00"); return d.toLocaleDateString("fr-CA",{day:"numeric",month:"short"}); }
function dailySection(data, t, title, note){
  var byDay={}, any=false, cutoff=new Date(); cutoff.setHours(0,0,0,0); cutoff.setDate(cutoff.getDate()-data.days+1);
  var derr=(data.daily||[]).filter(function(r){return r.error;})[0];
  (data.daily||[]).forEach(function(r){
    if(r.error||r.t!==t) return;
    var d=new Date(String(r.h).replace(" ","T")+"Z"); if(isNaN(d)||d<cutoff) return;
    var k=dayKey(d), row=byDay[k]=byDay[k]||{android:0,ios:0,web:0,autre:0};
    var p=r.plat||"autre"; row[p in row?p:"autre"]+=Number(r.n)||0; any=true;
  });
  var sec=el("section"); sec.appendChild(el("h2",null,title)); if(note) sec.appendChild(el("p","empty",note));
  if(derr){ sec.appendChild(el("p","err","Erreur : "+derr.error)); return sec; }
  var keys=Object.keys(byDay).sort().reverse();
  var tot={android:0,ios:0,web:0,autre:0};
  var rows=keys.map(function(k){ var r=byDay[k]; Object.keys(tot).forEach(function(p){tot[p]+=r[p];});
    return [dayLabel(k), r.android, r.ios, r.web, r.autre, r.android+r.ios+r.web+r.autre]; });
  if(rows.length>1) rows.push(["Total", tot.android, tot.ios, tot.web, tot.autre, tot.android+tot.ios+tot.web+tot.autre]);
  sec.appendChild(table(["Jour"].concat(PLATS.map(function(p){return p[1];}),["Autre","Total"]), any?rows:[], "Aucune donnée pour l'instant."));
  return sec;
}
function render(data){
  var out=document.getElementById("out"); out.innerHTML="";
  if(data.error){ out.appendChild(el("p","err","Erreur : "+data.error)); return; }
  out.appendChild(dailySection(data,"open","Ouvertures de l'app par jour",
    "Une ligne par lancement de l'app. Compté à partir de la version 1.0.3 (la version web compte déjà)."));
  out.appendChild(dailySection(data,"screen","Arrivées sur l'accueil ou l'abonnement, par jour",
    "Approximation en attendant la 1.0.3 : chaque lancement en compte une, mais un retour à l'accueil aussi. Réparti par appareil depuis le 14 octobre 2026."));

  var s1=el("section"); s1.appendChild(el("h2",null,"\u00c9crans les plus visit\u00e9s"));
  var screens=(data.screens||[]).map(function(r){ return [SCREEN_LABEL[r.name]||r.name||"(?)", r.n]; });
  s1.appendChild(table(["\u00c9cran","Vues"], screens, "Aucune donn\u00e9e pour l'instant.")); out.appendChild(s1);

  var byKind={}, endByKey={};
  (data.ends||[]).forEach(function(r){ endByKey[r.kind+"|"+r.id]=r; });
  (data.plays||[]).forEach(function(r){
    var key=r.kind+"|"+r.id, e=endByKey[key]||{};
    (byKind[r.kind]=byKind[r.kind]||[]).push({
      id:r.id, plays:r.n, ends:e.n||0, total:e.total_sec||0, avg:e.avg_sec||0 });
  });
  KIND_ORDER.forEach(function(k){
    var rows=(byKind[k]||[]).slice().sort(function(a,b){ return b.total-a.total || b.plays-a.plays; });
    var sec=el("section"); sec.appendChild(el("h2", null, KIND_LABEL[k]||k));
    sec.appendChild(table(["Nom","Lectures","\u00c9cout\u00e9 (total)","Moy./lecture"],
      rows.map(function(r){ return [r.id, r.plays, fmtDur(r.total), fmtDur(r.avg)]; }),
      "Aucune donn\u00e9e pour l'instant."));
    out.appendChild(sec);
  });
}
function load(days){
  document.querySelectorAll(".range button").forEach(function(b){ b.classList.toggle("on", b.dataset.r===String(days)); });
  document.getElementById("out").textContent="Chargement\u2026";
  fetch("/api/stats-data?range="+days).then(function(r){ return r.json(); }).then(render)
    .catch(function(e){ document.getElementById("out").innerHTML=""; document.getElementById("out").appendChild(el("p","err","Erreur : "+e)); });
}
document.querySelectorAll(".range button").forEach(function(b){ b.addEventListener("click", function(){ load(b.dataset.r); }); });
load(7);
</script></body></html>`;

/* ---- Musiques et pistes de geometrie servies depuis R2 ----
   Deplacees hors du depot le 2026-09-16 (297 Mo de .ogg/.m4a) : le Worker les
   sert desormais depuis le bucket R2 "auralis-assets" au lieu des fichiers
   statiques. Memes URLs qu'avant (aucun changement cote app), donc ce
   handler doit se comporter comme un vrai serveur de fichiers -- notamment
   repondre aux requetes Range, sans quoi le seek et le chargement progressif
   des pistes casseraient silencieusement dans <audio>. */
/* app-sounds/binaural/ (2026-10-11) : boucles de musique du mode Binauraux.
   L'app les charge par XHR pour Web Audio (boucle sans trou), donc depuis une
   autre origine dans l'app native (https://localhost) : d'ou l'en-tete CORS
   ci-dessous, sans lequel la musique resterait muette sur Android. */
const R2_PREFIXES = ["app-sounds/geometrie/", "app-sounds/meditation/", "app-sounds/binaural/"];

function parseRange(header) {
  if (!header) return undefined;
  const m = /bytes=(\d+)-(\d+)?/.exec(header);
  if (!m) return undefined;
  const offset = Number(m[1]);
  const end = m[2] === undefined ? undefined : Number(m[2]);
  return { offset, length: end === undefined ? undefined : end - offset + 1 };
}

async function handleAudioFromR2(request, env, key) {
  try {
    if (request.method === "HEAD") {
      const head = await env.AUDIO.head(key);
      if (head === null) return new Response("introuvable", { status: 404 });
      const headers = new Headers();
      head.writeHttpMetadata(headers);
      headers.set("etag", head.httpEtag);
      headers.set("accept-ranges", "bytes");
      headers.set("access-control-allow-origin", "*");
      headers.set("content-length", String(head.size));
      headers.set("cache-control", "public, max-age=31536000, immutable");
      return new Response(null, { status: 200, headers });
    }

    const range = parseRange(request.headers.get("range"));
    // Attention : passer `{range: undefined}` compte comme une demande de
    // plage pour le binding R2 (la simple presence de la cle suffit) --
    // verifie ici en testant sans Range, qui revenait a tort en 206 avec un
    // Content-Range couvrant le fichier entier. La cle n'est incluse que
    // lorsqu'une vraie plage a ete demandee.
    const getOptions = { onlyIf: request.headers };
    if (range) getOptions.range = range;
    const object = await env.AUDIO.get(key, getOptions);
    if (object === null) return new Response("introuvable", { status: 404 });

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("etag", object.httpEtag);
    headers.set("accept-ranges", "bytes");
    headers.set("access-control-allow-origin", "*");
    // Le nom de fichier encode deja le contenu (pistes figees une fois publiees) :
    // cache long cote navigateur et edge Cloudflare.
    headers.set("cache-control", "public, max-age=31536000, immutable");

    if (!("body" in object)) {
      // onlyIf a matche (304) : pas de corps a renvoyer.
      return new Response(null, { status: 304, headers });
    }
    if (range && object.range) {
      const end = object.range.offset + object.range.length - 1;
      headers.set("content-range", `bytes ${object.range.offset}-${end}/${object.size}`);
      return new Response(object.body, { status: 206, headers });
    }
    return new Response(object.body, { status: 200, headers });
  } catch (e) {
    return new Response("erreur de stockage", { status: 502 });
  }
}

// Partage de protocole (2026-11-07). Team ID Apple et identifiant de l'app :
// projet Xcode (DEVELOPMENT_TEAM) et capacitor.config.json. Empreinte Android :
// certificat de la cle de signature d'application de Google Play (Play Console >
// Signature d'appli), PAS la cle d'importation du .keystore local.
const AASA = JSON.stringify({
  applinks: {
    apps: [],
    details: [{
      appID: "QWGNHCRKL6.ca.auralis.app",
      appIDs: ["QWGNHCRKL6.ca.auralis.app"],
      paths: ["/p", "/p/*"],
      components: [{ "/": "/p" }, { "/": "/p/*" }],
    }],
  },
});
const ASSETLINKS = JSON.stringify([{
  relation: ["delegate_permission/common.handle_all_urls"],
  target: {
    namespace: "android_app",
    package_name: "ca.auralis.app",
    sha256_cert_fingerprints: ["29:76:7A:FA:95:CA:E5:98:05:6B:E0:B8:10:F4:61:94:70:FF:66:07:21:50:13:B8:FC:BE:04:15:99:B0:C2:8B"],
  },
}]);
const WELL_KNOWN_HEADERS = { "content-type": "application/json", "cache-control": "public, max-age=3600" };

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === "GET" || request.method === "HEAD") {
      const key = url.pathname.slice(1); // retire le "/" initial
      if (R2_PREFIXES.some((p) => key.startsWith(p))) {
        return handleAudioFromR2(request, env, key);
      }
    }

    // Liens universels du partage de protocole (aura-lis.ca/p, voir p.html) :
    // iOS et Android lisent ces fichiers pour ouvrir l'app directement. Servis
    // ici plutot que comme fichiers statiques : type JSON garanti, aucune
    // redirection, et pas de dossier commencant par un point a publier.
    if (url.pathname === "/.well-known/apple-app-site-association" || url.pathname === "/apple-app-site-association") {
      return new Response(AASA, { headers: WELL_KNOWN_HEADERS });
    }
    if (url.pathname === "/.well-known/assetlinks.json") {
      return new Response(ASSETLINKS, { headers: WELL_KNOWN_HEADERS });
    }

    // Page protegee /outil (mode d'emploi du studio audio, voir outil.js).
    const outil = await handleOutil(request, env);
    if (outil) return outil;

    // Communaute (questions-reponses) : API /api/forum/* et /communaute/admin (voir forum.js).
    const forum = await handleForum(request, env, ctx, checkAuth, unauthorized);
    if (forum) return forum;

    // Abonnement web : verrou de /app, connexion, Stripe (voir web-auth.js).
    const web = await handleWeb(request, env);
    if (web) return web;

    if (url.pathname === "/api/e") {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
      if (request.method === "POST") {
        const r = await handleEvents(request, env);
        const h = new Headers(r.headers);
        for (const [k, v] of Object.entries(CORS)) h.set(k, v);
        return new Response(r.body, { status: r.status, headers: h });
      }
      return new Response("method not allowed", { status: 405, headers: CORS });
    }

    if (url.pathname === "/stats") {
      if (!checkAuth(request, env)) return unauthorized();
      return new Response(STATS_HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    if (url.pathname === "/api/stats-data") {
      if (!checkAuth(request, env)) return unauthorized();
      return handleStatsData(request, env);
    }

    return env.ASSETS.fetch(request);
  },
};
