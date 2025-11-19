# droid-browse

Stagehand-powered browser automation packaged as a Factory skill. Clone it into your skills folder, point it at your API keys, restart `droid`, and you get natural-language browsing (`navigate`, `act`, `extract`, `observe`, `screenshot`, `close`) during any Factory session.

## Install (Factory CLI)

> Works with personal skills (`~/.factory/skills/`) or repo skills (`<repo>/.factory/skills/`). The example below installs it as a personal skill named `droid-browse`.

```bash
mkdir -p ~/.factory/skills
cd ~/.factory/skills
git clone https://github.com/factory-ben/droid-browse.git droid-browse
cd droid-browse
npm install
cp .env.example .env   # set ANTHROPIC_API_KEY (needed by Stagehand)
npm run build          # compiles TypeScript once
```

After installation, **restart `droid` or your IDE integration** so the new skill is discovered (per [Factory’s skills docs](https://docs.factory.ai/cli/configuration/skills)).

## Using the skill

Once `droid` comes back up you can stay conversational:

> “Use the browser skill to open Hacker News, jump into the top post, and summarize the comments.”

The assistant will route through `droid-browse`, keep Chrome open between steps, and attach screenshots + structured results back into the chat.

### Manual / scripting usage

You can also run it directly (handy for `droid exec` or CI):

```bash
node dist/index.js navigate https://news.ycombinator.com/
node dist/index.js act "Click the first story"
node dist/index.js extract "Summarize the discussion in 3 bullets"
node dist/index.js screenshot
node dist/index.js close
```

Each command prints JSON with `success`, status text, optional data payloads, and screenshot paths under `agent/browser_screenshots`.

## Configuration

- `.env` – place your `ANTHROPIC_API_KEY` (and `FACTORY_API_KEY` if you run through `droid exec`).
- `config.yaml` – tweak CDP port, screenshot folder, headless mode, etc.

## Development tasks

- `npm run dev` — run via `tsx src/cli.ts`
- `npm run build` — emit `dist/`
- `npm start` — alias for `node dist/index.js`

MIT License.
