const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const chargers = require("./public/nearby-chargers-core.js");

function page(geolocation, fetch, loadAppConfig = false) {
    const elements = new Map();
    const document = {
        getElementById(id) {
            if (!elements.has(id)) elements.set(id, { value: "", classList: { toggle() {} }, addEventListener() {}, replaceChildren() {} });
            return elements.get(id);
        },
        addEventListener() {}
    };
    const context = vm.createContext({ document, navigator: { geolocation }, localStorage: {}, NearbyChargers: chargers,
        window: { location: { origin: "https://iasatan.github.io" } },
        fetch, AbortSignal, Intl, URL, setTimeout, clearTimeout, t: key => key, getLocale: () => "hu-HU" });
    if (loadAppConfig) vm.runInContext(fs.readFileSync(require.resolve("./public/app-config.js"), "utf8"), context);
    vm.runInContext(fs.readFileSync(require.resolve("./public/nearby-chargers.js"), "utf8"), context);
    return { context, elements };
}

test("browser location becomes the search origin and denial permits address search", async () => {
    const geo = { getCurrentPosition(success) { success({ coords: { latitude: 47.5, longitude: 19 } }); } };
    const { context, elements } = page(geo, async () => ({ ok: true, json: async () => [{ lat: "46.25", lon: "20.15" }] }));
    await context.loadChargerLocation();
    assert.equal((await context.chargerSearchOrigin()).latitude, 47.5);
    geo.getCurrentPosition = (success, reject) => reject(new Error("denied"));
    await context.loadChargerLocation();
    await assert.rejects(context.chargerSearchOrigin(), /location_missing/);
    elements.get("charger-address").value = "Szeged";
    assert.equal((await context.chargerSearchOrigin()).latitude, 46.25);
});

test("catalogue search applies radius and leaves driving distance unrestricted by vehicle range", () => {
    const origin = { latitude: 47.5, longitude: 19 };
    const catalog = { chargers: [
        { id: 1, name: "Near", lat: 47.5, lng: 19.01, usageType: "public", connectors: [] },
        { id: 2, name: "Far", lat: 47.5, lng: 20, usageType: "public", connectors: [] }
    ] };
    const selected = chargers.candidates(catalog, origin, null, 5, 5, 0).map(charger => ({ ...charger, budgetKm: Infinity }));
    assert.deepEqual(selected.map(charger => charger.id), [1]);
    assert.equal(chargers.rankReachable(selected, [8]).length, 1);
});

test("catalogue requests use this project's Worker origin", async () => {
    const requests = [];
    const { context } = page(null, async url => {
        requests.push(String(url));
        return { ok: true, json: async () => ({}) };
    }, true);
    await context.chargerPublicData("map-catalog/delta");
    assert.deepEqual(requests, ["https://nearby-chargers.satanadam.workers.dev/chargers/map-catalog/delta"]);
});

test("worker proxies only catalogue paths and serves assets", async () => {
    const source = fs.readFileSync(require.resolve("./worker.js"), "utf8");
    const { default: worker } = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
    const originalFetch = global.fetch;
    const requests = [];
    const env = { ASSETS: { fetch: async () => new Response("asset") } };
    try {
        global.fetch = async (url, options) => { requests.push([url, options]); return new Response("ok"); };
        for (const suffix of ["", "/delta"]) {
            const response = await worker.fetch(new Request(`https://example.test/chargers/map-catalog${suffix}?target=invalid`), env);
            assert.equal(response.status, 200);
            assert.equal(response.headers.get("access-control-allow-origin"), "*");
            assert.equal(requests.at(-1)[0], `https://olcsontoltok.hu/api/chargers/map-catalog${suffix}`);
            assert.equal(requests.at(-1)[1].redirect, "manual");
        }
        assert.equal((await worker.fetch(new Request("https://example.test/chargers/other"), env)).status, 404);
        assert.equal((await worker.fetch(new Request("https://example.test/chargers/map-catalog", { method: "POST" }), env)).status, 405);
        assert.equal((await worker.fetch(new Request("https://example.test/chargers/map-catalog", { method: "OPTIONS" }), env)).status, 204);
        assert.equal(await (await worker.fetch(new Request("https://example.test/"), env)).text(), "asset");
        global.fetch = async () => new Response(null, { status: 302, headers: { location: "https://elsewhere.test/" } });
        assert.equal((await worker.fetch(new Request("https://example.test/chargers/map-catalog"), env)).status, 502);
        global.fetch = async () => { throw new Error("offline"); };
        assert.equal((await worker.fetch(new Request("https://example.test/chargers/map-catalog"), env)).status, 502);
    } finally { global.fetch = originalFetch; }
});