/**
 * Offre promotionnelle Apple « 7 jours gratuits de Plus » pour les abonnes
 * Premium (2026-11-30).
 *
 * Pourquoi un serveur : chez Apple, l'essai gratuit d'introduction n'est
 * donne qu'une fois par groupe d'abonnements. Un abonne Premium l'a deja
 * utilise ; pour lui offrir la semaine gratuite de Plus, l'app doit presenter
 * une offre promotionnelle SIGNEE avec la cle d'achat integre (.p8). La cle
 * ne doit jamais etre dans l'app : c'est ce point d'entree qui signe.
 *
 * Qui y a droit : une personne dont l'historique Apple (App Store Server API,
 * meme cle) contient un abonnement Premium et AUCUN abonnement Plus. Apple ne
 * limite pas le nombre d'utilisations d'une offre promotionnelle : sans cette
 * verification, on pourrait enchainer les semaines gratuites.
 *
 * Secret (npx wrangler secret put APPLE_IAP_KEY) : contenu du fichier .p8.
 * Variables (wrangler.jsonc) : APPLE_KEY_ID, APPLE_ISSUER_ID, APPLE_BUNDLE_ID.
 */

const PLUS_OFFERS = {
  "ca.auralis.app.plus.monthly": "plus_essai_abonnes",
  "ca.auralis.app.plus.annual": "plus_essai_abonnes_an",
};
const PREMIUM_IDS = ["ca.auralis.app.premium.monthly", "ca.auralis.app.premium.annual"];
const API_PROD = "https://api.storekit.itunes.apple.com";
const API_SANDBOX = "https://api.storekit-sandbox.itunes.apple.com";
const SEP = "⁣"; // separateur impose par Apple (INVISIBLE SEPARATOR)

const enc = new TextEncoder();

function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromB64url(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

let cachedKey = null;
let cachedPem = null;

async function importKey(pem) {
  if (cachedKey && cachedPem === pem) return cachedKey;
  const body = String(pem).replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  cachedKey = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  cachedPem = pem;
  return cachedKey;
}

/* WebCrypto rend r||s (64 octets) ; StoreKit attend une signature DER. */
export function rawToDer(raw) {
  const part = (b) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    b = b.slice(i);
    if (b[0] & 0x80) b = Uint8Array.of(0, ...b);
    return Uint8Array.of(0x02, b.length, ...b);
  };
  const r = part(raw.slice(0, 32));
  const s = part(raw.slice(32, 64));
  return Uint8Array.of(0x30, r.length + s.length, ...r, ...s);
}

async function sign(key, text) {
  return new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(text)));
}

/* Jeton de l'App Store Server API (ES256, 20 minutes). */
async function apiToken(env, key) {
  const iat = Math.floor(Date.now() / 1000);
  const head = b64url(enc.encode(JSON.stringify({ alg: "ES256", kid: env.APPLE_KEY_ID, typ: "JWT" })));
  const body = b64url(enc.encode(JSON.stringify({
    iss: env.APPLE_ISSUER_ID, iat, exp: iat + 1200, aud: "appstoreconnect-v1", bid: env.APPLE_BUNDLE_ID,
  })));
  return head + "." + body + "." + b64url(await sign(key, head + "." + body));
}

function jwsPayload(jws) {
  try { return JSON.parse(new TextDecoder().decode(fromB64url(String(jws).split(".")[1]))); }
  catch (e) { return null; }
}

/* Liste des productId de l'historique d'abonnements de cette personne.
   Production d'abord, puis sandbox (TestFlight et comptes de test).
   Renvoie null si Apple ne connait pas la transaction. */
export async function appleHistory(env, key, transactionId, fetchFn = fetch) {
  const tok = await apiToken(env, key);
  for (const base of [API_PROD, API_SANDBOX]) {
    const ids = [];
    let revision = "";
    let found = true;
    for (let page = 0; page < 10; page++) {
      const q = "?productType=AUTO_RENEWABLE" + (revision ? "&revision=" + encodeURIComponent(revision) : "");
      const r = await fetchFn(base + "/inApps/v2/history/" + encodeURIComponent(transactionId) + q, {
        headers: { Authorization: "Bearer " + tok },
      });
      if (r.status === 404) { found = false; break; }
      if (!r.ok) throw new Error("apple " + r.status);
      const d = await r.json();
      for (const t of d.signedTransactions || []) {
        const p = jwsPayload(t);
        if (p && p.productId) ids.push(p.productId);
      }
      if (!d.hasMore) break;
      revision = d.revision;
    }
    if (found) return ids;
  }
  return null;
}

/* POST /api/app/apple-offer  {productId, transactionId, appAccountToken?}
   -> {offerId, keyId, nonce, timestamp, signature} a passer a
   Product.PurchaseOption.promotionalOffer(...) dans AuralisStore.swift. */
export async function handleAppleOffer(request, env, { json, fetchFn = fetch } = {}) {
  if (!env.APPLE_IAP_KEY || !env.APPLE_KEY_ID || !env.APPLE_ISSUER_ID || !env.APPLE_BUNDLE_ID) {
    return json({ error: "indisponible" }, 503);
  }
  let body = null;
  try { body = await request.json(); } catch (e) {}
  const productId = body && body.productId;
  const transactionId = body && String(body.transactionId || "");
  const token = body && body.appAccountToken ? String(body.appAccountToken).toLowerCase() : "";
  const offerId = PLUS_OFFERS[productId];
  if (!offerId || !/^\d{1,20}$/.test(transactionId)) return json({ error: "bad" }, 400);
  if (token && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(token)) return json({ error: "bad" }, 400);

  const key = await importKey(env.APPLE_IAP_KEY);
  const ids = await appleHistory(env, key, transactionId, fetchFn);
  if (!ids) return json({ error: "unknown" }, 404);
  if (ids.some((id) => id in PLUS_OFFERS)) return json({ error: "used" }, 403);
  if (!ids.some((id) => PREMIUM_IDS.includes(id))) return json({ error: "notsubscriber" }, 403);

  const nonce = crypto.randomUUID().toLowerCase();
  const timestamp = Date.now();
  const payload = [env.APPLE_BUNDLE_ID, env.APPLE_KEY_ID, productId, offerId, token, nonce, timestamp].join(SEP);
  const signature = b64(rawToDer(await sign(key, payload)));
  return json({ offerId, keyId: env.APPLE_KEY_ID, nonce, timestamp, signature });
}
