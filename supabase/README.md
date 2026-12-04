# Collecte commerciale Eventia

La migration `022_eventia_acquisition.sql` ajoute le stockage privé des prospects, des demandes et de leur historique. Elle est additive et ne doit pas être appliquée à la base de production avant validation explicite du propriétaire.

## Préparation d’un environnement de test

1. Vérifier le projet Supabase et son schéma avant toute application de migration.
2. Appliquer la migration uniquement à une base locale ou à un projet de prévisualisation isolé, après les migrations qui définissent `public.users` et `public.is_super_admin()`.
3. Vérifier qu’un visiteur anonyme peut appeler `submit_acquisition_request`, mais ne peut pas lire les tables `acquisition_leads`, `service_requests` ou `request_activities`.
4. Vérifier qu’un compte `super_admin` peut consulter et gérer les demandes dans `/admin/demandes` et qu’un autre rôle reçoit un refus serveur.

La route publique valide les champs et recalcule le tarif avant d’appeler la fonction SQL. La fonction refait les contrôles de quantité, fige le tarif à 40 cents USD par invitation et rend la soumission atomique et idempotente. Une même tentative ne crée qu’une demande ; un numéro international est limité à cinq demandes par heure. Les modifications administratives et leur historique sont également écrits dans une seule transaction. Les clés `service role` ne sont pas utilisées dans le navigateur.

Les demandes n’entraînent ni facturation ni création/publication automatique d’une invitation. L’état commercial, la production et le paiement sont distincts. La règle concernant l’acompte est rappelée dans l’administration ; aucun montant d’acompte n’est fixé et aucun verrou de l’éditeur n’est prétendu.

## Données locales, audio et tests

Le navigateur conserve pendant 24 heures uniquement une liste blanche de réponses non nominatives dans `sessionStorage`. Le nom, le téléphone, les noms à afficher, les textes libres et les fichiers ne sont pas sauvegardés localement. Les fichiers joints sont différés : aucun téléversement n’est simulé.

Les scripts de narration sont regroupés dans `src/lib/acquisition/narration.ts`. Aucun MP3 n’est fourni dans le dépôt ; le lecteur reste donc en mode texte. Lorsqu’un enregistrement sera disponible, renseigner son chemin local dans la configuration. Les pistes doivent rester préchargées à la demande et facultatives.

Exécuter les tests ciblés avec :

```sh
node --test tests/acquisition-pricing.test.mjs tests/acquisition-flow.test.mjs
```

Le projet Next.js 16 requiert Node.js 20.9 ou supérieur. La migration n’a pas été exécutée à distance.
