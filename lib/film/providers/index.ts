import "server-only"

import type { ProviderId } from "./catalog"
import { higgsfield } from "./higgsfield"
import { magnific } from "./magnific"
import type { Provider } from "./types"
import { wangp } from "./wangp"

const REGISTRY: Record<ProviderId, Provider> = { higgsfield, wangp, magnific }

export function providerOf(id: ProviderId | undefined): Provider {
  return REGISTRY[id ?? "higgsfield"]
}

export { PROVIDER_INFO, PROVIDERS, isProvider, type ProviderId } from "./catalog"
export { ProviderError, type Prepared, type ProviderContext } from "./types"
