chrome.action.onClicked.addListener(async (tab) => {
    try {
        await chrome.tabs.sendMessage(tab.id, "toggle", { frameId: 0 });
    } catch {
        chrome.runtime.openOptionsPage();
    }
});

chrome.runtime.onMessage.addListener((message) => {
    if (message === "settings") chrome.runtime.openOptionsPage();
});

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
    await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [1],
        addRules: [{
            id: 1,
            action: { type: "modifyHeaders", requestHeaders: [{ header: "origin", operation: "remove" }] },
            condition: { initiatorDomains: [new URL(chrome.runtime.getURL("")).hostname], resourceTypes: ["xmlhttprequest"] }
        }]
    });
    if (reason !== "install" && reason !== "update") return;
    const { geminiModel } = await chrome.storage.local.get("geminiModel");
    if (geminiModel === "gemini-1.5-flash") await chrome.storage.local.remove("geminiModel");
    const [{ matches, js }] = chrome.runtime.getManifest().content_scripts;
    for (const tab of await chrome.tabs.query({ url: matches })) {
        chrome.scripting.executeScript({ target: { tabId: tab.id }, files: js }).catch(() => {});
    }
    if (reason === "install") chrome.runtime.openOptionsPage();
});
