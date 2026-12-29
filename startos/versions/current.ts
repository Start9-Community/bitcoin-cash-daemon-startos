import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '0.22.4:1',
  releaseNotes: {
    en_US: `- BCHD can now accept more than five peers at a time through Tor. With an onion address on the Peer Interface, only the StartOS bridge IP uses Max Peers as its per-IP limit, unless bchd.conf sets maxpeersperip. Other IPs keep their existing limit.
- BCHD now restarts by itself when you add an onion address to the Peer Interface or remove one, so the change takes effect right away.`,
    es_ES: `- BCHD ya puede aceptar más de cinco pares a la vez a través de Tor. Con una dirección onion en Peer Interface, solo la IP del puente de StartOS usa Max Peers como límite por IP, salvo que bchd.conf defina maxpeersperip. Las demás direcciones conservan su límite.
- BCHD se reinicia ahora por sí solo cuando añades o quitas una dirección onion en Peer Interface, así que el cambio se aplica enseguida.`,
    de_DE: `- BCHD kann jetzt mehr als fünf Peers gleichzeitig über Tor annehmen. Mit einer Onion-Adresse unter Peer Interface gilt Max Peers nur für die IP der StartOS-Bridge als Limit pro IP, sofern bchd.conf kein maxpeersperip setzt. Für andere IPs ändert sich das Limit nicht.
- BCHD startet jetzt von selbst neu, wenn du unter Peer Interface eine Onion-Adresse hinzufügst oder entfernst. Die Änderung gilt damit sofort.`,
    pl_PL: `- BCHD może teraz przyjąć więcej niż pięć węzłów naraz przez Tor. Gdy Peer Interface ma adres onion, tylko adres IP mostu StartOS używa ustawienia Max Peers jako limitu na adres, chyba że bchd.conf ustawia maxpeersperip. Pozostałe adresy zachowują dotychczasowy limit.
- BCHD uruchamia się teraz ponownie samo po dodaniu lub usunięciu adresu onion w Peer Interface, więc zmiana działa od razu.`,
    fr_FR: `- BCHD peut désormais accepter plus de cinq pairs à la fois via Tor. Avec une adresse onion dans Peer Interface, seule l’IP du pont StartOS utilise Max Peers comme limite par IP, sauf si bchd.conf définit maxpeersperip. Les autres adresses gardent leur limite.
- BCHD redémarre désormais de lui-même lorsque vous ajoutez ou retirez une adresse onion dans Peer Interface ; la modification s’applique donc aussitôt.`,
  },
  migrations: {
    up: async ({ effects }) => {},
    down: IMPOSSIBLE,
  },
})
