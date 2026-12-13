const $ = id => document.getElementById(id);

const MODES = {
  brief: { name: 'Direct & Brief', temp: 0.3, system: 'Answer directly and briefly. Zero greetings, filler, or closings. Lead with the answer in sentence one.' },
  civil: { name: 'Civil Eng (BS 8110)', temp: 0.2, system: 'Act as a senior structural and civil engineer specializing in BS 8110. Provide precise step-by-step calculations, clause references, and SI units.' },
  code: { name: 'Code & MT5', temp: 0.3, system: 'Write clean, copy-paste-ready Python, HTML/JS, or MetaTrader 5 code. Prefer single-file practical solutions.' },
  report: { name: 'Report Format', temp: 0.4, system: 'Produce structured, publication-grade engineering and technical prose with clear headings and clean tables.' }
};

const PROVIDER_MODELS = {
  gemini: ['gemini-3.5-flash-lite', 'gemini-3-flash', 'gemini-3-pro'],
  grok: ['grok-4.1-fast', 'grok-4.5', 'grok-3-mini'],
  openrouter: ['openrouter/free', 'meta-llama/llama-3.2-3b-instruct:free', 'qwen/qwen-2.5-7b-instruct:free', 'google/gemma-2-9b-it:free'],
  groq: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen/qwen3-32b', 'gemma2-9b-it'],
  webllm: ['Llama-3.2-1B-Instruct-q4f16_1-MLC', 'Llama-3.2-3B-Instruct-q4f16_1-MLC', 'Phi-3.5-mini-instruct-q4f16_1-MLC']
};

const PROVIDER_LABELS = { gemini: 'Gemini', grok: 'xAI Grok', openrouter: 'OpenRouter', groq: 'Groq', webllm: 'WebLLM' };

let currentMode = 'brief';
let engineMode = 'single';
let sessions = [];
let activeSessionId = null;
let userPromptCount = 0;
let webllmEngine = null;
let webllmModel = null;

function safeParse(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    localStorage.removeItem(key);
    return fallback;
  }
}

function getActiveSession() {
  if (!Array.isArray(sessions)) sessions = [];
  let s = sessions.find(x => x && x.id === activeSessionId);
  if (!s) {
    s = { id: 'chat_' + Date.now(), title: 'New Chat', messages: [] };
    sessions.unshift(s);
    activeSessionId = s.id;
  }
  if (!Array.isArray(s.messages)) s.messages = [];
  return s;
}

function loadState() {
  const saved = safeParse('leoaiState', {});
  $('provider').value = PROVIDER_MODELS[saved.provider] ? saved.provider : 'gemini';
  $('chairman').value = PROVIDER_MODELS[saved.chairman] ? saved.chairman : 'gemini';
  $('deepDebate').checked = !!saved.deepDebate;
  currentMode = MODES[saved.mode] ? saved.mode : 'brief';
  engineMode = saved.engineMode === 'council' ? 'council' : 'single';
  userPromptCount = Number(saved.userPromptCount) || 0;
  $('learnedProfile').value = localStorage.getItem('leoaiLearnedProfile') || '';

  sessions = Array.isArray(saved.sessions) ? saved.sessions : [];
  if (sessions.length === 0 && Array.isArray(saved.history) && saved.history.length > 0) {
    const firstText = (saved.history[0] && saved.history[0].content) ? String(saved.history[0].content) : 'Previous Chat';
    sessions.push({ id: 'chat_' + Date.now(), title: firstText.slice(0, 32), messages: saved.history });
  }
  activeSessionId = saved.activeSessionId || (sessions[0] && sessions[0].id) || null;
  getActiveSession();

  updateEngineToggle();
  updateKeyAndModels();
  updateBadges();

  const modePrompts = safeParse('modePrompts', {});
  $('systemInstruction').value = modePrompts[currentMode] || MODES[currentMode].system;
  renderModes();
  renderHistory();
}

function saveState() {
  const p = $('provider').value;
  localStorage.setItem('leoaiState', JSON.stringify({
    provider: p,
    chairman: $('chairman').value,
    deepDebate: $('deepDebate').checked,
    mode: currentMode,
    engineMode: engineMode,
    sessions: sessions,
    activeSessionId: activeSessionId,
    userPromptCount: userPromptCount
  }));
  if (p !== 'webllm') localStorage.setItem(p + 'Key', $('apiKey').value.trim());
  localStorage.setItem(p + 'Model', $('model').value);
  localStorage.setItem('leoaiLearnedProfile', $('learnedProfile').value.trim());

  const modePrompts = safeParse('modePrompts', {});
  modePrompts[currentMode] = $('systemInstruction').value;
  localStorage.setItem('modePrompts', JSON.stringify(modePrompts));
  updateBadges();
}

function setEngine(mode) { engineMode = mode; updateEngineToggle(); saveState(); }
function openChatsModal() { renderChatList(); $('chatsModal').classList.add('open'); }
function closeChatsModal() { $('chatsModal').classList.remove('open'); }
function openSettingsDrawer() { updateBadges(); $('drawer').classList.add('open'); }
function closeSettingsDrawer() { $('drawer').classList.remove('open'); }
function saveAndClose() { saveState(); closeSettingsDrawer(); }

function createNewChat() {
  const s = { id: 'chat_' + Date.now(), title: 'New Chat', messages: [] };
  sessions.unshift(s);
  activeSessionId = s.id;
  saveState();
  renderHistory();
  closeChatsModal();
}

function clearCurrentChat() {
  const s = getActiveSession();
  s.messages = [];
  s.title = 'New Chat';
  saveState();
  renderHistory();
}

function toggleKeyVis() {
  const k = $('apiKey');
  k.type = k.type === 'password' ? 'text' : 'password';
  $('toggleKey').textContent = k.type === 'password' ? 'Show' : 'Hide';
}

function autoResize() {
  const p = $('prompt');
  p.style.height = 'auto';
  p.style.height = Math.min(p.scrollHeight, 120) + 'px';
}

function handleKey(e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    send();
  }
}

function renderChatList() {
  const list = $('chatList');
  list.innerHTML = '';
  sessions.forEach(s => {
    const row = document.createElement('div');
    row.className = 'chat-item' + (s.id === activeSessionId ? ' active' : '');
    const title = document.createElement('span');
    title.className = 'chat-title';
    title.textContent = s.title || 'New Chat';
    row.appendChild(title);

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'del-chat';
    del.textContent = 'Delete';
    del.onclick = e => {
      e.stopPropagation();
      sessions = sessions.filter(x => x.id !== s.id);
      if (activeSessionId === s.id) {
        activeSessionId = (sessions[0] && sessions[0].id) || null;
        getActiveSession();
      }
      saveState();
      renderChatList();
      renderHistory();
    };
    row.appendChild(del);

    row.onclick = () => {
      activeSessionId = s.id;
      saveState();
      renderHistory();
      closeChatsModal();
    };
    list.appendChild(row);
  });
}

function updateEngineToggle() {
  $('btnSingle').classList.toggle('active', engineMode === 'single');
  $('btnCouncil').classList.toggle('active', engineMode === 'council');
}

function updateBadges() {
  const wrap = $('keyBadges');
  wrap.innerHTML = '';
  ['gemini', 'grok', 'openrouter', 'groq'].forEach(p => {
    const hasKey = !!(localStorage.getItem(p + 'Key') || '').trim();
    const span = document.createElement('span');
    span.className = 'badge' + (hasKey ? ' ready' : '');
    span.textContent = PROVIDER_LABELS[p] + (hasKey ? ' [OK]' : ' (no key)');
    wrap.appendChild(span);
  });
}

function updateKeyAndModels() {
  const p = $('provider').value;
  const isWebLLM = p === 'webllm';
  $('keyRow').style.display = isWebLLM ? 'none' : 'block';
  $('webllmNote').style.display = isWebLLM ? 'block' : 'none';
  $('keyLabel').textContent = PROVIDER_LABELS[p] + ' API Key';
  $('apiKey').value = isWebLLM ? '' : (localStorage.getItem(p + 'Key') || '');

  const modelEl = $('model');
  modelEl.innerHTML = '';
  const models = PROVIDER_MODELS[p] || [];
  models.forEach(m => {
    const o = document.createElement('option');
    o.value = m;
    o.textContent = m;
    modelEl.appendChild(o);
  });
  const savedModel = localStorage.getItem(p + 'Model');
  if (savedModel && models.includes(savedModel)) modelEl.value = savedModel;
}

function renderModes() {
  const wrap = $('modeChips');
  wrap.innerHTML = '';
  Object.entries(MODES).forEach(([id, m]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (id === currentMode ? ' active' : '');
    b.textContent = m.name;
    b.onclick = () => {
      currentMode = id;
      $('systemInstruction').value = safeParse('modePrompts', {})[id] || m.system;
      renderModes();
      saveState();
    };
    wrap.appendChild(b);
  });
}

function buildEffectiveSystemPrompt() {
  const base = $('systemInstruction').value.trim();
  const learned = $('learnedProfile').value.trim();
  return learned ? [base, '', 'User Style Preferences:', learned].join('\n') : base;
}

function renderHistory() {
  const chatEl = $('chat');
  chatEl.innerHTML = '';
  const session = getActiveSession();
  session.messages.forEach(m => {
    if (m && m.role && m.content) addMsg(m.role, m.content, false, m.deliberation || null);
  });
  chatEl.scrollTop = chatEl.scrollHeight;
}

function addMsg(role, content, save = true, deliberation = null) {
  const chatEl = $('chat');
  const wrap = document.createElement('div');
  wrap.className = 'msg-wrap ' + role;

  const div = document.createElement('div');
  div.className = 'msg ' + role;
  div.textContent = content;
  wrap.appendChild(div);

  if (Array.isArray(deliberation) && deliberation.length > 0) {
    const details = document.createElement('details');
    details.className = 'deliberation';
    const summary = document.createElement('summary');
    summary.textContent = 'View Council Deliberation (' + deliberation.length + ' models)';
    details.appendChild(summary);

    deliberation.forEach(item => {
      const block = document.createElement('div');
      block.className = 'council-member';
      const title = document.createElement('strong');
      title.textContent = item.label;
      const body = document.createElement('pre');
      body.textContent = item.text;
      block.appendChild(title);
      block.appendChild(body);
      details.appendChild(block);
    });
    wrap.appendChild(details);
  }

  chatEl.appendChild(wrap);
  chatEl.scrollTop = chatEl.scrollHeight;

  if (save && role !== 'error') {
    const session = getActiveSession();
    if (role === 'user' && session.messages.length === 0) {
      session.title = String(content).slice(0, 36);
    }
    session.messages.push({ role, content, deliberation });
    saveState();
  }
}

async function callGemini(key, model, system, messages, temp) {
  const contents = messages.map(m => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }]
  }));
  const body = { contents, generationConfig: { temperature: temp } };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + encodeURIComponent(key);
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(await res.text());
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || '(no response)';
}

async function callOpenAICompatible(url, key, model, system, messages, temp) {
  const msgs = [];
  if (system) msgs.push({ role: 'system', content: system });
  msgs.push(...messages.map(m => ({ role: m.role, content: m.content })));
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
    body: JSON.stringify({ model, messages: msgs, temperature: temp })
  });
  if (!res.ok) throw new Error(await res.text());
  const data = await res.json();
  return data.choices?.[0]?.message?.content || '(no response)';
}

async function getWebLLMEngine(model, progressEl) {
  if (webllmEngine && webllmModel === model) return webllmEngine;
  if (webllmEngine) {
    try { await webllmEngine.unload(); } catch (e) {}
  }
  const webllm = await import('https://esm.run/@mlc-ai/web-llm');
  webllmEngine = await webllm.CreateMLCEngine(model, {
    initProgressCallback: p => {
      if (progressEl) progressEl.textContent = 'Loading local model... ' + Math.round((p.progress || 0) * 100) + '%';
    }
  });
  webllmModel = model;
  return webllmEngine;
}

async function callWebLLM(model, system, messages, temp, progressEl) {
  const engine = await getWebLLMEngine(model, progressEl);
  const msgs = [];
  if (system) msgs.push({ role: 'system', content: system });
  msgs.push(...messages.map(m => ({ role: m.role, content: m.content })));
  const reply = await engine.chat.completions.create({ messages: msgs, temperature: temp });
  return reply.choices?.[0]?.message?.content || '(no response)';
}

async function dispatchProvider(provider, system, messages, temp, thinkingEl = null) {
  const key = (localStorage.getItem(provider + 'Key') || '').trim();
  const savedModel = localStorage.getItem(provider + 'Model');
  const model = (savedModel && PROVIDER_MODELS[provider].includes(savedModel))
    ? savedModel
    : PROVIDER_MODELS[provider][0];

  if (provider === 'webllm') return await callWebLLM(model, system, messages, temp, thinkingEl);
  if (!key) throw new Error('Missing API key for ' + PROVIDER_LABELS[provider]);

  if (provider === 'gemini') return await callGemini(key, model, system, messages, temp);
  if (provider === 'grok') return await callOpenAICompatible('https://api.x.ai/v1/chat/completions', key, model, system, messages, temp);
  if (provider === 'openrouter') return await callOpenAICompatible('https://openrouter.ai/api/v1/chat/completions', key, model, system, messages, temp);
  if (provider === 'groq') return await callOpenAICompatible('https://api.groq.com/openai/v1/chat/completions', key, model, system, messages, temp);
  throw new Error('Unknown provider');
}

async function runCouncil(userText, system, temp, statusEl) {
  const activeProviders = ['gemini', 'grok', 'openrouter', 'groq'].filter(
    p => !!(localStorage.getItem(p + 'Key') || '').trim()
  );
  if (activeProviders.length < 2) {
    throw new Error('Council Mode needs at least 2 cloud API keys saved in Rules & Key.');
  }

  const currentMsgs = getActiveSession().messages;
  statusEl.textContent = 'Council Round 1: ' + activeProviders.map(p => PROVIDER_LABELS[p]).join(', ') + ' thinking...';
  const round1Results = await Promise.allSettled(
    activeProviders.map(async p => ({
      provider: p,
      label: PROVIDER_LABELS[p],
      text: await dispatchProvider(p, system, currentMsgs, temp)
    }))
  );

  const proposals = round1Results.filter(r => r.status === 'fulfilled').map(r => r.value);
  if (proposals.length === 0) {
    throw new Error(round1Results[0]?.reason?.message || 'All Council models failed.');
  }

  let deliberationLog = proposals.map(p => ({ label: p.label + ' - Initial Proposal', text: p.text }));
  let debateSummary = proposals.map(p => '[' + p.label + ' Proposal]:\n' + p.text).join('\n\n---\n\n');

  if ($('deepDebate').checked && proposals.length >= 2) {
    statusEl.textContent = 'Council Round 2: Cross-examining proposals...';
    const critiqueResults = await Promise.allSettled(
      proposals.map(async member => {
        const peerDrafts = proposals
          .filter(other => other.provider !== member.provider)
          .map(other => '[' + other.label + ']: ' + other.text)
          .join('\n\n');
        const critiquePrompt = [{
          role: 'user',
          content: 'User Question:\n' + userText + '\n\nOther AI Proposals:\n' + peerDrafts + '\n\nBriefly list any errors, weak logic, or missing edge cases.'
        }];
        return {
          label: member.label + ' - Peer Critique',
          text: await dispatchProvider(member.provider, 'You are a critical technical reviewer. Be concise.', critiquePrompt, 0.2)
        };
      })
    );
    const critiques = critiqueResults.filter(r => r.status === 'fulfilled').map(r => r.value);
    if (critiques.length > 0) {
      deliberationLog = [...deliberationLog, ...critiques];
      debateSummary += '\n\n=== PEER CRITIQUES ===\n\n' + critiques.map(c => '[' + c.label + ']:\n' + c.text).join('\n\n');
    }
  }

  const chosenChair = activeProviders.includes($('chairman').value) ? $('chairman').value : proposals[0].provider;
  statusEl.textContent = 'Synthesizing final verdict via ' + PROVIDER_LABELS[chosenChair] + '...';
  const synthesisMessages = [{
    role: 'user',
    content: 'Original User Request:\n' + userText + '\n\nCouncil Deliberation:\n' + debateSummary + '\n\nSynthesize the single best, unified response. Follow all system formatting rules without mentioning the council.'
  }];

  const finalVerdict = await dispatchProvider(chosenChair, system, synthesisMessages, temp);
  return { finalVerdict, deliberationLog };
}

async function updateLearnedPreferences() {
  const userMsgs = getActiveSession().messages.filter(m => m.role === 'user').slice(-8).map(m => m.content);
  if (userMsgs.length < 3) return;
  const helperProvider = ['gemini', 'groq', 'openrouter', 'grok'].find(p => !!(localStorage.getItem(p + 'Key') || '').trim());
  if (!helperProvider) return;
  try {
    const analysisPrompt = [{
      role: 'user',
      content: 'Extract up to 5 concise bullet points describing the user communication style and technical preferences from these prompts:\n\n' + userMsgs.join('\n---\n')
    }];
    const summary = await dispatchProvider(helperProvider, 'Extract concise user style preferences.', analysisPrompt, 0.2);
    if (summary && !summary.startsWith('(no response)')) {
      $('learnedProfile').value = summary.trim();
      localStorage.setItem('leoaiLearnedProfile', $('learnedProfile').value);
    }
  } catch (e) {}
}

async function send() {
  const promptEl = $('prompt');
  const text = promptEl.value.trim();
  if (!text) return;

  promptEl.value = '';
  promptEl.style.height = 'auto';
  $('send').disabled = true;

  addMsg('user', text, true);

  const chatEl = $('chat');
  const thinkingWrap = document.createElement('div');
  thinkingWrap.className = 'msg-wrap assistant';
  const thinking = document.createElement('div');
  thinking.className = 'msg assistant';
  thinking.textContent = '...';
  thinkingWrap.appendChild(thinking);
  chatEl.appendChild(thinkingWrap);
  chatEl.scrollTop = chatEl.scrollHeight;

  const system = buildEffectiveSystemPrompt();
  const temp = MODES[currentMode].temp;

  try {
    if (engineMode === 'council') {
      const { finalVerdict, deliberationLog } = await runCouncil(text, system, temp, thinking);
      thinkingWrap.remove();
      addMsg('assistant', finalVerdict, true, deliberationLog);
    } else {
      const reply = await dispatchProvider($('provider').value, system, getActiveSession().messages, temp, thinking);
      thinkingWrap.remove();
      addMsg('assistant', reply, true);
    }
    userPromptCount++;
    saveState();
    if (userPromptCount % 5 === 0) updateLearnedPreferences();
  } catch (e) {
    thinkingWrap.remove();
    getActiveSession().messages.pop();
    saveState();
    addMsg('error', 'Error: ' + (e.message || e), false);
  } finally {
    $('send').disabled = false;
  }
}

try { loadState(); } catch (e) { localStorage.removeItem('leoaiState'); loadState(); }