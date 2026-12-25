import { randomUUID } from 'node:crypto'
import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'
import { bchdConf } from '../fileModels/bchd.conf'
import { shape, storeJson } from '../fileModels/store.json'

export const current = VersionInfo.of({
  version: '0.22.4:0',
  releaseNotes: {
    en_US: `- Updates BCHD to 0.22.4: faster sync, security and consensus fixes, double spend proofs, and support for Tor v3, so the node can announce its own onion address. BCHD uses more memory than before, most of all during a sync.
- If Address Index is on, BCHD builds it again on the first start. On Mainnet this is very slow, and until it is done the node does not sync or answer other services. If nothing needs it, turn it off under Node Settings. Fulcrum and the BCH Explorer do not need it.
- Fix: after a restart or crash, BCHD resumes Reindex Chainstate from its last saved progress. It retries an unsaved rebuild and does not repeat a saved completion. Before, a stop or restart during a rebuild, or soon after it, could leave the node with an incomplete UTXO set and no error. If you stopped BCHD at such a moment, run Reindex Chainstate again.
- Reindex Chainstate is now disabled while Prune Depth or Fast Sync is on and after Fast Sync was used, because BCHD needs every block for it.
- BCHD no longer relays transactions without a fee. Minimum Relay Fee must be above 0, and a saved 0 becomes the default 0.00001.
- Fast Sync works on Mainnet only and is now ignored on the other networks.
- Excessive Block Size no longer decides which blocks are valid, except on Regtest. It sets the block size BCHD announces to its peers and its message limits.
- BCHD can now accept more than five peers at a time through Tor. With an onion address on the Peer Interface, only the StartOS bridge IP uses Max Peers as its per-IP limit, unless bchd.conf sets maxpeersperip. Other IPs keep their existing limit.
- BCHD now restarts by itself when you add an onion address to the Peer Interface or remove one, so the change takes effect right away.
- Fix: a section header such as [Application Options] in bchd.conf no longer makes BCHD restart over and over.`,
    es_ES: `- Actualiza BCHD a la versión 0.22.4: sincronización más rápida, correcciones de seguridad y de consenso, pruebas de doble gasto y compatibilidad con Tor v3, con la que el nodo puede anunciar su propia dirección onion. BCHD usa más memoria que antes, sobre todo durante una sincronización.
- Si Address Index está activado, BCHD vuelve a construirlo en el primer arranque. En Mainnet esto es muy lento y, hasta que termina, el nodo no sincroniza ni responde a otros servicios. Si nada lo necesita, desactívalo en Node Settings. Fulcrum y BCH Explorer no lo necesitan.
- Corrección: tras un reinicio o un fallo, BCHD retoma Reindex Chainstate desde el último progreso guardado. Si no se había guardado, vuelve a intentarlo; si terminó y se guardó, no lo repite. Antes, detener o reiniciar el servicio durante la reconstrucción, o poco después, podía dejar el nodo con un conjunto UTXO incompleto y sin ningún error. Si detuviste BCHD en un momento así, ejecuta Reindex Chainstate otra vez.
- Reindex Chainstate está ahora desactivado mientras Prune Depth o Fast Sync estén activados y después de haber usado Fast Sync, porque BCHD necesita todos los bloques para ello.
- BCHD ya no retransmite transacciones sin comisión. Minimum Relay Fee debe ser mayor que 0, y un 0 guardado pasa al valor predeterminado, 0.00001.
- Fast Sync solo funciona en Mainnet y ahora se ignora en las demás redes.
- Excessive Block Size ya no decide qué bloques son válidos, salvo en Regtest. Fija el tamaño de bloque que BCHD anuncia a sus pares y sus límites de mensajes.
- BCHD ya puede aceptar más de cinco pares a la vez a través de Tor. Con una dirección onion en Peer Interface, solo la IP del puente de StartOS usa Max Peers como límite por IP, salvo que bchd.conf defina maxpeersperip. Las demás direcciones conservan su límite.
- BCHD se reinicia ahora por sí solo cuando añades o quitas una dirección onion en Peer Interface, así que el cambio se aplica enseguida.
- Corrección: un encabezado de sección como [Application Options] en bchd.conf ya no hace que BCHD se reinicie una y otra vez.`,
    de_DE: `- Aktualisiert BCHD auf 0.22.4: schnellere Synchronisierung, Sicherheits- und Konsenskorrekturen, Double-Spend-Proofs und Unterstützung für Tor v3, sodass der Knoten seine eigene Onion-Adresse bekannt geben kann. BCHD braucht mehr Speicher als bisher, vor allem während einer Synchronisierung.
- Ist Address Index eingeschaltet, baut BCHD ihn beim ersten Start neu auf. Auf Mainnet dauert das sehr lange, und bis dahin synchronisiert der Knoten nicht und antwortet anderen Diensten nicht. Wenn ihn nichts braucht, schalte ihn in den Node Settings aus. Fulcrum und der BCH Explorer brauchen ihn nicht.
- Korrektur: Nach einem Neustart oder Absturz setzt BCHD Reindex Chainstate beim letzten gespeicherten Stand fort. Einen noch nicht gespeicherten Neuaufbau startet es erneut; einen abgeschlossenen und gespeicherten wiederholt es nicht. Bisher konnte ein Stopp oder Neustart während des Neuaufbaus oder kurz danach ein unvollständiges UTXO-Set hinterlassen, ohne Fehlermeldung. Falls du BCHD in einem solchen Moment gestoppt hast, führe Reindex Chainstate noch einmal aus.
- Reindex Chainstate ist jetzt deaktiviert, solange Prune Depth oder Fast Sync eingeschaltet ist und nachdem Fast Sync verwendet wurde, weil BCHD dafür alle Blöcke braucht.
- BCHD leitet keine Transaktionen ohne Gebühr mehr weiter. Minimum Relay Fee muss über 0 liegen, und eine gespeicherte 0 wird zum Standardwert 0.00001.
- Fast Sync funktioniert nur auf Mainnet und wird in den anderen Netzwerken jetzt ignoriert.
- Excessive Block Size entscheidet nicht mehr, welche Blöcke gültig sind, außer auf Regtest. Es legt die Blockgröße fest, die BCHD seinen Peers mitteilt, und seine Nachrichtenlimits.
- BCHD kann jetzt mehr als fünf Peers gleichzeitig über Tor annehmen. Mit einer Onion-Adresse unter Peer Interface gilt Max Peers nur für die IP der StartOS-Bridge als Limit pro IP, sofern bchd.conf kein maxpeersperip setzt. Für andere IPs ändert sich das Limit nicht.
- BCHD startet jetzt von selbst neu, wenn du unter Peer Interface eine Onion-Adresse hinzufügst oder entfernst. Die Änderung gilt damit sofort.
- Korrektur: Eine Abschnittsüberschrift wie [Application Options] in bchd.conf lässt BCHD nicht mehr immer wieder neu starten.`,
    pl_PL: `- Aktualizuje BCHD do wersji 0.22.4: szybsza synchronizacja, poprawki bezpieczeństwa i konsensusu, dowody podwójnego wydania (double spend proofs) oraz obsługa Tor v3, dzięki której węzeł może ogłaszać własny adres onion. BCHD używa więcej pamięci niż wcześniej, zwłaszcza podczas synchronizacji.
- Jeśli Address Index jest włączony, BCHD buduje go od nowa przy pierwszym uruchomieniu. W sieci Mainnet trwa to bardzo długo, a do tego czasu węzeł nie synchronizuje się i nie odpowiada innym usługom. Jeśli nic go nie potrzebuje, wyłącz go w Node Settings. Fulcrum i BCH Explorer go nie potrzebują.
- Poprawka: po restarcie lub awarii BCHD wznawia Reindex Chainstate od ostatniego zapisanego postępu. Niezapisaną odbudowę uruchamia ponownie, a zapisanej zakończonej odbudowy nie powtarza. Wcześniej zatrzymanie lub restart usługi w trakcie odbudowy albo krótko po niej mogły pozostawić węzeł z niepełnym zbiorem UTXO, bez żadnego błędu. Jeśli BCHD zostało zatrzymane w takim momencie, uruchom Reindex Chainstate jeszcze raz.
- Reindex Chainstate jest teraz wyłączone, gdy włączono Prune Depth lub Fast Sync, oraz po użyciu Fast Sync, ponieważ BCHD potrzebuje do tego wszystkich bloków.
- BCHD nie przekazuje już transakcji bez opłaty. Minimum Relay Fee musi być większe od 0, a zapisane 0 zmienia się na wartość domyślną 0.00001.
- Fast Sync działa tylko w sieci Mainnet, a w pozostałych sieciach jest teraz ignorowany.
- Excessive Block Size nie decyduje już o tym, które bloki są prawidłowe, z wyjątkiem sieci Regtest. Określa rozmiar bloku, który BCHD podaje swoim peerom, oraz limity wiadomości.
- BCHD może teraz przyjąć więcej niż pięć węzłów naraz przez Tor. Gdy Peer Interface ma adres onion, tylko adres IP mostu StartOS używa ustawienia Max Peers jako limitu na adres, chyba że bchd.conf ustawia maxpeersperip. Pozostałe adresy zachowują dotychczasowy limit.
- BCHD uruchamia się teraz ponownie samo po dodaniu lub usunięciu adresu onion w Peer Interface, więc zmiana działa od razu.
- Poprawka: nagłówek sekcji, taki jak [Application Options], w bchd.conf nie powoduje już ciągłego ponownego uruchamiania BCHD.`,
    fr_FR: `- Met à jour BCHD vers la version 0.22.4 : synchronisation plus rapide, correctifs de sécurité et de consensus, preuves de double dépense et prise en charge de Tor v3, grâce à laquelle le nœud peut annoncer sa propre adresse onion. BCHD utilise plus de mémoire qu’avant, surtout pendant une synchronisation.
- Si Address Index est activé, BCHD le reconstruit au premier démarrage. Sur Mainnet, c’est très long, et jusqu’à la fin le nœud ne se synchronise pas et ne répond pas aux autres services. Si rien n’en a besoin, désactivez-le dans Node Settings. Fulcrum et BCH Explorer n’en ont pas besoin.
- Correction : après un redémarrage ou un plantage, BCHD reprend Reindex Chainstate au dernier point enregistré. Il relance une reconstruction non enregistrée et ne répète pas une reconstruction terminée et enregistrée. Auparavant, arrêter ou redémarrer le service pendant la reconstruction, ou peu après, pouvait laisser le nœud avec un ensemble UTXO incomplet, sans aucune erreur. Si vous avez arrêté BCHD à un tel moment, relancez Reindex Chainstate.
- Reindex Chainstate est désormais désactivé tant que Prune Depth ou Fast Sync est activé et après l’utilisation de Fast Sync, car BCHD a besoin de tous les blocs pour cela.
- BCHD ne relaie plus les transactions sans frais. Minimum Relay Fee doit être supérieur à 0, et un 0 enregistré prend la valeur par défaut, 0.00001.
- Fast Sync ne fonctionne que sur Mainnet et est désormais ignoré sur les autres réseaux.
- Excessive Block Size ne décide plus quels blocs sont valides, sauf sur Regtest. Il fixe la taille de bloc que BCHD annonce à ses pairs et ses limites de message.
- BCHD peut désormais accepter plus de cinq pairs à la fois via Tor. Avec une adresse onion dans Peer Interface, seule l’IP du pont StartOS utilise Max Peers comme limite par IP, sauf si bchd.conf définit maxpeersperip. Les autres adresses gardent leur limite.
- BCHD redémarre désormais de lui-même lorsque vous ajoutez ou retirez une adresse onion dans Peer Interface ; la modification s’applique donc aussitôt.
- Correction : un en-tête de section comme [Application Options] dans bchd.conf ne fait plus redémarrer BCHD en boucle.`,
  },
  migrations: {
    up: async ({ effects }) => {
      const conf = await bchdConf.read().once()
      await storeJson.update(effects, (current) => {
        const { reindexChainstate, ...store } = current ?? shape.parse({})
        return {
          ...store,
          // Earlier versions could set this without a sync target.
          fullySynced: false,
          reindexRequest:
            reindexChainstate === true ? randomUUID() : store.reindexRequest,
          // BCHD builds an Address Index from before 0.22.3 again.
          ...(conf?.txindex === 1 &&
            conf.addrindex === 1 && { addrindexCatchupPending: true }),
        }
      })
    },
    down: IMPOSSIBLE,
  },
})
