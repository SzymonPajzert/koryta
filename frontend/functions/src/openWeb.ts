import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

/** Addresses that are no page on the open web: this machine, a private
 * network, the cloud's own metadata server. */
const CLOSED = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const) {
  CLOSED.addSubnet(net, bits);
}
for (const [net, bits] of [
  ["::", 127],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  CLOSED.addSubnet(net, bits, "ipv6");
}

type Found = { address: string; family: 4 | 6 };

function refuseClosed(address: string) {
  const family = isIP(address);
  if (family && CLOSED.check(address, family === 6 ? "ipv6" : "ipv4")) {
    throw new Error(`${address} is not on the open web`);
  }
}

const bare = (hostname: string) => hostname.replace(/^\[|\]$/g, "");

/** What a request to an address somebody typed in is made with, so that it
 * fails where the address, or one it redirects to, is not on the open web. A
 * name is judged by the addresses it resolves to as it connects; an address
 * written in numbers is not looked up, so `check` and the redirect ask it. */
export const onOpenWeb = {
  check: (url: string) => refuseClosed(bare(new URL(url).hostname)),
  request: {
    lookup: async (host: string): Promise<[Found[]]> => {
      const found = (await lookup(host, { all: true })) as Found[];
      for (const { address } of found) refuseClosed(address);
      return [found];
    },
    beforeRedirect: ({ hostname }: { hostname?: string }) =>
      refuseClosed(bare(hostname ?? "")),
  },
};
