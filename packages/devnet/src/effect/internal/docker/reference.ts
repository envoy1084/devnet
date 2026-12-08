/**
 * An image reference split into what the Engine API takes: `name[:tag][@digest]`, and its registry host.
 *
 * @since 0.0.1
 */

/**
 * A parsed image reference.
 *
 * @internal
 */
export interface Reference {
  readonly name: string
  readonly tag: string | undefined
  readonly digest: string | undefined
  /** The registry host; `docker.io` for Docker Hub. */
  readonly registry: string
}

/**
 * Parses `image`.
 *
 * @internal
 */
export const parseReference = (image: string): Reference => {
  const at = image.indexOf("@")
  const digest = at < 0 ? undefined : image.slice(at + 1)
  const rest = at < 0 ? image : image.slice(0, at)
  const slash = rest.lastIndexOf("/")
  const colon = rest.lastIndexOf(":")
  const tag = colon > slash ? rest.slice(colon + 1) : undefined
  const name = colon > slash ? rest.slice(0, colon) : rest
  const first = name.split("/")[0]!
  const registry = name.includes("/") && (first.includes(".") || first.includes(":") || first === "localhost")
    ? first
    : "docker.io"
  return { name, tag, digest, registry }
}

/**
 * How the Engine names the image locally: by digest when pinned, else by tag (`latest` when none).
 *
 * @internal
 */
export const localName = (reference: Reference): string =>
  reference.digest === undefined
    ? `${reference.name}:${reference.tag ?? "latest"}`
    : `${reference.name}@${reference.digest}`
