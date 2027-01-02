import { authFetch } from "@/composables/auth";

/** A page's own node, asked for once: the route looks it up first, to send the
 * reader on or answer 404 (`pages/[seoType]/[slug].vue`), and the view it then
 * draws reads the same answer under the same key. `asked` is the view saying
 * that the route has just done so, and got an answer. */
export function usePageNode<T>(id: string, { asked = false } = {}) {
  return authFetch<{ node: T }>(`/api/nodes/${id}`, {
    key: `node-${id}`,
    immediate: !asked,
  });
}
