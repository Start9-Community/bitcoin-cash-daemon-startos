import { sdk } from './sdk'

export const NETWORKS = [
  'mainnet',
  'testnet3',
  'testnet4',
  'chipnet',
  'regtest',
] as const
export type Network = (typeof NETWORKS)[number]

export function supportsFastSync(network: Network) {
  return network === 'mainnet'
}

export function fastSyncBlocksFullChain(
  network: Network,
  enabled: boolean,
  used: boolean,
) {
  return supportsFastSync(network) && (enabled || used)
}

export type BlockchainInfo = {
  blocks: number
  syncheight?: number
  verificationprogress?: number
}

export const waitingForSyncTarget = 'Waiting for a sync target'

export function blockchainSyncStatus(network: Network, info: BlockchainInfo) {
  // BCHD can omit the sync target while peers are connected.
  const target = info.syncheight || null
  if (target === null && network !== 'regtest') {
    return { state: 'waiting', target } as const
  }
  if (target !== null && target > info.blocks) {
    const progress = ((info.verificationprogress ?? 0) * 100).toFixed(2)
    return { state: 'syncing', target, percent: `${progress}%` } as const
  }
  return { state: 'synced', target } as const
}

export const networkPorts: Record<
  Network,
  { rpc: number; peer: number; grpc: number }
> = {
  mainnet: { rpc: 8332, peer: 8333, grpc: 8335 },
  testnet3: { rpc: 18332, peer: 18333, grpc: 18335 },
  testnet4: { rpc: 28332, peer: 28333, grpc: 28335 },
  chipnet: { rpc: 48334, peer: 48333, grpc: 48335 },
  regtest: { rpc: 18444, peer: 18445, grpc: 18446 },
}

// The directory BCHD keeps a network's data in, under the data directory (and
// its logs under the log directory). It is the network's name, except for
// testnet3, which BCHD keeps in testnet/ (netName in BCHD's params.go).
export const networkDataDir: Record<Network, string> = {
  mainnet: 'mainnet',
  testnet3: 'testnet',
  testnet4: 'testnet4',
  chipnet: 'chipnet',
  regtest: 'regtest',
}

export const networkFlag: Record<Network, string | null> = {
  mainnet: null,
  testnet3: '--testnet',
  testnet4: '--testnet4',
  chipnet: '--chipnet',
  regtest: '--regtest',
}

export const rpcPort = networkPorts.mainnet.rpc
export const peerPort = networkPorts.mainnet.peer
export const grpcPort = networkPorts.mainnet.grpc
export const rpcPlaintextPort = 8334

// Host ids (the `sdk.MultiHost.of` groups) — distinct from the interface ids
// exported on them. Used for `sdk.host.getOwn` lookups.
export const rpcHostId = 'rpc'
export const peerHostId = 'peer'
export const grpcHostId = 'grpc'
export const rpcPlaintextHostId = 'rpc-plaintext'

export const rpcInterfaceId = 'rpc'
export const peerInterfaceId = 'peer'
export const grpcInterfaceId = 'grpc'
export const rpcPlaintextInterfaceId = 'rpc-plaintext'
export const rootDir = '/data'
export const rpcRootCaFile = 'root-ca.pem'

export function bchctlArgs(port: number, user: string, password: string) {
  return [
    'bchctl',
    `--rpcserver=127.0.0.1:${port}`,
    `--rpcuser=${user}`,
    `--rpcpass=${password}`,
    `--rpccert=${rootDir}/${rpcRootCaFile}`,
  ]
}

// BCHD and deletion actions must hold the same volume lock.
export function withDataLock(
  command: string,
  ...args: string[]
): [string, ...string[]] {
  return ['flock', '--no-fork', '--nonblock', rootDir, command, ...args]
}

export const mainMounts = sdk.Mounts.of().mountVolume({
  volume: sdk.volumes.main,
  subpath: null,
  mountpoint: rootDir,
  readonly: false,
})
