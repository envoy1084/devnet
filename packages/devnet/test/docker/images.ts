// The small images the Docker tests run, pinned by digest; CI pre-pulls them with devnet's own (no imports, so the
// scripts load this file as it is).
export const testImages = {
  alpine: "alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f",
  busybox: "busybox:1.37.0@sha256:a7dbc319b1438115a207e11930dc4bb3e643dcb3ec0bdd694bb36cd8fad289ec"
} as const
