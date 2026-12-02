export interface HttpHeaderSuggestion {
  key: string;
  description: string;
  values: string[];
}

export const HTTP_HEADER_SUGGESTIONS: HttpHeaderSuggestion[] = [
  {
    key: 'Accept',
    description: 'Media types acceptable for the response',
    values: [
      'application/json',
      '*/*',
      'text/plain',
      'text/html',
      'application/xml',
      'text/event-stream',
      'application/pdf',
      'image/*',
      'application/octet-stream',
      'multipart/form-data',
    ],
  },
  {
    key: 'Accept-Encoding',
    description: 'Content encoding / compression algorithms understood',
    values: ['gzip, deflate, br', 'gzip, deflate', 'br', 'gzip', 'deflate', 'identity'],
  },
  {
    key: 'Accept-Language',
    description: 'Preferred natural languages and locales',
    values: ['en-US,en;q=0.9', 'en-GB,en;q=0.9', 'en-US', '*'],
  },
  {
    key: 'Accept-Charset',
    description: 'Character encodings understood by client',
    values: ['utf-8', 'iso-8859-1'],
  },
  {
    key: 'Authorization',
    description: 'Credentials for authenticating with server',
    values: ['Bearer {{token}}', 'Bearer ', 'Basic ', 'ApiKey ', 'Token '],
  },
  {
    key: 'Cache-Control',
    description: 'Directives for caching mechanisms',
    values: [
      'no-cache',
      'no-store',
      'max-age=0',
      'max-age=3600',
      'public, max-age=86400',
      'private',
      'must-revalidate',
    ],
  },
  {
    key: 'Connection',
    description: 'Control options for the current connection',
    values: ['keep-alive', 'close'],
  },
  {
    key: 'Content-Type',
    description: 'Original media type of the request payload',
    values: [
      'application/json',
      'application/json; charset=utf-8',
      'application/x-www-form-urlencoded',
      'multipart/form-data',
      'text/plain',
      'text/html',
      'application/xml',
      'application/graphql',
      'application/octet-stream',
    ],
  },
  {
    key: 'Content-Disposition',
    description: 'Indicates if content is inline, attachment, or form-data field',
    values: [
      'attachment',
      'attachment; filename="file.json"',
      "attachment; filename*=UTF-8''file.json",
      "attachment; filename*=UTF-8'en'file.json",
      'inline',
      'form-data; name="file"; filename="upload.png"',
      "form-data; name=\"file\"; filename*=UTF-8''upload.png",
    ],
  },
  {
    key: 'Content-Encoding',
    description: 'Encoding transformations applied to request body',
    values: ['gzip', 'br', 'deflate', 'identity'],
  },
  {
    key: 'Content-Language',
    description: 'Natural language(s) of the intended audience',
    values: ['en-US', 'en-GB', 'en', 'es', 'fr', 'de'],
  },
  {
    key: 'Content-Length',
    description: 'Size of the request body in octets (bytes)',
    values: [],
  },
  {
    key: 'Content-Location',
    description: 'Alternate location for the returned data',
    values: [],
  },
  {
    key: 'Content-Range',
    description: 'Where in a full body message a partial message belongs',
    values: ['bytes 0-499/1234'],
  },
  {
    key: 'Content-MD5',
    description: 'Base64-encoded 128-bit MD5 digest of the body',
    values: [],
  },
  {
    key: 'Cookie',
    description: 'Stored HTTP cookies previously sent by server',
    values: [],
  },
  {
    key: 'Origin',
    description: 'Origin scheme, host, and port initiating request',
    values: ['https://localhost', 'http://localhost:3000'],
  },
  {
    key: 'Referer',
    description: 'Address of the previous web page linking to resource',
    values: [],
  },
  {
    key: 'Host',
    description: 'Domain name and TCP port of the server',
    values: [],
  },
  {
    key: 'User-Agent',
    description: 'Client application software identifier',
    values: [
      'DataVisualizer/1.0',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      'PostmanRuntime/7.39.0',
      'curl/8.7.1',
    ],
  },
  {
    key: 'X-API-Key',
    description: 'API key authentication credential header',
    values: ['{{apiKey}}'],
  },
  {
    key: 'x-api-key',
    description: 'Lowercase API key header (Anthropic / AWS API Gateway)',
    values: ['{{apiKey}}'],
  },
  {
    key: 'anthropic-version',
    description: 'API version date for Anthropic Claude endpoints',
    values: ['2023-06-01'],
  },
  {
    key: 'OpenAI-Organization',
    description: 'Optional OpenAI organization identifier',
    values: [],
  },
  {
    key: 'X-Requested-With',
    description: 'Identifies Ajax / XHR client requests',
    values: ['XMLHttpRequest'],
  },
  {
    key: 'X-Request-ID',
    description: 'Unique correlation identifier for tracing requests',
    values: [],
  },
  {
    key: 'X-Correlation-ID',
    description: 'Cross-service request tracing identifier',
    values: [],
  },
  {
    key: 'X-CSRF-Token',
    description: 'Anti cross-site request forgery verification token',
    values: [],
  },
  {
    key: 'X-Auth-Token',
    description: 'Custom authentication token header',
    values: ['{{token}}'],
  },
  {
    key: 'X-Forwarded-For',
    description: 'Originating client IP address through proxies',
    values: ['127.0.0.1'],
  },
  {
    key: 'X-Forwarded-Proto',
    description: 'Original protocol (http or https) before proxy',
    values: ['https', 'http'],
  },
  {
    key: 'If-None-Match',
    description: 'Conditional request ETag check for caching',
    values: ['*'],
  },
  {
    key: 'If-Modified-Since',
    description: 'Conditional request timestamp check',
    values: [],
  },
  {
    key: 'Pragma',
    description: 'HTTP/1.0 backwards-compatible cache directive',
    values: ['no-cache'],
  },
  {
    key: 'Range',
    description: 'Byte range requested for partial content',
    values: ['bytes=0-1023', 'bytes=0-'],
  },
  {
    key: 'Prefer',
    description: 'Client preference for server response behavior',
    values: ['return=representation', 'return=minimal', 'respond-async'],
  },
  {
    key: 'Idempotency-Key',
    description: 'Unique key to safely retry non-idempotent requests',
    values: [],
  },
  {
    key: 'Access-Control-Request-Method',
    description: 'CORS preflight requested HTTP method',
    values: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  },
  {
    key: 'Access-Control-Request-Headers',
    description: 'CORS preflight requested custom headers',
    values: ['Content-Type, Authorization'],
  },
  {
    key: 'DNT',
    description: 'Do Not Track preference signal',
    values: ['1', '0'],
  },
  {
    key: 'Date',
    description: 'Date and time at which the message was originated',
    values: [],
  },
  {
    key: 'ETag',
    description: 'Identifier for a specific version of a resource',
    values: [],
  },
  {
    key: 'Expect',
    description: 'Expectations that need to be fulfilled by the server',
    values: ['100-continue'],
  },
  {
    key: 'Expires',
    description: 'Date/time after which the response is considered stale',
    values: ['0'],
  },
  {
    key: 'Forwarded',
    description: 'Client-facing info lost when a proxy is involved',
    values: ['for=192.0.2.60;proto=http;by=203.0.113.43'],
  },
  {
    key: 'From',
    description: 'Internet email address for the human user making the request',
    values: [],
  },
  {
    key: 'If-Match',
    description: 'Makes request conditional on matching an ETag',
    values: ['*'],
  },
  {
    key: 'If-Range',
    description: 'Makes Range request conditional on ETag or date',
    values: [],
  },
  {
    key: 'If-Unmodified-Since',
    description: 'Makes request conditional if resource was not modified',
    values: [],
  },
  {
    key: 'Keep-Alive',
    description: 'Hints about how the connection may be used for timeout/max',
    values: ['timeout=5, max=1000'],
  },
  {
    key: 'Link',
    description: 'Typed links to other resources (RFC 8288)',
    values: [],
  },
  {
    key: 'Max-Forwards',
    description: 'Limits number of proxies/gateways a request can pass through',
    values: ['10'],
  },
  {
    key: 'Proxy-Authorization',
    description: 'Credentials to authenticate a user agent to a proxy server',
    values: ['Bearer {{token}}', 'Basic '],
  },
  {
    key: 'Sec-Fetch-Dest',
    description: 'Fetch metadata indicating the destination of the request',
    values: ['empty', 'document', 'image', 'script', 'style'],
  },
  {
    key: 'Sec-Fetch-Mode',
    description: 'Fetch metadata indicating the request mode',
    values: ['cors', 'no-cors', 'navigate', 'same-origin'],
  },
  {
    key: 'Sec-Fetch-Site',
    description: 'Fetch metadata indicating relationship between initiator and target',
    values: ['same-origin', 'same-site', 'cross-site', 'none'],
  },
  {
    key: 'Sec-Fetch-User',
    description: 'Indicates whether a navigation was triggered by user activation',
    values: ['?1'],
  },
  {
    key: 'TE',
    description: 'Transfer encodings the user agent is willing to accept',
    values: ['trailers', 'deflate', 'gzip'],
  },
  {
    key: 'Trailer',
    description: 'Indicates headers present in the trailer of chunked messages',
    values: [],
  },
  {
    key: 'Transfer-Encoding',
    description: 'Form of encoding used to safely transfer payload body',
    values: ['chunked', 'compress', 'deflate', 'gzip'],
  },
  {
    key: 'Upgrade',
    description: 'Requests server upgrade to another protocol (e.g. WebSocket)',
    values: ['websocket', 'h2c'],
  },
  {
    key: 'Upgrade-Insecure-Requests',
    description: 'Signals preference for encrypted and authenticated response',
    values: ['1'],
  },
  {
    key: 'Vary',
    description: 'Determines how to match future request headers for cache',
    values: ['Origin', 'Accept-Encoding', '*'],
  },
  {
    key: 'Via',
    description: 'Added by proxies to track message forwards and protocols',
    values: [],
  },
  {
    key: 'Warning',
    description: 'General warning information about possible problems',
    values: [],
  },
  {
    key: 'X-Forwarded-Host',
    description: 'Original Host header requested by the client in proxy chain',
    values: [],
  },
  {
    key: 'X-Real-IP',
    description: 'Client IP address forwarded by reverse proxy',
    values: ['127.0.0.1'],
  },
  {
    key: 'X-HTTP-Method-Override',
    description: 'Overrides HTTP method when proxies restrict verbs',
    values: ['PUT', 'PATCH', 'DELETE'],
  },
];

const HEADER_VALUE_LOOKUP = new Map<string, HttpHeaderSuggestion>(
  HTTP_HEADER_SUGGESTIONS.map((item) => [item.key.toLowerCase(), item])
);

export function getMatchingHeaderKeys(query: string): HttpHeaderSuggestion[] {
  const q = query.trim().toLowerCase();
  if (!q) return HTTP_HEADER_SUGGESTIONS;

  const startsWith: HttpHeaderSuggestion[] = [];
  const includes: HttpHeaderSuggestion[] = [];

  for (const item of HTTP_HEADER_SUGGESTIONS) {
    const k = item.key.toLowerCase();
    if (k.startsWith(q)) {
      startsWith.push(item);
    } else if (k.includes(q) || item.description.toLowerCase().includes(q)) {
      includes.push(item);
    }
  }

  return [...startsWith, ...includes];
}

export function getMatchingHeaderValues(headerKey: string, query: string): string[] {
  const entry = HEADER_VALUE_LOOKUP.get(headerKey.trim().toLowerCase());
  if (!entry || entry.values.length === 0) return [];

  const q = query.trim().toLowerCase();
  if (!q) return entry.values;

  const startsWith: string[] = [];
  const includes: string[] = [];

  for (const val of entry.values) {
    const lower = val.toLowerCase();
    if (lower.startsWith(q)) {
      startsWith.push(val);
    } else if (lower.includes(q)) {
      includes.push(val);
    }
  }

  return [...startsWith, ...includes];
}
