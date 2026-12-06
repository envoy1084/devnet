#!/usr/bin/env node
// A small binary for Binary tests, copied into a temporary directory as `counter.mjs` (its content is plain
// JavaScript). It counts its runs in `count` next to itself, prints `counter <version>` for `--version` (the
// version is read from a `version` file next to it, default 1.2.3) and echoes other arguments.
import * as fs from "node:fs"
import * as path from "node:path"

const directory = path.dirname(process.argv[1])
const countFile = path.join(directory, "count")
const versionFile = path.join(directory, "version")
const runs = fs.existsSync(countFile) ? Number(fs.readFileSync(countFile, "utf8")) : 0
fs.writeFileSync(countFile, String(runs + 1))

const version = fs.existsSync(versionFile) ? fs.readFileSync(versionFile, "utf8").trim() : "1.2.3"
console.log(process.argv[2] === "--version" ? `counter ${version}` : `args ${process.argv.slice(2).join(" ")}`)
