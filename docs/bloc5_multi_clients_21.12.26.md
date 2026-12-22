# Bloc 5 · Version multi-clients

Spécification détaillée, rédigée à la fin du bloc 1 (21.12.26). À construire après plusieurs mois d'usage par Franck.

## 1. Ce qui est déjà prêt au bloc 1
- Toutes les tables portent `workspace_id` ; les règles RLS donnent accès par appartenance à l'espace (`workspace_members`, rôles `owner` et `member`). Le test de recette n° 10 vérifie l'étanchéité entre deux espaces.
- Le mode démo est déjà un second espace : la mécanique multi-espaces tourne tous les jours.
- Le thème visuel tient dans un seul fichier (`src/theme.css`) : une PME peut recevoir ses couleurs sans toucher au reste.
- Le nom affiché tient en un seul endroit (marque dans `src/App.tsx`, titre dans `index.html` et `public/manifest.webmanifest`).

## 2. Deux modèles d'installation
| Modèle | Principe | Pour qui |
|---|---|---|
| Hébergé par FrancksCom | Un seul projet Supabase, un espace par client, sous-domaine ou chemin par client | Petites structures, prise en main rapide |
| Installé chez le client | Un projet Supabase et un déploiement par client, à leur nom | Clients qui veulent garder leurs données chez eux |

Recommandation : commencer par le modèle installé chez le client (données à leur nom, responsabilité RGPD claire), avec un guide d'installation pas à pas.

## 3. Fonctions à ajouter
- Création d'un espace pour une PME depuis un écran d'administration réservé à Franck.
- Invitations par lien magique : rôle `owner`, `member`, et nouveau rôle `lecteur` (lecture seule). Table `invitations` (e-mail, rôle, jeton, expiration), Edge Function d'envoi.
- Rôles fins : seuls les `owner` effacent des données personnelles, gèrent les règles par pays et les membres.
- Personnalisation par espace : nom affiché, couleurs (variables du thème stockées par espace), segments de départ selon le métier (hôtellerie, agence, institution culturelle).
- Langue de l'interface : FR, IT, EN (les libellés sont déjà regroupés dans `src/lib/labels.ts`, à passer en fichiers de traduction).
- Facturation : hors périmètre tant que la structure juridique de FrancksCom n'est pas créée.

## 4. Documentation livrée au client
- Guide d'installation (projet Supabase, migrations, déploiement, premier compte).
- Guide d'utilisation court par écran, avec captures du mode démo.
- Page conformité : ce que l'outil fait (bases légales, opposition, effacement, conservation) et ce qui reste à leur charge (politique de confidentialité, registre des traitements).
- Procédure de sauvegarde et de restauration.

## 5. Tests de recette du bloc 5
1. Trois espaces clients : aucune donnée visible de l'un à l'autre, y compris par les fonctions RPC et le journal.
2. Un `lecteur` ne peut rien modifier.
3. Invitation expirée refusée.
4. Installation complète d'un client test en suivant le seul guide, chronométrée.
5. Couleurs et nom propres au client appliqués sans modification du code.
