# Collecte commerciale Eventia

## Correctifs de reprise de décembre 2026

Sur une base où `022_eventia_acquisition.sql`, `023_eventia_acquisition_updates.sql`
et les migrations d’invitations sont déjà installées, préparer dans cet ordre :

1. `024_admin_field_protection.sql` protège les rôles et les champs réservés à l’administration.
2. `025_request_deletion.sql` autorise la suppression de demandes par les super administrateurs via la RLS existante. L’historique est supprimé par cascade ; la fiche du prospect reste conservée.
3. `026_invitation_rsvp_safety.sql` conserve les effectifs RSVP lorsqu’ils ne sont pas précisés et refuse les RPC publics pour les invitations bloquées.

Le [lot SQL de production du 11 décembre 2026](releases/2026-12-11-production.sql) regroupe exactement ces trois migrations, dans cet ordre, entre `BEGIN` et `COMMIT`. Sur la base existante et avec les prérequis de son en-tête, il permet une application en une transaction depuis le SQL Editor. Sa préparation ne l’exécute pas à distance.

Ces migrations sont additives et réapplicables. Leur préparation ne les applique pas à la base distante. Tester d’abord sur une base isolée. Ne pas exécuter tout le dossier de migrations : il contient d’anciens scripts de reset et des numéros historiques dupliqués.

Les fichiers 024–026 ont été préparés selon la convention du dépôt, le CLI Supabase étant absent et son téléchargement indisponible dans l’environnement de travail.

Les tests SQL utilisent facultativement PostgreSQL WASM (PGlite), sans connexion distante : installer PGlite dans un environnement d’outils séparé, puis fournir son chemin de module par `PGLITE_MODULE`. Les tests explicitement ignorés sans cette variable ne constituent pas une validation SQL.

```sh
PGLITE_MODULE=/chemin/vers/node_modules/@electric-sql/pglite npm test
```

La validation avec le connecteur Supabase pendant la reprise n’a effectué que des lectures de métadonnées : politiques, colonnes, privilèges et signatures de fonctions.

---

## Conversions Meta

La migration `027_meta_conversions.sql` ajoute le consentement Meta, l’attribution des demandes et une file d’événements CAPI. Appliquer les migrations précédentes, puis la 027, avant de déployer le code qui l’appelle. Elle ne reconstitue pas rétroactivement les conversions des demandes déjà enregistrées.

Le navigateur ne charge le Pixel et n’envoie d’événements qu’après un consentement explicite. Le serveur stocke les actions dans la file et les transmet à Meta ; les réponses détaillées du formulaire ne sont pas envoyées. Le retrait du consentement invalide les événements en attente et efface les données d’attribution conservées.

Configurer uniquement côté serveur dans Vercel : `META_PIXEL_ID`, `META_ACCESS_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY` et `CRON_SECRET`. Ne jamais préfixer les trois secrets avec `NEXT_PUBLIC_`. Le cron `/api/meta/dispatch` est prévu une fois par jour à 08:00 UTC ; vérifier dans Vercel que le cron de production est actif et que `CRON_SECRET` est défini.

Exécuter `tests/meta-database.test.mjs` avec PGlite avant d’appliquer la migration. Après le déploiement, vérifier les événements de test dans Meta Events Manager avant d’activer les campagnes. La préparation du code ne constitue pas une application à la base distante.

---

## Tarifs des invitations

La migration `028_tiered_invitation_pricing.sql` fixe le tarif à 0,40 USD par invitation jusqu’à 150, puis à 0,30 USD pour chaque invitation supplémentaire (25 % de réduction à partir de la 151e). Elle conserve les versions et montants déjà enregistrés ; appliquer cette migration avant de déployer les nouveaux tarifs.

La migration `022_eventia_acquisition.sql` ajoute le stockage privé des prospects, des demandes et de leur historique. Elle est additive et ne doit pas être appliquée à la base de production avant validation explicite du propriétaire.

## Préparation d’un environnement de test

1. Vérifier le projet Supabase et son schéma avant toute application de migration.
2. Appliquer la migration uniquement à une base locale ou à un projet de prévisualisation isolé, après les migrations qui définissent `public.users` et `public.is_super_admin()`.
3. Vérifier qu’un visiteur anonyme peut appeler `submit_acquisition_request`, mais ne peut pas lire les tables `acquisition_leads`, `service_requests` ou `request_activities`.
4. Vérifier qu’un compte `super_admin` peut consulter et gérer les demandes dans `/admin/demandes` et qu’un autre rôle reçoit un refus serveur.

La route publique valide les champs et recalcule le tarif avant d’appeler la fonction SQL. La fonction refait les contrôles de quantité et rend la soumission atomique et idempotente. La migration 022 utilisait 40 cents USD ; la migration 023 a introduit un tarif historique de 30 cents. La migration 028 applique le tarif progressif de 40 cents jusqu’à 150 invitations puis 30 cents au-delà, sans réécrire les estimations enregistrées avec les anciennes versions. Une même tentative ne crée qu’une demande ; un numéro international est limité à cinq demandes par heure. Les modifications administratives et leur historique sont également écrits dans une seule transaction. Les clés `service role` ne sont pas utilisées dans le navigateur.

Les demandes n’entraînent ni facturation ni création/publication automatique d’une invitation. L’état commercial, la production et le paiement sont distincts. La règle concernant l’acompte est rappelée dans l’administration ; aucun montant d’acompte n’est fixé et aucun verrou de l’éditeur n’est prétendu.

## Données locales, audio et tests

Le navigateur conserve pendant 24 heures uniquement une liste blanche de réponses non nominatives dans `sessionStorage`. Le nom, le téléphone, les noms à afficher, les textes libres et les fichiers ne sont pas sauvegardés localement. Les fichiers joints sont différés : aucun téléversement n’est simulé.

Les scripts de narration sont regroupés dans `src/lib/acquisition/narration.ts`. Aucun MP3 n’est fourni dans le dépôt ; le lecteur reste donc en mode texte. Lorsqu’un enregistrement sera disponible, renseigner son chemin local dans la configuration. Les pistes doivent rester préchargées à la demande et facultatives.

Exécuter les tests ciblés avec :

```sh
node --test tests/acquisition-pricing.test.mjs tests/acquisition-flow.test.mjs
```

Le projet requiert Node.js 22.17 ou supérieur. Les migrations préparées pendant cette reprise n’ont pas été exécutées à distance.
