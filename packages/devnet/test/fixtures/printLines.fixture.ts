// Prints `count` lines (default 10), alternating stdout and stderr, each written in two parts so that readers see
// lines split across chunks. Exits 0 once both streams are flushed.
const count = Number(process.argv[2] ?? 10)

const write = (stream: NodeJS.WriteStream, text: string) =>
  new Promise<void>((resolve) => stream.write(text, () => resolve()))

for (let index = 0; index < count; index++) {
  const stream = index % 2 === 0 ? process.stdout : process.stderr
  const name = index % 2 === 0 ? "stdout" : "stderr"
  await write(stream, `${name} `)
  await write(stream, `${index}\n`)
}
