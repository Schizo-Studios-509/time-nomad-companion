# Time Nomad Companion

Extract and normalize Time Nomad chart exports while retaining the source labels, settings, precision, and missing fields. This independent project supports natal, Chart For Now, transit, progressed, synastry, and composite datasets.

## Install in Codex

The public marketplace includes Companion 2.2.0 and Tools 0.1.0. The Linux local installation uses Python 3.11+ and a personal SQLite database. If you already run Time Nomad Companion API 1.0.0 on localhost port 8766, skip the runtime setup.

From a checkout of this repository, set up a new installation and start its API in a terminal:

```sh
runtime="$HOME/.local/share/time-nomad-api"
mkdir -p "$runtime"
cp -n runtime/api.py runtime/companion.py runtime/requirements.lock "$runtime/"
python3 -m venv "$runtime/.venv"
"$runtime/.venv/bin/python" -m pip install -r "$runtime/requirements.lock"
"$runtime/.venv/bin/python" -m uvicorn api:app --app-dir "$runtime" --host 127.0.0.1 --port 8766
```

In another terminal, install the plugins:

```sh
codex plugin marketplace add Schizo-Studios-509/time-nomad-companion
codex plugin add time-nomad-companion@time-nomad-public
codex plugin add time-nomad-companion-tools@time-nomad-public
```

Open a new Codex chat and ask the companion for API health, version, and available profiles. The local API reports version 1.0.0 and chart schema 2.1.0. Local records stay in the runtime directory by default.

## Hosted edition for ChatGPT

The hosted MCP service uses GitHub sign-in and an independent Cloudflare D1 database. Its tools support profile lookup, angular separation and orb, right-ascension conversion, and saving, listing, retrieving, or deleting the signed-in user's charts. The service uses the numeric GitHub user ID for chart ownership. Local charts are uploaded only if you explicitly supply their contents to a hosted save operation.

[Hosted MCP endpoint](https://schizo-studios-time-nomad.tiny-forest-6d04.workers.dev/mcp) · [Project support](https://github.com/Schizo-Studios-509/time-nomad-companion/issues)

The root plugin manifest and skill target the hosted service. The local marketplace packages are in `plugins/`. GitHub publication and ChatGPT directory approval are separate release steps.

## Hosting

In `hosted/`, run `npm ci`, `npm run build`, then `cf deploy --prebuilt`. Apply `schema.sql` to the provisioned CHARTS database. Register a GitHub OAuth App with the deployed service's exact `/callback` URL and configure Worker secrets named `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `COOKIE_ENCRYPTION_KEY`. Use a fresh random cookie key for each deployment environment. The OAuth consent code is adapted from Cloudflare's remote MCP GitHub example under the included MIT license.

Report bugs through GitHub Issues. Use synthetic examples in public reports and omit chart records, birth details, and authentication credentials. This project is independent of the Time Nomad app.
