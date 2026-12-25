# @token-listing/utils

Tool-agnostic utilities for working with [Token Listing Format v1](https://token-listing.org) documents. No dependencies, no producer lock-in: everything here operates on plain listing JSON.

> Temporarily developed inside the token-listing website repository; will move to its own home before publication.

## `mergeTokenListings(inputs, options?)`

Merges several Token Listing documents into one. The main use case is build systems that produce **one partial listing per mode value** — for example Style Dictionary, where every platform of a config shares a single source token set, so a light/dark design system is typically two builds producing two listings.

Tell which modes each listing was built for, by mode name, so that partial listings don't need to set modes themselves:

```js
import { mergeTokenListings } from '@token-listing/utils';

const merged = mergeTokenListings(
  [
    { listing: lightListing, mode: { theme: 'light' } },
    { listing: darkListing, mode: { theme: 'dark' } },
  ],
  { modes: [{ name: 'theme', values: ['light', 'dark'], default: 'light' }] },
);
```

Merge behaviour:

- `meta.version` must be `1` on every input; the output is version `1`.
- `meta.authoringTool` must agree across inputs, or be overridden with `options.authoringTool`.
- Entries of tokens and groups take the modes of the input they come from, next to the ones they already have. Modes that make no difference are then dropped: a token that is the same in the light and dark builds is listed once, without a mode.
- At most one entry of a token or group applies to each combination of modes. Inputs that would break this rule throw.
- `meta.modes` catalogs merge by mode name (values unioned, first description kept, defaults must agree), unless `options.modes` provides the catalog. When there is a catalog, it must declare the modes and values of every entry. Without any, the modes in use are listed, without defaults.
- `meta.platforms` merges by key; same-key entries must be identical.
- `meta.sourceOfTruth` must agree across the inputs that declare it, or be overridden with `options.sourceOfTruth`.
- Identical duplicate entries are deduplicated. Conflicting duplicates (same `$name` and mode, different content) throw by default; pass `options.onConflict: 'first' | 'last'` to pick a resolution strategy.

Inputs are never mutated.

### Several modes

When a design system varies by several modes, build **every combination** of their values, and pass all the modes of each build:

```js
mergeTokenListings([
  { listing: lightDefault, mode: { theme: 'light', density: 'default' } },
  { listing: darkDefault, mode: { theme: 'dark', density: 'default' } },
  { listing: lightCompact, mode: { theme: 'light', density: 'compact' } },
  { listing: darkCompact, mode: { theme: 'dark', density: 'compact' } },
]);
```

Each token only keeps the modes that change it: `{ theme: 'dark' }` for a color, `{ density: 'compact' }` for a gap, and both for a token that depends on both.

One listing per theme and one per density aren't enough. They don't tell which mode wins when both change a token, nor the value of aliases to tokens that vary by the other mode. The function therefore throws when a combination of the values in the catalog has no listing. If some combinations don't exist in your design system, such as a brand without a dark theme, pass `onMissing: 'ignore'`.

## `modesFromResolver(resolver)`

Derives a Token Listing mode catalog from the `modifiers` of a [DTCG Resolver document](https://www.designtokens.org/tr/drafts/resolver/): one mode per modifier, with the modifier's context names as values.

When a resolver drives your builds (one build per context), this keeps `meta.modes` in sync with it instead of hand-maintaining the catalog:

```js
import fs from 'node:fs';
import { mergeTokenListings, modesFromResolver } from '@token-listing/utils';

const resolver = JSON.parse(fs.readFileSync('tokens.resolver.json', 'utf8'));

const merged = mergeTokenListings(
  [
    { listing: lightListing, mode: { theme: 'light' } },
    { listing: darkListing, mode: { theme: 'dark' } },
  ],
  { modes: modesFromResolver(resolver) },
);
```

## Development

```sh
node --test
```
