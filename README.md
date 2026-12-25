<p align="center">
  <img src="icon.png" alt="BCHD Logo" width="21%">
</p>

# Bitcoin Cash Daemon on StartOS

> Everything not listed in this document should behave the same as upstream
> BCHD. If a feature, setting, or behavior is not mentioned here, the upstream
> documentation is accurate and fully applicable — see the Documentation
> section of `instructions.md` for links.

[BCHD](https://github.com/gcash/bchd) is a full-node implementation of the Bitcoin Cash protocol written in Go, with JSON-RPC, a gRPC API with pub/sub, BIP 157/158 compact block filters, and BIP 37 bloom filters. This package builds it from source, runs it on any of five BCH networks, and adds a plaintext RPC proxy for mining software that cannot speak TLS.

- **Upstream repo:** <https://github.com/gcash/bchd>
- **Wrapper repo:** <https://github.com/Start9-Community/bitcoin-cash-daemon-startos>

---

## Table of Contents

- [Image and Container Runtime](#image-and-container-runtime)
- [Volume and Data Layout](#volume-and-data-layout)
- [File Models](#file-models)
- [Dependencies](#dependencies)
- [Network Access and Interfaces](#network-access-and-interfaces)
- [Installation and First-Run Flow](#installation-and-first-run-flow)
- [Actions](#actions)
- [Tasks](#tasks)
- [Health Checks](#health-checks)
- [Backups and Restore](#backups-and-restore)
- [Limitations and Differences](#limitations-and-differences)
- [Quick Reference for AI Consumers](#quick-reference-for-ai-consumers)

---

## Image and Container Runtime

One image, built from the BCHD release pinned in `upstream-project` with the patches in `patches/`. Because BCHD is pure Go, the build cross-compiles natively for every target rather than emulating one — which is why this package can offer riscv64 where most cannot.

| Property      | Value                                                           |
| ------------- | --------------------------------------------------------------- |
| Image         | Built from this repo's `Dockerfile`                             |
| Architectures | x86_64, aarch64, riscv64                                        |
| Command       | `bchd`, with the settings passed as flags on top of `bchd.conf` |

| Subcontainer  | Purpose                                                              |
| ------------- | -------------------------------------------------------------------- |
| `node-sub`    | The `bchd` daemon — the one to `attach` to, and where `bchctl` lives |
| `stunnel-sub` | The plaintext RPC proxy                                              |

The image also ships `bchctl`, which the package uses for its health checks. TLS certificates are minted from the StartOS CA on every start.

**BCHD gets its settings from a runtime copy of `bchd.conf` and from flags; the flags win.** The copy omits legacy `externalip[]`, persistent `reindexchainstate`, and Fast Sync lines. It also omits index flags when Mainnet Fast Sync forbids indexing. Other lines, such as `dbflushinterval`, `excessiveblocksize`, and hand-edited `gcpercent=10`, reach BCHD unchanged.

## Volume and Data Layout

Two volumes: `main` holds the chain and everything else, and `public` holds only what dependent services read.

| Volume   | Mount Point | Purpose                                                        |
| -------- | ----------- | -------------------------------------------------------------- |
| `main`   | `/data`     | Blockchain, chainstate, indexes, config, credentials, TLS keys |
| `public` | —           | `rpc/rpc.json`, for dependents to mount read-only              |

| Path                      | Written by              | Holds                                       |
| ------------------------- | ----------------------- | ------------------------------------------- |
| `bchd.conf`               | The package             | Node configuration                          |
| `store.json`              | The package             | Package state: network, credentials, flags  |
| `rpc.cert` / `rpc.key`    | StartOS CA, every start | TLS certificate and key for RPC and gRPC    |
| `root-ca.pem`             | StartOS, every start    | Root CA copy used by `bchctl` to verify RPC |
| `mainnet/`, `testnet/`, … | BCHD                    | One data directory per network              |

**Each network keeps its own directory**, so switching networks does not destroy the chain you already have — mainnet data survives a trip to chipnet and back.

The volume is marked NoCOW (`chattr +C`) on first start. That matters on btrfs, where copy-on-write plus a blockchain's sequential append pattern fragments the filesystem badly. It is applied best-effort: a filesystem that does not support it logs a warning and start-up continues.

## File Models

Three models: `bchd.conf` holds what upstream considers configuration, `store.json` holds what only StartOS knows, and `rpc.json` holds what dependents read.

| File         | Format | Modelled                | Written by                  |
| ------------ | ------ | ----------------------- | --------------------------- |
| `bchd.conf`  | INI    | Yes — `FileHelper.ini`  | Init and the config actions |
| `store.json` | JSON   | Yes — `FileHelper.json` | Init, actions, and `main`   |
| `rpc.json`   | JSON   | Yes — `FileHelper.json` | Init, from `store.json`     |

**`bchd.conf`** carries the index toggles, cache sizes, peer limits, filter settings, and relay policy. The package watches the file, so a running BCHD restarts when a value in it changes, through an action or by hand. An action that touches a setting rewrites its key and leaves lines the package does not know in place.

INI values come back as **strings**, which the model normalizes: `"0"`/`"1"`/`"true"` all coerce to a numeric `0`/`1`. Without that, a flag set to `0` would fail a numeric comparison and silently fall through to its default — meaning a setting could not be turned off at all.

**`store.json`** carries what has no place in BCHD's own config: the selected network, the RPC username and password, the Tor preferences, the prune depth, the advertised external addresses, the last `reindexRequest` ID for the selected network, Fast Sync history, and per-index catch-up markers.

**`rpc/rpc.json`** on the `public` volume is a copy of four `store.json` fields — `network`, `fullySynced`, `rpcUser`, `rpcPassword` — kept current by an init handler that watches `store.json`. Dependents (Fulcrum BCH, BCH Explorer, the mining pools) mount `public`'s `rpc/` read-only to learn the chain and the login, so they never see `main`.

`rpc.cert`, `rpc.key` and `root-ca.pem` are generated, not modelled. The StartOS CA issues the certificate on each start for `startos.internal`, the container IP, `127.0.0.1`, the bridge IP and published binding addresses except public IPv4 and link-local addresses. `bchctl` verifies against `root-ca.pem`, a copy of the StartOS root CA.

## Dependencies

Tor, and **only while Tor routing is enabled**.

| Setting                  | Tor dependency              |
| ------------------------ | --------------------------- |
| Tor Routing on (default) | Required, `kind: 'running'` |
| Tor Routing off          | Not a dependency at all     |

Tor exports no interface of its own, so the package resolves its SOCKS proxy over the internal bridge, with a fallback that keeps the address stable while Tor is absent or restarting. That fallback is what makes it safe to pass the Tor flags unconditionally: an unreachable proxy is a refused connection, not a start-up failure.

The Tor **health check** tracks install and run state live, so installing or stopping Tor changes what the check reports without restarting the node.

## Network Access and Interfaces

Four interfaces, and their ports move with the selected network.

| Interface           | Id              | Type | Mainnet Port | Description                                     |
| ------------------- | --------------- | ---- | ------------ | ----------------------------------------------- |
| RPC Interface       | `rpc`           | api  | 8332         | JSON-RPC over TLS                               |
| Peer Interface      | `peer`          | p2p  | 8333         | The Bitcoin Cash P2P network                    |
| RPC Plaintext Proxy | `rpc-plaintext` | api  | 8334         | JSON-RPC without TLS, for miners                |
| gRPC Interface      | `grpc`          | api  | 8335         | Compact filters and pub/sub — only when enabled |

| Network  | RPC   | Peer  | gRPC  |
| -------- | ----- | ----- | ----- |
| mainnet  | 8332  | 8333  | 8335  |
| testnet3 | 18332 | 18333 | 18335 |
| testnet4 | 28332 | 28333 | 28335 |
| chipnet  | 48334 | 48333 | 48335 |
| regtest  | 18444 | 18445 | 18446 |

The plaintext proxy's port does **not** move with the network; it is always 8334.

**RPC and gRPC are declared as pass-through TLS**, not as HTTP. BCHD terminates TLS itself with a certificate minted from the StartOS CA on every start, and StartOS forwards raw TLS to it rather than proxying HTTP. Declaring them as HTTP made the reverse proxy probe the backend every half minute, filling the log with handshake errors and breaking gRPC forwarding outright. Clients verify the certificate against the StartOS root CA.

**The plaintext proxy exists for one reason.** ckpool-lineage mining software — asicseer-pool, ckpool — has no TLS library at all and can only speak plain HTTP JSON-RPC. The proxy accepts plaintext and forwards it to BCHD's TLS RPC over loopback inside the service, so TLS is never actually absent on BCHD's side; it just terminates one hop earlier. When upstream miners gain TLS, this daemon and its interface go away together.

The gRPC interface is exported only when gRPC is enabled, so its absence from the address list is a configuration state rather than a fault.

## Installation and First-Run Flow

Install seeds `bchd.conf`, generates a random RPC password for the username `bchd`, and turns Tor routing on. There is no task and no wizard; the node starts syncing mainnet immediately.

Startup writes the RPC/gRPC certificate and key and the root CA copy before the oneshot that applies NoCOW and removes legacy external-IP lines. The node then starts, followed by the plaintext proxy.

**Initial sync is the long part**, and two settings decide how long. The defaults — transaction index on, Fast Sync off — give a complete, useful node that takes a day or two on mainnet. The alternatives are covered under [Actions](#actions), and one of them is irreversible.

Once the sync completes, the package records it and turns Fast Sync off if it was on.

## Actions

Eleven visible actions, plus one hidden. The ones that matter most are in **Node Settings**, because two of its toggles have permanent consequences.

### Node Info — ungrouped

Reports version, network, peer count, and sync progress from the running node, each as its own labelled field. Read-only, `only-running`, immediate.

### Chain Network — Configuration

Switches which BCH network the node runs: mainnet, testnet3, testnet4, chipnet, or regtest.

- **What it changes:** `network` in the store, and with it every interface's port and the data directory in use.
- **Cost:** **restarts immediately**, and the newly selected network syncs from scratch if it has no prior data.
- **Repeat safety:** idempotent, and a no-op when the selection is unchanged. Existing data for other networks is preserved, not deleted.

### Node Settings — Configuration

Indexes, pruning, Fast Sync, gRPC, filters, and cache sizes.

- **What it changes:** most of `bchd.conf`, plus `pruneDepth` and the index catch-up markers in the store.
- **Cost:** a running BCHD restarts immediately when a setting changes. Turning an index **on** makes that start build it from genesis before the RPC server comes up, which can take a long time and is not interruptible.
- **Repeat safety:** idempotent — except that Fast Sync is not, see below.

Three constraints are enforced here rather than left to fail at run time, because BCHD hard-exits on the conflicting combinations:

- **Address Index requires Transaction Index**, and is the slow one. It can turn a two-day sync into weeks. Most consumers, including Fulcrum and typical explorers, build their own address index and do not need it.
- **Pruning forces both indexes off.**
- **On Mainnet, Fast Sync forces both indexes off, and is permanent.** It skips every block before the latest checkpoint, so those blocks are never downloaded and cannot be indexed afterwards. Once it has been used on a data directory, Transaction Index is locked out for the life of that directory — the action will refuse to enable it and say so. The only way back is Delete Mainnet Data and a full re-sync.

Fast Sync has two more limits. **It works on Mainnet only**: the package reads the last Fast Sync assignment in `bchd.conf`, including `FastSync` in `[Application Options]`, and passes `--fastsync` only on Mainnet. Saving settings on a test network preserves the preference and leaves its indexes independent of Fast Sync. **It must stay on until the node is synced**: with the UTXO set only partly downloaded, BCHD exits with "a fast sync has not finished downloading the UTXO set" until the setting is on again. The package turns it off by itself when the sync is done.

### RPC & Peers Settings — Configuration

Peer limits, Onion-Only Mode, Tor routing, Tor stream isolation, and whether to advertise clearnet inbound addresses.

- **What it changes:** `maxpeers` in `bchd.conf`; the Onion-Only, Tor and advertise flags in the store.
- **Cost:** **restarts unconditionally**, even if nothing changed. The Tor flags live in the store, which `main` reads without watching, so a restart is the only thing that makes a Tor toggle take effect instead of leaving the running node's flags stale.
- **Repeat safety:** idempotent.
- **Worth knowing:** stream isolation gives a fresh circuit per peer, and causes aggressive peer churn during initial sync. It is enabled on fresh installations; turn it off here if peer churn slows your sync. Advertising clearnet inbound is also off by default, and never happens in Onion-Only Mode.
- **Onion-Only Mode requires Tor Routing.** BCHD refuses to start with Onion-Only Mode on and Tor Routing off, rather than making direct clearnet connections.
- **Onion-Only Mode passes `--proxy` as well as `--onion`**, both Tor's SOCKS address: every outbound connection, clearnet peers and DNS seeding included, goes through Tor. BCHD has no `onlynet` option, so it cannot restrict peers to .onion addresses. It keeps `--listen`, because inbound onion connections arrive on the peer port.
- **An onion address on the Peer interface raises BCHD's limit per address.** Every peer that comes in through Tor has the address of the StartOS bridge, and BCHD accepts five peers per address unless it is a loopback one. The package then passes `--maxpeersperip` with the value of `maxpeers`; a `maxpeersperip` line in `bchd.conf` is left alone. A ban still hits the shared address, so one misbehaving Tor peer keeps the others out until it ends.
- **BCHD announces the onion addresses of the Peer interface**, and restarts by itself when one is added or removed, because it reads its own addresses only at startup. A changed public IP does not restart it and waits for the next start.

### Mempool & Block Policy — Configuration

Excessive block size and minimum relay fee. Writes `bchd.conf` only; a running BCHD restarts when a value changes.

- **Excessive Block Size** does not decide which blocks are valid, except on regtest. BCHD announces it to its peers (`EB` in the user agent) and sizes its P2P and RPC message limits for it. It takes 32000000, BCHD's own default on mainnet, up to 4294967295. On testnet4 and chipnet BCHD's default is 2000000, but the package always writes the value of the form.
- **Minimum Relay Fee** must be at least 0.00000001 and at most 21000000 BCH/kB. The package uses the default 0.00001 for an out-of-range saved value, including a legacy zero that BCHD will not accept. Transactions below the fee are neither relayed nor mined; BCHD has no free transactions.

### Credentials — two actions

**BCHD accepts exactly one RPC username and password** (`--rpcuser`/`--rpcpass`), so the package stores one pair. It is what the node authenticates with, what the health checks use, and what dependent packages read from `public`'s `rpc/rpc.json`.

**View RPC Credentials** shows the username, password (masked), and the RPC port of the network in use, each as its own copyable field. **Change RPC Credentials** replaces the pair with a username the user enters (letters and digits) and a new random password, shows both, and restarts BCHD if it is running. It warns before replacing an existing pair; the old password cannot be recovered.

### Maintenance — four actions

| Action                   | Availability   | What it does                                               |
| ------------------------ | -------------- | ---------------------------------------------------------- |
| Reindex Chainstate       | any            | Restarts BCHD to rebuild the UTXO set from existing blocks |
| Delete Peer List         | `only-stopped` | Removes the cached peer addresses                          |
| Delete Test Network Data | `only-stopped` | Deletes data for selected test networks                    |
| Delete Mainnet Data      | `only-stopped` | Deletes the entire mainnet data directory                  |

- **Reindex Chainstate** records a new request ID and restarts. It rebuilds only the UTXO set, not the block index, so it is much faster than a full re-download — hours rather than days — and is the right response to a corrupted chainstate with intact blocks. There is no RPC until it is done; BCHD logs `Re-index progress` every five minutes.
  - **After a stop or crash**, BCHD retries an unsaved request, resumes a saved rebuild from its most recent checkpoint, and does not repeat a saved completion. Each launch passes the same request ID. BCHD stores that ID in the same transaction as the resume marker; neither an old log nor a successful RPC clears the request.
  - **It needs every block.** The action is disabled while Prune Depth is set, and on Mainnet while Fast Sync is on or after it was used. If the database was pruned earlier, BCHD refuses the request, logs the reason, and starts with the existing chainstate. StartOS reports the refusal as a notification.
  - **Leave Prune Depth and Fast Sync off until it is done.** With one of them on and a rebuild unfinished, BCHD exits with "the UTXO set re-index needs all blocks" until it is off again.
  - A change of network cancels a rebuild that has not started yet.
- **Delete Peer List** requires the service stopped, and the node rediscovers peers from DNS seeds on the next start. Expect a few minutes with no peers afterwards.
- **Delete Test Network Data** refuses to delete the configured test network, even when BCHD is stopped. Switch away first. Mainnet is not offered.
- **Delete Mainnet Data** requires an explicit confirmation toggle and deletes the whole mainnet directory. Configuration and credentials survive. It also clears the Fast Sync marker, which is its real purpose: it is the only way to make Transaction Index available again after Fast Sync has been used.

The deletion actions lock the data volume against a concurrent BCHD start.

### Auto-Configure — hidden

**Not user-facing.** It exists so a dependent package — Fulcrum, an explorer, a mining pool — can raise a task that sets exactly the BCHD settings it needs, with those fields pre-filled and locked. It writes only the fields the task sets and leaves every other setting as the user had it. It still applies the index interlocks: Transaction Index stays off while pruning, and while Fast Sync is on or has been used, in which case it says so instead of starting a node BCHD would refuse. A support agent should never tell a user to go find it; they will encounter it as a task on this service's page, raised by another.

## Tasks

None. This package raises no tasks, so the service is never held on a prompt and its ordinary controls are always available.

## Health Checks

Eight checks. Three probe the node, and five report on state that would otherwise be invisible.

| Check              | Displayed as          | Method                                         |
| ------------------ | --------------------- | ---------------------------------------------- |
| `primary`          | "RPC"                 | `bchctl getinfo` succeeds                      |
| `sync-progress`    | "Blockchain Sync"     | `getblockchaininfo`, comparing height to peers |
| `peer-connections` | "Peer Connections"    | `getpeerinfo`, counting inbound and outbound   |
| `grpc`             | "gRPC"                | The gRPC port is in LISTEN state               |
| `rpc-plaintext`    | "RPC Plaintext Proxy" | The proxy port is in LISTEN state              |
| `tor`              | "Tor"                 | Configuration plus Tor's live package status   |
| `clearnet`         | "Clearnet"            | Onion-Only Mode plus advertised addresses      |
| `i2p`              | "I2P"                 | Always disabled — not implemented              |

**Blockchain Sync and Node Info compare local height to `syncheight`.** BCHD omits this field when it lacks a nonzero sync target, even if peers are connected. Both displays report "Waiting for a sync target" in that case, except on regtest. Do not infer a target from `headers`, which equals the local block height. Node Info reports the network without an archival label: BCHD 0.22.4 reports `pruned: false` even when pruning is active.

**The gRPC and plaintext-proxy checks read `/proc` rather than opening a socket.** Both ports are TLS-terminating, and a bare TCP probe that connects and closes without a handshake makes the server log a handshake error every poll (at debug level since BCHD 0.22.3). Reading the kernel's socket table is zero-touch.

**"Peer Connections" reports `loading`, not failure, below three peers.** A node that has just started legitimately has none.

**"Tor" reports the specific reason it is not active** — disabled in config, not installed, or not running — and distinguishes outbound-only from inbound-and-outbound by whether an onion address is being advertised. It also flags one invalid combination outright: Onion-Only Mode with Tor routing switched off.

"Clearnet" makes the same outbound-only distinction, based on whether a public address is advertised, and reports disabled in Onion-Only Mode.

**Index rebuild progress appears in the logs, not in a check.** BCHD logs one aggregate line covering all indexes, so the package re-emits it labelled per index while a rebuild is pending. The update to BCHD 0.22.4 is one such case: it builds the Address Index of an older version again on the first start. It comes from the RPC readiness poll rather than from the sync check, because an index rebuild happens _before_ the RPC server starts — which is exactly when the sync check cannot run.

## Backups and Restore

The `main` volume is copied, with each network's data directory and `logs/` excluded:

| Excluded                                                         | Why                                                                     |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `/mainnet/`, `/testnet/`, `/testnet4/`, `/chipnet/`, `/regtest/` | The chain, indexes and peer list of each network, all rebuilt by a sync |
| `/logs/`                                                         | Log output                                                              |

BCHD names each network's data directory after the network, except testnet3, which it keeps in `testnet/`. It writes its logs inside the container, so `logs/` only exists on an install that once wrote them to the volume.

So the backup is the **configuration**, not the chain: `bchd.conf`, `store.json` with its credentials and network selection, and the TLS files (`rpc.cert`, `rpc.key`, `root-ca.pem`), which are re-minted from the StartOS CA on start.

The `public` volume is not backed up: it is rewritten from `store.json` on every init, restore included.

**A restored node re-syncs from scratch.** A fresh backup target holds configuration instead of hundreds of gigabytes of chain data. Restoring clears the old chain's sync status and Fast Sync history without changing the node's settings. Anything depending on this node's RPC will be unusable until the sync completes.

The RPC credentials surviving is what stops dependent packages from needing reconfiguration; the TLS files are re-minted from the StartOS CA on every start, so clients should trust the StartOS root CA rather than pinning a leaf certificate.

## Limitations and Differences

Downgrading from `0.22.2:3` to an earlier package is blocked: earlier packages cannot preserve Onion-Only Mode after this release's configuration migration. Restore a backup made with the earlier package instead.

1. **Fast Sync is a one-way door.** Using it permanently prevents the Transaction Index on that data directory; recovering means deleting all mainnet data and re-syncing.
2. **The Address Index is impractically slow.** It is off by default and should stay off unless something queries addresses from BCHD directly.
3. **RPC and gRPC use certificates minted from the StartOS CA.** Clients that pinned the old self-signed certificate must trust the StartOS root CA instead.
4. **The plaintext RPC proxy is a StartOS-only workaround** for mining software with no TLS support, and will be removed when upstream no longer needs it.
5. **Blockchain data is not backed up**, by design.
6. **I2P is not implemented.** The health check reports it as permanently disabled.
7. **A setting the package passes as a flag wins over a line in `bchd.conf`**, so ports, credentials and Tor cannot be changed by editing the file.

---

## Quick Reference for AI Consumers

```yaml
package_id: bchd
image: built from ./Dockerfile # bchd cross-compiled from upstream Go source
architectures:
  - x86_64
  - aarch64
  - riscv64
subcontainers:
  - node-sub # the bchd daemon
  - stunnel-sub # the plaintext RPC proxy
volumes:
  main: /data
  public: rpc/rpc.json for dependents; not backed up
file_models:
  - bchd.conf
  - store.json
  - rpc.json
  # rpc.cert / rpc.key / root-ca.pem are minted from the StartOS CA on every start, not modelled
startos_managed_env_vars: [] # settings reach bchd through flags and bchd.conf
dependencies:
  - tor # required only while Tor routing is enabled; kind: running
interfaces:
  rpc: { type: api, port: 8332 } # TLS pass-through
  peer: { type: p2p, port: 8333 }
  rpc-plaintext: { type: api, port: 8334 } # always 8334, all networks
  grpc: { type: api, port: 8335 } # exported only when gRPC is enabled
actions:
  - runtime-info
  - network-settings
  - node-settings
  - rpc-peers-settings
  - mempool-settings
  - view-rpc-credentials
  - generate-rpc-credential
  - reindex-chainstate
  - delete-peers
  - delete-test-network-data
  - delete-mainnet-data
  - autoconfig # hidden; called by dependent packages
tasks: []
health_checks:
  - primary # displayed "RPC"
  - sync-progress # displayed "Blockchain Sync"
  - peer-connections # displayed "Peer Connections"
  - grpc # displayed "gRPC"
  - rpc-plaintext # displayed "RPC Plaintext Proxy"
  - tor # displayed "Tor"
  - clearnet # displayed "Clearnet"
  - i2p # displayed "I2P"; always disabled
```
