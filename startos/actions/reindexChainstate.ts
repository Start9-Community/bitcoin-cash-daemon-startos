import { randomUUID } from 'node:crypto'
import { sdk } from '../sdk'
import { bchdConf } from '../fileModels/bchd.conf'
import { shape, storeJson } from '../fileModels/store.json'
import { fastSyncBlocksFullChain, Network } from '../utils'

const needsEveryBlock =
  'The rebuild needs every block, so it does not work with Prune Depth or Fast Sync on, or after either was used.'

const chain = storeJson.read(({ network, pruneDepth, fastSyncUsed }) => ({
  network,
  pruneDepth,
  fastSyncUsed,
}))
const fastSync = bchdConf.read(({ fastsync }) => fastsync === 1)

const blocksMissing = (
  store: { network: Network; pruneDepth: number; fastSyncUsed: boolean } | null,
  fastSyncOn: boolean | null,
) =>
  !!store &&
  (store.pruneDepth > 0 ||
    fastSyncBlocksFullChain(store.network, !!fastSyncOn, store.fastSyncUsed))

export const reindexChainstate = sdk.Action.withoutInput(
  'reindex-chainstate',
  async ({ effects }) => ({
    name: 'Reindex Chainstate',
    description:
      'Rebuild the UTXO chainstate from the existing block index without re-downloading blocks. Faster than a full reindex. Use this if the chainstate is corrupted but blocks are intact.',
    warning:
      'This rebuilds the chainstate database and can take several hours. BCHD will restart automatically.',
    allowedStatuses: 'any' as const,
    group: 'Maintenance',
    visibility: blocksMissing(
      await chain.const(effects),
      await fastSync.const(effects),
    )
      ? { disabled: needsEveryBlock }
      : ('enabled' as const),
  }),
  async ({ effects }) => {
    // A task can run an action that is disabled in the list
    const fastSyncOn = await fastSync.once()
    await storeJson.update(effects, (current) => {
      const store = current ?? shape.parse({})
      if (blocksMissing(store, fastSyncOn)) throw new Error(needsEveryBlock)
      return { ...store, reindexRequest: randomUUID(), fullySynced: false }
    })
    await effects.restart()
    return {
      version: '1' as const,
      title: 'Chainstate Reindex Queued',
      message:
        'BCHD is restarting and will rebuild the UTXO chainstate from the existing block index. This can take several hours.',
      result: null,
    }
  },
)
