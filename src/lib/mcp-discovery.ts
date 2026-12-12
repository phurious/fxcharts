import { absoluteUrl } from './site';

export const MCP_SERVER_INFO = {
  name: 'com.firstchartview/public-docs', version: '1.0.0',
  title: 'FirstChartView public documentation',
  description: 'Read public product facts, documentation and original MIT strategy examples.',
  websiteUrl: absoluteUrl('/docs/public-api'),
};
export const MCP_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
export const mcpServerCard = {
  '$schema': 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
  ...MCP_SERVER_INFO,
  icons: [{ src: absoluteUrl('/icon.svg'), mimeType: 'image/svg+xml', sizes: ['any'] }],
  remotes: [{ type: 'streamable-http', url: absoluteUrl('/mcp'), supportedProtocolVersions: MCP_PROTOCOL_VERSIONS }],
};
export const aiDiscoveryCatalog = {
  specVersion: '1.0',
  entries: [{
    identifier: 'urn:air:firstchartview.com:mcp:public-docs',
    displayName: 'FirstChartView public documentation',
    description: 'Read product facts, public documentation and original MIT strategy examples.',
    type: 'application/mcp-server-card+json', url: absoluteUrl('/mcp/server-card'),
    representativeQueries: [
      'What crypto market data sources does FirstChartView support?',
      'How does FirstChartView support CustomScript-compatible scripts?',
      'Where can I read FirstChartView public documentation and strategy examples?',
    ],
  }],
};
