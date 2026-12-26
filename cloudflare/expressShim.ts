// Minimal Web-standard Express-compatible Router shim for Cloudflare Workers.
// Mounted via [alias] in wrangler.toml so all 9 UniLink domain routers run
// natively on Workers without pulling in Node http/net/fs internals.

export type NextFunction = (err?: unknown) => void;

export interface ShimRequest {
  method: string;
  path: string;
  baseUrl: string;
  originalUrl: string;
  params: Record<string, string>;
  query: Record<string, string>;
  headers: Record<string, string | undefined>;
  body: unknown;
  ip: string;
  secure: boolean;
  auth?: unknown;
  get(name: string): string | undefined;
}

export interface ShimResponse {
  statusCode: number;
  headersSent: boolean;
  status(code: number): ShimResponse;
  setHeader(name: string, value: string | string[]): ShimResponse;
  append(name: string, value: string): ShimResponse;
  getHeader(name: string): string | null;
  json(body: unknown): ShimResponse;
  send(body?: unknown): ShimResponse;
  end(body?: unknown): ShimResponse;
  toWebResponse(): Response;
}

export type RouteHandler = (req: ShimRequest, res: ShimResponse, next: NextFunction) => unknown;

interface RouteLayer {
  kind: 'middleware' | 'route';
  method?: string;
  prefix?: string;
  pattern?: string;
  regex?: RegExp;
  paramNames?: string[];
  handlers: RouteHandler[];
}

function compileRoutePattern(pattern: string): { regex: RegExp; paramNames: string[] } {
  const paramNames: string[] = [];
  if (pattern === '*' || pattern === '/*') {
    return { regex: /^\/.*$/, paramNames };
  }
  const normalized = pattern.length > 1 && pattern.endsWith('/') ? pattern.slice(0, -1) : pattern;
  const escaped = normalized
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/:([A-Za-z0-9_]+)/g, (_match, name: string) => {
      paramNames.push(name);
      return '([^/]+)';
    })
    .replace(/\*/g, '.*');
  return {
    regex: new RegExp(`^${escaped}/?$`),
    paramNames,
  };
}

function normalizePath(p: string): string {
  if (!p) return '/';
  return p.startsWith('/') ? p : `/${p}`;
}

function stripPrefix(fullPath: string, prefix: string): string | null {
  if (prefix === '/' || prefix === '') return fullPath || '/';
  const cleanPrefix = prefix.endsWith('/') ? prefix.slice(0, -1) : prefix;
  if (fullPath === cleanPrefix) return '/';
  if (fullPath.startsWith(`${cleanPrefix}/`)) return fullPath.slice(cleanPrefix.length) || '/';
  return null;
}

export class ShimRouter {
  public readonly __isUniLinkRouter = true;
  private layers: RouteLayer[] = [];

  public use(...args: unknown[]): this {
    let prefix = '/';
    let items = args;
    if (typeof args[0] === 'string') {
      prefix = normalizePath(args[0]);
      items = args.slice(1);
    }
    const handlers = items.flat() as Array<RouteHandler | ShimRouter>;
    for (const h of handlers) {
      if (h && typeof h === 'object' && '__isUniLinkRouter' in h) {
        this.layers.push({
          kind: 'middleware',
          prefix,
          handlers: [
            (req, res, next) => {
              (h as ShimRouter)
                .handle(req, res)
                .then(() => {
                  if (!res.headersSent) {
                    next();
                  }
                })
                .catch((err) => {
                  next(err);
                });
            },
          ],
        });
      } else if (typeof h === 'function') {
        this.layers.push({
          kind: 'middleware',
          prefix,
          handlers: [h as RouteHandler],
        });
      }
    }
    return this;
  }

  private addRoute(method: string, pattern: string, handlers: RouteHandler[]): this {
    const { regex, paramNames } = compileRoutePattern(normalizePath(pattern));
    this.layers.push({
      kind: 'route',
      method,
      pattern,
      regex,
      paramNames,
      handlers: handlers.flat(),
    });
    return this;
  }

  public get(pattern: string, ...handlers: RouteHandler[]): this {
    return this.addRoute('GET', pattern, handlers);
  }

  public post(pattern: string, ...handlers: RouteHandler[]): this {
    return this.addRoute('POST', pattern, handlers);
  }

  public put(pattern: string, ...handlers: RouteHandler[]): this {
    return this.addRoute('PUT', pattern, handlers);
  }

  public patch(pattern: string, ...handlers: RouteHandler[]): this {
    return this.addRoute('PATCH', pattern, handlers);
  }

  public delete(pattern: string, ...handlers: RouteHandler[]): this {
    return this.addRoute('DELETE', pattern, handlers);
  }

  public all(pattern: string, ...handlers: RouteHandler[]): this {
    return this.addRoute('ALL', pattern, handlers);
  }

  public async handle(req: ShimRequest, res: ShimResponse): Promise<boolean> {
    let matchedAny = false;

    for (const layer of this.layers) {
      if (res.headersSent) break;

      if (layer.kind === 'middleware') {
        const prefix = layer.prefix ?? '/';
        const subPath = stripPrefix(req.path, prefix);
        if (subPath === null) continue;

        const prevPath = req.path;
        const prevBase = req.baseUrl;
        if (prefix !== '/') {
          req.path = subPath;
          req.baseUrl = `${prevBase}${prefix}`;
        }

        const shouldContinue = await runHandlers(layer.handlers, req, res);
        req.path = prevPath;
        req.baseUrl = prevBase;

        if (!shouldContinue || res.headersSent) {
          return true;
        }
        continue;
      }

      if (layer.method !== 'ALL' && layer.method !== req.method) continue;
      if (!layer.regex) continue;

      const match = layer.regex.exec(req.path);
      if (!match) continue;

      matchedAny = true;
      const prevParams = req.params;
      const nextParams: Record<string, string> = { ...prevParams };
      (layer.paramNames ?? []).forEach((name, idx) => {
        const raw = match[idx + 1] ?? '';
        try {
          nextParams[name] = decodeURIComponent(raw);
        } catch {
          nextParams[name] = raw;
        }
      });
      req.params = nextParams;

      const shouldContinue = await runHandlers(layer.handlers, req, res);
      req.params = prevParams;

      if (!shouldContinue || res.headersSent) {
        return true;
      }
    }

    return matchedAny;
  }
}

async function runHandlers(handlers: RouteHandler[], req: ShimRequest, res: ShimResponse): Promise<boolean> {
  for (const handler of handlers) {
    if (res.headersSent) return false;
    let nextCalled = false;
    let capturedErr: unknown = undefined;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const done = (err?: unknown) => {
        if (settled) return;
        settled = true;
        if (err !== undefined) {
          capturedErr = err;
          reject(err);
        } else {
          nextCalled = true;
          resolve();
        }
      };

      const finishIfSent = () => {
        if (!settled && res.headersSent) {
          settled = true;
          resolve();
        }
      };

      try {
        const result = handler(req, res, done);
        if (result && typeof (result as Promise<unknown>).then === 'function') {
          (result as Promise<unknown>)
            .then(() => {
              if (!settled) {
                settled = true;
                resolve();
              }
            })
            .catch((err) => {
              if (!settled) {
                settled = true;
                reject(err);
              }
            });
        } else {
          finishIfSent();
          // Synchronous handler finished without calling next() or sending response yet (rare): resolve microtask
          queueMicrotask(() => {
            if (!settled) {
              settled = true;
              resolve();
            }
          });
        }
      } catch (err) {
        if (!settled) {
          settled = true;
          reject(err);
        }
      }
    });

    if (capturedErr !== undefined) throw capturedErr;
    if (!nextCalled || res.headersSent) return false;
  }
  return true;
}

export function createShimResponse(): ShimResponse {
  const headers = new Headers();
  let bodyData: BodyInit | null = null;
  let finished = false;

  const res: ShimResponse = {
    statusCode: 200,
    get headersSent() {
      return finished;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    setHeader(name: string, value: string | string[]) {
      if (Array.isArray(value)) {
        headers.delete(name);
        for (const v of value) headers.append(name, v);
      } else {
        headers.set(name, value);
      }
      return this;
    },
    append(name: string, value: string) {
      headers.append(name, value);
      return this;
    },
    getHeader(name: string) {
      return headers.get(name);
    },
    json(payload: unknown) {
      if (!headers.has('content-type')) {
        headers.set('content-type', 'application/json; charset=utf-8');
      }
      bodyData = JSON.stringify(payload);
      finished = true;
      return this;
    },
    send(payload?: unknown) {
      if (payload === undefined || payload === null) {
        bodyData = null;
      } else if (typeof payload === 'string') {
        if (!headers.has('content-type')) {
          headers.set('content-type', 'text/plain; charset=utf-8');
        }
        bodyData = payload;
      } else if (payload instanceof Uint8Array || payload instanceof ArrayBuffer) {
        if (!headers.has('content-type')) {
          headers.set('content-type', 'application/octet-stream');
        }
        bodyData = payload as BodyInit;
      } else {
        if (!headers.has('content-type')) {
          headers.set('content-type', 'application/json; charset=utf-8');
        }
        bodyData = JSON.stringify(payload);
      }
      finished = true;
      return this;
    },
    end(payload?: unknown) {
      if (payload !== undefined && !finished) {
        return this.send(payload);
      }
      finished = true;
      return this;
    },
    toWebResponse() {
      return new Response(bodyData, {
        status: this.statusCode,
        headers,
      });
    },
  };

  return res;
}

export async function createShimRequest(request: Request): Promise<ShimRequest> {
  const url = new URL(request.url);
  const headersObj: Record<string, string | undefined> = {};
  request.headers.forEach((value, key) => {
    headersObj[key.toLowerCase()] = value;
  });

  const queryObj: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    queryObj[key] = value;
  });

  let parsedBody: unknown = undefined;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const contentType = (headersObj['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (contentType === 'application/json') {
      const text = await request.text();
      if (text) {
        parsedBody = JSON.parse(text);
      }
    } else if (contentType.startsWith('text/')) {
      parsedBody = await request.text();
    }
  }

  const forwardedProto = headersObj['x-forwarded-proto']?.split(',')[0]?.trim().toLowerCase();
  const secure = url.protocol === 'https:' || forwardedProto === 'https';
  const ip =
    headersObj['cf-connecting-ip'] ||
    headersObj['x-forwarded-for']?.split(',')[0]?.trim() ||
    '0.0.0.0';

  return {
    method: request.method.toUpperCase(),
    path: url.pathname,
    baseUrl: '',
    originalUrl: `${url.pathname}${url.search}`,
    params: {},
    query: queryObj,
    headers: headersObj,
    body: parsedBody,
    ip,
    secure,
    get(name: string) {
      return headersObj[name.toLowerCase()];
    },
  };
}

export function Router(): ShimRouter {
  return new ShimRouter();
}

const expressShim = Object.assign(Router, {
  Router,
  json: () => (_req: ShimRequest, _res: ShimResponse, next: NextFunction) => next(),
  raw: () => (_req: ShimRequest, _res: ShimResponse, next: NextFunction) => next(),
  static: () => (_req: ShimRequest, _res: ShimResponse, next: NextFunction) => next(),
});

export default expressShim;
