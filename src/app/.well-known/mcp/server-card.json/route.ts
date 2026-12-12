// Compatibility location requested by agent-readiness scanners. The current
// extension recommends /mcp/server-card, discovered through the AI Catalog.
import { serverCardResponse } from '@/server/mcp-card';
export const GET = serverCardResponse;
export const HEAD = serverCardResponse;
export const OPTIONS = serverCardResponse;
