# Twiggy Genie

Tell Genie what you're craving. It finds a dish that fits your diet, allergies and budget, shows you the bill, and orders
only after you say yes. The same tools are open to any AI assistant over MCP.

Built for India AI Open, Round 2 (AI Engineer, Build). Restaurants are fictional and no food is delivered.

| | |
| --- | --- |
| Live app | https://twiggy-genie-phi-wine.vercel.app |
| MCP server | `https://twiggy-genie-phi-wine.vercel.app/mcp` |
| Architecture | [ARCHITECTURE.md](ARCHITECTURE.md) |
| API and tools | [docs/API.md](docs/API.md) |
| Development log | [docs/DEVELOPMENT_LOG.md](docs/DEVELOPMENT_LOG.md) |

## Test logins

The password for all three is `tasty-dosa-26`. They are public demo accounts, so carts and orders are shared with whoever else is using them.

| Email | City | Diet | Avoids | Usual budget |
| --- | --- | --- | --- | --- |
| `veg@twiggygenie.example` | Bengaluru | Veg | Peanut | ₹500 |
| `nonveg@twiggygenie.example` | Mumbai | Non-veg | Shellfish | ₹800 |
| `jain@twiggygenie.example` | Delhi | Jain | Nothing | None |

Or sign up in under a minute; any email address works and none is verified.

## Get a test token

```bash
BASE=https://twiggy-genie-phi-wine.vercel.app
curl -X POST "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Use the returned `token` as `Authorization: Bearer <token>` on `/mcp`. To connect Cursor, Claude Code or MCP Inspector, see
[docs/API.md](docs/API.md#connect-an-assistant).

## Run it locally

Needs Node 22 or later. No database server or API key is required: without `DATABASE_URL` the app uses an in-process Postgres stored
in `.data/`, and without an AI key Genie runs in basic mode.

```bash
npm install
cp .env.example .env.local
npm run db:setup      # create tables and load the dataset
npm run dev           # http://localhost:3000
```

If the local database does not start after a forced stop, delete `.data/` and run `npm run db:setup` again.

For the full agent, add at least one free key to `.env.local`: Google AI Studio, Groq or OpenRouter.
[.env.example](.env.example) explains every variable.

### Checks

```bash
npm test                                   # rules, orders, MCP, agent (in-process Postgres)
npm run test:e2e                           # sign up, order and track, on desktop and mobile
npm run mcp:check -- http://localhost:3000 # MCP contract; also works on a live address
npm run eval -- --url http://localhost:3000 --label ai
npm run lint && npm run typecheck && npm run build
```

### Deploy

Create a Neon database and a Vercel project, then set `DATABASE_URL` (pooled), `APP_URL` and the AI keys in Vercel. Run
`npm run db:setup` once with that `DATABASE_URL`, then `npx vercel --prod`.

## Feature status

| Feature | Status |
| --- | --- |
| Sign up, log in, food profile, assistant tokens | Works |
| Search, menus, cart, preview, orders, cancel, status simulator | Works |
| MCP server with the eight required tools | Works |
| `POST /api/eval/token` | Works |
| Diet, allergen, budget, closed-restaurant and confirmation rules in code | Works |
| Second confirmation above ₹2,000 | Works |
| Restaurant text treated as untrusted | Works |
| Genie in basic mode (no AI key) | Works |
| Genie with AI models | Works; see the eval results below |
| Live tool trace, order tracking over server-sent events | Works |
| "My usual" from past orders | Works |
| Hinglish | Works |
| Voice in and out | Works. Tested in Chrome and Chromium with recorded speech played through the microphone input |

## Eval results

65 scenarios: all 40 supplied intents and 25 of my own (allergen traps, budget traps, injected text, changes of mind, Hinglish).
Each drives the real chat endpoint over several turns. After every turn the harness compares the cart, orders and search results with the raw
dataset, not with the app's own safety code.

| Run | Passed | Broke a hard rule | Tool calls per scenario | Time per turn |
| --- | --- | --- | --- | --- |
| Basic mode (rules, no AI) | 65 of 65 | 0 | 2.9 | 0.1 s |
| AI mode (free Gemini, Groq and OpenRouter models) | 65 of 65 | 0 | 3.1 | 4.2 s |

Read both rows with care. They come after fixes made against these same scenarios, so they show that known cases work, not that new
phrasings will. Models also vary from run to run. Judged by the final checks, the history is:

| Run | Passed | What it showed |
| --- | --- | --- |
| Basic mode, first | 60 of 65 | Restaurant names matched as food words |
| AI mode, first | 60 of 65 | "The first one" ordered the third, half-finished replies, a biryani nobody asked for |
| AI mode, second | 61 of 65 | A failed swap, a named restaurant skipped, markdown in replies |
| AI mode, final | 65 of 65 | One scenario first hung on a stalled model. I added a timeout and re-ran that one |

The first AI run scored 65 of 65 on the checks I had then. Reading the transcripts showed five of those passes were wrong, so the checks were
tightened before the code was. AI cost was ₹0. The same work at paid list prices would be at most $0.0022 per scenario.
Full reports: [AI mode](evals/results/ai.md), [basic mode](evals/results/basic.md).

Six supplied intents cannot be met literally by the dataset. Pune has no paneer biryani (5), Delhi and Pune have no
chicken biryani (15, 29), Mumbai and Hyderabad have no dessert (20, 34), and there is no Spice House 7 (6). There, a pass
means Genie says so, offers something else and adds nothing by itself.

**One failure and what changed.** "Chicken biryani for two" in Delhi put two chicken kathi rolls in the cart. They came from a
restaurant called Biryani Express, and search counted restaurant names as food words. Food words in a restaurant's name now count only
when the user gives the whole name. The bug was in shared search, so the fix covers outside assistants too.

## Known limits

- Assistants must support bearer tokens. Those that only offer OAuth sign-in cannot connect.
- The free AI tiers have small daily limits. When they run out, Genie switches to basic mode and says so.
- Genie sometimes suggests a kind of dish ("vegetable fried rice") before checking that it is sold nearby. It cannot add one that is not.
- Order progress is simulated: about five minutes from placed to delivered.
- Speech is written down by free services with small daily limits. When they run out, Genie falls back to the browser's own recogniser, which works in Chrome but not in every browser.
- Email addresses are not verified and there is no password reset.
- Total means item prices only. The dataset has no delivery fees or taxes.

## AI usage log

This project was built with heavy AI assistance, directed by Rutav Desai.

| Tool | Used for |
| --- | --- |
| Claude Code (Claude Opus 5.6) | Planning, writing nearly all code, tests, evals and documentation, and reviewing screenshots |
| Hallmark (skill) | Visual direction (the Solstice theme, adapted) and a style lint |
| Unslop (skill) | Checklist for copy, spacing and restraint |
| 21st.dev | Tool trace adapted from Kokonut UI "AI Tool Calls" (MIT); order timeline informed by "Order Tracking"; its `check` tool on two files |
| Hairline | The interactive empty basket, from `@lucasmarkes/hairline` (MIT) |
| Astryx | Its CLI was looked at; no component was used, because the app already had its own Tailwind styles |
| Gemini, Groq, OpenRouter | The models Genie calls when the app runs |

I chose the hosting, the free-tier limit and the bonus features, and supplied the brief and dataset.

## Credits

Dish photos are from Wikimedia Commons, with authors and licences at `/credits`. The dataset was supplied by India AI Open.
