# Localization

SyncWatch 0.12.0 supports 19 locales: `en`, `ru`, `es`, `pt-BR`, `de`, `fr`, `ja`, `ko`, `tr`, `pl`, `uk`, `it`, `id`, `vi`, `th`, `hi`, `ar`, `zh-CN`, `zh-TW`.

## Sources and generated files

- `extension/src/shared/locales/*.json`: shared catalogs, 137 keys per locale.
- `shared/languages.ts`: available languages, normalization and direction.
- `shared/i18n.ts` and `locale-data.ts`: lookup and typed keys.
- `extension/scripts/localize.mjs`: validates keys, placeholders and native metadata lengths; generates `_locales` and supplementary store copy.
- `store-listing/locales/`: curated store descriptions and final localized screenshots. These are distinct from native manifest metadata.

Run `npm --prefix extension run localize` after catalog changes, then typecheck and test. Generated locale folders use Chrome's underscore conventions (`pt_BR`, `zh_CN`, `zh_TW`); application and dashboard language codes use hyphens.

English is the fresh-install application default. The saved language propagates to open HUDs and private frames; native extension metadata follows the browser independently. Free-text names and chat are never translated.

## Review

Preserve placeholders, keyboard actions, room-code rules and relay/no-E2EE disclosures. Verify representative windowed/fullscreen, chat and settings states; inspect longer translations for overflow. Arabic requires RTL on the relevant documents, LTR room/address fields, and isolation of dynamic names.

The [0.12.0 review record](localization/RELEASE_0.12.0.md) and sibling reports document AI-assisted authoring and cross-review. They do not claim human native-speaker or legal review.

Before adding a language, update the supported-language registry, every required catalog and generated metadata; extend validation and inspect real UI. A translated store description alone does not implement interface support.
