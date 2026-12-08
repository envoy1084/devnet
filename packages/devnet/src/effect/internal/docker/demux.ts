/**
 * Docker's multiplexed stream (no TTY): frames of an 8-byte header (byte 0 the stream: 1 stdout, 2 stderr, 0 treated
 * as stdout; bytes 4–7 the big-endian length) and the payload. Chunks split frames anywhere, so the splitter keeps the
 * bytes of an unfinished frame for the next chunk.
 *
 * @since 0.0.1
 */
import * as Stream from "effect/Stream"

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

/**
 * What a stream left unfinished when it ended: the payload of a cut frame, as it is.
 *
 * @internal
 */
export const remainder = (pending: Uint8Array): ReadonlyArray<Frame> =>
  pending.length <= 8 ? [] : [{ stream: pending[0] === 2 ? "stderr" : "stdout", bytes: pending.slice(8) }]

/**
 * The frames of a multiplexed byte stream.
 *
 * @internal
 */
export const demux = <E, R>(bytes: Stream.Stream<Uint8Array, E, R>): Stream.Stream<Frame, E, R> =>
  bytes.pipe(
    Stream.mapAccum(() => new Uint8Array() as Uint8Array, (pending, chunk) => split(pending, chunk), {
      onHalt: remainder
    })
  )

/**
 * A line of one stream.
 *
 * @internal
 */
export interface Line {
  readonly stream: "stdout" | "stderr"
  readonly line: string
}

interface LineState {
  readonly decoders: Record<"stdout" | "stderr", TextDecoder>
  readonly partial: Record<"stdout" | "stderr", string>
}

/**
 * The lines of frames, each stream decoded and split on its own (a line may span frames).
 *
 * @internal
 */
export const lines = <E, R>(frames: Stream.Stream<Frame, E, R>): Stream.Stream<Line, E, R> =>
  frames.pipe(
    Stream.mapAccum(
      (): LineState => ({
        decoders: { stdout: new TextDecoder(), stderr: new TextDecoder() },
        partial: { stdout: "", stderr: "" }
      }),
      (state, frame) => {
        const text = state.partial[frame.stream] + state.decoders[frame.stream].decode(frame.bytes, { stream: true })
        const parts = text.split("\n")
        state.partial[frame.stream] = parts.pop()!
        return [state, parts.map((line) => ({ stream: frame.stream, line: line.replace(/\r$/, "") }))] as const
      },
      {
        onHalt: (state) =>
          (["stdout", "stderr"] as const)
            .map((stream) => ({ stream, line: state.partial[stream] + state.decoders[stream].decode() }))
            .filter((line) => line.line !== "")
      }
    )
  )
