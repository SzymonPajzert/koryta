import collections
import dataclasses
from typing import Callable

import pandas as pd

from entities.company import KRS, Owner
from entities.person import RejestrIOKey
from scrapers.krs.public_bodies import body_with_a_page
from scrapers.krs.stakes import percent
from scrapers.map.jst import SKARB_PANSTWA, normalise
from scrapers.map.teryt import Teryt
from scrapers.stores import Context, Pipeline
from scrapers.stores.file import DownloadableFile as FileSource

#: The catalogue entries REGON records as publicly owned - see `publicly_owned`.
#: Not a seed like `SPOLKI_SKARBU_PANSTWA`: `CompaniesKRS.compute_public_krss`
#: consults it only for a company whose register entry names no owner.
REGON_PUBLIC_OWNERSHIP = "REGON_PUBLIC_OWNERSHIP_KRS"
#: A company REGON records as publicly owned under its own REGON or NIP, where
#: the catalogue's KRS column names another company or none - see
#: `CompaniesKRS.public_by_identity`. Gated the same way.
REGON_PUBLIC_IDENTITY = "REGON_PUBLIC_OWNERSHIP_ID"
#: A company Prokuratoria Generalna lists as one the Treasury holds a stake in -
#: see `treasury_stakes`.
TREASURY_STAKE = "PROKURATORIA_SPOLKI_SKARBU_PANSTWA"
#: A foundation or association a public body set up - see `PUBLIC_FOUNDERS`.
PUBLIC_FOUNDER = "PUBLIC_FOUNDER"
#: An association whose members are all public bodies - see `PUBLIC_MEMBERS`.
PUBLIC_MEMBER = "PUBLIC_MEMBERS"

#: Prokuratoria Generalna's "Wykaz spółek z udziałem Skarbu Państwa", as of
#: 2026-06-30: dane.gov.pl dataset 1198, a new resource each quarter, CC BY 4.0.
TREASURY_LIST = FileSource(
    "https://api.dane.gov.pl/resources/2383706/file",
    "wykaz-spolek-z-udzialem-skarbu-panstwa-2026-06-30.xls",
)

#: NIPs the list prints wrong, by the NIP the register gives the company:
#: Wielkopolska Gildia Rolno-Ogrodnicza (0000104717) and Federal-Mogul BIMET
#: (0000054418), found by name on 2026-10-27 in the 2025-12-31 edition and
#: still wrong on 2026-06-30. Recheck them when `TREASURY_LIST` moves on.
TREASURY_NIP_FIXES = {
    "7870006169": "7820006169",
    "5840253579": "5841008149",
}


def publicly_owned(catalogue: pd.DataFrame) -> pd.DataFrame:
    """The rows of the public-entity catalogue that REGON says the public owns.

    The catalogue lists whoever provides a public service, not who owns them:
    1,425 of its 5,510 entries with a KRS number are private hospitals, schools
    and bus operators, which is why nothing reads the list as a whole as saying
    a company is public. What it does carry, for every entry, is REGON's own
    `Forma własności`, and the first digit of that code is the sector: 1 is
    public - 111 Skarb Panstwa, 112 panstwowe osoby prawne, 113 samorzad, 12x
    and 13x mixed with a public majority - and 2 is private.

    Withdrawn entries are kept. Most of them were liquidated or merged away,
    and they were public while the people on the site worked there.
    """
    return catalogue[catalogue["Forma własności"].astype(str).str.startswith("1")]


def regon_stem(value: object) -> str | None:
    """The 9-digit REGON of the legal entity `value` names, or None.

    The register writes an owner's REGON with 14 digits, the last five a local
    unit's; the catalogue writes 9, or 14 for the local units it lists - in the
    public sector mostly police and other state offices. The first nine are the
    entity either way.
    Anything else - a float pandas made of the column, a stray NIP - is None
    rather than a guess.
    """
    if not isinstance(value, str):
        return None
    digits = value.strip()
    if not digits.isdigit():
        return None
    if len(digits) == 14:
        return digits[:9]
    if len(digits) == 9:
        return digits
    return None


def nip_digits(value: object) -> str | None:
    """A NIP as its ten digits, without the dashes it is often written with."""
    if not isinstance(value, str):
        return None
    digits = value.strip().replace("-", "").replace(" ", "")
    return digits if len(digits) == 10 and digits.isdigit() else None


def _public_ids(
    catalogue: pd.DataFrame, column: str, read: Callable[[object], str | None]
) -> frozenset[str]:
    """`column` of the entries filed under the public sector, as `read` reads it.

    Less any that an entry under the private sector carries as well, which
    leaves the answer to the register: no REGON is filed both ways today, and
    two NIPs are (ZGK Granowo: 113 and 214).
    """
    if column not in catalogue.columns:
        return frozenset()
    code = catalogue["Forma własności"].astype(str)
    ids = catalogue[column].map(read)
    public = set(ids[code.str.startswith("1")].dropna())
    private = set(ids[code.str.startswith("2")].dropna())
    return frozenset(public - private)


def public_regons(catalogue: pd.DataFrame) -> frozenset[str]:
    """The REGON of every catalogue entry REGON records as publicly owned.

    Read for two things the catalogue's KRS column cannot answer.

    An owner the register names with no KRS number and no name anything here
    can place: ZGIERSKA SPÓŁKA WODNA, a water association holding 92.5% of
    Wodociągi i Kanalizacja-Zgierz, which REGON files under 133, mixed with a
    public majority; a public university, owner of its spin-offs; a gmina the
    register misspells ("GMINA I MIASTRO WYSZOGRÓD"). The register gives each
    its REGON instead.

    And a company itself, where the row with its REGON carries another KRS
    number or none: the REGON of an SPZOZ turned into a spółka, or of a state
    enterprise commercialised, passed to the successor, and the catalogue lists
    the successor's KRS.

    69,709 of the catalogue's 86,377 entries carry a 1xx code - gminas, their
    offices and companies, schools, hospitals, universities, state agencies -
    against 5,510 with a KRS number.
    """
    return _public_ids(catalogue, "REGON", regon_stem)


def public_nips(catalogue: pd.DataFrame) -> frozenset[str]:
    """The NIP of every catalogue entry REGON records as publicly owned.

    As `public_regons`, for a company itself: two research institutes moved
    into the Łukasiewicz network (IMBiGS, EMAG) and a research unit
    commercialised into a spółka (PIMB) kept their NIP under a new REGON.
    """
    return _public_ids(catalogue, "NIP", nip_digits)


def public_owner_regons(catalogue: pd.DataFrame) -> frozenset[str]:
    """`public_regons` less every entity in KRS, for reading an owner by.

    An owner in KRS has an odpis of its own, which says who owns it, and that
    outranks a code it filed once: the catalogue still files Wydawnictwo RBA
    Poland and Złota Uncja under 112 and 113, while each odpis names people as
    the owners. The register also writes such owners without their KRS number
    (Węglokoks, ZMPG), so how an owner is written does not tell. Gminas,
    universities, unions of gminas and water associations are not in KRS, and
    for them the code is the only answer there is.
    """
    if "KRS" not in catalogue.columns or "REGON" not in catalogue.columns:
        return public_regons(catalogue)
    in_krs = catalogue.loc[catalogue["KRS"].notna(), "REGON"].map(regon_stem)
    return public_regons(catalogue) - set(in_krs.dropna())


def public_name_key(name: object) -> str | None:
    """A name as `public_owner_names` holds it: normalised, quotes trimmed."""
    if not isinstance(name, str) or not name.strip():
        return None
    return normalise(name).strip(' "') or None


def public_owner_names(catalogue: pd.DataFrame) -> frozenset[str]:
    """The names of the entities outside KRS that REGON files as public.

    For an owner the register names with neither a KRS number nor a REGON,
    which `public_owner_regons` cannot place: Uniwersytet Medyczny im. Karola
    Marcinkowskiego w Poznaniu holds Uniwersyteckie Centrum Transferu
    Technologii Medycznych (0000369095) under its name alone, while the
    catalogue files the university, REGON 000288811, under 112. Matched whole,
    never by a word or a prefix: "UNIWERSYTET WSB MERITO W TORUNIU" is a
    private university's name. A name the catalogue also files under the
    private sector is left out, as `_public_ids` leaves out such an id.
    """
    if "Nazwa podmiotu" not in catalogue.columns:
        return frozenset()
    names = catalogue["Nazwa podmiotu"].map(public_name_key)
    code = catalogue["Forma własności"].astype(str)
    outside_krs = (
        catalogue["KRS"].isna()
        if "KRS" in catalogue.columns
        else pd.Series(True, index=catalogue.index)
    )
    public = set(names[code.str.startswith("1") & outside_krs].dropna())
    private = set(names[code.str.startswith("2")].dropna())
    return frozenset(public - private)


def treasury_stakes(wykaz: pd.DataFrame) -> dict[str, str]:
    """The Treasury's share in each company of Prokuratoria's list, by NIP.

    The list names every company the Treasury holds shares in - 391 on
    2026-06-30 - with its NIP, the share, and the body acting for the Treasury:
    a ministry, KOWR, AMW, ARP, KZN. The register misses many of those stakes:
    a spółka z o.o. lists no shareholder under 10%, and an SA with several
    lists none, so Polcargo's 9.09% and SIM KZN-Nadwarciański's 0.74% read as
    nobody's. Every stake counts, as for any public owner, down to RAFAKO's
    0.0000148%.

    Read by position, NIP second and share sixth, as the office prints them,
    and keyed by the register's NIP where the list prints another
    (`TREASURY_NIP_FIXES`).
    """
    stakes = {}
    for nip, share in zip(wykaz.iloc[:, 1], wykaz.iloc[:, 5]):
        digits = nip_digits(nip)
        if digits:
            stakes[TREASURY_NIP_FIXES.get(digits, digits)] = str(share).strip()
    return stakes


def treasury_owners(wykaz: pd.DataFrame) -> dict[str, list[Owner]]:
    """Who holds the Treasury's stake in each company of the list, by NIP, with
    how much: the Treasury, or KOWR or KZN, which a company's page names in its
    place (`body_with_a_page`).

    Four companies have two rows. Two holders are two owners, as KOWR's 0.44%
    and the Treasury's 1.503% of PPZ Trzemeszno are; one holder's rows add up,
    as ARP's and Lasy Państwowe's do at INWESTSTAR, both of them the Treasury's.

    Read by position, as `treasury_stakes` reads: the body acting for the
    Treasury is the last column.
    """
    held: dict[str, dict[str, float]] = collections.defaultdict(
        lambda: collections.defaultdict(float)
    )
    for nip, stated, organ in zip(wykaz.iloc[:, 1], wykaz.iloc[:, 5], wykaz.iloc[:, 6]):
        digits = nip_digits(nip)
        if digits is None:
            continue
        shares = held[TREASURY_NIP_FIXES.get(digits, digits)]
        shares[body_with_a_page(str(organ)) or SKARB_PANSTWA] += percent(stated) or 0
    return {
        nip: [Owner(None, holder, share=percent(s)) for holder, s in shares.items()]
        for nip, shares in held.items()
    }


def read_treasury_list(ctx: Context) -> pd.DataFrame:
    """Prokuratoria's list as it is printed, every cell text."""
    return pd.read_excel(ctx.io.read_data(TREASURY_LIST).read_file(), dtype=str)


#: The dane.gov.pl catalogue of public bodies (August 2025): every public
#: entity's REGON, NIP, KRS, seat and website - urzędy gmin and starostwa too.
PUBLIC_BODIES_CATALOGUE = FileSource(
    "https://api.dane.gov.pl/resources/276218,dane-o-podmiotach-swiadczacych-usugi-publiczne-z-katalogu-podmiotow-publicznych-sierpien-2025-r/file",
    "dane-o-podmiotach-swiadczacych-usugi-publiczne.csv",
)


def read_public_bodies_catalogue(ctx: Context) -> pd.DataFrame:
    """The whole catalogue. REGON and NIP are read as text: as numbers the
    columns turn to floats, for the entries that have none, and lose their
    leading zeros - the Mazowieckie marshal's office is 013272636."""
    return pd.read_csv(
        ctx.io.read_data(PUBLIC_BODIES_CATALOGUE).read_file(),
        sep=";",
        low_memory=False,
        dtype={"REGON": str, "NIP": str},
    )


class CompaniesHardcoded(Pipeline[KRS]):
    filename = None
    volatile = True

    all_companies_krs: dict[str, KRS] = dict()
    #: The REGON and NIP numbers the catalogue files as publicly owned - see
    #: `public_regons`, `public_nips` and `public_owner_regons` - and the names
    #: of such entities outside KRS, `public_owner_names`.
    public_regons: frozenset[str] = frozenset()
    public_nips: frozenset[str] = frozenset()
    public_owner_regons: frozenset[str] = frozenset()
    public_owner_names: frozenset[str] = frozenset()
    teryt: Teryt

    @property
    def output_class(self):
        return KRS

    def parse_teryt_from_row(self, row: pd.Series) -> str:
        try:
            if pd.isna(row.loc["Województwo siedziby"]):
                return ""
            assert self.teryt is not None
            return self.teryt.parse_teryt(row.loc["Województwo siedziby"], "", "", "")
        except:
            print(row)
            print(row.loc["Województwo siedziby"])
            raise

    def from_source(self, source: str) -> set[str]:
        """
        Extracts a previously variable by its name.

        TODO: Remove this function longterm
        """
        return {k for k, krs in self.all_companies_krs.items() if source in krs.sources}

    def register_partials(
        self,
        # We always expect to see the source, added to the static
        source: str,
        # static fields are always added
        static: dict = {},
        # map provides values to be extracted, if it's only a string, you can skip it
        map: Callable = lambda x: {"id": x},
        # data can be either a dataframe or a list of strings
        data: pd.DataFrame | list[str] | None = None,
    ):
        assert data is not None
        static["sources"] = {source}

        def process(d):
            krs = KRS(**static, **map(d))
            if krs.id in self.all_companies_krs:
                self.all_companies_krs[krs.id] = self.all_companies_krs[krs.id].merge(
                    krs
                )
            else:
                self.all_companies_krs[krs.id] = krs

        if isinstance(data, pd.DataFrame):
            for d in data.itertuples():
                process(d)

        if isinstance(data, list):
            for item in data:
                process(item)

    def read_catalogue(self, ctx: Context) -> pd.DataFrame:
        """The whole public-entity catalogue, from data.gov.pl.

        REGON and NIP are read as text: as numbers the columns turn to floats,
        for the entries that have none, and lose their leading zeros - the
        Mazowieckie marshal's office is 013272636.
        """
        return read_public_bodies_catalogue(ctx)

    def read_public_companies(self, catalogue: pd.DataFrame) -> pd.DataFrame:
        """The catalogue entries with a KRS number, and the TERYT of their seat."""
        df = catalogue[~catalogue["KRS"].isna()].copy()
        df["teryt"] = df.apply(self.parse_teryt_from_row, axis=1)
        df["KRS"] = df["KRS"].astype(int).astype(str).str.zfill(10).to_list()
        return df

    def process(self, ctx: Context):
        self.teryt.process(ctx)
        catalogue = self.read_catalogue(ctx)
        self.public_regons = public_regons(catalogue)
        self.public_nips = public_nips(catalogue)
        self.public_owner_regons = public_owner_regons(catalogue)
        self.public_owner_names = public_owner_names(catalogue)
        public_companies = self.read_public_companies(catalogue)
        self.register_partials(
            "PUBLIC_COMPANIES_KRS",
            data=public_companies,
            map=lambda x: {"id": x.KRS, "teryts": {x.teryt}},
        )
        self.register_partials(
            REGON_PUBLIC_OWNERSHIP,
            data=publicly_owned(public_companies),
            map=lambda x: {"id": x.KRS, "teryts": {x.teryt}},
        )
        register_companies(self)
        df = pd.DataFrame.from_dict(
            {k: dataclasses.asdict(v) for k, v in self.all_companies_krs.items()},
            orient="index",  # Each key is a separate entry
        )

        return df


class PeopleRejestrIOHardcoded(Pipeline):
    filename = None
    volatile = True

    def process(self, ctx: Context):
        output = []
        for url in PEOPLE_LIST:
            rejestr_id = url.split("/osoby/")[1].split("/")[0]
            output.append(RejestrIOKey(id=rejestr_id))
        return pd.DataFrame.from_records([dataclasses.asdict(r) for r in output])


PEOPLE_LIST = [
    "https://rejestr.io/osoby/1316430/",
    "https://rejestr.io/osoby/2440394/",
    "https://rejestr.io/osoby/1378837/",
    "https://rejestr.io/osoby/1256122/",
    "https://rejestr.io/osoby/2501090/",
    "https://rejestr.io/osoby/2018700/",
    "https://rejestr.io/osoby/2221917/",
    "https://rejestr.io/osoby/325689/",
    "https://rejestr.io/osoby/2799946/",
    "https://rejestr.io/osoby/1388969/",
    "https://rejestr.io/osoby/1594252/",
    # People currently employed in the companies
    # Found during the exploration on 2026-04-30
    "https://rejestr.io/osoby/1125997",
    "https://rejestr.io/osoby/1142796",
    "https://rejestr.io/osoby/1151437",
    "https://rejestr.io/osoby/1153312",
    "https://rejestr.io/osoby/1153342",
    "https://rejestr.io/osoby/1176507",
    "https://rejestr.io/osoby/1201818",
    "https://rejestr.io/osoby/1205714",
    "https://rejestr.io/osoby/1224896",
    "https://rejestr.io/osoby/1233828",
    "https://rejestr.io/osoby/1239153",
    "https://rejestr.io/osoby/1246817",
    "https://rejestr.io/osoby/1257317",
    "https://rejestr.io/osoby/1271489",
    "https://rejestr.io/osoby/1275247",
    "https://rejestr.io/osoby/1283217",
    "https://rejestr.io/osoby/1287087",
    "https://rejestr.io/osoby/1312870",
    "https://rejestr.io/osoby/1314645",
    "https://rejestr.io/osoby/1318654",
    "https://rejestr.io/osoby/1319147",
    "https://rejestr.io/osoby/1323559",
    "https://rejestr.io/osoby/1324374",
    "https://rejestr.io/osoby/1326764",
    "https://rejestr.io/osoby/1332974",
    "https://rejestr.io/osoby/1341193",
    "https://rejestr.io/osoby/1348591",
    "https://rejestr.io/osoby/1353858",
    "https://rejestr.io/osoby/1363197",
    "https://rejestr.io/osoby/1363311",
    "https://rejestr.io/osoby/1368624",
    "https://rejestr.io/osoby/1381336",
    "https://rejestr.io/osoby/1383693",
    "https://rejestr.io/osoby/1388291",
    "https://rejestr.io/osoby/1390067",
    "https://rejestr.io/osoby/1390528",
    "https://rejestr.io/osoby/1393804",
    "https://rejestr.io/osoby/1399119",
    "https://rejestr.io/osoby/1452345",
    "https://rejestr.io/osoby/1483758",
    "https://rejestr.io/osoby/1492034",
    "https://rejestr.io/osoby/1493240",
    "https://rejestr.io/osoby/1527073",
    "https://rejestr.io/osoby/1532213",
    "https://rejestr.io/osoby/1565704",
    "https://rejestr.io/osoby/1566065",
    "https://rejestr.io/osoby/1567457",
    "https://rejestr.io/osoby/1667207",
    "https://rejestr.io/osoby/1729288",
    "https://rejestr.io/osoby/176623",
    "https://rejestr.io/osoby/1851002",
    "https://rejestr.io/osoby/204000",
    "https://rejestr.io/osoby/2048918",
    "https://rejestr.io/osoby/2048918",
    "https://rejestr.io/osoby/210578",
    "https://rejestr.io/osoby/2179552",
    "https://rejestr.io/osoby/2179706",
    "https://rejestr.io/osoby/2182633",
    "https://rejestr.io/osoby/220387",
    "https://rejestr.io/osoby/2227649",
    "https://rejestr.io/osoby/2258458",
    "https://rejestr.io/osoby/2272564",
    "https://rejestr.io/osoby/2276231",
    "https://rejestr.io/osoby/2359195",
    "https://rejestr.io/osoby/2359195",
    "https://rejestr.io/osoby/2447423",
    "https://rejestr.io/osoby/2470040",
    "https://rejestr.io/osoby/2525278",
    "https://rejestr.io/osoby/2614864",
    "https://rejestr.io/osoby/2660615",
    "https://rejestr.io/osoby/267978",
    "https://rejestr.io/osoby/2731221",
    "https://rejestr.io/osoby/2853306",
    "https://rejestr.io/osoby/2860911",
    "https://rejestr.io/osoby/2906714",
    "https://rejestr.io/osoby/2908896",
    "https://rejestr.io/osoby/2931358",
    "https://rejestr.io/osoby/2940078",
    "https://rejestr.io/osoby/3051110",
    "https://rejestr.io/osoby/3055858",
    "https://rejestr.io/osoby/3105038",
    "https://rejestr.io/osoby/310696",
    "https://rejestr.io/osoby/3177911",
    "https://rejestr.io/osoby/3235016",
    "https://rejestr.io/osoby/3235017",
    "https://rejestr.io/osoby/325514",
    "https://rejestr.io/osoby/3268286",
    "https://rejestr.io/osoby/327822",
    "https://rejestr.io/osoby/3339068",
    "https://rejestr.io/osoby/3358881",
    "https://rejestr.io/osoby/341814",
    "https://rejestr.io/osoby/342422",
    "https://rejestr.io/osoby/369920",
    "https://rejestr.io/osoby/369944",
    "https://rejestr.io/osoby/394292",
    "https://rejestr.io/osoby/402701",
    "https://rejestr.io/osoby/409214",
    "https://rejestr.io/osoby/410585",
    "https://rejestr.io/osoby/411294",
    "https://rejestr.io/osoby/414318",
    "https://rejestr.io/osoby/416405",
    "https://rejestr.io/osoby/417874",
    "https://rejestr.io/osoby/420114",
    "https://rejestr.io/osoby/426275",
    "https://rejestr.io/osoby/432377",
    "https://rejestr.io/osoby/440042",
    "https://rejestr.io/osoby/485062",
    "https://rejestr.io/osoby/500841",
    "https://rejestr.io/osoby/506894",
    "https://rejestr.io/osoby/576860",
    "https://rejestr.io/osoby/579901",
    "https://rejestr.io/osoby/606681",
    "https://rejestr.io/osoby/614143",
    "https://rejestr.io/osoby/649848",
    "https://rejestr.io/osoby/655424",
    "https://rejestr.io/osoby/660792",
    "https://rejestr.io/osoby/665729",
    "https://rejestr.io/osoby/691616",
    "https://rejestr.io/osoby/753476",
    "https://rejestr.io/osoby/757207",
    "https://rejestr.io/osoby/766660",
    "https://rejestr.io/osoby/801281",
    "https://rejestr.io/osoby/822671",
    "https://rejestr.io/osoby/859552",
    "https://rejestr.io/osoby/869803",
    "https://rejestr.io/osoby/914468",
    "https://rejestr.io/osoby/932279",
    "https://rejestr.io/osoby/946510",
    "https://rejestr.io/osoby/961186",
    "https://rejestr.io/osoby/977265",
    "https://rejestr.io/osoby/3396675",
]


def register_companies(self: CompaniesHardcoded):
    self.register_partials(
        "KALISZ",
        data=[
            "0000340359",
            "0000144386",
            "0000062694",
            "0000395315",
            "0000376721",
            "0000010157",
            "0000393680",
            "0000407520",
            "0000163885",
            "0000130027",
            "0000155179",
            "0000920074",
            "0000071223",
            "0000081004",
        ],
    )

    # https://www.gov.pl/attachment/55892deb-efa3-44ba-87ed-7653034ee00f from
    # https://www.gov.pl/web/aktywa-panstwowe/spolki-objete-nadzorem-wlascicielskim-ministra-aktywow-panstwowych
    self.register_partials(
        "MINISTERSTWO_AKTYWOW_PANSTWOWYCH_KRSs",
        data=[
            "0000002710",
            "0000004324",
            "0000006791",
            "0000007411",
            "0000009831",
            "0000010696",
            "0000011737",
            "0000012483",
            "0000015501",
            "0000016065",
            "0000020227",
            "0000022693",
            "0000023302",
            "0000025769",
            "0000026438",
            "0000027151",
            "0000027471",
            "0000027497",
            "0000027591",
            "0000028860",
            "0000035770",
            "0000037957",
            "0000044577",
            "0000045833",
            "0000047030",
            "0000047774",
            "0000047934",
            "0000049056",
            "0000051042",
            "0000054811",
            "0000056031",
            "0000056440",
            "0000056561",
            "0000056964",
            "0000058915",
            "0000059307",
            "0000059625",
            "0000064518",
            "0000066285",
            "0000067459",
            "0000068470",
            "0000070348",
            "0000072093",
            "0000073983",
            "0000075450",
            "0000076693",
            "0000077664",
            "0000081582",
            "0000082312",
            "0000083121",
            "0000084678",
            "0000086641",
            "0000088012",
            "0000095342",
            "0000097998",
            "0000099256",
            "0000100887",
            "0000103624",
            "0000104717",
            "0000108417",
            "0000114136",
            "0000114383",
            "0000116560",
            "0000132241",
            "0000144813",
            "0000144861",
            "0000154178",
            "0000162581",
            "0000166294",
            "0000171101",
            "0000173377",
            "0000185947",
            "0000190790",
            "0000219832",
            "0000223325",
            "0000228587",
            "0000245260",
            "0000271562",
            "0000278401",
            "0000287031",
            "0000288091",
            "0000292313",
            "0000293205",
            "0000294679",
            "0000295452",
            "0000302817",
            "0000305180",
            "0000308183",
            "0000313140",
            "0000325752",
            "0000326587",
            "0000334972",
            "0000360701",
            "0000374289",
            "0000383595",
            "0000384496",
            "0000445684",
            "0000466256",
            "0000478929",
            "0000489456",
            "0000491363",
            "0000495369",
            "0000602576",
            "0000638779",
            "0000651242",
            "0000673893",
            "0000684374",
            "0000709363",
            "0000924719",
            "0000955885",
        ],
    )

    # https://bip.mkidn.gov.pl/media/docs/ogloszenia_spolek/2022/20220112_Wykaz_spolek_z_udzialem_Skarbu_Panstwa.pdf
    # TODO search this whole website - https://bip.mkidn.gov.pl/pages/rejestry-ewidencje-archiwa-wykazy/rejestry-fundacji-i-instytucji-kultury.php
    # TODO scrape from https://bip.mkidn.gov.pl/modules/download_gallery/dlc.php?id=02D791AD5
    #                  https://bip.mkidn.gov.pl/modules/download_gallery/dlc.php?id=0E0990CB5
    #                  https://bip.mkidn.gov.pl/modules/download_gallery/dlc.php?id=08108AAD5
    #                  https://bip.mkidn.gov.pl/modules/download_gallery/dlc.php?id=045189CB5
    self.register_partials(
        "MINISTERSTWO_KULTURY_DZIEDZICTWA_NARODOWEGO_KRSs",
        data=[
            # TVP was missing
            "0000940597",
            "0000067663",
            "0000078704",
            "0000075953",
            "0000144370",
            "0000121087",
            "0000037873",
            "0000195933",
            "0000139719",
            "0000124925",
            "0000167073",
            "0000049387",
            "0000130672",
            "0000183992",
            "0000097316",
            "0000089881",
            "0000082137",
            "0000120619",
            "0000100679",
            "0000375982",  # Warszawa specific
        ],
    )

    # https://docs.google.com/spreadsheets/d/1Y9G14keoAgwI9VWkW766d9sLH9LD84UcCqpGdo4ndZ8
    # https://docs.google.com/spreadsheets/d/1tl6GBq2lnSajoWHbTLsTmXpUdYi6fdyJKxahgH73bF4
    self.register_partials(
        "SPOLKI_SKARBU_PANSTWA",
        data=[
            "0000000893",
            "0000002251",
            "0000002710",
            "0000004324",
            "0000006791",
            "0000006923",
            "0000007187",
            "0000007411",
            "0000008042",
            "0000009831",
            "0000010660",
            "0000010696",
            "0000011226",
            "0000011274",
            "0000011591",
            "0000011737",
            "0000011871",
            "0000012483",
            "0000014128",
            "0000014800",
            "0000015501",
            "0000015552",
            "0000015995",
            "0000016065",
            "0000016274",
            "0000016853",
            "0000017753",
            "0000019193",
            "0000019880",
            "0000020227",
            "0000020596",
            "0000021598",
            "0000021977",
            "0000022237",
            "0000022693",
            "0000022931",
            "0000023144",
            "0000023302",
            "0000024354",
            "0000025769",
            "0000026012",
            "0000026438",
            "0000026874",
            "0000027151",
            "0000027471",
            "0000027497",
            "0000027591",
            "0000028502",
            "0000028860",
            "0000029387",
            "0000029621",
            "0000029756",
            "0000031738",
            "0000032649",
            "0000033018",
            "0000033744",
            "0000033768",
            "0000034886",
            "0000034968",
            "0000035275",
            "0000035770",
            "0000036758",
            "0000037343",
            "0000037545",
            "0000037568",
            "0000037873",
            "0000037957",
            "0000038114",
            "0000038389",
            "0000038544",
            "0000040398",
            "0000041811",
            "0000043226",
            "0000043467",
            "0000043695",
            "0000044260",
            "0000044577",
            "0000044777",
            "0000045641",
            "0000045833",
            "0000045857",
            "0000046181",
            "0000046440",
            "0000046731",
            "0000047030",
            "0000047244",
            "0000047774",
            "0000047934",
            "0000047950",
            "0000048645",
            "0000049056",
            "0000049387",
            "0000049427",
            "0000049952",
            "0000050306",
            "0000050948",
            "0000051042",
            "0000051300",
            "0000051440",
            "0000051899",
            "0000052733",
            "0000052910",
            "0000054418",
            "0000054811",
            "0000055396",
            "0000055912",
            "0000056031",
            "0000056440",
            "0000056561",
            "0000056738",
            "0000056964",
            "0000057728",
            "0000057827",
            "0000058058",
            "0000058719",
            "0000058915",
            "0000059084",
            "0000059307",
            "0000059492",
            "0000059625",
            "0000060409",
            "0000060730",
            "0000061298",
            "0000062574",
            "0000062594",
            "0000063527",
            "0000063796",
            "0000064238",
            "0000064511",
            "0000064518",
            "0000065325",
            "0000065348",
            "0000066104",
            "0000066285",
            "0000066791",
            "0000067092",
            "0000067459",
            "0000067663",
            "0000067912",
            "0000068470",
            "0000069315",
            "0000069432",
            "0000069600",
            "0000069983",
            "0000070087",
            "0000070348",
            "0000070356",
            "0000070790",
            "0000070851",
            "0000072093",
            "0000072586",
            "0000072790",
            "0000073983",
            "0000075450",
            "0000075508",
            "0000075683",
            "0000075953",
            "0000076661",
            "0000076693",
            "0000077431",
            "0000077664",
            "0000078704",
            "0000079235",
            "0000079715",
            "0000079827",
            "0000079849",
            "0000080230",
            "0000080451",
            "0000081582",
            "0000081968",
            "0000082137",
            "0000082312",
            "0000082699",
            "0000083121",
            "0000084500",
            "0000084678",
            "0000085112",
            "0000085139",
            "0000086641",
            "0000087281",
            "0000087670",
            "0000088012",
            "0000089881",
            "0000093623",
            "0000093691",
            "0000094881",
            "0000095097",
            "0000095342",
            "0000096722",
            "0000097316",
            "0000097716",
            "0000097998",
            "0000099256",
            "0000100551",
            "0000100679",
            "0000100887",
            "0000100887",
            "0000103624",
            "0000104717",
            "0000104893",
            "0000105443",
            "0000105622",
            "0000106150",
            "0000106213",
            "0000106403",
            "0000106418",
            "0000106766",
            "0000107392",
            "0000107547",
            "0000107922",
            "0000108417",
            "0000108580",
            "0000109444",
            "0000109624",
            "0000109815",
            "0000111726",
            "0000114136",
            "0000114383",
            "0000115362",
            "0000116560",
            "0000119699",
            "0000120619",
            "0000121087",
            "0000121606",
            "0000122489",
            "0000124187",
            "0000124925",
            "0000127140",
            "0000130020",
            "0000130672",
            "0000132241",
            "0000133116",
            "0000135878",
            "0000136430",
            "0000139719",
            "0000141317",
            "0000144209",
            "0000144370",
            "0000144813",
            "0000144861",
            "0000146925",
            "0000148006",
            "0000151326",
            "0000154178",
            "0000161895",
            "0000162581",
            "0000165153",
            "0000166294",
            "0000167073",
            "0000171101",
            "0000171488",
            "0000171630",
            "0000173377",
            "0000179749",
            "0000183992",
            "0000186112",
            "0000187168",
            "0000195933",
            "0000201647",
            "0000206684",
            "0000207124",
            "0000210810",
            "0000212092",
            "0000212144",
            "0000216521",
            "0000217265",
            "0000219832",
            "0000221256",
            "0000222666",
            "0000222843",
            "0000223325",
            "0000224997",
            "0000231611",
            "0000233164",
            "0000235550",
            "0000245260",
            "0000245701",
            "0000245948",
            "0000246335",
            "0000271562",
            "0000278401",
            "0000284830",
            "0000285139",
            "0000287031",
            "0000288091",
            "0000288470",
            "0000288816",
            "0000291115",
            "0000291803",
            "0000292313",
            "0000293205",
            "0000293968",
            "0000294345",
            "0000294679",
            "0000294799",
            "0000295398",
            "0000295452",
            "0000295719",
            "0000295769",
            "0000295898",
            "0000296096",
            "0000296158",
            "0000300196",
            "0000301970",
            "0000302817",
            "0000303109",
            "0000305180",
            "0000308183",
            "0000309337",
            "0000311546",
            "0000313140",
            "0000313335",
            "0000319537",
            "0000319968",
            "0000320810",
            "0000323946",
            "0000325752",
            "0000326587",
            "0000329573",
            "0000333979",
            "0000334972",
            "0000346063",
            "0000352848",
            "0000360701",
            "0000362603",
            "0000374289",
            "0000376721",
            "0000377163",
            "0000379574",
            "0000383595",
            "0000384496",
            "0000393247",
            "0000406958",
            "0000438391",
            "0000445684",
            "0000466256",
            "0000478929",
            "0000489456",
            "0000491363",
            "0000590980",
            "0000610301",
            "0000616517",
            "0000636771",
            "0000673893",
            "0000684366",
            "0000684374",
            "0000709363",
            "0000717327",
            "0000759991",
            "0000760312",
        ],
    )

    # SKARB PAŃSTWA REPREZENTOWANY PRZEZ AGENCJĘ MIENIA WOJSKOWEGO
    self.register_partials(
        "AMW",
        data=[
            "0000392868",
            "0000140528",
            "0000394569",
            "0000003772",
            "0000184990",
        ],
    )

    self.register_partials(
        "UZDROWISKA",
        data=[
            "0000444064",
        ],
    )

    # TODO What is a good source of them?
    # Dumped some manually from https://bip.warszawa.pl/jednostki-organizacyjne
    # https://docs.google.com/spreadsheets/d/14SM3cuO0gZ897T2mT40Pm4mUqXtY5JCvaemHMvs9AcQ
    self.register_partials(
        "WARSZAWA",
        data=[
            "0000019230",
            "0000030682",
            "0000036568",
            "0000050531",
            "0000052192",
            "0000085927",
            "0000096436",
            "0000114280",
            "0000124188",
            "0000145910",
            "0000146121",
            "0000146122",
            "0000146125",
            "0000146138",
            "0000146143",
            "0000171197",
            "0000173077",
            "0000206762",
            "0000253038",
            "0000278968",
            "0000368174",
            "0000380895",
            "0000445779",
            "0000456064",
            "0000468274",
            "0000478458",
            "0000582513",
            "0000678693",
            "0001004272",
            "0001009228",
        ],
    )

    # https://docs.google.com/spreadsheets/d/1ma8_TuPoALo_SI3glb1v6SoXgeLREZACF2Rxj5zbEUQ
    self.register_partials(
        "MALOPOLSKIE",
        data=[
            "0000006301",
            "0000008482",
            "0000008522",
            "0000012355",
            "0000022237",
            "0000025692",
            "0000034649",
            "0000040815",
            "0000040960",
            "0000042901",
            "0000056473",
            "0000056738",
            "0000057956",
            "0000058058",
            "0000058452",
            "0000061103",
            "0000064452",
            "0000076369",
            "0000078915",
            "0000080611",
            "0000083949",
            "0000085822",
            "0000094654",
            "0000109022",
            "0000111672",
            "0000146404",
            "0000147915",
            "0000163429",
            "0000166199",
            "0000189262",
            "0000220884",
            "0000232646",
            "0000251136",
            "0000450920",
            "0000451215",
            "0000461460",
            "0000477546",
            "0000546817",
            "0000609970",
            "0000681221",
            "0000779952",
            "0000836342",
            "0000947256",
            "0001090812",
        ],
    )

    self.register_partials(
        "LUBELSKIE",
        data=[
            "0000013941",
            "0000017728",
            "0000025601",
            "0000045743",
            "0000047164",
            "0000047813",
            "0000047934",
            "0000049465",
            "0000054479",
            "0000054519",
            "0000062896",
            "0000064045",
            "0000092480",
            "0000123412",
            "0000147068",
            "0000167924",
            "0000173449",
            "0000182220",
            "0000218698",
            "0000219506",
            "0000228715",
            "0000302534",
            "0000306605",
            "0000311899",
            "0000335852",
            "0000359854",
            "0000390895",
            "0000492350",
            "0000911384",
            "0000929422",
            "0000978580",
            "0001183960",
        ],
    )

    # https://docs.google.com/spreadsheets/d/1PRydm5XqJ7GemayyyrHtk2KD1LedOr8eDegS3iatrUg
    self.register_partials(
        "LODZKIE",
        data=[
            "0000004385",
            "0000005790",
            "0000006159",
            "0000014060",
            "0000014128",
            "0000015840",
            "0000018267",
            "0000024375",
            "0000033577",
            "0000039349",
            "0000040399",
            "0000041704",
            "0000042894",
            "0000044561",
            "0000045146",
            "0000045812",
            "0000046134",
            "0000053903",
            "0000057719",
            "0000059117",
            "0000064144",
            "0000069123",
            "0000076530",
            "0000088653",
            "0000095675",
            "0000097473",
            "0000099131",
            "0000099467",
            "0000104622",
            "0000105360",
            "0000109360",
            "0000110721",
            "0000110800",
            "0000113970",
            "0000119214",
            "0000120649",
            "0000125241",
            "0000134822",
            "0000137016",
            "0000139233",
            "0000141164",
            "0000146209",
            "0000151758",
            "0000153424",
            "0000153484",
            "0000154419",
            "0000158662",
            "0000161263",
            "0000166504",
            "0000176818",
            "0000180460",
            "0000187053",
            "0000193640",
            "0000196068",
            "0000196146",
            "0000197037",
            "0000199118",
            "0000199407",
            "0000211302",
            "0000218863",
            "0000219109",
            "0000239613",
            "0000246313",
            "0000252860",
            "0000259389",
            "0000288329",
            "0000306559",
            "0000312959",
            "0000325518",
            "0000330633",
            "0000331683",
            "0000343051",
            "0000343051",
            "0000343147",
            "0000348625",
            "0000353169",
            "0000382085",
            "0000388926",
            "0000413492",
            "0000414571",
            "0000474757",
            "0000491324",
            "0000511578",
            "0000522865",
            "0000599544",
            "0000624225",
            "0000627276",
            "0000719806",
            "0000752309",
            "0000801423",
            "0000995845",
            "0001020280",
        ],
    )

    # https://bip.um.wroc.pl/artykul/160/2895/spolki-gminy-wroclaw
    self.register_partials(
        "WROCLAW",
        data=[
            "0000004202",
            "0000027173",
            "0000051000",
            "0000070008",
            "0000086071",
            "0000117724",
            "0000222251",
            "0000242837",
            "0000248319",
            "0000285920",
            "0000291108",
            "0000297354",
            "0000297448",
            "0000350789",
            "0000391028",
            "0000426169",
            "0000953679",
        ],
    )

    self.register_partials(
        "KONIN",
        data=[
            "0000105179",
        ],
    )

    self.register_partials(
        "LESZNO",
        data=[
            "0000012980",
            "0000016985",
            "0000080126",
            "0000628618",
            "0000637255",
            "0000770243",
            "0000770481",
        ],
    )

    for wojewodztwo, krss in WOJEWODZTWA_SPOLKI.items():
        self.register_partials(f"WOJEWODZTWO_{wojewodztwo}", data=list(krss))


#: The companies each samorząd województwa lists itself as holding shares in,
#: from its own BIP, read on 2026-09-28 with every KRS number checked against
#: api-krs. Seeded because the register says so for only 135 of these 188:
#: it names an S.A.'s shareholder only when there is one, and a stake under 10%
#: in a spółka z o.o. not at all, so `CompaniesPublicByRegister` cannot find
#: Pomorska Kolej Metropolitalna (94.17% Pomorskie), Port Lotniczy Bydgoszcz
#: or Górnośląskie Przedsiębiorstwo Wodociągów. 29 had no connections bought
#: when this was written, eleven of them regional loan, guarantee and
#: development funds - the kind Pomorski Fundusz Pożyczkowy is, and the
#: public-service catalogue does not list.
#:
#: Minority stakes are kept: a seed is a company worth crawling, not one called
#: public, and `CompaniesKRS` still decides that from the odpis. The lists go
#: stale - companies are founded, merged and sold - so each carries its source.
WOJEWODZTWA_SPOLKI: dict[str, list[str]] = {
    # https://bip.dolnyslask.pl/a,96056,udzialy-wojewodztwa-dolnoslaskiego-w-spolkach-prawa-handlowego.html
    # (the list of 2026-08-03)
    "DOLNOSLASKIE": [
        "0000055025",  # AGENCJA ROZWOJU REGIONALNEGO "AGROREG" S.A. W NOWEJ RUDZIE
        "0000055657",  # WROCŁAWSKA AGENCJA ROZWOJU REGIONALNEGO S.A.
        "0000067163",  # UZDROWISKO LĄDEK - DŁUGOPOLE S.A.
        "0000073772",  # KARKONOSKA AGENCJA ROZWOJU REGIONALNEGO S.A.
        "0000073983",  # AGENCJA ROZWOJU REGIONALNEGO "ARLEG" S.A.
        "0000086071",  # "PORT LOTNICZY WROCŁAW" S.A.
        "0000099043",  # DOLNOŚLĄSKI FUNDUSZ GOSPODARCZY SP. Z O.O.
        "0000104893",  # WYTWÓRNIA SPRZĘTU KOMUNIKACYJNEGO "PZL-KROSNO" S.A.
        "0000110745",  # UZDROWISKO SZCZAWNO-JEDLINA S.A.
        "0000128228",  # SANATORIA DOLNOŚLĄSKIE SP. Z O.O.
        "0000143957",  # DOLNOŚLĄSKIE CENTRUM REHABILITACJI I ORTOPEDII SP. Z O.O.
        "0000213275",  # DOLNOŚLĄSKA AGENCJA WSPÓŁPRACY GOSPODARCZEJ SP. Z O.O.
        "0000242837",  # DOLNOŚLĄSKIE CENTRUM MEDYCZNE DOLMED S.A.
        "0000298575",  # KOLEJE DOLNOŚLĄSKIE S.A.
        "0000319739",  # DOLNOŚLĄSKI PARK INNOWACJI I NAUKI S.A.
        "0000348483",  # "DOLNOŚLĄSKIE CENTRUM ZDROWIA PSYCHICZNEGO" SP. Z O.O.
        "0000353252",  # INWESTYCJE DOLNOŚLĄSKIE SP. Z O.O.
        "0000378062",  # STAWY MILICKIE S.A.
        "0000415829",  # DOLNOŚLĄSKI FUNDUSZ ROZWOJU SP. Z O.O.
        "0000929422",  # POLREGIO S.A.
    ],
    # https://bip.kujawsko-pomorskie.pl/4437/spolki-z-udzialem-wojewodztwa.html
    "KUJAWSKO_POMORSKIE": [
        "0000033744",  # POMORSKA SPECJALNA STREFA EKONOMICZNA SP. Z O.O.
        "0000062945",  # UZDROWISKO CIECHOCINEK S.A.
        "0000066071",  # TORUŃSKA AGENCJA ROZWOJU REGIONALNEGO S.A.
        "0000074794",  # ZAKŁAD SPRZĘTU ORTOPEDYCZNEGO I REHABILITACYJNEGO SP. Z O.O.
        "0000121056",  # PORT LOTNICZY BYDGOSZCZ S.A.
        "0000147815",  # KUJAWSKO-POMORSKI FUNDUSZ PORĘCZEŃ KREDYTOWYCH SP. Z O.O.
        "0000155903",  # KUJAWSKO-POMORSKIE CENTRUM KOMPETENCJI CYFROWYCH SP. Z O.O.
        "0000225897",  # KUJAWSKO-POMORSKI FUNDUSZ POŻYCZKOWY SP. Z O.O.
        "0000331628",  # KUJAWSKO-POMORSKIE INWESTYCJE MEDYCZNE SP. Z O.O.
        "0000370591",  # REGIONALNY OŚRODEK ZRÓWNOWAŻONEGO ROZWOJU SP. Z O.O.
        "0000417604",  # KUJAWSKO-POMORSKI TRANSPORT SAMOCHODOWY S.A.
        "0000671974",  # KUJAWSKO-POMORSKI FUNDUSZ ROZWOJU SP. Z O.O.
        "0000771343",  # KUJAWSKO-POMORSKIE INWESTYCJE REGIONALNE SP. Z O.O.
        "0000929422",  # POLREGIO S.A.
        "0000930917",  # KUJAWSKO-POMORSKIE CENTRUM NAUKOWO-TECHNOLOGICZNE IM. PROF....
    ],
    # https://www.lodzkie.pl/urzad/spolki-wojewodztwa
    "LODZKIE": [
        "0000057719",  # "PORT LOTNICZY ŁÓDŹ IM. WŁADYSŁAWA REYMONTA" SP. Z O.O.
        "0000059880",  # ŁÓDZKA AGENCJA ROZWOJU REGIONALNEGO S.A.
        "0000187053",  # "BIONANOPARK" SP. Z O.O.
        "0000286937",  # "BIPROWŁÓK" SP. Z O.O.
        "0000359408",  # "ŁÓDZKA KOLEJ AGLOMERACYJNA" SP. Z O.O.
        "0000404953",  # WYTWÓRNIA FILMÓW OŚWIATOWYCH SP. Z O.O.
        "0000507870",  # INWESTYCJE MEDYCZNE ŁÓDZKIEGO SP. Z O.O.
        "0000832178",  # REGIONALNY FUNDUSZ ROZWOJU WOJEWÓDZTWA ŁÓDZKIEGO SP. Z O.O.
        "0000929422",  # POLREGIO S.A.
    ],
    # https://umwl.bip.lubelskie.pl/index.php?id=531
    # (as of 2025-12-31, plus Lubelskie Koleje, registered 2026-05-29)
    "LUBELSKIE": [
        "0000047934",  # "LUBELSKI RYNEK HURTOWY" S.A.
        "0000061116",  # TARGI LUBLIN S.A.
        "0000092480",  # PORT LOTNICZY LUBLIN S.A.
        "0000173449",  # "CENTRUM INNOWACJI I TRANSFERU TECHNOLOGII LUBELSKIEGO PARK...
        "0000228715",  # LUBELSKI PARK NAUKOWO -TECHNOLOGICZNY S.A.
        "0000302534",  # PRZEDSIĘBIORSTWO KOMUNIKACJI SAMOCHODOWEJ W MIĘDZYRZECU POD...
        "0000306605",  # LUBELSKIE DWORCE S.A.
        "0000335852",  # PRZEDSIĘBIORSTWO KOMUNIKACJI SAMOCHODOWEJ W BIŁGORAJU SP. Z...
        "0000911384",  # LUBELSKI REGIONALNY FUNDUSZ ROZWOJU SP. Z O.O.
        "0000929422",  # POLREGIO S.A.
        "0001210037",  # LUBELSKIE CENTRUM NIERUCHOMOŚCI SP. Z O.O.
        "0001243843",  # LUBELSKIE KOLEJE SP. Z O.O.
    ],
    # https://bip.lubuskie.pl/system/pobierz.php?plik=wykaz_spolek_BIP_15.09.2026.pdf&id=c7919ffef9aa469f773ca06c06c14292
    # (as of 2026-09-15)
    "LUBUSKIE": [
        "0000026425",  # "AGENCJA ROZWOJU REGIONALNEGO" S.A.
        "0000086641",  # "ZIELONOGÓRSKI RYNEK ROLNO-TOWAROWY" S.A.
        "0000127519",  # "LUBUSKI FUNDUSZ PORĘCZEŃ KREDYTOWYCH" SP. Z O.O.
        "0000358240",  # LOTNISKO ZIELONA GÓRA/BABIMOST SP. Z O.O.
        "0000364723",  # LUBUSKI PARK PRZEMYSŁOWO-TECHNOLOGICZNY SP. Z O.O.
        "0000365415",  # LUBUSKI SZPITAL SPECJALISTYCZNY PULMONOLOGICZNO-KARDIOLOGIC...
        "0000476259",  # WIELOSPECJALISTYCZNY SZPITAL WOJEWÓDZKI W GORZOWIE WLKP. SP...
        "0000590170",  # LUBUSKIE CENTRUM ORTOPEDII IM. DR. LECHA WIERUSZA W ŚWIEBOD...
        "0000596211",  # SZPITAL UNIWERSYTECKI IMIENIA KAROLA MARCINKOWSKIEGO W ZIEL...
        "0000929422",  # POLREGIO S.A.
        "0001064628",  # PARK TECHNOLOGII KOSMICZNYCH - BADAŃ, ROZWOJU I INNOWACJI S...
        "0001146081",  # LUBUSKIE CENTRUM CYFRYZACJI GO CLOUD SP. Z O.O.
        "0001227691",  # LUBUSKI TRANSPORT PUBLICZNY SP. Z O.O.
    ],
    # https://bip.malopolska.pl/umwm,a,121539,mienie-wojewodztwa-malopolskiego.html
    # (the property report as of 2025-12-31)
    "MALOPOLSKIE": [
        "0000008522",  # MIĘDZYNARODOWY PORT LOTNICZY IM. JANA PAWŁA II KRAKÓW-BALIC...
        "0000033198",  # MAŁOPOLSKA AGENCJA ROZWOJU REGIONALNEGO S.A.
        "0000044181",  # TARNOWSKA AGENCJA ROZWOJU REGIONALNEGO S.A.
        "0000058058",  # KRAKOWSKI PARK TECHNOLOGICZNY-SP. Z O.O.
        "0000085864",  # MAŁOPOLSKIE DWORCE AUTOBUSOWE S.A.
        "0000170122",  # MAŁOPOLSKIE BIURO GEODEZJI I TERENÓW ROLNYCH W TARNOWIE SP....
        "0000195528",  # APOLLO FILM SP. Z O.O.
        "0000220884",  # MAŁOPOLSKI FUNDUSZ PORĘCZEŃ KREDYTOWYCH SP. Z O.O. W LIKWID...
        "0000242954",  # MAŁOPOLSKIE PARKI ZDROWIA SP. Z O.O.
        "0000300761",  # PUHIT KRAKÓW SP. Z O.O.
        "0000304258",  # MAŁOPOLSKA KOLUMNA TRANSPORTU SANITARNEGO SP. Z O.O.
        "0000352784",  # SZPITAL SPECJALISTYCZNY IM. LUDWIKA RYDYGIERA W KRAKOWIE SP...
        "0000367964",  # MAŁOPOLSKI REGIONALNY FUNDUSZ PORĘCZENIOWY SP. Z O.O.
        "0000500799",  # "KOLEJE MAŁOPOLSKIE" SP. Z O.O.
        "0000546817",  # KRAKÓW NOWA HUTA PRZYSZŁOŚCI S.A.
        "0000709209",  # MAŁOPOLSKI FUNDUSZ ROZWOJU SP. Z O.O.
        "0000929422",  # POLREGIO S.A.
        "0000947256",  # IGRZYSKA EUROPEJSKIE 2023 SP. Z O.O. W LIKWIDACJI
    ],
    # https://mazovia.pl/survey/register/list/id.20
    "MAZOWIECKIE": [
        "0000116702",  # WARSZAWSKA KOLEJ DOJAZDOWA SP. Z O.O.
        "0000171197",  # MAZOWIECKI FUNDUSZ PORĘCZEŃ SP. Z O.O.
        "0000184990",  # "MAZOWIECKI PORT LOTNICZY WARSZAWA-MODLIN SP. Z O.O."
        "0000206994",  # CENTRUM ADMINISTRACYJNE MAZOVIA SP. Z O.O. W LIKWIDACJI
        "0000222735",  # "KOLEJE MAZOWIECKIE - KM" SP. Z O.O.
        "0000236457",  # INSTYTUCJA FILMOWA "MAX-FILM" S.A.
        "0000249823",  # AGENCJA ROZWOJU MAZOWSZA S.A.
        "0000328664",  # "MAZOWIECKA AGENCJA ENERGETYCZNA" SP. Z O.O.
        "0000336164",  # MAZOWIECKI SZPITAL BRÓDNOWSKI SP. Z O.O.
        "0000336643",  # MAZOWIECKIE CENTRUM NEUROPSYCHIATRII SP. Z O.O.
        "0000336825",  # MAZOWIECKI SZPITAL WOJEWÓDZKI IM. ŚW. JANA PAWŁA II W SIEDL...
        "0000336826",  # SZPITAL MAZOWIECKI W GARWOLINIE SP. Z O.O.
        "0000337011",  # MAZOWIECKIE CENTRUM REHABILITACJI "STOCER" SP. Z O.O.
        "0000338846",  # MAZOWIECKIE CENTRUM STOMATOLOGII SP. Z O.O.
        "0000349207",  # "MAZOWIECKI SZPITAL WOJEWÓDZKI DREWNICA" SP. Z O.O.
        "0000490819",  # MAZOWIECKI SZPITAL SPECJALISTYCZNY SP. Z O.O.
        "0000929422",  # POLREGIO S.A.
    ],
    # https://bip.opolskie.pl/category/spolki-samorzadowe/
    "OPOLSKIE": [
        "0000059084",  # WAŁBRZYSKA SPECJALNA STREFA EKONOMICZNA "INVEST-PARK" SP. Z...
        "0000477870",  # MOSZNA ZAMEK SP. Z O.O.
        "0000490720",  # CENTRUM TERAPII NERWIC W MOSZNEJ SP. Z O.O.
        "0000514922",  # STOBRAWSKIE CENTRUM MEDYCZNE SP. Z O.O.
        "0000592388",  # SZPITAL WOJEWÓDZKI W OPOLU SP. Z O.O.
        "0000625798",  # OPOLSKIE CENTRUM REHABILITACJI W KORFANTOWIE SP. Z O.O.
        "0000667942",  # OPOLSKI REGIONALNY FUNDUSZ ROZWOJU SP. Z O.O.
        "0000929422",  # POLREGIO S.A.
    ],
    # https://bip.podkarpackie.pl/samorzad/spolki
    # (the list of 2026-08-25)
    "PODKARPACKIE": [
        "0000004324",  # HUTA STALOWA WOLA S.A.
        "0000008207",  # RZESZOWSKA AGENCJA ROZWOJU REGIONALNEGO S.A.
        "0000022693",  # PODKARPACKIE CENTRUM HURTOWE AGROHURT S.A.
        "0000044261",  # ZAKŁADY METALOWE "DEZAMET" S.A.
        "0000072889",  # TARNOBRZESKA AGENCJA ROZWOJU REGIONALNEGO S.A.
        "0000088952",  # "UZDROWISKO HORYNIEC" SP. Z O.O.
        "0000098424",  # UZDROWISKO RYMANÓW S.A.
        "0000296055",  # PORT LOTNICZY RZESZÓW-JASIONKA IM. RODZINY ULMÓW SP. Z O.O.
        "0000677127",  # PODKARPACKI FUNDUSZ ROZWOJU SP. Z O.O.
        "0000710883",  # PODKARPACKIE CENTRUM INNOWACJI SP. Z O.O.
        "0000715504",  # WDM SP. Z O.O.
        "0000929422",  # POLREGIO S.A.
    ],
    # https://bip.podlaskie.eu/wojewodztwo/jednostki_spolki/spolki_prawa_handlowego/
    "PODLASKIE": [
        "0000051749",  # AGENCJA ROZWOJU REGIONALNEGO "ARES" S.A. W SUWAŁKACH
        "0000061677",  # AGENCJA ROZWOJU REGIONALNEGO S.A.
        "0000222492",  # PODLASKI FUNDUSZ ROZWOJU SP. Z O.O.
        "0000246383",  # PODLASKA KOMUNIKACJA SAMOCHODOWA NOVA S.A.
        "0000367645",  # WODOCIĄGI PODLASKIE SP. Z O.O.
        "0000542436",  # WOSIR SZELMENT SP. Z O.O.
        "0000929422",  # POLREGIO S.A.
        "0001068956",  # PODLASKI FUNDUSZ EKOSYSTEM DOLINA ROLNICZA 4.0 SP. Z O.O.
    ],
    # https://bip.pomorskie.eu/a,54179,mienie-wojewodztwa-pomorskiego.html
    # (as of 2025-12-31, hospitals as of 2026-07)
    "POMORSKIE": [
        "0000004441",  # AGENCJA ROZWOJU POMORZA S.A.
        "0000033744",  # POMORSKA SPECJALNA STREFA EKONOMICZNA SP. Z O.O.
        "0000038362",  # MIĘDZYNARODOWE TARGI GDAŃSKIE S.A.
        "0000052733",  # POMORSKA AGENCJA ROZWOJU REGIONALNEGO S.A.
        "0000075422",  # PORT LOTNICZY GDAŃSK SP. Z O.O.
        "0000076705",  # PKP SZYBKA KOLEJ MIEJSKA W TRÓJMIEŚCIE SP. Z O.O.
        "0000103127",  # POMORSKI REGIONALNY FUNDUSZ PORĘCZEŃ KREDYTOWYCH SP. Z O.O.
        "0000225512",  # POMORSKI FUNDUSZ POŻYCZKOWY SP. Z O.O.
        "0000264374",  # POMORSKI FUNDUSZ ROZWOJU SP. Z O.O.
        "0000311943",  # INNOBALTICA SP. Z O.O.
        "0000365210",  # POMORSKA KOLEJ METROPOLITALNA S.A.
        "0000432908",  # SZPITAL SPECJALISTYCZNY W PRABUTACH SP. Z O.O.
        "0000434843",  # SZPITAL DZIECIĘCY POLANKI IM. MACIEJA PŁAŻYŃSKIEGO W GDAŃSK...
        "0000469668",  # SZPITAL SPECJALISTYCZNY W KOŚCIERZYNIE SP. Z O.O.
        "0000478705",  # COPERNICUS PODMIOT LECZNICZY SP. Z O.O.
        "0000492201",  # SZPITALE POMORSKIE SP. Z O.O.
        "0000565090",  # WOJEWÓDZKI SZPITAL SPECJALISTYCZNY IM. JANUSZA KORCZAKA W S...
        "0000684944",  # POMORSKIE CENTRUM REUMATOLOGICZNE IM. DR JADWIGI TITZ-KOSKO...
        "0000929422",  # POLREGIO S.A.
    ],
    # https://bip.slaskie.pl/wojewodztwo/jednostki_org_i_spolki_z_udzialem_wojewodztwa/spolki_z_udzialem_wojewodztwa/
    "SLASKIE": [
        "0000023650",  # GÓRNOŚLĄSKIE TOWARZYSTWO LOTNICZE S.A.
        "0000042922",  # FUNDUSZ GÓRNOŚLĄSKI S.A.
        "0000046440",  # AGENCJA ROZWOJU REGIONALNEGO S.A.
        "0000067503",  # HUTA ŁAZISKA S.A.
        "0000073413",  # RUDZKA AGENCJA ROZWOJU "INWESTOR" SP. Z O.O.
        "0000169777",  # PARK ŚLĄSKI IM. GEN. JERZEGO ZIĘTKA S.A.
        "0000247533",  # GÓRNOŚLĄSKIE PRZEDSIĘBIORSTWO WODOCIĄGÓW S.A.
        "0000357114",  # KOLEJE ŚLĄSKIE SP. Z O.O.
        "0000444064",  # ŚLĄSKIE CENTRUM REHABILITACYJNO - UZDROWISKOWE IM. DR ADAMA...
        "0000477883",  # STADION ŚLĄSKI SP. Z O.O. W LIKWIDACJI
        "0000492008",  # SZPITAL CHORÓB PŁUC W SIEWIERZU SP. Z O.O.
        "0000527630",  # ŚLĄSKIE CENTRUM REUMATOLOGII IM. GEN. JERZEGO ZIĘTKA W USTR...
        "0000527775",  # UZDROWISKO GOCZAŁKOWICE-ZDRÓJ SP. Z O.O.
        "0000532342",  # CENTRUM ZDROWIA DZIECKA I RODZINY IM. JANA PAWŁA II W SOSNO...
        "0000566979",  # OŚRODEK LECZNICZO-REHABILITACYJNY "PAŁAC KAMIENIEC" SP. Z O.O.
        "0000568080",  # SZPITAL SPECJALISTYCZNY W ZABRZU SP. Z O.O.
        "0000824122",  # ŚLĄSKI FUNDUSZ ROZWOJU SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚĆIĄ
        "0000929422",  # POLREGIO S.A.
    ],
    # https://bip.sejmik.kielce.pl/667-spolki-prawa-handlowego/4709-spolki-prawa-handlowego-w-ktorych-wojewodztwo-swietokrzyskie-posiada-pakiet-udzialow-akcji.html
    # (the list of 2026-01-07)
    "SWIETOKRZYSKIE": [
        "0000014800",  # HUTA OSTROWIEC S.A. W UPADŁOŚCI
        "0000023144",  # INWESTSTAR S.A.
        "0000039695",  # ŚWIĘTOKRZYSKA AGENCJA ROZWOJU REGIONU S.A.
        "0000055824",  # "UZDROWISKO BUSKO-ZDRÓJ" S.A.
        "0000080176",  # ŚWIĘTOKRZYSKIE CENTRUM INNOWACJI I TRANSFERU TECHNOLOGII SP...
        "0000360966",  # ŚWIĘTOKRZYSKI FUNDUSZ PORĘCZENIOWY SP. Z O.O.
        "0000362947",  # ŚWIĘTOKRZYSKI FUNDUSZ ROZWOJU SP. Z O.O.
        "0000929422",  # POLREGIO S.A.
    ],
    # https://bip.warmia.mazury.pl/kategoria/154/spolki-z-udzialem-wojewodztwa.html
    "WARMINSKO_MAZURSKIE": [
        "0000014479",  # WARMIŃSKO-MAZURSKA AGENCJA ROZWOJU REGIONALNEGO S.A. W OLSZ...
        "0000137185",  # PORT LOTNICZY "MAZURY" SP. Z O.O.
        "0000217603",  # WARMIŃSKO-MAZURSKI FUNDUSZ "PORĘCZENIA KREDYTOWE" SP. Z O.O.
        "0000399439",  # WARMIA I MAZURY SP. Z O.O.
        "0000929422",  # POLREGIO S.A.
    ],
    # https://bip.umww.pl/7---k_191---k_spolki
    "WIELKOPOLSKIE": [
        "0000003431",  # PORT LOTNICZY POZNAŃ-ŁAWICA SP. Z O.O.
        "0000053695",  # AGENCJA ROZWOJU REGIONALNEGO S.A. W KONINIE
        "0000059084",  # WAŁBRZYSKA SPECJALNA STREFA EKONOMICZNA "INVEST-PARK" SP. Z...
        "0000094064",  # FUNDUSZ ROZWOJU I PROMOCJI WOJEWÓDZTWA WIELKOPOLSKIEGO S.A.
        "0000174198",  # WIELKOPOLSKA AGENCJA ROZWOJU PRZEDSIĘBIORCZOŚCI SP. Z O.O.
        "0000202703",  # MIĘDZYNARODOWE TARGI POZNAŃSKIE SP. Z O.O.
        "0000343277",  # WIELKOPOLSKA SIEĆ SZEROKOPASMOWA S.A.
        "0000349125",  # KOLEJE WIELKOPOLSKIE SP. Z O.O.
        "0000385647",  # WIELKOPOLSKIE INWESTYCJE SAMORZĄDOWE SP. Z O.O.
        "0000496614",  # WIELKOPOLSKIE CENTRUM RATOWNICTWA MEDYCZNEGO SP. Z O.O.
        "0000504795",  # WOJEWÓDZKI ZAKŁAD OPIEKI PSYCHIATRYCZNEJ SP. Z O.O.
        "0000530819",  # OŚRODEK PROFILAKTYKI I EPIDEMIOLOGII NOWOTWORÓW IM. ALINY P...
        "0000645228",  # WIELKOPOLSKI FUNDUSZ ROZWOJU SP. Z O.O.
        "0000929422",  # POLREGIO S.A.
    ],
    # https://www.bip.wzp.pl/artykul/wykaz-spolek-z-udzialem-wojewodztwa-zachodniopomorskiego-0
    # (the list of 2026-07-21)
    "ZACHODNIOPOMORSKIE": [
        "0000038385",  # PORT LOTNICZY SZCZECIN-GOLENIÓW SP. Z O.O.
        "0000043530",  # ZACHODNIOPOMORSKA AGENCJA ROZWOJU REGIONALNEGO S.A.
        "0000045345",  # KOSZALIŃSKA AGENCJA ROZWOJU REGIONALNEGO S.A.
        "0000048198",  # "UZDROWISKO KOŁOBRZEG" S.A.
        "0000075180",  # "UZDROWISKO ŚWINOUJŚCIE" S.A.
        "0000118513",  # "WODOCIĄGI ZACHODNIOPOMORSKIE" SP. Z O.O.
        "0000126048",  # "FUNDUSZ POMERANIA" SP. Z O.O.
        "0000929422",  # POLREGIO S.A.
        "0001237293",  # SZPITALE ZACHODNIOPOMORSKIE SP. Z O.O.
    ],
}
