/**
 * Who a blog post's group is: the people its `mentions` edges name, each with
 * an optional label („za”, „wstrzymał się”). The editor's paste box and
 * /api/admin/blog/group read a member the same way, through `memberRefId`.
 */
import { z } from "zod";
import { parseEntityUrlSlug } from "./slugs";

/** The most members a post may have. Each adds about five index entries to
 * the post node (its `stats.edges.*.targetNodeIds`, through the composite
 * indexes over them), and Warszawa failed to write at about 2,180 ids. */
export const BLOG_GROUP_MAX = 1000;

/** The most people one request to /api/admin/blog/group adds or removes. */
export const BLOG_GROUP_BATCH = 500;

/** The longest label a member may carry. */
export const BLOG_MEMBER_LABEL_MAX = 40;

/** A member's label, as stored: trimmed, inner spaces collapsed. Empty is no
 * label. */
export const blogMemberLabelSchema = z
  .string()
  .max(400)
  .transform((label) => label.trim().replace(/\s+/g, " "))
  .pipe(
    z
      .string()
      .max(
        BLOG_MEMBER_LABEL_MAX,
        `etykieta: najwyżej ${BLOG_MEMBER_LABEL_MAX} znaków`,
      ),
  );

/** A Firestore id as the site writes them: never with a „-”, which is what
 * separates a page's slug from its id. */
const BARE_ID = /^[A-Za-z0-9_]{1,128}$/;

/** The person id a pasted reference names: a bare id, a person page
 * (`/osoba/<slug>-<id>`) or `/entity/person/<id>`, on any host or none. Null
 * for anything else. */
export function memberRefId(ref: string): string | null {
  // A link pasted at the end of a sentence keeps its full stop.
  const text = ref.trim().replace(/[.,;)]+$/, "");
  if (BARE_ID.test(text)) return text;
  const path = text.split(/[?#]/)[0]!.replace(/\/+$/, "");
  const page = /(?:^|\/)osoba\/([^/]+)$/.exec(path);
  const id = page
    ? parseEntityUrlSlug(page[1]!).id
    : /(?:^|\/)entity\/person\/([^/]+)$/.exec(path)?.[1];
  return id && BARE_ID.test(id) ? id : null;
}

/** One line of a pasted list: the reference, and the label after it. */
export type MemberLine = {
  /** The line as pasted, for telling the editor which one was not read. */
  line: string;
  ref: string;
  label?: string;
};

/** A pasted list of members, one a line: an id or a page's address, then a
 * tab, „;”, „,” or a space, then the label. Blank lines and lines starting
 * with „#” are skipped. */
export function parseMemberLines(text: string): MemberLine[] {
  const lines: MemberLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [, ref = line, rest = ""] =
      /^([^\s;,]+)[\s;,]*(.*)$/.exec(line) ?? [];
    const label = rest.trim().replace(/\s+/g, " ");
    lines.push(label ? { line, ref, label } : { line, ref });
  }
  return lines;
}
