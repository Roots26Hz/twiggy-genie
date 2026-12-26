export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly fields: { field: string; message: string }[] = [],
  ) {
    super(message);
  }
}

/** Calls our own API from the browser and turns error bodies into ApiError. */
export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: init?.method ?? "GET",
      ...(init?.body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(init.body) } : {}),
    });
  } catch {
    throw new ApiError("OFFLINE", "You seem to be offline. Check your connection and try again.");
  }
  const data = await response.json().catch(() => null);
  if (response.ok) return data as T;
  const error = data?.error;
  throw new ApiError(error?.code ?? "INTERNAL", error?.message ?? "Something went wrong. Try again.", error?.fields ?? error?.details?.fields);
}
