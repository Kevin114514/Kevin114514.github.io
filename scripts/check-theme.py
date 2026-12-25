"""Regression check for Fuwari styles actually loaded by generated blog pages."""
from html.parser import HTMLParser
from pathlib import Path
import re
import sys
from urllib.parse import unquote, urljoin, urlsplit
from xml.etree import ElementTree


class Page(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.sheets, self.inline, self.nodes = [], [], {}
        self.stack, self.menu, self.text = [], {"desktop": [], "mobile": []}, {}
        self.icon_buttons = set()
        self.cover = self.counter = None
        self.has_article_body = False
        self.in_style = False
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        attr = dict(attrs)
        if tag == "link" and "stylesheet" in (attr.get("rel") or "").split():
            self.sheets.append(attr["href"])
        if tag == "style":
            self.in_style = True
        if "id" in attr:
            self.nodes[attr["id"]] = attr
        parents = [a for _, a in self.stack]
        ids = {a.get("id") for a in parents}
        if tag == "img" and "post-cover" in ids:
            self.cover = attr.get("src")
        if tag == "output" and "data-article-views" in attr:
            self.counter = attr["data-article-views"]
        if "data-pagefind-body" in attr and "data-pagefind-meta" not in attr:
            self.has_article_body = True
        if tag == "a" and "navbar" in ids:
            if "nav-menu-panel" in ids:
                self.menu["mobile"].append(attr.get("href"))
            elif any("md:flex" in a.get("class", "").split() for a in parents):
                self.menu["desktop"].append(attr.get("href"))
        if tag == "svg":
            self.icon_buttons.update(a.get("id") for t, a in self.stack if t == "button" and "id" in a)
        if tag not in {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}:
            self.stack.append((tag, attr))

    def handle_endtag(self, tag):
        if tag == "style":
            self.in_style = False
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break

    def handle_data(self, data):
        if self.in_style:
            self.inline.append(data)
        for _, a in self.stack:
            if "data-pagefind-body" in a:
                key = a.get("data-pagefind-meta", "body")
                self.text[key] = self.text.get(key, "") + data


def check(root, route):
    html = (root / route.strip("/") / "index.html").read_text(encoding="utf-8")
    page = Page(html)
    css = "\n".join(page.inline)
    for href in page.sheets:
        target = urlsplit(urljoin("https://blog.invalid" + route, href))
        if target.netloc != "blog.invalid":
            continue
        css += "\n" + (root / target.path.lstrip("/")).read_text(encoding="utf-8")

    # Match a class and one of its defining declarations, not a name in @apply or var().
    rules = {
        "card background": r"\.card-base\s*\{[^}]*background-color:\s*var\(--card-bg\)",
        "button layout": r"\.btn-plain\s*\{[^}]*display:\s*flex",
        "floating panel": r"\.float-panel\s*\{[^}]*background-color:\s*var\(--float-panel-bg\)",
        "closed panel": r"\.float-panel-closed\s*\{[^}]*pointer-events:\s*none",
        "text colors": r"\.text-90\s*\{[^}]*color:",
        "load animation": r"\.onload-animation\s*\{[^}]*animation:",
        "light palette": r":root\s*\{[^}]*--card-bg:",
        "dark palette": r":root\.dark\s*\{[^}]*--card-bg:",
        "accent color": r"--primary:\s*oklch\(",
        "page color": r"--page-bg:\s*oklch\(",
        "card radius": r"--radius-large:\s*1rem",
        "desktop links": r"\.md\\:flex\s*\{[^}]*display:\s*flex",
        "mobile toggle breakpoint": r"\.md\\:\\!hidden\s*\{[^}]*display:\s*none\s*!important",
    }
    missing = [name for name, pattern in rules.items() if not re.search(pattern, css)]
    if missing:
        raise ValueError(f"{route}: missing compiled styles: {', '.join(missing)}")
    for node in ("navbar", "nav-menu-switch", "nav-menu-panel", "display-settings-switch", "display-setting", "search-bar", "search-switch", "scheme-switch"):
        if node not in page.nodes:
            raise ValueError(f"{route}: missing #{node}")
    desktop, mobile = page.menu["desktop"], page.menu["mobile"]
    if not desktop or desktop != mobile:
        raise ValueError(f"{route}: desktop and mobile menu destinations differ: {page.menu}")
    for href in desktop:
        if href.startswith("/") and not (root / href.strip("/") / "index.html").is_file():
            raise ValueError(f"{route}: missing navigation destination {href}")
    for node in ("nav-menu-switch", "display-settings-switch", "scheme-switch", "search-switch"):
        if node not in page.icon_buttons:
            raise ValueError(f"{route}: missing server-rendered icon in #{node}")
    if route.startswith("/posts/"):
        if not page.text.get("title", "").strip() or not page.has_article_body:
            raise ValueError(f"{route}: article title or body container missing")
        if not page.counter or unquote(urlsplit(page.counter).path) != route:
            raise ValueError(f"{route}: counter points to a different article")
        if page.cover:
            asset = urlsplit(urljoin("https://blog.invalid" + route, page.cover))
            if asset.netloc == "blog.invalid" and not (root / unquote(asset.path).lstrip("/")).is_file():
                raise ValueError(f"{route}: missing cover {page.cover}")
    print(f"{route}: theme, palettes, controls and navigation OK ({len(page.sheets)} linked stylesheets)")


if __name__ == "__main__":
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "dist")
    articles = {"/" + p.parent.relative_to(root).as_posix() + "/" for p in (root / "posts").rglob("index.html")}
    feed = ElementTree.parse(root / "rss.xml")
    feed_routes = [unquote(urlsplit(link.text or "").path) for link in feed.findall("./channel/item/link")]
    if len(feed_routes) != len(articles) or set(feed_routes) != articles:
        raise ValueError(f"RSS and generated article routes differ: {feed_routes} vs {sorted(articles)}")
    for route in ("/", "/archive/", "/about/", *sorted(articles)):
        check(root, route)
