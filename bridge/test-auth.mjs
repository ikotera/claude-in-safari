// Connection-hardening checks against a RUNNING daemon (default :8787; set
// CIS_PORT to target another). Never prints the token.
//   node test-auth.mjs
import { WebSocket } from "ws";
import crypto from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { authHeaders, readToken, TOKEN_HEADER } from "./auth.mjs";

const PORT = process.env.CIS_PORT || "8787";
const URL = `ws://127.0.0.1:${PORT}`;
let failed = 0;

// Resolve to "open" or "rejected <status>" / "error <code>".
function attempt(headers) {
  return new Promise((resolve) => {
    const ws = new WebSocket(URL, { headers });
    const t = setTimeout(() => { ws.terminate(); resolve({ outcome: "timeout" }); }, 3000);
    ws.on("open", () => { clearTimeout(t); resolve({ outcome: "open", ws }); });
    ws.on("unexpected-response", (_req, res) => { clearTimeout(t); resolve({ outcome: `rejected ${res.statusCode}` }); ws.terminate(); });
    ws.on("error", (e) => { clearTimeout(t); resolve({ outcome: `error ${e.code || e.message}` }); });
  });
}

function check(name, got, wantPrefix) {
  const ok = got.startsWith(wantPrefix);
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${got}`);
}

if (!readToken()) { console.log("FAIL token file missing/invalid"); process.exit(1); }
const good = authHeaders();
const wrong = { [TOKEN_HEADER]: crypto.randomBytes(32).toString("hex") };

check("Origin: https://evil.example (正しいトークン付き)", (await attempt({ ...good, Origin: "https://evil.example" })).outcome, "rejected 403");
check("Host: evil.example:" + PORT + " (正しいトークン付き)", (await attempt({ ...good, Host: `evil.example:${PORT}` })).outcome, "rejected 403");
check("トークンなし", (await attempt({})).outcome, "rejected 401");
check("誤ったトークン", (await attempt(wrong)).outcome, "rejected 401");

const r = await attempt(good);
check("正しいトークン", r.outcome, "open");
if (r.ws) {
  const ws = r.ws;
  ws.send(JSON.stringify({ type: "hello", role: "mcp" }));
  const id = crypto.randomUUID();
  const reply = await new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), 8000);
    ws.on("message", (b) => { const m = JSON.parse(b.toString()); if (m.id === id) { clearTimeout(t); resolve(m); } });
    ws.send(JSON.stringify({ type: "tool", id, tool: "capabilities", params: {} }));
  });
  check("hello 後の tool(capabilities) 応答", reply && reply.ok ? `ok extensionConnected=${reply.result.extensionConnected}` : `no reply ${JSON.stringify(reply)}`, "ok");
  ws.close();
}

// MCP-mode child (what `claude -p --mcp-config` spawns) must still get through.
const transport = new StdioClientTransport({
  command: process.execPath, args: ["index.mjs", "mcp"],
  cwd: new globalThis.URL(".", import.meta.url).pathname,
  env: { ...process.env, CIS_PORT: PORT }, stderr: "ignore",
});
const client = new Client({ name: "test-auth", version: "0.0.0" });
await client.connect(transport);
const res = await client.callTool({ name: "safari_capabilities", arguments: {} });
const text = res.content?.[0]?.text || "";
let mcpOut;
try { const j = JSON.parse(text); mcpOut = `ok extensionConnected=${j.extensionConnected} version=${j.version}`; }
catch { mcpOut = `error ${text.slice(0, 120)}`; }
check("MCP モード子プロセス → safari_capabilities", mcpOut, "ok");
await client.close();

console.log(failed ? `FAILED ${failed}` : "ALL PASS");
process.exit(failed ? 1 : 0);
