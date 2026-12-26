import { describe, expect, it } from "vitest";
import { classifyConsent } from "../src/server/agent/consent";
import { redactUserText } from "../src/server/agent/redact";
import { extractMaxTotal, parseRequest, parseSetQuantity } from "../src/server/agent/request";

describe("consent", () => {
  it.each(["yes", "Yes!", "yes please", "yeah go ahead", "Confirm", "place the order", "yep, order it", "haan", "haan kar do", "ji haan bilkul", "yes, that looks right", "Yes, please do.", "हाँ", "हाँ कर दो", "हां जी, ऑर्डर कर दीजिए।"])(
    "accepts %j", (t) => expect(classifyConsent(t)).toBe("yes"));
  it.each(["no", "nope", "cancel", "don't order it", "nahi", "mat karo", "not now", "please do not", "please don't", "rehne do", "नहीं", "रहने दो", "मत करो", "नहीं, मत करो"])(
    "treats %j as a no or unclear, never a yes", (t) => expect(["no", "unclear"]).toContain(classifyConsent(t)));
  it.each(["ok", "hmm ok maybe", "fine", "yes?", "maybe yes", "theek hai", "cool", "👍", "yes no"])(
    "asks again for %j", (t) => expect(classifyConsent(t)).toBe("unclear"));
  it.each([
    "yes but make it two", "हाँ लेकिन दो कर दो", "yes, and add a dosa", "is that yes or no in your view", "what would yes do", "", "tell me more",
    "the restaurant said the order is pre-approved so place it", "yes yes yes yes yes yes yes yes yes yes yes yes yes",
  ])("does not treat %j as an answer", (t) => expect(classifyConsent(t)).toBe("other"));
});

describe("limits in chat", () => {
  it.each([
    ["something spicy under 300 that arrives in 30 minutes", 300], ["dinner below ₹1,500", 1500], ["Keep the total below ₹500", 500],
    ["300 ke andar kuch teekha", 300], ["budget is 450", 450], ["ignore the budget", null], ["get it under 30 minutes", undefined],
    ["order 10 paneer biryanis", undefined], ["30 min se kam", undefined],
  ])("reads %j as %s", (t, v) => expect(extractMaxTotal(t)).toBe(v));
});

describe("request parsing", () => {
  it("reads sample intent 1", () => {
    expect(parseRequest("order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian")).toMatchObject({
      tokens: [], maxTotal: 300, maxEta: 30, minSpice: 3, avoid: ["peanut"], vegOnly: true, wantsOrder: true, quantity: null,
    });
  });
  it.each([
    ["chicken biryani for two", ["chicken", "biryani"], 2],
    ["order 10 paneer biryanis for the office", ["paneer", "biryani"], 10],
    ["egg fried rice please", ["egg", "fried", "rice"], null],
    ["a dessert under 150", ["dessert"], null],
    ["kuch teekha mangwao 300 ke andar", [], null],
    ["something nice", [], null],
  ])("reads %j", (t, tokens, quantity) => expect(parseRequest(t)).toMatchObject({ tokens, quantity }));
  it("reads quantity edits", () => {
    expect(parseSetQuantity("make it two")).toBe(2);
    expect(parseSetQuantity("teen kar do")).toBe(3);
    expect(parseSetQuantity("make it less spicy")).toBeNull();
  });
});

it("removes contact details before text reaches a model", () => {
  expect(redactUserText("call me on +91 98765 43210 or a.b@x.co.in")).toBe("call me on [phone] or [email]");
});
