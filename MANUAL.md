# Nocturna — Manuale operativo / Operating manual

**Nocturna** — *Chi dorme non sopravvive* / *Who sleeps does not survive*  
Piattaforma originale di deduzione sociale a identità nascoste.

UI: **Italiano / English** (selettore in app).

---

## Italiano

### 0. Dispositivi e rete (requisiti hard)

- **Mobile-first estremo**: telefoni ~360–430px, tablet, laptop piccoli.
- **Mai localhost nel QR**: il link di join usa un **IP LAN** + **porta configurata**. Se vedi solo `127.0.0.1` / `localhost`, il QR non viene emesso (errore esplicito) finché il Host non è in Wi‑Fi o non imposta un override.
- **Porta modificabile**: default `3001`; cambia da Host portatile, `PORT` / `NOCTURNA_PORT`, o `node server/dist/index.js --port …`.

### 1. Accesso

1. **Host — avvio server:**
   - Docker: `docker compose up --build` (opz. `NOCTURNA_PORT=8080`)
   - App portatile Nocturna (imposta porta / override IP se serve). Su **macOS** l’`.app` della Release è non firmata: vedi README § *macOS — app non verificata / unsigned build (Gatekeeper)*.
   - Oppure `npm run build && npm start` / `--port` / `--advertise-host`
2. Sul **telefono** apri l’URL **LAN** dal QR (stessa Wi‑Fi) — non usare l’indirizzo loopback del PC Host.
3. Host: *Crea stanza* → PIN 6 cifre + QR.
4. Giocatori: *Entra* + PIN (o QR). Nessun Node sui telefoni.
5. Sessione in `localStorage` + recovery Socket.io ~2 min.

### 2. Impostazioni Host (lobby)

| Impostazione | Significato |
|--------------|-------------|
| Modalità AUTOMATED / ASSISTED | Narratore server vs Master God-View |
| Aptica | Default nessuna vibrazione; oppure heartbeat universale |
| Audio ambiente | Loop soft in AUTOMATED |
| Visibilità voti | Segreta (voti nascosti fino allo spoglio) o palese |
| Pareggi al tribunale | *Nessuna eliminazione* oppure *Ballottaggio* tra i soli candidati in pareggio |
| Timer (secondi) | Discussione, tribunale, micro-turno notte, risveglio, spoglio |
| Moltiplicatore ASSISTED | Soft-timer Master = durata × moltiplicatore |
| Ordine di chiamata | Priorità / frequenza / azione / copie / masking |
| Preset JSON | Esporta / importa |
| Lingua | IT / EN |

Chi entra col PIN **dopo la distribuzione** resta **in coda**: niente ruolo, niente voto, non può essere scelto; gioca dalla rivincita.

### 3. Distribuzione

- Servono almeno **4 giocatori** (Master escluso), almeno **un'Ombra** nel mazzo e Ombre **meno della metà** dei giocatori: altrimenti *Distribuisci* resta disattivato e dice perché.
- Se il mazzo ha più copie dei giocatori, le copie in eccesso vengono scartate in proporzione, tenendo sempre almeno un'Ombra.
- Ogni giocatore tiene premuto per vedere ruolo, fazione e **Vince con**.

### 4. Notte

Schermo nero OLED per tutti. Il server chiama i ruoli in ordine di chiamata; ogni risveglio dura sempre tutto il suo tempo (nessun anticipo se qualcuno conferma prima). Protezioni → indagini → attacchi.

### 5. Giorno

Risveglio (vittime della notte, visione privata per chi ha indagato) → Discussione → Tribunale. Una volta iniziato lo spoglio i voti sono **bloccati**.

### 6. Vittoria

- **Villaggio**: nessuna Ombra viva. **Ombre**: Ombre vive ≥ tutti gli altri vivi.
- Vince **tutta la squadra**, anche chi è caduto. Ogni ruolo vince con la squadra di *Vince con* (per i ruoli personalizzati la scegli tu: Villaggio o Ombre).
- I Solitari “ultimo vivo” vincono solo da unici sopravvissuti e non bloccano le squadre.

### 7. Master assistito

Il Master vede tutto (God-View), avanza i turni, mette in pausa e riprende (il timer riparte dal tempo rimasto), annulla azioni notturne. A fine partita vede l'esito e, se è anche Host, avvia la **Rivincita**.

---

## English

### 0. Devices & network (hard requirements)

- **Extreme mobile-first** on ~360–430px phones and up.
- **Never localhost in the QR**: join links use a **LAN IP** + **configured port**. If only loopback exists, QR is withheld with a clear error until Wi‑Fi or an advertise override is set.
- **Configurable port**: default `3001`; change via portable Host UI, `PORT` / `NOCTURNA_PORT`, or `--port`.

### 1. Joining

1. Start Host (Docker / portable app / `npm start` with optional `--advertise-host`). On **macOS**, the Release `.app` is unsigned — follow README § *macOS — app non verificata / unsigned build (Gatekeeper)*.
2. Phones open the **LAN** URL from the QR on the same Wi‑Fi — not the Host PC loopback URL.
3. Host creates room → PIN + QR; players join. No Node on phones.

### 2. Host lobby settings

Mode, haptics, ambient audio, vote visibility (secret until the tally / public), tribunal ties (*no elimination* or *runoff* between tied players only), all phase timers (seconds), ASSISTED multiplier, call-order editor, JSON presets, language IT/EN.

Anyone who joins with the PIN **after the deal** is **queued**: no role, no vote, cannot be chosen; they play from the next rematch.

### 3. Deal

- At least **4 players** (Master excluded), at least **one Shadow** in the deck, and Shadows **fewer than half** the players — otherwise *Deal roles* stays disabled and says why.
- Extra copies beyond the player count are discarded proportionally, always keeping at least one Shadow.
- Each player holds to reveal role, faction and **Wins with**.

### 4. Night

OLED-black screen for everyone. The server calls roles in call order; every wake lasts its full time (no early end on confirm). Protections → investigations → attacks.

### 5. Day

Dawn (night victims, private vision for investigators) → Discussion → Tribunal. Once the tally starts, votes are **frozen**.

### 6. Winning

- **Village**: no Shadows alive. **Shadows**: living Shadows ≥ everyone else alive.
- The **whole team** wins, fallen members included. Each role wins with its *Wins with* team (custom roles: you choose Village or Shadows).
- Lone “last survivor” roles win only as sole survivor and never block a team win.

### 7. Assisted Master

The Master sees everything (God-View), advances turns, pauses and resumes (the timer continues from the remaining time), cancels night actions. At the end they see the outcome and, if also Host, start the **Rematch**.
