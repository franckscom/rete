# Leçons du projet Rete

Notes pour la Bottega dev : ce qui a marché, ce qui a coincé, ce qu'on refera autrement.

## Bloc 1 (20 au 21.12.26)

### Conception
- **Poser les questions avant de coder** (nom, sources des contacts, champs du quotidien, fréquences, connexion, sauvegarde, démo) a évité de refaire l'import et le modèle de données : savoir qu'il y aurait 10 000 lignes Excel et 2 000 LinkedIn a fixé le dédoublonnage comme cœur de l'import.
- **Un espace « Démo » réel plutôt qu'une démo simulée** : la démo teste les mêmes règles RLS, la même recherche et le même import que les vraies données. Le test d'étanchéité entre deux espaces devient gratuit.
- **Les champs calculés vivent dans la base** (nom normalisé, e-mails et téléphones normalisés, organisation principale, dernier échange, prochaine relance, texte de recherche) : l'app reste simple et la recherche tient sous 0,2 s sur 5 000 fiches.

### Pièges rencontrés
- **Bibliothèques qui changent d'API** : `write-excel-file` et `read-excel-file` ont changé leur fonction principale entre deux versions majeures. L'export Excel échouait en silence (aucun téléchargement, aucune erreur). Leçon : un test de bout en bout qui attend le fichier téléchargé, pas seulement l'absence d'erreur.
- **Index manquants sur les clés étrangères** : vider la démo prenait 16 s (au-delà du délai de 8 s de Supabase) à cause d'une auto-référence `introduced_by` sans index. Avec les index : moins d'une seconde. Leçon : indexer toute clé étrangère dès la création de la table.
- **Déclencheurs en cascade** : archiver un lot recalculait l'organisation principale de fiches déjà archivées. Une condition dans le déclencheur a divisé le temps par trois.
- **Données d'essai trop pauvres** : avec 20 prénoms, 20 noms et 3 villes, le fichier de test produisait des milliers d'homonymes « même nom, même ville ». Le test a révélé une vraie question de produit : un doublon probable (homonyme possible) ne doit pas être fusionné par défaut. Correction : fusion proposée pour les doublons certains (même e-mail, même téléphone), les deux fiches gardées pour les probables, sauf choix contraire.
- **Doublons internes au fichier** : les lignes en double dans le même fichier étaient fusionnées sans être comptées ni tracées. Corrigé : comptées dans « Fusions », valeurs différentes gardées dans l'historique de la fiche.
- **Un nom en capitales est lu comme un nom de famille** (« ROSSI Mario ») : utile pour les exports d'annuaires, mais « TEST Sara » devient « Sara TEST ». Comportement gardé, à connaître.
- **Pays dans une ligne d'adresse** : « Via Roma 12, 96100 Siracusa, Italia » ne donnait pas de pays ; il fallait tester le dernier segment après la virgule.

### Méthode
- Tests de la base en SQL via l'API (16 tests) puis tests de recette dans un vrai navigateur (15 tests) : chaque échec a montré un défaut réel, pas un défaut de test, dans la moitié des cas.
- Une capture d'écran à chaque échec fait gagner beaucoup de temps de diagnostic.
- Le dépôt étant public, les pièces jointes du projet et toute donnée de tiers restent hors du dépôt ; les identifiants de feuilles ou de dossiers Google se saisissent dans les Réglages de l'app.
