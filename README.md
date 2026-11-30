# Nearby Chargers

Önálló, magyar nyelvű töltőkereső. A töltők és árak forrása az OTPR / elmob.hu katalógusa.

## Helyi indítás

Node.js és npm szükséges:

```sh
npx wrangler dev --port 8787
```

Nyisd meg a `http://localhost:8787` címet. A böngészős helymeghatározáshoz localhost vagy HTTPS, valamint a felhasználó engedélye szükséges. Ha nem engedélyezett, a keresés megadott címmel is használható.

## Telepítés Cloudflare-re

```sh
npx wrangler login
npx wrangler deploy
```

A Worker a `public` könyvtárat szolgálja ki és kizárólag a két katalógusvégpontot továbbítja. A `wrangler.jsonc` Worker-neve szükség esetén módosítható. A telepítés saját Cloudflare-fiókot igényel.

## Telepítés GitHub Pages-re

A GitHub Actions a `public` könyvtár tartalmát publikálja a Pages webhely gyökerébe. A repository **Settings > Pages > Build and deployment > Source** beállításánál válaszd a **GitHub Actions** lehetőséget. A katalógus kérései a projekt saját Cloudflare Workeréhez (`https://nearby-chargers.satanadam.workers.dev`) mennek; a Worker az OTPR katalógushoz továbbítja őket.

A Pages oldal URL-je a repository **Settings > Pages** részében jelenik meg.

## Adatvédelem

A kereséshez szükséges koordináták az OSRM útvonaltervezőhöz kerülnek, a megadott címet a Nominatim keresi meg. A térképcsempék az OpenStreetMap szolgáltatásától, a katalógus az olcsontoltok.hu szolgáltatástól érkezik. A katalógus és a kiválasztott szűrők a böngészőben tárolódnak, a helyzet nincs elmentve.

## Tesztek

```sh
node --test nearby-chargers.test.js
```