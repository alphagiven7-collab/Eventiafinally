# Revue mobile — gestionnaire des invités et administration

## Objectif
Réduire les fonctions exposées simultanément sans retirer les fonctions existantes ni modifier les droits, données, prix, envois ou imports métier.

## Constats et corrections

| Zone examinée | Problème constaté dans le code / essais | Correction |
|---|---|---|
| Gestionnaire d’invités | Six onglets + formulaires + outils secondaires empilés dans Invités | Quatre entrées stables : Invités, Tables, Envois, Plus |
| Liste | Coordonnées, classement, boissons, QR, partage et édition visibles sur chaque fiche | Nom, nombre de personnes, table et statut d’abord ; détails/actions à la demande |
| Ajout / import d’invités | Formulaires agrandissant la liste, proximité avec l’import des tables | Dialogues dédiés avec retour, focus natif et fermeture Échap ; liste non modifiée lors de l’annulation |
| Import des tables | Sélecteur natif ressemblant à du texte, mélangé à l’ajout d’invités | Dans Tables uniquement, véritable bouton Choisir mon CSV de tables ; modèle, aperçu, confirmation conservés |
| Sélection | Plusieurs outils globaux avant même une sélection | Actions groupées contextuelles après sélection ; partage groupé réservé à Envois |
| Filtres | Statut, groupe et côtés familiaux toujours visibles | Recherche visible ; filtres repliés avec indication actifs et remise à zéro |
| Navigation entre mariages | Contexte peu visible ; pas de sélecteur dans cette page | Invitation clairement affichée, sélecteur et isolation des fiches affichées par invitation ; imports temporaires réinitialisés lors du changement |
| Outils ponctuels | PDF, doublons, boissons et statistiques rivalisant avec les invités | Dans Plus, un outil à la fois, retour toujours au-dessus du contenu |
| Comptes / Mariages / Statistiques | Tableaux 720–880px nécessitant une navigation horizontale | Cartes mobiles paginées par 10 ; tableaux conservés sur bureau |
| Détail d’une préparation | Tableau de contacts privé et aperçu d’import trop larges | Cartes mobiles avec coordonnées secondaires ; aucune extension des permissions |
| Vue d’ensemble | Colonnes minimales de 320px débordant sur petit téléphone | Grilles flexibles et indicateurs compacts |
| Navigation admin | Accès dépendant d’un menu latéral sur téléphone | Sélecteur de rubrique mobile ; navigation bureau existante conservée |
| Messages de demande | Répartition libellé/valeur trop rigide | Champs adaptables à une colonne sur petit écran |
| Statistiques commerciales | « Envoyées » basé en réalité sur le nombre de lignes guests | Libellé corrigé en « créées » sans prétendre connaître la livraison WhatsApp |

## Non modifié
- Schéma Supabase, tâches de nettoyage, suppressions de comptes/médias et règles tarifaires.
- Droits d’envoi, import contrôlé des préparations, création des liens, réponses RSVP et destinataires WhatsApp.
- Le choix d’un CSV produit toujours un aperçu, sans écriture avant confirmation.
- L’import des tables garde ses limites existantes : écritures séquentielles et homonymes écartés. Depuis la simplification suivante, les tables manquantes peuvent être créées sur confirmation explicite, les lignes reconnues restent applicables et les dépassements de capacité sont des avertissements.

## Vérifications et limites
Essais locaux avec données fictives sur téléphone et bureau : séparation des tâches, ajout/import en dialogue, sélection, filtres, liens historiques tool=import et tab=rsvps, changement d’invitation, pagination et affichage sans débordement horizontal sur les pages examinées. Contrôle du CSV tables conservant strictement sa colonne cible.

Les pages sont protégées par la connexion applicative et le rôle administrateur : sans compte de test documenté, l’aperçu hébergé ne permet pas de vérifier les données réelles. Les essais locaux ne remplacent pas les claviers natifs iOS/Android ni l’utilisation par un compte autorisé hébergé.

## Améliorations ultérieures recommandées (non implémentées ici)
- Introduire une vraie mesure d’envoi/livraison si un prestataire d’envoi la fournit ; ouvrir WhatsApp ne prouve pas l’envoi.
- Faire évoluer la recherche et la pagination côté serveur des grands écrans Comptes/Mariages/Statistiques ; cette version conserve leurs chargements existants.
- Unifier la confirmation et l’historique des actions administratives sensibles, sans accroître les droits ni supprimer des protections.
- Faire un essai utilisateur avec 5 tâches : trouver un client, importer des invités, changer uniquement les tables, préparer un envoi et reprendre une demande. Mesurer temps et erreurs avant de rajouter des fonctions.
