/**
 * Per-user directories under the shared temp directory: created `0700`, and refused when another user owns them or
 * one is a symlink, so a user on the same machine cannot plant files devnet trusts (state, pid files, reports).
 *
 * @since 0.0.1
 */
import * as Fs from "node:fs"
import * as Os from "node:os"
import * as Path from "node:path"

/**
 * The current user, for directory names: the uid where there is one, else the user name.
 *
 * @internal
 */
export const userTag = (): string => String(globalThis.process.getuid?.() ?? Os.userInfo().username)

/**
 * A directory of this user's own under the temp directory: `<tmpdir>/<name>-<user>`.
 *
 * @internal
 */
export const userTempDirectory = (name: string): string => Path.join(Os.tmpdir(), `${name}-${userTag()}`)

/**
 * Creates `directory` (mode `0700`) when missing and checks it is a real directory this user owns that no one else
 * can write; a group- or world-accessible one of ours is tightened. Throws otherwise.
 *
 * @internal
 */
export const ensurePrivateDirectory = (directory: string): string => {
  Fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
  const stat = Fs.lstatSync(directory)
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error(`devnet: ${directory} is not a directory (a symlink or a file); remove it`)
  }
  const uid = globalThis.process.getuid?.()
  if (uid !== undefined && stat.uid !== uid) {
    throw new Error(`devnet: ${directory} belongs to another user (uid ${stat.uid}); remove it or set a directory`)
  }
  if ((stat.mode & 0o077) !== 0) Fs.chmodSync(directory, 0o700)
  return directory
}
