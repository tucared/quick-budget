# Tailscale sign-in (PROTOTYPE)

Throwaway code, not installed anywhere. It answers one question: can Tailscale sign a person back in to Roam as who they already are, the owner included, after they cleared their browser?

Each person connects their Tailscale account once, signed in, at `/_pi-roam/sign-in/tailscale/`. After that, a signed-out browser that opens Roam gets a "Continue as" button. It makes no one new.

It trusts the `Tailscale-User-Login` header, so nothing but `tailscale serve` may reach Roam's port.

`npm install --ignore-scripts && npm run check` checks it. Roam refuses to install a folder that has `node_modules`: install a copy without it.
