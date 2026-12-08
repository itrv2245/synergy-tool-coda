# 🎫 Synergy Tool Coda

![Versione](https://img.shields.io/badge/versione-1.10-2a9db5) ![Licenza](https://img.shields.io/badge/licenza-MIT-12455f) ![Gratis](https://img.shields.io/badge/prezzo-gratis-2fd27f)

Gestione code **"prendi il numero"** in tempo reale per negozi, uffici, studi, sportelli.
Il cliente ritira il numero dal proprio telefono (via QR), lo schermo in sala mostra il numero chiamato, e il gestore chiama i numeri con un clic. Gratis e open source, parte del progetto **[Synergy Tool](https://synergytool.it)**.

## Screenshot

| Cliente (telefono) | Gestore | Tabellone in sala |
|:---:|:---:|:---:|
| ![Cliente](screenshots/cliente.png) | ![Gestore](screenshots/gestore.png) | ![Tabellone](screenshots/tabellone.png) |

## Come funziona
- **Cliente** → inquadra il QR, tocca *Prendi il numero*, vede quanti sono davanti a lui e riceve l'avviso quando è il suo turno (suono + vibrazione; notifica anche a schermo spento nella versione online).
- **Schermo in sala** (`/display`) → tabellone grande con il numero servito, gli ultimi chiamati e quante persone sono in attesa. Da proiettare o mettere su una TV/monitor.
- **Gestore** (`/admin`) → pannello con *Chiama il prossimo*, *Richiama*, *Indietro*, apri/chiudi coda e azzera. Protetto da PIN.

Bilingue **Italiano / Inglese** (si imposta da solo in base alla lingua del telefono, con interruttore manuale).

## Avvio in locale (sulla stessa rete Wi‑Fi)
1. Installa [Node.js LTS](https://nodejs.org).
2. Doppio clic su **AVVIA-CODA.bat** (Windows). Si aprono il pannello gestore e il tabellone.
3. I clienti si collegano all'indirizzo mostrato nella finestra nera, oppure inquadrano il QR (`/qr`).

> I dati sono tenuti solo in memoria: chiudendo il programma la coda si azzera.

## Online (Render)
L'app gira anche come web service gratuito. Imposta la variabile `ADMIN_PIN` con il tuo PIN.
Per le notifiche push a schermo spento (facoltative) aggiungi le chiavi `VAPID_PUBLIC` e `VAPID_PRIVATE`.

## Indirizzi
| Pagina | Indirizzo |
|---|---|
| Cliente (prendi numero) | `/` |
| Schermo in sala (tabellone) | `/display` |
| Gestore | `/admin` |
| QR da stampare | `/qr` |

## Licenza
MIT © 2026 Renato — Synergy Tool
