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
function browser({ path = "/test/", article = "/test/", origin = site, visibility = "visible", service = sharedService() } = {}) {
    const win = new EventTarget(), doc = new EventTarget();
    let node, calls = 0;
    Object.assign(win, { setTimeout, clearTimeout });
    Object.assign(doc, { readyState: "complete", visibilityState: visibility, querySelector: () => node });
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
    const second = browser({ service, path: "/test/?from=home#body" }); await tick(); assert.equal(second.node.textContent, "2");
    const refreshed = browser({ service }); await tick(); assert.equal(refreshed.node.textContent, "3");
    const other = browser({ service, path: "/posts/other/", article: "/posts/other/" }); await tick(); assert.equal(other.node.textContent, "1");
});
test("first load, page events, tab focus, query and hash do not duplicate a visit; re-entry counts", async () => {
    const b = browser({ path: "/", article: null }); assert.equal(b.calls, 0);
    b.go("/test/", "/test/"); b.win.dispatchEvent(new Event("pageshow"));
    b.doc.dispatchEvent(new Event("visibilitychange")); b.go("/test/?q=1#part", "/test/");
    await tick(); assert.equal(b.calls, 1); assert.equal(b.node.textContent, "1");
    b.go("/archive/", null); b.go("/test/", "/test/"); await tick();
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
test("failed or invalid responses show no fake zero and do not retry a write", async () => {
    for (const service of [async () => { throw Error("offline"); }, async () => new Response(null, { status: 429 }), async () => Response.json({ success: false }), async () => Response.json({ success: true, data: { page_pv: -1 } })]) {
        const b = browser({ service }); await tick(); b.doc.dispatchEvent(new Event("swup:page:view"));
        assert.equal(b.node.textContent, "—"); assert.equal(b.node["aria-busy"], "false"); assert.equal(b.calls, 1);
    }
});
