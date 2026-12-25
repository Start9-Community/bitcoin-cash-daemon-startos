import { emptyChainStatus, storeJson } from './fileModels/store.json'
import { sdk } from './sdk'
import { NETWORKS, networkDataDir } from './utils'

// BCHD keeps each network's chain, indexes and peer list in its own directory
// under the data directory (mainnet/, testnet/ for testnet3, chipnet/ and so
// on), and all of it is rebuilt. logs/ is left out as well: BCHD writes its
// logs inside the container, but an older install may still have them here.
// bchd.conf, store.json and the TLS pair stay in the backup.
export const { createBackup, restoreInit } = sdk.setupBackups(async () =>
  sdk.Backups.ofVolumes('main')
    .setOptions({
      exclude: [...NETWORKS.map((n) => `/${networkDataDir[n]}/`), '/logs/'],
    })
    .setPostRestore(async (effects) => {
      await storeJson.merge(effects, {
        ...emptyChainStatus,
        reindexRequest: null,
        txindexCatchupPending: false,
        addrindexCatchupPending: false,
      })
    }),
)
