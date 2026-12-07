// Primitive normalisation shared by the Client state modules.

export function textValue(value) {
      if (typeof value === 'string') return value.trim();
      if (value === null || value === undefined) return '';
      return String(value).trim();
    }

/** Split a comma-separated filter string into lower-cased, non-empty terms. */
export function splitFilterTerms(value) {
      if (typeof value !== 'string') return [];
      return value.split(',')
        .map(term => term.trim().toLowerCase())
        .filter(term => term.length > 0);
    }
