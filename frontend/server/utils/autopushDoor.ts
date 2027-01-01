import { ink, role, surface } from "~~/shared/colors";
import { escapeHtml } from "~~/shared/notifications";

/** The cookie the button sets. A program sends it itself, which
 * frontend/README.md shows. */
export const AUTOPUSH_COOKIE = "autopush";

/** What a request asked for, as an address on this site. A browser takes two
 * slashes at the front of a redirect for the name of another site. */
export function ownAddress(requested: string): string {
  return `/${requested.replace(/^[\\/\s]+/, "")}`;
}

/** The page autopush answers with until somebody clicks „Otwórz”.
 *
 * It loads nothing, so that a crawler costs one small answer. The form names no
 * address: the browser posts to the one it is on, and so keeps an #anchor,
 * which the server never sees. */
export function autopushDoorPage(address: string): string {
  return `<!DOCTYPE html>
<!-- A program sends the cookie ${AUTOPUSH_COOKIE}=1 instead: see frontend/README.md -->
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Wersja testowa koryta.pl</title>
<style>
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;background:${role.background};color:${ink.strong};font:16px/24px Roboto,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{padding:24px 16px}
h1{margin:0 0 32px;font-size:40px;line-height:1.15;letter-spacing:-.02em;text-wrap:balance}
form{display:flex;flex-wrap:wrap;align-items:center;gap:8px 24px}
button{height:48px;padding:0 32px;border:0;border-radius:4px;background:${ink.sage};color:${surface.white};font:500 16px Roboto,system-ui,sans-serif;cursor:pointer}
button:hover{filter:brightness(1.15)}
button:active{filter:brightness(.85)}
a{padding:12px 0;color:${ink.neutral};text-underline-offset:4px;text-decoration-color:rgba(0,0,0,.3)}
a:hover{text-decoration-color:currentColor}
:focus-visible{outline:2px solid ${ink.sage};outline-offset:3px}
@media(max-width:599px){h1{font-size:28px}}
</style>
</head>
<body>
<main>
<h1>Wersja testowa koryta.pl</h1>
<form method="post">
<button>Otwórz</button>
<a href="https://koryta.pl${escapeHtml(address)}">Ta strona na koryta.pl</a>
</form>
</main>
</body>
</html>
`;
}
