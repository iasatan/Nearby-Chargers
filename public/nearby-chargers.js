const chargerElements = Object.fromEntries([
    "refresh-location", "refresh-catalog", "charger-location-status", "charger-catalog-status", "charger-warning",
    "charger-filters", "charger-address", "charger-radius", "charger-connector", "charger-card-only", "find-chargers",
    "charger-map", "charger-search-status", "charger-list", "charger-results-heading",
    "charger-refresh-dialog", "charger-refresh-form", "charger-refresh-cancel", "charger-types", "charger-counties", "charger-changes", "charger-detail-dialog", "charger-detail-title", "charger-detail-body", "charger-detail-close"
].map(id => [id, document.getElementById(id)]));
let chargerCatalog = null;
let chargerCatalogPreferences = null;
let chargerLocation = null;
let chargerLocationRequest = 0;
let chargerSearchDestination = null;
const chargerAddressCache = new Map();
let chargerBusy = false;
let chargerMap = null;
let chargerMapMarkers = null;
let chargerMapPositions = [];
let chargerStorage = null;
try { chargerStorage = localStorage; } catch {}
function calculatorUrl(charger) {
    const params = new URLSearchParams({ name: charger.name });
    const powers = (charger.connectors || []).map(connector => connector.powerKw).filter(power => typeof power === "number" && power > 0);
    for (const [key, value] of [["price", charger.pricePerKwh], ["fee", charger.extraFees?.startFee],
        ["parking", charger.extraFees?.parking], ["power", powers.length ? Math.max(...powers) : null]]) {
        if (typeof value === "number" && Number.isFinite(value) && value >= 0) params.set(key, String(value));
    }
    return `calculator.html?${params}`;
}
const CHARGER_RADIUS_KEY = "nearby-chargers-radius-km";

function restoreChargerRadius() {
    try {
        const stored = Number(chargerStorage?.getItem(CHARGER_RADIUS_KEY));
        if (Number.isFinite(stored) && stored >= 1 && stored <= 300) chargerElements["charger-radius"].value = String(stored);
    } catch {}
}

function saveChargerRadius() {
    const input = chargerElements["charger-radius"];
    if (!input.checkValidity()) return;
    try { chargerStorage?.setItem(CHARGER_RADIUS_KEY, input.value); } catch {}
}
restoreChargerRadius();
chargerElements["charger-radius"].addEventListener("input", saveChargerRadius);

const chargerTypeOptions = ["CCS Type 2", "Type 2", "CHAdeMO", "Unknown"];
const chargerCountyOptions = ["Baranya", "Borsod-Abaúj-Zemplén", "Budapest", "Bács-Kiskun", "Békés",
    "Csongrád-Csanád", "Fejér", "Győr-Moson-Sopron", "Hajdú-Bihar", "Heves", "Jász-Nagykun-Szolnok",
    "Komárom-Esztergom", "Nógrád", "Pest", "Somogy", "Szabolcs-Szatmár-Bereg", "Tolna", "Vas", "Veszprém", "Zala"];

function populateChargerOptions(container, options, selected) {
    container.replaceChildren();
    for (const option of new Set([...options, ...selected])) {
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.value = option;
        input.checked = selected.includes(option);
        label.append(input, document.createTextNode(option === "Unknown" ? t("chargers_unknown") : option));
        container.append(label);
    }
}

function openChargerRefreshDialog() {
    const settings = loadChargerSettings();
    populateChargerOptions(chargerElements["charger-types"], chargerTypeOptions, settings.chargerTypes);
    populateChargerOptions(chargerElements["charger-counties"], chargerCountyOptions, settings.chargerCounties);
    chargerElements["charger-refresh-dialog"].showModal();
}

function chargerMessage(id, message, error = false) {
    chargerElements[id].textContent = message;
    chargerElements[id].classList.toggle("error", error);
}

function chargerDate(timestamp) {
    return new Intl.DateTimeFormat(getLocale(), { dateStyle: "short", timeStyle: "short" }).format(timestamp);
}

async function chargerFetchJson(url) {
    const response = await fetch(url, { method: "GET", signal: AbortSignal.timeout(12000), credentials: "omit", cache: "no-store" });
    if (!response.ok) throw new Error(t("chargers_download_failed", { status: response.status }));
    return response.json();
}

async function chargerPublicData(path) {
    const origin = CATALOG_API_ORIGIN || window.location.origin;
    return chargerFetchJson(new URL(`/chargers/${path}`, origin));
}

function chargerCachePreferences(settings) {
    const compare = (first, second) => (first > second) - (first < second);
    return JSON.stringify([settings.currency, [...(settings.chargerTypes || [])].sort(compare), [...(settings.chargerCounties || [])].sort(compare)]);
}

function chargerDatabaseOperation(mode, operation) {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open("nearby-chargers", 1);
        let blocked = false;
        request.onupgradeneeded = () => request.result.createObjectStore("cache");
        request.onerror = () => reject(request.error);
        request.onblocked = () => { blocked = true; reject(new Error("IndexedDB blocked")); };
        request.onsuccess = () => {
            const database = request.result;
            if (blocked) { database.close(); return; }
            database.onversionchange = () => database.close();
            try {
                const transaction = database.transaction("cache", mode);
                const result = operation(transaction.objectStore("cache"));
                transaction.oncomplete = () => { database.close(); resolve(result.result); };
                transaction.onabort = transaction.onerror = () => { database.close(); reject(transaction.error); };
            } catch (error) { database.close(); reject(error); }
        };
    });
}

async function writeChargerCache(catalog, fetchedAt, settings) {
    let serialized;
    NearbyChargers.saveCache({ setItem: (key, value) => { serialized = value; } }, catalog, fetchedAt, settings);
    await chargerDatabaseOperation("readwrite", store => store.put({ serialized, preferences: chargerCachePreferences(settings) }, NearbyChargers.CACHE_KEY));
}

async function readChargerCache() {
    const settings = loadChargerSettings();
    try {
        const stored = await chargerDatabaseOperation("readonly", store => store.get(NearbyChargers.CACHE_KEY));
        if (stored) {
            if (stored.preferences !== chargerCachePreferences(settings)) return null;
            return NearbyChargers.readCache({ getItem: () => stored.serialized });
        }
    } catch {}
    const legacy = NearbyChargers.readCache(chargerStorage);
    if (!legacy) return null;
    try {
        await writeChargerCache(legacy.catalog, legacy.fetchedAt, settings);
        try { chargerStorage.removeItem(NearbyChargers.CACHE_KEY); } catch {}
    } catch { chargerMessage("charger-warning", t("chargers_storage_failed"), true); }
    return legacy;
}

async function setChargerCatalog(catalog, fetchedAt, source, persist = true, settings = loadChargerSettings()) {
    catalog = NearbyChargers.compactCatalog(catalog, settings);
    chargerCatalog = catalog;
    chargerCatalogPreferences = chargerCachePreferences(settings);
    let saved = !persist;
    if (persist) {
        try { await writeChargerCache(catalog, fetchedAt, settings); saved = true; }
        catch { chargerMessage("charger-warning", t("chargers_storage_failed"), true); }
    }
    chargerMessage("charger-catalog-status", t("chargers_catalog_status", {
        count: catalog.chargers.length, date: chargerDate(fetchedAt), source: t(source)
    }) + (catalog.pricingAt ? ` ${t("chargers_pricing_date", { date: chargerDate(catalog.pricingAt) })}` : ` ${t("chargers_no_prices")}`) +
        (Date.now() - fetchedAt > 86400000 ? ` ${t("chargers_stale")}` : ""));
    const select = chargerElements["charger-connector"];
    const previous = select.value;
    select.replaceChildren(new Option(t("chargers_all_connectors"), ""));
    const types = [...new Set(catalog.chargers.flatMap(charger => (charger.connectors || []).map(connector => connector.type)).filter(Boolean))]
        .sort((first, second) => first.localeCompare(second));
    for (const type of types) select.add(new Option(type, type));
    if (types.includes(previous)) select.value = previous;
    return saved;
}

function showChargerDetails(charger, catalog) {
    const money = value => new Intl.NumberFormat(getLocale(), { style: "currency", currency: catalog.currency, maximumFractionDigits: 2 }).format(value);
    const dialog = chargerElements["charger-detail-dialog"];
    chargerElements["charger-detail-title"].textContent = charger.name;
    const body = chargerElements["charger-detail-body"];
    body.replaceChildren();
    const element = (tag, className, text) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    };
    const badges = element("div", "charger-badges");
    const broken = charger.status === "broken" || charger.openNow === false;
    badges.append(
        element("span", `charger-badge ${broken ? "bad" : charger.openNow === true ? "good" : ""}`,
            charger.status === "broken" ? t("chargers_detail_broken") :
                charger.openNow === true ? t("chargers_open") : charger.openNow === false ? t("chargers_detail_closed") : t("chargers_unknown")),
        element("span", `charger-badge ${charger.acceptsBankCard ? "good" : ""}`, t(charger.acceptsBankCard ? "chargers_card_yes" : "chargers_card_no")));
    body.append(badges);
    const rows = [
        ["chargers_detail_operator", charger.operatorName],
        ["chargers_detail_county", charger.county],
        ["chargers_detail_position", `${charger.lat}, ${charger.lng}`],
        ["chargers_energy_price", typeof charger.pricePerKwh === "number" ? `${money(charger.pricePerKwh)}/kWh` : null],
        ["chargers_start_fee", charger.extraFees?.startFee], ["chargers_card_hold", charger.extraFees?.startBlock],
        ["chargers_idle_fee", charger.extraFees?.idle], ["chargers_parking_fee", charger.extraFees?.parking],
        ["chargers_detail_id", charger.id]
    ];
    const list = element("dl", "charger-detail-list");
    for (const [key, value] of rows) {
        if (value === null || value === undefined || value === "" || (typeof value === "number" && !Number.isFinite(value))) continue;
        const group = element("div");
        group.append(element("dt", "", t(key)),
            element("dd", "", typeof value === "number" && key !== "chargers_detail_id" ? money(value) : String(value)));
        list.append(group);
    }
    body.append(list);
    if (charger.connectors?.length) {
        body.append(element("h3", "", t("chargers_detail_connectors")));
        const items = element("ul", "charger-connectors");
        for (const connector of charger.connectors) {
            const item = element("li");
            item.append(
                element("strong", "", connector.type === "Unknown" ? t("chargers_unknown") : connector.type || t("chargers_unknown")),
                element("span", "", connector.powerKw ? `${formatNumber(connector.powerKw)} kW` : "\u2013"),
                element("span", "", typeof connector.pricePerKwh === "number" ? `${money(connector.pricePerKwh)}/kWh` : t("chargers_price_unknown")));
            items.append(item);
        }
        body.append(items);
    }
    const links = element("div", "charger-detail-actions");
    for (const [key, href] of [
        ["chargers_calculator", calculatorUrl(charger)],
        ["chargers_detail_map", `https://www.google.com/maps/search/?api=1&query=${charger.lat},${charger.lng}`],
        ["chargers_detail_map_apple", `https://maps.apple.com/?ll=${charger.lat},${charger.lng}&q=${encodeURIComponent(charger.name)}`],
        ["chargers_details", `https://elmob.hu/otpr?charger=${encodeURIComponent(charger.id)}`]
    ]) {
        const link = element("a", "btn", t(key));
        link.href = href;
        if (key !== "chargers_calculator") {
            link.target = "_blank";
            link.rel = "noopener noreferrer";
        }
        links.append(link);
    }
    body.append(links);
    body.scrollTop = 0;
    dialog.showModal();
}

function renderChargerChanges(previous, current, comparable) {
    const container = chargerElements["charger-changes"];
    container.replaceChildren();
    container.hidden = false;
    const heading = document.createElement("h2");
    heading.textContent = t("chargers_changes_title");
    container.append(heading);
    const message = key => {
        const paragraph = document.createElement("p");
        paragraph.textContent = t(key);
        container.append(paragraph);
    };
    if (!previous) { message("chargers_changes_first"); return; }
    if (!comparable) { message("chargers_changes_selection"); return; }
    const changes = NearbyChargers.compareCatalogs(previous, current);
    const name = charger => `${charger.name} [${charger.id}]`;
    const currency = new Intl.NumberFormat(getLocale(), { style: "currency", currency: current.currency, maximumFractionDigits: 2 });
    const formatPrices = prices => prices.map(price => price === null ? t("chargers_price_unknown") : `${currency.format(price)}/kWh`).join(", ");
    const pricesComparable = previous.pricingAt && current.pricingAt && previous.currency === current.currency;
    const groups = [
        ["chargers_changes_added", changes.added, false],
        ["chargers_changes_removed", changes.removed, false],
    ];
    if (previous.pricingAt && current.pricingAt) {
        groups.push(["chargers_changes_unavailable", changes.unavailable, false]);
        if (pricesComparable) groups.push(["chargers_changes_prices", changes.prices, true]);
    }
    const noCounty = t("chargers_county_unknown");
    const counties = new Map();
    for (const [key, items, isPrice] of groups) {
        for (const item of items) {
            const charger = isPrice ? item.charger : item;
            const county = charger.county || noCounty;
            if (!counties.has(county)) counties.set(county, new Map());
            const byType = counties.get(county);
            if (!byType.has(key)) byType.set(key, new Map());
            const byCharger = byType.get(key);
            if (!byCharger.has(charger.id)) byCharger.set(charger.id, { charger, items: [] });
            byCharger.get(charger.id).items.push(item);
        }
    }
    const describePrice = change =>
        `${[change.type, change.powerKw == null ? null : change.powerKw + " kW"].filter(Boolean).join(" ") || t("chargers_energy_price")}: ${formatPrices(change.before)} \u2192 ${formatPrices(change.after)}`;
    const sortedCounties = [...counties.keys()].sort((x, y) =>
        (x === noCounty) - (y === noCounty) || x.localeCompare(y, getLocale()));
    if (!sortedCounties.length) message("chargers_changes_none");
    for (const county of sortedCounties) {
        const byType = counties.get(county);
        let total = 0;
        for (const byCharger of byType.values()) total += byCharger.size;
        const details = document.createElement("details");
        const summary = document.createElement("summary");
        summary.textContent = `${county} (${total})`;
        details.append(summary);
        for (const [key] of groups) {
            const byCharger = byType.get(key);
            if (!byCharger) continue;
            const heading = document.createElement("h3");
            heading.textContent = t(key, { count: byCharger.size });
            details.append(heading);
            const list = document.createElement("ul");
            for (const { charger, items } of byCharger.values()) {
                const entry = document.createElement("li");
                const button = document.createElement("button");
                button.type = "button";
                button.className = "charger-change-link";
                button.textContent = name(charger);
                button.addEventListener("click", () => showChargerDetails(charger, current));
                entry.append(button);
                if (key === "chargers_changes_prices") {
                    const lines = document.createElement("ul");
                    for (const change of items) {
                        const line = document.createElement("li");
                        line.textContent = describePrice(change);
                        lines.append(line);
                    }
                    entry.append(lines);
                }
                list.append(entry);
            }
            details.append(list);
        }
        container.append(details);
    }
    if (!(previous.pricingAt && current.pricingAt && pricesComparable)) message("chargers_changes_prices_unavailable");
}

async function loadChargerCatalog(forceRefresh = false, preferences = null) {
    if (!forceRefresh) {
        const cached = await readChargerCache();
        if (cached) {
            await setChargerCatalog(cached.catalog, cached.fetchedAt, "source_cache", !cached.catalog.compact);
            return;
        }
    }
    const previous = chargerCatalog;
    const previousPreferences = chargerCatalogPreferences;
    if (forceRefresh) {
        chargerElements["charger-changes"].hidden = true;
        chargerElements["charger-changes"].replaceChildren();
    }
    chargerMessage("charger-catalog-status", t("loading"));
    try {
        let catalog = NearbyChargers.normalizeCatalog(await chargerPublicData("map-catalog"));
        try {
            catalog = NearbyChargers.mergePricing(catalog, await chargerPublicData("map-catalog/delta"));
        } catch { chargerMessage("charger-warning", t("chargers_pricing_failed"), true); }
        const settings = { ...loadChargerSettings(), ...preferences };
        const saved = await setChargerCatalog(catalog, Date.now(), "source_fresh", true, settings);
        if (preferences && saved) {
            try { saveChargerSettings(settings); } catch { chargerMessage("charger-warning", t("chargers_storage_failed"), true); }
        }
        if (forceRefresh) renderChargerChanges(previous, chargerCatalog, previousPreferences === chargerCachePreferences(settings));
    } catch {
        if (chargerCatalog) {
            chargerMessage("charger-catalog-status", t("chargers_refresh_failed"), true);
            return;
        }
        chargerMessage("charger-catalog-status", t("chargers_live_failed"), true);
    }
}

async function loadChargerLocation() {
    const request = ++chargerLocationRequest;
    chargerMessage("charger-location-status", t("location_loading"));
    let timer;
    try {
        if (!navigator.geolocation) throw new Error("Geolocation unavailable");
        const position = await Promise.race([
            new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, {
                enableHighAccuracy: false, timeout: 10000, maximumAge: 60000
            })),
            new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error("Location timeout")), 12000); })
        ]);
        if (request !== chargerLocationRequest) return false;
        const location = { latitude: position.coords.latitude, longitude: position.coords.longitude };
        if (!NearbyChargers.validPosition(location)) throw new Error("Invalid position");
        chargerLocation = location;
        chargerMessage("charger-location-status", t("location_ready"));
        return true;
    } catch {
        if (request !== chargerLocationRequest) return false;
        chargerLocation = null;
        chargerMessage("charger-location-status", t("location_failed"), true);
        return false;
    } finally {
        clearTimeout(timer);
    }
}

function fitChargerMap() {
    if (chargerMapPositions.length > 1) chargerMap.fitBounds(chargerMapPositions, { padding: [32, 32], maxZoom: 14 });
    else if (chargerMapPositions.length) chargerMap.setView(chargerMapPositions[0], 13);
}

function chargerPriceColors(chargers) {
    const validPrice = price => typeof price === "number" && Number.isFinite(price) && price >= 0;
    const prices = chargers.map(charger => charger.pricePerKwh).filter(validPrice);
    const minimum = Math.min(...prices);
    const maximum = Math.max(...prices);
    return chargers.map(charger => {
        if (!validPrice(charger.pricePerKwh)) return "#68716e";
        const fraction = maximum > minimum ? (charger.pricePerKwh - minimum) / (maximum - minimum) : 0;
        return `hsl(${120 * (1 - fraction)}, 75%, 30%)`;
    });
}

function renderChargerMap(chargers) {
    const container = chargerElements["charger-map"];
    const origin = chargerSearchDestination?.position ?? chargerLocation;
    if (!NearbyChargers.validPosition(origin) || typeof L === "undefined") {
        container.hidden = true;
        if (typeof L === "undefined") chargerMessage("charger-warning", t("chargers_map_unavailable"), true);
        return;
    }
    container.hidden = false;
    container.setAttribute("aria-label", t(chargerSearchDestination ? "chargers_destination_map" : "chargers_map"));
    if (!chargerMap) {
        chargerMap = L.map(container, { scrollWheelZoom: false, zoomControl: false });
        L.control.zoom({ zoomInTitle: "Nagyítás", zoomOutTitle: "Kicsinyítés" }).addTo(chargerMap);
        chargerMap.on("resize", fitChargerMap);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 19,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        }).addTo(chargerMap);
        chargerMapMarkers = L.layerGroup().addTo(chargerMap);
    }
    chargerMapMarkers.clearLayers();
    const carPosition = [origin.latitude, origin.longitude];
    const carLabel = document.createElement("span");
    const originLabel = chargerSearchDestination ? chargerSearchDestination.address : t("location_label");
    carLabel.textContent = originLabel;
    L.marker(carPosition, {
        title: originLabel,
        icon: L.divIcon({ className: "charger-map-marker car", html: "&#9670;", iconSize: [32, 32], iconAnchor: [16, 16] })
    }).bindPopup(carLabel).addTo(chargerMapMarkers);
    const positions = [carPosition];
    const priceColors = chargerPriceColors(chargers);
    chargers.forEach((charger, index) => {
        const position = [charger.lat, charger.lng];
        positions.push(position);
        const popup = document.createElement("div");
        const name = document.createElement("strong");
        name.textContent = charger.name;
        const details = document.createElement("a");
        details.href = `#charger-result-${index + 1}`;
        details.textContent = t("chargers_map_details");
        popup.append(name, document.createElement("br"), details);
        const badge = document.createElement("span");
        badge.className = "charger-map-price";
        badge.textContent = String(index + 1);
        badge.style.backgroundColor = priceColors[index];
        L.marker(position, {
            title: charger.name,
            icon: L.divIcon({ className: "charger-map-marker", html: badge, iconSize: [32, 32], iconAnchor: [16, 16] })
        }).bindPopup(popup).addTo(chargerMapMarkers);
    });
    chargerMapPositions = positions;
    chargerMap.invalidateSize();
    fitChargerMap();
}

async function chargerGeocodeAddress(address) {
    if (chargerAddressCache.has(address)) return chargerAddressCache.get(address);
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("q", address);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");
    const locations = await chargerFetchJson(url);
    const position = { latitude: Number(locations[0]?.lat ?? Number.NaN), longitude: Number(locations[0]?.lon ?? Number.NaN) };
    if (!NearbyChargers.validPosition(position)) throw new Error(t("chargers_address_not_found"));
    chargerAddressCache.set(address, position);
    return position;
}

async function chargerDrivingDistances(car, candidates) {
    if (!candidates.length) return [];
    const coordinates = [car, ...candidates.map(charger => charger.position)].map(position => `${position.longitude},${position.latitude}`).join(";");
    const url = `https://router.project-osrm.org/table/v1/driving/${coordinates}?sources=0&annotations=distance`;
    const result = await chargerFetchJson(url);
    if (result.code !== "Ok" || !Array.isArray(result.distances?.[0]) ||
        result.distances[0].length !== candidates.length + 1) throw new Error(t("route_failed"));
    return result.distances[0].slice(1).map(distance => typeof distance === "number" && Number.isFinite(distance) ? distance / 1000 : null);
}

function chargerResultMetrics(charger, money) {
    const values = [
        ["chargers_driving", `${formatNumber(charger.drivingKm)} km`],
        ["chargers_energy_price", charger.pricePerKwh === null ? t("chargers_price_unknown") : `${money(charger.pricePerKwh)}/kWh`],
        ["chargers_availability", t(charger.openNow === true ? "chargers_open" : "chargers_unknown")]
    ];
    return values;
}

function renderChargerResults(chargers) {
    const list = chargerElements["charger-list"];
    list.replaceChildren();
    const money = value => new Intl.NumberFormat(getLocale(), { style: "currency", currency: chargerCatalog.currency, maximumFractionDigits: 1 }).format(value);
    for (const charger of chargers) {
        const article = document.createElement("article");
        article.id = `charger-result-${list.children.length + 1}`;
        article.className = "charger-item";
        const identity = document.createElement("div");
        const heading = document.createElement("h3");
        heading.textContent = charger.name;
        const operator = document.createElement("p");
        operator.textContent = [charger.operatorName, charger.county].filter(Boolean).join(" \u00b7 ");
        const tags = document.createElement("p");
        tags.className = "charger-tags";
        tags.textContent = t(charger.acceptsBankCard ? "chargers_card_yes" : "chargers_card_no");
        const connectors = document.createElement("p");
        connectors.textContent = [...new Set((charger.connectors || []).map(connector => {
            const power = connector.powerKw ? ` ${formatNumber(connector.powerKw)} kW` : "";
            return `${connector.type === "Unknown" ? t("chargers_unknown") : connector.type}${power}`;
        }))].join(", ");
        identity.append(heading, operator, tags, connectors);
        const metrics = document.createElement("dl");
        metrics.className = "charger-metrics";
        for (const [label, value] of chargerResultMetrics(charger, money)) {
            const group = document.createElement("div");
            const term = document.createElement("dt");
            term.textContent = t(label);
            const description = document.createElement("dd");
            description.textContent = value;
            group.append(term, description);
            metrics.append(group);
        }
        const fees = document.createElement("p");
        fees.className = "charger-fees";
        fees.textContent = [
            ["chargers_start_fee", charger.extraFees?.startFee], ["chargers_card_hold", charger.extraFees?.startBlock],
            ["chargers_idle_fee", charger.extraFees?.idle], ["chargers_parking_fee", charger.extraFees?.parking]
        ].filter(([, value]) => typeof value === "number" && Number.isFinite(value) && value >= 0)
            .map(([key, value]) => `${t(key)}: ${money(value)}`).join(" \u00b7 ") || t("chargers_fees_unknown");
        const links = document.createElement("div");
        links.className = "link-row";
        const origin = chargerSearchDestination?.position ?? chargerLocation;
        const directions = document.createElement("a");
        directions.href = `https://www.google.com/maps/dir/?api=1&origin=${origin.latitude},${origin.longitude}&destination=${charger.lat},${charger.lng}&travelmode=driving`;
        directions.textContent = t("chargers_directions");
        directions.target = "_blank";
        directions.rel = "noopener noreferrer";
        const appleDirections = document.createElement("a");
        appleDirections.href = `https://maps.apple.com/?saddr=${origin.latitude},${origin.longitude}&daddr=${charger.lat},${charger.lng}&dirflg=d`;
        appleDirections.textContent = t("chargers_directions_apple");
        appleDirections.target = "_blank";
        appleDirections.rel = "noopener noreferrer";
        const details = document.createElement("a");
        details.href = `https://elmob.hu/otpr?charger=${encodeURIComponent(charger.id)}`;
        details.textContent = t("chargers_details");
        details.target = "_blank";
        details.rel = "noopener noreferrer";
        const calculator = document.createElement("a");
        calculator.href = calculatorUrl(charger);
        calculator.textContent = t("chargers_calculator");
        links.append(calculator, directions, appleDirections, details);
        article.append(identity, metrics, fees, links);
        list.append(article);
    }
    renderChargerMap(chargers);
}

async function chargerSearchOrigin() {
    const address = chargerElements["charger-address"].value.trim();
    if (address) {
        chargerMessage("charger-search-status", t("chargers_geocoding"));
        try { chargerSearchDestination = { address, position: await chargerGeocodeAddress(address) }; }
        catch { throw new Error(t("chargers_address_failed")); }
    }
    const origin = chargerSearchDestination?.position ?? chargerLocation;
    if (!NearbyChargers.validPosition(origin)) throw new Error(t("location_missing"));
    return origin;
}

async function findNearbyChargers() {
    chargerElements["charger-list"].replaceChildren();
    chargerSearchDestination = null;
    renderChargerMap([]);
    if (!chargerCatalog) return;
    let origin;
    try { origin = await chargerSearchOrigin(); }
    catch (error) {
        chargerMessage("charger-search-status", error.message, true);
        return;
    }
    renderChargerMap([]);
    chargerMessage("charger-search-status", t("chargers_routing"));
    const radius = Number(chargerElements["charger-radius"].value);
    const nearby = NearbyChargers.candidates(chargerCatalog, origin, null, radius, radius, 0, chargerElements["charger-connector"].value)
        .filter(charger => !chargerElements["charger-card-only"].checked || charger.acceptsBankCard);
    const selected = NearbyChargers.shortlist(nearby).map(charger => ({ ...charger, budgetKm: Infinity }));
    try {
        const distances = await chargerDrivingDistances(origin, selected);
        const ranked = NearbyChargers.rankReachable(selected, distances);
        renderChargerResults(ranked);
        const resultKeys = ["chargers_none", "chargers_found"];
        chargerMessage("charger-search-status", t(resultKeys[Number(ranked.length > 0)], {
            address: chargerSearchDestination?.address,
            count: ranked.length, checked: selected.length, total: nearby.length
        }));
    } catch {
        chargerMessage("charger-search-status", t("chargers_routing_failed"), true);
    }
}

async function chargerAction(action) {
    if (chargerBusy) return;
    chargerBusy = true;
    const controls = [chargerElements["refresh-location"], chargerElements["refresh-catalog"],
        ...chargerElements["charger-filters"].elements];
    controls.forEach(control => { control.disabled = true; });
    document.querySelector(".charger-results").setAttribute("aria-busy", "true");
    try { await action(); }
    catch (error) { chargerMessage("charger-warning", error.message, true); }
    finally {
        chargerBusy = false;
        controls.forEach(control => { control.disabled = false; });
        document.querySelector(".charger-results").setAttribute("aria-busy", "false");
    }
}

chargerElements["charger-filters"].addEventListener("submit", event => {
    event.preventDefault();
    void chargerAction(findNearbyChargers);
});
chargerElements["refresh-location"].addEventListener("click", () => {
    void loadChargerLocation().then(found => {
        if (!found) return;
        chargerElements["charger-address"].value = "";
        void chargerAction(findNearbyChargers);
    });
});
chargerElements["refresh-catalog"].addEventListener("click", openChargerRefreshDialog);
chargerElements["charger-refresh-cancel"].addEventListener("click", () => chargerElements["charger-refresh-dialog"].close());
chargerElements["charger-detail-close"].addEventListener("click", () => chargerElements["charger-detail-dialog"].close());
chargerElements["charger-refresh-form"].addEventListener("submit", event => {
    event.preventDefault();
    const selected = id => [...chargerElements[id].querySelectorAll("input:checked")].map(input => input.value);
    const preferences = { chargerTypes: selected("charger-types"), chargerCounties: selected("charger-counties") };
    chargerElements["charger-refresh-dialog"].close();
    void chargerAction(async () => {
        chargerMessage("charger-warning", "");
        await loadChargerCatalog(true, preferences);
        await findNearbyChargers();
    });
});
document.addEventListener("DOMContentLoaded", () => {
    void loadChargerLocation().then(found => {
        if (found && !chargerElements["charger-address"].value.trim()) void chargerAction(findNearbyChargers);
    });
    void chargerAction(async () => {
        const cached = await readChargerCache();
        if (cached) {
            await setChargerCatalog(cached.catalog, cached.fetchedAt, "source_cache", !cached.catalog.compact);
            if (chargerLocation) await findNearbyChargers();
        } else {
            openChargerRefreshDialog();
        }
    });
});