/* AURALIS_WEB_OFFLINE_V1 (2026-12-14) -- Ecoute hors ligne de la version web
   (aura-lis.ca/app) pour les abonnes Auralis Plus.

   Enregistre par app.html (module OFF) seulement quand un abonne Plus web
   telecharge une categorie de musiques dans Reglages. Portee : /app.

   - /app-sounds/... : si la piste a ete telechargee (cache "auralis-offline-v1",
     rempli par la page), elle est servie depuis le cache, avec les plages
     (Range -> 206) que demandent <audio> et la recherche dans la piste.
     Sinon, la requete part sur le reseau comme avant.
   - /app (navigation) : reseau d abord ; la derniere page recue est gardee
     pour s ouvrir sans connexion. Une redirection (non connecte) n est
     jamais gardee.
   - /app-images/... : reseau d abord, copie gardee pour le hors ligne.
   Les fichiers audio ne sortent jamais du navigateur. */
var AUDIO = "auralis-offline-v1", SHELL = "auralis-shell-v1", IMG = "auralis-img-v1";
var AUDIO_ORIGIN = "https://aura-lis.ca";

self.addEventListener("install", function () { self.skipWaiting(); });
/* Des l activation, la page /app est gardee : elle s ouvre hors ligne meme si
   l abonne coupe la connexion juste apres son premier telechargement. */
self.addEventListener("activate", function (e) {
  e.waitUntil(Promise.all([self.clients.claim(), keepShell(fetch("/app", { credentials: "same-origin", redirect: "manual" })).catch(function () {})]));
});
function keepShell(p) {
  return p.then(function (res) {
    if (res.ok && res.type === "basic" && !res.redirected) {
      var copy = res.clone();
      return caches.open(SHELL).then(function (c) { return c.put("/app", copy); }).then(function () { return res; });
    }
    return res;
  });
}

self.addEventListener("fetch", function (e) {
  var r = e.request;
  if (r.method !== "GET") return;
  var u = new URL(r.url);
  if (/(^|\.)aura-lis\.ca$/.test(u.hostname) && u.pathname.indexOf("/app-sounds/") === 0) {
    e.respondWith(audio(r, u));
    return;
  }
  if (u.origin !== self.location.origin) return;
  if (r.mode === "navigate" && (u.pathname === "/app" || u.pathname === "/app.html")) {
    e.respondWith(shell(r));
    return;
  }
  if (u.pathname.indexOf("/app-images/") === 0) e.respondWith(image(r));
});

function audio(r, u) {
  return caches.open(AUDIO).then(function (c) {
    return c.match(AUDIO_ORIGIN + u.pathname);
  }).then(function (hit) {
    if (!hit) return fetch(r);
    var type = hit.headers.get("content-type") || "application/octet-stream";
    return hit.blob().then(function (blob) {
      var size = blob.size, range = r.headers.get("range");
      var m = range && /bytes=(\d*)-(\d*)/.exec(range);
      if (!m || (m[1] === "" && m[2] === "")) {
        return new Response(blob, { status: 200, headers: {
          "content-type": type, "content-length": String(size), "accept-ranges": "bytes" } });
      }
      var start, end;
      if (m[1] === "") { start = Math.max(0, size - Number(m[2])); end = size - 1; }
      else { start = Number(m[1]); end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1); }
      if (start >= size || start > end) {
        return new Response(null, { status: 416, headers: { "content-range": "bytes */" + size } });
      }
      return new Response(blob.slice(start, end + 1), { status: 206, headers: {
        "content-type": type, "content-length": String(end - start + 1),
        "content-range": "bytes " + start + "-" + end + "/" + size, "accept-ranges": "bytes" } });
    });
  }).catch(function () { return fetch(r); });
}

function shell(r) {
  return keepShell(fetch(r)).catch(function () {
    return caches.open(SHELL).then(function (c) { return c.match("/app"); })
      .then(function (hit) { return hit || Response.error(); });
  });
}

function image(r) {
  return fetch(r).then(function (res) {
    if (res.ok && res.type === "basic") {
      var copy = res.clone();
      caches.open(IMG).then(function (c) { return c.put(r, copy); }).catch(function () {});
    }
    return res;
  }).catch(function () {
    return caches.open(IMG).then(function (c) { return c.match(r); })
      .then(function (hit) { return hit || Response.error(); });
  });
}
