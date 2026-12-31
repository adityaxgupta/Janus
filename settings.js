import { PROVIDERS, chat, connectionFor, listModels, normalizeEndpoint } from "./providers.js";

const storage = chrome.storage.local;
const template = document.getElementById("row");
const providerList = document.getElementById("providers");
const serverList = document.getElementById("servers");
const contextMessages = document.getElementById("contextMessages");
const captureEnter = document.getElementById("captureEnter");

async function requestAccess(url) {
    const { protocol, hostname } = new URL(url);
    const origins = [`${protocol}//${hostname}/*`];
    if (!await chrome.permissions.request({ origins })) throw new Error("Janus needs permission to reach that address.");
}

async function saveProvider(id, { key, model }) {
    await storage.set({ [`${id}ApiKey`]: key, [`${id}Model`]: model });
}

async function saveServer(id, { name, url, key, model }) {
    const endpoint = normalizeEndpoint(url);
    await requestAccess(endpoint);
    const { customProviders = [] } = await storage.get("customProviders");
    const server = { id, name: name || new URL(endpoint).host, url: endpoint, key, model };
    const index = customProviders.findIndex((other) => other.id === id);
    if (index < 0) customProviders.push(server);
    else customProviders[index] = server;
    await storage.set({ customProviders });
}

async function test(connection) {
    const messages = [{ role: "user", content: "Say hello in one word." }];
    for await (const part of chat(connection, { system: "You are a helpful assistant.", messages, signal: AbortSignal.timeout(120000) })) {
        if (part.text || part.reasoning) return;
    }
    throw new Error("The server replied without any text.");
}

function addRow(id, provider) {
    const row = template.content.cloneNode(true).firstElementChild;
    const form = row.querySelector("form");
    const { name, url, key, model } = form.elements;
    const radio = row.querySelector("[type=radio]");
    const result = row.querySelector(".result");
    const models = row.querySelector("datalist");
    const link = row.querySelector("a");
    const remove = row.querySelector(".remove");

    models.id = `models-${id}`;
    model.setAttribute("list", models.id);
    if (provider) {
        row.querySelectorAll(".custom").forEach((element) => element.remove());
        remove.textContent = "Remove key";
        link.href = provider.keyUrl;
        model.placeholder = provider.defaultModel;
    } else {
        link.remove();
        key.placeholder = "Only if the server needs one";
        model.placeholder = "First model on the server";
    }

    function show(text, bad = false) {
        result.textContent = text;
        result.classList.toggle("bad", bad);
    }

    async function refresh() {
        const settings = await storage.get();
        const server = settings.customProviders?.find((other) => other.id === id);
        const saved = provider ? Boolean(settings[`${id}ApiKey`]) : Boolean(server);
        const title = provider?.name ?? server?.name ?? "New server";
        row.querySelector(".name").textContent = title;
        radio.setAttribute("aria-label", `Answer with ${title}`);
        radio.disabled = !saved;
        radio.checked = saved && settings.activeProvider === id;
        remove.hidden = provider ? !saved : false;
        row.querySelector(".state").textContent = !saved ? (provider ? "No key" : "Not saved") : provider ? settings[`${id}Model`] || provider.defaultModel : server.url;
        return { settings, saved, server };
    }

    async function loadModels() {
        const { settings, saved } = await refresh();
        if (!saved) return;
        const names = await listModels(connectionFor(settings, id), AbortSignal.timeout(15000)).catch(() => []);
        models.replaceChildren(...names.map((value) => new Option(value, value)));
    }

    radio.addEventListener("change", () => storage.set({ activeProvider: id }));
    row.addEventListener("toggle", () => row.open && loadModels());

    remove.addEventListener("click", async () => {
        const { settings, server } = await refresh();
        if (provider) {
            await storage.remove(`${id}ApiKey`);
            key.value = "";
            show("Key removed.");
        } else {
            if (server && !confirm(`Remove ${server.name}?`)) return;
            await storage.set({ customProviders: (settings.customProviders ?? []).filter((other) => other.id !== id) });
            row.remove();
        }
    });

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const button = form.querySelector(".primary");
        const values = Object.fromEntries([...new FormData(form)].map(([field, value]) => [field, value.trim()]));
        if (provider && !values.key) return show("Paste an API key first.", true);
        button.disabled = true;
        let saved = false;
        try {
            await (provider ? saveProvider : saveServer)(id, values);
            saved = true;
            show("Saved. Testing, which can take a minute while a local model loads.");
            const { settings } = await refresh();
            const connection = connectionFor(settings, id);
            await test(connection);
            await storage.set({ activeProvider: id });
            show(`Working. Janus now answers with ${connection.name}.`);
            loadModels();
        } catch (error) {
            const reason = error.name === "TimeoutError" ? "There was no answer within two minutes." : error.message;
            show(saved ? `Saved, but the test failed. ${reason}` : reason, true);
        } finally {
            button.disabled = false;
        }
    });

    (provider ? providerList : serverList).append(row);
    return refresh().then(({ settings, server }) => {
        if (provider) {
            key.value = settings[`${id}ApiKey`] ?? "";
            model.value = settings[`${id}Model`] ?? "";
        } else if (server) {
            name.value = server.name;
            url.value = server.url;
            key.value = server.key ?? "";
            model.value = server.model ?? "";
        }
        chrome.storage.onChanged.addListener(refresh);
        return row;
    });
}

document.getElementById("add").addEventListener("click", async () => {
    const row = await addRow(`custom_${Date.now()}`);
    row.open = true;
    row.querySelector("[name=name]").focus();
});

contextMessages.addEventListener("change", () => {
    if (!contextMessages.reportValidity() || !contextMessages.value) return;
    storage.set({ contextMessages: Number(contextMessages.value) });
});
captureEnter.addEventListener("change", () => storage.set({ captureEnter: captureEnter.checked }));

const saved = await storage.get(["contextMessages", "captureEnter", "customProviders"]);
contextMessages.value = saved.contextMessages ?? 15;
captureEnter.checked = saved.captureEnter ?? true;
PROVIDERS.forEach((provider) => addRow(provider.id, provider));
saved.customProviders?.forEach(({ id }) => addRow(id));
