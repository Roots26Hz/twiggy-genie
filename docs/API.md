# API reference

One app serves the web pages, the REST API and the MCP server. Both interfaces call the same
functions in `src/server/domain`, so a rule cannot hold in one and not the other.

## Authentication

| Caller | How |
| --- | --- |
| Browser | `twiggy_session` cookie: httpOnly, SameSite=Lax, Secure in production. Writes also need a same-origin `Origin` header. |
| Assistant or script | `Authorization: Bearer <token>` on `/mcp` and on the REST routes marked "token" |

Create a token on the Account page. It lasts 90 days, can be revoked, and is stored only as a SHA-256 hash.
The user always comes from the credential. No route or tool accepts a user id.

### `POST /api/eval/token`

Creates a fresh user with this profile. No login needed. 500 requests an hour per address.

```bash
curl -X POST "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"twg_...","token_type":"Bearer","expires_at":"..."}
```

`diet` is `veg`, `jain`, `eggetarian` or `nonveg`. `allergens` accepts dataset names and everyday words
(`milk`, `nuts`, `prawn`). `budget` is optional.

## MCP server: `/mcp`

Streamable HTTP, stateless, bearer token required. Every tool has typed input and output schemas and
returns both `structuredContent` and text. 

| Tool | Input | Notes |
| --- | --- | --- |
| `search_restaurants` | `query`, `cuisine`, `veg_only`, `max_price`, `min_rating`, `max_eta_minutes`, `min_spice`, `max_spice`, `avoid_allergens`, `sort`, `limit`, `offset` (all optional) | Open restaurants in the user's city, with dishes this user can eat. `excluded_counts` and `notes` say what was left out and why. |
| `get_menu` | `restaurant_id` | Safe dishes, plus `excluded` with a reason for each. |
| `add_to_cart` | `dish_id`, `quantity`, `mode` (`add` or `set`), `avoid_allergens`, `max_total`, `replace_cart`, `accept_unverified_allergens` | `set` gives an exact quantity; `set` with 0 removes. |
| `view_cart` | none | Items, total, budget status, ETA. |
| `preview_order` | none | Items, prices, total, address, ETA and a `confirmation_id` valid for 10 minutes. |
| `place_order` | `confirmation_id` | Works once. Above ₹2,000 the first call returns `second_confirmation_required` and a new id. |
| `track_order` | `order_id` (optional, defaults to the latest) | Status and timeline. |
| `cancel_order` | `order_id` | Only while PLACED or ACCEPTED. |

A refused action comes back as a tool error whose body is `{"error":{"code","message",...}}`.

### Connect an assistant

```bash
# Claude Code
claude mcp add --transport http twiggy "$BASE/mcp" --header "Authorization: Bearer $TOKEN"

# MCP Inspector: choose Streamable HTTP, enter $BASE/mcp, add the same header
npx @modelcontextprotocol/inspector
```

Cursor (`.cursor/mcp.json`):

```json
{ "mcpServers": { "twiggy": { "url": "https://YOUR-APP/mcp", "headers": { "Authorization": "Bearer YOUR_TOKEN" } } } }
```

Clients that only support OAuth sign-in cannot connect directly. See Known limits in the README.

## REST

| Method and path | Auth | What it does |
| --- | --- | --- |
| `POST /api/auth/signup`, `/login`, `/logout` | none | Account and session cookie |
| `GET /api/me` | cookie or token | Profile |
| `PATCH /api/me` | cookie | Update profile |
| `GET`, `POST /api/tokens`, `DELETE /api/tokens/:id` | cookie | List, create, revoke assistant tokens |
| `GET /api/restaurants` | cookie or token | Search; same filters as `search_restaurants`, paginated with `limit` and `offset` |
| `GET /api/restaurants/:id/menu` | cookie or token | Menu |
| `GET /api/dishes/:id` | cookie or token | One dish, with whether this user can have it |
| `GET`, `POST`, `DELETE /api/cart` | cookie or token | View, add (same body as `add_to_cart`), empty |
| `PUT`, `DELETE /api/cart/items/:dishId` | cookie or token | Set `{ "quantity": n }`, remove |
| `POST /api/orders/preview` | cookie or token | Preview and confirmation id |
| `POST /api/orders` | cookie or token | `{ "confirmation_id" }`. 201 when placed, 202 when a second confirmation is needed |
| `GET /api/orders`, `GET /api/orders/:id` | cookie or token | Own orders only; paginated |
| `POST /api/orders/:id/cancel` | cookie or token | Cancel |
| `GET /api/orders/:id/stream` | cookie or token | Server-sent events, one per status change |
| `POST /api/chat` | cookie or token | `{ "text", "conversation_id"? }`. Streams Genie's reply and tool calls |
| `GET /api/conversations`, `/api/conversations/:id` | cookie or token | Own chats |
| `GET /api/health` | none | Database check |

### Errors

`{"error":{"code":"ALLERGEN_BLOCKED","message":"..."}}`

| Status | Codes |
| --- | --- |
| 400 | `VALIDATION` |
| 401, 403, 404 | `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND` |
| 409 | `CONFLICT`, `RESTAURANT_CLOSED`, `CART_HAS_OTHER_RESTAURANT`, `CART_EMPTY`, `CONFIRMATION_USED`, `CART_CHANGED`, `USER_CONFIRMATION_REQUIRED`, `NOT_CANCELLABLE` |
| 410 | `CONFIRMATION_EXPIRED` |
| 422 | `ALLERGEN_BLOCKED`, `DIET_BLOCKED`, `ALLERGEN_UNVERIFIABLE`, `OUT_OF_DELIVERY_AREA`, `BUDGET_EXCEEDED`, `CONFIRMATION_INVALID` |
| 429 | `RATE_LIMITED` |
