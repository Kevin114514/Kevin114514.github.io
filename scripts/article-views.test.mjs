import test from "node:test";
import assert from "node:assert/strict";
import { installArticleViews } from "../src/utils/article-views.ts";

const site = "https://kevin114514.github.io";
const tick = () => new Promise(resolve => setImmediate(resolve));
function sharedService() {
    const counts = new Map();
    return async (url, options) => {
        assert.equal(url, "https://busuanzi.9420.ltd/api");
        assert.equal(options.method, "POST");
        assert.equal(options.credentials, "omit");
        const key = options.headers["x-bsz-referer"];
        const n = (counts.get(key) || 0) + 1;
        counts.set(key, n);
        return Response.json({ success: true, data: { page_pv: n } });
    };
}
function storage() {
    const values = new Map();
    return { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, String(v)) };
}
function browser({ path = "/posts/sample/", article = "/posts/sample/", origin = site, visibility = "visible", service = sharedService(), session = storage(), readyState = "complete", timers = { setTimeout, clearTimeout } } = {}) {
    const win = new EventTarget(), doc = new EventTarget();
    let node, calls = 0;
    Object.assign(win, timers, { sessionStorage: session });
    Object.assign(doc, { readyState, visibilityState: visibility, querySelector: () => node });
    function place(path, article) {
        win.location = new URL(path, origin);
        node = article ? { dataset: { articleViews: site + article }, textContent: "—", setAttribute(key, value) { this[key] = value; } } : null;
    }
    place(path, article);
    installArticleViews(win, doc, (...args) => { calls++; return service(...args); });
    return { win, doc, get node() { return node; }, get calls() { return calls; },
        go(path, article) { place(path, article); doc.dispatchEvent(new Event("swup:page:view")); },
    };
}

test("independent browsers and a refresh share a per-article total", async () => {
    const service = sharedService();
    const first = browser({ service }); await tick(); assert.equal(first.node.textContent, "1");
    const second = browser({ service, path: "/posts/sample/?from=home#body" }); await tick(); assert.equal(second.node.textContent, "2");
    const refreshed = browser({ service }); await tick(); assert.equal(refreshed.node.textContent, "3");
    const other = browser({ service, path: "/posts/other/", article: "/posts/other/" }); await tick(); assert.equal(other.node.textContent, "1");
});
test("first load, page events, tab focus, query and hash do not duplicate a visit; re-entry counts", async () => {
    const b = browser({ path: "/", article: null }); assert.equal(b.calls, 0);
    b.go("/posts/sample/", "/posts/sample/"); b.win.dispatchEvent(new Event("pageshow"));
    b.doc.dispatchEvent(new Event("visibilitychange")); b.go("/posts/sample/?q=1#part", "/posts/sample/");
    await tick(); assert.equal(b.calls, 1); assert.equal(b.node.textContent, "1");
    b.go("/archive/", null); b.go("/posts/sample/", "/posts/sample/"); await tick();
    assert.equal(b.calls, 2); assert.equal(b.node.textContent, "2");
    b.win.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })); await tick();
    assert.equal(b.node.textContent, "3");
});
test("previews, lists and hidden documents are not recorded", async () => {
    for (const origin of ["http://127.0.0.1:4321", "https://example.invalid"]) {
        const b = browser({ origin }); assert.equal(b.calls, 0); assert.equal(b.node.textContent, "—");
    }
    const hidden = browser({ visibility: "hidden" }); assert.equal(hidden.calls, 0);
    hidden.doc.visibilityState = "visible"; hidden.doc.dispatchEvent(new Event("visibilitychange")); await tick();
    assert.equal(hidden.calls, 1); assert.equal(hidden.node.textContent, "1");
    for (const path of ["/", "/archive/", "/about/"]) { hidden.go(path, null); assert.equal(hidden.calls, 1); }
});
test("a delayed response cannot overwrite the next article", async () => {
    const pending = []; const b = browser({ service: () => new Promise(resolve => pending.push(resolve)) });
    b.go("/posts/b/", "/posts/b/");
    pending[1](Response.json({ success: true, data: { page_pv: 8 } })); await tick();
    pending[0](Response.json({ success: true, data: { page_pv: 99 } })); await tick();
    assert.equal(b.node.textContent, "8");
});
const ok = n => Response.json({ success: true, data: { page_pv: n } });

test("refresh retains the previous server value, then recovers with GET without counting twice", async () => {
    const session = storage(), trace = [];
    const first = browser({ session, service: async () => ok(47) }); await tick();
    assert.equal(first.node.textContent, "47");
    let finishRead;
    const b = browser({ session, readyState: "loading", service: async (_url, opts) => {
        trace.push(opts.method);
        if (opts.method === "POST") throw Error("response lost after counting");
        return new Promise(resolve => { finishRead = resolve; });
    } });
    b.doc.dispatchEvent(new Event("DOMContentLoaded")); b.win.dispatchEvent(new Event("pageshow"));
    assert.equal(b.node.textContent, "47"); assert.equal(b.node["aria-busy"], "true");
    await tick(); assert.deepEqual(trace, ["POST", "GET"]);
    finishRead(ok(48)); await tick(); b.doc.dispatchEvent(new Event("visibilitychange"));
    assert.equal(b.node.textContent, "48"); assert.deepEqual(trace, ["POST", "GET"]);
});

test("a first visit with an aborted POST can read a real zero without sending another POST", async () => {
    const trace = []; let expire;
    const b = browser({ timers: { setTimeout(fn) { expire = fn; return 1; }, clearTimeout() {} }, service: async (_url, opts) => {
        trace.push(opts.method);
        if (opts.method === "GET") return ok(0);
        return new Promise((_resolve, reject) => opts.signal.addEventListener("abort", () => reject(Error("timeout"))));
    } });
    expire(); await tick(); assert.deepEqual(trace, ["POST", "GET"]); assert.equal(b.node.textContent, "0");
});

test("offline refresh shows only the cached number and never borrows another article's value", async () => {
    const session = storage(), offline = async () => { throw Error("offline"); };
    browser({ session, service: async () => ok(5) }); await tick();
    const a = browser({ session, service: offline }); await tick();
    assert.equal(a.node.textContent, "5"); assert.equal(a.node["aria-busy"], "false");
    const b = browser({ session, service: offline, path: "/posts/b/", article: "/posts/b/" }); await tick();
    assert.equal(b.node.textContent, "—"); assert.equal(b.calls, 2);
});

test("failures are bounded; explicit access/rate limits cause no follow-up request", async () => {
    for (const [reply, methods] of [[() => { throw Error("offline"); }, ["POST", "GET"]], [() => new Response(null, { status: 429 }), ["POST"]], [() => new Response(null, { status: 403 }), ["POST"]], [() => Response.json({ success: false }), ["POST", "GET"]], [() => ok(-1), ["POST", "GET"]]]) {
        const trace = [];
        const b = browser({ service: async (_url, opts) => { trace.push(opts.method); return reply(); } });
        await tick(); b.doc.dispatchEvent(new Event("swup:page:view"));
        assert.equal(b.node.textContent, "—"); assert.equal(b.node["aria-busy"], "false"); assert.deepEqual(trace, methods);
    }
});

test("a late same-article response after leaving and returning cannot overwrite newer cache", async () => {
    const session = storage(), pending = [];
    const b = browser({ session, service: () => new Promise(resolve => pending.push(resolve)) });
    b.go("/", null); b.go("/posts/sample/", "/posts/sample/"); pending[1](ok(8)); await tick(); pending[0](ok(7)); await tick();
    const offline = browser({ session, service: async () => { throw Error(); } }); await tick();
    assert.equal(b.node.textContent, "8"); assert.equal(offline.node.textContent, "8");
});

test("disabled storage and corrupt cached values do not break live reporting", async () => {
    for (const session of [{ getItem() { throw Error(); }, setItem() { throw Error(); } }, { getItem: () => "broken", setItem() {} }]) {
        const b = browser({ session, service: async () => ok(2) }); await tick(); assert.equal(b.node.textContent, "2");
    }
});
