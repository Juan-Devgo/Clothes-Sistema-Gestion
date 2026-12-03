/** Petición para armar un evento de la URL de una función Lambda (payload v2) */
export interface FunctionUrlRequest {
  method?: string;
  path: string;
  /** Sin `?`, como `rawQueryString` */
  query?: string;
  headers?: Record<string, string>;
  /** `nombre=valor`; la URL de la función los entrega aparte de las cabeceras */
  cookies?: string[];
  body?: string | Uint8Array;
  /** Un cuerpo de bytes siempre va en base64; uno de texto, solo si se pide */
  base64?: boolean;
}

const DOMAIN = 'abcdefghij.lambda-url.us-east-1.on.aws';

/**
 * Evento como el que entrega la URL de una función detrás de CloudFront
 * (`x-forwarded-for` con la IP del cliente y la de CloudFront).
 */
export function functionUrlEvent({ method = 'GET', path, query = '', headers = {}, cookies, body, base64 }: FunctionUrlRequest) {
  const binary = body instanceof Uint8Array;
  const encoded = binary || base64 === true;
  let payload: string | undefined;
  if (body instanceof Uint8Array) payload = Buffer.from(body).toString('base64');
  else if (body !== undefined) payload = encoded ? Buffer.from(body).toString('base64') : body;

  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: path,
    rawQueryString: query,
    ...(cookies && { cookies }),
    headers: {
      host: DOMAIN,
      'x-forwarded-for': '203.0.113.7, 130.176.0.1',
      'x-forwarded-proto': 'https',
      ...headers,
    },
    ...(query && { queryStringParameters: Object.fromEntries(new URLSearchParams(query)) }),
    requestContext: {
      accountId: 'anonymous',
      apiId: 'abcdefghij',
      domainName: DOMAIN,
      domainPrefix: 'abcdefghij',
      http: { method, path, protocol: 'HTTP/1.1', sourceIp: '130.176.0.1', userAgent: 'Amazon CloudFront' },
      requestId: crypto.randomUUID(),
      routeKey: '$default',
      stage: '$default',
      time: new Date().toUTCString(),
      timeEpoch: Date.now(),
    },
    ...(payload !== undefined && { body: payload }),
    isBase64Encoded: encoded,
  };
}

/** Respuesta de la función para la URL (lo que devuelve el adaptador de Hono) */
export interface FunctionUrlResult {
  statusCode: number;
  headers?: Record<string, string>;
  cookies?: string[];
  body: string;
  isBase64Encoded: boolean;
}

/** `nombre=valor` de cada `Set-Cookie`, listo para `cookies` del siguiente evento */
export function cookiePairs(result: FunctionUrlResult): string[] {
  return (result.cookies ?? []).map((cookie) => cookie.split(';')[0] ?? '');
}
