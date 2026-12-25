// POST records a visit; GET only reads the shared page total. Never retry the POST.
const endpoint = "https://busuanzi.9420.ltd/api";
const perTabKey = (article: string) => `article-views:v1:${article}`;
const validCount = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

type Visit = { key: string; count: number | null; stale: boolean; busy: boolean };
type Result = { count: number | null; mayRead: boolean };

export function installArticleViews(win: Window, doc: Document, request: typeof fetch = fetch) {
    let active: Visit | null = null;
    const selector = "output[data-article-views]";
    const format = new Intl.NumberFormat("zh-CN");

    function previous(key: string): number | null {
        try {
            const raw = win.sessionStorage.getItem(perTabKey(key));
            const count: unknown = raw === null ? null : JSON.parse(raw);
            return validCount(count) ? count : null;
        } catch { return null; } // Storage can be blocked or corrupt. Tracking does not depend on it.
    }

    function render(node: HTMLOutputElement, visit: Visit | null) {
        let text = "—";
        if (visit && visit.count !== null) {
            text = format.format(visit.count) + (visit.stale ? "（上次）" : "");
        }
        node.textContent = text;
        node.setAttribute("aria-busy", String(visit?.busy ?? false));
    }

    async function query(key: string, method: "POST" | "GET"): Promise<Result> {
        const abort = new AbortController();
        const timeout = win.setTimeout(() => abort.abort(), method === "POST" ? 6500 : 10000);
        try {
            const response = await request(endpoint, {
                method, headers: { "x-bsz-referer": key }, credentials: "omit",
                referrerPolicy: "origin", cache: "no-store", redirect: "error", signal: abort.signal,
            });
            if (!response.ok) {
                // Respect client errors, rate limits, and explicit server backoff.
                return { count: null, mayRead: response.status >= 500 && !response.headers.has("Retry-After") };
            }
            const result = await response.json();
            const n = result?.data?.page_pv;
            return { count: result?.success === true && validCount(n) ? n : null, mayRead: true };
        } catch {
            return { count: null, mayRead: true };
        } finally { win.clearTimeout(timeout); }
    }

    async function record(visit: Visit) {
        let result = await query(visit.key, "POST");
        if (result.count === null && result.mayRead && active === visit) {
            // The write might already have been committed; a read is the only safe recovery.
            result = await query(visit.key, "GET");
        }
        if (active !== visit) return; // Old visits must not replace newer values, including the cache.
        if (result.count !== null) {
            visit.count = result.count;
            visit.stale = false;
            try { win.sessionStorage.setItem(perTabKey(visit.key), String(result.count)); } catch { /* optional */ }
        }
        visit.busy = false;
        const node = doc.querySelector<HTMLOutputElement>(selector);
        if (node?.dataset.articleViews === visit.key) render(node, visit);
    }

    function sync() {
        const node = doc.querySelector<HTMLOutputElement>(selector);
        const key = node?.dataset.articleViews;
        if (!key || !node) { active = null; return; }
        const url = new URL(key);
        const path = (value: string) => value.replace(/\/index\.html$/, "/").replace(/\/+$/, "");
        if (win.location.origin !== url.origin || path(win.location.pathname) !== path(url.pathname)) {
            active = null;
            render(node, null);
            return;
        }
        if (active?.key === key) { render(node, active); return; }
        active = null;
        if (doc.visibilityState !== "visible" || (doc as Document & { prerendering?: boolean }).prerendering) return;
        const visit: Visit = { key, count: previous(key), stale: true, busy: true };
        active = visit;
        render(node, visit);
        void record(visit);
    }

    doc.addEventListener("swup:page:view", sync);
    doc.addEventListener("visibilitychange", sync);
    doc.addEventListener("prerenderingchange", sync);
    win.addEventListener("pageshow", event => {
        if (event.persisted) active = null;
        sync();
    });
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", sync, { once: true });
    else sync();
}
