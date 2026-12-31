# Mon intervenant

Plateforme française de mise en relation autour des métiers de l’intervention et des travaux. Le site public est servi par GitHub Pages ; Supabase gère les comptes, les données et l’API.

## Inscription

- `/inscription.html` présente deux parcours distincts.
- Un particulier renseigne uniquement son adresse e-mail et son mot de passe, puis confirme son adresse depuis le lien reçu par e-mail.
- Un professionnel renseigne le représentant, la ville, l’entreprise, l’adresse professionnelle, le SIRET et les métiers proposés. Après confirmation de l’e-mail, son dossier attend l’approbation d’un administrateur.
- Les données de SIRET et l’adresse professionnelle complète sont réservées à l’administration et ne sont pas renvoyées dans l’annuaire public.

## Administration V3.2

La console sécurisée se trouve sur `/admin-professionnels.html`. Le serveur vérifie que le compte connecté figure dans `public.admin_members`. L’administrateur peut approuver ou refuser un dossier ; les décisions sont inscrites dans `admin_audit` et une notification est ajoutée au compte concerné.

Dans Mon espace, ouvrir Administration. L’adresse /admin.html redirige vers la console. Les dossiers professionnels attendent la confirmation de l’adresse et la présence de métiers avant validation. Une suspension bloque l’accès aux fonctions membres du site et retire le profil de l’annuaire. Elle ne supprime pas le compte et ne modifie pas les droits Supabase Auth. Les comptes administrateurs sont protégés.

Les administrateurs peuvent masquer les demandes ouvertes et les avis, puis les restaurer. La résolution du signalement est distincte du masquage. Dans Assistance, le bouton de réponse ouvre le logiciel de messagerie. Envoyer la réponse depuis celui-ci, puis clôturer le ticket avec un motif interne. Ne jamais saisir de secret dans le journal. Les motifs de modération des demandes et de refus de dossier sont communiqués au membre.

Les vues de l’accueil sont agrégées par jour UTC à partir de la V3.2, hors navigateurs indiquant Do Not Track ou Global Privacy Control. Ce compteur mesure des chargements et ne déduit aucune identité de visiteur.

Pour donner les droits au premier administrateur, créer puis confirmer son compte, puis exécuter dans le SQL Editor Supabase en remplaçant l’adresse d’exemple :

```sql
INSERT INTO public.admin_members (member_id)
SELECT id
FROM public.members
WHERE email = lower('admin@example.fr')
  AND verified_at IS NOT NULL
ON CONFLICT (member_id) DO NOTHING;
```

## Fonctions actuellement raccordées

- Annuaire et recherche par métier ou ville, profils publics et favoris. Le rayon est calculé à vol d’oiseau entre centres de communes. Le fichier communes.json reprend les noms, départements et coordonnées de [l’API Découpage administratif](https://geo.api.gouv.fr/communes?fields=nom,centre,codeDepartement,population&format=json) sous Licence Ouverte 2.0.
- Authentification Supabase, confirmation d’adresse e-mail, connexion et récupération du mot de passe.
- Espaces membres, demandes ouvertes aux particuliers confirmés et aux professionnels approuvés, comparaison et acceptation des devis sans paiement, historique et avis, messagerie, notifications et assistance.
- Validation admin des dossiers professionnels.

Les paiements Stripe, la commission facturée, la réservation, la facturation et les remboursements ne sont pas activés.

## Déploiement

Le workflow `.github/workflows/pages.yml` publie `public/` sur le domaine `monintervenant.fr`. L’API Supabase est `mon-intervenant-api`, dans le projet `jgxacfectqwjpajjbjom`. Les migrations SQL sont versionnées dans `supabase/migrations/`.

Le navigateur utilise seulement la clé publique Supabase. La clé `service_role` reste côté Edge Function. Toutes les tables applicatives du schéma `public` ont RLS activé.

## À préparer avant l’ouverture publique

- Configurer un fournisseur SMTP de production pour la confirmation et la récupération des comptes.
- Compléter et faire valider l’identité légale de l’éditeur, les mentions et la politique de confidentialité.
- Raccorder et configurer le paiement avant de présenter la sélection de devis comme une transaction finalisée.

Voir [`supabase/README.md`](supabase/README.md) et [`docs/validation-juridique.md`](docs/validation-juridique.md) pour les détails opérationnels et les éléments juridiques à compléter.

## V5 — Commission sur les interventions réalisées

Le client règle le total à la facturation du devis. La répartition définitive dépend de l’issue de l’intervention.

- **Intervention réalisée à la date initiale ou après report** — Mon Intervenant reçoit 20 % du total et le prestataire 80 %. Un report accepté par les deux parties conserve le paiement initial, sans nouvelle facturation ni pénalité. La répartition s’applique une seule fois, une fois la prestation réalisée.
- **Prestataire indisponible** — Les deux parties cherchent une nouvelle date. Si elles ne trouvent aucun accord, le client reçoit un remboursement intégral.
- **Annulation définitive par le client moins de 24 h avant le rendez-vous** — Mon Intervenant reçoit 75 % du total et le prestataire 25 %. Cette règle ne s’applique pas à un report accepté.

Le simulateur reprend le total TTC du devis après remise et options retenues, avec arrondi au centime. Sur 100 € TTC, la plateforme reçoit 20 € et le prestataire 80 € avant ses charges. Cette base de calcul reste à confirmer avant activation.

Les paiements restent désactivés. Avant mise en service, il faudra intégrer et valider juridiquement les règles de répartition, de report, d’annulation et de remboursement.
