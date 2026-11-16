/** Shallow key mapping between local camelCase rows and server snake_case rows. */
const mapKeys = (row: object, f: (k: string) => string): any =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [f(k), v]))

export const toSnake = (row: object) => mapKeys(row, (k) => k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase()))

// Only an underscore between two word chars is a separator; a leading `_` (local-only fields) is kept.
export const toCamel = (row: object) =>
  mapKeys(row, (k) => k.replace(/([a-z0-9])_([a-z0-9])/g, (_, a, b) => a + b.toUpperCase()))
