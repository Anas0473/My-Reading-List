export function getEditionIsbns(record: { isbn_13?: unknown; isbn_10?: unknown }): string[] {
  const firstIsbn = (values: unknown) => Array.isArray(values)
    ? values.find((value): value is string => typeof value === 'string' && value.trim() !== '')?.trim()
    : undefined;

  return [...new Set([firstIsbn(record.isbn_13), firstIsbn(record.isbn_10)]
    .filter((isbn): isbn is string => isbn !== undefined))];
}

export function getEditionPageCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}
