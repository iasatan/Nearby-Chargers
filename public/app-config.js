const CATALOG_API_ORIGIN = "https://nearby-chargers.satanadam.workers.dev";

const messages = {
    loading: "Betöltés…",
    source_cache: "gyorsítótárból",
    source_fresh: "friss",
    chargers_changes_title: "Változások az előző frissítés óta",
    chargers_changes_first: "Nincs korábbi katalógus az összehasonlításhoz.",
    chargers_changes_selection: "Az összehasonlítás nem érhető el, mert megváltozott a töltők kiválasztása.",
    chargers_changes_none: "Nincs változás.",
    chargers_county_unknown: "Ismeretlen vármegye",
    chargers_changes_added: "Új töltők: {count}",
    chargers_changes_removed: "Kikerült a katalógusból: {count}",
    chargers_changes_unavailable: "Most zárva vagy hibás: {count}",
    chargers_changes_prices: "Megváltozott csatlakozóárak: {count}",
    chargers_changes_prices_unavailable: "Az árak és állapotok összehasonlításához mindkét pillanatfelvételben azonos pénznemű árak és állapotok szükségesek.",
    chargers_detail_id: "Azonosító",
    chargers_detail_operator: "Üzemeltető",
    chargers_detail_county: "Vármegye",
    chargers_detail_position: "Pontos hely (szélesség, hosszúság)",
    chargers_detail_status: "Állapot",
    chargers_detail_broken: "Hibás",
    chargers_detail_closed: "Zárva",
    chargers_detail_card: "Fizetés",
    chargers_detail_connectors: "Csatlakozók",
    chargers_detail_map: "Megnyitás Google Maps-ben",
    chargers_detail_map_apple: "Megnyitás Apple Maps-ben",
    chargers_detail_close: "Bezárás",
    chargers_all_connectors: "Minden csatlakozó",
    chargers_download_failed: "A töltők letöltése sikertelen (HTTP {status}).",
    chargers_storage_failed: "A böngésző tárhelye megtelt vagy nem elérhető. A katalógus most használható, de nem sikerült menteni.",
    chargers_catalog_status: "{count} töltő | {source} | Katalógus mentve: {date}.",
    chargers_pricing_date: "Árak és állapot lekérve: {date}.",
    chargers_no_prices: "A katalógus nem tartalmaz energiaárakat; az ismeretlen ár nem ingyenes töltést jelent.",
    chargers_stale: "Ez a pillanatfelvétel 24 óránál régebbi. Indulás előtt frissítsd.",
    chargers_pricing_failed: "A katalógus letöltődött, de az aktuális árak és állapot nem érhetők el.",
    chargers_refresh_failed: "A frissítés sikertelen. Az utolsó sikeres katalógus és árak maradnak használatban.",
    chargers_live_failed: "A töltők letöltése sikertelen. Próbáld újra később.",
    chargers_routing: "Közúti távolságok ellenőrzése a közeli töltőkhöz…",
    chargers_found: "{count} töltő. Közúti távolság ellenőrizve: {checked} / {total} közeli jelölt. Sorrend: energiaár, bankkártya, indítási díj, távolság.",
    chargers_none: "Nincs töltő ebben a kiválasztásban. Ellenőrizve: {checked} / {total} közeli jelölt.",
    chargers_routing_failed: "A közúti távolság nem érhető el. Próbáld újra a keresést.",
    chargers_card_yes: "Bankkártyás fizetés",
    chargers_card_no: "Bankkártyás fizetés nem igazolt",
    chargers_driving: "Közúti távolság",
    chargers_energy_price: "Energiaár ettől",
    chargers_calculator: "Árkalkulátor",
    chargers_price_unknown: "Ismeretlen",
    chargers_availability: "Nyitvatartás (pillanatfelvétel)",
    chargers_open: "Nyitva",
    chargers_unknown: "Ismeretlen",
    chargers_start_fee: "Indítási díj",
    chargers_card_hold: "Kártyazárolás",
    chargers_idle_fee: "Várakozási díj (feltétel szerint)",
    chargers_parking_fee: "Parkolási díj (feltétel szerint)",
    chargers_fees_unknown: "A további díjak ismeretlenek; ellenőrizd a szolgáltatói feltételeket.",
    chargers_directions: "Útvonal Google Maps-szel",
    chargers_directions_apple: "Útvonal Apple Maps-szel",
    chargers_geocoding: "A cím keresése…",
    chargers_address_not_found: "A cím nem található.",
    chargers_address_failed: "A cím nem található. Ellenőrizd és próbáld újra.",
    chargers_destination_map: "Úti cél és közeli töltők",
    chargers_map: "Helyzeted és a közeli töltők",
    chargers_map_details: "Töltő részletei",
    chargers_map_unavailable: "A térkép nem érhető el. A töltők adatai és az útvonaltervező hivatkozások továbbra is elérhetők.",
    chargers_details: "Árak és töltőrészletek",
    location_label: "Jelenlegi helyzeted",
    location_loading: "Helyzet meghatározása…",
    location_ready: "A böngésző helyzete rendelkezésre áll.",
    location_failed: "A helyzet nem érhető el. Engedélyezd a helymeghatározást, vagy adj meg egy címet.",
    location_missing: "Adj meg egy címet, vagy engedélyezd a helymeghatározást."
};

function t(key, vars = {}) {
    let text = messages[key] ?? key;
    for (const [name, value] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, value);
    return text;
}
function getLocale() { return "hu-HU"; }
function formatNumber(value, options) { return new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1, ...options }).format(value); }
function loadChargerSettings() {
    try {
        const saved = JSON.parse(localStorage.getItem("nearby-chargers.preferences.v1"));
        return { currency: "HUF", chargerTypes: Array.isArray(saved?.chargerTypes) ? saved.chargerTypes : [], chargerCounties: Array.isArray(saved?.chargerCounties) ? saved.chargerCounties : [] };
    } catch { return { currency: "HUF", chargerTypes: [], chargerCounties: [] }; }
}
function saveChargerSettings(settings) {
    localStorage.setItem("nearby-chargers.preferences.v1", JSON.stringify({ chargerTypes: settings.chargerTypes, chargerCounties: settings.chargerCounties }));
}