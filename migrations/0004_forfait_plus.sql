-- Forfaits Auralis Plus sur le web (Plus 49,99 $, Plus Famille 59,99 $) -- voir web-auth.js.
-- Appliquer AVANT de pousser le code : npx wrangler d1 migrations apply auralis-web --remote

-- 1 = le tarif Stripe de l'abonnement est un tarif Plus (recopie par le webhook).
ALTER TABLE users ADD COLUMN plus INTEGER NOT NULL DEFAULT 0;
-- 1 = l'acces offert (comp_until) inclut Auralis Plus. Rempli a la main.
ALTER TABLE users ADD COLUMN comp_plus INTEGER NOT NULL DEFAULT 0;
