// Cross-view UI state that belongs to no model.
//
// `activeSearchInput` remembers the search box the panel last rendered so the
// terminal pane can restore focus after a re-render. It is intentionally a
// plain binding rather than a store: only two views touch it.

export let activeSearchInput = null;
