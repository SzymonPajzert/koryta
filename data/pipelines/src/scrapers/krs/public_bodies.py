"""The public owners that are neither a government nor a company with a KRS number.

Unions of gminas, the metropolis, state agencies, funds and banks, and state
research institutes own companies under their own names. `JstIndex` places
only gminas, powiaty, województwa and the Treasury, and the parent test follows
only KRS numbers, so nothing else in the register says these owners are public.
They are named here, for both readers of an owner's name: `CompaniesKRS`, which
decides what the site marks public, and the register door, `public_owners`.

Deliberately a closed list: a prefix like "AGENCJA" or "INSTYTUT" is as often
an advertising agency as a state one. The one opening in it is
`PUBLIC_BODY_DESIGNATIONS`, two designations only a state research institute
or one of the academy's may carry, read anywhere in a name.
"""

from scrapers.map.jst import normalise

#: Public legal persons that own companies without a KRS number of their own,
#: as the start of their normalised name. Found by reading every owner in a
#: 1,750-entry sample of the register that was neither a person, a company nor
#: a government `JstIndex` places - KOWR was the one public name among 137 -
#: plus the bodies `names_an_owner` already names as the ones REGON has to
#: answer for.
PUBLIC_BODY_PREFIXES = (
    # Unions of local governments, which hold utilities for their members.
    "ZWIAZEK GMIN",
    "ZWIAZEK MIEDZYGMINNY",
    "MIEDZYGMINNY ZWIAZEK",
    "ZWIAZEK POWIATOW",
    "ZWIAZEK POWIATOWO",
    "ZWIAZEK KOMUNALNY",
    "KOMUNALNY ZWIAZEK",
    "ZWIAZEK KOMUNIKACYJNY",
    "GORNOSLASKO-ZAGLEBIOWSKA METROPOLIA",
    "GORNOSLASKO - ZAGLEBIOWSKA METROPOLIA",
    "METROPOLIA",
    # State agencies and funds.
    "KRAJOWY OSRODEK WSPARCIA ROLNICTWA",
    "AGENCJA NIERUCHOMOSCI ROLNYCH",
    "AGENCJA WLASNOSCI ROLNEJ SKARBU PANSTWA",
    "AGENCJA MIENIA WOJSKOWEGO",
    "WOJSKOWA AGENCJA MIESZKANIOWA",
    # The state's housing land bank, which sets up the SIM housing companies
    # with gminas. Where no gmina holds 10%, it is the only owner the register
    # names, as for SIM "KZN-Zachodni" (0000920074).
    "KRAJOWY ZASOB NIERUCHOMOSCI",
    "AGENCJA RESTRUKTURYZACJI I MODERNIZACJI ROLNICTWA",
    "PANSTWOWE GOSPODARSTWO LESNE",
    "LASY PANSTWOWE",
    "PANSTWOWE GOSPODARSTWO WODNE",
    "NARODOWY FUNDUSZ OCHRONY SRODOWISKA",
    "WOJEWODZKI FUNDUSZ OCHRONY SRODOWISKA",
    # The Treasury's restructuring fund. A closed-end fund is registered with
    # the court's fund register, not KRS, so its companies name it with no
    # number: it held ENERGOMONTAŻ-PÓŁNOC GDYNIA (0000017026) from 2013 to the
    # day the company was struck off in 2016 (odpis pełny, entries 34-46).
    "MARS FUNDUSZ INWESTYCYJNY ZAMKNIETY",
    # The bank guarantee fund, a state legal person set up by statute. Sole
    # shareholder of DRUGI BANK BFG (0000825574) until it was struck off.
    "BANKOWY FUNDUSZ GWARANCYJNY",
    # KGHM's closed-end fund, public through KGHM Polska Miedź, which holds its
    # certificates (Szymon, 2026-10-11). It was the last owner of STAROPOLANKA
    # (0000579249), from entry 20 until entry 31 struck it off in 2020. Named
    # rather than followed: no source here says who holds a fund's certificates,
    # and KGHM TFI, which manages it, is not in the crawl - nor does a manager
    # own what it manages. KGHM's funds I, III, IV and VI are past owners on file
    # too, but naming them would change no company today, and nobody has
    # decided them.
    "KGHM VII FUNDUSZ INWESTYCYJNY ZAMKNIETY",
    "BANK GOSPODARSTWA KRAJOWEGO",
    "NARODOWY BANK POLSKI",
    "ZAKLAD UBEZPIECZEN SPOLECZNYCH",
    "PANSTWOWY FUNDUSZ REHABILITACJI",
    "POLSKA AKADEMIA NAUK",
    "SIEC BADAWCZA LUKASIEWICZ",
    "NARODOWE CENTRUM BADAN I ROZWOJU",
    # Two state research institutes the odpisy pełne name as the last owners of
    # struck-off companies, which Szymon counted public on 2026-10-11: the
    # antibiotics institute in Warsaw, which held BIOTON (0000121065) with
    # Prokom until 2004, and the academy's space research centre, which held
    # SPACECASE (0000519583) until 2026. A research institute is in KRS,
    # but the seats keep no owner's number for the parent test to follow, and
    # the academy's institutes are not in KRS at all. CBK is also written
    # "CENTRUM BADAŃ KOSMICZNYCH PAN", which `PUBLIC_BODY_DESIGNATIONS` misses.
    "INSTYTUT BIOTECHNOLOGII I ANTYBIOTYKOW",
    "CENTRUM BADAN KOSMICZNYCH",
    # A state enterprise of the Łódź voivode's (0000057517, struck off in 2008),
    # which had 28.7% of CENTRUM PALI (0000025178) until 2006. The odpis prints
    # no number of it.
    "KUTNOWSKIE PRZEDSIEBIORSTWO BUDOWLANE",
)

#: Statutory designations, read anywhere in an owner's name. Only a state
#: research institute may call itself "państwowy instytut badawczy", and only
#: the academy's own institutes are "... Polskiej Akademii Nauk"; the institutes
#: in general are not taken, for the reason the module gives - "INSTYTUT
#: TURYSTYKI SPÓŁKA Z O.O." is an owner on file too. On 2026-10-11 every owner
#: name bearing either - in the odpisy pełne on file, the api-krs mirror and the
#: 2026-09-28 register sweep - is such an institute: the institutes of
#: zootechnics, plant breeding, environmental protection and natural fibres, the
#: oncology institute and NASK; and of the academy's, CBK, the polymer centre in
#: Zabrze, the agrophysics institute in Lublin and InLife in Olsztyn.
PUBLIC_BODY_DESIGNATIONS = (
    "PANSTWOWY INSTYTUT BADAWCZY",
    "POLSKIEJ AKADEMII NAUK",
)


#: The two bodies with a page of their own on koryta.pl, by the start of the
#: name they own companies under: a company they hold names the body and not the
#: Treasury (decision on 2026-12-23). Like the Treasury (`SKARB_PANSTWA`) they
#: have neither a KRS number nor a territory, and ride in `Owner.teryt` under
#: these names.
KOWR = "KOWR"
KZN = "KZN"
BODIES_WITH_A_PAGE = {
    "KRAJOWY OSRODEK WSPARCIA ROLNICTWA": KOWR,
    "KRAJOWY ZASOB NIERUCHOMOSCI": KZN,
}


def body_with_a_page(name: str) -> str | None:
    """`KOWR` or `KZN` where `name` is that body's, else None.

    Not where the register names the Treasury first, "SKARB PAŃSTWA, KTÓREGO
    PRAWA WYKONUJE KRAJOWY ZASÓB NIERUCHOMOŚCI": that owner is the Treasury,
    which those pages have shown since its relation was drawn.
    """
    text = normalise(name).strip(' "')
    for prefix, body in BODIES_WITH_A_PAGE.items():
        if text.startswith(prefix):
            return body
    return None


def public_body(name: str) -> bool:
    """Whether an owner's name is a public body's: a known prefix, or a designation."""
    text = normalise(name).strip(' "')
    return any(text.startswith(prefix) for prefix in PUBLIC_BODY_PREFIXES) or any(
        designation in text for designation in PUBLIC_BODY_DESIGNATIONS
    )
