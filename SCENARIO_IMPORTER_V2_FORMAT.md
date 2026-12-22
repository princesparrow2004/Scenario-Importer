# Scenario Importer v2 package contract

Scenario Importer v2 is the packaging stage between Scenario Exporter and Nexus Memory. It extracts no memory engine and does not decide canonical memory lifecycle or reconciliation policy.

## Outputs

- Standard SillyTavern Character Card V2 PNG and JSON, with embedded `character_book` omitted to prevent duplicate Lorebook/memory injection.
- Master SillyTavern Character Card V2 PNG and JSON, with the complete embedded Lorebook retained.
- Nexus Memory v2 NIF JSON using `format: "nexus-interchange"`, canonical `document.records`, source provenance, integrity checksum, and preserved standalone World Info.
- Complete ICA ZIP package containing both Standard and Master card PNG/JSON variants, the NIF, standalone World Info, root `manifest.json`, `ica/manifest.json`, and all captured image assets.

## NIF details

The NIF is generated for Nexus Memory v2. The NIF interchange specification currently identifies its own wire format with `formatVersion: 1`; this is the NIF schema version, not the legacy Nexus Memory v1 backup format. Scenario Importer v2 does not emit a legacy `chatMemory.tiers` payload or any legacy memory records. The optional legacy section is omitted from the JSON output and treated as empty only when computing the NIF checksum required by the current Nexus Memory NIF validator.

Canonical records use deterministic IDs for repeatable imports. Explicit source categories map only to their matching canonical types (entity, rule, event); other entries remain facts. Explicit secret categories are preserved with `protection.level: "secret"`, without inventing truth status or character knowledge. Rule records are not automatically pinned. Original scenario/chat exports, source-entry metadata, character-card data, and World Info are preserved in NIF extensions/sections. Extension settings are deliberately empty and are not overwritten.


## RisuAI exports

- RisuAI CharX output uses the native `.charx` ZIP container with a root `card.json` Character Card V3 document, `assets/` files, and matching `x_meta/` image metadata.
- The scenario Lorebook is converted into `data.character_book` and embedded in the CCv3 card. Keys, secondary keys, content, enabled/constant/selective flags, insertion order, case sensitivity, and entry extensions are preserved where the source supplies them.
- Captured character, intimacy, lore, and scenario images are included as RisuAI `x-risu-asset` assets and referenced by package-relative `embeded://` paths. The cover is included as the card's main icon asset.
- A companion `lorebook.json` is included for inspection; the importable Lorebook remains embedded in `card.json`.
- The separate RisuAI PNG export embeds CCv3 metadata in the PNG and includes captured assets as indexed `chara-ext-asset_*` chunks. The main cover is the PNG image itself.
- RisuAI export does not emit executable scripts or invent RisuAI-specific settings from unrelated source fields. Existing SillyTavern, Nexus Memory, ICA, and Aventura outputs remain independent.

## ICA ZIP layout

- `manifest.json`: complete package manifest and file inventory.
- `ica/manifest.json`: versioned ICA asset manifest.
- `ica/assets/characters/`: captured character/NPC/intimacy images.
- `ica/assets/lore/`: captured lore and scenario images.
- `scenario/*_SillyTavern_Card.png`: PNG card.
- `scenario/*_SillyTavern_Card_v2.json`: V2 card JSON.
- `scenario/*_NexusMemory_v2.nif.json`: canonical NIF payload.
- `scenario/*_WorldInfo.json`: standalone World Info.

The ICA manifest maps every captured image to a package-relative path, category, asset type, MIME type, label, and source URL. Standard card files omit the embedded Lorebook; Master card files and the NIF retain it. Missing/unavailable images are reported as skipped; the rest of the package is still generated.

## ICA portability and integrity metadata

The ICA manifest records optional compatibility hints for RisuAI CCv3/CharX/PNG, SillyTavern V2/World Info, and Aventura story packages. Captured assets include their package path, source label/category, MIME type, byte length, and CRC-32/ISO-HDLC checksum. The package integrity inventory records file sizes and checksums and rejects duplicate paths, missing assets, truncation, and checksum mismatches before export. CRC-32 detects accidental corruption; it is not a cryptographic authenticity guarantee.

Lorebook entries retain their source entry object in a namespaced extension while mapping known fields into SillyTavern World Info fields. RisuAI custom display scripts are optional metadata at `data.extensions.risuai.customScripts`; each character gets one combined Full Name / First Name rule, with no surname-only alternative.
