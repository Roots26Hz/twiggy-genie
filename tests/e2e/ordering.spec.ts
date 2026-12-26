import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

const password = randomUUID();
const shots = process.env.E2E_SHOTS;

async function shot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}/${test.info().project.name}-${name}.png` });
}

async function signUp(page: Page, options: { allergy?: string } = {}) {
  await page.goto("/signup");
  await page.getByLabel("Name").fill("Test Diner");
  await page.getByLabel("Email").fill(`e2e-${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill(password);
  await page.getByLabel("Area").selectOption("Indiranagar");
  await page.getByLabel("Flat, building and street").fill("12 Test Street");
  if (options.allergy) await page.getByText(options.allergy, { exact: true }).click();
  await shot(page, "signup");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/genie/);
}

async function say(page: Page, text: string) {
  await page.getByLabel("Message to Genie").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

test("sign up, order through Genie, track and cancel", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  await signUp(page, { allergy: "Peanuts" });
  await expect(page.getByRole("heading", { name: "What are you in the mood for?" })).toBeVisible();
  await shot(page, "genie-empty");

  await say(page, "order a masala dosa under 400");
  const yes = page.getByRole("button", { name: "Yes, place order" });
  await expect(yes).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText("12 Test Street, Indiranagar, Bengaluru").last()).toBeVisible();
  await shot(page, "genie-preview");

  await yes.click();
  await expect(page.getByRole("link", { name: "See the full order" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("in cart")).toHaveCount(0);
  await shot(page, "genie-placed");

  await page.getByRole("link", { name: "See the full order" }).click();
  await expect(page).toHaveURL(/\/orders\/TW/);
  await shot(page, "order");
  await page.getByRole("button", { name: "Cancel order" }).click();
  await page.getByRole("button", { name: "Yes, cancel" }).click();
  await expect(page.getByText("Cancelled", { exact: true }).last()).toBeVisible();
  expect(errors).toEqual([]);
});

test("order status moves by itself while the page is open", async ({ page }) => {
  await signUp(page);
  await say(page, "order a masala dosa");
  await page.getByRole("button", { name: "Yes, place order" }).click({ timeout: 45_000 });
  await page.getByRole("link", { name: "See the full order" }).click();
  await expect(page.locator('[aria-current="step"]')).toContainText("Order placed");
  await expect(page.locator('[aria-current="step"]')).toContainText("Accepted by the restaurant", { timeout: 40_000 });
});

test("browse a menu, edit the cart by hand and review with Genie", async ({ page }) => {
  await signUp(page);
  await page.getByRole("link", { name: "Restaurants", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Restaurants in Bengaluru" })).toBeVisible();
  await shot(page, "restaurants");
  await page.goto("/restaurants/R001");
  await page.getByRole("button", { name: "Add Mysore Masala Dosa to cart" }).first().click();
  await page.getByRole("button", { name: "One more Mysore Masala Dosa" }).first().click();
  await expect(page.getByText("₹686").filter({ visible: true }).first()).toBeVisible();
  await shot(page, "menu");
  await page.getByRole("button", { name: "Review order" }).click();
  await expect(page.getByRole("button", { name: "Yes, place order" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Not yet" }).click();
  await expect(page.getByText("nothing was ordered")).toBeVisible();
  await page.reload();
  await expect(page.getByText("nothing was ordered")).toBeVisible();
});

test("account changes and assistant tokens", async ({ page, request, baseURL }) => {
  await signUp(page);
  await page.goto("/account");
  await page.getByText("Jain", { exact: true }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved. Genie will use this from now on.")).toBeVisible();
  await page.getByLabel("Which assistant is this for?").fill("Inspector");
  await page.getByRole("button", { name: "Create token" }).click();
  const token = await page.locator("code", { hasText: /^twg_/ }).innerText();
  await shot(page, "account");
  const call = () =>
    request.post(`${baseURL}/mcp`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json, text/event-stream" },
      data: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
    });
  expect((await call()).status()).toBe(200);
  await page.getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByText("No tokens yet.")).toBeVisible();
  expect((await call()).status()).toBe(401);
});

test("signed-out visitors and strangers see nothing private", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await shot(page, "landing");
  for (const path of ["/genie", "/orders", "/account", "/restaurants"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
  }
  await signUp(page);
  const response = await page.goto("/orders/ORD-DOESNOTEXIST");
  expect(response?.status()).toBe(404);
});
