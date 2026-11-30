/** The key `/api/nodes/:id` is fetched under.
 *
 * The page for a node (`pages/[seoType]/[slug].vue`) fetches it to check its
 * address, and the view it renders fetches it again for its content. Without
 * a key of their own the two calls get one each from where they are written,
 * so a client-side navigation sent the same request twice. */
export function nodeFetchKey(id: string): string {
  return `node:${id}`;
}
