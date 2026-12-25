# Why conformance's real-model check (P2) failed on the owner's machine

**Answer:** the DNS server of this machine's internet connection doesn't answer IPv6 questions for names that have no IPv6 address. Each such lookup waits 10 seconds. Neither our sites, Chrome 159 nor Otari is at fault.

| Finding | Evidence (`evidence/`) |
| --- | --- |
| `api.otari.ai` and `api.github.com` have no IPv6 address. This connection's DNS server never answers that question; 1.1.1.1 says "none" in 0.18 s | `p2-dns.txt` |
| In the P2 visit the browser's CORS preflight really goes to Otari. With the wait, it takes 11 to 12 seconds instead of 0.8 | measured by hand, three tries |
| The checker allows a page about 15 seconds for its first model request, and then reports "the page sent no model request" | Q21, 24 Dec |
| **The same check with IPv4-only lookups passes on this machine:** the request is sent on the first visit | `p2-conformance-staging-ipv4.txt` |

No key was used and no model was called.

**It affects more than this check** on this connection: the first call to Otari in a journey can take 10 seconds longer, and so can GitHub. It may also explain some of the slow or failed connections seen during the production run; that isn't shown.

**Fix (the owner's choice; nothing was changed):** set the connection's DNS server to 1.1.1.1 or 8.8.8.8 in the network settings. Do it **before the Otari journeys**, or their times will include this wait.
