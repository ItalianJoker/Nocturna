# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Conventional Commits](https://www.conventionalcommits.org/).

## [Unreleased]

## [1.1.0] — 2026-12-08

### Fixed
- **Server crash on malformed socket payloads (C1):** every handler now runs in an error-isolated wrapper with payload shape guards; phase timers are isolated too. A bad event answers `{ ok: false, error: 'invalidPayload' }` instead of killing every room.
- **Tribunal vote tampering (H2):** votes are only accepted while the TRIBUNAL is open; the tally runs once per ballot.
- **ASSISTED Host = Master had no end screen (H3):** the Master dashboard now shows the outcome, every role, winners, and a rematch button for the Host.
- **Shadow-less deals (H4):** deals need at least 4 non-Master players, at least one Ombra and Ombre as a strict minority; over-counted decks are trimmed per team (never to zero Ombre). The lobby Deal button is disabled and says why.
- **Impossible / stolen wins (H5):** team-affiliation win model — Villaggio / Ombre members win with their team, fallen ones included; `LAST_SURVIVOR` wins as sole survivor and no longer blocks team wins; `CUSTOM_SURVIVE` co-wins when alive.
- **Docker QR advertised the container bridge IP (H1):** compose forwards `ADVERTISE_HOST` / `ADVERTISE_BASE`; the server and lobby warn when running in a container without them; healthcheck uses `PORT`.
- ASSISTED timers: `phaseEndsAt` matches the multiplied timer in every phase; pause → resume continues with the remaining time.
- `master:setPhase` only allows legal transitions (no night from the lobby, no skipping pending night actions).
- Night submits refresh only that turn's actors + Master (no sync burst to sleepers).
- Lobby editor: changing a role's action re-derives its band and flags; new effect select (protect / kill, faction / exact role) so custom killers work; clearing the copies field no longer deletes the role; timer, room-name and deck-text inputs commit on blur instead of fighting the cursor.
- LAN advertise ranks NICs by name: real Wi‑Fi / Ethernet before WSL / Hyper-V / Docker / VirtualBox / VPN adapters and 169.254; lobby offers a LAN URL picker.
- Preset import no longer crashes on invalid JSON; imported settings are whitelisted and clamped.
- QR join links (`/?pin=…`) prefill the PIN on first load (previously only after a reload).
- `npm run typecheck` works on a clean clone (builds `shared` first).

### Added
- **“Vince con”** on custom roles (Villaggio / Ombre), stored as `RoleDefinition.winsWith`.
- **Late-join queue:** joining after the deal puts the player in a queue for the next match (no role, no vote, not targetable). Replaces `allowLateJoin`.
- i18n for server errors (stable error codes), catalog night prompts, inspection results, ending summary and the error screen; catalog role names follow each viewer's language unless the Host edited them.
- Server test suite (FSM unit tests + Socket.io integration fuzzing); `npm test` runs shared + server. GitHub Actions CI (typecheck, test, build).

### Security
- `npm audit --omit=dev`: 11 → 0 advisories (`npm audit fix`, `@fastify/static` 8 → 11, `ws` override `^8.23.1` for `socket.io-client`). SPA, assets and client-route fallback verified with the new `@fastify/static`.

### Breaking Changes
- Socket acks return error **codes** in `error` (e.g. `roomNotFound`) instead of Italian sentences; clients render them via `errors.<code>`.
- `RoomSettings.allowLateJoin` removed (late joiners are always queued).

## [1.0.0] — 2026-10-19

Re-cut of v1.0.0 (tag object `f052934`); first published 2026-09-16.

### Added
- Initial Nocturna webapp: shared night engine, Fastify + Socket.io server, React SPA, Docker, portable Electron Host.
- LAN-only QR / join advertise, configurable port, IT/EN i18n, Host-configurable room settings.
- Desktop scroll fix + Host/Master layouts (PR #4).
- Lobby **Partita Personalizzata**: Host manual deck counts, composition vs player-count overview, add missing catalog roles, create custom `RoleDefinition`s (IT/EN).
- Shared `sanitizeRoleDeck` / `sanitizeRoleDefinition` accepting custom role ids; used by `lobby:updateDeck` and `lobby:importPreset`.
- Lobby **Regolamento**, **Roles in this game** guide, **Partite consigliate** for every seat count 6–24, expanded original role catalog, tap-to-open FieldHelp.

### Changed
- **Partite consigliate** apply only roles with count ≥ 1; unused catalog roles stay available via “add missing role”. Zeroing a count removes the row from the party deck.
- Regolamento + role descriptions rewritten in clearer plain language; locale copy audit (IT/EN).
- Role schedule selects show translated labels + help instead of raw enums; “call order” wording.
- Master night stepper shows localized action labels; role reveal prefers Host-edited deck text.

### Fixed
- Host lobby React **#185** (max update depth) when syncing `hostDeck` → draft.
- Electron Host: clearer UI on load/preload failure; `sandbox: false` for the preload bridge.
- Windows portable Host: embedded `@nocturna/shared` is a real copy (no `MODULE_NOT_FOUND` / health timeout).
- Host: bind always `0.0.0.0`; advertise override is QR/join only; health polls `127.0.0.1`; Refresh/lang no longer restart the server.

### Tests & docs
- `@nocturna/shared` suite (node:test via tsx): sanitize anti-leak, win conditions, scheduler, LAN advertise, socket event names.
- README quickstart, dependency table, AI context; this CHANGELOG.
