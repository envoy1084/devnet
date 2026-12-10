import { assert, describe, it } from "@effect/vitest"
import { demux, type Frame, lines } from "devnet/effect/internal/docker/demux"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"

const encoder = new TextEncoder()

// One frame as the Engine sends it: stream byte, three zeros, big-endian length, payload.
const encodeFrame = (frame: { readonly stream: "stdout" | "stderr"; readonly text: string }) => {
  const payload = encoder.encode(frame.text)
  const bytes = new Uint8Array(8 + payload.length)
  bytes[0] = frame.stream === "stderr" ? 2 : 1
  new DataView(bytes.buffer).setUint32(4, payload.length)
  bytes.set(payload, 8)
  return bytes
}

// The bytes cut at the given sizes (cycled), the last chunk taking the rest.
const chunked = (bytes: Uint8Array, sizes: ReadonlyArray<number>) => {
  const chunks: Array<Uint8Array> = []
  let offset = 0
  for (let index = 0; offset < bytes.length; index++) {
    const size = sizes.length === 0 ? bytes.length : sizes[index % sizes.length]!
    chunks.push(bytes.slice(offset, offset + size))
    offset += size
  }
  return chunks
}

const join = (parts: ReadonlyArray<Uint8Array>) => {
  const total = new Uint8Array(parts.reduce((size, part) => size + part.length, 0))
  let offset = 0
  for (const part of parts) {
    total.set(part, offset)
    offset += part.length
  }
  return total
}

const FrameInput = Schema.Struct({ stream: Schema.Literals(["stdout", "stderr"]), text: Schema.String })
const Sizes = Schema.Array(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 40 })))

describe("Docker log demultiplexing", () => {
  it.effect.prop(
    "frames cut at any chunk boundaries reassemble to the same frames",
    { frames: Schema.Array(FrameInput), sizes: Sizes },
    ({ frames, sizes }) =>
      Effect.gen(function*() {
        const bytes = join(frames.map(encodeFrame))
        const out = yield* demux(Stream.fromIterable(chunked(bytes, sizes))).pipe(Stream.runCollect)
        const decoder = new TextDecoder()

        assert.deepStrictEqual(
          out.map((frame: Frame) => ({ stream: frame.stream, text: decoder.decode(frame.bytes) })),
          // A lone surrogate is not UTF-8: what goes in is the text TextEncoder writes.
          frames.map((frame) => ({ stream: frame.stream, text: decoder.decode(encoder.encode(frame.text)) }))
        )
      }),
    { arbitrary: { runs: 200 } }
  )

  it.effect.prop(
    "lines split across frames come out whole, stream by stream",
    {
      lines: Schema.Array(Schema.Struct({
        stream: Schema.Literals(["stdout", "stderr"]),
        line: Schema.String.check(Schema.isPattern(/^[^\n\r]*$/))
      })),
      sizes: Sizes
    },
    ({ lines: input, sizes }) =>
      Effect.gen(function*() {
        // Each stream's text cut into frames at the sizes, stdout's frames before stderr's.
        const textOf = (stream: Frame["stream"]) =>
          input.filter((line) => line.stream === stream).map((line) => `${line.line}\n`).join("")
        const frames = (["stdout", "stderr"] as const).flatMap((stream) =>
          chunked(encoder.encode(textOf(stream)), sizes).map((bytes): Frame => ({ stream, bytes }))
        )
        const out = yield* lines(Stream.fromIterable(frames)).pipe(Stream.runCollect)

        const decoder = new TextDecoder()
        const sent = (stream: Frame["stream"]) =>
          input.filter((line) => line.stream === stream).map((line) => decoder.decode(encoder.encode(line.line)))
        const received = (stream: Frame["stream"]) =>
          out.filter((line) => line.stream === stream).map((line) => line.line)
        assert.deepStrictEqual(
          { stdout: received("stdout"), stderr: received("stderr") },
          { stdout: sent("stdout"), stderr: sent("stderr") }
        )
      }),
    { arbitrary: { runs: 200 } }
  )

  it.effect("stream type 0 is stdout, and a cut last frame is kept as it is", () =>
    Effect.gen(function*() {
      const frame = encodeFrame({ stream: "stdout", text: "hello" })
      frame[0] = 0
      const cut = encodeFrame({ stream: "stderr", text: "partial line" }).slice(0, 12)
      const out = yield* demux(Stream.make(join([frame, cut]))).pipe(Stream.runCollect)
      const decoder = new TextDecoder()

      assert.deepStrictEqual(out.map((part) => [part.stream, decoder.decode(part.bytes)]), [
        ["stdout", "hello"],
        ["stderr", "part"]
      ])
    }))
})
