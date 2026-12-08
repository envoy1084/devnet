/**
 * A tar archive of files, as `PUT /containers/{id}/archive` takes it: ustar headers, each parent directory once, no
 * dependency.
 *
 * @since 0.0.1
 */

const block = 512
const encoder = new TextEncoder()

const octal = (value: number, width: number) => `${value.toString(8).padStart(width - 1, "0")}\0`

const header = (name: string, size: number, type: "0" | "5", mode: number) => {
  const bytes = new Uint8Array(block)
  const write = (text: string, offset: number) => bytes.set(encoder.encode(text), offset)
  // ustar splits a long path into a prefix (up to 155 bytes) and a name (up to 100).
  let prefix = ""
  let short = name
  if (encoder.encode(name).length > 100) {
    const cut = name.lastIndexOf("/", 155)
    prefix = name.slice(0, cut)
    short = name.slice(cut + 1)
  }
  write(short, 0)
  write(octal(mode, 8), 100)
  write(octal(0, 8), 108)
  write(octal(0, 8), 116)
  write(octal(size, 12), 124)
  write(octal(0, 12), 136)
  write("        ", 148)
  write(type, 156)
  write("ustar\0", 257)
  write("00", 263)
  write(prefix, 345)
  let sum = 0
  for (const byte of bytes) sum += byte
  write(`${sum.toString(8).padStart(6, "0")}\0 `, 148)
  return bytes
}

/**
 * A tar of `files` (absolute container path → contents), to extract at `/`.
 *
 * @internal
 */
export const tar = (files: Readonly<Record<string, string | Uint8Array>>): Uint8Array => {
  const parts: Array<Uint8Array> = []
  const directories = new Set<string>()
  for (const [path, contents] of Object.entries(files)) {
    const relative = path.replace(/^\/+/, "")
    const segments = relative.split("/").slice(0, -1)
    for (let depth = 1; depth <= segments.length; depth++) {
      const directory = `${segments.slice(0, depth).join("/")}/`
      if (directories.has(directory)) continue
      directories.add(directory)
      parts.push(header(directory, 0, "5", 0o755))
    }
    const data = typeof contents === "string" ? encoder.encode(contents) : contents
    parts.push(header(relative, data.length, "0", 0o644))
    parts.push(data)
    const padding = (block - (data.length % block)) % block
    if (padding > 0) parts.push(new Uint8Array(padding))
  }
  parts.push(new Uint8Array(block * 2))
  const total = parts.reduce((size, part) => size + part.length, 0)
  const archive = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    archive.set(part, offset)
    offset += part.length
  }
  return archive
}
