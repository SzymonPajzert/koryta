from analysis.article_person_mentions import ArticlePersonMentions
from analysis.bip_documents_parsed import BipDocumentsParsed
from analysis.bip_people_of_interest import BipPeopleOfInterest
from analysis.bip_urls_classified import BipUrlsClassified
from analysis.extract import Extract
from analysis.graph import CommitteeParties, PeopleParties
from analysis.interesting import Companies
from analysis.likely_public import CompaniesLikelyPublic
from analysis.payloads import CompaniesPayloads, PeoplePayloads, RegionPayloads
from analysis.people import PeopleEnriched, PeopleMerged
from analysis.scores import (
    CompanyScores,
    PeopleScores,
    PeopleScoresCapture,
    PeopleScoresCoappointment,
    PeopleScoresFacts,
    PeopleScoresLocality,
    PeopleScoresPageRank,
    PeopleScoresPublishable,
    PeopleScoresSuccession,
    PeopleScoresTurnover,
)
from analysis.scores.coverage import PeopleScoreCoverage
from analysis.stats import Statistics
from analysis.utils.names import FirstNameFreq, NamesCountByRegion
from analysis.wikidata_people import WikidataPeople
from scrapers.article.pipelines import (
    ArticleAnalyzed,
    ArticleDomainSelectors,
    ArticleDoneUrls,
    ArticleExtractedFacts,
    ArticleFactsVerified,
    ArticleKoryciarskiScores,
    ArticleParsed,
)
from scrapers.article.pipelines.domain_to_region_pipeline import DomainToRegion
from scrapers.article.pipelines.people_affair_tags_pipeline import PeopleAffairTags
from scrapers.cru.dump import CruDump
from scrapers.cru.umowy import CruUmowy
from scrapers.kmgp.companies import CompaniesKMGP
from scrapers.kmgp.people import PeopleKMGP
from scrapers.koryta.created import KorytaPeopleCreated
from scrapers.koryta.differ import KorytaDiffer
from scrapers.koryta.download import (
    KorytaCompanies,
    KorytaEdges,
    KorytaFacts,
    KorytaNodes,
    KorytaNotes,
    KorytaPeople,
    KorytaRemovedCandidacies,
    KorytaVotes,
)
from scrapers.krs.censored import KRSCensoredPeople
from scrapers.krs.coverage import PersonFeedCoverage, RejestrIOCoverage
from scrapers.krs.full_index import (
    KrsFullOdpisLedger,
    KrsFullOdpisSeats,
    KrsIndexCompanies,
    KrsIndexQueue,
    KrsPersonPositions,
    KrsPositionsIndex,
)
from scrapers.krs.list import CompaniesKRS, PeopleKRS
from scrapers.krs.odpis_attempts import KrsOdpisAttempts
from scrapers.krs.odpis_history import KrsOdpisEntries, KrsOdpisSeats
from scrapers.krs.odpis_people import PeopleKRSCombined
from scrapers.krs.person_counts import RejestrIOPersonCounts
from scrapers.krs.public_owners import CompaniesPublicByRegister
from scrapers.krs.register import KRSRegisterEntries, KRSRegisterQueue
from scrapers.krs.scrape import KRSAlreadyScraped, KRSNeedsRefresh, ScrapeRejestrIO
from scrapers.krs.updates import KRSUpdates
from scrapers.map.postal_codes import PostalCodes
from scrapers.map.teryt import Regions
from scrapers.news.changes import NewsWatchChanges
from scrapers.pkw.process import PeoplePKW
from scrapers.wiki.process_articles import ProcessWiki
from scrapers.wiki.process_articles_ner import ProcessWikiNer

PIPELINES = [
    CommitteeParties,
    ArticleDoneUrls,
    ArticleDomainSelectors,
    ArticleParsed,
    ArticleKoryciarskiScores,
    ArticleExtractedFacts,
    ArticleFactsVerified,
    ArticleAnalyzed,
    ArticlePersonMentions,
    BipUrlsClassified,
    BipDocumentsParsed,
    BipPeopleOfInterest,
    PeopleAffairTags,
    DomainToRegion,
    CompaniesKRS,
    Companies,
    CompaniesKMGP,
    CompaniesLikelyPublic,
    CompaniesPayloads,
    CompaniesPublicByRegister,
    CompanyScores,
    CruDump,
    CruUmowy,
    PeopleScoreCoverage,
    PeopleScores,
    PeopleScoresCapture,
    PeopleScoresCoappointment,
    PeopleScoresFacts,
    PeopleScoresLocality,
    PeopleScoresPublishable,
    PeopleScoresPageRank,
    PeopleScoresSuccession,
    PeopleScoresTurnover,
    Extract,
    FirstNameFreq,
    KRSAlreadyScraped,
    KRSCensoredPeople,
    KRSNeedsRefresh,
    KRSRegisterEntries,
    KRSRegisterQueue,
    KRSUpdates,
    KrsOdpisAttempts,
    KrsOdpisEntries,
    KrsOdpisSeats,
    KrsFullOdpisLedger,
    KrsFullOdpisSeats,
    KrsIndexQueue,
    KrsPositionsIndex,
    KrsIndexCompanies,
    KrsPersonPositions,
    PersonFeedCoverage,
    RejestrIOCoverage,
    RejestrIOPersonCounts,
    KorytaCompanies,
    KorytaDiffer,
    KorytaEdges,
    KorytaFacts,
    KorytaNodes,
    KorytaNotes,
    KorytaPeople,
    KorytaPeopleCreated,
    KorytaRemovedCandidacies,
    KorytaVotes,
    NamesCountByRegion,
    NewsWatchChanges,
    PeopleEnriched,
    PeopleKRS,
    PeopleKRSCombined,
    PeopleMerged,
    PeopleParties,
    PeoplePayloads,
    PeoplePKW,
    PeopleKMGP,
    PostalCodes,
    ProcessWiki,
    ProcessWikiNer,
    RegionPayloads,
    Regions,
    ScrapeRejestrIO,
    Statistics,
    WikidataPeople,
]


def edges():
    edges = []

    pipelines = {p.__name__: p for p in PIPELINES}
    todo = list(pipelines.keys())

    for p_name in todo:
        p = pipelines[p_name]
        for _, d in p().list_sources():
            if d.__name__ not in pipelines:
                pipelines[d.__name__] = d
                todo.append(d.__name__)
            edges.append((d.__name__, p.__name__))

    return edges


def nodes():
    result = set()
    for k, v in edges():
        result.add(k)
        result.add(v)
    return result


def graphviz() -> str:
    return "\n".join(f"{k} -> {v}" for k, v in edges())


def flowchart() -> str:
    ns = "\n".join(k for k in nodes())
    es = "\n".join(f"({k})\n  ({v})" for k, v in edges())
    return ns + "\n" + es


def main():
    print(graphviz())
    print(flowchart())
