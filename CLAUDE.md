# Room Panels

Home Assistant integration (`custom_components/room_panels`) with a Lit frontend (`frontend/src`)
for slow wall displays. Read `docs/development.md` before changing structure.

- Run `pnpm verify` before you finish. Run `pnpm test:e2e` when you change the gateway, the
  WebSocket commands or the wall page.
- Import other modules as `#name`, never their inner files. If `pnpm check:boundaries` fails, move
  the code instead of extending the allowed list.
- Never make a page receive entities it does not show. A new entity goes into `watchedEntityIds()`.
- `protocol.py` types what displays receive, `drafts.py` what is stored and edited. The
  `*.generated.ts` files come from them: run `pnpm generate` after a change, never edit them.
- Each section belongs to one column. Resolve area content and visibility on the server. Keep
  the recorded v0.7 payloads in `tests/rooms-v07.json` unchanged when testing migration.
- Never break a stored house: `tests/house-*.json` stay unchanged and must load. New fields in `areas/house.py` are
  optional, or `_Storage` in `areas/store.py` fills them in with a new minor version and one more recorded file.
- A setting that also exists globally goes into `SharedConfig` and `SHARED_GROUPS` in `drafts.py`, and
  `SHARED_FIELDS` in `store.py`. Its default is the one of the model.
- Home Assistant uses `probatio` instead of `voluptuous` since 2026.10.
- Texts exist in English and German: `frontend/src/i18n/messages.ts`, the `texts.ts` of `editor`,
  `offline`, `pairing` and the climate dialog, and `translations/`.
- Commit messages follow Conventional Commits, in English: `feat(editor): add a clock`. They decide
  the next version and appear in the changelog, so `feat` and `fix` are for what users notice.
- A new GritQL rule needs a fixture in `lint/fixtures`.
