# Claude in Safari

> **Claude in Chrome — but for Safari.** Open source, runs locally, uses your own key.

An open-source Safari extension that lets Claude *see and drive your browser*:
navigate, click, type, read pages, search the web, and complete multi-step tasks
— with a chat sidebar and per-action safety approval.

<!-- Replace with a real screen recording — this is the single most important asset.
     Record a 30–60s clip (e.g. "find the top-rated ramen near me and open its site"),
     save as docs/demo.gif, and it renders here. -->
![Claude in Safari demo](docs/demo.gif)

*Ask it in plain English — "find the best-rated coffee shop nearby and open its
website" — and watch it search, pick, and navigate in your own Safari window.*

---

### Why this exists
Safari has no "Claude in Chrome." So this brings the same idea to Safari — but
**open source** (audit every line), **local** (nothing leaves your Mac but the
model calls), and on **your own** Claude Code subscription *or* Anthropic API
key. No middleman, no reselling, no mystery backend.

It runs one of two "brains":

| Brain | Requirement | Cost |
|---|---|---|
| **Claude Code** | You have [Claude Code](https://claude.com/claude-code) + a Claude subscription | flat (your subscription) |
| **Anthropic API key** | Any Anthropic API key | per-token |

Pick either in the extension popup. Everything runs **locally on your Mac** — the
extension talks to a small local bridge; your keys live in your macOS Keychain.

> ⚠️ **This is community software, not affiliated with Anthropic or Apple.** It
> uses your *own* Claude Code / API key. It does not and cannot use anyone else's
> Claude subscription.

---

## What it can do

**33 tools**, including: `navigate`, tabs (open/close/switch), `read_page`
(text + accessibility tree), `screenshot` (incl. full-page), `click`, `type`,
`find`, `page_elements`, `scroll`, `hover`, `select`, `press_key`, back/forward,
`wait_for`, `get_element`, `highlight`, coordinate/computer-use clicks (via a
tiny signed helper + Accessibility), console/network capture, and web search
(Google / Maps / Shopping / News via [SerpAPI](https://serpapi.com)).

Plus: a **chat sidebar** (markdown, tool-activity cards, model picker, Stop),
**Ask-first mode** with per-action Allow/Deny approval, structured error codes,
and self-healing reconnect.

## Architecture

```
Sidebar / Claude Code  ─▶  local bridge daemon (:8787)  ─▶  Safari extension  ─▶  page
                             │
                             └─ brain: Claude Code (claude -p) OR Anthropic API loop
```

WebKit blocks `ws://localhost` from extension JS, so the extension reaches the
bridge through its **native messaging** handler (a signed macOS app extension).

## Requirements

- macOS + Safari 16.4+
- [Node.js](https://nodejs.org) 18+
- One brain: **Claude Code** *or* an **Anthropic API key**
- Xcode (to build the Safari app) + an Apple Developer ID (to sign/notarize;
  or build ad-hoc for local dev)
- Optional: a [SerpAPI](https://serpapi.com/manage-api-key) key for web search

## Install

```sh
git clone <your-fork-url> claude-in-safari && cd claude-in-safari

# 1) Bridge daemon + deps (add --mcp to register with Claude Code)
./scripts/setup.sh --mcp

# 2) Build & install the Safari app.
#    Set your own signing identity for a clean (notarized) install:
export CIS_SIGN_IDENTITY="Developer ID Application: Your Name (TEAMID)"
export CIS_ASC_KEY_ID=...  CIS_ASC_ISSUER=...  CIS_ASC_KEY_PATH=~/AuthKey_XXX.p8   # for notarization
export CIS_EXT_ID="com.yourname.claude-in-safari.Extension"
./scripts/build-and-install.sh
#    …or just `./scripts/build-and-install.sh` to build ad-hoc (dev): you'll need
#    Safari › Develop › "Allow Unsigned Extensions" (resets each launch).
```

Then in Safari: **Settings › Extensions → enable "Claude in Safari"** →
**"Always Allow on Every Website."** Open the popup to set your **Brain** and
optional **SerpAPI** key.

> **Building your own signed copy?** Change the bundle identifier in the Xcode
> project (currently a placeholder) and set `CIS_SIGN_IDENTITY` /
> `CIS_EXT_ID` to your own.

## Use it

- **Sidebar:** click the toolbar icon → *Open Claude Sidebar* → chat (e.g.
  *"find the best-rated coffee shop nearby and open its site"*).
- **Claude Code:** in a session, ask it to use the `safari_*` tools.

## Safety

- **Ask-first mode** holds consequential actions (navigation, form submit,
  screen clicks) for your Allow/Deny approval in the sidebar; fails safe.
- The extension can read/alter pages you're on — same trust model as any
  browser extension. Review the code; it's all here.
- Keys are stored in **macOS Keychain**, read only at call time, never logged.
- Coordinate/computer-use requires you to grant **Accessibility** to the helper.

### 中継（bridge）の接続認証（この fork での追加）

- `ws://127.0.0.1:8787` への接続は、WebSocket の upgrade 前に `bridge/auth.mjs` で検査する。`Origin` ヘッダー付き（ブラウザの Web ページ）は 403、`Host` が `127.0.0.1:<port>` / `localhost:<port>` 以外（DNS リバインド）は 403、`X-CIS-Token` ヘッダーが無い・違う場合は 401 で拒否する（比較は `crypto.timingSafeEqual`）。
- トークンは中継の初回起動時に 32 バイトの乱数（16 進）で作り、`~/Library/Application Support/Claude in Safari/bridge-token`（権限 0600）に保存する。作り直すときはこのファイルを消して中継を再起動する。`CIS_TOKEN_FILE` で場所を変えられる（Safari 拡張は既定の場所しか読めない）。
- Safari 拡張のネイティブ側（サンドボックス内の appex）は、エンタイトルメント `com.apple.security.temporary-exception.files.home-relative-path.read-only` でこのファイルだけを読み、ヘッダーに付けて接続する。ad-hoc 署名でも動く。MCP モード（`index.mjs mcp`）とテスト用スクリプトは同じファイルを読む。
- `scripts/setup.sh` は launchd の plist に `PATH` と `CIS_CLAUDE`（Claude Code CLI のパス。既定は `command -v claude`）を書く。`CIS_NODE`・`CIS_PATH` で node のパスと PATH を上書きできる。
- 動作確認: `cd bridge && node test-auth.mjs`（起動中の中継に対して拒否・許可と MCP 子プロセスの接続を確かめる）。

## Develop / test

```sh
cd bridge && ./run-tests.sh     # offline suites (hermetic)
node verify-live.mjs            # live vs real Safari (Safari open)
node verify-fixture.mjs         # end-to-end against a local fixture site
```

## License

MIT — see [LICENSE](LICENSE). Not affiliated with Anthropic or Apple.
