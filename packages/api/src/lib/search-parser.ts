export interface ParsedQuery {
  shortId: string | null;
  creatorHandle: string | null;
  terms: string;
}

export function parseSearchQuery(raw: string): ParsedQuery {
  const input = raw.trim();
  if (!input) {
    return { shortId: null, creatorHandle: null, terms: '' };
  }

  // Exact ID lookup: "#d53axc"
  const idMatch = input.match(/^#([a-z0-9]{4,12})$/i);
  if (idMatch) {
    return {
      shortId: idMatch[1].toLowerCase(),
      creatorHandle: null,
      terms: '',
    };
  }

  // Extract optional "@handle" anywhere in the query
  let creatorHandle: string | null = null;
  const withoutHandle = input
    .replace(/(?:^|\s)@([a-z0-9_]{3,20})\b/i, (_match, handle: string) => {
      creatorHandle = handle.toLowerCase();
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();

  return {
    shortId: null,
    creatorHandle,
    terms: withoutHandle,
  };
}