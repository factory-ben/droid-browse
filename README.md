# droid-browse

Stagehand-powered browser automation packaged as a portable CLI so any Factory Droid (or plain Node process) can navigate, act, extract, and screenshot websites with persistent Chrome state.

## Quick start

```bash
git clone https://github.com/YOUR-ORG/droid-browse.git
cd droid-browse
npm install
cp .env.example .env
```

Populate `.env` (or export in your shell):

```
FACTORY_API_KEY=fk-...
ANTHROPIC_API_KEY=sk-ant-...
```

Build the CLI:

```bash
npm run build
```

## Usage

Call the binary directly (after `npm run build`) or use `npx tsx src/cli.ts` in dev. Example workflow:

```bash
node dist/cli.js navigate https://news.ycombinator.com/
node dist/cli.js act "Click the first story"
node dist/cli.js extract "Summarize the discussion in 3 bullets"
node dist/cli.js screenshot
node dist/cli.js close
```

Each command prints JSON including `success`, message text, and screenshot paths (saved under `agent/browser_screenshots`). Chrome runs via CDP on port `9222` by default and reuses a copied local profile under `.chrome-profile` so authenticated sessions persist.

### Using with `droid exec`

From any repo that has the Factory CLI configured:

```bash
droid exec --auto low "cd ~/repos/droid-browse && node dist/cli.js navigate https://example.com && node dist/cli.js screenshot"
```

Because the CLI is stateless and prints JSON, it slots cleanly into headless workflows, CI jobs, or custom Factory skills.

## Configuration

- `config.yaml` mirrors the Schema from `browserbase/agent-browse` (CDP port, profile/download paths, Stagehand model, etc.).
- Override any field via environment variables or by editing `config.yaml` (e.g., set a different port or run headless Chrome).

## Development

- `npm run dev` — run CLI through `tsx src/cli.ts`
- `npm run build` — compile to `dist`
- `npm run start` — execute compiled binary

MIT License.
