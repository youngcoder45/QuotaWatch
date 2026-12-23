import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { lookup } from 'node:dns';
import { Readable } from 'node:stream';
import { allowPrivateOutbound, assertSafeOutboundUrl, isPrivateAddress } from './outbound';

/** No redirects. Validate DNS at connection time as well as before dispatch. */
export async function safeFetch(rawUrl: string, init: RequestInit = {}): Promise<Response> {
  const url = await assertSafeOutboundUrl(rawUrl);
  if (url.username || url.password) throw new Error('URL credentials are not allowed.');
  const headers = Object.fromEntries(new Headers(init.headers).entries());
  headers['accept-encoding'] = 'identity';
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
      method: init.method || 'GET', headers, signal: init.signal || undefined,
      lookup(hostname, options, callback) {
        lookup(hostname, { ...options, all: true }, (error, addresses) => {
          if (error) return callback(error, []);
          if (!addresses.length) return callback(new Error('No connection addresses.'), []);
          if (!allowPrivateOutbound() && addresses.some(a => isPrivateAddress(a.address))) {
            return callback(new Error('Connection destination is private.'), []);
          }
          if (options.all) callback(null, addresses);
          else callback(null, addresses[0].address, addresses[0].family);
        });
      },
    }, res => {
      const responseHeaders = new Headers();
      for (const [key, value] of Object.entries(res.headers)) {
        if (value != null) responseHeaders.set(key, Array.isArray(value) ? value.join(', ') : value);
      }
      const status = res.statusCode || 502;
      if (status >= 300 && status < 400 && responseHeaders.has('location')) {
        res.resume();
        reject(new Error('Upstream redirects are not allowed.'));
        return;
      }
      const noBody = init.method === 'HEAD' || [204, 205, 304].includes(status);
      if (noBody) res.resume();
      resolve(new Response(noBody ? null : Readable.toWeb(res) as ReadableStream<Uint8Array>, {
        status, headers: responseHeaders,
      }));
    });
    req.on('error', reject);
    if (init.body != null) {
      if (typeof init.body !== 'string' && !Buffer.isBuffer(init.body)) {
        req.destroy(new Error('Unsupported outbound request body.'));
        return;
      }
      req.write(init.body);
    }
    req.end();
  });
}
