# Rete

CRM relationnel de FrancksCom : la relation d'abord, la vente ensuite. Une seule app pour le réseau personnel et professionnel, les milliers de contacts du tourisme et la prospection des PME, utilisable sur iPhone et sur PC, installable comme une app (PWA), consultable hors ligne.

Bloc 1 livré (21.12.26) : socle Supabase multi-espaces, personnes, organisations, liens, historique, relances, écran Aujourd'hui, saisie rapide, import et dédoublonnage, segments et vues (tableau et kanban), champs personnalisés, conformité (bases légales, opposition, effacement, règles par pays), export, sauvegarde automatique chiffrée, mode démo. Les blocs suivants sont spécifiés dans [`docs/`](docs).

## Pile technique
| Élément | Choix | Pourquoi |
|---|---|---|
| Interface | Preact + TypeScript + Vite | léger sur téléphone, typage strict |
| Données | Supabase (Postgres 17, région Paris) | RLS par espace de travail, recherche plein texte sans accents (`unaccent`, `pg_trgm`) |
| Connexion | lien magique par e-mail | rien à retenir, inscriptions fermées |
| Hors ligne | service worker + IndexedDB | fiches récentes lisibles, modifications mises en file et rejouées |
| Hébergement | GitHub Pages, déploiement manuel | gratuit, aucune mise en ligne sans OK |
| Sauvegarde | GitHub Action dans un dépôt privé, fichier chiffré AES-256 | hors de Supabase, gratuite, illisible sans la phrase secrète |

Apparence : tout le visuel (couleurs, typographie, rayons, ombres, thème clair et sombre) tient dans [`src/theme.css`](src/theme.css). Changer de style ou habiller l'app aux couleurs d'un client se fait dans ce seul fichier.

## Structure
```
src/
  theme.css, app.css     apparence (réglages visuels / composants)
  App.tsx                coquille, navigation, bandeaux démo et hors ligne
  screens/               Aujourd'hui, Contacts, Organisations, Fiche, Saisie rapide, Import, Réglages
  ui/                    composants (liste et kanban, filtres, champs personnalisés…)
  lib/                   données (Supabase, hors ligne, import, export, démo, libellés)
supabase/migrations/     schéma, règles RLS, fonctions (à appliquer dans l'ordre)
backup/                  sauvegarde chiffrée, extraction, rotation, modèle de workflow
tests/                   tests de la base (16) et tests de recette dans le navigateur (15)
docs/                    spécifications des blocs 2 à 5
```

## Développement local
Prérequis : Node 22, Docker.
```bash
npm install
npx supabase start -x vector,logflare,imgproxy,supavisor,postgres-meta
```
Créer `.env.local` (jamais commité) avec l'adresse et la clé `anon` affichées par `npx supabase status` :
```
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=…
```
```bash
npm run dev          # http://localhost:5173/rete/
npm run test:db      # règles RLS, champs calculés, conformité
npm run build && npm run test:e2e   # 15 tests de recette dans Chromium, captures dans tests/out
```
Les tests créent des comptes `@example.test` sur la pile locale uniquement et les suppriment à la fin.

## Mise en production (une seule fois)
1. **Projet Supabase** : organisation Franckscom, région Paris (eu-west-3). Ne jamais coller la clé `service_role` dans une conversation.
2. **Schéma** : appliquer dans l'ordre les fichiers de `supabase/migrations/` (SQL Editor de Supabase, ou `npx supabase db push` après `npx supabase link`).
3. **Authentification** (Authentication, Sign In / Providers et URL Configuration) :
   - désactiver « Allow new users to sign up » ;
   - Site URL : `https://franckscom.github.io/rete/` ; Redirect URLs : la même adresse ;
   - ajouter l'utilisateur unique (Authentication, Users, « Add user » puis « Send magic link »).
4. **Variables GitHub** du dépôt (Settings, Secrets and variables, Actions, Variables) : `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (clé publique).
5. **GitHub Pages** : Settings, Pages, Source « GitHub Actions ».
6. **Déployer** : onglet Actions, « Déployer Rete », Run workflow. Rien ne part en ligne sans ce geste.
7. Au premier lancement, l'app crée « Mon espace » et l'espace « Démo ».

### Mise à jour sur les appareils
Après chaque déploiement : fermer l'app puis la rouvrir (iPhone : balayer l'app vers le haut puis la relancer depuis l'écran d'accueil ; PC : fermer la fenêtre et rouvrir, ou Ctrl+Maj+R). Les données ne sont pas touchées.

## Sauvegarde automatique
Chaque nuit, une GitHub Action exporte tous les espaces (hors démo), compresse, chiffre (AES-256, PBKDF2 600 000 itérations) et dépose le fichier dans un dépôt **privé**. Rotation : 30 sauvegardes quotidiennes, plus une copie le 1er de chaque mois gardée 12 mois ; l'historique Git est remplacé à chaque passage, les fichiers sortis de la rotation disparaissent vraiment.

Mise en place :
1. Créer le dépôt privé `franckscom/rete-sauvegardes`.
2. Y copier [`backup/sauvegarde-quotidienne.yml`](backup/sauvegarde-quotidienne.yml) sous `.github/workflows/sauvegarde.yml`.
3. Dans ce dépôt privé, créer trois secrets (Settings, Secrets and variables, Actions) : `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BACKUP_PASSPHRASE` (phrase longue, gardée dans le gestionnaire de mots de passe : sans elle, aucune restauration possible).
4. Lancer une première fois à la main (Actions, Run workflow) et vérifier qu'un fichier apparaît dans `quotidien/`.

Restauration :
```bash
BACKUP_PASSPHRASE='…' node backup/extraire.mjs quotidien/AAAA-MM-JJ_sauvegarde_rete_JJ.MM.AA.json.gz.enc restauration
```
Puis, dans l'app, Réglages, Export et sauvegarde, « Importer une sauvegarde » dans un espace vide. L'export manuel (JSON pour restaurer, Excel pour lire) reste disponible à tout moment.

## Sécurité et données
- Dépôt public : aucune donnée personnelle, aucune clé secrète. Seule la clé publique `anon` sert au navigateur ; toutes les tables sont protégées par RLS.
- Aucune donnée personnelle dans les adresses (URL).
- Rien n'est supprimé définitivement par l'app, sauf l'effacement RGPD demandé par la personne (anonymisation, double confirmation, empreinte SHA-256 de l'e-mail gardée pour bloquer tout nouvel import).
- Journal des modifications (`audit_log`) avec l'auteur : utilisateur, import, démo, Claude.
- Les règles de conformité sont des garde-fous techniques, pas un conseil juridique : à faire valider avant la première campagne.
