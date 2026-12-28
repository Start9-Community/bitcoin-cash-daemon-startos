import { FileHelper, z } from '@start9labs/start-sdk'
import { sdk } from '../sdk'
import { NETWORKS } from '../utils'

// These flags describe the stored chain, not the node's configuration.
export const emptyChainStatus = {
  fullySynced: false,
  fastSyncUsed: false,
} as const

export const shape = z.looseObject({
  rpcUser: z.string().catch('bchd'),
  rpcPassword: z.string().catch(''),
  network: z.enum(NETWORKS).catch('mainnet'),
  fullySynced: z.boolean().catch(emptyChainStatus.fullySynced),
  fastSyncUsed: z.boolean().catch(emptyChainStatus.fastSyncUsed),
  reindexBlockchain: z.boolean().catch(false),
  // Keep the ID after launch. BCHD records it with the rebuild's resume marker.
  reindexRequest: z.uuid().nullable().catch(null),
  torEnabled: z.boolean().catch(true),
  torIsolation: z.boolean().catch(false),
  onionOnly: z.boolean().catch(false),
  pruneDepth: z.number().catch(0),
  advertiseClearnetInbound: z.boolean().catch(false),
  externalip: z.array(z.string()).catch([]),
  // Per-index catch-up tracking: set when an index transitions off→on so the
  // health check can label which index is rebuilding from genesis. Cleared when
  // the index is turned off or when BCHD reports "Indexes caught up".
  txindexCatchupPending: z.boolean().catch(false),
  addrindexCatchupPending: z.boolean().catch(false),
})

export const storeJson = FileHelper.json(
  {
    base: sdk.volumes.main,
    subpath: 'store.json',
  },
  shape,
)
