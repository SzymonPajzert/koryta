import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { decodePage, type PageEncodingSource } from "../../shared/pageEncoding";

export type PageRead = {
  /** The page's `<title>`, trimmed - empty where it has none. */
  title: string;
  /** The first ld+json block, as the page wrote it; not parsed yet. */
  ldJson?: string;
  /** The encoding the page was read in, and what said so. */
  encoding: string;
  encodingSource: PageEncodingSource;
};

type PageNode = DefaultTreeAdapterTypes.Node;

/** An element of a page: its attributes, and the text directly in it. */
export type PageElement = {
  name: string;
  attributes: Record<string, string>;
  text: string;
};

/** A page's elements, in the order they are written.
 *
 * Walked with a list rather than by recursion: the page is somebody else's, and
 * one nested deep enough would overflow the stack.
 */
export function* pageElements(html: string): Generator<PageElement> {
  // Without scripting, what is in a <noscript> is read as elements too.
  const left: PageNode[] = [parse(html, { scriptingEnabled: false })];
  for (let node = left.pop(); node; node = left.pop()) {
    if (!("childNodes" in node)) continue;
    if ("attrs" in node) {
      yield {
        name: node.tagName,
        attributes: Object.fromEntries(
          node.attrs.map(({ name, value }) => [name, value]),
        ),
        text: node.childNodes
          .map((child) => ("value" in child ? child.value : ""))
          .join(""),
      };
    }
    for (const child of [...node.childNodes].reverse()) left.push(child);
  }
}

/** What `getPageMeta` takes off a fetched page, from its bytes.
 *
 * Decoded before it is parsed, in the charset the page declares or the one
 * its bytes are in - see `shared/pageEncoding.ts` for why that is not simply
 * UTF-8.
 *
 * A module of its own, apart from the function and the firebase-functions
 * runtime, so that `scripts/migrate/refetch-garbled-article-titles.ts` can
 * read a title exactly the way a newly added article gets one.
 */
export function readPage(
  body: Uint8Array,
  contentType: string | undefined,
): PageRead {
  const { text, encoding, source } = decodePage(body, contentType);
  let title: string | undefined;
  let ldJson: string | undefined;
  for (const element of pageElements(text)) {
    if (element.name === "title") {
      title ??= element.text.trim();
    } else if (
      element.name === "script" &&
      element.attributes.type?.toLowerCase() === "application/ld+json"
    ) {
      ldJson ??= element.text;
    }
    if (title !== undefined && ldJson !== undefined) break;
  }
  return {
    title: title ?? "",
    ...(ldJson ? { ldJson } : {}),
    encoding,
    encodingSource: source,
  };
}
