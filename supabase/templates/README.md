# E-mails de compte

Dans Supabase Auth, ouvrir les modèles de confirmation d’inscription et de récupération. Pour chaque modèle, copier le HTML correspondant et enregistrer le sujet indiqué.

| Fichier | Sujet |
|---|---|
| confirmation.html | Mon intervenant – Confirmez votre adresse e-mail |
| recovery.html | Mon intervenant – Réinitialisez votre mot de passe |

Le déploiement GitHub Pages ne modifie pas les modèles Supabase. Conserver la variable ConfirmationURL générée par Supabase et autoriser les URL de retour https://monintervenant.fr/compte.html?mode=verify et https://monintervenant.fr/compte.html?mode=recovery.

Configurer un expéditeur vérifié sur le domaine, avec SPF et DKIM selon le fournisseur SMTP. Saisir les identifiants uniquement dans Supabase Auth. Désactiver le suivi des clics pour préserver les liens à usage unique. Vérifier les quotas de Supabase et du fournisseur. Tester le dernier message, le lien réutilisé et le retour depuis Gmail sur iPhone et Android.
