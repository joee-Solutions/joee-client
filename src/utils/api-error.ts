import { shouldSuppressUserFacingApiError } from "@/framework/api-errors";

/**
 * Collects all error messages from an API error for display.
 * Handles: message, error, validationErrors, errors (array or record), and status-specific text.
 */
export function getApiErrorMessages(
  error: unknown,
  fallback = "Something went wrong. Please try again."
): string[] {
  if (shouldSuppressUserFacingApiError(error)) {
    return [];
  }
  const messages: string[] = [];
  const data = (error as any)?.response?.data;
  const status = (error as any)?.response?.status;

  const pushUnique = (raw: unknown) => {
    if (typeof raw !== "string") return;
    const s = raw.trim();
    if (!s) return;
    if (s === "backend_unreachable") return;
    if (!messages.includes(s)) messages.push(s);
  };

  if (data) {
    // Prefer validationErrors when present (common Nest/conflict payloads)
    if (typeof data.validationErrors === "string") {
      pushUnique(data.validationErrors);
    } else if (Array.isArray(data.validationErrors)) {
      for (const item of data.validationErrors) {
        if (typeof item === "string") pushUnique(item);
        else if (item?.message) pushUnique(item.message);
      }
    } else if (
      data.validationErrors &&
      typeof data.validationErrors === "object"
    ) {
      for (const val of Object.values(data.validationErrors as Record<string, unknown>)) {
        if (typeof val === "string") pushUnique(val);
        else if (Array.isArray(val)) {
          val.forEach((v) => typeof v === "string" && pushUnique(v));
        }
      }
    }

    // Single message
    if (typeof data.message === "string") pushUnique(data.message);

    // Alternate single error field (skip internal proxy codes)
    if (typeof data.error === "string") pushUnique(data.error);

    // Array of messages (e.g. validation errors)
    if (Array.isArray(data.errors)) {
      for (const item of data.errors) {
        if (typeof item === "string") pushUnique(item);
        else if (item?.message) pushUnique(item.message);
      }
    }
    // Record of field -> message (e.g. { name: "Name is required", code: "Code already exists" })
    if (data.errors && typeof data.errors === "object" && !Array.isArray(data.errors)) {
      for (const key of Object.keys(data.errors)) {
        const val = (data.errors as Record<string, unknown>)[key];
        if (typeof val === "string") pushUnique(val);
        else if (Array.isArray(val)) {
          val.forEach((v) => typeof v === "string" && pushUnique(v));
        }
      }
    }
  }

  // Status-based defaults only if we have no messages from body
  if (messages.length === 0 && status) {
    if (status === 403) messages.push("Access denied. You don't have permission for this action.");
    else if (status === 401) messages.push("Authentication failed. Please log in again.");
    else if (status === 400) messages.push("Invalid data. Please check your input.");
    else if (status === 409)
      messages.push("Cannot delete this resource because it is still in use.");
    else if (status >= 500) messages.push("Server error. Please try again later.");
  }

  // Generic error message (avoid raw axios status text when we can do better)
  if (messages.length === 0 && (error as Error)?.message) {
    const s = String((error as Error).message).trim();
    if (s && !/^Request failed with status code \d+$/i.test(s)) {
      messages.push(s);
    }
  }

  if (messages.length === 0) {
    if (status === 409) {
      messages.push("Cannot delete this resource because it is still in use.");
    } else {
      messages.push(fallback);
    }
  }
  return messages;
}

/**
 * Returns a single string with all error messages (one per line).
 */
export function getApiErrorMessagesString(
  error: unknown,
  fallback = "Something went wrong. Please try again."
): string {
  return getApiErrorMessages(error, fallback).join("\n");
}
