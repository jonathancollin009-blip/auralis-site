/* Page /communaute (AURALIS_COMMUNAUTE_V1, 2026-12-19) -- questions-reponses.
   Lecture publique ; ecrire demande un compte gratuit (courriel + code).
   API : forum.js. Tout le texte des membres est insere avec textContent
   (jamais innerHTML) ; seuls les liens http(s) deviennent des <a>. */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var T = {
    fr: { ask: "Poser une question", search: "Rechercher une question…", login: "Se connecter pour écrire", logout: "Déconnexion",
      connected: "Connecté : ", notify: "Me prévenir par courriel des réponses", none: "Aucune question pour l'instant. Posez la première !",
      noresult: "Aucune question ne correspond à cette recherche.", more: "Voir plus", back: "‹ Toutes les questions",
      answers: function (n) { return n === 0 ? "Pas encore de réponse" : n === 1 ? "1 réponse" : n + " réponses"; },
      by: "par ", team: "Équipe Auralis", pinned: "Épinglée", reply: "Votre réponse", send: "Publier la réponse", sendQ: "Publier la question",
      del: "Supprimer", delQ: "Supprimer ce message ?", report: "Signaler", reportQ: "Pourquoi signalez-vous ce message ? (facultatif)", reported: "Merci, l'équipe va regarder.",
      loginToReply: "Connectez-vous pour répondre", title: "Votre question (titre)", body: "Détails", cancel: "Annuler",
      email: "Votre courriel", sendCode: "Recevoir un code", code: "Code reçu par courriel (6 chiffres)", verify: "Me connecter", codeSent: "Code envoyé à ",
      emailNote: "Votre courriel n'est jamais affiché. Il sert seulement à vous connecter et, si vous le voulez, à vous prévenir des réponses.",
      pseudoH: "Choisissez votre pseudo", pseudo: "Pseudo (affiché avec vos messages)", save: "Enregistrer", change: "changer",
      loginH: "Connexion", loginSub: "Gratuit, sans mot de passe : on vous envoie un code par courriel.",
      ago: { now: "à l'instant", m: "il y a {n} min", h: "il y a {n} h", d: "il y a {n} j" },
      err: { title: "Le titre doit faire entre 8 et 140 caractères.", body: "Le message est vide ou trop long (5000 caractères au plus).",
        links: "2 liens au plus par message.", wait: "Patientez quelques secondes avant de publier de nouveau.", limit: "Limite de messages atteinte pour aujourd'hui.",
        banned: "Votre compte ne peut plus publier.", name: "Pseudo : 3 à 24 caractères (lettres, chiffres, espaces, . _ - ').",
        reserved: "Ce pseudo est réservé.", taken: "Ce pseudo est déjà pris.", email: "Courriel invalide.", wait429: "Patientez une minute avant de redemander un code.",
        mail: "Le courriel n'a pas pu être envoyé. Réessayez.", bad: "Code incorrect.", expired: "Code expiré : demandez-en un nouveau.",
        tries: "Trop d'essais : demandez un nouveau code.", notfound: "Cette question n'existe plus.", net: "Connexion impossible. Réessayez.", server: "Erreur du serveur. Réessayez." } },
    en: { ask: "Ask a question", search: "Search questions…", login: "Sign in to post", logout: "Sign out",
      connected: "Signed in: ", notify: "Email me when someone answers", none: "No questions yet. Ask the first one!",
      noresult: "No question matches this search.", more: "Show more", back: "‹ All questions",
      answers: function (n) { return n === 0 ? "No answer yet" : n === 1 ? "1 answer" : n + " answers"; },
      by: "by ", team: "Auralis team", pinned: "Pinned", reply: "Your answer", send: "Post answer", sendQ: "Post question",
      del: "Delete", delQ: "Delete this message?", report: "Report", reportQ: "Why are you reporting this message? (optional)", reported: "Thank you, the team will take a look.",
      loginToReply: "Sign in to answer", title: "Your question (title)", body: "Details", cancel: "Cancel",
      email: "Your email", sendCode: "Get a code", code: "Code received by email (6 digits)", verify: "Sign in", codeSent: "Code sent to ",
      emailNote: "Your email is never shown. It is only used to sign you in and, if you wish, to tell you about answers.",
      pseudoH: "Choose your nickname", pseudo: "Nickname (shown with your messages)", save: "Save", change: "change",
      loginH: "Sign in", loginSub: "Free, no password: we email you a code.",
      ago: { now: "just now", m: "{n} min ago", h: "{n} h ago", d: "{n} d ago" },
      err: { title: "The title must be 8 to 140 characters.", body: "The message is empty or too long (5000 characters max).",
        links: "2 links at most per message.", wait: "Wait a few seconds before posting again.", limit: "Daily message limit reached.",
        banned: "Your account can no longer post.", name: "Nickname: 3 to 24 characters (letters, digits, spaces, . _ - ').",
        reserved: "This nickname is reserved.", taken: "This nickname is already taken.", email: "Invalid email.", wait429: "Wait a minute before asking for a new code.",
        mail: "The email could not be sent. Try again.", bad: "Wrong code.", expired: "Code expired: ask for a new one.",
        tries: "Too many attempts: ask for a new code.", notfound: "This question no longer exists.", net: "Cannot connect. Try again.", server: "Server error. Try again." } },
    es: { ask: "Hacer una pregunta", search: "Buscar una pregunta…", login: "Iniciar sesión para escribir", logout: "Cerrar sesión",
      connected: "Sesión: ", notify: "Avisarme por correo de las respuestas", none: "Todavía no hay preguntas. ¡Haga la primera!",
      noresult: "Ninguna pregunta coincide con esta búsqueda.", more: "Ver más", back: "‹ Todas las preguntas",
      answers: function (n) { return n === 0 ? "Sin respuesta todavía" : n === 1 ? "1 respuesta" : n + " respuestas"; },
      by: "por ", team: "Equipo Auralis", pinned: "Fijada", reply: "Su respuesta", send: "Publicar la respuesta", sendQ: "Publicar la pregunta",
      del: "Eliminar", delQ: "¿Eliminar este mensaje?", report: "Reportar", reportQ: "¿Por qué reporta este mensaje? (opcional)", reported: "Gracias, el equipo lo revisará.",
      loginToReply: "Inicie sesión para responder", title: "Su pregunta (título)", body: "Detalles", cancel: "Cancelar",
      email: "Su correo", sendCode: "Recibir un código", code: "Código recibido por correo (6 cifras)", verify: "Iniciar sesión", codeSent: "Código enviado a ",
      emailNote: "Su correo nunca se muestra. Solo sirve para iniciar sesión y, si lo desea, avisarle de las respuestas.",
      pseudoH: "Elija su seudónimo", pseudo: "Seudónimo (visible con sus mensajes)", save: "Guardar", change: "cambiar",
      loginH: "Iniciar sesión", loginSub: "Gratis, sin contraseña: le enviamos un código por correo.",
      ago: { now: "ahora mismo", m: "hace {n} min", h: "hace {n} h", d: "hace {n} d" },
      err: { title: "El título debe tener entre 8 y 140 caracteres.", body: "El mensaje está vacío o es demasiado largo (5000 caracteres máx.).",
        links: "2 enlaces como máximo por mensaje.", wait: "Espere unos segundos antes de publicar de nuevo.", limit: "Límite diario de mensajes alcanzado.",
        banned: "Su cuenta ya no puede publicar.", name: "Seudónimo: 3 a 24 caracteres (letras, cifras, espacios, . _ - ').",
        reserved: "Este seudónimo está reservado.", taken: "Este seudónimo ya está en uso.", email: "Correo no válido.", wait429: "Espere un minuto antes de pedir otro código.",
        mail: "No se pudo enviar el correo. Inténtelo de nuevo.", bad: "Código incorrecto.", expired: "Código caducado: pida uno nuevo.",
        tries: "Demasiados intentos: pida un código nuevo.", notfound: "Esta pregunta ya no existe.", net: "No se puede conectar. Inténtelo de nuevo.", server: "Error del servidor. Inténtelo de nuevo." } },
  };
  function L() { var l = document.documentElement.lang; return T[l] ? l : "fr"; }
  function t(k) { return T[L()][k]; }
  function errText(code) { var e = T[L()].err; return e[code] || e.server; }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }

  function api(method, path, body) {
    return fetch(path, { method: method, credentials: "same-origin",
      headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { d._status = r.status; return d; }); })
      .catch(function () { return { error: "net" }; });
  }

  /* Texte d'un membre -> noeuds ; les liens http(s) deviennent cliquables. */
  function richText(node, s) {
    var re = /\bhttps?:\/\/[^\s<>"']+/gi, i = 0, m;
    while ((m = re.exec(s))) {
      var u = m[0].replace(/[).,;:!?»]+$/, "");
      node.appendChild(document.createTextNode(s.slice(i, m.index)));
      var a = el("a", null, u); a.href = u; a.target = "_blank"; a.rel = "nofollow ugc noopener noreferrer";
      node.appendChild(a); i = m.index + u.length; re.lastIndex = i;
    }
    node.appendChild(document.createTextNode(s.slice(i)));
    return node;
  }
  function ago(sec) {
    var d = Math.max(0, Date.now() / 1000 - sec), a = T[L()].ago;
    if (d < 60) return a.now;
    if (d < 3600) return a.m.replace("{n}", Math.floor(d / 60));
    if (d < 86400) return a.h.replace("{n}", Math.floor(d / 3600));
    if (d < 30 * 86400) return a.d.replace("{n}", Math.floor(d / 86400));
    return new Date(sec * 1000).toLocaleDateString(L() === "fr" ? "fr-CA" : L(), { day: "numeric", month: "short", year: "numeric" });
  }
  function author(o) {
    var s = el("span", "who", o.name);
    if (o.staff) s.appendChild(el("span", "staff", t("team")));
    return s;
  }

  var me = { logged: false }, view = "list", topicId = null, page = 0, query = "", after = null;

  /* ---- Navigation ---- */
  function show(v) {
    view = v;
    ["listView", "topicView", "askView", "loginView", "profileView"].forEach(function (id) { $(id).classList.toggle("hide", id !== v + "View"); });
    $("tools").classList.toggle("hide", v !== "list");
    window.scrollTo({ top: 0 });
  }
  function go(id, push) {
    topicId = id;
    if (push !== false) history.pushState({ s: id }, "", id ? "/communaute?sujet=" + id : "/communaute");
    if (id) loadTopic(id); else { show("list"); loadList(true); }
  }
  window.addEventListener("popstate", function () { var id = new URLSearchParams(location.search).get("sujet"); go(id ? parseInt(id, 10) : null, false); });

  /* Ecrire demande d'etre connecte et d'avoir un pseudo ; apres, on revient a ce qu'on faisait. */
  function need(next) {
    if (!me.logged) { after = next; show("login"); resetLogin(); return false; }
    if (!me.name) { after = next; openProfile(); return false; }
    return true;
  }
  function resume() { var n = after; after = null; if (n) n(); else go(topicId, false); }

  /* ---- Bandeau du compte ---- */
  function renderMe() {
    var box = $("meBar"); box.innerHTML = "";
    if (!me.logged) {
      var b = el("button", "link", t("login")); b.type = "button"; b.onclick = function () { after = null; show("login"); resetLogin(); };
      box.appendChild(el("span", null, "")); box.appendChild(b); return;
    }
    var left = el("span"); left.appendChild(document.createTextNode(t("connected")));
    left.appendChild(el("b", null, me.name || me.email));
    if (me.name) { left.appendChild(document.createTextNode(" · ")); var c = el("button", "link", t("change")); c.type = "button"; c.onclick = openProfile; left.appendChild(c); }
    box.appendChild(left);
    var right = el("span");
    if (me.name) {
      var lab = el("label", "chk"), cb = el("input"); cb.type = "checkbox"; cb.checked = !!me.notify;
      cb.onchange = function () { api("POST", "/api/forum/profile", { name: me.name, notify: cb.checked, lang: L() }).then(function (r) { if (r.ok) me.notify = cb.checked; }); };
      lab.appendChild(cb); lab.appendChild(document.createTextNode(t("notify"))); right.appendChild(lab); right.appendChild(document.createTextNode("  "));
    }
    var lo = el("button", "link", t("logout")); lo.type = "button";
    lo.onclick = function () { api("POST", "/api/forum/logout").then(function () { loadMe(); }); };
    right.appendChild(lo); box.appendChild(right);
  }
  function loadMe() { return api("GET", "/api/forum/me").then(function (r) { me = r && r.logged ? r : { logged: false }; renderMe(); }); }

  /* ---- Liste ---- */
  function loadList(reset) {
    if (reset) { page = 0; $("topics").innerHTML = ""; }
    $("moreBtn").classList.add("hide");
    api("GET", "/api/forum/topics?page=" + page + (query ? "&q=" + encodeURIComponent(query) : "")).then(function (r) {
      if (r.error) { $("listEmpty").textContent = errText(r.error); $("listEmpty").classList.remove("hide"); return; }
      var ul = $("topics");
      (r.topics || []).forEach(function (o) {
        var li = el("li"), a = el("a"); a.href = "/communaute?sujet=" + o.id;
        a.onclick = function (e) { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); go(o.id); };
        a.appendChild(el("div", "t", o.title));
        a.appendChild(el("div", "x", o.excerpt));
        var m = el("div", "meta");
        if (o.pinned) m.appendChild(el("span", "pin", t("pinned")));
        m.appendChild(el("span", "count" + (o.replies ? "" : " zero"), t("answers")(o.replies)));
        var by = el("span"); by.appendChild(document.createTextNode(t("by"))); by.appendChild(author(o)); m.appendChild(by);
        m.appendChild(el("span", null, ago(o.last_at)));
        a.appendChild(m); li.appendChild(a); ul.appendChild(li);
      });
      var empty = !ul.children.length;
      $("listEmpty").textContent = query ? t("noresult") : t("none");
      $("listEmpty").classList.toggle("hide", !empty);
      $("moreBtn").classList.toggle("hide", !r.more);
    });
  }

  /* ---- Une question ---- */
  function postActions(kind, o) {
    var acts = el("div", "acts");
    if (o.mine) {
      var d = el("button", "link", t("del")); d.type = "button";
      d.onclick = function () { if (!confirm(t("delQ"))) return; api("POST", "/api/forum/delete", { kind: kind, id: o.id }).then(function () { kind === "topic" ? go(null) : loadTopic(topicId); }); };
      acts.appendChild(d);
    } else {
      var r = el("button", "link", t("report")); r.type = "button";
      r.onclick = function () {
        if (!need(function () { show("topic"); })) return;
        var why = prompt(t("reportQ"), ""); if (why === null) return;
        api("POST", "/api/forum/report", { kind: kind, id: o.id, reason: why }).then(function () { r.textContent = t("reported"); r.disabled = true; });
      };
      acts.appendChild(r);
    }
    return acts;
  }
  function loadTopic(id) {
    show("topic"); $("topicBox").innerHTML = ""; $("replyMsg").textContent = "";
    api("GET", "/api/forum/topic/" + id).then(function (r) {
      var box = $("topicBox");
      if (r.error) { box.appendChild(el("p", "empty", errText(r.error))); $("replyCard").classList.add("hide"); return; }
      var q = r.topic; document.title = q.title + " — Communauté Auralis";
      var card = el("div", "card q");
      card.appendChild(el("h1", "topic-title", q.title));
      var p = el("div", "post"), meta = el("div", "meta");
      meta.appendChild(author(q)); meta.appendChild(el("span", null, ago(q.created_at)));
      p.appendChild(meta); p.appendChild(richText(el("div", "body"), q.body)); p.appendChild(postActions("topic", q));
      card.appendChild(p); box.appendChild(card);
      var list = el("div", "card");
      list.appendChild(el("div", "nrep", t("answers")(r.replies.length)));
      r.replies.forEach(function (o) {
        var rp = el("div", "post"); rp.id = "r" + o.id;
        var mt = el("div", "meta"); mt.appendChild(author(o)); mt.appendChild(el("span", null, ago(o.created_at)));
        rp.appendChild(mt); rp.appendChild(richText(el("div", "body"), o.body)); rp.appendChild(postActions("reply", o));
        list.appendChild(rp);
      });
      box.appendChild(list);
      $("replyCard").classList.remove("hide");
      $("replyForm").classList.toggle("hide", !(me.logged && me.name));
      $("replyLogin").classList.toggle("hide", !!(me.logged && me.name));
    });
  }
  $("replyLogin").onclick = function () { need(function () { go(topicId, false); }); };
  $("replySend").onclick = function () {
    var b = this, body = $("replyBody").value.trim(); if (!body) return;
    b.disabled = true; $("replyMsg").textContent = "";
    api("POST", "/api/forum/topic/" + topicId + "/reply", { body: body }).then(function (r) {
      b.disabled = false;
      if (!r.ok) { $("replyMsg").textContent = errText(r.error); return; }
      $("replyBody").value = ""; loadTopic(topicId);
    });
  };

  /* ---- Poser une question ---- */
  function openAsk() { if (!need(openAsk)) return; $("askMsg").textContent = ""; show("ask"); $("askTitle").focus(); }
  $("askBtn").onclick = openAsk;
  $("askCancel").onclick = function () { go(null); };
  $("askSend").onclick = function () {
    var b = this, title = $("askTitle").value.trim(), body = $("askBody").value.trim();
    if (title.length < 8) { $("askMsg").textContent = errText("title"); return; }
    if (!body) { $("askMsg").textContent = errText("body"); return; }
    b.disabled = true; $("askMsg").textContent = "";
    api("POST", "/api/forum/topics", { title: title, body: body }).then(function (r) {
      b.disabled = false;
      if (!r.ok) { $("askMsg").textContent = errText(r.error); return; }
      $("askTitle").value = ""; $("askBody").value = ""; go(r.id);
    });
  };

  /* ---- Connexion (courriel -> code) ---- */
  var loginEmail = "";
  function resetLogin() { $("lgEmailBox").classList.remove("hide"); $("lgCodeBox").classList.add("hide"); $("lgMsg").textContent = ""; $("lgMsg").className = "msg"; }
  $("lgCancel").onclick = function () { after = null; go(topicId, false); };
  $("lgSend").onclick = function () {
    var b = this, e = $("lgEmail").value.trim(); if (!e) return;
    b.disabled = true; $("lgMsg").textContent = "";
    api("POST", "/api/auth/code", { email: e, lang: L() }).then(function (r) {
      b.disabled = false;
      if (!r.ok) { $("lgMsg").textContent = errText(r._status === 429 ? "wait429" : r.error); return; }
      loginEmail = e; $("lgEmailBox").classList.add("hide"); $("lgCodeBox").classList.remove("hide");
      $("lgMsg").className = "msg ok"; $("lgMsg").textContent = t("codeSent") + e; $("lgCode").value = ""; $("lgCode").focus();
    });
  };
  $("lgVerify").onclick = function () {
    var b = this, c = $("lgCode").value.replace(/\D/g, ""); if (c.length !== 6) return;
    b.disabled = true;
    api("POST", "/api/forum/login", { email: loginEmail, code: c }).then(function (r) {
      b.disabled = false;
      if (!r.ok) { $("lgMsg").className = "msg"; $("lgMsg").textContent = errText(r.error); return; }
      loadMe().then(function () { if (!me.name) openProfile(); else resume(); });
    });
  };
  $("lgOther").onclick = resetLogin;

  /* ---- Pseudo ---- */
  function openProfile() { $("pfName").value = me.name || ""; $("pfMsg").textContent = ""; show("profile"); $("pfName").focus(); }
  $("pfCancel").onclick = function () { after = null; go(topicId, false); };
  $("pfSave").onclick = function () {
    var b = this; b.disabled = true;
    api("POST", "/api/forum/profile", { name: $("pfName").value, notify: me.notify !== false, lang: L() }).then(function (r) {
      b.disabled = false;
      if (!r.ok) { $("pfMsg").textContent = errText(r.error); return; }
      loadMe().then(resume);
    });
  };

  /* ---- Recherche ---- */
  var qTimer = null;
  $("search").addEventListener("input", function () {
    clearTimeout(qTimer); var v = this.value.trim();
    qTimer = setTimeout(function () { query = v.length >= 2 ? v : ""; loadList(true); }, 350);
  });
  $("moreBtn").onclick = function () { page++; loadList(false); };

  /* Textes dynamiques : suivent le changement de langue du site. */
  function relabel() {
    $("askBtn").textContent = t("ask"); $("search").placeholder = t("search"); $("moreBtn").textContent = t("more");
    document.querySelectorAll("[data-t]").forEach(function (e) { e.textContent = t(e.getAttribute("data-t")); });
    document.querySelectorAll("[data-tph]").forEach(function (e) { e.placeholder = t(e.getAttribute("data-tph")); });
    renderMe();
  }
  new MutationObserver(function () { relabel(); if (view === "list") loadList(true); else if (view === "topic") loadTopic(topicId); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });

  relabel();
  loadMe().then(function () {
    var id = new URLSearchParams(location.search).get("sujet");
    go(id ? parseInt(id, 10) : null, false);
  });
})();
