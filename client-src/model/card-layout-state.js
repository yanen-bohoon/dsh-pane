/**
 * Which workbench card is expanded, and whether the user has ever chosen.
 *
 * This is a value object rather than a store: it has no subscription and no
 * snapshot of its own, because every reader already runs inside a
 * `SerialLogModel` publish cycle. It exists so that state which several
 * domains write — the session list, the SSH login form, the history browser —
 * has one owner instead of living as two private fields on the workbench.
 *
 * `touched` separates "the user picked a card" from "nobody has chosen yet":
 * automatic selection may move `expandedId` only while `touched` is false, and
 * once the user collapses everything the default must not come back.
 */
export class CardLayoutState {
  #expandedId = null;
  #touched = false;

  get expandedId() {
    return this.#expandedId;
  }

  get touched() {
    return this.#touched;
  }

  set expandedId(value) {
    this.#expandedId = typeof value === 'string' && value !== '' ? value : null;
  }

  set touched(value) {
    this.#touched = value === true;
  }

  /** Expand a card because something asked for it (a link, a button, a reply). */
  requestExpand(cardId) {
    this.expandedId = cardId;
    this.#touched = true;
  }

  /** Expand only if the user has never picked a card. */
  requestDefault(cardId) {
    if (this.#touched) return false;
    this.expandedId = cardId;
    return true;
  }

  /** Replace the expanded card when the named card goes away. */
  releaseIfExpanded(cardId, fallback = null) {
    if (this.#expandedId !== cardId) return false;
    this.expandedId = fallback;
    this.#touched = this.#expandedId !== null;
    return true;
  }

  isExpanded(cardId) {
    return this.#expandedId === cardId;
  }
}
