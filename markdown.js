const ALLOWED_TAGS = new Set((
    "a abbr b big blockquote br caption center cite code col colgroup dd del details dfn div dl dt em figcaption figure font " +
    "h1 h2 h3 h4 h5 h6 hr i img ins kbd li mark ol p pre q rp rt ruby s samp section small span strike strong sub summary sup " +
    "table tbody td tfoot th thead tr tt u ul var wbr"
).split(" "));
const ALLOWED_ATTR = "align alt class colspan dir href id lang open reversed rowspan src start style title value".split(" ");
const ATTRIBUTE_RULES = {
    class: /^(?:language-\S+|math(?: display)?|tex|footnote[\w-]*)$/,
    id: /^fn(?:ref)?\d+(?::\d+)?$/,
    src: /^(?:https?:\/\/|data:image\/)/i,
    style: /^text-align:(?:left|center|right)$/
};
const VOID_TAGS = new Set(["br", "col", "hr", "img", "wbr"]);
const OUTSIDE_LINK = /^(?:https?:|mailto:|tel:)/i;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]/u;

const BLOCK_MATH = /^(?:\$\$((?:(?!\$\$)[\s\S])+?)\$\$|\\\[([\s\S]+?)\\\]|(\\begin\{([a-zA-Z]+\*?)\}[\s\S]+?\\end\{\4\}))[ \t]*(?:\n|$)/;
const OPEN_MATH = /^(?:\$\$(?![\s\S]*\$\$)|\\\[(?![\s\S]*\\\])|\\begin\{([a-zA-Z]+\*?)\}(?![\s\S]*\\end\{\1\}))/;
const DISPLAY_MATH = /\$\$((?:(?!\$\$)[\s\S])+?)\$\$|\\\[([\s\S]+?)\\\]|(\\begin\{([a-zA-Z]+\*?)\}[\s\S]+?\\end\{\4\})/y;
const INLINE_MATH = /\\\(([\s\S]+?)\\\)|(\\(?:ce|pu)\{(?:[^{}]|\{[^{}]*\})*\})|(?<![\w$\\])\$(?!\s|\d[\d.,]*\w?\s+[a-zA-Z]{2,})((?:\\.|[^\\$`\n])+)(?<!\s)\$(?!\d|(?!(?:th|st|nd|rd|s)\b)[a-zA-Z])/y;
const TABLE_MATH = new RegExp(INLINE_MATH.source, "g");
const TABLE_PIPE = "\ue000";
const UNFINISHED_LINE = /\n[ \t]*(?:[-=]+|`{1,2}|~{1,2})[ \t]*$/;

const CODE = /^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[`~]*[ \t]*$|(?![\s\S]))|(?<!`)(`+)(?!`)(?:(?!\n\n)[\s\S])*?(?<!`)\2(?!`)/gm;
const THINK_OPEN = /^\s*<think(?:ing)?>/i;
const THINK_CLOSE = /<\/think(?:ing)?>/i;
const THINK_CLOSE_LINE = /^[ \t]*<\/think(?:ing)?>|<\/think(?:ing)?>[ \t]*$/im;

const approvedImages = new Set();
const rendered = new WeakMap();
let markdown;
let messageCleaner;
let graphicCleaner;
let mermaidScript;
let diagramCount = 0;

export function splitThinking(text) {
    const opening = text.match(THINK_OPEN)?.[0] ?? "";
    const body = text.slice(opening.length);
    const masked = body.replace(CODE, (code) => "x".repeat(code.length));
    const closing = THINK_CLOSE.exec(masked) ?? (opening && THINK_CLOSE_LINE.exec(body));
    if (closing) {
        return {
            thinking: body.slice(0, closing.index).trim(),
            answer: body.slice(closing.index + closing[0].length).trimStart()
        };
    }
    if (opening) {
        return { thinking: body.replace(/<\/?[a-z]*$/i, "").trim(), answer: "" };
    }
    return { thinking: "", answer: "<thinking>".startsWith(text.trim()) ? "" : text };
}

export async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        const focused = document.activeElement;
        const selection = getSelection();
        const ranges = Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index));
        const area = element("textarea", { value: text });
        area.style.cssText = "position: fixed; top: 0; left: -9999px;";
        document.body.append(area);
        area.focus({ preventScroll: true });
        area.select();
        const copied = document.execCommand("copy");
        area.remove();
        selection.removeAllRanges();
        ranges.forEach((range) => selection.addRange(range));
        focused?.focus({ preventScroll: true });
        return copied;
    }
}

export function renderMarkdown(el, text, done) {
    el.classList.add("md");
    try {
        if (!markdown) setUp();
        update(el, unwrapMarkdown(text.replace(/\r\n?/g, "\n")), done);
    } catch {
        rendered.delete(el);
        el.textContent = text;
    }
    if (done) el.querySelectorAll("pre:not([hidden]) > code").forEach(drawCode);
}

function update(el, source, done) {
    const previous = rendered.get(el);
    const known = previous?.size === el.childNodes.length ? previous.blocks : [];
    const parts = new Map();
    const reuse = (key, create) => {
        if (!parts.has(key)) parts.set(key, previous?.parts.get(key) ?? create());
        return parts.get(key).cloneNode(true);
    };
    const sections = renderBlocks(done ? source : source.replace(UNFINISHED_LINE, ""), { streaming: !done });
    const firstChange = sections.findIndex((html, index) => html !== known[index]?.html);
    const kept = firstChange < 0 ? sections.length : firstChange;
    const fresh = document.createDocumentFragment();
    const blocks = known.slice(0, kept);
    const offset = blocks.reduce((sum, block) => sum + block.size, 0);
    for (const html of sections.slice(kept)) {
        const content = messageCleaner.sanitize(html);
        decorate(content, reuse);
        blocks.push({ html, size: content.childNodes.length });
        fresh.append(content);
    }
    morph([...el.childNodes].slice(offset), fresh, el);
    rendered.set(el, { blocks, parts, size: el.childNodes.length });
}

function renderBlocks(source, env) {
    const tokens = markdown.parse(source, env);
    const sections = [];
    let start = 0;
    let depth = 0;
    let openTags = 0;
    tokens.forEach((token, index) => {
        depth += token.nesting;
        if (token.type === "html_block" && !depth) {
            for (const [, slash, name] of token.content.matchAll(/<(\/?)([a-z][^\s/>]*)/gi)) {
                const tag = name.toLowerCase();
                if (ALLOWED_TAGS.has(tag) && !VOID_TAGS.has(tag)) openTags = Math.max(0, openTags + (slash ? -1 : 1));
            }
        }
        if ((!depth && !openTags) || index === tokens.length - 1) {
            sections.push(markdown.renderer.render(tokens.slice(start, index + 1), markdown.options, env));
            start = index + 1;
        }
    });
    return sections;
}

function setUp() {
    messageCleaner = DOMPurify(window);
    messageCleaner.setConfig({ ALLOWED_TAGS: [...ALLOWED_TAGS], ALLOWED_ATTR, ALLOW_DATA_ATTR: false, RETURN_DOM_FRAGMENT: true });
    messageCleaner.addHook("uponSanitizeAttribute", (node, data) => {
        if (ATTRIBUTE_RULES[data.attrName]?.test(data.attrValue) === false) data.keepAttr = false;
    });

    graphicCleaner = DOMPurify(window);
    graphicCleaner.setConfig({
        USE_PROFILES: { html: true, mathMl: true, svg: true, svgFilters: true },
        ADD_TAGS: ["semantics", "annotation"],
        FORBID_TAGS: ["style", "image", "img"],
        FORBID_ATTR: ["xlink:href"],
        RETURN_DOM_FRAGMENT: true
    });
    graphicCleaner.addHook("uponSanitizeAttribute", (node, data) => {
        if (/url\(\s*["']?(?!#)/i.test(data.attrValue)) data.keepAttr = false;
    });

    markdown = createMarkdown();
    document.addEventListener("click", onClick);
}

function createMarkdown() {
    const md = markdownit({ html: true, breaks: true, linkify: true }).use(markdownitFootnote);
    md.disable("footnote_inline");

    md.linkify.set({ fuzzyLink: false }).add("www.", {
        validate: (text, position, linkify) => Math.max(0, linkify.testSchemaAt(`//${text.slice(position)}`, "http:", 0) - 2),
        normalize: (match) => {
            match.url = `https://${match.url}`;
        }
    });

    const wrapRule = (name, wrap) => {
        const rule = md.block.ruler.__rules__.find((item) => item.name === name);
        rule.fn = wrap(rule.fn);
    };
    wrapRule("table", (parse) => (...args) => parseTable(parse, ...args));
    wrapRule("html_block", (parse) => (state, line, endLine, silent) => {
        const tag = state.src.slice(state.bMarks[line] + state.tShift[line]).match(/^<\/?([a-z][^\s/>]*)/i);
        return (!tag || ALLOWED_TAGS.has(tag[1].toLowerCase())) && parse(state, line, endLine, silent);
    });
    md.block.ruler.before("fence", "math", blockMath, { alt: ["paragraph", "reference", "blockquote", "list"] });
    md.inline.ruler.before("escape", "math", inlineMath);

    const { rules } = md.renderer;
    const { escapeHtml } = md.utils;
    rules.html_block = rules.html_inline = (tokens, index) => tokens[index].content.replace(
        /<(\/?)([a-z][^\s/>]*)/gi,
        (tag, slash, name) => ALLOWED_TAGS.has(name.toLowerCase()) ? tag : `&lt;${slash}${name}`
    );
    rules.math = (tokens, index) => `<code class="math${tokens[index].meta.display ? " display" : ""}">${escapeHtml(tokens[index].content)}</code>`;
    rules.open_math = (tokens, index) => `<pre class="tex">${escapeHtml(tokens[index].content)}</pre>`;
    rules.footnote_caption = (tokens, index) => `[${tokens[index].meta.id + 1}]`;
    rules.footnote_anchor = (tokens, index, options, env, renderer) => {
        const { subId } = tokens[index].meta;
        const name = rules.footnote_anchor_name(tokens, index, options, env, renderer);
        return ` <a href="#fnref${name}${subId > 0 ? `:${subId}` : ""}" class="footnote-backref">Back</a>`;
    };

    const { prototype } = md.inline.State;
    const scanDelims = prototype.scanDelims;
    prototype.scanDelims = function (start, canSplitWord) {
        const result = scanDelims.call(this, start, canSplitWord);
        const before = this.src[start - 1] ?? " ";
        const after = this.src[start + result.length] ?? " ";
        if (canSplitWord && CJK.test(before) && /\S/.test(after)) result.can_open = true;
        if (canSplitWord && CJK.test(after) && /\S/.test(before)) result.can_close = true;
        return result;
    };
    return md;
}

function parseTable(parse, state, line, endLine, silent) {
    const next = line + 1;
    if (next >= endLine || !/^[-:|][-:|\s]*$/.test(state.src.slice(state.bMarks[next] + state.tShift[next], state.eMarks[next]))) return false;
    const { src } = state;
    let last = next;
    while (last + 1 < endLine && !state.isEmpty(last + 1)) last++;
    const start = state.bMarks[line];
    const end = state.eMarks[last];
    const rows = src.slice(start, end).split("\n").map((row) => row.replace(TABLE_MATH, (math) => math.replace(/(?<!\\)\|/g, TABLE_PIPE)));
    const known = state.tokens.length;
    state.src = src.slice(0, start) + rows.join("\n") + src.slice(end);
    const parsed = parse(state, line, endLine, silent);
    state.src = src;
    for (const token of state.tokens.slice(known)) token.content = token.content.replaceAll(TABLE_PIPE, "|");
    return parsed;
}

function blockMath(state, line, endLine, silent) {
    const first = state.bMarks[line] + state.tShift[line];
    if (!["$$", "\\[", "\\b"].includes(state.src.slice(first, first + 2))) return false;
    const source = state.getLines(line, endLine, state.blkIndent, false).trimStart();
    const match = BLOCK_MATH.exec(source);
    if (!match && !(state.env.streaming && OPEN_MATH.test(source))) return false;
    if (silent) return true;
    const token = state.push(match ? "math" : "open_math", "", 0);
    token.content = match ? match[1] ?? match[2] ?? match[3] : source;
    token.meta = { display: true };
    state.line = match ? line + match[0].trimEnd().split("\n").length : endLine;
    return true;
}

function inlineMath(state, silent) {
    if (!"$\\".includes(state.src[state.pos])) return false;
    DISPLAY_MATH.lastIndex = INLINE_MATH.lastIndex = state.pos;
    const display = DISPLAY_MATH.exec(state.src);
    const match = display ?? INLINE_MATH.exec(state.src);
    if (!match) return false;
    if (!silent) {
        const token = state.push("math", "", 0);
        token.content = match[1] ?? match[2] ?? match[3];
        token.meta = { display: Boolean(display) };
    }
    state.pos += match[0].length;
    return true;
}

function unwrapMarkdown(text) {
    const opening = text.match(/^\s*(`{3,}|~{3,})(?:markdown|md)[ \t]*(?:\n|$)/i);
    if (!opening) return text;
    const lines = text.slice(opening[0].length).trimEnd().split("\n");
    const fence = new RegExp(`^\\s*${opening[1]}${opening[1][0]}*(.*)$`);
    let nested = false;
    for (let index = 0; index < lines.length; index++) {
        const info = lines[index].match(fence)?.[1].trim();
        if (info === undefined) continue;
        if (nested) {
            nested = info !== "";
        } else if (info || (!lines[index - 1]?.trim() && lines[index + 1]?.trim())) {
            nested = true;
        } else {
            return index === lines.length - 1 ? lines.slice(0, index).join("\n") : text;
        }
    }
    return lines.join("\n");
}

function element(name, properties) {
    return Object.assign(document.createElement(name), properties);
}

function decorate(content, reuse) {
    for (const code of content.querySelectorAll("code.math")) {
        const tex = code.textContent;
        const display = code.classList.contains("display");
        try {
            code.replaceWith(reuse(`math ${display} ${tex}`, () => renderMath(tex, display, false)));
        } catch {
            code.className = "";
        }
    }
    content.querySelectorAll("pre > code").forEach((code) => decorateCode(code, reuse));
    content.querySelectorAll("li").forEach(decorateTask);
    content.querySelectorAll("blockquote").forEach(decorateAlert);
    content.querySelectorAll("img").forEach(decorateImage);
    for (const table of content.querySelectorAll("table")) {
        const wrapper = element("div", { className: "table" });
        table.replaceWith(wrapper);
        wrapper.append(table);
    }
    for (const block of content.querySelectorAll("p, h1, h2, h3, h4, h5, h6, ul, ol, dl, blockquote, table, td, th, summary")) {
        block.dir ||= "auto";
    }
    secureLinks(content);
}

function renderMath(tex, displayMode, throwOnError) {
    return graphicCleaner.sanitize(katex.renderToString(tex, {
        displayMode,
        throwOnError,
        errorColor: "var(--critical)",
        maxSize: 20,
        strict: false
    }));
}

function languageOf(code) {
    return code.className.replace("language-", "").toLowerCase().split(":")[0];
}

function decorateCode(code, reuse) {
    const source = code.textContent;
    const language = languageOf(code);
    const pre = code.parentNode;
    const block = element("div", { className: "code" });
    const header = element("div", { className: "code-header" });
    header.append(
        element("span", { textContent: code.className.replace("language-", "") || "text" }),
        element("button", { type: "button", className: "copy", textContent: "Copy" })
    );
    pre.replaceWith(block);
    block.append(header, pre);
    if (hljs.getLanguage(language)) {
        code.replaceChildren(reuse(`code ${language} ${source}`, () => {
            const { _emitter } = hljs.highlight(source, { language, ignoreIllegals: true });
            const highlighted = appendTokens(document.createDocumentFragment(), _emitter.rootNode);
            highlighted.normalize();
            return highlighted;
        }));
    }
}

function appendTokens(parent, { children }) {
    for (const child of children) {
        parent.append(typeof child === "string"
            ? child
            : appendTokens(element("span", { className: `hljs-${child.scope.split(/[.:]/)[0]}` }), child));
    }
    return parent;
}

function decorateTask(item) {
    const holder = item.firstElementChild?.nodeName === "P" ? item.firstElementChild : item;
    const text = holder.firstChild;
    const match = text?.nodeType === Node.TEXT_NODE && text.data.match(/^\[([ x])\](?:\s+|$)/i);
    if (!match) return;
    text.data = text.data.slice(match[0].length);
    const box = element("input", { type: "checkbox", disabled: true });
    box.toggleAttribute("checked", match[1] !== " ");
    holder.prepend(box);
    item.className = "task";
}

function decorateAlert(quote) {
    const text = quote.firstElementChild?.firstChild;
    const match = text?.nodeType === Node.TEXT_NODE && text.data.match(/^\[!(note|tip|important|warning|caution)\]\s*/i);
    if (!match) return;
    text.data = text.data.slice(match[0].length);
    if (!text.data && text.nextSibling?.nodeName === "BR") text.nextSibling.remove();
    if (!quote.firstElementChild.textContent.trim()) quote.firstElementChild.remove();
    const kind = match[1].toLowerCase();
    quote.className = `alert ${kind}`;
    quote.prepend(element("p", { className: "alert-title", textContent: kind }));
}

function decorateImage(image) {
    const { alt } = image;
    const src = image.getAttribute("src") ?? "";
    if (/^data:/i.test(src) || approvedImages.has(src)) {
        image.replaceWith(element("img", { src, alt }));
    } else if (URL.canParse(src)) {
        const button = element("button", { type: "button", className: "load-image", title: alt });
        button.textContent = `Load image from ${new URL(src).host}`;
        button.dataset.src = src;
        image.replaceWith(button);
    } else {
        image.replaceWith(alt);
    }
}

function secureLinks(root) {
    for (const link of root.querySelectorAll("a")) {
        const href = link.getAttribute("href") ?? "";
        if (OUTSIDE_LINK.test(href)) {
            link.setAttribute("target", "_blank");
            link.setAttribute("rel", "noopener noreferrer");
        } else if (!href.startsWith("#")) {
            link.removeAttribute("href");
        }
    }
}

function morph(existing, source, parent) {
    const incoming = [...source.childNodes];
    incoming.forEach((next, index) => {
        const current = existing[index];
        if (!current) {
            parent.append(next);
        } else if (current.isEqualNode(next) || (current.className === "copy" && next.className === "copy")) {
            return;
        } else if (current.nodeType === Node.TEXT_NODE && next.data?.startsWith(current.data)) {
            current.appendData(next.data.slice(current.length));
        } else if (current.nodeType !== Node.ELEMENT_NODE || current.nodeName !== next.nodeName || current.className !== next.className) {
            current.replaceWith(next);
        } else {
            for (const { name } of [...current.attributes]) {
                if (name !== "open" && !next.hasAttribute(name)) current.removeAttribute(name);
            }
            for (const { name, value } of next.attributes) {
                if (name !== "open" && current.getAttribute(name) !== value) current.setAttribute(name, value);
            }
            morph([...current.childNodes], next, current);
        }
    });
    existing.slice(incoming.length).forEach((node) => node.remove());
}

function drawCode(code) {
    const language = languageOf(code);
    if (language === "mermaid") {
        drawDiagram(code);
    } else if (/^(?:math|katex)$/.test(language) || (/^(?:latex|tex)$/.test(language) && /[\\^_=]/.test(code.textContent))) {
        const match = BLOCK_MATH.exec(code.textContent.trim());
        try {
            code.parentNode.after(renderMath(match ? match[1] ?? match[2] ?? match[3] : code.textContent, true, true));
            code.parentNode.hidden = true;
        } catch {}
    }
}

async function drawDiagram(code) {
    const pre = code.parentNode;
    const source = code.textContent;
    const isGantt = /^\s*gantt/m.test(source);
    const style = getComputedStyle(pre.parentNode);
    const palette = ["--accent", "--critical", "--text-2", "--stroke-strong"].map((name) => style.getPropertyValue(name)).join(",");
    try {
        await loadMermaid();
        const { svg, width } = await mermaid.render(`diagram-${++diagramCount}`, source, {
            availableWidth: isGantt ? undefined : pre.clientWidth || undefined,
            config: {
                securityLevel: "strict",
                secure: ["theme", "themeVariables", "fontFamily", "fontSize"],
                theme: "redux",
                themeVariables: { xyChart: { plotColorPalette: palette } },
                fontFamily: style.fontFamily,
                fontSize: 14
            }
        });
        if (pre.hidden) return;
        const diagram = element("div", { className: "diagram" });
        diagram.append(graphicCleaner.sanitize(svg));
        diagram.firstChild.style.minWidth = `${width * (isGantt ? 0.8 : 0.6)}px`;
        secureLinks(diagram);
        pre.after(diagram);
        pre.hidden = true;
    } catch {}
}

function loadMermaid() {
    mermaidScript ??= new Promise((resolve, reject) => {
        const script = element("script", { src: new URL("vendor/mermaid.min.js", import.meta.url).href, onload: resolve, onerror: reject });
        document.head.append(script);
    }).then(() => mermaid.initialize({ startOnLoad: false }));
    return mermaidScript;
}

async function onClick(event) {
    const target = event.target.closest(".md .copy, .md .load-image, .md a[href^='#']");
    if (!target) return;
    event.preventDefault();
    if (target.className === "copy") {
        const source = target.closest(".code").querySelector("code").textContent.replace(/\n$/, "");
        target.textContent = await copyText(source) ? "Copied" : "Copy failed";
        setTimeout(() => {
            target.textContent = "Copy";
        }, 1500);
    } else if (target.className === "load-image") {
        approvedImages.add(target.dataset.src);
        target.replaceWith(element("img", { src: target.dataset.src, alt: target.title }));
    } else {
        const id = target.getAttribute("href").slice(1);
        target.closest(".md").querySelector(`[id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" });
    }
}
