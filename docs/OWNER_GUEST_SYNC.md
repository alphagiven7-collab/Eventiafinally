# Accès et synchronisation de la liste préparée vers l’envoi

## Activation
Après sauvegarde, appliquer **032_owner_guest_sync.sql** après 029–031. Le script ne transfère ni ne supprime aucun invité ; il ajoute une fonction protégée et une politique RLS restrictive.

Sans 032 : navigation filtrée et page d’envoi gardée côté serveur, mais la synchronisation explique que la migration manque et ne transfère rien. Le blocage SQL des accès directs à `guests` pour les propriétaires gratuits/bloqués nécessite bien 032.

## Navigation
La navigation mobile du compte est partagée entre tableau de bord et /ma-liste. Déconnecté : pas de barre de compte ; connecté : Mariages / Ma liste / Profil, plus Envoi uniquement si au moins une invitation est débloquée (guest_limit > 3) et non bloquée. Les administrateurs conservent leur accès. Le rôle administrateur n’est plus affiché comme action à un organisateur ordinaire.

L’inscription et la destination de connexion générale ne changent pas. L’outil /ma-liste reste utilisable avant inscription, avec compte nécessaire pour sauvegarder. Les droits d’envoi ne sont pas accordés par la création du compte ou par l’inscription à la liste.

La page /dashboard/invites vérifie aussi les droits côté serveur et ne propose côté client que les invitations autorisées. Les anciens invités des invitations d’essai/bloquées ne sont pas supprimés, mais leur gestion est masquée et leur accès direct est restreint par RLS après 032. Les fonctions RSVP et check-in existantes (SECURITY DEFINER) ne sont pas changées. Les politiques existantes limitant les lignes continuent de s’appliquer ; la politique restrictive ne donne pas d’accès supplémentaire.

## Bouton et étapes
Dans Ma liste, un propriétaire ayant une invitation débloquée voit « Synchroniser mes invités ».
1. Enregistrer le brouillon : la synchronisation porte sur une version sauvegardée.
2. Choisir la cérémonie et l’invitation cible du même compte.
3. Vérifier l’aperçu (nouveaux invités, déjà transférés, invités existants à rattacher, tables éventuelles).
4. Confirmer ; le serveur revérifie version, propriétaire, blocage, limite et conflits. Une empreinte de l’aperçu doit correspondre : si la destination a changé, une nouvelle vérification est demandée.

Aucune ancienne demande CRM acceptée/payée n’est exigée pour le propriétaire : le déblocage de la limite par l’admin est l’autorisation. L’import administratif historique conserve ses contrôles plus stricts ; les deux utilisent les mêmes mappings afin de ne pas créer de doublons.

## Sens et préservation
**Liste préparée → liste d’envoi uniquement**, sans synchronisation automatique.
- Nouveaux invités affectés à la cérémonie : ajoutés avec un lien/token personnel.
- Invité au nom exact normalisé (casse/espaces aux extrémités) unique déjà présent : aperçu de rattachement puis mapping seulement, sans remplacer sa fiche ni ses réponses.
- Homonymes ou rattachement ambigu : arrêt, pas d’association au hasard.
- Déjà transférés : ignorés pour conserver les modifications dans l’envoi, liens et réponses. Modifier ensuite un nom/téléphone/table dans la liste préparée ne remplace pas une fiche déjà transférée.
- Une fiche supprimée côté envoi n’est pas recréée silencieusement par un nouveau clic.
- Aucune suppression, aucun écrasement et aucun retour de données vers la préparation.

C’est donc une **synchronisation d’ajout/rattachement contrôlée**, pas un miroir qui écrase les deux listes. Les changements de placement ultérieurs peuvent être faits dans Tables ou par son CSV dédié.

Chaque cérémonie est liée à une seule invitation cible, et une cible à une seule cérémonie de préparation. Les invités sans affectation de cérémonie ne sont pas transférés. Les tables en conflit ou sans capacité suffisante doivent être corrigées avant confirmation ; la limite d’invitations débloquée est toujours contrôlée. La transaction SQL empêche les ajouts partiels de ce transfert.

## Validation
Tests SQL sous rôles anon/propriétaire/autre compte/admin, blocage et essai, ajout/rattachement, répétition, version obsolète, conservation des tokens/réponses et absence de suppression source. API vérifie origine/authentification/payload strict sans accepter d’owner fourni. UI vérifie le bouton, aperçu/confirmation, sauvegarde obligatoire et barre selon droits. Aucun compte réel modifié pendant les essais. Aucun compte applicatif de test/bypass documenté pour vérifier les écrans privés dans l’aperçu hébergé.
