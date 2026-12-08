/**
 * Docker's multiplexed stream (no TTY): frames of an 8-byte header (byte 0 the stream: 1 stdout, 2 stderr, 0 treated
 * as stdout; bytes 4–7 the big-endian length) and the payload. Chunks split frames anywhere, so the splitter keeps the
 * bytes of an unfinished frame for the next chunk.
 *
 * @since 0.0.1
 */

/**
 * One frame's bytes and its stream.
 *
 * @internal
 */
export interface Frame {
  readonly stream: "stdout" | "stderr"
  readonly bytes: Uint8Array
}

const concat = (a: Uint8Array, b: Uint8Array) => {
  if (a.length === 0) return b
  const joined = new Uint8Array(a.length + b.length)
  joined.set(a, 0)
  joined.set(b, a.length)
  return joined
}

/**
 * Splits `chunk` after the `pending` bytes of earlier chunks: the complete frames, and the bytes still pending.
 *
 * @internal
 */
export const split = (
  pending: Uint8Array,
  chunk: Uint8Array
): readonly [pending: Uint8Array, frames: ReadonlyArray<Frame>] => {
  const buffer = concat(pending, chunk)
  const frames: Array<Frame> = []
  let offset = 0
  while (buffer.length - offset >= 8) {
    const length = ((buffer[offset + 4]! << 24) >>> 0) + (buffer[offset + 5]! << 16) + (buffer[offset + 6]! << 8) +
      buffer[offset + 7]!
    if (buffer.length - offset - 8 < length) break
    frames.push({
      stream: buffer[offset] === 2 ? "stderr" : "stdout",
      bytes: buffer.slice(offset + 8, offset + 8 + length)
    })
    offset += 8 + length
  }
  return [buffer.slice(offset), frames]
}
