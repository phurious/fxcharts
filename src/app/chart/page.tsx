import { AccountApp } from '@/components/account-app';
import { pageMetadata } from '@/lib/seo';
// Retain the existing alias for bookmarks and previously cached deep-link redirects.
export const metadata=pageMetadata('Crypto chart workspace',undefined,'/',false);
export default function Page() { return <AccountApp/>; }
