(() => {
    const site = currentSite();
    if (!site || globalThis.janusLoaded) return;
    globalThis.janusLoaded = true;

    const GAP = 16;
    const MIN_WIDTH = 300;
    const MIN_HEIGHT = 280;
    const EDGES = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

    const css = `
        :host { all: initial; --bg: #f3f3f3; --text: #1b1b1b; --hover: rgba(0, 0, 0, 0.06); --stroke: #c8c8c8; --accent: #005fb8; }
        @media (prefers-color-scheme: dark) {
            :host { --bg: #202020; --text: #ffffff; --hover: rgba(255, 255, 255, 0.08); --stroke: #454545; --accent: #60cdff; }
        }
        * { box-sizing: border-box; }
        [hidden] { display: none !important; }
        button { all: unset; box-sizing: border-box; display: grid; place-items: center; color: var(--text); cursor: default; }
        button:focus-visible { outline: 2px solid var(--text); outline-offset: -3px; }
        svg { display: block; }
        .launcher { position: fixed; right: ${GAP}px; bottom: ${GAP}px; z-index: 2147483646; width: 40px; height: 40px; background: var(--bg); border: 1px solid var(--stroke); border-radius: 4px; box-shadow: 0 2px 6px rgba(0, 0, 0, 0.16); }
        .launcher:hover { border-color: var(--accent); }
        @media (max-width: 1100px) { .launcher { bottom: 160px; } }
        .window { position: fixed; z-index: 2147483647; display: flex; flex-direction: column; background: var(--bg); border: 1px solid var(--stroke); border-radius: 8px; box-shadow: 0 8px 28px rgba(0, 0, 0, 0.26); font: 12px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; color: var(--text); }
        .window.snapped { border-radius: 0; }
        .title { flex: none; display: flex; align-items: center; height: 32px; padding-left: 10px; gap: 8px; user-select: none; touch-action: none; cursor: default; }
        .title span { flex: 1; }
        .title button { width: 46px; height: 32px; }
        .title button:hover { background: var(--hover); }
        .title .close { border-top-right-radius: 7px; }
        .title .close:hover { background: #c42b1c; color: #ffffff; }
        .snapped .close { border-radius: 0; }
        iframe { flex: 1; min-height: 0; width: 100%; border: 0; border-radius: 0 0 7px 7px; color-scheme: light dark; }
        .snapped iframe { border-radius: 0; }
        .moving iframe { pointer-events: none; }
        .preview { position: fixed; z-index: 2147483646; background: var(--accent); opacity: 0.18; border-radius: 8px; }
        [data-edge] { position: absolute; touch-action: none; }
        [data-edge="n"], [data-edge="s"] { left: 8px; right: 8px; height: 7px; cursor: ns-resize; }
        [data-edge="e"], [data-edge="w"] { top: 8px; bottom: 8px; width: 7px; cursor: ew-resize; }
        [data-edge="n"], [data-edge="ne"], [data-edge="nw"] { top: -4px; }
        [data-edge="s"], [data-edge="se"], [data-edge="sw"] { bottom: -4px; }
        [data-edge="e"], [data-edge="ne"], [data-edge="se"] { right: -4px; }
        [data-edge="w"], [data-edge="nw"], [data-edge="sw"] { left: -4px; }
        [data-edge="ne"], [data-edge="nw"], [data-edge="se"], [data-edge="sw"] { width: 13px; height: 13px; }
        [data-edge="ne"], [data-edge="sw"] { cursor: nesw-resize; }
        [data-edge="nw"], [data-edge="se"] { cursor: nwse-resize; }
        .max [data-edge] { display: none; }
    `;

    const mark = (size) => `
        <svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
            <path fill="var(--accent)" d="M16 2C10.5 2 8 5 8 9.5L2 17h5l-1.5 3.5L7 22l-.5 4H11v4h5z"/>
            <path fill="currentColor" d="M16 2c5.5 0 8 3 8 7.5l6 7.5h-5l1.5 3.5L25 22l.5 4H21v4h-5z"/>
        </svg>`;

    document.querySelector("janus-root")?.remove();
    const host = document.createElement("janus-root");
    const root = host.attachShadow({ mode: "closed" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    root.adoptedStyleSheets = [sheet];
    root.innerHTML = `
        <button class="launcher" type="button" title="Open Janus (Alt+J)" aria-label="Open Janus">${mark(26)}</button>
        <div class="preview" hidden></div>
        <section class="window" role="dialog" aria-label="Janus" hidden>
            <div class="title">
                ${mark(18)}<span>Janus</span>
                <button class="size" type="button"><svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden="true"><path d="M.5.5h9v9h-9z"/></svg></button>
                <button class="close" type="button" title="Close (Esc)" aria-label="Close"><svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden="true"><path d="M0 0l10 10M10 0L0 10"/></svg></button>
            </div>
            ${EDGES.map((edge) => `<div data-edge="${edge}"></div>`).join("")}
        </section>`;

    const launcher = root.querySelector(".launcher");
    const preview = root.querySelector(".preview");
    const panel = root.querySelector(".window");
    const title = root.querySelector(".title");
    const sizeButton = root.querySelector(".size");

    const highlight = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, highlight];

    let frame = null;
    let port = null;
    let queue = [];
    let capture = true;
    let place = { rect: null, snap: null };

    const alive = () => Boolean(chrome.runtime?.id) && globalThis.janusLoaded;
    const isOpen = () => host.isConnected && !panel.hidden;
    const clamp = (value, min, max) => Math.max(min, Math.min(value, Math.max(min, max)));
    const storageKey = () => {
        const id = site.chatId();
        return id ? `${site.id}_${id}` : null;
    };

    const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
    const composerText = (composer) => composer.querySelector("[data-slate-placeholder]") ? "" : (composer.value ?? composer.innerText).trim();

    function send(message) {
        if (port) port.postMessage(message);
        else queue.push(message);
    }

    function fit({ left, top, width, height }) {
        width = clamp(width, MIN_WIDTH, innerWidth);
        height = clamp(height, MIN_HEIGHT, innerHeight);
        return { left: clamp(left, 0, innerWidth - width), top: clamp(top, 0, innerHeight - height), width, height };
    }

    function floatingRect() {
        if (place.rect) return fit(place.rect);
        const left = innerWidth - 400 - GAP;
        const composer = document.querySelector(site.composer)?.getBoundingClientRect();
        const overlaps = composer && composer.right + 64 > left && composer.top > innerHeight * 0.6;
        const bottom = overlaps ? composer.top - 28 : innerHeight - GAP;
        const height = Math.min(680, bottom - GAP);
        return fit({ left, top: bottom - height, width: 400, height });
    }

    function snappedRect(snap) {
        const { width } = floatingRect();
        if (snap === "max") return { left: 0, top: 0, width: innerWidth, height: innerHeight };
        return { left: snap === "left" ? 0 : innerWidth - width, top: 0, width, height: innerHeight };
    }

    function setRect(element, rect) {
        for (const side in rect) element.style[side] = `${rect[side]}px`;
    }

    function layout() {
        setRect(panel, place.snap ? snappedRect(place.snap) : floatingRect());
        panel.classList.toggle("snapped", Boolean(place.snap));
        panel.classList.toggle("max", place.snap === "max");
        sizeButton.title = place.snap ? "Restore" : "Maximize";
        sizeButton.setAttribute("aria-label", sizeButton.title);
    }

    function savePlace() {
        layout();
        if (alive()) chrome.storage.local.set({ windowPlace: place });
    }

    function showCapture() {
        const on = capture && isOpen();
        highlight.replaceSync(on ? `:is(${site.composer}) { outline: 2px solid #0078d4 !important; outline-offset: 4px !important; border-radius: 2px; }` : "");
    }

    function attach() {
        if (host.isConnected) return;
        port = null;
        document.documentElement.append(host);
    }

    function open() {
        if (!alive()) return;
        attach();
        if (!frame) {
            const code = `#${crypto.randomUUID()}`;
            frame = document.createElement("iframe");
            frame.title = "Janus";
            frame.allow = "clipboard-write";
            frame.src = chrome.runtime.getURL("panel.html") + code;
            frame.addEventListener("load", () => connect(code));
            title.after(frame);
        }
        panel.hidden = false;
        launcher.hidden = true;
        layout();
        showCapture();
        frame.focus();
        send({ type: "focus" });
    }

    function close() {
        panel.hidden = true;
        launcher.hidden = false;
        showCapture();
        document.querySelector(site.composer)?.focus();
    }

    function toggle() {
        const selection = getSelection();
        const quote = selection.toString().trim();
        if (quote) {
            open();
            send({ type: "quote", text: quote });
            selection.removeAllRanges();
        } else if (isOpen()) {
            close();
        } else {
            open();
        }
    }

    function track(event, onMove, onEnd) {
        const target = event.currentTarget;
        const controller = new AbortController();
        const { signal } = controller;
        event.preventDefault();
        target.setPointerCapture(event.pointerId);
        panel.classList.add("moving");
        const end = (last) => {
            controller.abort();
            panel.classList.remove("moving");
            onEnd(last);
        };
        target.addEventListener("pointermove", onMove, { signal });
        target.addEventListener("pointerup", end, { signal });
        target.addEventListener("pointercancel", end, { signal });
    }

    title.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || event.target.closest("button")) return;
        const start = panel.getBoundingClientRect();
        const grabX = (event.clientX - start.left) / start.width;
        const grabY = event.clientY - start.top;
        let moved = false;
        let snap = null;
        track(event, (move) => {
            if (!moved && Math.hypot(move.clientX - event.clientX, move.clientY - event.clientY) < 4) return;
            moved = true;
            const { width, height } = floatingRect();
            place = { rect: fit({ left: move.clientX - grabX * width, top: move.clientY - grabY, width, height }), snap: null };
            snap = move.clientX <= 2 ? "left" : move.clientX >= innerWidth - 3 ? "right" : move.clientY <= 2 ? "max" : null;
            preview.hidden = !snap;
            if (snap) setRect(preview, snappedRect(snap));
            layout();
        }, () => {
            preview.hidden = true;
            if (!moved) return;
            place.snap = snap;
            savePlace();
        });
    });

    for (const handle of root.querySelectorAll("[data-edge]")) {
        handle.addEventListener("pointerdown", (event) => {
            if (event.button !== 0) return;
            const { edge } = handle.dataset;
            const start = panel.getBoundingClientRect();
            track(event, (move) => {
                let { left, top, right, bottom } = start;
                if (edge.includes("e")) right = clamp(move.clientX, left + MIN_WIDTH, innerWidth);
                if (edge.includes("w")) left = clamp(move.clientX, 0, right - MIN_WIDTH);
                if (edge.includes("s")) bottom = clamp(move.clientY, top + MIN_HEIGHT, innerHeight);
                if (edge.includes("n")) top = clamp(move.clientY, 0, bottom - MIN_HEIGHT);
                place = { rect: { left, top, width: right - left, height: bottom - top }, snap: null };
                layout();
            }, savePlace);
        });
    }

    function toggleMax() {
        place.snap = place.snap ? null : "max";
        savePlace();
    }

    title.addEventListener("dblclick", (event) => {
        if (!event.target.closest("button")) toggleMax();
    });
    sizeButton.addEventListener("click", toggleMax);
    root.querySelector(".close").addEventListener("click", close);
    launcher.addEventListener("pointerdown", (event) => event.preventDefault());
    launcher.addEventListener("click", toggle);
    addEventListener("resize", () => isOpen() && layout());

    addEventListener("keydown", (event) => {
        if (!capture || !isOpen() || !alive()) return;
        if (event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.isComposing || event.keyCode === 229) return;
        const composer = event.target.closest?.(site.composer);
        const text = composer && composerText(composer);
        if (!text) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        send({ type: "ask", text });
    }, true);

    async function clearComposer() {
        const composer = document.querySelector(site.composer);
        composer?.focus();
        for (const pause of [0, 50, 150]) {
            if (!composer || !composerText(composer)) return;
            document.execCommand("selectAll");
            await wait(pause);
            const removal = new InputEvent("beforeinput", { inputType: "deleteContentBackward", bubbles: true, cancelable: true });
            if (composer.dispatchEvent(removal)) document.execCommand("delete");
            await wait(0);
        }
    }

    function connect(code) {
        const { port1, port2 } = new MessageChannel();
        port = port1;
        port.onmessage = ({ data }) => {
            if (data.type === "context") port1.postMessage({ type: "context", messages: readMessages(site, data.limit) });
            if (data.type === "accepted") clearComposer();
            if (data.type === "close") close();
        };
        frame.contentWindow.postMessage(code, new URL(frame.src).origin, [port2]);
        port.postMessage({ type: "chat", key: storageKey(), site: site.name });
        queue.forEach((message) => port.postMessage(message));
        queue = [];
    }

    let lastKey = storageKey();
    navigation.addEventListener("currententrychange", () => {
        const key = storageKey();
        if (key === lastKey) return;
        lastKey = key;
        if (port) port.postMessage({ type: "chat", key, site: site.name });
    });

    chrome.runtime.onMessage.addListener((message, sender, respond) => {
        if (message !== "toggle") return;
        toggle();
        respond(true);
    });

    chrome.storage.local.get(["windowPlace", "captureEnter"]).then((saved) => {
        place = saved.windowPlace ?? place;
        capture = saved.captureEnter ?? true;
        layout();
        showCapture();
    });
    chrome.storage.onChanged.addListener((changes) => {
        if (!changes.captureEnter) return;
        capture = changes.captureEnter.newValue ?? true;
        showCapture();
    });

    attach();
    new MutationObserver((_, observer) => {
        if (alive()) attach();
        else observer.disconnect();
    }).observe(document.documentElement, { childList: true });
})();
