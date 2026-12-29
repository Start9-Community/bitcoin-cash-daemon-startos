# Bitcoin Cash Daemon (BCHD)

BCHD is a full node implementation of the Bitcoin Cash protocol written in Go.
It begins syncing the BCH blockchain the moment it launches — nothing needs
configuring first. This page covers what is specific to running it on StartOS.

## Documentation

- [BCHD](https://github.com/gcash/bchd) — the upstream project: the JSON-RPC and
  gRPC API reference, configuration options, and release notes.

## What you get on StartOS

- A full BCH node — downloads, verifies, and relays the entire blockchain, then stays in sync.
- A **JSON-RPC interface** (TLS on port 8332) that wallets, indexers, and other StartOS services connect to.
- A **plaintext RPC proxy** (stunnel, port 8334) for mining software (asicseer-pool, ckpool) that has no TLS support.
- A **gRPC API** (port 8335) with pub/sub notifications — used by Neutrino light clients for compact block filter synchronisation (BIP 157/158).
- **BIP 37 bloom filters** for SPV wallets.
- Full **transaction index** (`txindex`) and **address index** (`addrindex`) — required by wallets and indexers that look up arbitrary txids or addresses.
- **Tor** support — routing is on by default and needs the Tor service installed and running. Stream isolation is also on by default. Change either setting from **RPC & Peers Settings**.
- Multiple network support: **mainnet**, **testnet3**, **testnet4**, **chipnet**, and **regtest**.

## Getting started

BCHD begins its Initial Block Download the moment it launches. A full IBD takes
several hours to a day depending on hardware and network speed. Watch progress on
the **Dashboard** or open **Node Info**. Both say **Waiting for a sync target**
until BCHD knows the height it needs to reach, even if peers are already
connected. Regtest can report completion without a peer.

Dependent StartOS services (Fulcrum BCH, BCH Explorer, mining pools) connect to
BCHD automatically when you install them. They will indicate they are waiting for
sync to complete before becoming fully operational.

## RPC access

The JSON-RPC API listens on **port 8332** (TLS). External wallets and apps that
trust the StartOS root CA point to this port.

For mining software (ASICSeer, EloPool, ckpool) that has no TLS library, the
**RPC Plaintext Proxy** at **port 8334** (plain HTTP via stunnel) forwards all
connections to BCHD's native TLS RPC transparently.

BCHD accepts one RPC username and password:

- **Actions → View RPC Credentials** — display the username, password and port.
- **Actions → Change RPC Credentials** — replace them with a username you choose
  and a new random password. BCHD restarts if it is running, and anything still
  using the old ones loses RPC access. Dependent StartOS services pick up the
  new ones the next time they start.

## gRPC / Neutrino

BCHD's gRPC API (**port 8335**, TLS) serves BIP 157/158 compact block filters for
Neutrino light clients. It is on by default; turn it off under **Actions → Node
Settings** if you don't need it. Neutrino clients connect directly to port 8335
using a BCH-aware gRPC library.

## Configuration

All settings are actions on the service page.

- **Chain Network** — mainnet (default), testnet3, testnet4, chipnet, or regtest. Every port changes with it, and each network keeps its own data.
- **Node Settings** — transaction and address indexes, Fast Sync, pruning, the gRPC toggle, bloom filters, compact block filters, and cache sizes.
- **RPC & Peers Settings** — maximum peers, Onion-Only Mode, Tor routing and stream isolation, and whether to advertise a clearnet address for inbound peers. Onion-Only Mode requires Tor Routing; BCHD will not start if you leave Onion-Only Mode on and turn Tor Routing off.
- **Mempool & Block Policy** — excessive block size and the minimum relay fee, which must be above 0. Excessive Block Size does not decide which blocks are valid, except on regtest.

If BCHD is running, saving a changed setting restarts it.

Two settings under **Node Settings** are worth reading before you change them:

- **Address Index** is the slow one. It can turn a one-to-two-day sync into weeks, and Fulcrum BCH and BCH Explorer do not need it — they build their own. Leave it off unless something queries addresses from BCHD directly. If it was on before the update to package `0.22.4:0`, BCHD builds it again on the first start and does not sync or answer until that is done; turning it off ends the wait.
- **Fast Sync** cannot be undone. It skips every block before the last checkpoint, so those blocks are never downloaded and the transaction index can never be built afterwards. Recovering means **Delete Mainnet Data** and a full re-sync from scratch. It works on mainnet only, and must stay on until the node is synced. It is then turned off by itself.

## Maintenance actions

- **Reindex Chainstate** — rebuild only the UTXO set from the blocks you already have. Use it if the chainstate is corrupted but the blocks are intact; it restarts the node and takes hours. You can stop BCHD in between; it continues from its last saved progress. An unsaved rebuild starts again after a crash without rerunning the action. It needs every block, so it does not work on a node that is or was pruned, or that used Fast Sync. Leave Prune Depth and Fast Sync off until it is done. BCHD 0.22.3 changed Regtest rules; upstream recommends starting Regtest from an empty data directory after upgrading.
- **Delete Peer List** — forget cached peers and rediscover from DNS seeds. The service must be stopped.
- **Delete Test Network Data** — wipe data for test networks you no longer need. Switch away from a test network before deleting it, and stop BCHD before running this action.
- **Delete Mainnet Data** — stop BCHD, then delete the mainnet blockchain and start over. Configuration and credentials are kept. This is the way to recover the transaction index after using Fast Sync.
- **Node Info** — live version, network, connection count, block height, and sync progress.

## Ports

The plaintext proxy is always on port 8334. Every other port changes with the
selected network.

| Network  | JSON-RPC (TLS) | P2P   | gRPC (TLS) |
| -------- | -------------- | ----- | ---------- |
| mainnet  | 8332           | 8333  | 8335       |
| testnet3 | 18332          | 18333 | 18335      |
| testnet4 | 28332          | 28333 | 28335      |
| chipnet  | 48334          | 48333 | 48335      |
| regtest  | 18444          | 18445 | 18446      |

## Inbound peers through Tor

With Tor installed and running, open **Interfaces → Peer Interface → Add Onion Service** to let other nodes reach yours without opening a port on your router. A running BCHD restarts to announce the address. Peers connecting directly keep their existing per-IP limit.

## Outbound traffic

If you publish the **Peer** interface through StartTunnel to keep your home IP private, send BCHD's outbound traffic through that tunnel too. Connections BCHD opens itself to clearnet peers otherwise leave through your home router, so those peers see your home IP. While BCHD connects through Tor only, this doesn't apply. If you use the tunnel for another reason, such as a port your router can't forward, there is nothing to change.

## Limitations

- Downgrading from package `0.22.2:3` to an earlier package is blocked to preserve Onion-Only Mode. To return to an earlier package, restore a backup made with it.
- Blockchain data is not backed up. Backups cover configuration and credentials only.
  Block and chainstate data re-sync after a restore.
- Shutdown can take up to 5 minutes while the database flushes; let it finish rather
  than force-stopping.
- Configure RPC and gRPC clients to trust your server's StartOS root CA.
