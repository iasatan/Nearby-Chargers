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

A GitHub Actions a `public` könyvtárat publikálja. A repository **Settings > Pages > Build and deployment > Source** beállításánál válaszd a **GitHub Actions** lehetőséget. A statikus Pages oldalhoz a katalógus API-ját továbbra is egy Cloudflare Worker szolgálja ki: a Worker telepítése után állítsd be annak originjét a `public/app-config.js` fájl `CATALOG_API_ORIGIN` értékeként, például `https://nearby-chargers.<fiók>.workers.dev`, majd pushold a módosítást. Az érték csak origin legyen, útvonal nélkül.

A Pages oldal URL-je a repository **Settings > Pages** részében jelenik meg.

## Adatvédelem

A kereséshez szükséges koordináták az OSRM útvonaltervezőhöz kerülnek, a megadott címet a Nominatim keresi meg. A térképcsempék az OpenStreetMap szolgáltatásától, a katalógus az olcsontoltok.hu szolgáltatástól érkezik. A katalógus és a kiválasztott szűrők a böngészőben tárolódnak, a helyzet nincs elmentve.

## Tesztek

```sh
node --test nearby-chargers.test.js
```