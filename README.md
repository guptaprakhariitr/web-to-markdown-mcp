# web-to-markdown-mcp (Citrel Reader)

**When to use it:** whenever your agent needs the text of a public web page, PDF or JavaScript app and has its URL.

**What you get:** the page as clean markdown (main text first, tables kept, menus removed), plus the units charged and left. A browser opens only when the page needs JavaScript. If a page has a bot check, a login, a paywall or a robots.txt rule, your agent gets the reason and a next step. It never gets around those walls, and blocked reads are free.

**Start in one step:** add the server (below). There is no signup step: on first use it signs itself up with a free trial (no forms, no human). No MCP client? `GET https://reader.citrel.ai/r/<url>` returns the page as markdown with no key (free reads a day per network). Example: `curl https://reader.citrel.ai/r/https://example.com`.

**Price:** free reads each day without a key, then a free trial key, then pay per use: $1 per 1,000 pages or PDFs ($2 per 1,000 when a page needs a browser). One-time packs from $10, no subscription.

**Limits:** 1 URL per `read_page` call, up to 5 per `read_pages` call; up to 500,000 characters per answer (longer pages come in parts); 1 read at once per trial key, 5 after the first payment. A person is needed only when the free reads run out: then the tools give one sentence to pass to them, with the account link.

**Scope:** you give it a public URL. No URL yet? Let your agent search first, then read the results here. A page behind a login, a paywall or a bot check comes back free, with the reason.

This is the MCP server for [Citrel Reader](https://reader.citrel.ai/). Version 0.9.0. The MCP server name (`serverInfo.name`) is `citrel-reader`. Heads-up: a different PyPI package is also called `web-to-markdown-mcp`. That one isn't ours; this is the npm package. Measured pass rates and read times: https://reader.citrel.ai/benchmark. Comparison with other readers on 24 public pages (open code): https://github.com/guptaprakhariitr/url-to-markdown-facts-benchmark. Instructions for agents: https://reader.citrel.ai/for-agents.

[![web-to-markdown-mcp MCP server](https://glama.ai/mcp/servers/guptaprakhariitr/web-to-markdown-mcp/badges/score.svg)](https://glama.ai/mcp/servers/guptaprakhariitr/web-to-markdown-mcp)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-guptaprakhariitr-web-to-markdown-mcp-f05b6592/badge.svg)](https://www.tensorblock.co/mcp/servers/github-guptaprakhariitr-web-to-markdown-mcp-f05b6592)


This repo holds the small MCP client that is also on npm. It calls the hosted Citrel Reader service: the URLs you read are sent to `reader.citrel.ai`. The service itself is not open source.

## Get started with Claude Code

Paste this into Claude Code (or Cursor):

```text
Add the Citrel Reader MCP server to this project with `claude mcp add web-to-markdown -- npx -y web-to-markdown-mcp`
(in Cursor, add it to .cursor/mcp.json instead). Then read https://reader.citrel.ai/llms.txt, use read_page on
https://example.com to check it works, and tell me my balance with get_balance.
```

## Set it up

```json
{ "mcpServers": { "citrel-reader": { "command": "npx", "args": ["-y", "web-to-markdown-mcp"] } } }
```

No Node? The same tools from our PyPI package [citrel-reader](https://pypi.org/project/citrel-reader/): `claude mcp add citrel-reader -- uvx citrel-reader`

### One-click install

| Client | npm server (no key needed) | Remote server (`https://reader.citrel.ai/mcp`, 20 free reads a day with no key) |
|---|---|---|
| Cursor | [Add to Cursor](https://reader.citrel.ai/install#npm) | [Add to Cursor](https://reader.citrel.ai/install#remote) |
| VS Code | [Add to VS Code](https://insiders.vscode.dev/redirect/mcp/install?name=citrel-reader&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22web-to-markdown-mcp%22%5D%7D) | [Add to VS Code](https://insiders.vscode.dev/redirect/mcp/install?name=citrel-reader&config=%7B%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Freader.citrel.ai%2Fmcp%22%7D) |

The Cursor buttons are on https://reader.citrel.ai/install (READMEs drop `cursor://` links). The remote links work without a key. When the free reads for the day run out, your client asks you to sign in.

Remote server, by hand: `{ "url": "https://reader.citrel.ai/mcp" }` (VS Code also needs `"type": "http"`). To use a key, add `"headers": { "Authorization": "Bearer YOUR_API_KEY" }`; get one with `curl -s -X POST https://reader.citrel.ai/v1/agent/signup`.

There's no signup step for you. The first time a tool runs, the server signs itself up and gets a key with a free trial. It saves the key and the claim link in `~/.agent-reader/credentials.json` (file mode 600, folder mode 700) and reuses them after a restart.

Would you rather not install anything? Use the remote server at `https://reader.citrel.ai/mcp`. It needs no key for the free reads each day. Setup for each client is in the [docs](https://reader.citrel.ai/docs#mcp).

| Env | What it does |
|---|---|
| `READER_API_KEY` | Optional. Uses this key. It wins over the saved file and is never written to disk. |
| `READER_CREDENTIALS_FILE` | Optional. Saves the key somewhere else. |
| `READER_API_URL` | Optional. The API base URL (default `https://reader.citrel.ai`). A saved key is only used with the URL it was made for. |

## Tools

| Tool | What it does | Cost |
|---|---|---|
| `read_page` `{url, render, max_chars, offset, include_images, wait_ms, pages, find, extract}` | Returns the page as markdown. `render` is `auto` (default), `never` or `always`. `wait_ms` (0 to 10,000) waits for text that a script adds later (rendered reads only, same price). Long pages come in parts of `max_chars` (default 100,000), and the answer gives you the next `offset`. `pages` (PDFs only, such as `"3-7"`) returns only those pages. `find` returns only the passages with a word or phrase, with their positions; another `find` on the same page within 10 minutes is free. `extract: ["links", "tables"]` also returns links and tables as data, same price. `BLOCKED (...)` means a wall: don't retry, follow the next step. npm packages, Stack Overflow questions, GitHub files, issues and pull requests, and crates.io crates are read through their official APIs. | Plain page 1 unit, PDF 1, rendered page 2. Other parts of the same page within 10 minutes: 0. Blocked, failed or empty: 0 (first 100 a day). |
| `read_pages` `{urls, render, max_chars, pages, find, extract}` | Up to 5 URLs in one call, web pages and PDFs mixed. Each comes back as markdown, or only the passages with `find`. A page that fails says why; the others still arrive. | Same as `read_page`, for each page |
| `get_balance` | Units left, whether the account is claimed, and the account link for your user. | Free |
| `buy_credits` `{pack}` | A payment link (`checkout_url`) and the account link (`claim_url`) for your user. It doesn't pay by itself. Until payments open it says so (`payments_in_review`): tell your user and don't retry today. | Free |

Tool annotations: `read_page`, `read_pages` and `get_balance` are read-only (`readOnlyHint: true`). `buy_credits` isn't read-only and is open-world, because it creates a payment link. Server card: https://reader.citrel.ai/.well-known/mcp.json

## Try it on Glama

The [Glama listing](https://glama.ai/mcp/servers/guptaprakhariitr/web-to-markdown-mcp) shows the server's tools and quality score, and lets you try it in the MCP Inspector before you install it.

## Pricing

You won't see any payment prompts until the free pages run out. Then the tools tell you, with the account link for your user. 1,000 units = $1 (plain pages). Packs: starter $10 = 10,000 units, growth $50 = 55,000, scale $200 = 240,000. There's no subscription, and credits don't expire. Only a person can pay, on a hosted checkout page.

Docs for agents: https://reader.citrel.ai/llms.txt · OpenAPI: https://reader.citrel.ai/openapi.json · Terms: https://reader.citrel.ai/terms · Contact: reachout@citrel.ai
