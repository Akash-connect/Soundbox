import dns from 'node:dns';
import net from 'node:net';
import { Pool } from 'pg';

dns.setDefaultResultOrder?.('ipv4first');

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address?: string | dns.LookupAddress[],
  family?: number
) => void;

function ipv4FirstLookup(
  hostname: string,
  options: number | dns.LookupOptions | LookupCallback,
  callback?: LookupCallback
): void {
  let cb = callback;
  let rawOptions: number | dns.LookupOptions | undefined;
  if (typeof options === 'function') {
    cb = options;
    rawOptions = {};
  } else {
    rawOptions = options;
  }
  if (!cb) return;

  const opts: dns.LookupOptions =
    typeof rawOptions === 'number' ? { family: rawOptions } : { ...(rawOptions || {}) };

  dns.lookup(hostname, { ...opts, all: true }, (err, addresses) => {
    if (err) {
      cb(err);
      return;
    }
    const list = Array.isArray(addresses) ? addresses : [];
    if (list.length === 0) {
      const notFound = new Error(`getaddrinfo ENOTFOUND ${hostname}`) as NodeJS.ErrnoException;
      notFound.code = 'ENOTFOUND';
      cb(notFound);
      return;
    }
    // Prefer IPv4 records when present so IPv6-disabled hosts do not fail with ENETUNREACH.
    const ipv4 = opts.family === 6 ? [] : list.filter((entry) => entry.family === 4);
    const candidates = ipv4.length > 0 ? ipv4 : list;
    if (opts.all) {
      cb(null, candidates);
      return;
    }
    cb(null, candidates[0].address, candidates[0].family);
  });
}

function createIpv4PreferredSocket(): net.Socket {
  const socket = new net.Socket();
  const originalConnect = socket.connect.bind(socket) as (
    ...args: unknown[]
  ) => net.Socket;

  (socket as unknown as { connect: (...args: unknown[]) => net.Socket }).connect = (
    portOrOptions: unknown,
    hostOrCb?: unknown,
    cb?: unknown
  ): net.Socket => {
    if (typeof portOrOptions === 'object' && portOrOptions !== null) {
      const opts = { ...(portOrOptions as net.TcpSocketConnectOpts) };
      if (typeof opts.host === 'string' && net.isIP(opts.host) === 0 && !opts.lookup) {
        opts.lookup = ipv4FirstLookup as net.LookupFunction;
      }
      return typeof hostOrCb === 'function'
        ? originalConnect(opts, hostOrCb)
        : originalConnect(opts);
    }
    if (typeof hostOrCb === 'string' && net.isIP(hostOrCb) === 0) {
      const opts: net.TcpSocketConnectOpts = {
        port: portOrOptions as number,
        host: hostOrCb,
        lookup: ipv4FirstLookup as net.LookupFunction,
      };
      return typeof cb === 'function' ? originalConnect(opts, cb) : originalConnect(opts);
    }
    return originalConnect(portOrOptions, hostOrCb, cb);
  };

  return socket;
}

/** Creates a pg Pool configured with IPv4-preferred DNS/socket lookup and Neon SSL defaults. */
export function createIpv4PgPool(connectionString: string, max = 5): Pool {
  return new Pool({
    connectionString,
    max,
    ssl: connectionString.includes('sslmode=disable') ? false : { rejectUnauthorized: false },
    stream: createIpv4PreferredSocket,
  });
}
