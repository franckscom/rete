# Bloc 4 · Campagnes, campagne de qualification, score, tableaux de bord

Spécification détaillée, rédigée à la fin du bloc 1 (21.12.26). À livrer avant la première campagne tourisme. Garde-fous techniques, pas un conseil juridique : à faire valider avant le premier envoi.

## 1. Principes
- Envoi par un service d'e-mailing européen (Brevo proposé, à confirmer par Franck), jamais par Gmail.
- Seul Franck programme un envoi (bouton « Programmer »), après un envoi test à sa propre adresse.
- Pas de pixel de suivi des ouvertures par défaut. Les clics des liens de qualification sont la seule mesure.
- Domaine d'envoi dédié avec SPF, DKIM et DMARC (action manuelle de Franck, guidée le moment venu).

## 2. Audience
- Départ : un segment (statique ou dynamique) ou une vue enregistrée.
- Filtre automatique avec la fonction déjà en place au bloc 1 (`email_campaign_status`, simulateur dans Réglages, Conformité) : opposition, archivé ou effacé, pas d'e-mail, règle du pays (Italie : consentement ou client existant), e-mail personnel sans consentement, relation personnelle (un à un seulement), pas de base légale.
- Écran « Audience » : total inclus, détail des exclus par motif, liste des inclus exportable, aucune possibilité de forcer un exclu.
- Au moment de l'envoi, l'audience est recalculée côté serveur : une opposition enregistrée entre-temps retire le contact.

## 3. Contenu
- Une version par langue de contact (FR, IT, EN au départ), à partir d'un modèle du bloc 2 marqué « campagne ».
- Contrôles du bloc 2 (liste noire, typographie, variables) plus : ligne d'opposition et lien de désinscription du service, lien vers la politique de confidentialité, adresse de l'expéditeur.
- Aperçu par langue sur trois fiches tirées au hasard dans l'audience.

## 4. Envoi
- Tables : `campaigns` (nom, segment, versions, statut brouillon, testée, programmée, envoyée, annulée), `campaign_recipients` (personne, langue, statut, date, motif d'exclusion figé), `campaign_events` (clic, désinscription, plainte, rebond).
- Edge Function `campaign-send` : recalcul de l'audience, envoi par lots via l'API du service, clé dans les secrets Supabase.
- Webhook entrant (Edge Function signée) : désinscription et plainte → registre d'opposition du bloc 1 (`record_opposition`), rebond définitif → e-mail marqué invalide.
- Mode démo : envoi simulé, rien ne part.

## 5. Campagne de qualification
- Le message pose une question et propose 2 ou 3 liens : « Ça m'intéresse », « Pas maintenant », « Ne plus m'écrire ».
- Chaque lien porte un jeton aléatoire à usage unique (aucune donnée personnelle dans l'URL), résolu par une Edge Function qui affiche une page de remerciement dans la langue du contact.
- Effets : « Ça m'intéresse » → cycle de vie « intéressé » et relance pour Franck dans Aujourd'hui ; « Pas maintenant » → « pas maintenant » avec date de reprise à 6 mois (réglable) ; « Ne plus m'écrire » → opposition datée.

## 6. Score explicable
- Score de 0 à 100, somme de composantes affichées sur la fiche (« d'où vient chaque point ») :
  - adéquation au segment (segment cible de la campagne, fonction de décideur) ;
  - réponse à une campagne (clic « intéressé », réponse à un mail) ;
  - force du lien (1 à 5) ;
  - activité récente (interaction de moins de 90 jours).
- Poids réglables dans Réglages ; calcul en SQL (vue ou colonne calculée), jamais de boîte noire.

## 7. Tableaux de bord
- Réseau : contacts par segment, par cycle de vie, prises de nouvelles en retard, contacts sans interaction depuis 3 ans (alerte de conservation déjà en place).
- Campagnes : audience, exclus par motif, clics par lien, oppositions, rebonds.
- Pipelines (bloc 3) : opportunités par étape, temps moyen par étape, taux de passage.
- Chaque chiffre est cliquable et ouvre la liste filtrée correspondante (vérification à la main facile).

## 8. Tests de recette du bloc 4
1. Un contact italien sans consentement n'entre jamais dans l'audience, même ajouté à la main.
2. Opposition enregistrée après la programmation : le contact est retiré à l'envoi.
3. Envoi test reçu par Franck seul ; « Programmer » impossible sans envoi test.
4. Clic « Ne plus m'écrire » : opposition datée dans le registre.
5. Clic « Ça m'intéresse » : cycle de vie et score mis à jour, relance dans Aujourd'hui.
6. Désinscription par le service : remontée par webhook dans le registre.
7. Tableau de bord vérifié à la main sur 3 indicateurs en mode démo.
8. Aucun pixel de suivi dans le HTML envoyé.
