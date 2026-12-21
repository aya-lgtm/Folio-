# Déploiement sur GitHub Pages

1. Poussez le contenu de ce dossier sur la branche `main` de votre dépôt GitHub.
2. Dépôt > Settings > Pages > Source : **GitHub Actions**.
3. Le workflow `.github/workflows/deploy.yml` build et publie automatiquement.
4. Firebase Console > Authentication > Settings > **Authorized domains** : ajoutez `VOTRE-PSEUDO.github.io`
   (sinon la connexion Google échoue).
