# Fantasy GM

Personal, single-user fantasy football GM. A static, installable web app with no server.

## Commands
- `npm run data`: download public NFL files and write `public/data/` (run once before `dev`). Behind a proxy, set `NODE_USE_ENV_PROXY=1`.
- `npm run dev`, `npm test`, `npm run typecheck`, `npm run build`

## Architecture
- `src/core/`: pure, tested logic on a platform-neutral league model (`types.ts`). No fetching, no React.
- `src/platforms/`: one adapter per league host, implementing `Platform`. Only adapters know host field names.
- `src/data/`: downloads, saved copies (IndexedDB) and preferences (localStorage).
- `src/ui/`: screens. `useApp.ts` holds app state.
- `scripts/build-data.ts`: daily job that shrinks the large files. ID matching is in `scripts/lib/match.ts`.
- `.github/workflows/deploy.yml`: tests, builds data and deploys to GitHub Pages on every push to main and daily.

## Rules
- It must cost $0: no paid services, trials or anything needing a card.
- This repository and site are public. Never commit league data, league names, usernames or secrets. Tests use made-up leagues.
- Never invent data or assume a default setting. If something can't be read, add it to `LeagueSettings.gaps` so it shows on screen.
- Match players by ID, never by name. Anything unmatched must appear in the report under More.
- Code does the math; text explains it. Label claims as Fact, Projection or Opinion.
- Redraft and dynasty valuation are separate models.
- Mobile first at 375px: no sideways scrolling, 44px tap targets, 16px inputs, cards instead of tables.
- Other apps share this site's origin. Keep storage names prefixed `fantasy-gm`.
- Sleeper: at most one player-file download a day, and well under 1,000 calls a minute.
- Unrelated projects on the same accounts are off limits.
