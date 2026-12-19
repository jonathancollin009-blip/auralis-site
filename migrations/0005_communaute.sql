-- Communaute aura-lis.ca/communaute : questions-reponses entre membres (2026-12-19).
-- Voir forum.js. Appliquer : npx wrangler d1 migrations apply auralis-web --remote
--
-- Tout le monde lit ; ecrire demande un compte gratuit (courriel + code a 6
-- chiffres, le meme envoi que /connexion). Les connexions au forum vivent dans
-- forum_sessions, PAS dans sessions : elles ne comptent jamais dans la limite
-- d'appareils de l'abonnement et n'ouvrent jamais /app.
-- Le courriel n'est jamais affiche : seul le pseudo est public.

CREATE TABLE forum_members (
  email      TEXT PRIMARY KEY,
  name       TEXT NOT NULL,             -- pseudo affiche
  name_key   TEXT NOT NULL UNIQUE,      -- pseudo en minuscules sans accents (unicite)
  lang       TEXT NOT NULL DEFAULT 'fr',-- langue des courriels de notification
  notify     INTEGER NOT NULL DEFAULT 1,-- 1 = courriel quand on repond a ma question
  staff      INTEGER NOT NULL DEFAULT 0,-- 1 = badge « Equipe Auralis »
  banned     INTEGER NOT NULL DEFAULT 0,-- 1 = ne peut plus ecrire
  created_at INTEGER NOT NULL
);

CREATE TABLE forum_sessions (
  token_hash TEXT PRIMARY KEY,
  email      TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen  INTEGER NOT NULL
);
CREATE INDEX forum_sessions_email ON forum_sessions(email);

CREATE TABLE forum_topics (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  email       TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  last_at     INTEGER NOT NULL,           -- derniere activite (tri de la liste)
  replies     INTEGER NOT NULL DEFAULT 0, -- reponses visibles
  hidden      INTEGER NOT NULL DEFAULT 0, -- 0 visible, 1 retire par l'equipe, 2 supprime par l'auteur
  pinned      INTEGER NOT NULL DEFAULT 0,
  notified_at INTEGER                     -- dernier courriel envoye a l'auteur
);
CREATE INDEX forum_topics_list ON forum_topics(hidden, pinned, last_at);
CREATE INDEX forum_topics_email ON forum_topics(email, created_at);

CREATE TABLE forum_replies (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id   INTEGER NOT NULL,
  email      TEXT NOT NULL,
  body       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  hidden     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX forum_replies_topic ON forum_replies(topic_id, created_at);
CREATE INDEX forum_replies_email ON forum_replies(email, created_at);

CREATE TABLE forum_reports (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT NOT NULL,               -- 'topic' ou 'reply'
  target     INTEGER NOT NULL,
  email      TEXT NOT NULL,               -- qui signale
  reason     TEXT,
  created_at INTEGER NOT NULL,
  done       INTEGER NOT NULL DEFAULT 0,
  UNIQUE (kind, target, email)
);
