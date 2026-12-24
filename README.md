# Mon intervenant

Plateforme française de mise en relation autour des métiers de l’intervention et des travaux. Le site public est servi par GitHub Pages ; Supabase gère les comptes, les données et l’API.

## Inscription

- `/inscription.html` présente deux parcours distincts.
- Un particulier renseigne uniquement son adresse e-mail et son mot de passe, puis confirme son adresse depuis le lien reçu par e-mail.
- Un professionnel renseigne le représentant, la ville, l’entreprise, l’adresse professionnelle, le SIRET et les métiers proposés. Après confirmation de l’e-mail, son dossier attend l’approbation d’un administrateur.
- Les données de SIRET et l’adresse professionnelle complète sont réservées à l’administration et ne sont pas renvoyées dans l’annuaire public.

## Validation des professionnels

La file sécurisée se trouve sur `/admin-professionnels.html`. Le serveur vérifie que le compte connecté figure dans `public.admin_members`. L’administrateur peut approuver ou refuser un dossier ; les décisions sont inscrites dans `admin_audit` et une notification est ajoutée au compte concerné.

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

- Annuaire et recherche par métier ou ville, profils publics et favoris.
- Authentification Supabase, confirmation d’adresse e-mail, connexion et récupération du mot de passe.
- Espaces membres, demandes réservées aux professionnels approuvés, devis à la prestation, messagerie, notifications et assistance.
- Validation admin des dossiers professionnels.

Les paiements Stripe, la commission facturée, la réservation, la facturation, les remboursements et le tableau de bord administratif complet ne sont pas activés. La base ne contient pas encore de comptes ni de demandes réelles.

## Déploiement

Le workflow `.github/workflows/pages.yml` publie `public/` sur le domaine `monintervenant.fr`. L’API Supabase est `mon-intervenant-api`, dans le projet `jgxacfectqwjpajjbjom`. Les migrations SQL sont versionnées dans `supabase/migrations/`.

Le navigateur utilise seulement la clé publique Supabase. La clé `service_role` reste côté Edge Function. Toutes les tables applicatives du schéma `public` ont RLS activé.

## À préparer avant l’ouverture publique

- Configurer un fournisseur SMTP de production pour la confirmation et la récupération des comptes.
- Accorder les droits à un premier compte administrateur vérifié.
- Compléter et faire valider l’identité légale de l’éditeur, les mentions et la politique de confidentialité.
- Raccorder et configurer le paiement avant de présenter la sélection de devis comme une transaction finalisée.

Voir [`supabase/README.md`](supabase/README.md) et [`docs/validation-juridique.md`](docs/validation-juridique.md) pour les détails opérationnels et les éléments juridiques à compléter.
