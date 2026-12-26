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
7. **Deployment.** Vercel and Neon. On the live address: the MCP contract check, MCP Inspector, and the browser tests on desktop and mobile.
   On a throwaway Neon branch: 12 users each sent five simultaneous `place_order` calls, and each got exactly one order. Faked
   `x-forwarded-for` headers did not get around the login limiter's address check.
8. **Real models.** See the README for results. Reading the transcripts found more than the pass marks did.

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
| Reading transcripts | Genie suggested restaurants that do not exist | Firmer prompt, and an eval check that every name in a reply is in the dataset |
| Reading transcripts | It added a dish twice by calling tools in parallel | Tool calls run in order; a repeated add is ignored |
| Reading transcripts | "The first one" ordered from the third restaurant it had named | Options are re-ordered to match the reply |
| Reading transcripts | A dropped connection left half a word on screen, and the eval still passed | Replies are held until complete, then retried; the eval now fails on this |
| Reading transcripts | A bare "yes" as the first message picked a biryani | Code asks what the user wants |
| Reading transcripts | An English message got a Hinglish reply | Code decides the reply language |
| Eval | A swap removed the wrong id, ignored the error and showed a bill for both dishes | No bill is shown until a failed cart change is corrected |
| Eval | A non-veg diner was told a veg menu did not suit them | The prompt says "eats everything, veg and non-veg" |
| Eval | A model stalled mid-reply and the chat hung | A stream silent for 10 seconds counts as a dropped connection |
| Trying it by hand | Voice did nothing in some browsers. The test had replaced the recogniser, so it could not notice | Record in the browser and transcribe on the server; test with real audio through the microphone input |
| Reading the consent code | "हाँ कर दो" in Hindi script was not taken as a yes | Added Hindi-script phrases |
