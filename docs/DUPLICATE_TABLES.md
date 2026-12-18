# Regrouper les tables en double

Dans l’onglet Tables, le panneau « Regrouper les tables en double » apparaît si plusieurs définitions ont le même nom après suppression du préfixe « Table », normalisation des accents, espaces et majuscules.

L’aperçu indique les noms et capacités concernés. Après confirmation explicite, une seule définition est conservée, celle ayant la plus grande capacité existante (la première en cas d’égalité). Les capacités ne sont pas additionnées. Les variantes connues Colossien/Colossiens et Philipien/Philippien partagent aussi la même identité. Les autres orthographes différentes ne sont pas rapprochées automatiquement.

Une seule écriture conditionnelle dans `event_settings.payload` conserve tous les autres réglages. Elle est limitée à l’événement sélectionné et à la version `updated_at` des réglages relue juste avant l’écriture, sous les droits Supabase du compte connecté. Le trigger existant met à jour cette version à chaque écriture. Le payload reste uniquement dans le corps de la requête et ne figure jamais dans le filtre URL, même pour une invitation contenant de grandes images. Une version absente bloque l’opération. Un conflit impose de recharger et de vérifier à nouveau. Aucune migration nécessaire.

Aucune fiche invité n’est créée, modifiée ou supprimée : les placements restent enregistrés sous leurs anciens libellés, mais le plan de table, ses compteurs, la recherche, les sélecteurs et la correspondance CSV utilisent désormais la même identité de table. Un import CSV peut ensuite normaliser les libellés des placements lors de sa confirmation habituelle. Les invités en double restent comptés et les capacités restent à vérifier.

Les tests unitaires couvrent conservation des réglages, idempotence, variantes, capacité, conflit et refus d’accès. Les tests navigateur isolés utilisent uniquement des données fictives et vérifient confirmation, anti-double-clic, placements et options de sélection après regroupement. L’écran privé hébergé nécessite un compte applicatif autorisé ; aucun compte de test ou bypass n’est documenté. Aucun essai sur les données réelles n’est effectué.
