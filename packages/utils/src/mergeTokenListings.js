/**
 * @typedef {import('../types/index.d.ts').TokenListing} TokenListing
 * @typedef {import('../types/index.d.ts').TokenListingMeta} TokenListingMeta
 * @typedef {import('../types/index.d.ts').TokenListingModeOption} TokenListingModeOption
 * @typedef {import('../types/index.d.ts').ListedToken} ListedToken
 * @typedef {import('../types/index.d.ts').MergeTokenListingsInput} MergeTokenListingsInput
 * @typedef {import('../types/index.d.ts').MergeTokenListingsOptions} MergeTokenListingsOptions
 */

const TOKEN_LISTING_VERSION = 1;

/**
 * @param {string} message
 * @returns {Error}
 */
function mergeError(message) {
  return new Error(`mergeTokenListings: ${message}`);
}

/**
 * Structural deep equality for JSON-compatible values.
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => deepEqual(item, b[index]));
  }
  if (a && b && typeof a === 'object') {
    const aRecord = /** @type {Record<string, unknown>} */ (a);
    const bRecord = /** @type {Record<string, unknown>} */ (b);
    const aKeys = Object.keys(aRecord);
    const bKeys = Object.keys(bRecord);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every(
      (key) => Object.hasOwn(bRecord, key) && deepEqual(aRecord[key], bRecord[key]),
    );
  }
  return false;
}

/**
 * @param {MergeTokenListingsInput} input
 * @param {number} index
 * @returns {{ listing: TokenListing, mode: Record<string, string> }}
 */
function normalizeInput(input, index) {
  const wrapper =
    input && typeof input === 'object' && 'listing' in input
      ? /** @type {{ listing: TokenListing, mode?: Record<string, string> }} */ (input)
      : { listing: /** @type {TokenListing} */ (input) };

  const { listing, mode = {} } = wrapper;
  if (
    !listing ||
    typeof listing !== 'object' ||
    typeof listing.meta !== 'object' ||
    !Array.isArray(listing.data)
  ) {
    throw mergeError(
      `inputs[${index}] is not a Token Listing document; expected an object with "meta" and "data", or a { listing, mode } wrapper.`,
    );
  }
  if (listing.meta.version !== TOKEN_LISTING_VERSION) {
    throw mergeError(
      `inputs[${index}] has version ${JSON.stringify(
        listing.meta.version,
      )}; only Token Listing Format version ${TOKEN_LISTING_VERSION} documents can be merged.`,
    );
  }
  if (
    !mode ||
    typeof mode !== 'object' ||
    Array.isArray(mode) ||
    Object.values(mode).some((value) => typeof value !== 'string' || value === '')
  ) {
    throw mergeError(
      `the mode of inputs[${index}] must be an object of mode names and values, e.g. { theme: 'dark' }, got ${JSON.stringify(mode)}.`,
    );
  }
  return { listing, mode };
}

/**
 * @param {Array<{ listing: TokenListing }>} inputs
 * @param {MergeTokenListingsOptions} options
 * @returns {string}
 */
function mergeAuthoringTool(inputs, options) {
  if (options.authoringTool !== undefined) {
    if (typeof options.authoringTool !== 'string' || options.authoringTool === '') {
      throw mergeError('"authoringTool" must be a non-empty string.');
    }
    return options.authoringTool;
  }
  const tools = [...new Set(inputs.map(({ listing }) => listing.meta.authoringTool))];
  if (tools.length > 1) {
    throw mergeError(
      `the listings were produced by different tools (${tools.join(
        ', ',
      )}); pass "authoringTool" to name the merged document's producer.`,
    );
  }
  return tools[0];
}

/**
 * Merges the mode catalogs of all listings: same-name modes have their values unioned, take
 * the first defined description, and must agree on their default.
 *
 * @param {Array<{ listing: TokenListing }>} inputs
 * @param {MergeTokenListingsOptions} options
 * @returns {TokenListingModeOption[]}
 */
function mergeModes(inputs, options) {
  if (options.modes !== undefined) {
    if (!Array.isArray(options.modes)) {
      throw mergeError('"modes" must be an array of mode definitions.');
    }
    return options.modes;
  }
  /** @type {Map<string, TokenListingModeOption>} */
  const modesByName = new Map();
  for (const { listing } of inputs) {
    for (const mode of listing.meta.modes ?? []) {
      const existing = modesByName.get(mode.name);
      if (!existing) {
        modesByName.set(mode.name, {
          name: mode.name,
          values: [...mode.values],
          ...(mode.description !== undefined ? { description: mode.description } : {}),
          ...(mode.default !== undefined ? { default: mode.default } : {}),
        });
        continue;
      }
      for (const value of mode.values) {
        if (!existing.values.includes(value)) {
          existing.values.push(value);
        }
      }
      if (existing.description === undefined && mode.description !== undefined) {
        existing.description = mode.description;
      }
      if (mode.default !== undefined) {
        if (existing.default !== undefined && existing.default !== mode.default) {
          throw mergeError(
            `mode "${mode.name}" has conflicting defaults across listings ("${existing.default}" vs "${mode.default}").`,
          );
        }
        existing.default = mode.default;
      }
    }
  }
  return [...modesByName.values()];
}

/**
 * Merges a map-shaped meta field (platforms or groups), requiring same-key entries to be
 * identical across listings.
 *
 * @param {Array<{ listing: TokenListing }>} inputs
 * @param {'platforms' | 'groups'} field
 * @returns {Record<string, object>}
 */
function mergeMetaMap(inputs, field) {
  /** @type {Record<string, object>} */
  const merged = {};
  for (const { listing } of inputs) {
    for (const [key, entry] of Object.entries(listing.meta[field] ?? {})) {
      if (!Object.hasOwn(merged, key)) {
        merged[key] = entry;
      } else if (!deepEqual(merged[key], entry)) {
        throw mergeError(
          `"meta.${field}.${key}" differs across listings (${JSON.stringify(
            merged[key],
          )} vs ${JSON.stringify(entry)}).`,
        );
      }
    }
  }
  return merged;
}

/**
 * @param {Array<{ listing: TokenListing }>} inputs
 * @param {MergeTokenListingsOptions} options
 * @returns {string | undefined}
 */
function mergeSourceOfTruth(inputs, options) {
  if (options.sourceOfTruth !== undefined) {
    if (typeof options.sourceOfTruth !== 'string' || options.sourceOfTruth === '') {
      throw mergeError('"sourceOfTruth" must be a non-empty string.');
    }
    return options.sourceOfTruth;
  }
  const defined = [
    ...new Set(
      inputs
        .map(({ listing }) => listing.meta.sourceOfTruth)
        .filter((sourceOfTruth) => sourceOfTruth !== undefined),
    ),
  ];
  if (defined.length > 1) {
    throw mergeError(
      `the listings declare different sources of truth (${defined.join(
        ', ',
      )}); pass "sourceOfTruth" to pick the merged document's one.`,
    );
  }
  return defined[0];
}

/**
 * Returns a copy of the entry with the passed mode, or without any if it is empty.
 *
 * @param {ListedToken} entry
 * @param {Record<string, string>} mode
 * @returns {ListedToken}
 */
function withMode(entry, mode) {
  const { mode: _, ...listing } = entry.$extensions.listing;
  return {
    ...entry,
    $extensions: {
      ...entry.$extensions,
      listing: Object.keys(mode).length > 0 ? { ...listing, mode } : listing,
    },
  };
}

/**
 * Serializes a mode regardless of the order of its keys.
 *
 * @param {Record<string, string>} mode
 */
function getModeKey(mode) {
  return JSON.stringify(Object.entries(mode).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/**
 * @param {Record<string, string>} mode
 * @param {string} tokenName
 * @param {TokenListingModeOption[]} modes
 */
function validateMode(mode, tokenName, modes) {
  if (modes.length === 0) return;
  for (const [name, value] of Object.entries(mode)) {
    const declared = modes.find((option) => option.name === name);
    if (!declared || !declared.values.includes(value)) {
      throw mergeError(
        `mode ${JSON.stringify({ [name]: value })} of token "${tokenName}" is not part of the merged modes; declare it in a listing's "meta.modes" or in the "modes" option.`,
      );
    }
  }
}

/**
 * Drops a mode from the entries of a token when it makes no difference: the token has an entry
 * for each value of the mode, and they only differ by that value.
 *
 * @param {ListedToken[]} entries All the entries of a token
 * @param {string} name
 * @param {string[]} values
 * @returns {ListedToken[]}
 */
function dropModeWithoutEffect(entries, name, values) {
  /** @type {Map<string, ListedToken[]>} */
  const entriesByOtherModes = new Map();
  for (const entry of entries) {
    const { [name]: value, ...otherModes } = entry.$extensions.listing.mode ?? {};
    if (value === undefined) return entries;
    const key = getModeKey(otherModes);
    const group = entriesByOtherModes.get(key) ?? [];
    entriesByOtherModes.set(key, [...group, withMode(entry, otherModes)]);
  }

  const groups = [...entriesByOtherModes.values()];
  const hasNoEffect =
    values.length > 1 &&
    groups.every(
      ([first, ...others]) =>
        others.length === values.length - 1 && others.every((entry) => deepEqual(first, entry)),
    );
  return hasNoEffect ? groups.map(([first]) => first) : entries;
}

/**
 * Merges several Token Listing documents into one, typically partial listings produced by one
 * build per mode value (e.g. a light build and a dark build).
 *
 * Pass `{ listing, mode }` wrappers to tell which modes a listing was built for. Its entries take
 * these modes, next to the ones they already have. Modes that make no difference to a token are
 * then dropped, so that tokens that are the same in all builds are listed once.
 *
 * Entries are identified by their `$name` and mode. Identical duplicate entries are deduplicated;
 * conflicting duplicates are handled per the `onConflict` option.
 *
 * @param {MergeTokenListingsInput[]} inputs
 * @param {MergeTokenListingsOptions} [options]
 * @returns {TokenListing}
 */
export default function mergeTokenListings(inputs, options = {}) {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw mergeError('pass a non-empty array of Token Listing documents to merge.');
  }
  const onConflict = options.onConflict ?? 'error';
  if (!['error', 'first', 'last'].includes(onConflict)) {
    throw mergeError(`"onConflict" must be one of "error", "first" or "last", got "${onConflict}".`);
  }

  const normalized = inputs.map(normalizeInput);

  /** @type {TokenListingMeta} */
  const meta = {
    version: TOKEN_LISTING_VERSION,
    authoringTool: mergeAuthoringTool(normalized, options),
  };
  const modes = mergeModes(normalized, options);
  if (modes.length > 0) {
    meta.modes = modes;
  }
  const platforms = mergeMetaMap(normalized, 'platforms');
  if (Object.keys(platforms).length > 0) {
    meta.platforms = platforms;
  }
  const groups = mergeMetaMap(normalized, 'groups');
  if (Object.keys(groups).length > 0) {
    meta.groups = groups;
  }
  const sourceOfTruth = mergeSourceOfTruth(normalized, options);
  if (sourceOfTruth !== undefined) {
    meta.sourceOfTruth = sourceOfTruth;
  }

  /** @type {Map<string, Map<string, ListedToken>>} */
  const entriesByName = new Map();
  for (const { listing, mode: inputMode } of normalized) {
    for (const sourceEntry of listing.data) {
      const { $name } = sourceEntry;
      const mode = { ...inputMode, ...sourceEntry.$extensions.listing.mode };
      validateMode(mode, $name, modes);
      const entry = withMode(sourceEntry, mode);

      const entriesByMode = entriesByName.get($name) ?? new Map();
      entriesByName.set($name, entriesByMode);
      const key = getModeKey(mode);
      const existing = entriesByMode.get(key);
      if (existing === undefined) {
        entriesByMode.set(key, entry);
      } else if (!deepEqual(existing, entry)) {
        if (onConflict === 'error') {
          throw mergeError(
            `token "${$name}"${
              Object.keys(mode).length > 0 ? ` in mode ${JSON.stringify(mode)}` : ''
            } appears in several listings with different content; pass "onConflict" to pick a resolution strategy.`,
          );
        }
        if (onConflict === 'last') {
          entriesByMode.set(key, entry);
        }
      }
    }
  }

  // Only modes set by this function can be without effect: the others are up to the producers.
  /** @type {Map<string, Set<string>>} */
  const inputModes = new Map();
  for (const { mode } of normalized) {
    for (const [name, value] of Object.entries(mode)) {
      inputModes.set(name, (inputModes.get(name) ?? new Set()).add(value));
    }
  }

  const data = [...entriesByName.values()].flatMap((entriesByMode) => {
    let entries = [...entriesByMode.values()];
    for (const [name, inputValues] of inputModes) {
      const values = modes.find((mode) => mode.name === name)?.values ?? [...inputValues];
      entries = dropModeWithoutEffect(entries, name, values);
    }
    return entries;
  });

  return { meta, data };
}
