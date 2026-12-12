import type {MarketRef} from './markets';
export type CatalogMetadata = Partial<Pick<MarketRef,'name'|'nativeId'|'assetClass'|'assetKind'|'optionType'|'strike'|'expiry'|'contractSize'|'active'|'settlementPrice'>>;
export type PackedCatalog = { updated: number; rows: [string, number | null, number, CatalogMetadata?][] };
export type CatalogSnapshot = { version: 1; generatedAt: number; providers: Record<string, PackedCatalog> };
