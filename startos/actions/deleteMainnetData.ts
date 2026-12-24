import { sdk } from '../sdk'
import { mainMounts, networkDataDir, rootDir, withDataLock } from '../utils'
import { emptyChainStatus, storeJson } from '../fileModels/store.json'

const { InputSpec, Value } = sdk

const deleteMainnetSpec = InputSpec.of({
  confirm: Value.toggle({
    name: 'Confirm Permanent Deletion',
    description:
      'I understand this permanently deletes all mainnet blockchain data from disk. ' +
      'The node will need to re-sync from genesis (or from checkpoint with Fast Sync). ' +
      'This cannot be undone.',
    default: false,
  }),
})

export const deleteMainnetData = sdk.Action.withInput(
  'delete-mainnet-data',

  async () => ({
    name: 'Delete Mainnet Data',
    description:
      'Delete all mainnet blockchain data from disk and reset the node to a clean state. ' +
      'Required if you used Fast Sync and now want to enable the Transaction Index. ' +
      'Node configuration and credentials are preserved.',
    warning:
      'This permanently deletes all mainnet blocks, chainstate, and indexes. ' +
      'The node will re-sync from scratch on next start. This can take days on mainnet.',
    allowedStatuses: 'only-stopped',
    group: 'Maintenance',
    visibility: 'enabled',
  }),

  deleteMainnetSpec,

  async () => ({ confirm: false }),

  async ({ effects, input }) => {
    if (!input.confirm) {
      return {
        version: '1' as const,
        title: 'Deletion Cancelled',
        message: 'Enable the confirmation toggle to proceed with deletion.',
        result: null,
      }
    }

    await sdk.SubContainer.withTemp(
      effects,
      { imageId: 'bchd' },
      mainMounts,
      'delete-mainnet-data',
      async (sub) => {
        await sub.execFail(
          withDataLock('rm', '-rf', `${rootDir}/${networkDataDir.mainnet}`),
          { timeout: null },
        )
      },
    )

    await storeJson.update(
      effects,
      (store) =>
        store && {
          ...store,
          ...emptyChainStatus,
          ...(store.network === 'mainnet' && { reindexRequest: null }),
        },
    )

    return {
      version: '1' as const,
      title: 'Mainnet Data Deleted',
      message:
        'All mainnet blockchain data has been deleted. ' +
        'Transaction Index and Fast Sync are now available. ' +
        'Restart BCHD to begin re-syncing from genesis.',
      result: null,
    }
  },
)
