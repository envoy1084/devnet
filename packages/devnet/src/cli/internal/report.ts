/**
 * Plain-text output: aligned tables and bigint-safe JSON.
 *
 * @since 0.0.1
 */

/**
 * Renders rows as a table with a header, columns padded to their widest cell.
 *
 * @internal
 */
export const table = (header: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): string => {
  const widths = header.map((title, column) => Math.max(title.length, ...rows.map((row) => (row[column] ?? "").length)))
  const line = (cells: ReadonlyArray<string>) =>
    cells.map((cell, column) => (column === cells.length - 1 ? cell : cell.padEnd(widths[column]!))).join("  ")
  return [line(header), ...rows.map(line)].join("\n")
}

/**
 * JSON with bigints as decimal strings, indented.
 *
 * @internal
 */
export const json = (value: unknown): string =>
  JSON.stringify(value, (_key, field) => (typeof field === "bigint" ? field.toString() : field), 2)
