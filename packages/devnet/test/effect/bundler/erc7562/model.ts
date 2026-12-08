/**
 * A reference model of the dev bundler's mempool and ERC-7562 reputation, written from the ERC independently of the
 * implementation: plain arrays and maps, one entity per address index, chain time in seconds.
 */

export interface ModelOp {
  readonly sender: number
  readonly key: number
  readonly seq: number
  readonly maxFee: bigint
  readonly priorityFee: bigint
  readonly paymaster: number | undefined
  readonly stakedSender: boolean
  readonly stakedPaymaster: boolean
  readonly arrival: number
}

interface Counter {
  readonly seen: number
  readonly included: number
  /** The chain time decay has been applied to. */
  readonly since: bigint
}

export interface Model {
  readonly ops: ReadonlyArray<ModelOp>
  readonly reputation: ReadonlyMap<number, Counter>
  readonly now: bigint
  readonly arrivals: number
}

export const emptyModel = (now: bigint): Model => ({ ops: [], reputation: new Map(), now, arrivals: 0 })

const hour = BigInt(3600)

const decay = (counter: Counter, now: bigint): Counter => {
  let { included, seen, since } = counter
  while (since + hour <= now) {
    seen = Math.floor((seen * 23) / 24)
    included = Math.floor((included * 23) / 24)
    since += hour
  }
  return { seen, included, since }
}

export const countersAt = (model: Model, address: number) => {
  const counter = model.reputation.get(address)
  return counter === undefined ? { seen: 0, included: 0 } : decay(counter, model.now)
}

export const status = (model: Model, address: number): "ok" | "throttled" | "banned" => {
  const { included, seen } = countersAt(model, address)
  const maxSeen = Math.floor(seen / 10)
  if (maxSeen > included + 50) return "banned"
  if (maxSeen > included + 10) return "throttled"
  return "ok"
}

const change = (model: Model, addresses: ReadonlyArray<number>, f: (counter: Counter) => Counter): Model => {
  const reputation = new Map(model.reputation)
  for (const address of new Set(addresses)) {
    const current = reputation.get(address)
    const base = current === undefined ? { seen: 0, included: 0, since: model.now } : decay(current, model.now)
    const next = f(base)
    reputation.set(address, { ...next, seen: Math.max(0, next.seen), included: Math.max(0, next.included) })
  }
  return { ...model, reputation }
}

const entities = (op: Pick<ModelOp, "sender" | "paymaster">) =>
  op.paymaster === undefined ? [op.sender] : [op.sender, op.paymaster]

// Reputation counts the paymaster, and the sender only when staked.
const counted = (
  op: Pick<ModelOp, "sender" | "paymaster" | "stakedSender">
) => [...(op.stakedSender ? [op.sender] : []), ...(op.paymaster === undefined ? [] : [op.paymaster])]

/** Admits `op`, or says why not. */
export const admit = (
  model: Model,
  op: Omit<ModelOp, "arrival">
): { readonly model: Model; readonly accepted: boolean } => {
  const refuse = { model, accepted: false }
  const replaced = model.ops.find((other) => other.sender === op.sender && other.key === op.key && other.seq === op.seq)
  const others = model.ops.filter((other) => other !== replaced)
  const references = (address: number) => others.filter((other) => entities(other).includes(address)).length

  // Reputation: the paymaster, and the sender when staked.
  const checked = [
    ...(op.stakedSender ? [{ address: op.sender, staked: true }] : []),
    ...(op.paymaster === undefined ? [] : [{ address: op.paymaster, staked: op.stakedPaymaster }])
  ]
  for (const { address, staked } of checked) {
    const standing = status(model, address)
    if (standing === "banned") return refuse
    if (standing === "throttled" && references(address) >= 4) return refuse
    if (!staked) {
      const { included, seen } = countersAt(model, address)
      const allowed = 10 + Math.floor((seen === 0 ? 0 : included / seen) * Math.min(included, 10_000))
      if (references(address) >= allowed) return refuse
    }
  }
  // STO-040.
  if (op.paymaster !== undefined && others.some((other) => other.sender === op.paymaster)) return refuse
  if (others.some((other) => other.paymaster === op.sender)) return refuse
  if (replaced !== undefined) {
    const bumped = (old: bigint, next: bigint) => next * BigInt(100) >= old * BigInt(110)
    if (!bumped(replaced.maxFee, op.maxFee) || !bumped(replaced.priorityFee, op.priorityFee)) return refuse
  } else if (!op.stakedSender && others.filter((other) => other.sender === op.sender).length >= 4) {
    return refuse
  }

  // A replacement counts only the entities it brings, and takes one back from those it drops.
  const before = replaced === undefined ? [] : counted(replaced)
  const after = counted(op)
  const added = after.filter((address) => !before.includes(address))
  const dropped = before.filter((address) => !after.includes(address))
  let next: Model = {
    ...model,
    ops: [...others, { ...op, arrival: model.arrivals }],
    arrivals: model.arrivals + 1
  }
  next = change(next, added, (counter) => ({ ...counter, seen: counter.seen + 1 }))
  next = change(next, dropped, (counter) => ({ ...counter, seen: counter.seen - 1 }))
  return { model: next, accepted: true }
}

/** One bundle of at most `size`: earliest arrivals, one per sender and key (its lowest sequence). */
export const bundle = (model: Model, size: number): ReadonlyArray<ModelOp> => {
  const chosen: Array<ModelOp> = []
  const ordered = [...model.ops].sort((a, b) => a.arrival - b.arrival)
  for (const op of ordered) {
    if (chosen.length >= size) break
    const lower = ordered.some((other) => other.sender === op.sender && other.key === op.key && other.seq < op.seq)
    if (lower || chosen.some((other) => other.sender === op.sender && other.key === op.key)) continue
    chosen.push(op)
  }
  return chosen
}

/** Includes a bundle: banned entities' ops leave, a throttled entity fills at most four places. */
export const include = (model: Model, size: number): { readonly model: Model; readonly included: number } => {
  const selected = bundle(model, size)
  const banned = selected.filter((op) =>
    (op.stakedSender && status(model, op.sender) === "banned") ||
    (op.paymaster !== undefined && status(model, op.paymaster) === "banned")
  )
  const perEntity = new Map<number, number>()
  const kept: Array<ModelOp> = []
  for (const op of selected.filter((candidate) => !banned.includes(candidate))) {
    const limited = entities(op).filter((address) => status(model, address) === "throttled")
    if (limited.some((address) => (perEntity.get(address) ?? 0) >= 4)) continue
    for (const address of limited) perEntity.set(address, (perEntity.get(address) ?? 0) + 1)
    kept.push(op)
  }
  let next: Model = { ...model, ops: model.ops.filter((op) => !kept.includes(op) && !banned.includes(op)) }
  for (const op of kept) {
    next = change(next, counted(op), (counter) => ({ ...counter, included: counter.included + 1 }))
  }
  return { model: next, included: kept.length }
}

export const setSeen = (model: Model, address: number, seen: number): Model =>
  change(model, [address], () => ({ seen, included: 0, since: model.now }))
