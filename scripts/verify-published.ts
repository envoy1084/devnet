import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Config from "effect/Config"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Schema from "effect/Schema"

const PublishedPackages = Schema.Array(Schema.Struct({ name: Schema.String, version: Schema.String }))

const RegistryVersion = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  dist: Schema.Struct({
    integrity: Schema.String,
    attestations: Schema.optional(Schema.Struct({
      provenance: Schema.optional(Schema.Struct({ predicateType: Schema.String }))
    }))
  })
})

class ProvenanceMissing extends Data.TaggedError("ProvenanceMissing")<{
  readonly packageName: string
  readonly version: string
}> {
  override get message() {
    return `${this.packageName}@${this.version} was published without a provenance attestation`
  }
}

const verify = Effect.fn("verify")(function*(published: { readonly name: string; readonly version: string }) {
  const client = yield* HttpClient.HttpClient
  const response = yield* HttpClient.filterStatusOk(client).get(
    `https://registry.npmjs.org/${published.name}/${published.version}`
  )
  const metadata = yield* HttpClientResponse.schemaBodyJson(RegistryVersion)(response)
  if (metadata.dist.attestations?.provenance === undefined) {
    return yield* new ProvenanceMissing({ packageName: published.name, version: published.version })
  }
  yield* Effect.log(
    `${metadata.name}@${metadata.version}: ${metadata.dist.integrity}, provenance ${metadata.dist.attestations.provenance.predicateType}`
  )
})

const program = Effect.gen(function*() {
  const raw = yield* Config.String("PUBLISHED_PACKAGES")
  const packages = yield* Schema.decodeEffect(Schema.fromJsonString(PublishedPackages))(raw)
  yield* Effect.forEach(packages, verify, { concurrency: "unbounded", discard: true })
  yield* Effect.log(`Verified ${packages.length} published package(s)`)
})

program.pipe(Effect.provide([NodeServices.layer, FetchHttpClient.layer]), NodeRuntime.runMain)
