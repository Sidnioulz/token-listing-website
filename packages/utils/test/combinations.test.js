import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { mergeTokenListings } from '../src/index.js';

// Listings of the same tokens, from Style Dictionary (one build per combination of modes) and from
// Terrazzo (a single build, from a DTCG resolver). The brand and the density both set space.gap,
// and at Globex, space.control is an alias of space.inset, which varies by density.
function read(name) {
  return JSON.parse(fs.readFileSync(new URL(`./fixtures/modes/${name}.listing.json`, import.meta.url)));
}

const brand = { name: 'brand', values: ['acme', 'globex'], default: 'acme' };
const density = { name: 'density', values: ['comfortable', 'compact'], default: 'comfortable' };
const inputs = density.values.flatMap((d) =>
  brand.values.map((b) => ({ listing: read(`${b}-${d}`), mode: { brand: b, density: d } })),
);

/** Picks what doesn't depend on the tool, regardless of the order of tokens */
function summarize({ meta, data }) {
  const entries = data.map(({ $extensions, ...token }) => {
    const { mode, aliasChain } = $extensions.listing;
    return { ...token, mode, aliasChain };
  });
  return {
    modes: meta.modes,
    groups: meta.groups,
    entries: entries.sort((a, b) =>
      JSON.stringify([a.$name, a.mode]) < JSON.stringify([b.$name, b.mode]) ? -1 : 1,
    ),
  };
}

describe('listings of all combinations of modes', () => {
  it('merge into the same listing as the one built from a resolver', () => {
    const merged = mergeTokenListings(inputs, { modes: [brand, density] });
    assert.deepEqual(summarize(merged), summarize(read('terrazzo')));
  });

  it('are all needed', () => {
    for (const { mode } of inputs) {
      assert.throws(
        () => mergeTokenListings(inputs.filter((input) => input.mode !== mode)),
        (error) => error.message.includes(`no listing was passed for ${JSON.stringify(mode)}`),
      );
    }
  });
});
