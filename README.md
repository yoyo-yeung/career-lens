# CareerLens

A local-first job application assistant for the browser. This first milestone lets you explore a sample dashboard, change the reporting window, search applications and filter by status. It works without accounts, extensions, mailbox access or API keys.

The demo uses fictional records held in memory. It does not accept personal records yet. Local editing, CSV import and export, and complete JSON backup and restore are planned together for the next milestone.

## Run locally

Use Node 22.18 or newer in the Node 22 line and npm. With nvm, run `nvm install` from the project root.

```sh
npm install
npm run dev
```

Open [CareerLens](http://localhost:5173/career-lens/) or use the address Vite prints.

## Check changes

```sh
npm run lint
npm run format:check
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
```

Use `npm run format` to apply Prettier. The browser suite builds and serves the static app on port 4173 and checks desktop and mobile layouts.

## GitHub Pages

Run `npm run build` and publish the contents of `dist/` as the Pages artifact. The default project path is `/career-lens/`. For a different repository use `PAGES_BASE=/my-repo/ npm run build`. Set the same variable for preview and browser tests. Use `/` for a root site. No runtime server logic or secrets are required.

See [architecture](docs/architecture.md), [roadmap](ROADMAP.md) and [contributor guidance](AGENTS.md).
