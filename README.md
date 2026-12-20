# Mon intervenant

Plateforme de mise en relation de professionnels demandeurs et de prestataires autorisés pour des interventions locales en France métropolitaine. Les particuliers peuvent consulter les profils et exercer le rôle de prestataire si leur compte y est autorisé. La publication des demandes leur est interdite.

## Fonctionnalités

### Prix, budgets et devis

Le professionnel demandeur peut renseigner une fourchette de budget, un délai et la personne chargée des fournitures. Le budget reste privé sauf si le demandeur choisit explicitement de le partager. Il peut comparer les formules par prix total, délai ou note, filtrer selon son budget et sélectionner des options.

Le prestataire peut préparer jusqu’à cinq formules, avec des lignes à la prestation uniquement, des options facultatives, un délai, une remise et un taux de TVA applicable à la formule. Le simulateur local aide à calculer un prix de vente à partir des coûts, de la majoration, de la remise et de la TVA renseignés. Les coûts internes restent dans le navigateur. Les quantités correspondent à des nombres entiers de prestations. Les anciens devis restent consultables selon leurs conditions initiales. Le total retenu est fixe et aucun décompte automatique du temps réel n’est effectué. Les formules envoyées sont figées. Le serveur recalcule le prix retenu en centimes et le paiement utilise ce montant. La commission de Mon intervenant de 10 % est incluse dans le total payé. Les devis forfaitaires antérieurs restent utilisables.

La rubrique Analyse des prix de l’administration affiche les répartitions des premières formules proposées et des prestations payées sur 90 jours, pour les demandes publiques. Une catégorie apparaît à partir de cinq prestataires distincts. Les percentiles sont calculés sur les observations, sans ajustement automatique des prix. Les périmètres des prestations peuvent différer. Le taux de TVA doit être renseigné selon la situation du prestataire. Le calcul actuel applique un taux unique par formule.

- Annuaire public, recherche par métier et ville, pagination et profils partageables.
- Comptes particuliers et professionnels, confirmation de l’adresse e-mail, récupération du mot de passe et gestion du profil.
- Demandes publiques ou privées réservées aux professionnels autorisés, devis, messagerie et suivi dans un tableau de bord. Les avis sont réservés au demandeur connecté après la fin de la prestation.
- Sélection d’un devis, paiement par carte via Stripe Connect et commission de Mon intervenant de 10 % du prix payé.
- Les frais Stripe sont supportés par Mon intervenant sur sa commission. Les fonds destinés au prestataire sont transférés sur son compte connecté selon les règles de Stripe.
- Avis et notes après une prestation payée puis terminée. Les prestataires peuvent signaler un doute sur un avis.
- Assistance, signalements, modération et traitement manuel des demandes relatives aux données.

## Démarrage local

Node.js 24 ou supérieur est nécessaire. Le serveur utilise SQLite intégré à Node.js.

~~~sh
npm test
npm start
~~~

Ouvrir http://127.0.0.1:3000. La base est créée dans `data/nokto.sqlite`. Sans service d’envoi configuré, les messages de vérification sont déposés dans `data/outbox/`. Ils contiennent des liens secrets et doivent rester privés.

Sans clés Stripe, les paiements et la sélection des devis sont désactivés. Pour tester avec Stripe, utiliser des clés de test et un webhook de test. L’adresse de retour est configurée par `PUBLIC_ORIGIN`, qui doit correspondre à l’origine du site utilisé.

## Paiements Stripe Connect

Mon intervenant crée une session Checkout sur son compte de plateforme avec une destination connectée et une commission de 10 %. Stripe déduit ses frais du compte de plateforme pour ce type de paiement. La plateforme assume également les remboursements et contestations associés. Confirmer les responsabilités contractuelles, fiscales et commerciales avec les conseillers de l’entreprise avant le lancement.

Le prestataire ouvre son compte connecté depuis son tableau de bord et complète la procédure Stripe. Pour les professionnels, Mon intervenant valide préalablement le profil. Le client choisit un devis puis est redirigé vers Checkout. Seul un événement signé de Stripe confirme le paiement. Le retour du navigateur ne suffit pas à valider le paiement.

Configurer les événements du compte de plateforme vers `/api/payments/webhook` avec `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `refund.created`, `refund.updated`, `refund.failed`, `charge.refunded` et `charge.dispute.created`. Le serveur contrôle la signature, le montant et la session. Les contestations et remboursements externes ouvrent un ticket pour examen. Prévoir une procédure de rapprochement dans Stripe.

Variables nécessaires

| Variable | Utilisation |
| --- | --- |
| `STRIPE_SECRET_KEY` | Clé secrète du compte de plateforme |
| `STRIPE_WEBHOOK_SECRET` | Secret de signature du webhook de plateforme |
| `PUBLIC_ORIGIN` | Origine publique HTTPS sans barre finale |
| `RESEND_API_KEY` | Clé du service d’envoi des e-mails |
| `MAIL_FROM` | Expéditeur autorisé et domaine vérifié chez le fournisseur |
| `REQUEST_DB` | Chemin privé vers la base SQLite persistante |

Ne jamais placer de secrets dans Git ou dans le navigateur. `STRIPE_TEST_MODE=true` autorise une clé de test en environnement de préproduction. Utiliser une base et un environnement Stripe séparés pour les essais.

## Informations légales

Copier `config/business.example.json` vers `config/business.json` et compléter les champs avec les informations validées par l’entreprise. Le fichier réel est ignoré par Git. Les valeurs SIREN et e-mail de l’exemple proviennent des informations communiquées et restent à confirmer. L’identité de la société, son siège, son responsable de publication et son hébergeur restent à renseigner.

Les champs décrivent également le rôle de Mon intervenant, le classement, la modération, les réclamations, les conditions des utilisateurs et professionnels, les traitements de données et les transferts. Les pages légales utilisent ce fichier uniquement lorsqu’il est complet. La production refuse de démarrer sans cette configuration.

La production demande aussi `config/platform-billing.json`, à copier depuis `config/platform-billing.example.json`. Le fichier contient les mentions fiscales de Mon intervenant, le traitement TTC de la commission à confirmer et le taux de TVA correspondant en points de base. Par exemple, 20 % correspond à 2000. Le fichier réel est ignoré par Git. Aucune valeur fiscale ne doit être choisie sans validation de l’exploitant. Le démarrage de production est bloqué si cette configuration manque ou est invalide.

L’émission PDF et l’archivage en base ne constituent pas une intégration à une plateforme agréée de facturation électronique. Faire valider les mandats, la numérotation, les mentions, la fiscalité et les obligations de facturation électronique applicables avant lancement. Les anciennes prestations sans dossier de facturation demandent un traitement manuel. Sources de référence

- [Mentions obligatoires sur une facture](https://entreprendre.service-public.gouv.fr/vosdroits/F31808)
- [Remboursements Stripe](https://docs.stripe.com/api/refunds/create)
- [Idempotence des e-mails Resend](https://resend.com/docs/dashboard/emails/idempotency-keys)

Voir `docs/validation-juridique.md` pour la liste de vérification. La validation juridique et les durées réelles de conservation restent à la charge de l’exploitant.

## Administration

La console se trouve à `/admin.html`. Elle propose un tableau de bord, les profils professionnels, les membres, les demandes publiques, les signalements, les avis, l’assistance, les paiements et le journal des décisions. Les actions de modération demandent un motif. Les paiements sont consultables dans la console. Les litiges se traitent dans la console, avec rapprochement Stripe si nécessaire.

### Facturation, créneaux et litiges

Les espaces membres proposent les rubriques Facturation, Créneaux ou Disponibilités et Litiges. Un professionnel renseigne ses données fiscales et peut autoriser l’émission de ses factures de prestations par Mon intervenant. Le demandeur complète également son profil de facturation avant la sélection d’un devis professionnel. Un particulier prestataire reçoit un reçu de paiement. Ses coordonnées privées de facturation servent à établir les documents de commission de Mon intervenant lorsque cette facturation est configurée.

Le paiement confirmé crée une facture d’acompte et, pour les professionnels, la fin de la prestation crée une facture de solde. Les PDF sont conservés avec les données figées et une numérotation dédiée par SIREN. Les commissions de Mon intervenant et les avoirs après remboursement disposent de documents séparés. Les participants ne peuvent télécharger que leurs documents. La facturation suppose une configuration fiscale exacte et un mandat valable.

Les prestataires ajoutent des plages jusqu’à 90 jours à l’avance. Après paiement, le demandeur choisit une durée et réserve un créneau disponible. Les chevauchements sont bloqués. Les deux participants peuvent annuler un créneau avant son début.

Les participants peuvent ouvrir un litige sur une prestation payée. Un administrateur avec session élevée examine le motif, refuse ou autorise un remboursement total ou partiel. Stripe traite le remboursement avec inversion proportionnelle du transfert et de la commission. Une tentative interrompue peut être actualisée avec la même clé d’idempotence pendant 20 heures. Les échecs et dossiers anciens nécessitent un rapprochement manuel dans Stripe. Le remboursement intégral annule une réservation future et une demande encore attribuée.

Les notifications de transaction sont conservées dans l’espace membre et mises en file pour envoi par e-mail. Les tentatives sont persistantes, avec relances espacées et suivi des échecs dans la console. L’envoi réel nécessite Resend et un expéditeur validé.

### Activité et finances

La console affiche les demandes, conversions, devis, volumes, remboursements et commissions sur 7, 30 ou 90 jours. Les commissions affichées après remboursements restent calculées avant les frais Stripe. Les indicateurs incluent les créneaux à venir, les litiges, les paiements à vérifier, les dossiers anciens sans facturation et les e-mails en échec.

### Performance

La rubrique Performance présente des mesures API sur 15 ou 60 minutes, les erreurs 5xx, les latences p50 et p95, la mémoire et la boucle événementielle. Les mesures navigateur couvrent le chargement, le LCP, les décalages visuels et la durée maximale des interactions observées. Les valeurs sont présentées au 75e percentile des échantillons disponibles. La mesure des interactions est indicative et ne constitue pas un calcul complet de l’INP.

Les indicateurs métier portent sur les demandes publiques créées dans les 30 derniers jours. Ils incluent les devis, les attributions, le délai moyen jusqu’au premier devis, les avis visibles et les commissions des paiements confirmés de cette cohorte.

Les mesures techniques sont agrégées en mémoire par minute et par catégorie de service. Les percentiles utilisent au maximum 256 échantillons par minute, service et mesure. Les mesures disparaissent au redémarrage et restent propres à chaque instance. Les alertes affichées sont des seuils indicatifs, sans notification externe. Les mesures navigateur sont envoyées à Mon intervenant à la sortie de page, sans cookie ni identifiant applicatif, avec respect de DNT et GPC lorsqu’ils sont signalés. Les navigateurs peuvent omettre certaines mesures. Faire valider ce traitement et son information dans le cadre de la politique de confidentialité avant la mise en production.

### Espaces membres

`/espace.html` propose une vue demandes et une vue prestataire. La première regroupe les demandes et devis reçus. La seconde présente les opportunités publiques correspondant aux métiers du compte, les demandes privées reçues, les propositions envoyées et les évaluations. Les actions passent par les parcours existants de publication, messagerie et paiement.

Créer et vérifier d’abord le compte du responsable sur le site. Sur le serveur autorisé, avec accès à la base privée, attribuer ou retirer le droit administrateur.

~~~sh
npm run admin-access -- grant responsable@example.org
npm run admin-access -- revoke responsable@example.org
~~~

Utiliser le même `REQUEST_DB` que le serveur si le chemin de la base a été personnalisé. Le responsable se connecte ensuite à la console et confirme son mot de passe. Le déverrouillage expire après 30 minutes. Le verrouillage et le retrait des droits révoquent les sessions élevées.

Les commandes historiques suivantes restent disponibles pour l’exploitation locale. Les décisions prises avec ces commandes ne sont pas inscrites au journal de la console.

~~~sh
npm run admin -- pending
npm run admin -- approve IDENTIFIANT_MEMBRE
npm run admin -- revoke IDENTIFIANT_MEMBRE
npm run admin -- tickets
npm run admin -- close IDENTIFIANT_TICKET
npm run admin -- purge-expired
npm run moderation -- reports
npm run moderation -- hide IDENTIFIANT_DEMANDE
npm run moderation -- restore IDENTIFIANT_DEMANDE
npm run moderation -- reviews
npm run moderation -- hide-review IDENTIFIANT_DEMANDE
npm run moderation -- restore-review IDENTIFIANT_DEMANDE
~~~

Vérifier les informations professionnelles et les qualifications requises avant approbation. Les demandes de droits, signalements et litiges nécessitent un traitement humain. Informer les personnes des décisions de modération. La purge intégrée supprime les sessions et jetons expirés. Prévoir un calendrier de suppression des autres données selon les durées validées.

## Déploiement

L’application nécessite un serveur Node.js avec un disque persistant et un accès HTTPS. Un hébergement de fichiers statiques seul ne peut pas exécuter le serveur.

~~~sh
docker build -t mon-intervenant .
docker run --env-file .env -p 3000:3000 \
  -v nokto-data:/app/data \
  -v "$PWD/config/business.json:/app/config/business.json:ro" \
  -v "$PWD/config/platform-billing.json:/app/config/platform-billing.json:ro" mon-intervenant
~~~

Configurer le mandataire HTTPS et les secrets chez l’hébergeur. Le processus du conteneur doit pouvoir lire le fichier de configuration monté. Prévoir sauvegardes chiffrées, restauration testée, supervision et protection réseau. Le limiteur utilise l’adresse du pair réseau et doit être adapté à l’infrastructure du mandataire. Pour plusieurs instances ou un trafic important, prévoir une base et une limitation distribuées.

Avant de modifier le domaine, sauvegarder le site existant et tester en préproduction les parcours de paiement, d’envoi d’e-mails, de remboursement et de restauration.

## Sécurité et limites

Les mots de passe utilisent scrypt, les sessions et jetons sont stockés sous forme hachée et les cookies sont HttpOnly. Les requêtes d’écriture contrôlent leur origine. Les données privées restent accessibles aux participants autorisés.

La vérification des professionnels est manuelle. L’application ne contrôle pas automatiquement les qualifications ou assurances des métiers réglementés. La validation juridique des textes, les procédures de litige et de remboursement, les obligations de facturation et une revue de sécurité restent nécessaires avant ouverture au public.

Cette application est autonome. Son serveur doit être déployé chez un hébergeur compatible avec Node.js.

## Aperçu GitHub Pages

Le workflow `.github/workflows/pages.yml` construit un aperçu statique avec des profils fictifs. La console de démonstration est accessible depuis l’accueil ou `/admin.html`, et les deux espaces membres depuis `/espace.html`. Les décisions simulées et les demandes de démonstration sont conservées en mémoire pendant la visite. Il ne contient aucun compte réel et n’envoie aucune demande ni aucun paiement.

Dans **Settings → Pages → Build and deployment → Source**, choisir **GitHub Actions**. Puis lancer **Actions → Publier l’aperçu Mon intervenant → Run workflow** sur `main` si le premier lancement a précédé l’activation de Pages. GitHub fournit l’adresse dans le résultat du déploiement.

GitHub Pages pour un dépôt privé dépend de l’offre GitHub. Vérifier la visibilité du site dans les paramètres avant publication. Le serveur Node.js, SQLite, les comptes et les paiements de la version complète nécessitent un hébergement serveur distinct.

Pour construire localement l’aperçu, utiliser `node scripts/sync-preview-admin.mjs && node scripts/build-preview.mjs`, puis servir le répertoire `dist/` avec un serveur HTTP. Après modification de `public/admin.html`, régénérer et enregistrer `preview/admin.html` avec le premier script.

## Annuaire et administration

La recherche accepte les mots-clés et certains synonymes de métiers, les notes et les tris. Les favoris sont privés et associés au compte. La carte présente les centres approximatifs des villes présentes dans `public/discovery-core.js`. Les villes absentes de ce référentiel ne sont pas affichées sur la carte. Les liens externes ouvrent OpenStreetMap sur la ville.

La console permet de gérer les métiers, de traiter les signalements d’avis et de consulter le journal des décisions. Désactiver un métier le retire des choix pour les nouvelles demandes. Les données historiques sont conservées.

Les indicateurs de recherche et de consultation sont des compteurs anonymes d’événements, sans identification des visiteurs. Ils peuvent compter plusieurs actions d’une même personne. Les taux d’attribution et de fin sont calculés sur les demandes créées durant la période choisie.
