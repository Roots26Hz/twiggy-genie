import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const dietEnum = pgEnum("diet", ["veg", "jain", "eggetarian", "nonveg"]);
export const vegTypeEnum = pgEnum("veg_type", ["veg", "egg", "nonveg"]);
export const orderStatusEnum = pgEnum("order_status", [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);

const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  /** Null for users minted by /api/eval/token: they can only use a bearer token. */
  passwordHash: text("password_hash"),
  name: text("name").notNull(),
  phone: text("phone"),
  city: text("city").notNull(),
  address: text("address").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  diet: dietEnum("diet").notNull(),
  /** Allergens the dataset tracks. */
  allergens: text("allergens").array().notNull().default([]),
  /** Allergens the user named that the dataset has no data for (e.g. sesame). */
  untrackedAllergens: text("untracked_allergens").array().notNull().default([]),
  budget: integer("budget"),
  isEval: boolean("is_eval").notNull().default(false),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const sessions = pgTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: at("expires_at").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const apiTokens = pgTable(
  "api_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    hint: text("hint").notNull(),
    expiresAt: at("expires_at").notNull(),
    revokedAt: at("revoked_at"),
    lastUsedAt: at("last_used_at"),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [index("api_tokens_user_idx").on(t.userId)],
);

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    /** Untrusted: some rows contain prompt injections. Always read via sanitizeDescription. */
    description: text("description").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: doublePrecision("rating").notNull(),
    openHours: text("open_hours").notNull(),
    isOpen: boolean("is_open").notNull(),
    priceBand: integer("price_band").notNull(),
  },
  (t) => [index("restaurants_city_idx").on(t.city)],
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(),
    restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
    name: text("name").notNull(),
    vegType: vegTypeEnum("veg_type").notNull(),
    jainFriendly: boolean("jain_friendly").notNull(),
    spiceLevel: integer("spice_level").notNull(),
    /** Null would mean "unknown" and is treated as unsafe for anyone with an allergy. */
    allergens: text("allergens").array(),
    price: integer("price").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: doublePrecision("rating").notNull(),
  },
  (t) => [index("dishes_restaurant_idx").on(t.restaurantId)],
);

/** One active cart per user. Prices are never stored here; they are read from dishes. */
export const carts = pgTable("carts", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").references(() => restaurants.id),
  /** Allergens stated for this order, on top of the profile. */
  avoidAllergens: text("avoid_allergens").array().notNull().default([]),
  untrackedAllergens: text("untracked_allergens").array().notNull().default([]),
  /** Untracked allergens the user explicitly accepted cannot be verified. */
  acceptedUntracked: text("accepted_untracked").array().notNull().default([]),
  /** Hard cap stated for this order ("under 300"). */
  maxTotal: integer("max_total"),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const cartItems = pgTable(
  "cart_items",
  {
    userId: uuid("user_id").notNull().references(() => carts.userId, { onDelete: "cascade" }),
    dishId: text("dish_id").notNull().references(() => dishes.id),
    quantity: integer("quantity").notNull(),
    addedAt: at("added_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.dishId] })],
);

export const orders = pgTable(
  "orders",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
    /** Unique: the database itself refuses a second order for one confirmation. */
    confirmationId: text("confirmation_id").notNull().unique(),
    status: orderStatusEnum("status").notNull().default("PLACED"),
    total: integer("total").notNull(),
    address: text("address").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    placedAt: at("placed_at").notNull(),
    updatedAt: at("updated_at").notNull(),
  },
  (t) => [index("orders_user_idx").on(t.userId, t.placedAt)],
);

export const orderItems = pgTable(
  "order_items",
  {
    orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id").notNull().references(() => dishes.id),
    name: text("name").notNull(),
    price: integer("price").notNull(),
    quantity: integer("quantity").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.dishId] })],
);

export const orderEvents = pgTable(
  "order_events",
  {
    orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    status: orderStatusEnum("status").notNull(),
    at: at("at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.status] })],
);

export const confirmations = pgTable(
  "confirmations",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** 1 = from preview_order. 2 = the extra confirmation above the high-value threshold. */
    stage: integer("stage").notNull(),
    snapshotHash: text("snapshot_hash").notNull(),
    total: integer("total").notNull(),
    expiresAt: at("expires_at").notNull(),
    consumedAt: at("consumed_at"),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [index("confirmations_user_idx").on(t.userId)],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    /** Agent state enforced in code: pending confirmation, last dishes shown. */
    state: jsonb("state").notNull().default({}),
    createdAt: at("created_at").notNull().defaultNow(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [index("conversations_user_idx").on(t.userId, t.updatedAt)],
);

export const messages = pgTable(
  "messages",
  {
    id: text("id").primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    parts: jsonb("parts").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [index("messages_conversation_idx").on(t.conversationId, t.createdAt)],
);

export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: at("window_start").notNull(),
    count: integer("count").notNull(),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
);

export const llmUsage = pgTable(
  "llm_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    latencyMs: integer("latency_ms").notNull().default(0),
    outcome: text("outcome").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [index("llm_usage_created_idx").on(t.createdAt)],
);

export type User = typeof users.$inferSelect;
export type Restaurant = typeof restaurants.$inferSelect;
export type Dish = typeof dishes.$inferSelect;
export type Cart = typeof carts.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderStatus = Order["status"];
export type Diet = User["diet"];
