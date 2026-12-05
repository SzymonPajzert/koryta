import type { BlogEditable } from "../../../server/api/admin/blog/post.get";
import type { BlogPostListed } from "../../../server/api/admin/blog/posts.get";
import type { BlogPreview } from "../../../server/api/admin/blog/preview.post";
import type { BlogGroupAdmin } from "../../../server/api/admin/blog/group.get";
import { groupTotals } from "../../../shared/blogGroup";
import { draftsGroup } from "./blogGroup";

/** What /admin/blog is answered with: a saved draft with its group open in the
 * editor, and a published post under it in the picker. Everything in them is
 * invented. */

export const editedPost: BlogEditable = {
  id: "wpis1",
  revisionId: "rewizja1",
  published: false,
  meta: {
    title: "Radni w spółkach miejskich: kto głosował za zmianą",
    slug: "radni-w-spolkach-miejskich",
    description:
      "Sprawdziliśmy, którzy z głosujących mają bliskich w miejskich spółkach.",
    date: "2026-08-28",
    authors: ["Zespół Koryta.pl"],
    image: "/social-card.png",
  },
  // Short lines: the field is masked, but a line that wraps in one machine's
  // monospace and not in another's would still make it taller.
  content: [
    "Wymyślony wpis testowy.",
    "",
    "## Jak głosowali",
    "",
    "Za było 14 radnych z 21.",
    "",
    '::group{title="Radni za"}',
    "::",
    "",
    '::callout{title="Metoda"}',
    "Liczymy tylko osoby z KRS.",
    "::",
    "",
  ].join("\n"),
  shadowedByRepoPost: false,
};

export const editorPosts: { posts: BlogPostListed[] } = {
  posts: [
    {
      id: editedPost.id,
      slug: editedPost.meta.slug,
      title: editedPost.meta.title,
      date: editedPost.meta.date,
      published: false,
      shadowedByRepoPost: false,
    },
    {
      id: "wpis2",
      slug: "szpitale-rady",
      title: "Rady społeczne szpitali po wyborach",
      date: "2026-08-05",
      published: true,
      shadowedByRepoPost: false,
    },
  ],
};

/** The markdown above as /api/admin/blog/preview parses it. */
export const editorPreview: BlogPreview = {
  body: {
    type: "minimark",
    value: [
      ["p", {}, "Wymyślony wpis testowy."],
      ["h2", { id: "jak-głosowali" }, "Jak głosowali"],
      ["p", {}, "Za było 14 radnych z 21."],
      ["group", { title: "Radni za" }],
      ["callout", { title: "Metoda" }, "Liczymy tylko osoby z KRS."],
    ],
  },
  problems: [],
  // A post that holds a group states no reading time.
  readingMinutes: null,
};

/** The first and the last of the group in ./blogGroup.ts: rows of each kind
 * the panel draws, without its whole length. */
const members = draftsGroup.members.filter(({ person }) =>
  ["anna", "barbara", "cezary", "danuta", "leon", "maria"].includes(person.id),
);

export const editorGroup: BlogGroupAdmin = {
  view: { ...draftsGroup, members, totals: groupTotals(members) },
  counts: { total: members.length, public: 4, ready: 0, waiting: 1 },
};
