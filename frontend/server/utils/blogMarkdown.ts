// The deep path: the runtime index also loads Shiki and the stringifier.
import { createMarkdownParser } from "@nuxtjs/mdc/runtime/parser/index";
import { fromHast } from "minimark/hast";
import remarkEmoji from "remark-emoji";
import { localizeFootnotes, type MinimarkBody } from "~~/shared/blog";

/** One parser for the process: `parseMarkdown` builds a new one per call. */
let parser: ReturnType<typeof createMarkdownParser> | undefined;

const getParser = () =>
  (parser ??= createMarkdownParser({
    // In Nitro #mdc-imports wires rehype-nuxt (.nuxt/mdc-imports.mjs), whose
    // server branch $fetches /api/_mdc/highlight, a route Nuxt Content never
    // registers (noApiRoute).
    highlight: false,
    toc: false,
    contentHeading: false,
    // Also in #mdc-imports, which resolves only under Nuxt (Nitro, vitest):
    // stated so a parse anywhere else gives the same tree.
    remark: { plugins: { "remark-emoji": { instance: remarkEmoji } } },
  }));

/** A post node's markdown as the tree a file post is served as: the same MDC
 * parse Nuxt Content runs at build time, less Shiki highlighting and the
 * rewriting of `.md` links. */
export async function parseBlogMarkdown(source: string): Promise<MinimarkBody> {
  const parsed = await (await getParser())(source.replace(/\r\n?/g, "\n"));
  return localizeFootnotes({
    type: "minimark",
    value: fromHast(parsed.body).value,
  });
}
