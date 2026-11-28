const dns = require("dns");
const https = require("https");

const DNS_CACHE_TTL_MS = 60 * 1000;
const dnsCache = new Map();

const publicResolver = new dns.Resolver();
publicResolver.setServers(["8.8.8.8", "1.1.1.1"]);

/**
 * Resolves IPv4 addresses via public DNS with a short in-memory cache,
 * falling back to the OS resolver if needed. Avoids slow Windows ISP DNS
 * and broken IPv6 routes that cause ECONNRESET / timeouts.
 */
const fastIpv4Lookup = (hostname, options, callback) => {
  let opts = options;
  let cb = callback;
  if (typeof opts === "function") {
    cb = opts;
    opts = {};
  }

  const formatResult = (ip) =>
    opts?.all ? cb(null, [{ address: ip, family: 4 }]) : cb(null, ip, 4);

  const cached = dnsCache.get(hostname);
  if (cached && cached.expiresAt > Date.now()) {
    return formatResult(cached.ip);
  }

  publicResolver.resolve4(hostname, (err, addresses) => {
    if (!err && Array.isArray(addresses) && addresses.length > 0) {
      dnsCache.set(hostname, {
        ip: addresses[0],
        expiresAt: Date.now() + DNS_CACHE_TTL_MS,
      });
      return formatResult(addresses[0]);
    }

    return dns.lookup(hostname, { ...opts, family: 4 }, cb);
  });
};

const ipv4Agent = new https.Agent({
  family: 4,
  keepAlive: true,
  lookup: fastIpv4Lookup,
});

module.exports = {
  ipv4Agent,
  fastIpv4Lookup,
};
