# Administration mobile, suppression et conservation des médias

## Activation

Cette version reste compatible avec le schéma 030. Appliquer **031_admin_lifecycle.sql** après 029 et 030, dans une transaction et après sauvegarde de la base. Le script ne supprime aucune donnée à son application. Sans 031, le bouton de suppression explique le prérequis et ne supprime rien ; le traitement périodique retourne `migration_031_required`. Le reste du site continue de fonctionner.

Le cron Production `/api/maintenance/media` est prévu chaque jour à 03:30 UTC. Il exige `CRON_SECRET` et `SUPABASE_SERVICE_ROLE_KEY` côté serveur. Aucune valeur de ces secrets n’est exposée au navigateur. Pas de nettoyage en Preview. **L’application de 031 autorise le prochain cron Production à nettoyer les anciennes invitations éligibles, y compris celles existant avant cette version.** Le contrôle de déploiement ne déclenche pas ce job sur les données réelles.

## Suppression manuelle

Commandes et préparations : sélection sur la page courante seulement, individuelle ou multiple (100 au maximum par requête), aperçu puis saisie de SUPPRIMER. La sélection est réinitialisée par changement de page/filtre/recherche. Deux périmètres explicitement distingués :

- fiche et suivi seulement ; autres comptes/listes/invitations conservés ;
- compte client explicitement lié et ses données, même après paiement : invitations/guests/RSVP, préparation et suivi, demandes liées, prospect sans autre demande, profil et compte Auth. Les comptes administrateur/staff et le compte de l’opérateur sont protégés. Aucun rapprochement par numéro de téléphone ou nom pour deviner un propriétaire. Un prospect sans lien de compte ne provoque pas la suppression d’un compte.

Une fonction SQL transactionnelle vérifie les droits super_admin et les identifiants. Si une dépendance bloque une suppression, la transaction est annulée et une erreur est affichée. Le schéma Supabase hébergé, dont les dépendances Auth, doit encore être essayé avec des comptes de test avant de supprimer un vrai client.

Les invitations publiées dont la date est passée sont inscrites dans `celebrated_events`, sans nom/contact/propriétaire, avant une suppression. Leur nombre reste consultable dans la vue d’ensemble. Les invités ne sont jamais effacés pendant les tests automatiques hébergés : les essais sont isolés.

## Archivage et médias

Une invitation représente une cérémonie dans l’outil d’envoi actuel. Le job considère uniquement les invitations publiées non bloquées (ou déjà archivées par lui), avec une date passée. Les brouillons, dates absentes, dates à venir et données explicitement multi-cérémonies ou contradictoires ne sont pas nettoyés automatiquement. Les invitations non ambiguës sont dépubliées et marquées dans le registre d’archives ; leurs lignes et leurs statistiques ne sont pas supprimées.

La suppression des médias commence après **la fin de la journée de la cérémonie + 72 heures**, au prochain passage quotidien (référence UTC utilisée par l’application actuelle). Les photos/audio intégrés dans le JSON/base64 sont vidés dans les champs connus de `events` et `event_settings`, y compris leurs copies dans payload, branding et ambiance. Les textes non médias restent conservés. Ajouter de nouveaux champs de médias nécessitera de maintenir la liste de clés dans la migration.

Les références Supabase Storage supprimées sont mises en file. Le worker ne supprime que des objets du même projet, avec un chemin validé et un propriétaire Storage correspondant au client d’origine ; une simple URL ne suffit jamais à autoriser l’effacement. Il vérifie qu’il ne reste aucune référence dans les invitations/configurations/profils/listes. Un fichier partagé ou dont la propriété ne peut pas être prouvée reste en attente (par exemple, un ancien téléversement effectué au nom d’un administrateur). Les fichiers de services externes ne sont pas supprimables chez leur prestataire par ce service ; leurs références dans les fiches sont retirées. Les liens Storage d’un autre projet sont marqués externes. Les reprises sont idempotentes ; un échec Storage laisse la tâche en attente. Les copies téléchargées, caches navigateur/offline et sauvegardes historiques ne sont pas effacées à distance par ce job.

**Limite volontaire :** des médias communs à plusieurs cérémonies dans une même ancienne invitation ne possèdent pas de rattachement fiable. Ils sont conservés plutôt que supprimés au risque de toucher une cérémonie à venir. Pour les traiter, il faut d’abord séparer ou renseigner ce rattachement. Les compteurs et retours du job distinguent les cas ambigus et les fichiers partagés/externes/échoués.

## CSV de placement

Dans le gestionnaire d’envoi, Tables → Importer les tables (CSV). Le modèle contient `id,nom,table`. Identifiant prioritaire ; sinon nom normalisé unique dans l’invitation choisie. Noms ambigus, divergences nom/ID et doublons de cible sont écartés ; les lignes reconnues restent applicables. Les tables manquantes sont proposées dans l’aperçu et créées uniquement sur accord explicite, avec la capacité nécessaire aux placements proposés. Une cellule table vide conserve l’affectation. Les dépassements de capacité sont signalés sans bloquer ; la capacité existante n’est pas changée. Les tables/guests sont relus avant l’exécution.

Seule la colonne `guests.table_number` est mise à jour, avec filtres invitation, ID et ancienne table. Aucun invité n’est créé ; téléphone, lien/token, groupe, statut et réponse restent inchangés. Les lignes sont enregistrées séquentiellement : une interruption peut donc laisser une partie des lignes modifiée ; le nombre est indiqué, la liste rechargée, et une nouvelle vérification est nécessaire. Ce n’est pas un import global atomique. Les autres éditeurs de tables existants ne partagent pas de verrou transactionnel : une concurrence simultanée reste à éviter.

## Vérifications

Tests locaux métier/API, SQL sur schéma complet, navigateur simulé avec données fictives pour les cartes mobiles, consentement et CSV. Aucune suppression réelle ni aucun cron destructif déclenché pendant la livraison. L’aperçu n’a pas de compte applicatif administrateur : les écrans privés ne peuvent pas être validés dans le navigateur hébergé sans connexion autorisée.
