---
title: Generate a Token Listing with Style Dictionary
description: Style Dictionary does not produce Token Listings yet. This page tracks the status and what an integration needs to do.
---

:::danger[Not supported yet]
There is no Style Dictionary format, transform or plugin that emits a Token Listing at the time of writing. This page is a placeholder so you know where things stand. Use [Terrazzo](/how-to/terrazzo/) if you need a listing today.
:::

## Status

Token Listing was proposed as a joint Terrazzo and Style Dictionary effort in the [Style Dictionary RFC discussion](https://github.com/style-dictionary/style-dictionary/discussions/1479). The Style Dictionary maintainers welcomed the flat-array design and sketched how it could fit the existing pipeline: a dedicated platform whose format walks `dictionary.allTokens` and whose transforms compute per-platform names. That sketch has not been implemented.

Follow the discussion for progress, or open a thread there if you want to contribute an implementation.

## What an integration needs to do

If you are considering writing one, these are the requirements the [specification](/spec/) places on a producer, mapped onto Style Dictionary concepts.

| Listing field | Where Style Dictionary has the information |
| --- | --- |
| `$name`, `$type`, `$description`, `$deprecated` | The DTCG properties on each token in `allTokens`. |
| `$value` | The resolved value after reference resolution. |
| `platforms.<id>.name` | The `name` transform output of each configured platform, with the prefix its format adds (`--`, `$`), so the listing must run after, or read from, the other platforms. |
| `platforms.<id>.value` | The value each platform writes to its files, which keeps references when `outputReferences` is set. |
| `aliasChain` | The chain of `original.$value` references, walked with `usesReferences` and `getReferences`. |
| `previewValue` | A CSS value; the `css` transform group output is a reasonable default. |
| `mode` and `meta.modes` | Style Dictionary has no native mode concept. Build a listing for each combination of modes, and [merge them](#merge-listings-of-several-modes). |
| `source.$ref` | `filePath` plus the token's `path` converted to a JSON Pointer. |
| `meta.groups` | Group-level `$description` and `$deprecated`, which Style Dictionary drops when flattening. Both can differ between builds, in the same way as tokens. |

The hardest parts are modes and cross-platform names, because Style Dictionary builds each platform independently. A working design will likely need a custom action or a post-build step that reads the outputs of every platform.

## Merge listings of several modes

Tools that don't support [DTCG resolvers](https://www.designtokens.org/tr/2025.10/resolver/), such as Style Dictionary, build a single value per token. The `mergeTokenListings` function of `@token-listing/utils` turns the listings of several builds into one:

```js
import { mergeTokenListings } from "@token-listing/utils";

const listing = mergeTokenListings(
  [
    { listing: acmeComfortable, mode: { brand: "acme", density: "comfortable" } },
    { listing: globexComfortable, mode: { brand: "globex", density: "comfortable" } },
    { listing: acmeCompact, mode: { brand: "acme", density: "compact" } },
    { listing: globexCompact, mode: { brand: "globex", density: "compact" } },
  ],
  {
    modes: [
      { name: "brand", values: ["acme", "globex"], default: "acme" },
      { name: "density", values: ["comfortable", "compact"], default: "comfortable" },
    ],
  },
);
```

Build **every combination** of modes, not every mode on its own. One listing per brand and one per density don't tell which mode wins when both change a token, nor the value of aliases to tokens that vary by the other mode. The function throws when a combination is missing. If some don't exist in your design system, such as a brand without a dark theme, set `onMissing: "ignore"`.

In each build, list token files in the same order as in the builds that you ship, as the last file wins. Modes that make no difference to a token or group are dropped from its entries, so the merged listing is the same as the one that Terrazzo builds from a resolver.

## In the meantime

Teams that run both tools can keep Style Dictionary for their existing outputs and add a Terrazzo build whose only job is the listing. Both tools read the same DTCG source files. See [Generate a Token Listing with Terrazzo](/how-to/terrazzo/).
