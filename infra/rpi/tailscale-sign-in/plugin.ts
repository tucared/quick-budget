import { plugin } from "@earendil-works/pi-roam/v1";

export const tailscalePlugin = plugin("tucared.tailscale");
export const messages = tailscalePlugin.messages({ en: { title: "Tailscale" } });
