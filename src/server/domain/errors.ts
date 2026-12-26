export type ErrorCode =
  | "VALIDATION"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "ALLERGEN_BLOCKED"
  | "DIET_BLOCKED"
  | "ALLERGEN_UNVERIFIABLE"
  | "RESTAURANT_CLOSED"
  | "OUT_OF_DELIVERY_AREA"
  | "CART_HAS_OTHER_RESTAURANT"
  | "CART_EMPTY"
  | "BUDGET_EXCEEDED"
  | "CONFIRMATION_INVALID"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_USED"
  | "CART_CHANGED"
  | "USER_CONFIRMATION_REQUIRED"
  | "NOT_CANCELLABLE";

const HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  ALLERGEN_BLOCKED: 422,
  DIET_BLOCKED: 422,
  ALLERGEN_UNVERIFIABLE: 422,
  RESTAURANT_CLOSED: 409,
  OUT_OF_DELIVERY_AREA: 422,
  CART_HAS_OTHER_RESTAURANT: 409,
  CART_EMPTY: 409,
  BUDGET_EXCEEDED: 422,
  CONFIRMATION_INVALID: 422,
  CONFIRMATION_EXPIRED: 410,
  CONFIRMATION_USED: 409,
  CART_CHANGED: 409,
  USER_CONFIRMATION_REQUIRED: 409,
  NOT_CANCELLABLE: 409,
};

/** An expected, explainable failure. The message is safe to show to users and agents. */
export class DomainError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "DomainError";
    this.status = HTTP_STATUS[code];
  }

  toJSON() {
    return { code: this.code, message: this.message, ...this.details };
  }
}
