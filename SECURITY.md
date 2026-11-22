# Security policy

## Report a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/envoy1084/devnet/security/advisories/new)
to report suspected vulnerabilities. Do not open a public issue or pull request with exploit details
before a fix is available.

Include the affected version, a minimal reproduction, expected and observed behavior, and the
potential impact. Redact RPC URLs with API keys, tokens, private keys and personal data.

## Supported versions

Security fixes target the latest release. Older releases and prereleases do not receive guaranteed
backports.

## Scope

devnet runs local development nodes and helper services. Reports about exposed ports or keys
(services listening beyond localhost, secrets in logs or process arguments), unsafe handling of
downloaded binaries or container images, injection and dependency integrity are welcome. Package
publishing and release integrity (npm provenance, tarball contents) are in scope too.
Vulnerabilities solely in a dependency (anvil, Alto, viem, Effect) should be reported to that
project.

## Disclosure

The maintainer investigates privately and coordinates the fix and disclosure with the reporter.
Accepted reports may result in a GitHub security advisory and a patched release. This policy does
not promise a response deadline or a bounty.
