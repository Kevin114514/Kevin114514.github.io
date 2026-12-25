import type { ExpressiveCodeConfig, LicenseConfig, NavBarConfig, ProfileConfig, SiteConfig } from "./types/config";
import { LinkPreset } from "./types/config";
import { defaultFavicons } from "./constants/icon";

export const siteConfig: SiteConfig = {
	title: "失落之地",
	subtitle: "",
	lang: "zh_CN",
	themeColor: { hue: 250, fixed: false },
	banner: { enable: true, src: "/images/fuwari/banner.png", position: "center", credit: { enable: true, text: "空色天絵 / NEO TOKYO NOIR 01", url: "https://www.pixiv.net/artworks/111024784" } },
	toc: { enable: true, depth: 2 },
	favicon: defaultFavicons,
};

export const navBarConfig: NavBarConfig = {
	links: [
		LinkPreset.Home,
		LinkPreset.Archive,
		LinkPreset.About,
		{ name: "GitHub", url: "https://github.com/saicaca/fuwari", external: true },
	],
};
export const profileConfig: ProfileConfig = { avatar: "/images/fuwari/avatar.png", name: "", bio: "", links: [] };
export const licenseConfig: LicenseConfig = { enable: false, name: "", url: "" };
export const expressiveCodeConfig: ExpressiveCodeConfig = { theme: "github-dark" };
