# Du bilan de préparation à l’intérêt pour la planification

Cette amélioration prolonge la checklist de `/demande`. Le contact initial, les sept questions, l’estimation des invitations et les cinq repères restent dans leur parcours existant.

## Parcours ajouté

1. Jusqu’à trois priorités expliquées : la réponse concernée, son utilité et une première action concrète. La préoccupation exprimée classe une priorité existante ; elle ne crée pas un problème absent des réponses.
2. Un bouton ouvre l’aperçu gratuit du plan de préparation : deux à trois tâches concrètes par priorité, sans dates, responsables ni réservations inventés.
3. Le prospect peut demander à être informé de la future offre de planification. Le contenu, les conditions et le prix restent explicitement à définir.
4. Le choix « Continuer ma demande d’invitation » enregistre un intérêt négatif explicite puis termine l’évaluation. Ne faire aucun choix laisse la réponse absente.

Les préparatifs prêts et les réponses manquantes ne sont pas considérés comme des difficultés. Les invités éloignés peuvent faire apparaître un conseil pratique, distinct d’un préparatif manquant.

## Enregistrement et suivi commercial

Le champ facultatif `planningInterest` est enregistré dans `service_requests.brief`, sur la demande déjà créée et avec la même clé d’idempotence. `true`, `false` et une réponse absente restent distincts. Il est affiché dans la fiche admin sous « Intérêt pour l’outil de planification ».

La confirmation apparaît après le succès de l’enregistrement uniquement. Une erreur sur ce choix facultatif n’empêche pas de terminer une demande d’invitation déjà enregistrée. Les réponses de préparation et le tarif des invitations sont conservés. La reprise du brouillon garde aussi le choix enregistré, sans stocker le nom ni le téléphone.

Aucune migration SQL supplémentaire n’est nécessaire : le champ utilise le brief JSON existant et passe par la validation serveur stricte. Aucun achat, paiement, abonnement ou espace de planification complet n’est créé par ce parcours.

## Vérifications

- Tests du modèle de priorités : réponses prêtes, inconnues, en cours, passées, préoccupation principale et invités éloignés.
- Tests du schéma et de l’admin : validation stricte de `planningInterest`, conservation de `false`, réponse absente, brouillon filtré et libellés.
- Test PostgreSQL isolé : intérêt `true` puis `false` sur la même demande et le même prospect, sans doublon, sans perte d’autres réponses ni changement du tarif.
