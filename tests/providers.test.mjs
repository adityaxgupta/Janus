import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";

const source = readFileSync(new URL("../providers.js", import.meta.url), "utf8");
const { PROVIDERS, chat, connectionFor, listModels, normalizeEndpoint } = await import(`data:text/javascript,${encodeURIComponent(source)}`);

const KEY = "sk-test-secret-123";
const HELLO = "Héllo, 世界";
let server;
let origin;
let requests;
let reply;

before(async () => {
    server = createServer(async (request, response) => {
        let body = "";
        for await (const chunk of request) {
            body += chunk;
        }
        const seen = { method: request.method, url: request.url, headers: request.headers, body: body && JSON.parse(body) };
        requests.push(seen);
        await reply(seen, response);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
    server.closeAllConnections();
    server.close();
});

beforeEach(() => {
    requests = [];
});

const local = (extra) => ({ id: "custom_1", name: "Box", baseUrl: `${origin}/v1`, key: KEY, model: "m", anthropic: false, ...extra });
const claude = (extra) => local({ id: "anthropic", name: "Anthropic", anthropic: true, ...extra });
const send = (status, body, type = "application/json") => (request, response) => {
    response.writeHead(status, { "Content-Type": type }).end(typeof body === "string" ? body : JSON.stringify(body));
};
const stream = (body) => send(200, body, "text/event-stream");
const events = (...items) => items.map((item) => `data: ${typeof item === "string" ? item : JSON.stringify(item)}\n\n`).join("");
const delta = (fields, finish = null) => ({ choices: [{ index: 0, delta: fields, finish_reason: finish }] });

async function ask(connection, options) {
    const pieces = [];
    for await (const piece of chat(connection, { system: "Be brief.", messages: [{ role: "user", content: "Hi" }], ...options })) {
        pieces.push(piece);
    }
    return {
        pieces,
        text: pieces.map((piece) => piece.text ?? "").join(""),
        reasoning: pieces.map((piece) => piece.reasoning ?? "").join("")
    };
}

async function failureOf(promise) {
    const error = await promise.then(() => assert.fail("expected an error"), (caught) => caught);
    assert.ok(!error.message.includes(KEY), error.message);
    return error.message;
}

test("the provider list is complete and in order", () => {
    assert.deepEqual(PROVIDERS.map((provider) => provider.id), ["gemini", "openai", "anthropic", "deepseek", "openrouter", "qwen", "kimi", "groq", "mistral", "xai"]);
    for (const provider of PROVIDERS) {
        assert.deepEqual(Object.keys(provider), ["id", "name", "baseUrl", "keyUrl", "defaultModel"]);
        assert.match(provider.baseUrl, /^https:.*[^/]$/);
        assert.match(provider.keyUrl, /^https:/);
        assert.ok(provider.defaultModel);
    }
});

test("normalizeEndpoint accepts what people paste", () => {
    const table = {
        "http://localhost:11434": "http://localhost:11434/v1/chat/completions",
        "  http://localhost:11434/\n": "http://localhost:11434/v1/chat/completions",
        "localhost:1234": "http://localhost:1234/v1/chat/completions",
        "localhost": "http://localhost/v1/chat/completions",
        "127.0.0.1:8080/": "http://127.0.0.1:8080/v1/chat/completions",
        "0.0.0.0:8000": "http://127.0.0.1:8000/v1/chat/completions",
        "[::1]:11434": "http://[::1]:11434/v1/chat/completions",
        "192.168.1.5:11434": "http://192.168.1.5:11434/v1/chat/completions",
        "10.0.0.7:8000/v1": "http://10.0.0.7:8000/v1/chat/completions",
        "172.20.0.3:8000": "http://172.20.0.3:8000/v1/chat/completions",
        "nas:11434": "http://nas:11434/v1/chat/completions",
        "studio.local:1234": "http://studio.local:1234/v1/chat/completions",
        "http://localhost:1234/v1": "http://localhost:1234/v1/chat/completions",
        "http://localhost:1234/v1/": "http://localhost:1234/v1/chat/completions",
        "http://localhost:1234/v1/models": "http://localhost:1234/v1/chat/completions",
        "http://localhost:1234/v1/chat/completions": "http://localhost:1234/v1/chat/completions",
        "http://localhost:1234/v1/chat/completions/": "http://localhost:1234/v1/chat/completions",
        "http://localhost:11434/api": "http://localhost:11434/v1/chat/completions",
        "http://localhost:11434/api/chat": "http://localhost:11434/v1/chat/completions",
        "localhost:11434/api/generate": "http://localhost:11434/v1/chat/completions",
        "https://api.groq.com/openai/v1": "https://api.groq.com/openai/v1/chat/completions",
        "https://open.bigmodel.cn/api/paas/v4": "https://open.bigmodel.cn/api/paas/v4/chat/completions",
        "https://generativelanguage.googleapis.com/v1beta/openai": "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        "https://api.deepseek.com/chat/completions": "https://api.deepseek.com/chat/completions",
        "api.example.com": "https://api.example.com/v1/chat/completions",
        "10.example.com/v1": "https://10.example.com/v1/chat/completions",
        "HTTP://Example.com/v1": "http://example.com/v1/chat/completions"
    };
    for (const [input, expected] of Object.entries(table)) {
        assert.equal(normalizeEndpoint(input), expected, input);
        assert.equal(normalizeEndpoint(expected), expected, expected);
    }
    for (const input of ["", "   ", "hello", "not a url", "http://", "ftp://example.com", "file:///c:/models", "javascript:alert(1)", "mailto:someone@example.com", "http://user:pass@example.com"]) {
        assert.throws(() => normalizeEndpoint(input), /^Error: Enter a web address/, input);
    }
});

test("connectionFor reads settings saved by older versions", () => {
    const settings = {
        activeProvider: "openai",
        geminiApiKey: "g-key",
        geminiModel: "gemini-1.5-flash",
        openaiApiKey: " sk-abc\r\n def\u200b\n",
        openrouterApiKey: "or-key",
        openrouterModel: "",
        anthropicApiKey: "a-key",
        customProviders: [
            { id: "custom_17", name: "Ollama", url: "http://localhost:11434/v1/chat/completions", key: "", model: "llama3" },
            { id: "custom_18", name: "Bare", url: "https://example.com/v1/chat/completions" }
        ]
    };
    const openai = PROVIDERS.find((provider) => provider.id === "openai");
    assert.deepEqual(connectionFor(settings, "openai"), {
        id: "openai", name: "OpenAI", baseUrl: openai.baseUrl, key: "sk-abcdef", model: openai.defaultModel, anthropic: false
    });
    assert.equal(connectionFor(settings, "gemini").model, "gemini-1.5-flash");
    assert.ok(connectionFor(settings, "openrouter").model);
    assert.equal(connectionFor(settings, "anthropic").anthropic, true);
    assert.deepEqual(connectionFor(settings, "custom_17"), {
        id: "custom_17", name: "Ollama", baseUrl: "http://localhost:11434/v1", key: "", model: "llama3", anthropic: false
    });
    assert.deepEqual(connectionFor(settings, "custom_18"), {
        id: "custom_18", name: "Bare", baseUrl: "https://example.com/v1", key: "", model: "", anthropic: false
    });
    assert.throws(() => connectionFor(settings, "deepseek"), /Add your DeepSeek API key in Settings\./);
    assert.throws(() => connectionFor({ openaiApiKey: " \n" }, "openai"), /Add your OpenAI API key in Settings\./);
    assert.throws(() => connectionFor(settings, "custom_gone"), /Choose a provider in Settings\./);
    assert.throws(() => connectionFor({}, undefined), /Choose a provider in Settings\./);
});

test("the OpenAI request has only the needed fields", async () => {
    reply = stream(events(delta({ content: "ok" }), "[DONE]"));
    await ask(local());
    assert.equal(requests[0].method, "POST");
    assert.equal(requests[0].url, "/v1/chat/completions");
    assert.equal(requests[0].headers.authorization, `Bearer ${KEY}`);
    assert.deepEqual(requests[0].body, {
        model: "m",
        stream: true,
        messages: [{ role: "system", content: "Be brief." }, { role: "user", content: "Hi" }]
    });
    await ask(local({ key: "", model: "kimi-k3.2-flash" }), { system: "" });
    assert.equal(requests[1].headers.authorization, undefined);
    assert.equal(requests[1].body.reasoning_effort, "low");
    assert.deepEqual(requests[1].body.messages, [{ role: "user", content: "Hi" }]);
});

test("only OpenRouter is told which app is asking", async (t) => {
    const homepage = "https://github.com/adityaxgupta/Janus";
    const { mock } = t.mock.method(globalThis, "fetch", async () => new Response(events(delta({ content: "ok" }), "[DONE]")));
    const custom = { id: "custom_1", name: "Mine", url: "https://openrouter.ai/api/v1", key: KEY, model: "m" };
    const settings = { customProviders: [custom], ...Object.fromEntries(PROVIDERS.map(({ id }) => [`${id}ApiKey`, KEY])) };
    for (const id of [...PROVIDERS.map((provider) => provider.id), "custom_1"]) {
        await ask(connectionFor(settings, id));
        const { headers } = mock.calls.at(-1).arguments[1];
        const expected = ["openrouter", "custom_1"].includes(id) ? [homepage, "Janus"] : [undefined, undefined];
        assert.deepEqual([headers["HTTP-Referer"], headers["X-OpenRouter-Title"]], expected, id);
    }
    const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
    assert.equal(manifest.homepage_url, homepage);
});

test("the Anthropic request uses the Messages API", async () => {
    reply = stream([
        ["message_start", { type: "message_start", message: { content: [], stop_reason: null } }],
        ["ping", { type: "ping" }],
        ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } }],
        ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "Hmm" } }],
        ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "abc" } }],
        ["content_block_start", { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } }],
        ["content_block_delta", { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Hel" } }],
        ["content_block_delta", { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "lo" } }],
        ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn" } }],
        ["message_stop", { type: "message_stop" }]
    ].map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join(""));
    const { pieces } = await ask(claude());
    assert.deepEqual(pieces, [{ reasoning: "Hmm" }, { text: "Hel" }, { text: "lo" }]);
    const [{ url, headers, body }] = requests;
    assert.equal(url, "/v1/messages");
    assert.equal(headers["x-api-key"], KEY);
    assert.equal(headers["anthropic-version"], "2023-06-01");
    assert.equal(headers["anthropic-dangerous-direct-browser-access"], "true");
    assert.equal(headers.authorization, undefined);
    assert.ok(body.max_tokens > 0);
    assert.equal(body.system, "Be brief.");
    assert.deepEqual(body.messages, [{ role: "user", content: "Hi" }]);
});

test("streams survive awkward chunks, line endings and comments", async () => {
    const pretty = JSON.stringify(delta({ content: "世界" }), null, 1).split("\n").map((line) => `data: ${line}`).join("\n");
    const body = [
        ": OPENROUTER PROCESSING\n\n",
        `event: message\nid: 1\n${events(delta({ role: "assistant", content: "" }))}`,
        events(delta({ reasoning_content: "思" }), delta({ reasoning: "考", reasoning_content: null })),
        events(delta({ content: "Hé" })),
        ":\n\n",
        `data:${JSON.stringify(delta({ content: "llo, " }))}\n\n`,
        `${pretty}\n\n`,
        "data: \n\n",
        events({ choices: [], usage: { total_tokens: 3 } })
    ].join("");
    const last = `data: ${JSON.stringify(delta({}, "stop"))}`;
    const slices = (bytes, size) => Array.from({ length: Math.ceil(bytes.length / size) }, (item, index) => bytes.subarray(index * size, (index + 1) * size));
    const inputs = [body + last, body + events("[DONE]"), (body + last).replaceAll("\n", "\r\n")];
    reply = async (request, response) => {
        const [index, size] = request.body.model.split("|").map(Number);
        response.writeHead(200, { "Content-Type": "text/event-stream" });
        for (const slice of slices(Buffer.from(inputs[index]), size)) {
            response.write(slice);
            await new Promise(setImmediate);
        }
        response.end();
    };
    await Promise.all(inputs.flatMap((input, index) => [1, 2, 3, 7, 64, 5000].map(async (size) => {
        const result = await ask(local({ model: `${index}|${size}` }));
        assert.equal(result.text, HELLO, `chunk size ${size}`);
        assert.equal(result.reasoning, "思考", `chunk size ${size}`);
    })));
});

test("a last event without a newline is kept", async () => {
    reply = stream(`${events(delta({ content: "a" }))}data: ${JSON.stringify(delta({ content: "b" }))}`);
    assert.equal((await ask(local())).text, "ab");
});

test("content given as parts is read", async () => {
    reply = stream(events(
        delta({ content: [{ type: "thinking", thinking: [{ type: "text", text: "why" }] }] }),
        delta({ content: [{ type: "text", text: "be" }, { type: "reference", reference_ids: [1] }, { type: "text", text: "cause" }] }),
        "[DONE]"
    ));
    const result = await ask(local());
    assert.equal(result.text, "because");
    assert.equal(result.reasoning, "why");
});

test("plain JSON replies are read whole", async () => {
    reply = send(200, JSON.stringify({ choices: [{ message: { role: "assistant", reasoning_content: "r", content: HELLO }, finish_reason: "stop" }] }, null, 2));
    assert.deepEqual((await ask(local())).pieces, [{ reasoning: "r" }, { text: HELLO }]);
    reply = send(200, { type: "message", content: [{ type: "thinking", thinking: "r" }, { type: "text", text: HELLO }], stop_reason: "end_turn" });
    assert.deepEqual((await ask(claude())).pieces, [{ reasoning: "r" }, { text: HELLO }]);
});

test("errors inside a stream are thrown after the text before them", async () => {
    const cases = [
        [local(), { error: { code: 502, message: `Upstream died ${KEY}` }, choices: [{ delta: { content: "" }, finish_reason: "error" }] }, /^Box stopped with an error\. Box said: Upstream died \[key\]$/],
        [local(), [{ error: { code: 503, message: "Overloaded" } }], /Overloaded$/],
        [local(), { object: "error", message: "Out of memory" }, /Out of memory$/],
        [local(), { error: "model crashed" }, /model crashed$/],
        [claude(), { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }, /^Anthropic stopped with an error\. Anthropic said: Overloaded$/]
    ];
    for (const [connection, event, expected] of cases) {
        const first = connection.anthropic ? { type: "content_block_delta", delta: { type: "text_delta", text: "part" } } : delta({ content: "part" });
        reply = stream(events(first, event));
        const pieces = [];
        const message = await failureOf((async () => {
            for await (const piece of chat(connection, { system: "", messages: [] })) {
                pieces.push(piece);
            }
        })());
        assert.match(message, expected);
        assert.deepEqual(pieces, [{ text: "part" }]);
    }
});

test("HTTP errors become plain sentences", async () => {
    const openai = local({ id: "openai", name: "OpenAI" });
    const cases = [
        [openai, 401, { error: { message: `Incorrect API key provided: ${KEY}` } }, /^OpenAI did not accept the API key\. Check it in Settings\. OpenAI said: Incorrect API key provided: \[key\]$/],
        [openai, 400, [{ error: { code: 400, message: "Please pass a valid API key" } }], /did not accept the API key/],
        [openai, 400, { code: "invalid-argument", error: "Incorrect API key provided." }, /did not accept the API key/],
        [openai, 400, { error: { message: "Context is too long" } }, /^OpenAI could not answer \(error 400\)\. OpenAI said: Context is too long$/],
        [openai, 402, { error: { message: "Insufficient Balance" } }, /needs more credit\. OpenAI said: Insufficient Balance$/],
        [openai, 404, { error: { message: "The model m has been retired" } }, /could not find the model "m"\. Choose another one in Settings\. OpenAI said: The model m has been retired$/],
        [openai, 429, { error: { message: "Quota exceeded" } }, /limiting your requests.*Quota exceeded$/],
        [openai, 422, { detail: [{ msg: "bad field" }] }, /bad field/],
        [claude(), 529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }, /^Anthropic is having trouble right now\. Try again in a moment\. Anthropic said: Overloaded$/],
        [openai, 502, "<!DOCTYPE html><html><body>Bad gateway</body></html>", /^OpenAI is having trouble right now\. Try again in a moment\.$/],
        [local(), 403, "", /^Box refused the request\. If this is Ollama, set OLLAMA_ORIGINS/],
        [local(), 404, "404 page not found", /^Nothing was found at http:\/\/127\.0\.0\.1:\d+\/v1\. Check the address in Settings\./],
        [local(), 404, { error: { message: "model \"m\" not found, try pulling it first" } }, /could not find the model "m".*try pulling it first$/],
        [local(), 200, "<html>Web UI</html>", /could not read.*check its address in Settings\.$/]
    ];
    for (const [connection, status, body, expected] of cases) {
        reply = send(status, body, typeof body === "string" ? "text/html" : "application/json");
        assert.match(await failureOf(ask(connection)), expected);
    }
});

test("a refused remote request talks about the key", async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response("<html>Forbidden</html>", { status: 403 });
    try {
        const message = await failureOf(ask(local({ id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1" })));
        assert.equal(message, "OpenAI refused the request. Check in Settings that the API key is right and may use this model.");
    } finally {
        globalThis.fetch = realFetch;
    }
});

test("network failures say what to do", async () => {
    const free = createServer();
    await new Promise((resolve) => free.listen(0, "127.0.0.1", resolve));
    const { port } = free.address();
    await new Promise((resolve) => free.close(resolve));
    assert.equal(
        await failureOf(ask(local({ baseUrl: `http://127.0.0.1:${port}/v1` }))),
        `The server does not seem to be running at http://127.0.0.1:${port}. Start it and try again.`
    );
    assert.match(await failureOf(ask(local({ baseUrl: "https://example.invalid/v1" }))), /^Could not reach Box at https:\/\/example\.invalid\. Check your connection/);
    reply = (request, response) => {
        response.writeHead(200, { "Content-Type": "text/event-stream" });
        response.write(events(delta({ content: "part" })), () => setTimeout(() => response.destroy(), 50));
    };
    assert.match(await failureOf(ask(local())), /^The connection to Box was lost/);
});

test("a user stop passes through untouched", async () => {
    const stopped = AbortSignal.abort();
    await assert.rejects(ask(local(), { signal: stopped }), (error) => error === stopped.reason && error.name === "AbortError");
    await assert.rejects(listModels(local(), stopped), { name: "AbortError" });

    let closed;
    const closing = new Promise((resolve) => {
        closed = resolve;
    });
    reply = (request, response) => {
        response.on("close", closed);
        response.writeHead(200, { "Content-Type": "text/event-stream" });
        response.write(events(delta({ content: "part" })));
    };
    const controller = new AbortController();
    const pieces = [];
    await assert.rejects(async () => {
        for await (const piece of chat(local(), { system: "", messages: [], signal: controller.signal })) {
            pieces.push(piece);
            controller.abort();
        }
    }, (error) => error === controller.signal.reason);
    assert.deepEqual(pieces, [{ text: "part" }]);
    await closing;
});

test("leaving the loop early closes the connection", async () => {
    let closed;
    const closing = new Promise((resolve) => {
        closed = resolve;
    });
    reply = (request, response) => {
        response.on("close", closed);
        response.writeHead(200, { "Content-Type": "text/event-stream" });
        response.write(events(delta({ content: "part" })));
    };
    for await (const piece of chat(local(), { system: "", messages: [] })) {
        assert.deepEqual(piece, { text: "part" });
        break;
    }
    await closing;
});

test("an empty answer explains a length limit or a filter", async () => {
    const cases = [
        [local(), delta({}, "length"), /length limit/],
        [local(), delta({}, "content_filter"), /content filter/],
        [claude(), { type: "message_delta", delta: { stop_reason: "max_tokens" } }, /length limit/],
        [claude(), { type: "message_delta", delta: { stop_reason: "refusal" } }, /content filter/]
    ];
    for (const [connection, event, expected] of cases) {
        reply = stream(events(event));
        assert.match((await ask(connection)).text, expected);
    }
    reply = stream(events(delta({ content: "partial" }), delta({}, "length")));
    assert.equal((await ask(local())).text, "partial");
    reply = stream(events(delta({}, "stop"), "[DONE]"));
    assert.deepEqual((await ask(local())).pieces, []);
});

test("listModels cleans and sorts names", async () => {
    reply = send(200, { data: [{ id: "models/gemini-10-pro" }, { id: "models/gemini-embedding-001" }, { id: "models/gemini-3-flash" }] });
    assert.deepEqual(await listModels(local()), ["gemini-3-flash", "gemini-10-pro", "gemini-embedding-001"]);
    assert.equal(requests[0].method, "GET");
    assert.equal(requests[0].url, "/v1/models");
    assert.equal(requests[0].headers.authorization, `Bearer ${KEY}`);
    reply = send(200, [{ id: "b" }, { id: "a" }]);
    assert.deepEqual(await listModels(local()), ["a", "b"]);
    reply = send(200, { data: [{ id: "claude-haiku-5-5" }] });
    assert.deepEqual(await listModels(claude()), ["claude-haiku-5-5"]);
    assert.equal(requests.at(-1).url, "/v1/models?limit=1000");
    assert.equal(requests.at(-1).headers["x-api-key"], KEY);
    reply = send(200, "<html>Web UI</html>", "text/html");
    assert.match(await failureOf(listModels(local())), /could not read/);
    reply = send(404, "404 page not found", "text/plain");
    assert.match(await failureOf(listModels(local())), /^Nothing was found at/);
});

test("a blank model follows the server's own order and skips embedding models", async () => {
    const cases = [
        [["qwen3:8b", "gemma3:4b"], "qwen3:8b"],
        [["nomic-embed-text", "qwen3:8b", "gemma3:4b"], "qwen3:8b"],
        [["Qwen3-Embedding-8B", "nomic-embed-text"], "Qwen3-Embedding-8B"]
    ];
    for (const [ids, expected] of cases) {
        reply = (request, response) => (request.url === "/v1/models"
            ? send(200, { data: ids.map((id) => ({ id })) })
            : stream(events(delta({ content: "ok" }))))(request, response);
        assert.equal((await ask(local({ model: "" }))).text, "ok");
        assert.equal(requests.at(-1).body.model, expected);
    }
    reply = send(200, { object: "list", data: null });
    assert.equal(await failureOf(ask(local({ model: "" }))), "Box has no models. Add one to the server and try again.");
});
