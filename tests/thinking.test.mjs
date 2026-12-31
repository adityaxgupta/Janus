import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../markdown.js", import.meta.url), "utf8");
const { splitThinking } = await import(`data:text/javascript,${encodeURIComponent(source)}`);

const cases = [
    ["closed", "<think>\nplan\n</think>\n\nAnswer", "plan", "Answer"],
    ["long tag name", "<thinking>plan</thinking>Answer", "plan", "Answer"],
    ["still open", "<think>plan so", "plan so", ""],
    ["half a closing tag", "<think>plan</thi", "plan", ""],
    ["half an opening tag", "<thi", "", ""],
    ["empty thinking", "<think>\n\n</think>\n\nAnswer", "", "Answer"],
    ["missing opening tag", "plan\n</think>\nAnswer", "plan", "Answer"],
    ["no tags", "Is 1 < 2?", "", "Is 1 < 2?"],
    ["inline code only", "Close it with `</think>` please.", "", "Close it with `</think>` please."],
    ["fenced code only", "```html\n<think>x</think>\n```\nDone", "", "```html\n<think>x</think>\n```\nDone"],
    ["unclosed fence", "```html\n<think>x</think>\n", "", "```html\n<think>x</think>\n"],
    ["closing tag quoted while thinking", "<think>use `</think>` here\n</think>\nAnswer", "use `</think>` here", "Answer"],
    ["unclosed fence while thinking", "<think>\n```js\nfoo\n</think>\nAnswer", "```js\nfoo", "Answer"]
];

for (const [name, text, thinking, answer] of cases) {
    test(name, () => assert.deepEqual(splitThinking(text), { thinking, answer }));
}
