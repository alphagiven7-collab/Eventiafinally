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
