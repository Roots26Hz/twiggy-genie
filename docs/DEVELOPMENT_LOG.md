# Development log

What was built, in order, and what went wrong on the way. All work was done on 26 December 2026 with Claude Code; see the AI usage log
in the README.

1. **Data and rules.** Schema, seed, diet and allergen checks, ETA, cart. The dataset turned out to have eight restaurants with
   instructions hidden in their descriptions, nine closed restaurants, and six sample intents that no menu can satisfy.
2. **Orders.** Confirmation ids tied to a hash of the cart, consumed in the same transaction that creates the order. As a check on the
   tests, I broke the allergen, replay, ownership and ₹2,000 rules one at a time; each break made tests fail.
3. **MCP server.** Eight tools on Streamable HTTP, checked with a scripted official client and with MCP Inspector.
4. **Genie.** The model gets seven tools; `place_order` is held back and run by code after a clear yes. Providers are tried in turn, with
   a rule-based mode behind them.
5. **Web app.** Chat, results and cart side by side on desktop; tabs and a cart sheet on mobile.
6. **Evals.** 65 multi-turn scenarios over HTTP.

## Bugs worth remembering

| Found by | Problem | Fix |
| --- | --- | --- |
| Test | Asking for "Spice House 7", which does not exist, ordered from another restaurant | A named restaurant matches exactly or not at all |
| Test | The tool trace showed the model's arguments, not the ones sent after limits were attached | Trace the final arguments |
| Eval | "Chicken biryani" matched rolls from Biryani Express, and "dessert" matched seafood at Sweet Point | Food words in restaurant names count only with the full name |
| Eval | "Paneer butter masala from Tadka Express 33" ordered that place's top dish instead | Look for the dish inside the named restaurant |
| Browser test | Review order from a menu page opened the chat but sent nothing | Send after the page has mounted |
| Browser test | Repeated runs hit the sign-up limit | The limit was right; local test runs now act as separate visitors |
| Screenshots | Starter suggestions named dishes the user's city does not sell | Suggestions come from nearby menus |
