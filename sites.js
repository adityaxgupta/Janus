const SITES = [
    {
        id: "chatgpt",
        name: "ChatGPT",
        hosts: ["chatgpt.com"],
        path: /^(?:\/g\/[^/]+)?\/u?c\/([\w-]+)\/?$/,
        composer: "#prompt-textarea, form[data-composer-placement] [data-composer-markdown][contenteditable='true'], textarea[data-mobile-composer-prompt]",
        user: "[data-message-author-role='user'], [data-content-search-unit-key$=':user'], [data-message-role='user']",
        assistant: "[data-message-author-role='assistant'], [data-content-search-unit-key$=':assistant'], [data-message-role='assistant']:not([data-conversation-recovery])"
    },
    {
        id: "claude",
        name: "Claude",
        hosts: ["claude.ai"],
        path: /^\/chat\/([\w-]+)\/?$/,
        composer: "[data-testid='chat-input'][contenteditable='true']",
        user: "[data-testid='user-message']",
        assistant: "[data-testid='assistant-message'], [data-is-streaming]",
        body: ".standard-markdown, .progressive-markdown"
    },
    {
        id: "gemini",
        name: "Gemini",
        hosts: ["gemini.google.com"],
        path: /^(?:\/u\/\d+)?\/(?:app|gem\/[^/]+)\/([\w-]+)\/?$/,
        composer: "rich-textarea .ql-editor[contenteditable='true']:not(user-query *), [data-test-id='prompt-input'][contenteditable='true'], [data-chat-composer-dock] form [contenteditable='true']",
        user: "user-query, section[data-test-id='user-query']",
        assistant: "model-response, section[data-test-id='model-response']",
        body: ".query-text, message-content"
    },
    {
        id: "deepseek",
        name: "DeepSeek",
        hosts: ["chat.deepseek.com"],
        composer: "textarea#chat-input, textarea[placeholder*='DeepSeek' i], textarea.ds-scroll-area:not(.ds-message *, [role='dialog'] *)",
        user: ".ds-message:not(:has(.ds-markdown, .ds-think-content))",
        assistant: ".ds-message:has(.ds-markdown, .ds-think-content)",
        body: ".ds-markdown",
        chatId() {
            return /\/s\/[\w-]+/.test(location.pathname) ? location.pathname.replace(/\//g, "_") : null;
        }
    },
    {
        id: "qwen",
        name: "Qwen",
        hosts: ["chat.qwen.ai"],
        path: /^\/c\/([\w-]{8,})\/?$/,
        composer: "textarea.message-input-textarea",
        user: ".qwen-chat-message-user",
        assistant: ".qwen-chat-message-assistant",
        body: ".user-message-content, .response-message-content"
    },
    {
        id: "qwen",
        name: "Qwen",
        hosts: ["www.qianwen.com"],
        path: /^\/chat\/([\w-]{8,})\/?$/,
        composer: "[data-slate-editor='true'][contenteditable='true']:not([data-chat-question-wrap] *)",
        user: "[data-chat-question-wrap]",
        assistant: "[data-chat-answers-wrap]",
        body: ".question-text-card, .qk-markdown"
    },
    {
        id: "kimi",
        name: "Kimi",
        hosts: ["www.kimi.com", "kimi.com", "www.kimi.ai"],
        path: /^\/chat\/(?!history\/?$)([\w-]+)\/?$/,
        composer: ".chat-input-editor[contenteditable='true']:not(.chat-content-item *)",
        user: ".chat-content-item-user",
        assistant: ".chat-content-item-assistant",
        body: ".user-content, .markdown"
    }
];

const PAGE_TAIL = 6000;

const REASONING = [
    "[data-assistant-reasoning-summary]", "[data-cds='TurnStatus']",
    "model-thoughts", "thinking-overlay", ".thoughts-container",
    ".ds-think-content",
    ".qwen-chat-thinking-tool-status-card-wraper", ".qwen-chat-thinking-status-card",
    ".qc-thinking-header", "[class*='thinkingWrap']", "[class*='thinkingContent']",
    ".thinking-container", ".toolcall-container", ".toolcall-rollup-segment__body"
].join();

const NOISE = [
    REASONING,
    "button", "[role='button']:not([data-d-component])", "[role='toolbar']", "[role='status']", "[aria-hidden='true']", "[hidden]", "[inert]",
    "svg", "style", "script", "template", "input", "textarea", "select", "nav",
    ".sr-only", ".visually-hidden", ".cdk-visually-hidden", "[data-message-attribution]", "[data-markdown-copy='exclude']",
    "[data-testid='chatgpt-citation']", "[data-testid*='citation-pill']", "[data-d-component='badge']:has([data-d-component='favicon'])",
    "[class*='group/search-image']", "a[class*='group/tag']", "a:has([data-cds='Icon'])",
    "source-footnote", "sources-list", "sources-carousel", "sources-carousel-inline", "message-actions",
    ".ds-markdown-cite", ".qwen-markdown-citation", ".pua-ref-renderer",
    ".code-block-decoration", ".md-code-block-banner-wrap", ".sticky-release", ":has(+ div > pre.code-block__code)"
].join();

const MATH = "[data-math], [data-math-source], .katex-display, .katex, mjx-container, math";
const DISPLAY_MATH = ".katex-display, .math-block, [data-math-display='true'], mjx-container[display='true']";
const CODE_BLOCK = "pre, [data-markdown-copy='code-block']";
const CODE_BOX = "[data-language], .code-block, .md-code-block, .qwen-markdown-code";
const CODE_LABEL = ".code-block-decoration, .md-code-block-banner, .qwen-markdown-code-header, [data-markdown-copy='exclude']";
const BLOCK_TAG = /^(ADDRESS|ARTICLE|ASIDE|DD|DETAILS|DIV|DL|DT|FIGCAPTION|FIGURE|FOOTER|HEADER|MAIN|P|SECTION|SUMMARY)$/;

function currentSite() {
    const site = SITES.find(({ hosts }) => hosts.includes(location.hostname));
    return site ? { chatId, messages, ...site } : null;
}

function chatId() {
    return location.pathname.match(this.path)?.[1] ?? null;
}

function messages() {
    const found = outermost(document.querySelectorAll(`${this.user}, ${this.assistant}`)).filter(isRendered);
    return found.map((el) => ({ role: el.matches(this.user) ? "user" : "assistant", el }));
}

function readMessages(site, limit) {
    const pending = site.messages();
    const result = [];
    while (pending.length && result.length < limit) {
        const { role, el } = pending.pop();
        const parts = site.body ? outermost([...el.querySelectorAll(site.body)].filter((part) => !part.closest(REASONING))) : [];
        const text = toMarkdown(parts.length ? parts : [el]);
        if (text) result.unshift({ role, text });
    }
    if (result.length || !limit || !site.chatId()) return result;
    const text = (document.querySelector("main, [role='main']") ?? document.body).innerText.trim().slice(-PAGE_TAIL);
    return text ? [{ role: "page", text }] : [];
}

function outermost(elements) {
    const list = [...elements];
    return list.filter((el) => !list.some((other) => other !== el && other.contains(el)));
}

function isRendered(el) {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getClientRects().length > 0;
}

function toMarkdown(elements) {
    const codeBlocks = [];

    const inside = (el) => [...el.childNodes].map(render).join("");
    const block = (text) => `\n\n${text}\n\n`;
    const tidy = (text) => text.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
    const line = (el, separator = " ") => tidy(inside(el)).replace(/\s*\n\s*/g, separator);
    const wrap = (el, mark) => inside(el).replace(/^(\s*)(\S(?:.*\S)?)(\s*)$/, (_, before, text, after) => before + mark + text + mark + after);
    const ticks = (text, least) => "`".repeat(Math.max(least, ...Array.from(text.matchAll(/`+/g), ([run]) => run.length + 1)));

    function render(node) {
        if (node.nodeType === Node.TEXT_NODE) {
            const text = node.data.replace(/\u00a0/g, " ");
            return /^(pre|break)/.test(getComputedStyle(node.parentElement).whiteSpace) ? text : text.replace(/\s+/g, " ");
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return "";
        if (node.matches("[role='checkbox'], input[type='checkbox']")) return node.checked || node.ariaChecked === "true" ? "[x] " : "[ ] ";
        if (node.matches(MATH)) return math(node);
        if (node.matches(NOISE) || getComputedStyle(node).display === "none") return "";
        if (node.matches(CODE_BLOCK)) return code(node);
        if (node.matches("code, [data-markdown-copy='inline-code']")) return inlineCode(node.textContent);
        if (node.matches("table, .markdown-table")) return table(node);
        if (node.matches(".query-text-line")) return `${inside(node)}\n`;
        if (/^H[1-6]$/.test(node.tagName)) {
            const text = line(node);
            return text && block(`${"#".repeat(node.tagName[1])} ${text}`);
        }
        switch (node.tagName) {
            case "BR": return "\n";
            case "HR": return block("---");
            case "STRONG":
            case "B": return wrap(node, "**");
            case "EM":
            case "I": return wrap(node, "*");
            case "DEL":
            case "S": return wrap(node, "~~");
            case "A": return link(node);
            case "UL":
            case "OL": return list(node);
            case "BLOCKQUOTE": return block(tidy(inside(node)).replace(/^/gm, "> "));
        }
        return BLOCK_TAG.test(node.tagName) ? block(inside(node)) : inside(node);
    }

    function math(node) {
        const mathml = node.matches("math") ? node : node.querySelector("math");
        const bareText = [...(mathml?.childNodes ?? [])].filter((child) => child.nodeType === Node.TEXT_NODE).map((child) => child.data).join("");
        const tex = (
            node.dataset.math ||
            node.dataset.mathSource ||
            node.querySelector("annotation[encoding='application/x-tex']")?.textContent ||
            bareText.trim() ||
            (node.querySelector(".katex-html") ?? node).textContent
        ).trim();
        if (!tex) return "";
        return node.matches(DISPLAY_MATH) ? block(`$$${tex}$$`) : `$${tex}$`;
    }

    function code(node) {
        const box = node.closest(CODE_BOX) ?? node;
        const tagged = [node, ...node.querySelectorAll("[class*='language-']")].find((el) => /\blanguage-\w/.test(el.className));
        const label = box.querySelector(CODE_LABEL);
        const language = box.dataset.language || tagged?.className.match(/\blanguage-([^\s]+)/)[1] || (label ? line(label).toLowerCase() : "");
        const rows = [...node.querySelectorAll(".view-line")];
        const body = (node.querySelector("code, .qwen-markdown-code-body") ?? node).cloneNode(true);
        body.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
        const text = (rows.length ? rows.map((row) => row.textContent).join("\n") : body.textContent).replace(/\u00a0/g, " ").replace(/\n+$/, "");
        const fence = ticks(text, 3);
        codeBlocks.push(`${fence}${/\s/.test(language) ? "" : language}\n${text}\n${fence}`);
        return block(`\0${codeBlocks.length - 1}\0`);
    }

    function inlineCode(content) {
        const text = content.replace(/\s+/g, " ").trim();
        const mark = ticks(text, 1);
        const pad = /^`|`$/.test(text) ? " " : "";
        return text && mark + pad + text + pad + mark;
    }

    function link(node) {
        const text = line(node);
        const isPlain = !/^(https?|mailto):/.test(node.href) || [text, `${text}/`, `mailto:${text}`].includes(node.href);
        return !text || isPlain ? text : `[${text}](${node.href})`;
    }

    function list(node) {
        let number = node.start ?? 1;
        const items = [...node.children].map((child) => {
            const isItem = child.tagName === "LI";
            const mark = !isItem ? "  " : node.tagName === "OL" ? `${number++}. ` : "- ";
            const text = tidy(isItem ? inside(child) : render(child)).replace(/\n\n(?=- |\d+\. )/g, "\n").replace(/^(\[[ x]\])\s+/, "$1 ");
            return text && mark + text.replace(/\n(?=.)/g, `\n${" ".repeat(mark.length)}`);
        });
        return block(items.filter(Boolean).join("\n"));
    }

    function table(node) {
        const rows = [...node.querySelectorAll("tr")].map((row) => [...row.cells].map((cell) => line(cell, "<br>").replace(/\|/g, "\\|")));
        const lines = rows.map((cells) => `| ${cells.join(" | ")} |`);
        if (lines.length) lines.splice(1, 0, `|${" --- |".repeat(rows[0].length)}`);
        return block(lines.join("\n"));
    }

    return tidy(elements.map((el) => block(render(el))).join("")).replace(/^(.*)\0(\d+)\0/gm, (_, prefix, index) =>
        prefix + codeBlocks[index].replaceAll("\n", `\n${prefix.replace(/[^>\s]/g, " ")}`)
    );
}
