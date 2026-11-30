const CATALOG_ORIGIN = "https://olcsontoltok.hu/api";
const CATALOG_PATH = /^\/chargers\/map-catalog(?:\/delta)?$/;
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Max-Age": "86400" };

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        if (!CATALOG_PATH.test(url.pathname)) {
            if (url.pathname.startsWith("/chargers/")) return new Response("Not found", { status: 404, headers: cors });
            return env.ASSETS.fetch(request);
        }
        if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
        if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers: cors });
        try {
            const upstream = await fetch(CATALOG_ORIGIN + url.pathname, {
                headers: { Accept: "application/json" }, redirect: "manual"
            });
            if (upstream.status >= 300 && upstream.status < 400) return new Response("Catalogue redirected unexpectedly", { status: 502, headers: cors });
            const headers = new Headers(upstream.headers);
            for (const [name, value] of Object.entries(cors)) headers.set(name, value);
            return new Response(upstream.body, { status: upstream.status, headers });
        } catch {
            return new Response("Catalogue unavailable", { status: 502, headers: cors });
        }
    }
};