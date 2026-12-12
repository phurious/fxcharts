import { markdownResponse } from '@/lib/agent-markdown';
export function GET() { return markdownResponse(); }
export function HEAD() { return markdownResponse(true); }
