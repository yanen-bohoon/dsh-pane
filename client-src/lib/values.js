// Primitive normalisation shared by the Client state modules.

export function textValue(value) {
      if (typeof value === 'string') return value.trim();
      if (value === null || value === undefined) return '';
      return String(value).trim();
    }
