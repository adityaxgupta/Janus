# Janus

Janus is a browser extension for asking side questions about an AI chat without adding them to that chat.

Say you're deep in a long conversation with ChatGPT and it uses a term you don't know. If you ask about it there, the detour becomes part of the conversation. Janus opens a small window on the same page, reads the recent messages for context, and answers you there. The main chat never sees the question.

Janus works in Chrome and Firefox. You use your own API key, or a model running on your computer.

## Where it works

| Chat sites | API providers | Local servers |
|---|---|---|
| ChatGPT, Claude, Gemini, DeepSeek, Qwen, Kimi | Google Gemini, OpenAI, Anthropic, DeepSeek, OpenRouter, Qwen, Kimi, Groq, Mistral, xAI | Ollama, LM Studio, llama.cpp, vLLM, and others that accept OpenAI-style chat requests |

The chat site and the provider don't have to match. You can ask Gemini about a conversation you're having with Claude.

## Install

### Download the code

1. On this page, click **Code**, then **Download ZIP**.
2. Unzip the file. You'll get a folder called `Janus-main`.
3. Find the folder that has `manifest.json` directly inside it. Some unzip tools put one `Janus-main` folder inside another, and you need the inner one.

If you use Git, you can clone the repository instead:

```
git clone https://github.com/adityaxgupta/Janus.git
```

### Chrome

Requires Chrome 124 or later.

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the folder that contains `manifest.json`.
4. To keep Janus on the toolbar, click the puzzle icon and pin it.

Chrome runs Janus from that folder, so don't move or delete it.

### Firefox

Requires Firefox 153 or later.

1. Open `about:debugging` and click **This Firefox**.
2. Click **Load Temporary Add-on**.
3. Open the folder and select `manifest.json`.

Firefox removes temporary add-ons when it closes, along with the API keys and side chats saved in them. You'll need to load Janus and add your key again the next time you open Firefox.

## Set up a model

The settings page opens when you install Janus. To get back to it later, click the sliders icon in the Janus window.

### With an API key

1. Open a provider in the list and click **Get a key** to go to its key page.
2. Paste the key. You can leave **Model** empty to use the default.
3. Click **Save and test**. When it says "Working", Janus is ready.

Many providers charge for API use, and a ChatGPT or Claude subscription usually doesn't include it.

### With a local model

1. Start your server and make sure it has a model available.
2. Under **Local and custom servers**, click **Add a server**.
3. Enter the address, such as `http://localhost:11434` for Ollama or `http://localhost:1234` for LM Studio.
4. Click **Save and test**. The first reply can take a minute while the model loads.

If the server is on another computer, your browser will ask you to let Janus connect to it.

## Ask a side question

1. Open a conversation on one of the supported sites.
2. Press `Alt+J`, or click the Janus button on the right side of the page or in the toolbar.
3. Type your question and press `Enter`.

To ask about a particular passage, select it before you press `Alt+J`. Janus attaches it to your question as a quote.

Each conversation has its own side chat, which will be there when you come back to it. The menu at the top of the window switches between the models you've set up.

### Asking from the site's own chat box

While Janus is open, pressing `Enter` in the site's chat box sends your text to Janus instead of the site. A blue outline around the box shows when this is on. The site's send button still sends to the site.

To turn this off, use the **Catch Enter in chat** switch at the bottom of the window.

### Shortcuts

| Key | What it does |
|---|---|
| `Alt+J` | Opens or closes Janus |
| `Enter` | Sends the question |
| `Shift+Enter` | Starts a new line |
| `Esc` | Stops an answer, or closes the window if nothing is running |

If `Alt+J` does nothing in Chrome, another extension may be using it. You can change it at `chrome://extensions/shortcuts`.

### Moving the window

Drag the title bar to move the window and any edge to resize it. Dragging it to the left or right side of the page docks it there, and dragging it to the top fills the page. Janus remembers where you left it.

## Privacy

Janus has no server and collects no analytics. When you ask a question, it sends the following to the provider you chose:

- your question and any quoted passage
- up to 15 recent messages from the open chat (you can change the number in settings, or set it to 0)
- earlier messages from the same side chat
- your API key for that provider
- if you use OpenRouter, the name Janus and a link to this repository, so OpenRouter can label the usage

Keys and side chats are stored in your browser and aren't encrypted, so be careful on a shared computer. With a model on your own computer, your questions and chats stay there.

## Update

If you downloaded the ZIP, download it again and replace the files in your folder. If you cloned the repository, run `git pull`.

In Chrome, open `chrome://extensions` and click the reload icon on the Janus card. In Firefox, load the add-on again.

## Development

Janus is plain JavaScript with no build step. The tests need Node.js 20 or later:

```
node --test tests/
```

If a chat site changes its layout and Janus stops reading it, the selectors to fix are in `sites.js`. API providers are listed in `providers.js`.

## License

Janus is available under the [MIT License](LICENSE). The libraries in `vendor/` keep their own licenses, listed in [vendor/LICENSES.txt](vendor/LICENSES.txt).

Janus is an independent project and isn't affiliated with any of the companies named here.
