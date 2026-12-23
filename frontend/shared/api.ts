import type {
  Article,
  Company,
  Edge,
  ElectionPosition,
  Person,
  Topic,
} from "./model";
import type { SupervisoryOrgan } from "./companyOrgans";
import { supervisoryOrgans } from "./companyOrgans";
import {
  isValidKrs,
  isValidNip,
  isValidRegon,
  normalizeKrs,
  normalizeNip,
  normalizeRegon,
} from "./identifiers";
import { z } from "zod";
import { companyCategoryValues } from "./companyCategories";
import { isoDay } from "./dates";
import { distinctAliases } from "./search";

export const companyRequestSchema = z.object({
  krs: z.string(),
  name: z.string(),
  owners: z.array(z.string()).optional(),
  /** TERYT codes of the gminy, powiaty and województwa that hold shares in the
   * company, as `scrapers.map.jst` resolved them from the register's own
   * wording. Separate from `owners` because a JST has no KRS number to look it
   * up by, and separate from `teryt` because owning a company and being the
   * town it is registered in are different claims - 252 companies are owned by
   * a local government that is not their own. */
  owner_teryts: z.array(z.string()).optional(),
  teryt: z.string().optional(),
  /** PKD codes from KRS, e.g. "86.10.Z" */
  activity: z.array(z.string()).optional(),
  /** Which sectors the company belongs to, and after them its owner where
   * the site files one (`skarb-panstwa`), decided by the pipelines in
   * `data/pipelines/src/entities/company_categories.py`.
   *
   * Not validated against `companyCategoryValues`: the pipelines and the site
   * deploy separately, so a payload naming a category this build has not heard
   * of yet is stored rather than rejected - the filter simply does not offer it
   * until `shared/companyCategories.ts` catches up. An empty array is a real
   * answer, meaning the pipelines looked and the company is in no sector.
   * Absent means they did not compute one at all, and the stored set is left
   * alone. */
  categories: z.array(z.string()).optional(),
  /** What the company's supervisory organ is called, decided by the pipelines
   * in `data/pipelines/src/entities/company_bodies.py` from the register's
   * `formaPrawna`.
   *
   * Not validated against `supervisoryBodyValues`, for the reason `categories`
   * is not: the pipelines and the site deploy separately. The empty string is
   * a real answer - "the register was read and this form has no organ worth
   * naming" - and clears whatever is stored, the way an empty `categories`
   * array does. Absent means the payload did not work it out and the stored
   * value is left alone. */
  supervisory_body: z.string().optional(),
  /** Whether a seat at the company is paid, as the pipelines read its statute,
   * see `Company.paidSeats`. The empty string withdraws an answer they gave
   * before, as it clears `supervisory_body` (the uploader drops a `null`);
   * absent leaves the stored one alone. A person's answer is never
   * overwritten. */
  paid_seats: z.enum(["paid", "unpaid", ""]).optional(),
  /** Why, see `Company.paidSeatsReason`. */
  paid_seats_reason: z.string().optional(),
  /** Whether the register names the Treasury among the company's shareholders.
   *
   * A flag rather than an entry in `owners` or `owner_teryts`, because the
   * Treasury is neither: it has no KRS number - it is not in the register at
   * all - and it is not a territory, so giving it a TERYT would let it compete
   * with real regions for the company's seat. The ingest resolves it to the
   * site's own „Skarb Państwa" node; see `SKARB_PANSTWA_NODE_ID`. */
  owner_skarb_panstwa: z.boolean().optional(),
  /** The other owners that are in neither register and have a page of their
   * own, by the name the pipelines give them: "KOWR", "KZN". One this build
   * does not know is skipped. See `OWNER_BODIES` in
   * `server/api/ingest/company.post.ts`. */
  owner_bodies: z.array(z.string()).optional(),
  /** What each of the owners above holds, in per cent, under the KRS number,
   * TERYT code or body's name it is listed by, the Treasury's flag as "SKARB
   * PANSTWA". Only the stakes somebody states: an owner missing here keeps the
   * one the site has. See `Edge.share`. */
  owner_shares: z.record(z.string(), z.number().positive().max(100)).optional(),
  /** The public owners the company had before it was sold, each by one of the
   * same three names, with the day the register struck it out. Apart from the
   * owners, so that nothing takes one for an owner. */
  former_owners: z
    .array(
      z.object({
        krs: z.string().optional(),
        teryt: z.string().optional(),
        body: z.string().optional(),
        until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      }),
    )
    .optional(),
  /** Who set up a foundation or an association, where a public body did, in
   * the three shapes the owners above come in: KRS numbers, TERYT codes and
   * the Treasury's flag. A founder holds no shares and the register never
   * names one, so the pipelines carry them from a list made by hand
   * (`PUBLIC_FOUNDERS`). Drawn as `owns` edges marked `founder`; see
   * `Edge.founder`. */
  founders: z.array(z.string()).optional(),
  founder_teryts: z.array(z.string()).optional(),
  founder_skarb_panstwa: z.boolean().optional(),
  /** Whether the public sector owns the company, as far as KRS shows — not
   * whether it is publicly traded. Only `true` is an assertion, see
   * `Company.isPublic`. */
  is_public: z.boolean().optional(),
  /** `dzial1.danePodmiotu.formaPrawna`, verbatim - see `Company.legalForm`.
   *
   * Sent raw rather than as a category for the same reason `activity` is: the
   * mapping is a judgement the site makes, and it is what lets an SPZOZ be
   * recognised as a hospital at all, since those carry no PKD codes. */
  legal_form: z.string().optional(),
  /** Which organ `dzial2.organNadzoru` names, normalized upstream by
   * `scrapers/krs/organs.py` - see `Company.supervisoryOrgan`.
   *
   * Distinct from `supervisory_body` above, and the two must not be conflated:
   * that one reads the legal form and is what the site excludes an unpaid seat
   * by; this one reports what the entry actually filed, and is `"brak"` for
   * most SPZOZ.
   *
   * Snake_case here and camelCase on the node, as `is_public` and `teryt`
   * already are: the name matches the scrapers' `Company.supervisory_organ`,
   * which is the key `dataclasses.asdict` puts in the payload.
   *
   * An enum, unlike `supervisory_body` and `categories`, so a value the site
   * does not understand is a 400 rather than a string nothing can filter on.
   * That is safe only because the scrapers' normalisation is total - every
   * unrecognised organ name folds to `"inny"`. Note the failure mode until both
   * sides ship: `z.object` is not strict, so an unknown key is dropped silently
   * with a 200, exactly as `committee` was below. */
  supervisory_organ: z.enum(supervisoryOrgans).optional(),
  /** The company's own article on pl.wikipedia.org - see `Company.wikipedia`.
   *
   * Written whenever a payload carries one, on the terms a person's link is
   * (`updatedPerson` in `server/api/ingest/person.post.ts`), so never over one
   * a person set; absent leaves the stored link alone. */
  wikipedia: z.string().optional(),
});

export type CompanyRequest = {
  krs: string;
  name: string;
  owners?: string[];
  owner_teryts?: string[];
  owner_skarb_panstwa?: boolean;
  owner_bodies?: string[];
  owner_shares?: Record<string, number>;
  former_owners?: {
    krs?: string;
    teryt?: string;
    body?: string;
    until: string;
  }[];
  founders?: string[];
  founder_teryts?: string[];
  founder_skarb_panstwa?: boolean;
  teryt?: string;
  activity?: string[];
  categories?: string[];
  supervisory_body?: string;
  paid_seats?: "paid" | "unpaid" | "";
  paid_seats_reason?: string;
  is_public?: boolean;
  legal_form?: string;
  supervisory_organ?: SupervisoryOrgan;
  wikipedia?: string;
};

const employmentRequestSchema = z.object({
  krs: z.string(),
  role: z.string().optional(),
  start: z.string().optional(),
  end: z.string().optional(),
});

export type EmploymentRequest = {
  krs: string;
  role?: string;
  start?: string;
  end?: string;
};

/** The offices a candidacy can be for, as a tuple, for `z.enum`.
 *
 * `shared/misc.ts` has the same list as an array for the dropdowns to iterate;
 * zod needs a tuple of literals, and `satisfies` is what keeps the two from
 * drifting apart - a position added there and not here stops typechecking. */
const electionPositionValues = [
  "Samorząd",
  "Sejmik",
  "Rada miasta",
  "Rada gminy",
  "Rada powiatu",
  "Rada dzielnicy",
  "Burmistrz",
  "Wójt",
  "Prezydent",
  "Sejm",
  "Senat",
  "Parlament Europejski",
] as const satisfies readonly ElectionPosition[];

/** A day the calendar has, as `YYYY-MM-DD`, or nothing. */
function fullDay() {
  return z
    .string()
    .refine((value) => value === "" || isoDay(value) !== null, {
      message: "Data musi mieć postać RRRR-MM-DD",
    })
    .optional();
}

const electionRequestSchema = z.object({
  party: z.string().optional(),
  /** The electoral committee, as the scrapers read it off the PKW listing
   * ("Komitet Wyborczy Prawo i Sprawiedliwość"), as opposed to `party`, which
   * is the abbreviation those get mapped onto. It has to be accepted here or
   * zod strips it: the pipeline has emitted it all along, which is why no
   * stored candidacy carries one. */
  committee: z.string().optional(),
  /** Whether `party` was read off the scrapers' curated committee → party
   * table (`scrapers/pkw/elections.py`) rather than guessed.
   *
   * It is what decides whether a revision enriching an already-stored
   * candidacy is published outright or left for a reviewer. The table matches
   * exact committee names precisely because local committees borrow national
   * brands, so a hit is a human's judgement, already made; a miss is usually a
   * one-gmina KWW but is also where a newly-worded national committee hides.
   *
   * True for a coalition as well, where the map knows the committee but `party`
   * stays empty because a joint list names no single party. */
  party_from_committee: z.boolean().optional(),
  /** Whether PKW recorded the candidacy as winning the mandate.
   *
   * Sent only when it won. The payload's own field is tri-state - see
   * `entities.composite.Election.elected`, where None is "PKW said nothing",
   * which is 68,728 of its 97,748 rows and all of them before 2010 - but a
   * stored `false` cannot carry that third state here: `useEdgeEdit` defaults
   * a hand-made edge to `elected: false` for every box the form left blank,
   * and `field()` in server/utils/edges.ts folds `false` to null so the two
   * writers agree. An ingested `false` would therefore be indistinguishable
   * from a blank form while reading, on the page, as an assertion that a named
   * person lost.
   *
   * Accepted here or zod strips it, which is what happened to `committee` for
   * as long as it went undeclared. */
  elected: z.boolean().optional(),
  /** From KBW's „zmiany w składach” (decision on 2026-11-29): the day the
   * mandate won in this candidacy ended before its term did, and why. The
   * reason comes alone where KBW gives no day. */
  end_date: fullDay(),
  end_reason: z.string().optional(),
  /** The day a candidate who lost the vote took over a seat that fell vacant.
   * Sent with `elected: true`. */
  seat_from: fullDay(),
  /** What the candidate declared about their own party, as PKW wrote it
   * („członek partii politycznej: Prawo i Sprawiedliwość”, „nie należy do
   * partii politycznej”), and the site's parties it names
   * (`scrapers/pkw/affiliations.py`). */
  party_member: z.string().optional(),
  member_parties: z.array(z.string()).optional(),
  /** Who PKW says backed the candidacy, as it wrote it („popierana przez
   * partię polityczną: Prawo i Sprawiedliwość”, or an association), and the
   * site's parties it names. Recorded on any list, a voters' committee's
   * too. */
  supported_by: z.string().optional(),
  backing_parties: z.array(z.string()).optional(),
  election_year: z.string().optional(),
  election_type: z.enum(electionPositionValues),
  teryt: z.string().optional(),
});

export type ElectionRequest = {
  party?: string;
  committee?: string;
  party_from_committee?: boolean;
  elected?: boolean;
  end_date?: string;
  end_reason?: string;
  seat_from?: string;
  party_member?: string;
  member_parties?: string[];
  supported_by?: string;
  backing_parties?: string[];
  election_year?: string;
  election_type: ElectionPosition;
  teryt?: string;
};

/** A date of birth as `YYYY-MM-DD`, or nothing.
 *
 * Checked rather than taken as a string, because this is the field identity
 * matching turns on and it now arrives from an automated run: a name alone
 * leaves 15.8% of the 106020 people in `people_krs_merged` ambiguous, a name
 * plus this leaves 0.02%. A malformed value would be written a few thousand
 * times before anybody noticed, and would match nothing.
 *
 * The range check is what a format check alone misses: "0202-05-27" parses.
 * The floor is the earliest a living person's date could plausibly be and the
 * ceiling is today, both deliberately loose - this is here to catch a mangled
 * value, not to adjudicate anyone's age.
 */
function birthDateField() {
  return z
    .string()
    .optional()
    .refine(
      (value) =>
        value === undefined ||
        value === "" ||
        (/^\d{4}-\d{2}-\d{2}$/.test(value) &&
          !Number.isNaN(Date.parse(value)) &&
          new Date(value) >= new Date("1850-01-01") &&
          new Date(value) <= new Date()),
      { message: "Data urodzenia musi mieć postać RRRR-MM-DD" },
    );
}

export const personRequestSchema = z.object({
  name: z.string(),
  content: z.string().optional(),
  autoapprove: z.boolean().optional(),

  wikipedia: z.string().optional(),
  rejestrIo: z.string().optional(),
  /** The node id of the page the pipeline believes this person already has.
   *
   * The site's own key, and the only identifier in this payload that cannot be
   * two people: a name is a guess and 868 people have no register link. Sent
   * only where `people_merged` matched a page without having to choose - by
   * register id, or by a name that fitted exactly one page - so the ingest may
   * take it at its word. See `lookupPersonDoc`. */
  korytaId: z.string().optional(),
  /** From rejestr.io by way of `people_krs_merged`. Accepted here at last: the
   * scrapers have computed it all along, and zod strips what it does not
   * declare, so every run silently dropped it on the way in. */
  birthDate: birthDateField(),
  parties: z.array(z.string()).optional(),
  /** The party the newest candidacy naming one of `parties` puts the person
   * with (`main_party` in data/pipelines/src/analysis/payloads/person.py). */
  mainParty: z.string().optional(),
  sources: z.array(z.string()).optional(),
  companies: z.array(employmentRequestSchema),
  elections: z.array(electionRequestSchema).optional(),
  /** Set by an uploader that reads `unplacedEmployments` from the answer: a
   * job at a company the site has no page for is then left out and reported,
   * and the rest of the person written.
   *
   * Without it the ingest refuses the whole person with a 404 naming the
   * missing companies, as it did for everybody until 2026-10-14, because that
   * 404 is all an older uploader reads. Taken without the job, the person
   * would count as sent and the company would never be created - and the
   * night would leave the payload alone for a month. The requests worker on
   * koryta-nightly runs the code the last night checked out, so an older
   * uploader goes on sending for up to a day after this deploys; once none
   * does, the 404 and this flag can go. */
  reportUnplacedEmployments: z.boolean().optional(),
});

export type PersonRequest = {
  name: string;
  content?: string;
  autoapprove?: boolean;

  wikipedia?: string;
  rejestrIo?: string;
  korytaId?: string;
  birthDate?: string;
  parties?: Array<string>;
  mainParty?: string;
  sources?: Array<string>;
  companies: Array<EmploymentRequest>;
  elections?: Array<ElectionRequest>;
  reportUnplacedEmployments?: boolean;
};

/** A województwo's two digits, a powiat's four or a gmina's seven. */
const terytCode = z.string().regex(/^\d{2}(?:\d{2}(?:\d{3})?)?$/);

/** What `koryta_uploader --type region` sends to /api/ingest/region, either
 * part or both:
 *
 * - `regions`, the regions the site should have, as `RegionPayloads` describes
 *   them: every województwo, powiat, gmina and Warsaw dzielnica, with the
 *   `owns` edge from the region above. `replaces` names the one name a gmina
 *   is to be renamed from, where another gmina of its powiat shares it.
 * - `offices`, the whole LocalGovernmentOffices table, a row for each region
 *   an urząd serves (see `RegionOffice` in shared/offices.ts).
 * - `maxCreated`, how many of the regions the site lacks this request may
 *   create; the rest wait for the next one. The night creates them so many a
 *   night (`koryta_region_import --max-new`). */
export const regionRequestSchema = z
  .object({
    regions: z
      .array(
        z.object({
          node_id: z.string().regex(/^teryt\d+$/),
          type: z.literal("region"),
          name: z.string().min(1),
          teryt: terytCode,
          edge: z
            .object({
              edge_id: z.string(),
              source: z.string().regex(/^teryt\d+$/),
              target: z.string(),
              type: z.literal("owns"),
            })
            .optional(),
          replaces: z.array(z.string()).optional(),
        }),
      )
      .default([]),
    offices: z
      .array(
        z.object({
          teryt: terytCode,
          region: z.string().nullable(),
          name: z.string().min(1),
          regon: z.string().min(1),
          nip: z.string().nullable(),
        }),
      )
      .default([]),
    maxCreated: z.number().int().min(0).optional(),
  })
  .refine((body) => body.regions.length > 0 || body.offices.length > 0, {
    message: "Brak regionów i urzędów do zapisania.",
  });

export type RegionRequest = z.infer<typeof regionRequestSchema>;

/** One row of the request, as the ingest answers it: the node the row named
 * and the edge it landed on.
 *
 * `created` is about the edge for a job or a candidacy - the row is the
 * relation, and the node it names was there already - and about the node for
 * an article, whose URL the request may be the first to name. It was `false`
 * for every job until 2026-10-10, so the uploader's „nowych zatrudnień” read 0
 * on every night: the 10-06 run among them, which gave Łukasz Żelewski three
 * new jobs.
 */
export type EntityResult = {
  nodeId: string;
  created: boolean;
  /** Whether this request put the edge on the site without a reviewer: a job
   * of a verified person written live (`verifiedEmployments`), or one already
   * stored and waiting that it approved. An edge that was live already is not:
   * nothing about it changed. Absent from an article's result, and from an
   * ingest deployed before 2026-10-10. */
  published?: boolean;
  edgeId?: string;
  krs?: string;
};

/** A candidacy the ingest could not turn into a relation, and why.
 *
 * A candidacy hangs off the region it was fought in, and PKW does not always
 * say which one that was - it published no constituency mapping the scrapers
 * can resolve for the elections of the 1990s, and a region the payload does
 * name may still have no node on the site. Neither is a reason to reject the
 * person: the employments, the articles and the node's own fields have nothing
 * to do with it.
 *
 * So the candidacy is dropped and reported. Reported rather than merely
 * dropped, because the alternative to a 500 must not be silence - a run that
 * loses candidacies should say how many and which kind.
 */
export type UnplacedElection = {
  election_type: string;
  election_year?: string;
  /** The code the payload carried, absent when it carried none. */
  teryt?: string;
  /** `no-teryt`: the payload named no region. `no-region`: it named one the
   * site has no node for. `rejected`: the row was not usable at all - an
   * election type the site does not have, or a write that failed. `removed`:
   * the page had a run in this place and election taken off as somebody
   * else's (`removedAsSomebodyElses` in server/utils/edges.ts). */
  reason: "no-teryt" | "no-region" | "rejected" | "removed";
  /** Whether this is a known gap rather than something to look into. See
   * `expectedMissingRegion` in `server/api/ingest/person.post.ts`. */
  expected: boolean;
};

/** A job the ingest could not turn into a relation, and why.
 *
 * A job hangs off the company's page, and the site has no page for every
 * company the register names. That is no reason to reject the person, any
 * more than a candidacy without a region is: until 2026-10-14 it was, and the
 * whole payload came back a 404 listing the missing companies. Now the rest
 * of the person goes in and the job comes back here, for the uploader to
 * create the company and send the person again - where the uploader says it
 * reads this (`reportUnplacedEmployments`).
 */
export type UnplacedEmployment = {
  /** The company, as the payload names it. */
  krs: string;
  role?: string;
  start?: string;
  end?: string;
  /** `no-company`: the site has no page for the company. */
  reason: "no-company";
};

/** A change the payload asked for that the ingest did not write, and why.
 *
 * The ingest fills in the end of a job stored while it was held and replaces
 * one only an import wrote with the payload's, but never rewrites any other
 * stored end or touches a removed job (`fillAnnotations` in
 * `server/api/ingest/person.post.ts`). Where the payload says otherwise, the
 * site's value stands, and saying so is what lets the uploader log it rather
 * than the disagreement passing in silence.
 */
export type DroppedChange = {
  /** The stored job the payload's row matched. */
  edgeId: string;
  /** The company, as the payload names it. */
  krs?: string;
  field: "end_date";
  /** The site's value; null for a job it holds as current. */
  stored: string | null;
  /** The payload's; null for a row that names no end, which the register
   * lists as current. */
  sent: string | null;
  /** `kept`: the site's end stands, as one a person wrote or one the ingest
   * may not replace (`importedEnd`). `removed`: the job was removed, and the
   * ingest leaves it as it is. */
  reason: "kept" | "removed";
};

/** Fields a user may propose for a person node, whether creating a new one
 * or editing an existing one.
 *
 * This is an allowlist rather than a denylist of internal fields: anything
 * not listed here is stripped by zod during parsing, so a caller can't smuggle
 * in e.g. `revision_id` or `stats` and have it written straight to the node.
 *
 * The `satisfies` clause couples this to the `Person` model: if a listed
 * field's type changes there, this schema stops typechecking until updated,
 * so the two can't silently drift apart.
 */
export const personEditSchema = z.object({
  name: z.string().min(1, "Nazwa jest wymagana"),
  content: z.string().optional(),
  parties: z.array(z.string()).optional(),
  /** One of `parties` or `connectedParties`, or "" for none chosen: a
   * revision is a whole snapshot, so leaving the field out would erase it. */
  mainParty: z.string().optional(),
  connectedParties: z.array(z.string()).optional(),
  confirmedParties: z.array(z.string()).optional(),
  birthDate: birthDateField(),
  education: z.string().optional(),
  wikipedia: z.string().optional(),
  rejestrIo: z.string().optional(),
  ktomaco: z.string().optional(),
}) satisfies z.ZodType<
  Pick<
    Person,
    | "name"
    | "content"
    | "parties"
    | "mainParty"
    | "connectedParties"
    | "confirmedParties"
    | "birthDate"
    | "education"
    | "wikipedia"
    | "rejestrIo"
    | "ktomaco"
  >
>;

export type PersonEditRequest = z.infer<typeof personEditSchema>;

/** A REGON or a NIP as typed, stored as bare digits.
 *
 * Both are checksummed, so a mistyped one can be rejected here instead of
 * being written to a node that nobody can then look up in the register. An
 * empty string is left alone: it is how the form clears a number that turned
 * out to be wrong.
 * A KRS number is padded to ten digits rather than checksummed
 * (`normalizeKrs`).
 */
function identifierField(
  normalize: (raw: string) => string,
  isValid: (value: string) => boolean,
  register: string,
) {
  return z
    .string()
    .optional()
    .transform((value) => (value === undefined ? undefined : normalize(value)))
    .refine((value) => !value || isValid(value), {
      message: `Numer ${register} jest niepoprawny`,
    });
}

/** How many other names a company may carry, and how long each may be: room
 * for the shortenings readers type, with every one of them a few hundred
 * chunks of the search index. */
export const MAX_ALIASES = 10;
export const MAX_ALIAS_LENGTH = 100;
export const TOO_MANY_ALIASES = `Najwyżej ${MAX_ALIASES} nazw`;
export const ALIAS_TOO_LONG = `Najwyżej ${MAX_ALIAS_LENGTH} znaków na nazwę`;

/** Fields a user may propose for a place node, on the same allowlist terms as
 * `personEditSchema`.
 *
 * `isPublic` is here because the scrapers cannot always answer it: KRS does not
 * list the shareholders of a spółka akcyjna, and an institution outside KRS has
 * no entry to read at all. Whoever submits an answer is recorded in
 * `isPublicSource`, which is what stops a later ingest from overwriting it.
 *
 * `categories` is here on the same terms and records `categoriesSource`. The
 * pipelines work a default out from the KRS entry, but a register code is a
 * claim about activity rather than about a sector, and the cases it gets wrong
 * are ones a reader can see and the data cannot - so the answer has to be
 * correctable from the page. Unlike the ingest payload's `categories`, this is
 * checked against the list the site offers: a proposal is typed by a person,
 * and a value off the list would file the company under a category no filter
 * can ever reach. An empty array is a legitimate answer meaning "none of
 * these", which is why the field is not `.min(1)`.
 *
 * `paidSeats` is here on the same terms and records `paidSeatsSource`, with
 * `paidSeatsReason` beside it: a statute is something a reader can open and
 * the pipelines mostly cannot. `/api/revisions/create` refuses a changed
 * answer that comes without a new reason.
 *
 * `aliases` are the other names the company is searched by, stored the way
 * `distinctAliases` writes them. An empty list clears them.
 */
export const companyEditSchema = z.object({
  name: z.string().min(1, "Nazwa jest wymagana"),
  content: z.string().optional(),
  aliases: z
    .array(z.string().trim().max(MAX_ALIAS_LENGTH, ALIAS_TOO_LONG))
    .transform(distinctAliases)
    .pipe(z.array(z.string()).max(MAX_ALIASES, TOO_MANY_ALIASES))
    .optional(),
  krsNumber: identifierField(normalizeKrs, isValidKrs, "KRS"),
  regonNumber: identifierField(normalizeRegon, isValidRegon, "REGON"),
  nipNumber: identifierField(normalizeNip, isValidNip, "NIP"),
  wikipedia: z.string().optional(),
  isPublic: z.boolean().optional(),
  categories: z
    .array(
      z.enum(companyCategoryValues, {
        message: "Nieznana kategoria",
      }),
    )
    .optional(),
  paidSeats: z.boolean().optional(),
  paidSeatsReason: z.string().trim().max(1000, "Za długie").optional(),
}) satisfies z.ZodType<
  Pick<
    Company,
    | "name"
    | "content"
    | "aliases"
    | "krsNumber"
    | "regonNumber"
    | "nipNumber"
    | "wikipedia"
    | "isPublic"
    | "categories"
    | "paidSeats"
    | "paidSeatsReason"
  >
>;

export type CompanyEditRequest = z.infer<typeof companyEditSchema>;

/** Fields a user may propose for an article node.
 *
 * Articles were only ever created by `ingest/article`, from a URL the scrapers
 * had already fetched, which left no way to enter the source a claim rests on
 * while writing the claim itself. `sourceURL` is what identifies an article -
 * the ingest looks entries up by it - so it is the one required field.
 */
export const articleEditSchema = z.object({
  name: z.string().min(1, "Tytuł jest wymagany"),
  content: z.string().optional(),
  sourceURL: z.string().url("Podaj pełny adres źródła"),
  shortName: z.string().optional(),
}) satisfies z.ZodType<
  Pick<Article, "name" | "content" | "sourceURL" | "shortName">
>;

export type ArticleEditRequest = z.infer<typeof articleEditSchema>;

/** Fields a user may propose for a topic node, on the same allowlist terms as
 * `personEditSchema`.
 *
 * A topic carries no facts of its own - it is a name for a story, and what
 * belongs to it is said by the `tagged` edges pointing at it rather than by
 * anything stored here.
 */
export const topicEditSchema = z.object({
  name: z.string().min(1, "Nazwa tematu jest wymagana"),
  content: z.string().optional(),
  description: z.string().optional(),
}) satisfies z.ZodType<Pick<Topic, "name" | "content" | "description">>;

export type TopicEditRequest = z.infer<typeof topicEditSchema>;

/** The node types a person may propose from the site.
 *
 * Regions are left out: they come from the TERYT register, are complete, and
 * carry ids the rest of the data joins on.
 */
export const proposableNodeTypes = [
  "person",
  "place",
  "article",
  "topic",
] as const;

export type ProposableNodeType = (typeof proposableNodeTypes)[number];

export const editSchemas = {
  person: personEditSchema,
  place: companyEditSchema,
  article: articleEditSchema,
  topic: topicEditSchema,
} as const;

/** A proposal to take an entry down, which is a revision like any other and is
 * reviewed the same way. The reason is required because it is the only thing a
 * reviewer has to go on. */
export const removalSchema = z.object({
  deleted: z.literal(true),
  delete_reason: z.string().trim().min(1, "Powód usunięcia jest wymagany"),
});

/** A date on a relation, as loosely as the register writes them.
 *
 * KRS gives a full day, PKW an election year, and a note off a press cutting
 * often only a month - so all three lengths are accepted and stored as typed.
 * The empty string is how the form clears a date that turned out to be wrong,
 * which is why this is not `.min(1)`.
 */
const relationDate = z
  .string()
  .trim()
  .refine((value) => !value || /^\d{4}(-\d{2}(-\d{2})?)?$/.test(value), {
    message: "Format daty to RRRR, RRRR-MM albo RRRR-MM-DD",
  })
  .optional();

/** Fields a person may change on an existing relation, on the same allowlist
 * terms as `personEditSchema`: anything not named here is stripped by zod, so a
 * caller cannot smuggle `published` or `revision_id` into the write.
 *
 * `source`, `target` and `type` are deliberately absent. They are what the
 * relation *is* rather than what it says - moving either end turns a wrong
 * claim into a different claim, and the honest version of that is removing this
 * relation and adding the right one, each with its own record. `references` is
 * absent for a different reason: relations are cited through
 * `/api/edges/[id]/references`, which knows how to make an article node out of
 * a bare url.
 */
export const edgeEditSchema = z.object({
  name: z.string().optional(),
  content: z.string().optional(),
  start_date: relationDate,
  end_date: relationDate,
  end_reason: z.string().optional(),
  seat_from: relationDate,
  party: z.string().optional(),
  committee: z.string().optional(),
  position: z.enum(electionPositionValues).optional(),
  term: z.string().optional(),
  elected: z.boolean().optional(),
  by_election: z.boolean().optional(),
}) satisfies z.ZodType<
  Pick<
    Edge,
    | "name"
    | "content"
    | "start_date"
    | "end_date"
    | "end_reason"
    | "seat_from"
    | "party"
    | "committee"
    | "position"
    | "term"
    | "elected"
    | "by_election"
  >
>;

export type EdgeEditRequest = z.infer<typeof edgeEditSchema>;
