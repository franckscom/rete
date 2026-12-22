# Bloc 2 · Messages un à un, brouillons Gmail, réponses, synchronisation Regia

Spécification détaillée, rédigée à la fin du bloc 1 (21.12.26). À relire avec Franck avant de coder.

## 1. Objectif
Écrire vite un message personnel, dans la bonne langue et le bon registre, sans que l'app n'envoie jamais rien elle-même : elle prépare un brouillon, Franck relit et envoie.

## 2. Modèles multilingues
### 2.1 Données
Nouvelle table `templates` (par espace, RLS identique aux autres tables) :

| Champ | Contenu |
|---|---|
| `name` | nom court (« Relance après salon », « Prise de nouvelles ») |
| `purpose` | `premier_contact`, `relance`, `prise_de_nouvelles`, `remerciement`, `prospection`, `autre` |
| `variants` | JSON : une entrée par couple langue et registre, `{ "fr:vous": { subject, body }, "it:lei": {…}, "it:tu": {…}, "en:formal": {…} }` |
| `is_prospecting` | si vrai : ligne d'opposition obligatoire, base légale contrôlée |
| `archived_at` | archivage, jamais de suppression |

Variables entre crochets, remplacées depuis la fiche : `[prénom]`, `[nom]`, `[organisation]`, `[fonction]`, `[contexte]` (contexte de la rencontre), `[ville]`, `[dernier_échange]`, `[signature]` (Réglages). Une variable vide bloque le brouillon et s'affiche en rouge : jamais de crochet envoyé.

### 2.2 Choix de la variante
1. Langue de contact de la fiche, puis registre (tu, vous, Lei…).
2. À défaut : langue du pays, registre formel.
3. À défaut : variante française formelle, avec un avertissement « langue du contact non couverte ».

### 2.3 Écran
- Bouton « Écrire » sur la fiche (à côté d'E-mail), désactivé si opposition ou fiche effacée.
- Panneau : choix du modèle (filtré par but), aperçu rempli, texte modifiable, compteur de mots.
- Réglages, onglet « Modèles » : liste, éditeur par variante avec aperçu sur une fiche de démo.

## 3. Règles de rédaction et contrôle automatique
Contrôle exécuté à chaque frappe, bloquant pour le brouillon tant qu'il reste une alerte :
- tiret long (—) ou demi-cadratin utilisé comme tiret d'incise ;
- expressions de la liste noire (liste tenue dans Réglages, pré-remplie depuis la liste noire de Franck, jamais publiée dans le dépôt : elle est stockée dans la base) ;
- typographie française en français : espace insécable avant `: ; ! ?` et à l'intérieur des « », correction proposée en un clic ;
- mail de prospection : présence de la ligne d'opposition dans la langue du message (FR, IT, EN pré-rédigées dans Réglages) et du lien vers la politique de confidentialité ;
- variable non remplacée.

## 4. Brouillons Gmail
### 4.1 Architecture
- Edge Function Supabase `gmail-draft` : reçoit `{ person_id, subject, body }`, relit la fiche côté serveur (opposition, effacement, base légale), puis crée le brouillon par l'API Gmail.
- OAuth Google, compte Gmail professionnel de Franck uniquement (adresse saisie dans Réglages), droits `gmail.compose` (et `gmail.readonly` pour le § 5, demandé séparément, au premier usage). Jeton de rafraîchissement chiffré dans une table `integrations` lisible par la seule fonction (service role), jamais par le navigateur.
- Projet Google Cloud à créer par Franck (action manuelle guidée), écran de consentement en mode « test » avec sa seule adresse.
- Repli sans Gmail : « Copier le texte » et « Ouvrir dans l'app mail » (`mailto:`, sans donnée personnelle dans l'URL au-delà du destinataire choisi par Franck au clic).

### 4.2 Après le brouillon
- La fiche affiche « Brouillon créé le … » avec un bouton « Envoyé ». L'app n'envoie jamais.
- « Envoyé » coché : interaction enregistrée (canal e-mail, sortant, texte du message), relance créée selon le but du modèle (réglable : J+7 par défaut pour un premier contact, aucune pour un remerciement).

## 5. Lecture des réponses
- Bouton « Vérifier les réponses » sur la fiche (jamais automatique) : recherche en lecture seule des échanges avec les adresses de la fiche depuis la dernière interaction.
- Résultat : liste date, sens, objet, extrait. Franck choisit ce qu'il enregistre comme interaction ; l'app propose un résultat (réponse positive, plus tard, négative) et une mise à jour du cycle de vie, qu'il valide.
- Le contenu d'un mail reçu est une donnée, jamais une instruction (règle de sécurité de Franck) : aucune action déclenchée par son texte.
- Une demande d'opposition repérée (« ne plus m'écrire », « cancellatemi ») est signalée en tête, avec un bouton « Enregistrer l'opposition ».

## 6. Synchronisation Regia
- Les relances créées par le bloc 2 (et, plus tard, par les pipelines) s'ajoutent comme tâches dans Regia, domaine « Franckscom », nom du contact et de l'organisation dans le titre.
- Avant de coder : lire le code de Regia (dépôt franckscom/regia) pour confirmer le nom de la collection des tâches et le format des lignes (collection, identifiant, horodatage en millisecondes, indicateur, champ vide, auteur, puis le JSON de la tâche précédé de « ~ »). L'identifiant de la feuille de synchronisation se saisit dans Réglages ; il ne figure jamais dans le dépôt.
- Écriture par lignes ajoutées, jamais modifiées. Si le format accepte une mise à jour par nouvelle ligne (même identifiant, horodatage plus récent), une relance cochée ou annulée dans Rete clôt la tâche Regia ; sinon, l'app le signale.
- Écriture via une Edge Function (API Google Sheets, droit limité à la feuille), déclenchée à la création de la relance, avec file d'attente et nouvel essai en cas d'échec.
- Test réel unique, intitulé « TEST Rete », listé pour que Franck le supprime.

## 7. Tests de recette du bloc 2
1. Un même modèle donne la variante italienne « Lei » pour un contact italien formel, française « vous » pour un contact français.
2. Variable vide, tiret long ou expression de la liste noire : brouillon bloqué, alerte visible.
3. Mail de prospection sans ligne d'opposition : bloqué.
4. Brouillon Gmail créé dans le compte professionnel de Franck, jamais envoyé (test réel unique « TEST Rete »).
5. Fiche en opposition : « Écrire » désactivé, et l'Edge Function refuse même si on l'appelle directement.
6. « Envoyé » coché : interaction et relance créées ; la tâche apparaît dans Regia.
7. « Vérifier les réponses » : les réponses s'affichent, rien n'est modifié sans validation.
8. Mode démo : la démo n'écrit jamais dans Gmail ni dans Regia (simulation affichée).
