# NOKTO

Plateforme de mise en relation locale pour plusieurs métiers. Les membres peuvent publier un besoin, recevoir des propositions, échanger en privé et choisir un prestataire. Un même compte peut demander une prestation et proposer ses services.

Cette version est une reconstruction autonome du concept. Elle ne contient pas les sources ni les données du site actuellement en ligne.

## Démarrage

Node.js 24 ou supérieur est nécessaire. Le serveur utilise SQLite intégré à Node.js, sans dépendance npm externe.

~~~sh
npm test
npm start
~~~

Ouvrir http://127.0.0.1:3000. La base locale est créée dans `data/nokto.sqlite`. Les données de démonstration sont enregistrées dans cette base. Deux comptes permettent de tester le parcours complet.

## Fonctionnalités

- Catalogue de 15 catégories, dont plomberie, électricité, rénovation, ménage, jardinage et informatique.
- Recherche publique de prestataires par métier et ville depuis l’accueil et l’annuaire.
- Résultats paginés, liens partageables vers les recherches et les profils.
- Recherche des demandes ouvertes par métier et ville.
- Inscription, connexion, profil et choix des métiers affichés dans l’annuaire.
- Demandes publiques ou privées adressées à un prestataire de l’annuaire.
- Propositions avec prix, messagerie privée, sélection, annulation et fin de prestation.
- Évaluation du prestataire après une prestation terminée, avec moyenne dans l’annuaire.
- Signalement des demandes et outils de modération depuis le serveur.
- Interface responsive, pages légales configurables et contrôles d’accès côté serveur.

Les prix sont des propositions en euros. Aucun paiement, abonnement ou prélèvement de commission n’est intégré. Les profils ne sont pas certifiés.

## Recherche d’un professionnel

Depuis l’accueil, sélectionner par exemple « Plomberie », saisir « Créteil » et lancer la recherche. Les résultats correspondent à la ville indiquée sur les profils. La recherche accepte les différences de casse et d’accents. Elle ne calcule pas de rayon géographique.

La consultation des profils est ouverte sans compte. Pour envoyer une demande privée, le visiteur doit se connecter ou créer un compte. Pour apparaître dans l’annuaire, un membre sélectionne ses métiers dans son profil. Aucun professionnel fictif n’est ajouté automatiquement.

## Confidentialité et modération

Les demandes publiques affichent le titre, la ville, le métier, la description et le nom affiché. Les demandes privées sont accessibles à leur auteur et au prestataire choisi. Les échanges et propositions sont réservés aux participants concernés. Les adresses e-mail ne sont pas affichées dans l’annuaire.

Les mots de passe sont dérivés avec scrypt. Les sessions utilisent des jetons aléatoires stockés sous forme hachée et des cookies HttpOnly. Les requêtes d’écriture contrôlent leur origine. Le serveur limite la taille et la fréquence des requêtes.

Depuis le serveur autorisé, consulter les signalements et masquer une demande ouverte si nécessaire.

~~~sh
npm run moderation -- reports
npm run moderation -- hide IDENTIFIANT_DEMANDE
npm run moderation -- restore IDENTIFIANT_DEMANDE
~~~

Les sorties peuvent contenir des informations privées. Restreindre l’accès au serveur et éviter de les envoyer dans des journaux publics.

## Configuration de l’entreprise

Copier `config/business.example.json` vers `config/business.json` et compléter les champs avec les informations validées par l’entreprise. Ce fichier est ignoré par Git. Les champs sont publiés sur les pages légales.

| Champ | Contenu attendu |
| --- | --- |
| editor | Identité et coordonnées de l’éditeur |
| director | Responsable de publication |
| contact | Contact professionnel |
| host | Identité et coordonnées de l’hébergeur |
| privacyContact | Contact pour l’exercice des droits |
| purposes | Finalités et bases légales retenues |
| recipients | Destinataires et sous-traitants |
| retention | Durées de conservation appliquées |
| rights | Droits et modalités d’exercice |
| authority | Autorité de réclamation compétente |

En démonstration, les pages légales indiquent que les informations restent à compléter. Le mode production exige une configuration complète et une origine HTTPS.

## Déploiement

~~~sh
NODE_ENV=production PUBLIC_ORIGIN=https://nokto.pro HOST=0.0.0.0 PORT=3000 npm start
~~~

Utiliser un hébergement Node avec stockage persistant et un mandataire HTTPS. `PUBLIC_ORIGIN` doit correspondre exactement à l’origine publique, sans barre finale. `REQUEST_DB` permet de choisir le chemin de la base. Placer ce fichier dans un répertoire privé hors de `public/` et restreindre les accès.

Prévoir des sauvegardes chiffrées, une procédure de restauration et une politique de suppression des données. Le limiteur utilise l’adresse du pair réseau. Derrière un mandataire, plusieurs visiteurs peuvent partager le même quota. Configurer une protection adaptée chez l’hébergeur.

## Avant ouverture au public

Cette version constitue un prototype fonctionnel. Faire valider les règles de la plateforme, les textes légaux et les obligations propres aux métiers réglementés. Prévoir la vérification des e-mails, la récupération des comptes, la vérification éventuelle des professionnels, une modération suivie et une procédure de suppression des comptes. Une revue de sécurité et des tests de charge restent nécessaires. Aucun envoi d’e-mail automatique n’est configuré.

Sauvegarder le site existant et préparer un retour arrière avant de changer son hébergement ou son domaine.
