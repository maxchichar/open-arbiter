// Loaded with --import before a program that must never use the network: any attempt ends the process with
// status 97, even if the program would have caught the error. Node 24's --permission leaves the network open
// (Node 26 denies it too), and CI runs Node 24, so the test doesn't rely on the flag alone.
import net from "node:net";
import dgram from "node:dgram";
import dns from "node:dns";
import { writeSync } from "node:fs";

const refuse = (what) => () => { writeSync(2, `NETWORK USED: ${what}\n`); process.exit(97); };
net.Socket.prototype.connect = refuse("a connection"); // http, https, tls and fetch all end here
net.Server.prototype.listen = refuse("a listener");
for (const m of ["send", "bind", "connect"]) dgram.Socket.prototype[m] = refuse("a datagram");
for (const o of [dns, dns.promises]) for (const m of Object.keys(o)) if (/^(lookup|resolve|reverse)/.test(m)) o[m] = refuse("a name lookup");
