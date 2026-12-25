// Busuanzi's documented POST /api increments once and returns the server's per-page PV.
// Do not load the provider's tracking script as well, or each view would count twice.
const endpoint = "https://busuanzi.9420.ltd/api";

export function installArticleViews(win: Window, doc: Document, request: typeof fetch = fetch) {
    type Visit = { key: string; value: string; busy: boolean };
    let active: Visit | null = null;
    const selector = "output[data-article-views]";
    const format = new Intl.NumberFormat("zh-CN");

    function render(node: HTMLOutputElement, value: string, busy: boolean) {
        node.textContent = value;
        node.setAttribute("aria-busy", String(busy));
    }

    async function record(visit: Visit) {
        const abort = new AbortController();
        const timeout = win.setTimeout(() => abort.abort(), 6500);
        try {
            const response = await request(endpoint, {
                method: "POST",
                headers: { "x-bsz-referer": visit.key },
                credentials: "omit",
                referrerPolicy: "origin",
                cache: "no-store",
                redirect: "error",
                signal: abort.signal,
            });
            if (!response.ok) return;
            const result = await response.json();
            const count = result?.data?.page_pv;
            if (result?.success === true && Number.isSafeInteger(count) && count >= 0) {
                visit.value = format.format(count);
            }
        } catch {
            // A timeout may occur after the server increments. Never retry an ambiguous POST.
        } finally {
            win.clearTimeout(timeout);
            visit.busy = false;
            const node = doc.querySelector<HTMLOutputElement>(selector);
            if (active === visit && node?.dataset.articleViews === visit.key) {
                render(node, visit.value, false);
            }
        }
    }

    function sync() {
        const node = doc.querySelector<HTMLOutputElement>(selector);
        const key = node?.dataset.articleViews;
        if (!key || !node) { active = null; return; }
        // The generated canonical URL identifies the article, not the referring page,
        // visitor, query string, fragment, or preview address.
        const url = new URL(key);
        const path = (value: string) => value.replace(/\/index\.html$/, "/").replace(/\/+$/, "");
        if (win.location.origin !== url.origin || path(win.location.pathname) !== path(url.pathname)) {
            active = null;
            render(node, "—", false);
            return;
        }
        if (active?.key === key) { render(node, active.value, active.busy); return; }
        active = null;
        if (doc.visibilityState !== "visible" || (doc as Document & { prerendering?: boolean }).prerendering) return;
        const visit: Visit = { key, value: "—", busy: true };
        active = visit;
        render(node, visit.value, true);
        void record(visit);
    }

    // This module is mounted by the shared layout, including when entering from the home page.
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
