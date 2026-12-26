export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export const clock = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(iso));

export const dayAndTime = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(iso));

export const allergenName = (a: string) => ({ tree_nut: "tree nuts", peanut: "peanuts" })[a] ?? a;

export const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const dishSlug = (name: string) =>
  name.toLowerCase().replace(/\(.*?\)/g, "").trim().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");

export const STATUS_LABEL = {
  PLACED: "Order placed",
  ACCEPTED: "Accepted by the restaurant",
  PREPARING: "Being cooked",
  OUT_FOR_DELIVERY: "On the way",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
} as const;
