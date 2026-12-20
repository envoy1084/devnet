/**
 * Installing the test wallet into a Playwright browser context: the binding the page provider calls, the page script,
 * and provider events pushed to every frame of every page.
 *
 * @since 0.0.1
 */
import type { BrowserContext } from "@playwright/test"
import type { PrivateKeyAccount } from "viem"

import { installProvider, type ProviderArg } from "./provider.ts"
import { makeWallet, type WalletChain, type WalletEvent } from "./wallet.ts"

const binding = "__devnetWallet"
const sink = "__devnetWalletEmit"

// A small wallet icon, inline so the page needs no request.
const icon = "data:image/svg+xml;base64," + Buffer.from(
  "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 32 32\"><rect width=\"32\" height=\"32\" rx=\"8\" fill=\"#5b5bd6\"/>" +
    "<path d=\"M9 10h11a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H9z\" fill=\"#fff\"/></svg>"
).toString("base64")

/**
 * The wallet's identity in EIP-6963 announcements.
 */
interface WalletInfo {
  readonly name?: string | undefined
  readonly rdns?: string | undefined
  readonly icon?: string | undefined
}

/**
 * Creates a wallet and installs it into `context`; must run before the context's first navigation.
 *
 * @internal
 */
export const installWallet = async (context: BrowserContext, options: {
  readonly chains: ReadonlyArray<WalletChain>
  readonly chain: string
  readonly account: PrivateKeyAccount
  readonly approval: "auto" | "manual"
  readonly connected: boolean
  readonly atomic?: boolean | undefined
  readonly paymaster?: boolean | undefined
  readonly info?: WalletInfo | undefined
  readonly eip6963: boolean
  readonly windowEthereum: boolean
}) => {
  // Events reach every frame that has the provider; a frame that navigated away or closed has nothing to notify.
  const emit = async (event: WalletEvent, payload: unknown) => {
    for (const page of context.pages()) {
      for (const frame of page.frames()) {
        await frame.evaluate(
          ([name, event, payload]) => {
            const notify = (window as unknown as Record<string, unknown>)[name] as
              | ((event: string, payload: unknown) => void)
              | undefined
            notify?.(event, payload)
          },
          [sink, event, payload] as const
        ).catch(() => undefined)
      }
    }
  }
  const wallet = makeWallet({ ...options, emit })
  await context.exposeBinding(
    binding,
    (source, request: { readonly method: string; readonly params?: unknown }) =>
      wallet.handle(source.frame.url(), request)
  )
  const arg: ProviderArg = {
    binding,
    sink,
    eip6963: options.eip6963,
    windowEthereum: options.windowEthereum,
    info: {
      uuid: crypto.randomUUID(),
      name: options.info?.name ?? "Devnet",
      rdns: options.info?.rdns ?? "local.devnet.wallet",
      icon: options.info?.icon ?? icon
    }
  }
  await context.addInitScript(installProvider, arg)
  return wallet
}
