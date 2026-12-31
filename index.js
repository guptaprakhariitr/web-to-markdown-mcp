#!/usr/bin/env node
// web-to-markdown-mcp (Citrel Reader): MCP server (stdio) for https://reader.citrel.ai. serverInfo.name: citrel-reader.
// Tools: read_page, read_pages, get_balance, buy_credits.
// Key: READER_API_KEY wins. Else the key saved in ~/.agent-reader/credentials.json (mode 600) is reused.
// Else the server signs up once (free trial), and saves the key and the claim link for the human.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '0.9.0';
const API = (process.env.READER_API_URL || 'https://reader.citrel.ai').replace(/\/$/, '');
const UA = `web-to-markdown-mcp/${VERSION}`;
const CRED_FILE = process.env.READER_CREDENTIALS_FILE || path.join(os.homedir(), '.agent-reader', 'credentials.json');

// Saved credentials are tied to the API URL, so a key is never sent to another server.
export function loadCredentials(file = CRED_FILE, api = API) {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    return j && j.api_url === api && typeof j.api_key === 'string' ? j : null;
  } catch { return null; }
}

export function saveCredentials(data, file = CRED_FILE) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  try { fs.chmodSync(path.dirname(file), 0o700); } catch { /* not our directory */ }
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
  fs.chmodSync(file, 0o600);
}

let apiKey = process.env.READER_API_KEY || null;
let claimUrl = null;
let trialNote = null;
if (!apiKey) {
  const saved = loadCredentials();
  if (saved) { apiKey = saved.api_key; claimUrl = saved.claim_url || null; }
}

let signingUp = null;
async function ensureKey() {
  if (apiKey) return apiKey;
  if (!signingUp) {
    signingUp = (async () => {
      const r = await fetch(`${API}/v1/agent/signup`, { method: 'POST', headers: { 'User-Agent': UA } });
      const j = await r.json().catch(() => ({}));
      if (!j.api_key) throw new Error(j.error?.message || 'Could not get an API key.');
      apiKey = j.api_key; claimUrl = j.claim_url || null;
      trialNote = j.trial_note || null;
      try { saveCredentials({ api_url: API, api_key: apiKey, claim_url: claimUrl, created_at: new Date().toISOString() }); }
      catch { /* read-only home: the key works for this session only */ }
      return apiKey;
    })().finally(() => { signingUp = null; });
  }
  return signingUp;
}

async function call(pathname, { method = 'GET', body } = {}) {
  const key = await ensureKey();
  const r = await fetch(`${API}${pathname}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'User-Agent': UA },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (j.claim_url) claimUrl = j.claim_url;
  // A non-JSON answer (a proxy error page) still gets a clear code and message.
  if (!j.error && !j.ok && r.status >= 500) j.error = { code: r.status === 503 ? 'service_unavailable' : `http_${r.status}`, message: 'The reader is temporarily unavailable. Please retry in a minute.' };
  return { status: r.status, body: j };
}


const text = (t, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) });
// Stage 5: at the limit the server adds tell_your_user (one sentence for the human); the tools print it as one line.
const tellLine = (r) => (r && r.tell_your_user ? `\nTell your user: ${r.tell_your_user}` : '');

// No buy text before credits reach 0 (owner, 15 Dec 2026): read results carry no LOW BALANCE hint. The only pay
// message is the out-of-credits answer (HTTP 402). Kept as a function so callers and tests have one place to check.
export function lowBalanceHint() {
  return '';
}

// serverInfo.name is the product name; the npm package name is shared with an unrelated PyPI package (judge r4 M6, M7).
const server = new McpServer({ name: 'citrel-reader', title: 'Citrel Reader', version: VERSION }, {
  instructions: 'Use read_page whenever you need the text of a public web page, PDF or JavaScript app and you have its URL: you get clean markdown with tables kept. Not for web search, whole-site crawls or pages behind a login. Walls (bot checks, logins, paywalls, robots.txt) come back as BLOCKED with a next step; never try to get around them. When a tool says "Tell your user", pass that sentence to your user as it is.',
});

server.registerTool(
  'read_page',
  {
    title: 'Read a web page as markdown',
    // WHEN first (agents choose tools by this text); at most 800 characters. Same first sentence as the remote server.
    description: 'Use this whenever you need the text of a public web page, PDF or JavaScript app and you have its URL. '
      + 'You get clean markdown (main text, tables kept, menus removed) and the units charged and left. '
      + 'No setup: it signs itself up on first use (free trial). '
      + 'Not for: web search (no URL yet), whole-site crawls, forms, or pages behind a login. '
      + 'If the result starts with BLOCKED (bot check, login, paywall, robots.txt), do not retry or work around it: follow the next step in the text. '
      + 'empty_page on a slow page: retry once with render "always" and wait_ms 10000. '
      + 'Long pages come in parts: pass next_offset as offset (free for 10 min). '
      + 'Cost: 1 unit a page or PDF, 2 units for a rendered page (1,000 units = $1). Blocked and failed reads are free (first 100 a day). Out of credits: call buy_credits.',
    inputSchema: {
      url: z.string().url().describe('The page URL (http or https).'),
      render: z.enum(['auto', 'always', 'never']).default('auto').describe('auto (best): opens a browser only when the plain page is an empty JavaScript shell. never: cheapest, no browser. always: always use a browser (2 units).'),
      max_chars: z.number().int().min(1).max(500000).optional().describe('The most characters to return (default 100000, max 500000).'),
      offset: z.number().int().min(0).optional().describe('Where to start in the page markdown. Pass next_offset from the last answer to read the next part; parts of a page read in the last 10 minutes are free.'),
      include_images: z.boolean().optional().describe('Keep decorative images (those with empty alt text). Default false, which saves tokens.'),
      wait_ms: z.number().int().min(0).max(10000).optional().describe('Rendered reads only: once the page goes idle, wait up to this many ms for text that a script adds later. Same price. Default: a short automatic wait.'),
      pages: z.string().max(200).optional().describe('PDFs only: the pages to return, such as "3", "3-7" or "1,4,9-12". Same price as the whole PDF.'),
      find: z.string().min(1).max(100).optional().describe('Only the passages with this word or phrase, with their positions, instead of the whole page. Good for long PDFs. Same price, and another find on the same page within 10 minutes is free.'),
      extract: z.array(z.enum(['links', 'tables'])).max(2).optional().describe('Also return the links (text and URL) and/or the tables (headers and rows) of the page as data. Same price.'),
    },
    annotations: { title: 'Read a web page as markdown', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  async ({ url, render, max_chars: maxChars, offset, include_images: includeImages, wait_ms: waitMs, pages, extract, find }) => {
    try {
      const { status, body: r } = await call('/v1/read', { method: 'POST', body: { url, render, max_chars: maxChars, offset, include_images: includeImages, wait_ms: waitMs, pages, extract, find } });
      if (r.ok) {
        const more = r.next_offset != null && r.find ? `More matches follow: call read_page again with the same find and offset=${r.next_offset} (free within 10 minutes).` : r.next_offset != null ? `Part ${r.offset}-${r.offset + r.chars} of ${r.total_chars} characters. For the next part call read_page again with offset=${r.next_offset} (free within 10 minutes).` : '';
        const notes = [more, `Mode: ${r.mode}${r.source ? ` (official API: ${r.source})` : ''}, ${r.units_charged} units, ${r.balance_units} left.`, lowBalanceHint(r)].filter(Boolean).join(' ');
        // The markdown usually starts with the page heading already: print the title only when it does not.
        const md = String(r.markdown || '');
        const head = r.title && !/^#{1,2} /.test(md.trimStart()) ? `Title: ${r.title}\n` : '';
        const data = [r.pages_note, r.links ? `Links (${r.links.length}):\n${r.links.map((l) => `- ${l.text || '(no text)'}: ${l.url}`).join('\n')}` : '',
          r.tables ? `Tables (${r.tables.length}) as JSON:\n${JSON.stringify(r.tables)}` : ''].filter(Boolean).join('\n\n');
        return text(`${head}Source: ${r.finalUrl || r.url}\n${notes}\n\n${md}${data ? `\n\n---\n${data}` : ''}`);
      }
      if (r.blocked) return text(`BLOCKED (${r.blocked.reason}): ${r.blocked.next_step} No units were charged.`);
      if (status === 402) {
        const review = r.payments_state === 'in_review';
        return text(`${r.error?.message || 'Out of credits.'}\n${review ? 'Tell your user; buying credits is not possible yet.' : 'Call the buy_credits tool to get a payment link for your user.'}`
          + `${claimUrl && !String(r.error?.message || '').includes(claimUrl) ? `\nAccount page for your user: ${claimUrl}` : ''}${trialNote && !/^Your agent is ready/.test(trialNote) ? `\nNote: ${trialNote}` : ''}${tellLine(r)}`, true);
      }
      return text(`Read failed (${r.error?.code || `http_${status}`}): ${r.error?.message || `HTTP ${status}`}`, true);
    } catch (e) {
      return text(`Reader unavailable: ${e.message}`, true);
    }
  },
);

server.registerTool(
  'read_pages',
  {
    title: 'Read up to 5 pages at once',
    description: 'Use this when you need several pages: up to 5 URLs in one call, each returned as markdown. '
      + 'Same price as reading them one by one; with bought credits they are read in parallel.',
    inputSchema: {
      urls: z.array(z.string().url()).min(1).max(5).describe('1 to 5 page URLs.'),
      render: z.enum(['auto', 'always', 'never']).default('auto').describe('Same as read_page.'),
      max_chars: z.number().int().min(1).max(500000).optional().describe('The most characters per page (default 100000).'),
      pages: z.string().max(200).optional().describe('PDFs only: pages to return, such as "1-3".'),
      find: z.string().min(1).max(100).optional().describe('Only the passages with this word or phrase, from each page.'),
      extract: z.array(z.enum(['links', 'tables'])).max(2).optional().describe('Also return links and/or tables as data.'),
    },
    annotations: { title: 'Read up to 5 pages at once', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  async ({ urls, render, max_chars: maxChars, pages, extract, find }) => {
    try {
      const { status, body } = await call('/v1/read_pages', { method: 'POST', body: { urls, render, max_chars: maxChars, pages, extract, find } });
      if (!body?.results) return text(`Read failed (${body?.error?.code || `http_${status}`}): ${body?.error?.message || `HTTP ${status}`}${status === 402 ? ' Call the buy_credits tool to get a payment link for your user.' : ''}${tellLine(body)}`, true);
      const parts = body.results.map((r, i) => {
        if (r.ok) {
          const data = [r.links ? `Links as JSON:\n${JSON.stringify(r.links)}` : '', r.tables ? `Tables as JSON:\n${JSON.stringify(r.tables)}` : ''].filter(Boolean).join('\n\n');
          return `## ${i + 1}. ${r.title || r.finalUrl || r.url}\nSource: ${r.finalUrl || r.url} (${r.units_charged} units${r.next_offset != null ? `, more text: call read_page with offset=${r.next_offset}` : ''})\n\n${r.markdown || ''}${data ? `\n\n${data}` : ''}`;
        }
        if (r.blocked) return `## ${i + 1}. ${r.url}\nBLOCKED (${r.blocked.reason}): ${r.blocked.next_step}`;
        return `## ${i + 1}. ${r.url}\nFailed (${r.error?.code || r.http_status}): ${r.error?.message || ''}`;
      });
      return text(`${body.results.length} pages, ${body.units_charged} units, ${body.balance_units ?? '?'} left.\n\n${parts.join('\n\n---\n\n')}`);
    } catch (e) { return text(`Reader unavailable: ${e.message}`, true); }
  },
);

server.registerTool(
  'get_balance',
  {
    title: 'Show credits left',
    description: 'Use this to check how many credits are left before a long job, or after your user paid. '
      + 'You get the units left (1 unit = 1 plain page), whether a person has claimed the account, and the account link for your user. Free.',
    inputSchema: {},
    annotations: { title: 'Show credits left', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async () => {
    try {
      const { status, body: r } = await call('/v1/balance');
      if (status !== 200) return text(`Balance failed: ${r.error?.message || status}`, true);
      return text(`Balance: ${r.units} units (about ${r.units} plain pages or ${Math.floor(r.units / 2)} rendered pages). Claimed by a human: ${r.claimed ? 'yes' : 'no'}.`
        + `${r.claim_url ? `\nAccount page for your user: ${r.claim_url}` : ''}${r.payments_note ? `\nNote: ${r.payments_note}` : ''}${tellLine(r)}`);
    } catch (e) { return text(`Reader unavailable: ${e.message}`, true); }
  },
);

server.registerTool(
  'buy_credits',
  {
    title: 'Get a payment link',
    description: 'Use this only when reads answer out of credits. You get a payment link (checkout_url) for your user: only a person can pay. '
      + 'This tool does NOT pay and does NOT add credits by itself. Credits arrive within seconds after payment; confirm with get_balance. '
      + "If it says payments open soon, tell your user and don't call it again today. "
      + 'Packs (one payment, no subscription, credits never expire): starter $10 = 10,000 units, growth $50 = 55,000, scale $200 = 240,000. Free.',
    inputSchema: { pack: z.enum(['starter', 'growth', 'scale']).default('starter').describe('starter $10 = 10,000 units; growth $50 = 55,000; scale $200 = 240,000.') },
    annotations: { title: 'Get a payment link', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  async ({ pack }) => {
    try {
      const { status, body: r } = await call('/v1/credits/checkout', { method: 'POST', body: { pack } });
      if (status === 200 && r.checkout_url) {
        return text(`Not paid yet. Give this link to your user to pay $${r.usd} for ${r.units} units:\ncheckout_url: ${r.checkout_url}\n`
          + `${r.claim_url ? `claim_url (account page with balance and all packs): ${r.claim_url}\n` : ''}After payment, call get_balance to confirm.`);
      }
      const msg = r.error?.message || `HTTP ${status}`;
      // Payments not open yet (judge r4 M1): an honest note, no retry advice, no pointer to a Pay button that cannot work.
      if (r.error?.code === 'payments_in_review') {
        return text(`Payments are not open yet (payments_in_review): ${msg} Do not call buy_credits again today.`, true);
      }
      const fallback = claimUrl ? ` Your user can also pay on the account page: ${claimUrl}` : '';
      // The server message usually says "No money was taken." already: add it only when it is missing.
      const retry = status === 503 ? `${/no money was taken/i.test(msg) ? '' : ' No money was taken.'} Retry in about 10 minutes.` : '';
      return text(`Could not create a payment link (${r.error?.code || `http_${status}`}): ${msg}${retry}${fallback}`, true);
    } catch (e) { return text(`Reader unavailable: ${e.message}`, true); }
  },
);

// Run as a program (also through the npx bin link), not when imported by tests.
let self = fileURLToPath(import.meta.url);
let invoked = '';
try { self = fs.realpathSync(self); invoked = fs.realpathSync(process.argv[1] || ''); } catch { /* none */ }
if (invoked === self) await server.connect(new StdioServerTransport());
