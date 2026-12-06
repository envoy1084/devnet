/**
 * @since 0.0.1
 */

/**
 * A fixed-capacity buffer that keeps the most recent items. Mutable by design: one owner appends, any reader
 * copies, including after the owning scope closed.
 *
 * @internal
 */
export interface RingBuffer<A> {
  readonly capacity: number
  readonly size: () => number
  readonly push: (item: A) => void
  /** The last `count` items, oldest first. */
  readonly last: (count: number) => Array<A>
}

/** @internal */
export const make = <A>(capacity: number): RingBuffer<A> => {
  const items: Array<A | undefined> = new Array(capacity)
  let next = 0
  let size = 0

  return {
    capacity,
    size: () => size,
    push: (item) => {
      items[next] = item
      next = (next + 1) % capacity
      size = Math.min(size + 1, capacity)
    },
    last: (count) => {
      const length = Math.max(0, Math.min(count, size))
      const out: Array<A> = []
      for (let offset = length; offset > 0; offset--) {
        out.push(items[(next - offset + capacity) % capacity] as A)
      }
      return out
    }
  }
}
