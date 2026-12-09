/**
 * Predicates over a check's structured received value, for twins whose wrong
 * value is not a single string. Each returns `true` when the received value is
 * exactly the wrong result the fault served, or the reason it is not.
 */

/**
 * Journey 5: the received order list (texts like "#12") must be non-empty,
 * list the control order #control, and not list the target order #target.
 * That proves the page rendered this customer's real history and only the
 * faulted order is missing.
 */
export function orderListDroppedTarget(order: { control: number; target: number }) {
  return (received: unknown): true | string => {
    if (!Array.isArray(received) || !received.every((t) => typeof t === "string")) return "the received value is not a list of order numbers";
    const list = received.map((t) => t.trim());
    if (list.length === 0) return "the received order list is empty";
    if (!list.includes(`#${order.control}`)) return `the received order list does not contain the control order #${order.control}`;
    if (list.includes(`#${order.target}`)) return `the received order list still contains the target order #${order.target}`;
    return true;
  };
}
