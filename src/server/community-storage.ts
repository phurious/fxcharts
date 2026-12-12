// Community instances can use their own persistent disk or optional cloud sync.
// There is no hosting-provider-specific storage rule in the public edition.
export const requiresCloudStorage = () => false;
export function requireLocalStorage() {}
