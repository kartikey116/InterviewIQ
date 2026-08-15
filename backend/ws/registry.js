/**
 * In-memory WebSocket client registry.
 * Maps userId → WebSocket instance.
 *
 * This is intentionally simple: one active WS connection per user.
 * If the user opens multiple tabs, the latest connection wins.
 */

const clients = new Map();

/** Register or replace a user's WS connection. */
export function registerWsClient(userId, ws) {
  clients.set(userId, ws);
}

/** Remove a user's WS connection on disconnect. */
export function unregisterWsClient(userId) {
  clients.delete(userId);
}

/** Retrieve a user's active WS connection (or undefined). */
export function getWsClient(userId) {
  return clients.get(userId);
}
