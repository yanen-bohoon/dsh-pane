// Pure text helpers shared by the panel views.

export function splitSearchText(text, search) {
  const source = typeof text === 'string' ? text : String(text ?? '');
  const term = typeof search === 'string' ? search.trim() : '';
  if (term === '') return [{ text: source, hit: false }];
  const lowerSource = source.toLowerCase();
  const lowerTerm = term.toLowerCase();
  const parts = [];
  let start = 0;
  let index = lowerSource.indexOf(lowerTerm);
  while (index >= 0) {
    if (index > start) parts.push({ text: source.slice(start, index), hit: false });
    parts.push({ text: source.slice(index, index + term.length), hit: true });
    start = index + term.length;
    index = lowerSource.indexOf(lowerTerm, start);
  }
  if (start < source.length) parts.push({ text: source.slice(start), hit: false });
  return parts;
}
