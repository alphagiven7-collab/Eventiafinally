# Retrait des placements absents d’un CSV

Dans le gestionnaire d’envoi : **Tables → Retirer les absents du CSV des tables**.

1. Choisir côté du marié ou de la mariée.
2. Charger le CSV de référence complet de ce côté : colonne `nom` ou `id` (le modèle des placements avec `table` fonctionne aussi).
3. Vérifier la liste « table actuelle → Sans table ».
4. Confirmer que le fichier est la référence complète et saisir RETIRER.

Seule `guests.table_number` est vidée. Fiches, coordonnées, tokens, réponses et tables configurées conservés. Les invités de l’autre côté et ceux sans côté restent inchangés. Un nom présent dans le CSV conserve sa table actuelle, même si sa cellule table est vide ou différente. Pour appliquer les tables du CSV, utiliser l’import de tables séparé.

Toute correspondance ambiguë/inconnue/incohérente bloque le nettoyage jusqu’à correction. Fichier vide, format sans nom/id, plus de 10 000 lignes ou aucune correspondance fiable : aucun retrait autorisé. Le CSV est limité à 2 Mo. On ne peut pas vérifier automatiquement si le CSV est complet : cette confirmation appartient à l’opérateur.

Les données sont relues avant exécution ; la sélection doit rester identique. Chaque écriture est filtrée par invitation, côté, identifiant et ancienne table. L’opération est séquentielle : en cas d’échec, les retraits précédents restent appliqués et leur nombre est indiqué ; la liste est rechargée. Aucun invité n’est supprimé. Les droits Supabase existants restent applicables ; aucune migration requise.

Recherche : champ « Rechercher une table » dans Tables, par nom/numéro ; la recherche d’invités reconnaît aussi leur table. Une table filtrée calcule toujours son occupation sur tous ses invités, pas sur un sous-ensemble de recherche.

Tests locaux avec données fictives : isolation des côtés, champs modifiés limités au placement, fichier incorrect, homonymes et aperçu/confirmation ; aucune fiche réelle modifiée. L’interface hébergée connectée doit être essayée avec un compte autorisé, aucun compte de test n’étant documenté.
