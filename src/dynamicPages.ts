import { STATUS_CLASSES, statusName } from "./content";
import { MAX_DYNAMIC_DELAY_MS, MAX_DYNAMIC_HEADERS } from "./dynamicConfig";
import { SITE_URL, codeBlock, copyButton, escapeHtml, renderLayout } from "./layout";
import { STATUS_TEXT } from "./statusCodes";

const NAV = [
  { href: "/#try", label: "Try it" },
  { href: "/#endpoints", label: "Endpoints" },
  { href: "/dynamic", label: "Dynamic" },
];

// Shared by both pages: the endpoints this browser created, keyed by ID.
// Tokens never leave the browser except in the Authorization header.
const STORE_SCRIPT = `
var STORE_KEY = "statuscode.dynamic";
function readStore() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || "{}") || {}; } catch (e) { return {}; }
}
function writeStore(s) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch (e) {}
}
function remember(id, token) {
  var s = readStore();
  s[id] = { token: token, savedAt: (s[id] && s[id].savedAt) || new Date().toISOString() };
  writeStore(s);
}
function forget(id) {
  var s = readStore();
  delete s[id];
  writeStore(s);
}
function classOf(status) { return "c" + String(status).charAt(0); }
`;

// 1xx can't be sent by a Worker, so the editor only offers 200–599.
function renderStatusOptions(selected: number): string {
  return STATUS_CLASSES.filter((group) => group.key !== "1xx")
    .map(
      (group) =>
        `<optgroup label="${group.key} ${escapeHtml(group.name)}">${group.codes
          .map((c) => `<option value="${c}"${c === selected ? " selected" : ""}>${c} ${escapeHtml(statusName(c))}</option>`)
          .join("")}</optgroup>`
    )
    .join("");
}

// ---------------------------------------------------------------------------
// /dynamic — create an endpoint and list the ones made in this browser
// ---------------------------------------------------------------------------

const INDEX_SCRIPT = `
(function () {
  ${STORE_SCRIPT}
  var createBtn = document.getElementById("d-create");
  var createErr = document.getElementById("d-create-error");
  createBtn.addEventListener("click", function () {
    createBtn.disabled = true;
    createBtn.textContent = "Creating…";
    createErr.hidden = true;
    fetch("/api/dynamic", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
      .then(function (res) {
        return res.json().then(function (data) {
          if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
          remember(data.id, data.token);
          location.href = "/dynamic/edit/" + data.id + "#token=" + encodeURIComponent(data.token);
        });
      })
      .catch(function (err) {
        createErr.textContent = "Couldn't create an endpoint: " + err.message;
        createErr.hidden = false;
        createBtn.disabled = false;
        createBtn.textContent = "Create endpoint";
      });
  });

  var list = document.getElementById("d-list");
  var listWrap = document.getElementById("d-mine");
  var store = readStore();
  var ids = Object.keys(store).sort().reverse();
  if (ids.length === 0) return;
  listWrap.hidden = false;

  ids.forEach(function (id) {
    var li = document.createElement("li");
    li.className = "mine-row";
    var pill = document.createElement("span");
    pill.className = "code-num c1";
    pill.textContent = "…";
    var text = document.createElement("div");
    text.className = "mine-text";
    var link = document.createElement("a");
    link.href = "/dynamic/edit/" + id + "#token=" + encodeURIComponent(store[id].token);
    link.textContent = id;
    link.className = "mine-id";
    var meta = document.createElement("p");
    meta.className = "muted small";
    meta.textContent = "Loading…";
    text.appendChild(link);
    text.appendChild(meta);
    var forgetBtn = document.createElement("button");
    forgetBtn.type = "button";
    forgetBtn.className = "btn btn-small";
    forgetBtn.textContent = "Forget";
    forgetBtn.title = "Remove from this list. The endpoint itself keeps working.";
    forgetBtn.addEventListener("click", function () {
      forget(id);
      li.remove();
      if (!list.children.length) listWrap.hidden = true;
    });
    li.appendChild(pill);
    li.appendChild(text);
    li.appendChild(forgetBtn);
    list.appendChild(li);

    fetch("/api/dynamic/" + id, { headers: { authorization: "Bearer " + store[id].token }, cache: "no-store" })
      .then(function (res) {
        if (res.status === 404) { pill.textContent = "—"; meta.textContent = "Expired or deleted"; return; }
        if (res.status === 401) { pill.textContent = "—"; meta.textContent = "Saved token no longer works"; return; }
        return res.json().then(function (data) {
          var c = data.config;
          pill.textContent = c.status;
          pill.className = "code-num " + classOf(c.status);
          var parts = [];
          if (c.delayMs) parts.push(c.delayMs + " ms delay");
          if (c.failureRate) parts.push(Math.round(c.failureRate * 1000) / 10 + "% fail with " + c.failureStatus);
          parts.push("updated " + new Date(data.updatedAt).toLocaleString());
          meta.textContent = parts.join(" · ");
        });
      })
      .catch(function () { meta.textContent = "Couldn't load"; });
  });
})();
`;

export function renderDynamicIndexPage(): string {
  const main = `
      <section class="page-head">
        <div class="wrap narrow">
          <p class="eyebrow">Dynamic endpoints</p>
          <h1 class="page-title">Your own endpoint, with settings you can change.</h1>
          <p class="lede">Get a URL like <code>${SITE_URL}/dynamic/<em>{id}</em></code>, point a monitor or webhook at it, then change its status code, delay, headers, or body without changing the URL. Changes apply to the next request.</p>
          <div class="hero-cta">
            <button type="button" class="btn btn-primary" id="d-create">Create endpoint</button>
          </div>
          <p id="d-create-error" class="form-error" role="alert" hidden></p>
          <ul class="trust">
            <li>No signup</li>
            <li>Any method, any sub-path</li>
            <li>Deleted after 30 days unused</li>
          </ul>
        </div>
      </section>

      <section class="section section-tight" id="d-mine" hidden aria-labelledby="mine-title">
        <div class="wrap narrow">
          <h2 id="mine-title">Endpoints in this browser</h2>
          <p class="section-lede">Edit links are saved in this browser only. Copy an endpoint&rsquo;s edit link to manage it from somewhere else.</p>
          <ul class="mine-list" id="d-list"></ul>
        </div>
      </section>

      <section class="section section-alt" aria-labelledby="dyn-faq-title">
        <div class="wrap narrow">
          <h2 id="dyn-faq-title">How it works</h2>
          <div class="faq">
            <div>
              <h3>Who can change my endpoint?</h3>
              <p>Anyone with its edit link. The link has a secret token after the <code>#</code>, which browsers never send to the server. The endpoint URL itself can be shared safely: it only returns the response you configured.</p>
            </div>
            <div>
              <h3>What can I configure?</h3>
              <p>Status code (200&ndash;599), a delay of up to ${MAX_DYNAMIC_DELAY_MS / 1000} seconds, up to ${MAX_DYNAMIC_HEADERS} response headers, a response body, and a failure rate that returns a different status for some percentage of requests.</p>
            </div>
            <div>
              <h3>How long does it last?</h3>
              <p>Until you delete it, or 30 days after it was last requested or edited.</p>
            </div>
            <div>
              <h3>Can I script it?</h3>
              <p>Yes. Everything on the edit page is also available as a JSON API:</p>
              ${codeBlock(`curl -X POST ${SITE_URL}/api/dynamic \\\n  -d '{"status":200,"delayMs":1000}'\n\ncurl -X PATCH ${SITE_URL}/api/dynamic/{id} \\\n  -H "authorization: Bearer {token}" \\\n  -d '{"status":503}'`)}
            </div>
          </div>
        </div>
      </section>`;

  return renderLayout({
    title: "Dynamic endpoints — statuscode.app",
    description:
      "Create a test endpoint with its own URL, then change its HTTP status code, delay, headers, and body at any time. Useful for testing uptime monitors, retries, and webhooks.",
    path: "/dynamic",
    nav: NAV,
    main,
    script: INDEX_SCRIPT,
  });
}

// ---------------------------------------------------------------------------
// /dynamic/edit/{id} — the settings editor
// ---------------------------------------------------------------------------

function editScript(id: string): string {
  return `
(function () {
  ${STORE_SCRIPT}
  var ID = ${JSON.stringify(id)};
  var API = "/api/dynamic/" + ID;
  var STATUS_TEXT = ${JSON.stringify(STATUS_TEXT)};
  var MAX_HEADERS = ${MAX_DYNAMIC_HEADERS};
  var $ = function (s) { return document.getElementById(s); };

  // Show the URL as this browser reaches it (the server may see a different
  // host behind a proxy or in wrangler dev).
  var endpointUrl = location.origin + "/dynamic/" + ID;
  $("d-url").textContent = endpointUrl;
  $("d-copy-url").setAttribute("data-copy", endpointUrl);

  // ---- Token: from #token=..., else from this browser's saved list ----
  var token = null;
  var m = /[#&]token=([^&]+)/.exec(location.hash);
  if (m) {
    token = decodeURIComponent(m[1]);
    remember(ID, token);
    // Keep the token out of the address bar, history, and screenshots.
    history.replaceState(null, "", location.pathname + location.search);
  } else {
    var saved = readStore()[ID];
    if (saved) token = saved.token;
  }

  var locked = $("d-locked"), lockedForm = $("d-token-form"), lockedErr = $("d-token-error");
  var editor = $("d-editor");

  function showLocked(message) {
    editor.hidden = true;
    locked.hidden = false;
    lockedErr.textContent = message || "";
    lockedErr.hidden = !message;
    $("d-token").focus();
  }

  lockedForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var value = $("d-token").value.trim();
    var tm = /[#&]token=([^&]+)/.exec(value);
    token = tm ? decodeURIComponent(tm[1]) : value;
    if (token) load();
  });

  function api(method, body) {
    var init = { method: method, cache: "no-store", headers: { authorization: "Bearer " + token } };
    if (body !== undefined) {
      init.headers["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    return fetch(API, init);
  }

  // ---- Form fields ----
  var statusIn = $("d-status"), delayIn = $("d-delay");
  var customBody = $("d-custom-body"), bodyIn = $("d-body");
  var headerList = $("d-headers"), addHeaderBtn = $("d-add-header");
  var rateIn = $("d-rate"), failStatusIn = $("d-fail-status");
  var saveBtn = $("d-save"), saveState = $("d-save-state"), form = $("d-form");

  function ensureOption(select, code) {
    if (select.querySelector('option[value="' + code + '"]')) return;
    var opt = document.createElement("option");
    opt.value = code;
    opt.textContent = code + (STATUS_TEXT[code] ? " " + STATUS_TEXT[code] : "");
    select.insertBefore(opt, select.firstChild);
  }

  function syncBody() {
    bodyIn.disabled = !customBody.checked;
    var phrase = STATUS_TEXT[statusIn.value] || "";
    bodyIn.placeholder = customBody.checked ? "Response body" : (phrase ? "Returns the reason phrase: " + phrase : "Returns an empty body");
  }

  function addHeaderRow(name, value) {
    var row = document.createElement("div");
    row.className = "header-row";
    var n = document.createElement("input");
    n.type = "text"; n.placeholder = "Header name"; n.value = name || ""; n.setAttribute("aria-label", "Header name");
    n.autocomplete = "off"; n.spellcheck = false;
    var v = document.createElement("input");
    v.type = "text"; v.placeholder = "Value"; v.value = value || ""; v.setAttribute("aria-label", "Header value");
    v.autocomplete = "off"; v.spellcheck = false;
    var rm = document.createElement("button");
    rm.type = "button"; rm.className = "icon-btn"; rm.textContent = "×";
    rm.setAttribute("aria-label", "Remove header"); rm.title = "Remove header";
    rm.addEventListener("click", function () { row.remove(); syncHeaders(); markDirty(); });
    row.appendChild(n); row.appendChild(v); row.appendChild(rm);
    headerList.appendChild(row);
    syncHeaders();
    return n;
  }
  function syncHeaders() {
    var count = headerList.children.length;
    addHeaderBtn.disabled = count >= MAX_HEADERS;
    $("d-headers-empty").hidden = count > 0;
  }
  addHeaderBtn.addEventListener("click", function () { addHeaderRow().focus(); markDirty(); });

  function fill(config) {
    ensureOption(statusIn, config.status);
    ensureOption(failStatusIn, config.failureStatus);
    statusIn.value = String(config.status);
    delayIn.value = config.delayMs ? String(config.delayMs) : "";
    customBody.checked = config.body !== null;
    bodyIn.value = config.body || "";
    headerList.innerHTML = "";
    Object.keys(config.headers).forEach(function (k) { addHeaderRow(k, config.headers[k]); });
    syncHeaders();
    rateIn.value = config.failureRate ? String(Math.round(config.failureRate * 10000) / 100) : "";
    failStatusIn.value = String(config.failureStatus);
    syncBody();
  }

  function read() {
    var headers = {};
    Array.prototype.forEach.call(headerList.children, function (row) {
      var inputs = row.querySelectorAll("input");
      var name = inputs[0].value.trim();
      if (name) headers[name] = inputs[1].value;
    });
    var rate = parseFloat(rateIn.value);
    return {
      status: parseInt(statusIn.value, 10),
      delayMs: parseInt(delayIn.value, 10) || 0,
      headers: headers,
      body: customBody.checked ? bodyIn.value : null,
      failureRate: isNaN(rate) ? 0 : rate / 100,
      failureStatus: parseInt(failStatusIn.value, 10),
    };
  }

  var dirty = false;
  function setSaveState(text, kind) {
    saveState.textContent = text;
    saveState.className = "save-state" + (kind ? " " + kind : "");
  }
  function markDirty() {
    dirty = true;
    setSaveState("Unsaved changes", "dirty");
  }
  form.addEventListener("input", markDirty);
  statusIn.addEventListener("change", syncBody);
  customBody.addEventListener("change", function () { syncBody(); if (customBody.checked) bodyIn.focus(); });
  window.addEventListener("beforeunload", function (e) { if (dirty) { e.preventDefault(); e.returnValue = ""; } });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!form.reportValidity()) return;
    saveBtn.disabled = true;
    setSaveState("Saving…");
    api("PUT", read())
      .then(function (res) {
        return res.json().then(function (data) {
          if (res.status === 401) { showLocked("Your edit token is no longer valid."); return; }
          if (!res.ok) { setSaveState(data.error || ("Error " + res.status), "error"); return; }
          fill(data.config);
          dirty = false;
          setSaveState("Saved. Applies to the next request.", "ok");
        });
      })
      .catch(function (err) { setSaveState("Couldn't save: " + err.message, "error"); })
      .then(function () { saveBtn.disabled = false; });
  });

  // ---- Edit link + delete ----
  function editLink() { return location.origin + "/dynamic/edit/" + ID + "#token=" + encodeURIComponent(token); }

  $("d-delete").addEventListener("click", function () {
    if (!confirm("Delete this endpoint? Its URL will start returning 404.")) return;
    api("DELETE").then(function (res) {
      if (res.status === 204 || res.status === 404) {
        dirty = false;
        forget(ID);
        location.href = "/dynamic";
      } else {
        setSaveState("Couldn't delete (HTTP " + res.status + ")", "error");
      }
    });
  });

  // ---- Test request ----
  var testForm = $("d-test"), sendBtn = $("d-send"), methodIn = $("d-method");
  var result = $("d-result"), statusOut = $("d-r-status"), timeOut = $("d-r-time");
  var headersOut = $("d-r-headers"), bodyOut = $("d-r-body");
  testForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var started = performance.now();
    sendBtn.disabled = true;
    sendBtn.textContent = "Sending…";
    result.hidden = false;
    result.className = "result pending";
    statusOut.textContent = dirty ? "Waiting… (unsaved changes aren't applied yet)" : "Waiting for response…";
    timeOut.textContent = "";
    headersOut.textContent = "";
    bodyOut.textContent = "";
    fetch("/dynamic/" + ID, { method: methodIn.value, cache: "no-store" })
      .then(function (res) {
        return res.text().then(function (body) {
          result.className = "result " + classOf(res.status);
          statusOut.textContent = res.status + " " + (STATUS_TEXT[res.status] || res.statusText || "");
          timeOut.textContent = Math.round(performance.now() - started) + " ms";
          var lines = [];
          res.headers.forEach(function (v, k) { lines.push(k + ": " + v); });
          headersOut.textContent = lines.join("\\n");
          bodyOut.textContent = body === "" ? "(empty body)" : body;
        });
      })
      .catch(function (err) {
        result.className = "result c5";
        statusOut.textContent = "Request failed";
        bodyOut.textContent = String(err);
      })
      .then(function () {
        sendBtn.disabled = false;
        sendBtn.textContent = "Send request";
      });
  });

  // ---- Load ----
  function load() {
    if (!token) { showLocked(); return; }
    api("GET").then(function (res) {
      if (res.status === 401) { forget(ID); showLocked("That edit token doesn't match this endpoint."); return; }
      if (res.status === 404) { forget(ID); location.reload(); return; }
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json().then(function (data) {
        remember(ID, token);
        fill(data.config);
        dirty = false;
        setSaveState("");
        $("d-copy-edit").setAttribute("data-copy", editLink());
        $("d-updated").textContent = "Last saved " + new Date(data.updatedAt).toLocaleString();
        locked.hidden = true;
        editor.hidden = false;
      });
    }).catch(function (err) { showLocked("Couldn't load settings: " + err.message); });
  }
  load();
})();
`;
}

export function renderDynamicEditPage(id: string, origin: string): string {
  const endpointUrl = `${origin}/dynamic/${id}`;
  const main = `
      <section class="page-head page-head-compact">
        <div class="wrap">
          <p class="eyebrow"><a href="/dynamic">Dynamic endpoints</a></p>
          <h1 class="page-title">Edit endpoint</h1>
          <div class="url-row url-row-lg">
            <code class="url" id="d-url">${escapeHtml(endpointUrl)}</code>
            ${copyButton(endpointUrl, "Copy endpoint URL", "d-copy-url")}
          </div>
          <p class="muted small">Answers every HTTP method, including sub-paths like <code>/dynamic/${id}/webhooks/stripe</code>.</p>
        </div>
      </section>

      <section class="section section-tight">
        <div class="wrap">
          <div class="tester-card locked-card" id="d-locked" hidden>
            <h2 class="card-title">Enter your edit link</h2>
            <p class="muted">This browser doesn&rsquo;t have the edit token for this endpoint. Paste the edit link you saved when you created it, or just the token.</p>
            <form id="d-token-form" class="token-form" autocomplete="off">
              <label class="field">
                <span>Edit link or token</span>
                <input id="d-token" type="text" spellcheck="false" required>
              </label>
              <button class="btn btn-primary" type="submit">Unlock</button>
            </form>
            <p id="d-token-error" class="form-error" role="alert" hidden></p>
          </div>

          <div class="editor-grid" id="d-editor" hidden>
            <form id="d-form" class="tester-card" autocomplete="off" novalidate>
              <div class="tester-head">
                <span class="card-title">Response settings</span>
                <span class="muted small" id="d-updated"></span>
              </div>

              <div class="fields fields-2">
                <label class="field">
                  <span>Status code</span>
                  <select id="d-status">${renderStatusOptions(200)}</select>
                </label>
                <label class="field">
                  <span>Delay (ms)</span>
                  <input id="d-delay" type="number" min="0" max="${MAX_DYNAMIC_DELAY_MS}" step="100" placeholder="0">
                </label>
              </div>

              <fieldset class="group">
                <legend>Body</legend>
                <label class="check"><input type="checkbox" id="d-custom-body"> Return a custom body</label>
                <textarea id="d-body" rows="6" spellcheck="false" disabled></textarea>
                <p class="hint">Ignored for 204, 205, and 304, which can&rsquo;t have a body. Set a <code>Content-Type</code> header below to match.</p>
              </fieldset>

              <fieldset class="group">
                <legend>Headers</legend>
                <div id="d-headers" class="header-list"></div>
                <p id="d-headers-empty" class="hint">No custom headers.</p>
                <button type="button" class="btn btn-small" id="d-add-header">Add header</button>
              </fieldset>

              <fieldset class="group">
                <legend>Random failures</legend>
                <div class="fields fields-2">
                  <label class="field">
                    <span>Failure rate (%)</span>
                    <input id="d-rate" type="number" min="0" max="100" step="any" placeholder="0">
                  </label>
                  <label class="field">
                    <span>Failure status</span>
                    <select id="d-fail-status">${renderStatusOptions(500)}</select>
                  </label>
                </div>
                <p class="hint">This share of requests gets the failure status (with its reason phrase as the body) instead of the response above. Useful for testing retries and flaky-service alerts.</p>
              </fieldset>

              <div class="form-actions">
                <button class="btn btn-primary" id="d-save" type="submit">Save changes</button>
                <span id="d-save-state" class="save-state" role="status" aria-live="polite"></span>
              </div>
            </form>

            <div class="editor-side">
              <div class="tester-card">
                <div class="tester-head"><span class="tester-title">Test it</span><span class="muted small">Sends a real request</span></div>
                <form id="d-test" class="test-row">
                  <label class="field field-method">
                    <span>Method</span>
                    <select id="d-method">
                      <option>GET</option><option>POST</option><option>PUT</option>
                      <option>PATCH</option><option>DELETE</option><option>HEAD</option>
                    </select>
                  </label>
                  <button class="btn btn-primary" id="d-send" type="submit">Send request</button>
                </form>
                <div id="d-result" class="result" hidden aria-live="polite">
                  <div class="result-status"><span class="pill" id="d-r-status"></span><span id="d-r-time" class="muted small"></span></div>
                  <details>
                    <summary>Response headers</summary>
                    <pre id="d-r-headers"></pre>
                  </details>
                  <div class="result-label">Body</div>
                  <pre id="d-r-body"></pre>
                </div>
              </div>

              <div class="tester-card">
                <span class="card-title">Access</span>
                <p class="muted small side-copy">Anyone with the edit link can change or delete this endpoint. It&rsquo;s saved in this browser; copy it to edit from somewhere else.</p>
                <div class="side-actions">
                  <button type="button" class="btn" id="d-copy-edit" data-copy="">Copy edit link</button>
                  <button type="button" class="btn btn-danger" id="d-delete">Delete endpoint</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>`;

  return renderLayout({
    title: "Edit endpoint — statuscode.app",
    description: "Change the status code, delay, headers, and body this dynamic endpoint returns.",
    path: `/dynamic/edit/${id}`,
    nav: NAV,
    main,
    script: editScript(id),
    noindex: true,
  });
}

export function renderDynamicNotFoundPage(): string {
  const main = `
      <section class="page-head">
        <div class="wrap narrow">
          <p class="eyebrow"><a href="/dynamic">Dynamic endpoints</a></p>
          <h1 class="page-title">Endpoint not found</h1>
          <p class="lede">It may have been deleted, or it expired after 30 days without requests or edits.</p>
          <div class="hero-cta"><a class="btn btn-primary" href="/dynamic">Create a new endpoint</a></div>
        </div>
      </section>`;
  return renderLayout({
    title: "Endpoint not found — statuscode.app",
    description: "This dynamic endpoint doesn't exist.",
    path: "/dynamic",
    nav: NAV,
    main,
    noindex: true,
  });
}
