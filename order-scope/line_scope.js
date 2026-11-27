/* Compare an approved partial cancellation with a proposed edit. No external calls. */
(function (root) {
  "use strict";

  function identifier(value) {
    return typeof value === "string" && value.length > 0 && value.trim() === value;
  }

  function wholeUnits(line) {
    if (!line || line.quantity_unit != null || line.measurement_unit != null) return null;
    const raw = line.quantity;
    if (typeof raw !== "number" && !(typeof raw === "string" && /^[1-9]\d*$/.test(raw))) return null;
    const count = Number(raw);
    return Number.isSafeInteger(count) && count > 0 ? count : null;
  }

  function quantities(lines) {
    if (!Array.isArray(lines) || !lines.length) return null;
    const result = new Map();
    for (const line of lines) {
      const count = wholeUnits(line);
      if (count === null || !identifier(line.uid) || result.has(line.uid)) return null;
      result.set(line.uid, count);
    }
    return result;
  }

  function compareLineScope(order, approved, proposed) {
    if (!order || !identifier(order.id) || !Number.isSafeInteger(order.version) || order.version < 1) {
      return {code: "verify", reason: "invalid_order"};
    }
    const available = quantities(order.line_items);
    if (!available) return {code: "verify", reason: "invalid_or_measured_order_lines"};
    const scopes = [];
    for (const request of [approved, proposed]) {
      if (!request || request.orderId !== order.id || request.version !== order.version) {
        return {code: "verify", reason: "order_or_version_mismatch"};
      }
      if (!["none", "partial", "full"].includes(request.refund)) {
        return {code: "verify", reason: "unknown_refund_intent"};
      }
      const selected = quantities(request.lines);
      if (!selected) return {code: "verify", reason: "invalid_or_empty_selection"};
      for (const [uid, count] of selected) {
        if (!available.has(uid) || count > available.get(uid)) {
          return {code: "verify", reason: "line_or_quantity_not_available"};
        }
      }
      scopes.push(selected);
    }
    const [allowed, requested] = scopes;
    if (allowed.size !== requested.size || [...allowed].some(([uid, count]) => requested.get(uid) !== count)) {
      return {code: "confirm", reason: "line_identity_or_quantity_changed"};
    }
    if (proposed.refund !== "none") return {code: "separate_refund", reason: "money_requires_its_own_approval"};
    if (approved.refund !== proposed.refund) return {code: "confirm", reason: "refund_intent_changed"};
    return {code: "matches", reason: "exact_line_scope_no_refund"};
  }

  function comparePaidQuantityEdit(order, approved, proposed, refundHandling) {
    const scope = compareLineScope(order, approved, proposed);
    if (scope.code !== "matches") return scope;
    const currentLines = new Map(order.line_items.map(line => [line.uid, line]));
    for (const selected of proposed.lines) {
      const current = currentLines.get(selected.uid);
      const editable = current.editableQuantity;
      if (!Number.isSafeInteger(editable) || editable < 0 || editable > wholeUnits(current)) {
        return {code: "verify", reason: "editable_quantity_unknown"};
      }
      if (wholeUnits(selected) > editable) {
        return {code: "verify", reason: "exceeds_editable_quantity"};
      }
    }
    if (refundHandling === "separate") return scope;
    if (refundHandling === "automatic") {
      return {code: "automatic_refund", reason: "quantity_reduction_refunds_difference"};
    }
    return {code: "check_setting", reason: "unverified_refund_handling"};
  }

  root.compareLineScope = compareLineScope;
  root.comparePaidQuantityEdit = comparePaidQuantityEdit;
  if (typeof module !== "undefined" && module.exports) module.exports = {compareLineScope, comparePaidQuantityEdit};
})(globalThis);
