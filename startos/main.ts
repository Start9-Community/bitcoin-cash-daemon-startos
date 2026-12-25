import { mkdir, writeFile } from 'node:fs/promises'
import { utils } from '@start9labs/start-sdk'
import { sdk } from './sdk'
import { socksHostId, socksPort } from 'tor-startos/startos/utils'
import {
  bchctlArgs,
  BlockchainInfo,
  blockchainSyncStatus,
  fastSyncBlocksFullChain,
  networkFlag,
  grpcHostId,
  networkPorts,
  rootDir,
  rpcHostId,
  rpcPlaintextPort,
  rpcRootCaFile,
  mainMounts,
  supportsFastSync,
  waitingForSyncTarget,
  withDataLock,
} from './utils'
import { bchdConf, defaultMinRelayFee } from './fileModels/bchd.conf'
import { storeJson } from './fileModels/store.json'

export { mainMounts }

export const main = sdk.setupMain(async ({ effects }) => {
  console.log('Starting BCHD!')

  const conf = await bchdConf.read().const(effects)
  const store = await storeJson.read().once()
  const network = store?.network ?? 'mainnet'
  const { rpc: rpcPort, peer: peerPort, grpc: grpcPort } = networkPorts[network]
  const netFlag = networkFlag[network]
  const netLabel = network.charAt(0).toUpperCase() + network.slice(1)
  const rpcUser = store?.rpcUser ?? 'bchd'
  const rpcPassword = store?.rpcPassword ?? ''
  const torEnabled = store?.torEnabled ?? true

  const grpcEnabled = (conf?.grpclisten ?? '') !== ''
  const onionOnly = store?.onionOnly ?? false
  if (onionOnly && !torEnabled)
    throw new Error(
      'Onion-Only Mode requires Tor Routing. Enable Tor Routing in RPC & Peers Settings before starting BCHD.',
    )
  // Public-IP changes apply on the next start without causing a restart.
  const isOnion = (ip: string) => ip.includes('.onion')
  const onions =
    (await storeJson
      .read((s) => s.externalip.filter(isOnion))
      .const(effects)) ?? []
  const publicIps = (store?.externalip ?? []).filter((ip) => ip && !isOnion(ip))

  const reindexRequest = store?.reindexRequest
  const rejection = `Chainstate reindex request ${reindexRequest} rejected:`
  let outputTail = ''
  let notifiedOfRejection = false
  function forwardReindexOutput(chunk: Buffer | string) {
    process.stdout.write(chunk)
    if (notifiedOfRejection) return
    const output = outputTail + chunk.toString()
    outputTail = output.slice(1 - rejection.length)
    if (!output.includes(rejection)) return
    notifiedOfRejection = true
    void sdk.notification
      .create(effects, {
        level: 'warning',
        title: 'Reindex Chainstate cancelled',
        message:
          'BCHD needs every block to rebuild the UTXO set. Turn off Prune Depth and Fast Sync before reindexing. If either has already removed blocks, delete this network’s data and sync again instead.',
      })
      .catch((err) =>
        console.warn('Unable to report the rejected reindex:', err),
      )
  }

  // Per-index rebuild visibility (logs only). When an index is toggled on, BCHD
  // rebuilds it from genesis on this start. BCHD's own log only shows an
  // AGGREGATE "INDX: Indexed N blocks ... height H/Y (PP%)" line, so announce
  // which index it is to make that progress attributable per-index. Flags are
  // cleared by the 'clear-index-pending' oneshot once RPC confirms catch-up done.
  if (store?.txindexCatchupPending) {
    console.log(
      '[Index Rebuild] Transaction Index is (re)building from genesis on this start. ' +
        'Live progress follows as "INDX: Indexed N blocks ... height H/Y (PP%)" log lines.',
    )
  }
  if (store?.addrindexCatchupPending) {
    console.log(
      '[Index Rebuild] Address Index is (re)building from genesis on this start ' +
        '(the slow index — upstream bchd issue #219). ' +
        'Live progress follows as "INDX: Indexed N blocks ... height H/Y (PP%)" log lines.',
    )
  }

  // Tor SOCKS over the bridge. Only the port is watched: with the 9050 fallback
  // it stays constant across tor install/update/uninstall, while the bridge host
  // differs between the tor binding and the fallback, and that alone must not
  // restart BCHD. A dead address is just connection-refused, so the Tor flags
  // are safe to pass whenever the user has Tor routing enabled, even before Tor
  // is installed.
  const torPort = await utils.Watchable.combine(
    effects,
    [
      sdk.host.getBridgeAddress(effects, {
        packageId: 'tor',
        hostId: socksHostId,
        internalPort: socksPort,
        fallbackPort: socksPort,
      }),
    ],
    ([address]) => new URL(`socks5://${address}`).port,
  ).const()
  const bridgeIp = await sdk.getOsIp(effects)
  const torSocks = `${bridgeIp}:${torPort}`

  // Track Tor install/run state dynamically for the health check (no restart).
  // Registered unconditionally so it arms and heals regardless of start order.
  let torInstalled = false
  let torRunning = false
  sdk.getStatus(effects, { packageId: 'tor' }).onChange((status) => {
    torInstalled = status !== null
    torRunning = status?.desired.main === 'running'
    return { cancel: false }
  })

  const configFile = '/tmp/bchd.conf'
  const bchdArgs: string[] = [
    `--configfile=${configFile}`,
    `--datadir=${rootDir}`,
    `--rpcuser=${rpcUser}`,
    `--rpcpass=${rpcPassword}`,
    `--rpclisten=:${rpcPort}`,
    `--listen=:${peerPort}`,
  ]

  if (netFlag) {
    bchdArgs.push(netFlag)
  }

  for (const ip of [...onions, ...publicIps]) {
    bchdArgs.push(`--externalip=${ip}`)
  }

  // The Peer onion forwarder presents the bridge IP to BCHD.
  if (onions.length > 0) {
    bchdArgs.push(`--sharedpeerip=${bridgeIp}`)
  }

  const fastSyncSet = conf?.fastsync === 1
  const fastSyncOn = supportsFastSync(network) && fastSyncSet
  const indexBlocked = fastSyncBlocksFullChain(
    network,
    fastSyncSet,
    store?.fastSyncUsed ?? false,
  )

  // txindex / addrindex (independent toggles, both incompatible with fastsync).
  // addrindex requires txindex; it's the slow index (issue #219) so it's only
  // passed when explicitly enabled alongside txindex.
  const txindexOn = !indexBlocked && conf?.txindex === 1
  const addrindexOn = conf?.addrindex === 1
  if (txindexOn) {
    bchdArgs.push('--txindex')
    if (addrindexOn) {
      bchdArgs.push('--addrindex')
    }
  }

  // fastsync: skip block validation before latest checkpoint (incompatible with txindex/addrindex)
  if (fastSyncOn) {
    bchdArgs.push('--fastsync')
  }

  if (torEnabled) {
    bchdArgs.push(`--onion=${torSocks}`)
    if (onionOnly) {
      bchdArgs.push(`--proxy=${torSocks}`)
    }
    if (store?.torIsolation) {
      bchdArgs.push('--torisolation')
    }
  }

  if (grpcEnabled) {
    bchdArgs.push(`--grpclisten=:${grpcPort}`)
  }

  // BIP 157/158 compact block filters
  if (conf?.nocfilters === 1) {
    bchdArgs.push('--nocfilters')
  }

  // Pruning
  const pruneDepth = store?.pruneDepth ?? 0
  if (pruneDepth > 0) {
    bchdArgs.push('--prune')
    bchdArgs.push(`--prunedepth=${pruneDepth}`)
  }

  if (reindexRequest) {
    bchdArgs.push(`--reindexchainstaterequest=${reindexRequest}`)
  }

  bchdArgs.push(`--dbcachesize=${conf?.dbcachesize ?? 450}`)
  bchdArgs.push(`--utxocachemaxsize=${conf?.utxocachemaxsize ?? 1024}`)
  if (conf?.maxpeers != null) {
    bchdArgs.push(`--maxpeers=${conf.maxpeers}`)
  }
  // Raise the RPC client cap above bchd's default of 10. During IBD the health
  // checks (sync, peers, RPC, gRPC) plus any consumer can briefly exceed 10
  // concurrent RPC clients while slow chain-locked calls are in flight, which
  // would otherwise reject calls with "Max RPC clients exceeded".
  bchdArgs.push('--rpcmaxclients=50')
  if (conf?.nopeerbloomfilters === 1) {
    bchdArgs.push('--nopeerbloomfilters')
  }
  // Older versions could save a fee of 0, which BCHD refuses. The argument wins
  // over bchd.conf, and the model reads such a value as the default.
  bchdArgs.push(`--minrelaytxfee=${conf?.minrelaytxfee ?? defaultMinRelayFee}`)

  // Mint RPC/gRPC TLS cert + key from the StartOS CA on every start so the
  // certificate covers startos.internal, the bridge/container IPs, and every
  // published binding address (excluding WAN IPv4, localhost and link-local).
  const readBindingHostnames = async (hostId: string, internalPort: number) =>
    sdk.host
      .getOwn(effects, hostId, (host) =>
        host
          ? utils
              .filledAddress(host, {
                hostId,
                internalPort,
                username: null,
                scheme: null,
                sslScheme: null,
                suffix: '',
              })
              .matchesAny([
                { visibility: 'private' },
                { exclude: { kind: 'ipv4' } },
              ])
              .filter({ exclude: { kind: ['localhost', 'link-local'] } })
              .hostnames.map((h) => h.hostname)
          : [],
      )
      .const()

  const rpcServed = await readBindingHostnames(rpcHostId, rpcPort)
  const grpcServed = grpcEnabled
    ? await readBindingHostnames(grpcHostId, grpcPort)
    : []
  const hostnames = Array.from(
    new Set([
      'startos.internal',
      await sdk.getContainerIp(effects).const(),
      '127.0.0.1',
      bridgeIp,
      ...rpcServed,
      ...grpcServed,
    ]),
  )
  const tlsCert = (
    await sdk.getSslCertificate(effects, hostnames).const()
  ).join('')
  const tlsKey = await sdk.getSslKey(effects, { hostnames })
  const rootCa = await sdk.getRootCa(effects)
  const volumeDir = '/media/startos/volumes/main'
  await mkdir(volumeDir, { recursive: true })
  await writeFile(`${volumeDir}/rpc.cert`, tlsCert)
  await writeFile(`${volumeDir}/rpc.key`, tlsKey, { mode: 0o600 })
  await writeFile(`${volumeDir}/${rpcRootCaFile}`, rootCa)

  bchdArgs.push(`--rpccert=${rootDir}/rpc.cert`)
  bchdArgs.push(`--rpckey=${rootDir}/rpc.key`)

  const bchdSub = sdk.SubContainer.of(
    effects,
    { imageId: 'bchd' },
    mainMounts,
    'node-sub',
  )

  // stunnel SubContainer: accepts plaintext HTTP on 8334, forwards to
  // BCHD's native TLS RPC on 127.0.0.1:8332. Required for ckpool-lineage
  // miners (asicseer-pool, ckpool) which have no TLS/SSL library at all.
  const stunnelSub = sdk.SubContainer.of(
    effects,
    { imageId: 'bchd' },
    mainMounts,
    'stunnel-sub',
  )

  const rpcArgs = bchctlArgs(rpcPort, rpcUser, rpcPassword)
  async function rpc(...args: string[]) {
    return bchdSub.exec([...rpcArgs, ...args])
  }

  async function rpcWithRetry(...args: string[]) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await rpc(...args)
      if (res.exitCode === 0) return res
      if (attempt < 2) await new Promise<void>((r) => setTimeout(r, 2000))
    }
    return rpc(...args)
  }

  async function grpcReady() {
    // Use a LISTEN-state check against /proc so we don't actually open a TCP
    // connection to the gRPC port. bchd's gRPC is HTTP/2 over TLS; any
    // bare TCP probe (nc -z, etc.) that accepts+closes without sending a
    // ClientHello causes the Go stdlib to log a `TLS handshake error
    // from <addr>: EOF` every probe interval. /proc/net/tcp is zero-touch.
    const hexPort = grpcPort.toString(16).toUpperCase().padStart(4, '0')
    const probe = await bchdSub.exec([
      'sh',
      '-c',
      `awk -v p=":${hexPort}" '$4=="0A" && $2 ~ p"$" {found=1} END{exit !found}' /proc/1/net/tcp /proc/1/net/tcp6`,
    ])
    return probe.exitCode === 0
  }

  // Per-index rebuild progress (logs only). When an index is toggled on it
  // rebuilds from genesis; BCHD logs a single AGGREGATE "INDX: Indexed N blocks
  // ... height H/Y (PP%)" line. We re-emit it labeled per-index, gated by the
  // store pending flags so a DISABLED index never prints (no phantom 0% spam).
  // Both indexes catch up in lockstep (same height), so when both are pending
  // the two lines correctly show the same %. Called from the primary daemon's
  // ready poll (which runs during the catch-up while RPC is down).
  let lastIndexLine = ''
  async function emitIndexRebuildProgress() {
    try {
      const s = await storeJson.read().once()
      const txPending = s?.txindexCatchupPending === true
      const adPending = s?.addrindexCatchupPending === true
      if (!txPending && !adPending) return // nothing rebuilding → silent
      const res = await bchdSub.exec([
        'sh',
        '-c',
        `f=$(ls -t /root/.bchd/logs/*/bchd.log "$HOME"/.bchd/logs/*/bchd.log 2>/dev/null | head -1); [ -n "$f" ] && grep -a Indexed "$f" | tail -1 || true`,
      ])
      if (res.exitCode !== 0) return
      const m = res.stdout.toString().match(/height \d+\/\d+ \([\d.]+%\)/)
      if (!m) return // no catch-up progress line yet
      const hy = m[0].replace(/^height /, '')
      if (hy === lastIndexLine) return // unchanged → don't repeat
      lastIndexLine = hy
      if (txPending)
        console.log(`[Index Rebuild] Transaction Index catch-up: ${hy}`)
      if (adPending)
        console.log(`[Index Rebuild] Address Index catch-up: ${hy}`)
    } catch {
      // never let log-emission break the health check
    }
  }

  const ignoredConfigKeys = [String.raw`externalip\[\]`, 'reindexchainstate']
  if (!supportsFastSync(network)) ignoredConfigKeys.push('fastsync')
  if (indexBlocked) ignoredConfigKeys.push('txindex', 'addrindex')
  const configFilter = `/^[[:space:]]*(${ignoredConfigKeys.join('|')})[[:space:]]*=/Id`

  return sdk.Daemons.of(effects)
    .addOneshot('prepare-node', {
      subcontainer: null,
      exec: {
        fn: async () => {
          // BCHD cannot negate INI booleans via CLI flags.
          await bchdSub.execFail([
            'sh',
            '-c',
            'if [ -e "$2" ]; then sed -E "$1" "$2" > "$3"; else : > "$3"; fi',
            'sh',
            configFilter,
            `${rootDir}/bchd.conf`,
            configFile,
          ])
          try {
            const mkdirRes = await bchdSub.exec(['mkdir', '-p', rootDir])
            if (mkdirRes.exitCode !== 0) {
              console.warn(
                `nocow: mkdir failed for ${rootDir}; continuing without chattr`,
              )
              return null
            }
            const chattrRes = await bchdSub.exec([
              'chattr',
              '-R',
              '+C',
              rootDir,
            ])
            if (chattrRes.exitCode !== 0) {
              console.warn(
                `nocow: chattr not applied for ${rootDir}; continuing startup`,
              )
            }
          } catch (err) {
            console.warn(
              'nocow: unable to set NoCOW attributes; continuing startup',
              err,
            )
          }
          return null
        },
      },
      requires: [],
    })
    .addDaemon('primary', {
      subcontainer: bchdSub,
      exec: {
        command: withDataLock('bchd', ...bchdArgs),
        sigtermTimeout: 300_000,
        ...(reindexRequest && { onStdout: forwardReindexOutput }),
      },
      ready: {
        display: 'RPC',
        fn: async () => {
          // Emit per-index rebuild progress here: this ready poll runs repeatedly
          // during startup WHILE RPC is still down, which is exactly when an index
          // catch-up runs (bchd rebuilds indexes during chain init, before the RPC
          // server starts). The sync-progress health check can't see it because it
          // needs RPC. emitIndexRebuildProgress reads the log file (not RPC), so it
          // works here. No-op unless an index was just toggled on.
          await emitIndexRebuildProgress()
          try {
            const res = await rpc('getinfo')
            return res.exitCode === 0
              ? { message: 'BCHD RPC is ready', result: 'success' }
              : { message: 'BCHD RPC is starting...', result: 'starting' }
          } catch {
            return { message: 'BCHD RPC is starting...', result: 'starting' }
          }
        },
      },
      requires: ['prepare-node'],
    })
    .addOneshot('clear-index-pending', {
      subcontainer: null,
      exec: {
        // 'primary' is ready only once RPC responds, which BCHD does only AFTER
        // index catch-up completes (catch-up runs during startup before RPC).
        // So reaching here means any pending index rebuild is finished — clear
        // the flags so restarts don't re-announce a rebuild that already ran.
        fn: async () => {
          const currentStore = await storeJson.read().once()
          if (
            currentStore?.txindexCatchupPending ||
            currentStore?.addrindexCatchupPending
          ) {
            await storeJson.merge(effects, {
              txindexCatchupPending: false,
              addrindexCatchupPending: false,
            })
          }
          return null
        },
      },
      requires: ['primary'],
    })
    .addHealthCheck('sync-progress', {
      ready: {
        display: 'Blockchain Sync',
        fn: async () => {
          try {
            const res = await rpcWithRetry('getblockchaininfo')
            if (res.exitCode !== 0)
              return { message: 'Waiting for sync info', result: 'loading' }
            const info = JSON.parse(res.stdout.toString()) as BlockchainInfo
            const sync = blockchainSyncStatus(network, info)
            if (sync.state === 'waiting') {
              return { message: waitingForSyncTarget, result: 'loading' }
            }
            if (sync.state === 'syncing') {
              return {
                message: `Syncing blocks... ${sync.percent} (${netLabel})`,
                result: 'loading',
              }
            }
            return {
              message: `Synced — block ${info.blocks} (${netLabel})`,
              result: 'success',
            }
          } catch {
            return { message: 'Waiting for sync info', result: 'loading' }
          }
        },
      },
      requires: ['primary'],
    })
    .addOneshot('synced-true', {
      subcontainer: null,
      exec: {
        fn: async () => {
          // Persist Fast Sync history before the config write can restart BCHD.
          await storeJson.merge(effects, {
            fullySynced: true,
            ...(fastSyncOn ? { fastSyncUsed: true } : {}),
          })
          if (fastSyncOn) {
            await bchdConf.merge(
              effects,
              { fastsync: 0 },
              { allowWriteAfterConst: true },
            )
          }
          return null
        },
      },
      requires: ['sync-progress'],
    })
    .addHealthCheck('peer-connections', {
      ready: {
        display: 'Peer Connections',
        fn: async () => {
          // Mirrors the BCHN reference.
          try {
            const res = await rpcWithRetry('getpeerinfo')
            if (res.exitCode !== 0)
              return { message: 'Unable to query peers', result: 'loading' }
            const peers = JSON.parse(res.stdout.toString()) as Array<{
              inbound: boolean
            }>
            const count = peers.length
            if (count === 0)
              return {
                message: 'No peers connected — node may be starting up',
                result: 'loading',
              }
            if (count < 3)
              return {
                message: `Only ${count} peer(s) connected`,
                result: 'loading',
              }
            const inbound = peers.filter((p) => p.inbound).length
            return {
              message: `${count} peers (${count - inbound} outbound, ${inbound} inbound)`,
              result: 'success',
            }
          } catch {
            return { message: 'Unable to query peers', result: 'loading' }
          }
        },
      },
      requires: ['primary'],
    })
    .addHealthCheck('grpc', {
      ready: {
        display: 'gRPC',
        fn: async () => {
          if (!grpcEnabled) {
            return {
              result: 'disabled' as const,
              message:
                'gRPC API is disabled — enable grpclisten in Node Settings to use it',
            }
          }
          try {
            return (await grpcReady())
              ? {
                  result: 'success' as const,
                  message: `gRPC API is listening on port ${grpcPort}`,
                }
              : {
                  result: 'loading' as const,
                  message: 'gRPC API is starting up...',
                }
          } catch {
            return {
              result: 'loading' as const,
              message: 'gRPC API is starting up...',
            }
          }
        },
      },
      requires: ['primary'],
    })
    .addHealthCheck('tor', {
      ready: {
        display: 'Tor',
        fn: () => {
          if (onionOnly && !torEnabled)
            return {
              result: 'failure' as const,
              message: 'Invalid config: Onion-Only Mode requires Tor Routing',
            }
          if (!torEnabled)
            return {
              result: 'disabled' as const,
              message: 'Tor proxy is disabled in config',
            }
          if (!torInstalled)
            return {
              result: 'disabled' as const,
              message: 'Tor is not installed',
            }
          if (!torRunning)
            return {
              result: 'disabled' as const,
              message: 'Tor is not running',
            }
          return {
            result: 'success' as const,
            message: onions.length
              ? store?.torIsolation
                ? 'Tor proxy active with stream isolation — inbound and outbound connections'
                : 'Tor proxy active — inbound and outbound connections'
              : store?.torIsolation
                ? 'Tor proxy active with stream isolation — outbound only. Add an onion address to enable inbound.'
                : 'Tor proxy active — outbound only. Add an onion address to enable inbound.',
          }
        },
      },
      requires: [],
    })
    .addHealthCheck('i2p', {
      ready: {
        display: 'I2P',
        fn: () => ({
          result: 'disabled' as const,
          message: 'I2P support is not implemented yet.',
        }),
      },
      requires: [],
    })
    .addHealthCheck('clearnet', {
      ready: {
        display: 'Clearnet',
        fn: () => {
          if (onionOnly)
            return {
              result: 'disabled' as const,
              message:
                'Onion-Only Mode: clearnet peers are reached through Tor',
            }
          return {
            result: 'success' as const,
            message: publicIps.length
              ? 'Inbound and outbound connections'
              : 'Outbound only. Publish an IP address to enable inbound.',
          }
        },
      },
      requires: [],
    })
    .addDaemon('rpc-plaintext', {
      subcontainer: stunnelSub,
      exec: {
        command: [
          'sh',
          '-c',
          `{ echo 'foreground = yes'; echo 'pid ='; echo 'debug = 0'; echo 'output = /dev/null'; echo 'syslog = no'; echo ''; echo '[rpc-plaintext]'; echo 'client = yes'; echo 'accept = :::${rpcPlaintextPort}'; echo 'socket = l:IPV6_V6ONLY=no'; echo 'connect = 127.0.0.1:${rpcPort}'; echo 'verify = 0'; } > /tmp/stunnel-rpc.conf && exec stunnel4 /tmp/stunnel-rpc.conf >/dev/null 2>&1`,
        ],
        sigtermTimeout: 5_000,
      },
      ready: {
        display: 'RPC Plaintext Proxy',
        fn: async () => {
          // Use /proc/net/tcp to check if stunnel is listening — avoids
          // opening a TCP connection to the TLS-terminating proxy which causes
          // Node.js to buffer the raw TLS handshake and exceed maxBuffer.
          const hexPort = rpcPlaintextPort
            .toString(16)
            .toUpperCase()
            .padStart(4, '0')
          try {
            const probe = await stunnelSub.exec([
              'sh',
              '-c',
              `awk -v p=":${hexPort}" '$4=="0A" && $2 ~ p"$" {found=1} END{exit !found}' /proc/1/net/tcp /proc/1/net/tcp6 2>/dev/null`,
            ])
            return probe.exitCode === 0
              ? {
                  result: 'success' as const,
                  message: `Plaintext RPC proxy ready on port ${rpcPlaintextPort} (stunnel → BCHD TLS)`,
                }
              : {
                  result: 'starting' as const,
                  message: 'Plaintext RPC proxy starting...',
                }
          } catch {
            return {
              result: 'starting' as const,
              message: 'Plaintext RPC proxy starting...',
            }
          }
        },
      },
      requires: ['primary'],
    })
})
