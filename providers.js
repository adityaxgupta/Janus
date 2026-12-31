export const PROVIDERS = [
    {
        id: "gemini",
        name: "Google Gemini",
        baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
        keyUrl: "https://aistudio.google.com/api-keys",
        defaultModel: "gemini-flash-latest"
    },
    {
        id: "openai",
        name: "OpenAI",
        baseUrl: "https://api.openai.com/v1",
        keyUrl: "https://platform.openai.com/api-keys",
        defaultModel: "gpt-6-luna"
    },
    {
        id: "anthropic",
        name: "Anthropic",
        baseUrl: "https://api.anthropic.com/v1",
        keyUrl: "https://platform.claude.com/settings/keys",
        defaultModel: "claude-haiku-5-5"
    },
    {
        id: "deepseek",
        name: "DeepSeek",
        baseUrl: "https://api.deepseek.com",
        keyUrl: "https://platform.deepseek.com/api_keys",
        defaultModel: "deepseek-flash"
    },
    {
        id: "openrouter",
        name: "OpenRouter",
        baseUrl: "https://openrouter.ai/api/v1",
        keyUrl: "https://openrouter.ai/settings/keys",
        defaultModel: "~openai/gpt-luna-latest"
    },
    {
        id: "qwen",
        name: "Qwen",
        baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
        keyUrl: "https://modelstudio.console.alibabacloud.com/ap-southeast-1/settings/api-key",
        defaultModel: "qwen3.8-flash"
    },
    {
        id: "kimi",
        name: "Kimi",
        baseUrl: "https://api.moonshot.ai/v1",
        keyUrl: "https://platform.kimi.ai/console/api-keys",
        defaultModel: "kimi-k3.2-flash"
    },
    {
        id: "groq",
        name: "Groq",
        baseUrl: "https://api.groq.com/openai/v1",
        keyUrl: "https://console.groq.com/keys",
        defaultModel: "openai/gpt-oss-20b"
    },
    {
        id: "mistral",
        name: "Mistral",
        baseUrl: "https://api.mistral.ai/v1",
        keyUrl: "https://console.mistral.ai/api-keys",
        defaultModel: "mistral-small-latest"
    },
    {
        id: "xai",
        name: "xAI",
        baseUrl: "https://api.grok.com/v1",
        keyUrl: "https://console.x.ai/team/default/api-keys",
        defaultModel: "grok-4.3"
    }
];

const HOMEPAGE = "https://github.com/adityaxgupta/Janus";
const LOW_EFFORT_MODELS = ["deepseek-flash", "kimi-k3.2-flash"];
const LOCAL_HOST = /^([^.]+|(127|10|192\.168|169\.254|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.[\d.]+|.+\.(local|localhost|lan|internal|home\.arpa))$/;
const NOT_CHAT = /embed|minilm|bge|rerank|whisper|tts|transcri|realtime|audio|moderation|guard|image|dall-e|veo|sora/i;

export function normalizeEndpoint(input) {
    const text = input.trim();
    const bare = !/^https?:/i.test(text);
    let url;
    try {
        url = new URL(bare ? `http://${text}` : text);
    } catch {
        url = null;
    }
    if (!url || url.username || (bare && (text.includes("://") || !/^localhost|[.:]/i.test(text)))) {
        throw new Error("Enter a web address such as http://localhost:11434 or https://example.com/v1.");
    }
    if (url.hostname === "0.0.0.0") {
        url.hostname = "127.0.0.1";
    }
    if (bare && !LOCAL_HOST.test(url.hostname)) {
        url.protocol = "https:";
    }
    let path = url.pathname.replace(/\/+$/, "");
    if (!path.endsWith("/chat/completions")) {
        path = path.replace(/^\/api(\/(chat|generate|tags))?$/, "/v1").replace(/\/(chat|completions|models|responses)$/, "");
        path += /\/v\d/.test(path) ? "/chat/completions" : "/v1/chat/completions";
    }
    return url.origin + path;
}

export function connectionFor(settings, id) {
    const custom = settings.customProviders?.find((entry) => entry.id === id);
    const provider = PROVIDERS.find((entry) => entry.id === id);
    if (!custom && !provider) {
        throw new Error("Choose a provider in Settings.");
    }
    const { name } = custom ?? provider;
    const saved = custom ?? { key: settings[`${id}ApiKey`], model: settings[`${id}Model`] };
    const key = (saved.key ?? "").replace(/[^\x21-\x7e]/g, "");
    if (provider && !key) {
        throw new Error(`Add your ${name} API key in Settings.`);
    }
    return {
        id,
        name,
        baseUrl: custom ? normalizeEndpoint(custom.url).replace(/\/chat\/completions$/, "") : provider.baseUrl,
        key,
        model: saved.model?.trim() || provider?.defaultModel || "",
        anthropic: id === "anthropic"
    };
}

export async function listModels(connection, signal) {
    const ids = await fetchModels(connection, signal);
    return ids.sort((a, b) => NOT_CHAT.test(a) - NOT_CHAT.test(b) || a.localeCompare(b, "en", { numeric: true }));
}

async function fetchModels(connection, signal) {
    const response = await send(connection, connection.anthropic ? "/models?limit=1000" : "/models", { signal });
    let text = "";
    for await (const part of readText(response, connection, signal)) {
        text += part;
    }
    const body = parse(text);
    if (!body) {
        throw unreadable(connection);
    }
    const models = Array.isArray(body) ? body : body.data ?? body.models ?? [];
    return models.map((model) => (model.id ?? model.name).replace(/^models\//, ""));
}

export async function* chat(connection, { system, messages, signal }) {
    const { name, anthropic } = connection;
    let { model } = connection;
    if (!model) {
        const ids = await fetchModels(connection, signal);
        model = ids.find((id) => !NOT_CHAT.test(id)) ?? ids[0];
    }
    if (!model) {
        throw new Error(`${name} has no models. Add one to the server and try again.`);
    }
    const body = { model, stream: true, messages };
    if (anthropic) {
        body.max_tokens = 32000;
        body.system = system;
    } else if (system) {
        body.messages = [{ role: "system", content: system }, ...messages];
    }
    if (LOW_EFFORT_MODELS.includes(model)) {
        body.reasoning_effort = "low";
    }
    const options = { method: "POST", body: JSON.stringify(body), signal };
    const response = await send(connection, anthropic ? "/messages" : "/chat/completions", options, model);

    let answered = false;
    let reason = "";
    for await (const event of readEvents(response, connection, signal)) {
        if (event.error || event.object === "error") {
            throw explain(`${name} stopped with an error.`, detailOf(connection, event), name);
        }
        for (const piece of piecesOf(event)) {
            answered ||= "text" in piece;
            yield piece;
        }
        reason = event.choices?.[0]?.finish_reason ?? event.delta?.stop_reason ?? event.stop_reason ?? reason;
    }
    if (!answered && /length|max_tokens|context_window/i.test(reason)) {
        yield { text: "The length limit was reached before any answer was written. Ask again with less context or choose another model." };
    } else if (!answered && /filter|refusal|safety|sensitive/i.test(reason)) {
        yield { text: `${name} withheld this answer because of its content filter.` };
    }
}

function piecesOf(event) {
    const choice = event.choices?.[0];
    const source = choice?.delta ?? choice?.message ?? event;
    const reasoning = source.reasoning_content || source.reasoning;
    return [{ thinking: reasoning }, source.content ?? event.delta].flat().flatMap((part) => {
        const text = typeof part === "string" ? part : part?.text;
        const thinking = Array.isArray(part?.thinking) ? part.thinking.map((item) => item.text ?? "").join("") : part?.thinking;
        return [
            ...(thinking && typeof thinking === "string" ? [{ reasoning: thinking }] : []),
            ...(text ? [{ text }] : [])
        ];
    });
}

async function* readEvents(response, connection, signal) {
    let buffer = "";
    let data = "";
    let plain = "";
    let streamed = false;
    for await (const text of readText(response, connection, signal)) {
        const lines = (buffer + text).split("\n");
        buffer = lines.pop();
        for (const line of lines) {
            if (line.startsWith("data:")) {
                data += `${line.slice(5)}\n`;
            } else if (line) {
                plain += line;
            } else if (data.trim()) {
                if (data.trim() === "[DONE]") {
                    return;
                }
                yield parseEvent(data, connection);
                data = "";
                streamed = true;
            }
        }
    }
    if (!streamed) {
        yield parseEvent(plain, connection);
    }
}

async function* readText(response, connection, signal) {
    const decoder = new TextDecoder();
    try {
        for await (const chunk of response.body) {
            yield decoder.decode(chunk, { stream: true }).replaceAll("\r", "");
        }
    } catch (error) {
        throw unlessStopped(error, signal, `The connection to ${connection.name} was lost before the answer finished. Try again.`);
    }
    yield "\n\n";
}

async function send(connection, path, options, model) {
    const { name, baseUrl, key, anthropic } = connection;
    const headers = { "Content-Type": "application/json" };
    if (anthropic) {
        headers["x-api-key"] = key;
        headers["anthropic-version"] = "2023-06-01";
        headers["anthropic-dangerous-direct-browser-access"] = "true";
    } else if (key) {
        headers.Authorization = `Bearer ${key}`;
    }
    if (baseUrl.startsWith("https://openrouter.ai/")) {
        headers["HTTP-Referer"] = HOMEPAGE;
        headers["X-OpenRouter-Title"] = "Janus";
    }
    let status;
    let text;
    try {
        const response = await fetch(baseUrl + path, { ...options, headers });
        if (response.ok) {
            return response;
        }
        status = response.status;
        text = await response.text();
    } catch (error) {
        const { origin } = new URL(baseUrl);
        throw unlessStopped(error, options.signal, isLocal(connection)
            ? `The server does not seem to be running at ${origin}. Start it and try again.`
            : `Could not reach ${name} at ${origin}. Check your connection and try again.`);
    }
    throw failure(connection, status, text, model);
}

function failure(connection, status, text, model) {
    const { id, name, baseUrl } = connection;
    const payload = parse(text) ?? { message: /^\s*</.test(text) ? "" : text };
    const detail = detailOf(connection, [payload].flat()[0]);
    const builtIn = PROVIDERS.some((provider) => provider.id === id);
    let sentence = `${name} could not answer (error ${status}).`;
    if (status === 401 || (status === 400 && /api key/i.test(detail))) {
        sentence = `${name} did not accept the API key. Check it in Settings.`;
    } else if (status === 402) {
        sentence = `Your ${name} account needs more credit.`;
    } else if (status === 403 && isLocal(connection)) {
        sentence = `${name} refused the request. If this is Ollama, set OLLAMA_ORIGINS to chrome-extension://* and restart it.`;
    } else if (status === 403) {
        sentence = `${name} refused the request. Check in Settings that the API key is right and may use this model.`;
    } else if (status === 404 && model && (builtIn || /model/i.test(detail))) {
        sentence = `${name} could not find the model "${model}". Choose another one in Settings.`;
    } else if (status === 404) {
        sentence = `Nothing was found at ${baseUrl}. Check the address in Settings.`;
    } else if (status === 429) {
        sentence = `${name} is limiting your requests or your quota is used up. Wait a moment and try again.`;
    } else if (status >= 500) {
        sentence = `${name} is having trouble right now. Try again in a moment.`;
    }
    return explain(sentence, detail, name);
}

function detailOf({ key }, payload) {
    const found = payload?.error?.message ?? payload?.error ?? payload?.message ?? payload?.detail ?? "";
    const detail = typeof found === "string" ? found : JSON.stringify(found);
    return (key.length > 3 ? detail.replaceAll(key, "[key]") : detail).trim().slice(0, 300);
}

function explain(sentence, detail, name) {
    return new Error(detail ? `${sentence} ${name} said: ${detail}` : sentence);
}

function unlessStopped(error, signal, sentence) {
    return signal?.aborted || error.name === "AbortError" ? error : new Error(sentence);
}

function unreadable({ name }) {
    return new Error(`${name} sent a reply that Janus could not read. If this is your own server, check its address in Settings.`);
}

function parseEvent(text, connection) {
    const event = [parse(text)].flat()[0];
    if (!event) {
        throw unreadable(connection);
    }
    return event;
}

function parse(text) {
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}

function isLocal({ baseUrl }) {
    return LOCAL_HOST.test(new URL(baseUrl).hostname);
}
