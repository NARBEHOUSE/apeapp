# APE (Aesthetic Physique Enthusiast)

<img src="images/ape-app-pwa-512.png" alt="APE logo: a black gorilla flexing on a green square" width="120">

APE is a fitness tracker that runs in the browser. It logs workouts, nutrition, body measurements and progress photos, and its optional AI features use an API key that you supply. There is no APE server holding your data: what you log stays in your browser (IndexedDB and localStorage), with optional sync to your own Google Drive. Try it at <https://apenth.com/app.html>.

## Where it runs

- Site: <https://apenth.com> is the landing page.
- App: <https://apenth.com/app.html> is the app itself.

The app is a PWA (a web app you can install from the browser). No account is needed. Signing in with Google is optional: it turns on Drive sync, and the AI features require it. The landing page describes Drive sync as a beta and says how to request access.

## What is in this repository

| Path | What it is |
|---|---|
| [`fitness-app/`](fitness-app) | The app: React 19, TypeScript, Vite and Tailwind CSS. See [its README](fitness-app/README.md) for features, AI providers and the tech stack. |
| [`landing.html`](landing.html) | The landing page. It becomes the site's `index.html` when the site is published. |
| [`images/`](images) | Logo files. The deploy copies them into the published site. |
| [`.github/workflows/`](.github/workflows) | `ci.yml` checks pull requests. `deploy.yml` publishes the site. |
| [`CLAUDE.md`](CLAUDE.md) | Guidance for Claude Code, and the developer guide: commands, deployment, architecture, conventions and data-safety rules. |
| [`.claude/skills/`](.claude/skills) | Two project skills for Claude Code: working rules for feature work and for data safety. |
| [`docs/plan/`](docs/plan) | Exec plans: the working document for each large change. |
| [`FITNESS_APP_BRIEF.md`](FITNESS_APP_BRIEF.md) | The original build brief, from when the app was called FitOS. It is history, not a current spec. |
| [`PRIVACY.md`](PRIVACY.md) | The privacy policy. |
| [`LICENSE`](LICENSE) | The license terms. |

## Run it locally

You need npm and Node.js 20.19 or later in the 20 line, 22.13 or later in the 22 line, or 24 and later. Those are the ranges that Vite and ESLint declare in the lockfile, taken together. The workflows use Node.js 20.

```bash
cd fitness-app
npm ci
npm run dev
```

`npm run dev` starts the Vite dev server, which serves the app at `/`. The other scripts are also run from `fitness-app/`:

| Command | What it does |
|---|---|
| `npm run build` | Type-checks and builds the app into `fitness-app/dist/` (`tsc -b && vite build`). |
| `npm run lint` | Runs ESLint over the app. |
| `npm run preview` | Serves the production build, so run `npm run build` first. The service worker and web app manifest exist only in this build, not in the dev server. |

## How changes ship

- Every pull request into `main` runs the checks in [`ci.yml`](.github/workflows/ci.yml).
- Every push to `main` is a production release. [`deploy.yml`](.github/workflows/deploy.yml) builds the app and publishes it to GitHub Pages at apenth.com.

The build writes the app as both `index.html` and `app.html`, and the deploy then replaces `index.html` with `landing.html`. That is why the app is at `/` in development and at `/app.html` in production. The app uses hash routes, so its routes work at either path. The app is saved for offline use as `app.html`, so test offline behavior there (`npm run build && npm run preview`, then open `/app.html`).

## Working on it

- Read [`CLAUDE.md`](CLAUDE.md) first. It explains how the app stores data, how Drive sync works, and the conventions that cause bugs when missed.
- There is no server copy of user data to fall back on. A change to stored data, backups or sync must keep existing data readable. The rules are in the "Data safety" section of `CLAUDE.md`.
- A pull request runs `npm run build` and `npm run lint`, so run both first. Lint passes because the errors that already existed are recorded in [`fitness-app/eslint-suppressions.json`](fitness-app/eslint-suppressions.json). A new error fails. Fixing a recorded error also fails until you run `npx eslint . --prune-suppressions` and commit the smaller file.
- A large change gets a written plan. [`docs/plan/README.md`](docs/plan/README.md) says when to write one and how.
- Commit messages start with a prefix such as `fix:`, `feat:` or `refactor:`, followed by the user-visible behavior in plain words.
- By submitting a contribution you grant the copyright holder a perpetual, worldwide, non-exclusive, royalty-free, irrevocable license to use, reproduce, modify, distribute and sublicense it as part of the software. Clause 6 of the [`LICENSE`](LICENSE) has the full wording.

## Privacy

What you log leaves your browser and your own Google Drive account only when you choose: sharing with a coach through Google Drive, or using an AI feature, which sends that feature's data directly from your browser to the AI provider.

The app does call small Cloudflare Workers for three things: a proxy for USDA food search, a key service that stores a copy of your AI API key under your Google account, so it is available on your other devices, and coach invitations, which include the coach's name and the coach's and client's email addresses. The key is left out of Drive sync data and backup files. The key service and coach invitations are authorized with your Google sign-in: both are sent your Google access token, and the key service is also sent your account email. The source of the Workers is not in this repository. Food lookups also go directly from your browser to Open Food Facts.

[`PRIVACY.md`](PRIVACY.md) is the privacy policy.

## License

APE is source-available under the terms in [`LICENSE`](LICENSE), with copyright held by NARBE LLC. You may use, copy and modify the code for personal, non-commercial purposes; redistribution and commercial use need prior written permission from the copyright holder.
