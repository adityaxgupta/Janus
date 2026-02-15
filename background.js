//will add support for other LLMs soon

//Gemini (direct)
//gemini 2.5 flash
async function callGemini(apiKey, model, prompt, context) {
    //default (will be changed with launch of more stable model in future)
    const modelId = model ? model : "gemini-2.5-flash"; 
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${apiKey}`;
    
    const payload = { 
        contents: [{ 
            parts: [{ text: `Context:\n${context}\n\nQuestion: ${prompt}` }] 
        }] 
    };

    const response = await fetch(apiUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const data = await response.json();
    
    if (data.error) throw new Error(data.error.message);
    if (!data.candidates || !data.candidates[0].content) throw new Error("Invalid Gemini Response");

    return data.candidates[0].content.parts[0].text;
}
//OpenAI (direct)
//gpt 4o mini
async function callOpenAI(apiKey, model, prompt, context) {
    const modelId = model ? model : "gpt-4o-mini";
    const apiUrl = "https://api.openai.com/v1/chat/completions";

    const payload = {
        model: modelId,
        messages: [{ role: "system", content: "You are a helpful assistant." }, { role: "user", content: `Context:\n${context}\n\nQuestion: ${prompt}` }]
    };
    
    const response = await fetch(apiUrl, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` }, body: JSON.stringify(payload) });
    const data = await response.json();
    
    if (data.error) throw new Error(data.error.message);
    return data.choices[0].message.content;
}

// DeepSeek (direct)
// deepseek-chat
async function callDeepSeek(apiKey, model, prompt, context) {
    const modelId = model ? model : "deepseek-chat";
    const apiUrl = "https://api.deepseek.com/chat/completions";
    
    const payload = {
        model: modelId,
        messages: [{ role: "system", content: "You are a helpful assistant." }, { role: "user", content: `Context:\n${context}\n\nQuestion: ${prompt}` }],
        stream: false
    };
    
    const response = await fetch(apiUrl, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` }, body: JSON.stringify(payload) });
    const data = await response.json();
    
    if (data.error) throw new Error(data.error.message);
    return data.choices[0].message.content;
}

//OpenRouter (dynamic, user has to input the model)
async function callOpenRouter(apiKey, modelID, prompt, context) {
    const apiUrl = "https://openrouter.ai/api/v1/chat/completions";
    
    //use custom model id and if user leaves it blank, use gemini-2.0-flash-lite-preview as default provider (free)
    const targetModel = modelID ? modelID : "google/gemini-2.0-flash-lite-preview-02-05:free";
    
    const payload = {
        model: targetModel, 
        messages: [{ role: "system", content: "You are a helpful assistant." }, { role: "user", content: `Context:\n${context}\n\nQuestion: ${prompt}` }]
    };

    const response = await fetch(apiUrl, {
        method: "POST", 
        headers: { 
            "Content-Type": "application/json", 
            "Authorization": `Bearer ${apiKey}`, 
            "HTTP-Referer": "https://github.com/adityaxgupta/Janus", 
            "X-Title": "Janus" 
        }, 
        body: JSON.stringify(payload) 
    });
    
    const data = await response.json();
    if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));
    return data.choices[0].message.content;
}

//generic custom caller for ollama, mistral, localhost, groq
async function callCustomLink(url, key, model, prompt, context) {
    const headers = { "Content-Type": "application/json" };
    
    //if key provided then only go for authorization
    if (key) headers["Authorization"] = `Bearer ${key}`;
    
    const payload = {
        model: model || "default",
        messages: [{ role: "system", content: "You are a helpful assistant." }, { role: "user", content: `Context:\n${context}\n\nQuestion: ${prompt}` }]
    };

    const response = await fetch(url, { method: "POST", headers: headers, body: JSON.stringify(payload) });
    const data = await response.json();
    
    if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));
    
    //checks for standard OpenAI response format
    if (data.choices && data.choices[0] && data.choices[0].message) {
        return data.choices[0].message.content;
    }
    
    //fallback if the API returns something non-standard
    return JSON.stringify(data);
}


chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "fetchGhostReply") {
        
        chrome.storage.local.get(null, async (items) => { 
            const preferred = request.provider;
            let answer = null;
            let usedProvider = preferred;
            
            //helper function to try a specific provider
            const tryProvider = async (provType) => {
                //standard Gemini
                if (provType === "gemini") {
                    if (!items.geminiApiKey) throw new Error("Gemini Key Missing");
                    // CHANGE: Pass the SAVED model ID here
                    return await callGemini(items.geminiApiKey, items.geminiModel, request.prompt, request.context);
                } 
                //standard OpenAI
                if (provType === "openai") {
                    if (!items.openaiApiKey) throw new Error("OpenAI Key Missing");
                    return await callOpenAI(items.openaiApiKey, items.openaiModel, request.prompt, request.context);
                }
                //standard DeepSeek
                if (provType === "deepseek") {
                    if (!items.deepseekApiKey) throw new Error("DeepSeek Key Missing");
                    return await callDeepSeek(items.deepseekApiKey, items.deepseekModel, request.prompt, request.context);
                }
                //standard OpenRouter
                if (provType === "openrouter") {
                    if (!items.openrouterApiKey) throw new Error("OpenRouter Key Missing");
                    return await callOpenRouter(items.openrouterApiKey, items.openrouterModel, request.prompt, request.context);
                }
                //following is for custom provider
                if (provType.startsWith("custom_")) {
                    const customs = items.customProviders || [];
                    const p = customs.find(c => c.id === provType);
                    
                    if (!p) throw new Error("Custom Connection not found (Deleted?)");
                    
                    console.log(`Calling Custom: ${p.name} @ ${p.url}`);
                    return await callCustomLink(p.url, p.key, p.model, request.prompt, request.context);
                }
                
                throw new Error(`Unknown Provider ID: ${provType}`);
            };

            try {
                console.log(`Janus is Active: ${preferred}`);
                answer = await tryProvider(preferred);

            } catch (err) {
                console.warn(`Primary Provider (${preferred}) Failed:`, err.message);
                
                const candidates = ["gemini", "openrouter", "deepseek", "openai"];
                const fallbacks = candidates.filter(p => p !== preferred);
                
                for (const fb of fallbacks) {
                    try {
                        console.log(`Fallback attempt: ${fb}`);
                        answer = await tryProvider(fb);
                        usedProvider = fb;
                        break; 
                    } catch (e) {
                        //continues to next fallback
                    }
                }
            }

            if (answer) {
                if (usedProvider !== preferred) {
                    let prettyName = usedProvider;
                    if (usedProvider.startsWith("custom_")) {
                        const p = (items.customProviders || []).find(c => c.id === usedProvider);
                        if (p) prettyName = p.name;
                    }
                    answer = `[Fallback to ${prettyName}]: ${answer}`;
                }
                sendResponse({ success: true, data: answer });
            } else {
                sendResponse({ success: false, error: "All AI connections failed. Check keys/internet." });
            }
        });

        return true; 
    }
});