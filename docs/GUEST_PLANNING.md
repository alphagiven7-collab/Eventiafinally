# Évaluation mariage et liste gratuite

## Parcours

`/demande` conserve la collecte courte et l’estimation, puis propose trois cérémonies cumulables (coutumier, civil, religieux) avec dates indépendantes ou inconnues. Aucun choix de modèle n’est demandé. La recommandation dépend du délai d’envoi déclaré et de l’avancement de la liste, jamais de la seule distance du mariage. Le client garde trois choix : organiser gratuitement, préparer une première version, demander de l’aide.

La préparation recueille ensuite noms à afficher, lieu, adresse et heure par cérémonie ; texte, programme et précisions restent facultatifs. Les photos et choix graphiques restent à convenir avec l’équipe. Une demande n’est pas une commande acceptée.

`/ma-liste` permet de commencer sans compte, en mémoire : personnes / couples / familles, taille du foyer, groupe, téléphone facultatif, affectation à plusieurs cérémonies, filtres et affectation groupée, modification, suppression et export CSV. Une fiche représente un foyer et une invitation **prévue**, jamais facturée. Les participations par cérémonie se recoupent ; le total unique est calculé sur la liste principale. Les membres d’un foyer ayant des participations différentes doivent être inscrits sur des fiches séparées.

La sauvegarde demande un compte. Avant la redirection vers l’authentification, un consentement explicite conserve le brouillon dans **cet onglet**, pendant une heure. Aucune sauvegarde automatique des noms / téléphones dans le navigateur avant cette action. La sauvegarde serveur est explicite, avec avertissement des modifications non enregistrées. Lorsqu’une liste existe déjà, un brouillon temporaire ne la remplace jamais sans choix explicite. Un conflit entre fenêtres bloque la sauvegarde plutôt que d’écraser les données : exporter les modifications avant de recharger.

Le tableau de bord contient un accès à la liste. Le retour vers une estimation peut réutiliser le nombre de foyers et les dates, sans copier les noms / téléphones.

## Séparation des droits et données

- `guest_plans` est un espace privé et distinct de `events`, des invités publiés, des jetons RSVP, QR, paiements et API d’envoi. Aucun de ces droits n’est accordé par une liste gratuite.
- Une liste de préparation par compte dans cette version ; plafonds techniques : 1 000 foyers, 100 personnes par fiche, document de 1 Mio maximum. Ces plafonds ne constituent pas une offre payante.
- Lecture : propriétaire et super-administrateur uniquement, via RLS. Écriture directe révoquée, y compris pour le propriétaire ; RPC validée et versionnée avec propriétaire dérivé d’`auth.uid()`.
- Le serveur valide la même structure que le client ; PostgreSQL valide aussi dates, tailles, identifiants distincts et affectations existantes. Identifiant de propriétaire, droits d’envoi ou prix ne sont jamais acceptés dans le document.
- Une demande peut être liée grâce à sa clé aléatoire de soumission, seulement pendant 24 heures et si aucune autre liste ne l’a revendiquée. Cette capacité reste dans la session, jamais dans une URL. Le code public `EVT-…` n’autorise jamais une liaison.
- Une demande supprimée par l’administration détache la liste ; elle ne supprime pas les invités privés du compte. Supprimer le compte supprime sa liste.
- Une liste indépendante reste possible si la liaison a expiré. Elle n’apparaît pas comme liée à une demande dans l’administration.
- Le résumé administratif utilise les données agrégées, pas une copie des noms et téléphones des invités. Les réponses déclarées, le résumé enregistré et les notes internes sont distincts.

## Migration et activation — requis avant fusion

1. Utiliser une base Supabase de **test isolée** et sa configuration Preview, sans remplacer les valeurs Production et sans partager de clés dans une PR.
2. Après les migrations existantes, appliquer `supabase/migrations/029_guest_planning.sql`. Elle ajoute table, validations, RLS, RPC de sauvegarde et vue administrative ; elle peut être réappliquée. Les anciens événements, paiements et invitations ne sont pas modifiés.
3. Vérifier avec deux comptes de test que chacun ne peut lire/modifier que sa liste ; tester la liaison après l’évaluation et le conflit de version entre deux fenêtres.
4. Vérifier avec un super-administrateur les filtres portant sur **toutes** les demandes avant pagination : accompagnement, cérémonie, dates à préciser, envoi sous quatre semaines, relances dues ; tri par prochaine cérémonie. La recherche textuelle reste explicitement limitée à la page affichée.
5. Tester connexion / confirmation d’adresse mail dans le même onglet, reprise et export. Aucun compte de test ou bypass d’authentification n’est fourni par le dépôt.
6. Après validation et accord explicite seulement, appliquer la migration à la base cible avant de fusionner / déployer : les nouveaux écrans administratifs dépendent de la vue. Ne pas supprimer la table lors d’un retour à l’ancien code : elle peut contenir des listes clients.

Cette PR n’applique aucune migration distante, ne modifie aucune variable et ne déploie rien en Production.

## Vérifications reproductibles

- `npm run typecheck`, `npm run lint`, `npm run build`.
- `npm test` ; les suites SQL optionnelles utilisent PostgreSQL WASM (PGlite) local, sans base hébergée. Fournir le chemin de son module via `PGLITE_MODULE` si installé séparément.
- Pour le navigateur local : lancer `npm run dev`, puis `GUEST_PLANNING_BASE_URL=http://127.0.0.1:3000 node --test tests/guest-planning-browser.test.mjs`. Les tests refusent une URL distante et interceptent toutes les soumissions d’évaluation. Aucune fausse demande n’est enregistrée.
- Le Preview permet de vérifier publiquement `/ma-liste` en mémoire. Les sauvegardes avec compte et les écrans administratifs nécessitent la migration et les comptes de test précités ; leur disponibilité ne doit pas être déduite d’un build READY.
- Le clavier natif Safari/iPhone et Chrome/Android reste à essayer sur appareil, en particulier les sélecteurs de date et le retour de l’authentification.

## Simplification du parcours (révision de la PR)

- Le tableau de bord invités reste `/ma-liste`. Son encart de compte propose explicitement « Créer mon espace gratuit » ou « J’ai déjà un compte ». Les liens d’authentification conservent `redirect=/ma-liste`, y compris après confirmation d’email. La reprise temporaire est limitée au même onglet et à une heure ; la sauvegarde serveur doit être confirmée et son succès affiché, jamais supposé.
- L’écran principal montre seulement l’accès au compte, les totaux courts, l’ajout et la recherche. Les filtres famille/cérémonie, les dates, l’affectation groupée et l’export sont secondaires/repliés. Pendant l’ajout, seule la fiche apparaît pour éviter deux tâches simultanées.
- Les types « Une personne », « Un couple » et « Une famille » sont indépendants du groupe (par exemple « Famille de la mariée »). Le champ groupe suggère les groupes existants et accepte un libellé libre. Une personne compte pour 1, un couple pour 2 ; le nombre est demandé pour une famille. Les anciennes fiches sans `kind` restent lisibles (type déduit du nombre). La validation SQL de 029 accepte ce champ optionnel ; réappliquer la migration mise à jour sur toute base de test qui avait reçu sa version précédente.
- Le choix multiple des cérémonies précède les dates. Une seule date est présentée à la fois ; la réponse « Date pas encore fixée » est conservée comme valeur inconnue. La préparation d’invitation demande séparément le prénom de la mariée et du marié, avec aperçu et inversion d’ordre, puis les lieux/horaires d’une seule cérémonie à la fois. Les deux champs sont conservés dans le brief serveur et exclus des brouillons de navigateur ; `displayNames` est dérivé côté serveur pour compatibilité. Une ancienne saisie `displayNames` n’est pas arbitrairement découpée en deux prénoms.

## Révision : tables facultatives, suivi distinct et import contrôlé

### Interface et accès

Le bandeau de compte est remplacé par une ligne « Sauvegarder / Se connecter ». Suppression de « Avançons à votre rythme », « Gardez votre liste à portée de main », « Tout commence par un prénom », des formulations répétées « à votre rythme / quand vous le souhaitez » et de la carte principale des cérémonies. Téléphone et cases des cérémonies sont facultatifs dans « Plus d’options » de chaque invité ; choisir une nouvelle cérémonie l’ajoute à la préparation avec date inconnue. Les dates globales restent accessibles dans les options secondaires de la liste.

Deux vues : **Invités** et **Tables**. Chaque cérémonie dispose d’un placement désactivé par défaut. Activer le placement permet de créer des tables nommées (capacité facultative), de changer la table d’un invité et de voir « Sans table ». Désactiver masque les tables sans les supprimer ; supprimer une table conserve les invités. Une même fiche couple/famille reste ensemble à une table : pour séparer ses membres, créer des fiches distinctes. Les dépassements de capacité sont affichés pendant la préparation et refusés à l’import.

Même compte, outils distincts. Inscription/connexion depuis l’accueil : destinations existantes inchangées. Depuis la liste : les pages existantes conservent le retour `/ma-liste`. Le tableau de bord existant possède un accès « Liste gratuite » dans sa navigation ; ses invités ne sont ni copiés ni déplacés en ouvrant cet accès. La page d’envoi existante n’est pas remplacée. Une liste gratuite ne donne aucun droit supplémentaire d’envoi ; les limites d’essai déjà existantes ne sont pas modifiées.

### Migrations à appliquer dans l’ordre

Après les migrations existantes : **029 puis 030_guest_planning_tables_import.sql**. La migration 030 remplace la validation du document pour accepter le placement facultatif, ajoute le suivi administratif, l’historique et les correspondances d’import. Elle est réapplicable. Ne pas rejouer 029 après 030 seule : rejouer ensuite 030 pour rétablir la validation étendue.

### Administration

Rubrique `/admin/preparations` réservée aux super-administrateurs : listes enregistrées, recherche globale nom/email/téléphone, filtres d’accompagnement, dates inconnues, demandes d’aide, relances dues. Détail : Résumé, Invités (données privées), Cérémonies et tables, Suivi, Import vers invitation. Responsable, note interne et prochaine relance sont distincts des réponses client. Les actions sont historisées.

« Créer une commande à partir de cette préparation » demande la confirmation de la demande de contact du client et ses coordonnées. Cette action rattache ou crée un dossier commercial **en discussion**, sans paiement ni activation de droits. Une préparation liée reste traçable ; elle est exclue de la liste des commandes/demandes tant que cette confirmation commerciale n’a pas eu lieu, sauf si la demande est déjà acceptée ou comporte un paiement enregistré : les commandes existantes restent visibles. Une évaluation anonyme sans liste enregistrée reste consultable dans les demandes existantes.

L’acceptation et le paiement continuent d’être enregistrés dans le suivi commercial existant, et les droits de l’invitation dans l’administration existante des mariages. L’import ne change **jamais** ces statuts ou plafonds lui-même.

### Import vers l’interface d’envoi

- Un super-administrateur choisit une cérémonie et une invitation cible du **même propriétaire**. Commande acceptée, acompte ou solde reçu, invitation débloquée au-delà du forfait d’essai et non bloquée sont vérifiés côté base, pas seulement dans l’interface.
- Une invitation cible par cérémonie ; une cérémonie déjà importée ne peut être remappée silencieusement. Les autres cérémonies sont importées vers leurs propres invitations. Les totaux financiers ne sont pas multipliés automatiquement : valider le devis séparément.
- Aperçu obligatoire dans l’interface : nouveaux invités, personnes, tables, déjà transférés, limite de l’événement. Confirmation explicite puis transaction atomique. La version de la préparation, la capacité autorisée et les collisions de tables sont revérifiées au moment de l’écriture.
- Seuls les invités conviés à la cérémonie sont importés. Les tables ne le sont que si le placement est activé. Une table sans capacité reçoit le nombre de places de cet import ; le récapitulatif l’annonce. Le nom, le téléphone, le groupe, le nombre de personnes et la table sont copiés ; les liens personnels sont créés uniquement pour les invités nouvellement importés dans l’événement autorisé.
- Les invités existants ne sont pas écrasés. Même nom qu’une fiche existante non issue de cet import : arrêt pour vérification, sans fusion automatique. Même table avec capacité incompatible ou capacité dépassée : arrêt, aucune écriture partielle.
- Chaque fiche source est suivie par identifiant stable ; répéter l’import ajoute seulement les nouvelles fiches. Une fiche importée puis supprimée côté envoi n’est pas recréée silencieusement. Les modifications faites côté envoi restent intactes. Renommer/supprimer une fiche de préparation ne modifie pas la cible. Aucune synchronisation automatique.
- La préparation est conservée. Les journaux enregistrent acteur, date, cérémonie, invitation, version et quantités ; pas de copie des téléphones dans le journal d’import.

### Validation requise avant Production

Les tests SQL locaux couvrent validation, droits, création de commande sans paiement, aperçu sans écriture, import répété, suppression côté cible, conservation des modifications, collisions et rollback. Les API sont testées sans compte hébergé. Les parcours authentifiés de sauvegarde, suivi et import sur Supabase doivent encore être essayés sur base de test avec deux comptes clients et un super-administrateur, avant accord de mise en Production.

## Révision : liste d’abord, prix à la demande WhatsApp

Les trois questions ne débouchent plus sur le prix : elles passent directement au choix des cérémonies, puis aux dates et à l’écran « Préparons votre liste d’invités ». Cet écran explique en un message concret comment ajouter les proches, les classer et, si nécessaire, les répartir par cérémonie/table. Deux choix seulement : créer la liste gratuitement ou demander l’accompagnement WhatsApp. Le bouton concurrent « Je préfère préparer mes invitations » et la carte répétitive « Votre liste d’abord » sont retirés.

L’estimation reste calculée et enregistrée pour le suivi, mais elle n’est affichée au client qu’après le choix explicite WhatsApp. Il peut alors consulter le montant indicatif puis ouvrir WhatsApp, revenir ou choisir la liste gratuite. La date inconnue a une action distincte encadrée. La question de cérémonie ne reste pas affichée pendant les dates ; seul le nom de la cérémonie sert de contexte à « Quelle date avez-vous prévue ? ». Les anciens brouillons à l’étape de prix reprennent sur les cérémonies, sans dévoiler automatiquement le prix.

Le chargement d’une liste connectée distingue maintenant la table/fonction absente (code de configuration) des autres échecs ; un échec n’est jamais transformé en réponse « liste vide ». En cas d’échec, un choix explicite permet de commencer une liste **temporaire** en mémoire à partir du brouillon disponible : sauvegarde serveur désactivée, avertissement permanent et export accessible. Aucune liste enregistrée n’est remplacée. Cette alternative ne répare pas une migration manquante et n’autorise pas à annoncer une sauvegarde en ligne fonctionnelle. Appliquer et valider 029 puis 030 reste requis pour la sauvegarde hébergée.

Le test navigateur isolé `guest-planning-recovery.test.mjs` simule un compte connecté et deux échecs API (configuration absente et autre panne) sans utiliser de vrai compte. Il vérifie l’absence de fausse liste vide, le choix explicite du mode temporaire, l’édition possible, l’export et zéro écriture serveur. Exécution optionnelle avec `ESBUILD_MODULE` pointant vers une installation locale d’esbuild ; aucun package supplémentaire n’est ajouté au projet. Ce test ne démontre pas que la base de l’aperçu a reçu les migrations.

## Création directe des tables

La case d’activation est supprimée. « Créer une table » est accessible directement ; seule la validation de la première table active le placement. Ouvrir puis annuler le formulaire ne modifie rien. « Désactiver le placement » reste dans les options secondaires et conserve tables et affectations ; « Réactiver le placement » les restitue sans imposer une nouvelle table. Ajouter une table à une répartition désactivée la réactive. Cette modification ne nécessite aucune migration supplémentaire au-delà de 029 et 030.

## Révision commerciale et visuelle

La conclusion de l’évaluation dépend de l’avancement déclaré de la liste (prête, partielle, non commencée, inconnu), en ignorant les réponses passées. **Voir mon estimation et commander** est l’action principale pour tous les profils ; organiser/compléter la liste reste une alternative. Une liste complète ou un compte ne sont pas requis pour demander la commande. Le délai d’envoi adapte le contexte, sans fausse urgence, commande acceptée ou paiement déduit d’un clic. Le prix apparaît après ce choix explicite ; le message WhatsApp client contient référence, quantité/base, estimation indicative, cérémonies/dates et état déclaré de la liste, jamais les noms/numéros des invités.

Un lien compact « Commander mes invitations » reste disponible dans le gestionnaire. Si la liste est modifiée, son ouverture demande l’accord pour conserver un brouillon dans cet onglet pendant une heure ; un échec de stockage bloque le départ et demande un export. L’utilisateur peut annuler et continuer sa liste. Aucun transfert automatique vers le système d’envoi.

Administration : la collection affiche client, quantité, estimation, état commercial, délai d’envoi, prochaine action courte et accès au dossier. Les filtres sont secondaires, les longs conseils et suppressions ne sont plus répétés par ligne. Le dossier montre estimation et contact avant trois sections Projet / Invités et tables / Suivi ; historique, conditions, détails techniques et import sont secondaires. Les préparations présentent aussi trois sections, leur estimation enregistrée ou une simulation clairement identifiée. La simulation ne devient pas un devis enregistré.

Le composant de contact produit des **brouillons** depuis les montants réellement enregistrés (pas le tarif actuel), la quantité/base de tranche, les cérémonies et le délai. Contact ou relance modifiables ; mention d’une proposition envoyée seulement après confirmation explicite de l’opérateur. Sans montant/quantité, demander la donnée manquante, jamais inventer un prix. Rien n’est envoyé automatiquement et l’ouverture WhatsApp ne change aucun statut. Une estimation ne vaut pas devis accepté ni paiement.

Repères visuels : illustration vectorielle de liste et personnes limitée à l’état vide ; petites icônes personne/couple/famille, groupes colorés avec nom lisible, étiquettes de cérémonies et icône de table. Pas d’animation ni de grandes images répétées ; les noms et les actions restent prioritaires. Aucune migration supplémentaire requise pour ces changements.
