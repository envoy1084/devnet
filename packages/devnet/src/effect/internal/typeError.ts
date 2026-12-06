/** @internal */
export interface DevnetTypeError<out Message extends string> {
  readonly "~devnet/TypeError": Message
}
