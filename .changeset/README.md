# Changesets

Every pull request that changes a published package adds one changeset:

```sh
pnpm exec changeset
```

The body is one sentence naming the API and what consumers notice. Pick the bump from the
`@stability` of the APIs you touched: `stable` follows semver, `unstable` and `experimental`
changes are patches (breaking `unstable` changes are minor).
