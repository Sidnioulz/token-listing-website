/**
 * @typedef {import('../types/index.d.ts').TokenListing} TokenListing
 * @typedef {import('../types/index.d.ts').TokenListingMeta} TokenListingMeta
 * @typedef {import('../types/index.d.ts').TokenListingModeOption} TokenListingModeOption
 * @typedef {import('../types/index.d.ts').ListedGroup} ListedGroup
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
 * Lists the modes that listings and their entries are for, for listings without a catalog.
 *
 * @param {Array<{ listing: TokenListing, mode: Record<string, string> }>} inputs
 * @returns {TokenListingModeOption[]}
 */
function listUsedModes(inputs) {
  /** @type {Map<string, Set<string>>} */
  const valuesByName = new Map();
  for (const { listing, mode } of inputs) {
    for (const used of [mode, ...[...listing.data, ...(listing.meta.groups ?? [])].map(getMode)]) {
      for (const [name, value] of Object.entries(used)) {
        valuesByName.set(name, (valuesByName.get(name) ?? new Set()).add(value));
      }
    }
  }
  return [...valuesByName].map(([name, values]) => ({ name, values: [...values] }));
}

/**
 * Merges the platforms of all listings. The ones that have the same ID must be identical.
 *
 * @param {Array<{ listing: TokenListing }>} inputs
 * @returns {NonNullable<TokenListingMeta['platforms']>}
 */
function mergePlatforms(inputs) {
  /** @type {NonNullable<TokenListingMeta['platforms']>} */
  const merged = {};
  for (const { listing } of inputs) {
    for (const [id, platform] of Object.entries(listing.meta.platforms ?? {})) {
      if (!Object.hasOwn(merged, id)) {
        merged[id] = platform;
      } else if (!deepEqual(merged[id], platform)) {
        throw mergeError(
          `"meta.platforms.${id}" differs across listings (${JSON.stringify(
            merged[id],
          )} vs ${JSON.stringify(platform)}).`,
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
 * @template {ListedToken | ListedGroup} T
 * @param {T} entry
 * @param {Record<string, string>} mode
 * @returns {T}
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

/** @param {ListedToken | ListedGroup} entry */
function getMode(entry) {
  return entry.$extensions.listing.mode ?? {};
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
 * @param {string} label
 * @param {TokenListingModeOption[]} modes
 */
function validateMode(mode, label, modes) {
  if (modes.length === 0) return;
  for (const [name, value] of Object.entries(mode)) {
    const declared = modes.find((option) => option.name === name);
    if (!declared || !declared.values.includes(value)) {
      throw mergeError(
        `mode ${JSON.stringify({ [name]: value })} of ${label} is not part of the merged modes; declare it in a listing's "meta.modes" or in the "modes" option.`,
      );
    }
  }
}

/**
 * Checks that there is a listing for each combination of modes. One listing per value of each mode
 * isn't enough: it doesn't tell which mode wins when several change a token, nor the value of
 * aliases to tokens that vary by another mode.
 *
 * @param {Array<{ mode: Record<string, string> }>} inputs
 * @param {TokenListingModeOption[]} catalog
 * @param {'error' | 'ignore'} onMissing
 */
function validateCombinations(inputs, catalog, onMissing) {
  inputs.forEach(({ mode }, index) => validateMode(mode, `inputs[${index}]`, catalog));
  const inputModes = inputs.map(({ mode }) => mode).filter((mode) => Object.keys(mode).length > 0);
  if (inputModes.length === 0) return;

  const [first, ...others] = inputModes;
  const names = Object.keys(first).sort();
  const different = others.find((mode) => !deepEqual(Object.keys(mode).sort(), names));
  if (different) {
    throw mergeError(
      `listings must all be built for the same modes, got ${JSON.stringify(first)} and ${JSON.stringify(different)}. Build one listing per combination of their values.`,
    );
  }
  if (onMissing === 'ignore') return;

  /** @type {Array<Record<string, string>>} */
  let combinations = [{}];
  for (const name of names) {
    const values =
      catalog.find((mode) => mode.name === name)?.values ??
      new Set(inputModes.map((mode) => mode[name]));
    combinations = [...values].flatMap((value) =>
      combinations.map((mode) => ({ ...mode, [name]: value })),
    );
  }
  const built = new Set(inputModes.map(getModeKey));
  const missing = combinations.filter((mode) => !built.has(getModeKey(mode)));
  if (missing.length > 0) {
    throw mergeError(
      `no listing was passed for ${missing.map((mode) => JSON.stringify(mode)).join(', ')}. Build one listing per combination of modes, or set "onMissing" to "ignore" for combinations that don't exist in your design system.`,
    );
  }
}

/**
 * Drops a mode from the entries of a token or group when it makes no difference: there is an entry
 * for each value of the mode, and they only differ by that value.
 *
 * @template {ListedToken | ListedGroup} T
 * @param {T[]} entries All the entries of a token or group
 * @param {string} name
 * @param {string[]} values
 * @returns {T[]}
 */
function dropModeWithoutEffect(entries, name, values) {
  /** @type {Map<string, T[]>} */
  const entriesByOtherModes = new Map();
  for (const entry of entries) {
    const { [name]: value, ...otherModes } = getMode(entry);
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
 * Checks that a single entry applies to any combination of modes.
 *
 * @param {Array<ListedToken | ListedGroup>} entries All the entries of a token or group
 * @param {string} label
 */
function validateEntries(entries, label) {
  entries.forEach((entry, index) => {
    const mode = getMode(entry);
    const other = entries
      .slice(index + 1)
      .map(getMode)
      .find((otherMode) =>
        Object.keys(mode).every((name) => (otherMode[name] ?? mode[name]) === mode[name]),
      );
    if (other) {
      throw mergeError(
        `${label} has an entry for ${JSON.stringify(mode)} and one for ${JSON.stringify(other)}, which can apply at the same time. Build the listings that have it for the same modes, with one listing per combination of their values.`,
      );
    }
  });
}

/**
 * Merges the entries of all listings, which are identified by their name and mode.
 *
 * @template {ListedToken | ListedGroup} T
 * @param {Array<{ entries: T[], mode: Record<string, string> }>} inputs
 * @param {{ kind: 'token' | 'group', modes: TokenListingModeOption[], onConflict: string }} options
 * @returns {T[]}
 */
function mergeEntries(inputs, { kind, modes, onConflict }) {
  /** @type {Map<string, Map<string, T>>} */
  const entriesByName = new Map();
  for (const { entries, mode: inputMode } of inputs) {
    for (const sourceEntry of entries) {
      const { $name } = sourceEntry;
      const mode = { ...inputMode, ...getMode(sourceEntry) };
      validateMode(mode, `${kind} "${$name}"`, modes);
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
            `${kind} "${$name}"${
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
  const inputModes = new Set(inputs.flatMap(({ mode }) => Object.keys(mode)));
  return [...entriesByName].flatMap(([$name, entriesByMode]) => {
    let entries = [...entriesByMode.values()];
    for (const { name, values } of modes.filter((mode) => inputModes.has(mode.name))) {
      entries = dropModeWithoutEffect(entries, name, values);
    }
    validateEntries(entries, `${kind} "${$name}"`);
    return entries;
  });
}

/**
 * Merges several Token Listing documents into one, typically partial listings produced by one
 * build per combination of modes (e.g. a light build and a dark build).
 *
 * Pass `{ listing, mode }` wrappers to tell which modes a listing was built for. Its entries take
 * these modes, next to the ones they already have. Modes that make no difference to a token or
 * group are then dropped, so that the ones that are the same in all builds are listed once.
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
  const { onConflict = 'error', onMissing = 'error' } = options;
  if (!['error', 'first', 'last'].includes(onConflict)) {
    throw mergeError(`"onConflict" must be one of "error", "first" or "last", got "${onConflict}".`);
  }
  if (!['error', 'ignore'].includes(onMissing)) {
    throw mergeError(`"onMissing" must be "error" or "ignore", got "${onMissing}".`);
  }

  const normalized = inputs.map(normalizeInput);

  /** @type {TokenListingMeta} */
  const meta = {
    version: TOKEN_LISTING_VERSION,
    authoringTool: mergeAuthoringTool(normalized, options),
  };
  const catalog = mergeModes(normalized, options);
  validateCombinations(normalized, catalog, onMissing);
  const modes = catalog.length > 0 ? catalog : listUsedModes(normalized);
  if (modes.length > 0) {
    meta.modes = modes;
  }
  const platforms = mergePlatforms(normalized);
  if (Object.keys(platforms).length > 0) {
    meta.platforms = platforms;
  }
  const groups = mergeEntries(
    normalized.map(({ listing, mode }) => ({ entries: listing.meta.groups ?? [], mode })),
    { kind: 'group', modes, onConflict },
  );
  if (groups.length > 0) {
    meta.groups = groups;
  }
  const sourceOfTruth = mergeSourceOfTruth(normalized, options);
  if (sourceOfTruth !== undefined) {
    meta.sourceOfTruth = sourceOfTruth;
  }

  const data = mergeEntries(
    normalized.map(({ listing, mode }) => ({ entries: listing.data, mode })),
    { kind: 'token', modes, onConflict },
  );
  return { meta, data };
}
