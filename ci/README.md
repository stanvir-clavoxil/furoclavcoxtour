# Optional: deploy with GitHub Actions

The site is currently published from the `gh-pages` branch, using the built `dist/` output.
The GitHub login used for the first upload could not add workflow files, because it lacks the
`workflow` permission.

To switch to automatic deploys on every push:
1. Move `ci/github-pages-deploy.yml` to `.github/workflows/deploy.yml`. You can use the GitHub
   website ("Add file → Create new file") or a login with the `workflow` scope.
2. Go to Settings → Pages → Source and choose **GitHub Actions**.
3. Go to Settings → Secrets and variables → Actions → **Variables**. Add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY`. These are public values; never add the service-role key.
