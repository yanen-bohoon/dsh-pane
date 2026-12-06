// Empty snapshot used as the initial state of Client models.

export const EMPTY_SNAPSHOT = Object.freeze({
      status: 'idle',
      ports: Object.freeze([]),
      error: null,
      selectedStableId: null,
      lastUpdated: null,
    });
