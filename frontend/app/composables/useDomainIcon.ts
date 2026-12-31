export function useDomainIcon() {
  /** The icon of the site an address is on, from our own server
   * (server/api/icons). */
  const getDomainIcon = (url: string) => {
    try {
      const { hostname } = new URL(url);
      return hostname ? `/api/icons/${hostname}` : "";
    } catch {
      return "";
    }
  };

  return { getDomainIcon };
}
