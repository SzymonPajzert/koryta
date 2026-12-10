import { describe, it, expect } from "vitest";
import { isNonArticleUrl } from "~~/shared/articleUrl";

describe("isNonArticleUrl", () => {
  it.each([
    // BIP by its host, however the host says it.
    "https://bip.karczew.pl/fls/oswiadczenie.pdf",
    "https://www.bip.krakow.pl/oswiadczenia/osw_1.pdf",
    "https://katalog.bip.ipn.gov.pl/informacje/1",
    "https://bip3.wokiss.pl/gmina",
    "https://powiat-brzeziny.4bip.pl/",
    "https://nowybip.plock.eu/dane",
    "http://archiwumbip.nowosadecki.pl/radni/",
    "https://sp-bip.pbox.pl/public/getFile?id=1",
    "https://bip-v1-files.idcom-jst.pl/sites/1.pdf",
    "https://gmina.bipgmina.pl/osoby/1",
    "https://bipsompolno.pl/",
    "https://gmina.biuletyn.net/fls/1.pdf",
    "https://eurzad.finn.pl/powiat/#!/rejestr/1",
    // BIP on the office's own site.
    "https://mazovia.pl/pl/bip/oswiadczenia-majatkowe/a.html",
    "https://www.bytom.pl/bip",
    "https://umkg.pl/oldbip/cms_inc/a.pdf?id=1",
    // Social media.
    "https://www.facebook.com/p/Anna-Nowak-1/",
    "https://m.facebook.com/story.php?id=1",
    "https://fb.watch/abc/",
    "https://pl.linkedin.com/in/anna-nowak",
    "https://x.com/anna",
    "https://twitter.com/anna/status/1",
    "https://www.instagram.com/reel/abc/",
    "https://www.tiktok.com/@anna",
    "https://youtu.be/abc",
    "https://youtube.com/shorts/abc",
    // Registers and elections.
    "https://rejestr.io/osoby/1/anna-nowak",
    "https://wyszukiwarka-krs.ms.gov.pl/",
    "https://samorzad2024.pkw.gov.pl/samorzad2024/pl/rada_gminy/kandydat/1",
    "https://wybory.gov.pl/sejmsenat2023/",
    // As readers type them.
    "bip.karczew.pl/a",
    "  HTTPS://WWW.Facebook.com/anna  ",
  ])("calls %s no article", (url) => {
    expect(isNonArticleUrl(url)).toBe(true);
  });

  it.each([
    "https://wyborcza.pl/7,75968,32853832,tytul.html",
    "https://wiadomosci.onet.pl/kraj/tytul/4386xyz",
    "wyborcza.pl/a",
    // Hosts and paths that only contain one of the names.
    "https://radiobiper.info/2024/01/01/tytul/",
    "https://netflix.com/a",
    "https://example.pl/bip-nie-dziala,12.html",
    "https://example.pl/a?z=https://facebook.com/anna",
    "https://example.pl/facebook.com/anna",
    // A ministry's page, not its registers.
    "https://www.gov.pl/web/sprawiedliwosc/tytul",
    "gazeta, strona 3",
    "",
  ])("leaves %s alone", (url) => {
    expect(isNonArticleUrl(url)).toBe(false);
  });
});
