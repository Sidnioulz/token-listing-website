/**
 * Types for the Token Listing Format v1 (https://token-listing.org) and the utilities of
 * this package. Standalone on purpose: the format is tool-agnostic, so this package depends
 * on no producer.
 */

export type TokenListingSubtype =
  | 'bgColor'
  | 'fgColor'
  | 'borderColor'
  | 'padding'
  | 'margin'
  | 'gap'
  | 'size'
  | 'borderWidth'
  | 'borderRadius';

export interface TokenListingModeOption {
  name: string;
  values: string[];
  description?: string;
  default?: string;
}

export interface ListedTokenPlatform {
  name: string;
  value?: string;
  deprecated?: string | boolean;
}

export interface TokenListingExtension {
  platforms: Record<string, ListedTokenPlatform>;
  aliasChain?: string[];
  previewValue?: string;
  subtype?: TokenListingSubtype;
  /** Value of each mode that the entry is specific to, by mode name, e.g. `{ theme: 'dark' }`. */
  mode?: Record<string, string>;
  sourceOfTruth?: string;
  source?: {
    $ref: string;
    via?: string;
    loc?: {
      start: { line: number; column: number; offset: number };
      end: { line: number; column: number; offset: number };
    };
  };
}

export interface ListedToken {
  $name: string;
  $type: string;
  $value: unknown;
  $description?: string;
  $deprecated?: string | boolean;
  $extensions: {
    listing: TokenListingExtension;
  };
}

/** A group that has a description or a deprecation. Entries work like the ones of tokens. */
export interface ListedGroup {
  $name: string;
  $description?: string;
  $deprecated?: string | boolean;
  $extensions: {
    listing: Pick<TokenListingExtension, 'mode'>;
  };
}

export interface TokenListingMeta {
  version: number;
  authoringTool: string;
  modes?: TokenListingModeOption[];
  platforms?: Record<string, { description?: string }>;
  groups?: ListedGroup[];
  sourceOfTruth?: string;
}

export interface TokenListing {
  meta: TokenListingMeta;
  data: ListedToken[];
}

/**
 * A listing to merge, optionally wrapped to tell which modes it was built for, by mode name. Its
 * entries take these modes, except the ones they already have a value for.
 */
export type MergeTokenListingsInput =
  | TokenListing
  | { listing: TokenListing; mode?: Record<string, string> };

export interface MergeTokenListingsOptions {
  /** Producer name of the merged document. Required when the inputs disagree. */
  authoringTool?: string;
  /**
   * Mode catalog of the merged document. Defaults to merging the inputs' catalogs, or else to the
   * modes that they were built for.
   */
  modes?: TokenListingModeOption[];
  /** Source of truth of the merged document. Required when the inputs disagree. */
  sourceOfTruth?: string;
  /**
   * What to do when the same token or group (same `$name` and mode) appears in several listings
   * with different content. Defaults to `'error'`.
   */
  onConflict?: 'error' | 'first' | 'last';
  /**
   * What to do when no listing was built for some combination of modes. Defaults to `'error'`. Use
   * `'ignore'` for combinations that don't exist, e.g. when a brand has no dark theme.
   */
  onMissing?: 'error' | 'ignore';
}

/** The subset of a DTCG Resolver document (2025.10) read by `modesFromResolver`. */
export interface ResolverDocument {
  modifiers?: Record<
    string,
    {
      contexts: Record<string, unknown>;
      default?: string;
      description?: string;
    }
  >;
  [key: string]: unknown;
}

export function mergeTokenListings(
  inputs: MergeTokenListingsInput[],
  options?: MergeTokenListingsOptions,
): TokenListing;

export function modesFromResolver(resolver: ResolverDocument): TokenListingModeOption[];
