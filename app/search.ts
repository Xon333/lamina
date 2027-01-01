export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function matchesSearch(query: string, values: readonly (string | undefined)[]): boolean {
  const tokens = normalizeSearchText(query).split(' ').filter(Boolean);
  const text = normalizeSearchText(values.filter(Boolean).join(' '));
  return tokens.every((token) => text.includes(token));
}

export function searchRank(query: string, values: readonly (string | undefined)[]): number {
  const normalized = normalizeSearchText(query);
  if (!normalized) return 2;
  const labels = values.filter((value): value is string => !!value).map(normalizeSearchText);
  if (labels.some((value) => value === normalized)) return 0;
  return labels.some((value) => value.startsWith(normalized)) ? 1 : 2;
}
