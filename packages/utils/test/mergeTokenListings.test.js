import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mergeTokenListings } from '../src/index.js';

/**
 * Builds a minimal valid listing with the passed meta fields and data entries.
 */
function listing(metaOverrides = {}, data = []) {
  return {
    meta: { version: 1, authoringTool: 'Style Dictionary', ...metaOverrides },
    data,
  };
}

/**
 * Builds a minimal listed token.
 */
function token(name, value, listingOverrides = {}) {
  return {
    $name: name,
    $type: 'color',
    $value: value,
    $extensions: { listing: { platforms: {}, ...listingOverrides } },
  };
}

describe('mergeTokenListings', () => {
  describe('inputs', () => {
    it('throws on empty or non-array inputs', () => {
      assert.throws(() => mergeTokenListings([]), /non-empty array/);
      assert.throws(() => mergeTokenListings('nope'), /non-empty array/);
    });

    it('throws on inputs that are not listings', () => {
      assert.throws(() => mergeTokenListings([{ foo: 'bar' }]), /inputs\[0\] is not a Token Listing/);
    });

    it('throws on unsupported versions', () => {
      assert.throws(
        () => mergeTokenListings([listing({ version: 2 })]),
        /version 2.*only Token Listing Format version 1/,
      );
    });

    it('accepts bare listings and { listing, mode } wrappers alike', () => {
      const merged = mergeTokenListings([
        listing({}, [token('color.a', '#000')]),
        { listing: listing({}, [token('color.b', '#fff')]), mode: { theme: 'dark' } },
      ]);
      assert.equal(merged.data.length, 2);
    });
  });

  describe('meta', () => {
    it('emits version 1 and the shared authoring tool', () => {
      const merged = mergeTokenListings([listing(), listing()]);
      assert.equal(merged.meta.version, 1);
      assert.equal(merged.meta.authoringTool, 'Style Dictionary');
    });

    it('throws when authoring tools differ, unless overridden', () => {
      const inputs = [listing(), listing({ authoringTool: 'Terrazzo' })];
      assert.throws(() => mergeTokenListings(inputs), /different tools/);
      const merged = mergeTokenListings(inputs, { authoringTool: 'my-merger' });
      assert.equal(merged.meta.authoringTool, 'my-merger');
    });

    it('merges mode catalogs by name, unioning values and keeping agreed defaults', () => {
      const merged = mergeTokenListings([
        listing({ modes: [{ name: 'theme', values: ['light'], default: 'light' }] }),
        listing({
          modes: [{ name: 'theme', values: ['dark'], default: 'light', description: 'Theme' }],
        }),
      ]);
      assert.deepEqual(merged.meta.modes, [
        { name: 'theme', values: ['light', 'dark'], default: 'light', description: 'Theme' },
      ]);
    });

    it('throws on conflicting mode defaults', () => {
      assert.throws(
        () =>
          mergeTokenListings([
            listing({ modes: [{ name: 'theme', values: ['light', 'dark'], default: 'light' }] }),
            listing({ modes: [{ name: 'theme', values: ['light', 'dark'], default: 'dark' }] }),
          ]),
        /conflicting defaults/,
      );
    });

    it('prefers the modes option over derived catalogs', () => {
      const modes = [{ name: 'density', values: ['compact', 'cozy'] }];
      const merged = mergeTokenListings(
        [listing({ modes: [{ name: 'theme', values: ['light'] }] }, [token('color.a', '#000')])],
        { modes },
      );
      assert.deepEqual(merged.meta.modes, modes);
    });

    it('merges platforms and groups, requiring identical same-key entries', () => {
      const merged = mergeTokenListings([
        listing({ platforms: { css: { description: 'CSS' } }, groups: { color: { description: 'Colors' } } }),
        listing({ platforms: { js: {} }, groups: { color: { description: 'Colors' } } }),
      ]);
      assert.deepEqual(merged.meta.platforms, { css: { description: 'CSS' }, js: {} });
      assert.deepEqual(merged.meta.groups, { color: { description: 'Colors' } });

      assert.throws(
        () =>
          mergeTokenListings([
            listing({ platforms: { css: { description: 'CSS' } } }),
            listing({ platforms: { css: { description: 'Cascading Style Sheets' } } }),
          ]),
        /"meta\.platforms\.css" differs/,
      );
    });

    it('keeps the shared source of truth and throws on disagreement, unless overridden', () => {
      const merged = mergeTokenListings([listing({ sourceOfTruth: 'figma' }), listing()]);
      assert.equal(merged.meta.sourceOfTruth, 'figma');

      const conflicting = [listing({ sourceOfTruth: 'figma' }), listing({ sourceOfTruth: 'css' })];
      assert.throws(() => mergeTokenListings(conflicting), /different sources of truth/);
      assert.equal(
        mergeTokenListings(conflicting, { sourceOfTruth: 'css' }).meta.sourceOfTruth,
        'css',
      );
    });

    it('omits empty meta fields', () => {
      const merged = mergeTokenListings([listing()]);
      assert.ok(!('modes' in merged.meta));
      assert.ok(!('platforms' in merged.meta));
      assert.ok(!('groups' in merged.meta));
      assert.ok(!('sourceOfTruth' in merged.meta));
    });
  });

  describe('modes', () => {
    const theme = { name: 'theme', values: ['light', 'dark'] };
    const density = { name: 'density', values: ['default', 'compact'] };
    const modesOf = ({ data }, name) =>
      data
        .filter((entry) => entry.$name === name)
        .map((entry) => entry.$extensions.listing.mode);

    it('gives the modes of an input to its entries', () => {
      const merged = mergeTokenListings([
        { listing: listing({}, [token('color.bg', '#fff')]), mode: { theme: 'light' } },
        { listing: listing({}, [token('color.bg', '#000')]), mode: { theme: 'dark' } },
      ]);
      assert.deepEqual(modesOf(merged, 'color.bg'), [{ theme: 'light' }, { theme: 'dark' }]);
    });

    it('combines the modes of an input with the ones of its entries, which take precedence', () => {
      const merged = mergeTokenListings([
        {
          listing: listing({}, [
            token('gap', 4, { mode: { density: 'compact' } }),
            token('color.bg', '#888', { mode: { theme: 'dim' } }),
          ]),
          mode: { theme: 'dark' },
        },
      ]);
      assert.deepEqual(modesOf(merged, 'gap'), [{ theme: 'dark', density: 'compact' }]);
      assert.deepEqual(modesOf(merged, 'color.bg'), [{ theme: 'dim' }]);
    });

    it('lists tokens that no input mode changes once, without a mode', () => {
      const merged = mergeTokenListings([
        {
          listing: listing({}, [token('gap', 8), token('color.bg', '#fff')]),
          mode: { theme: 'light' },
        },
        {
          listing: listing({}, [token('gap', 8), token('color.bg', '#000')]),
          mode: { theme: 'dark' },
        },
      ]);
      assert.deepEqual(modesOf(merged, 'gap'), [undefined]);
      assert.equal(merged.data.length, 3);
    });

    it('only keeps the modes that change a token, when built for several', () => {
      const inputs = ['light', 'dark'].flatMap((themeValue) =>
        ['default', 'compact'].map((densityValue) => ({
          listing: listing({}, [
            token('white', '#fff'),
            token('bg', themeValue),
            token('gap', densityValue),
            token('both', themeValue + densityValue),
          ]),
          mode: { theme: themeValue, density: densityValue },
        })),
      );
      const merged = mergeTokenListings(inputs, { modes: [theme, density] });
      assert.deepEqual(modesOf(merged, 'white'), [undefined]);
      assert.deepEqual(modesOf(merged, 'bg'), [{ theme: 'light' }, { theme: 'dark' }]);
      assert.deepEqual(modesOf(merged, 'gap'), [{ density: 'default' }, { density: 'compact' }]);
      assert.equal(modesOf(merged, 'both').length, 4);
    });

    it('keeps modes when some of their values were not merged, or lack the token', () => {
      const light = { listing: listing({}, [token('a', 1), token('b', 1)]), mode: { theme: 'light' } };
      const dark = { listing: listing({}, [token('a', 1)]), mode: { theme: 'dark' } };
      assert.deepEqual(modesOf(mergeTokenListings([light, dark]), 'b'), [{ theme: 'light' }]);
      assert.deepEqual(modesOf(mergeTokenListings([light]), 'a'), [{ theme: 'light' }]);

      const modes = [{ name: 'theme', values: ['light', 'dark', 'contrast'] }];
      assert.deepEqual(modesOf(mergeTokenListings([light, dark], { modes }), 'a'), [
        { theme: 'light' },
        { theme: 'dark' },
      ]);
    });

    it('does not drop modes set by the producers', () => {
      const entries = ['light', 'dark'].map((value) => token('a', 1, { mode: { theme: value } }));
      assert.equal(mergeTokenListings([listing({}, entries)]).data.length, 2);
    });

    it('does not mutate the input listings', () => {
      const input = listing({}, [token('color.bg', '#fff')]);
      mergeTokenListings([{ listing: input, mode: { theme: 'dark' } }]);
      assert.ok(!('mode' in input.data[0].$extensions.listing));
    });

    it('throws for names and values missing from the merged catalog', () => {
      const merge = (mode) =>
        mergeTokenListings([
          { listing: listing({ modes: [theme, density] }, [token('color.bg', '#fff')]), mode },
        ]);
      assert.throws(() => merge({ theme: 'blue' }), /mode \{"theme":"blue"\} of token "color.bg"/);
      assert.throws(() => merge({ contrast: 'dark' }), /is not part of the merged modes/);
      // A value of another mode
      assert.throws(() => merge({ density: 'dark' }), /is not part of the merged modes/);
    });

    it('throws when the mode of an input is not an object of strings', () => {
      for (const mode of ['dark', ['dark'], null, { theme: 1 }, { theme: '' }]) {
        assert.throws(
          () => mergeTokenListings([{ listing: listing(), mode }]),
          /the mode of inputs\[0\] must be an object of mode names and values/,
        );
      }
    });
  });

  describe('entry reconciliation', () => {
    it('deduplicates identical entries', () => {
      const merged = mergeTokenListings([
        listing({}, [token('color.a', '#000')]),
        listing({}, [token('color.a', '#000')]),
      ]);
      assert.equal(merged.data.length, 1);
    });

    it('keeps same-name entries with different modes apart', () => {
      const merged = mergeTokenListings([
        { listing: listing({}, [token('color.a', '#fff')]), mode: { theme: 'light' } },
        { listing: listing({}, [token('color.a', '#000')]), mode: { theme: 'dark' } },
      ]);
      assert.equal(merged.data.length, 2);
    });

    it('identifies entries regardless of the order of their modes', () => {
      const modes = [
        { theme: 'dark', density: 'compact' },
        { density: 'compact', theme: 'dark' },
      ];
      const merged = mergeTokenListings(modes.map((mode) => listing({}, [token('a', 1, { mode })])));
      assert.equal(merged.data.length, 1);
    });

    it('throws on conflicting duplicates by default', () => {
      assert.throws(
        () =>
          mergeTokenListings([
            listing({}, [token('color.a', '#000')]),
            listing({}, [token('color.a', '#111')]),
          ]),
        /token "color.a" appears in several listings/,
      );
    });

    it('resolves conflicting duplicates per the onConflict option', () => {
      const inputs = () => [
        listing({}, [token('color.a', '#000')]),
        listing({}, [token('color.a', '#111')]),
      ];
      assert.equal(mergeTokenListings(inputs(), { onConflict: 'first' }).data[0].$value, '#000');
      assert.equal(mergeTokenListings(inputs(), { onConflict: 'last' }).data[0].$value, '#111');
      assert.throws(
        () => mergeTokenListings(inputs(), { onConflict: 'maybe' }),
        /"onConflict" must be one of/,
      );
    });
  });
});
