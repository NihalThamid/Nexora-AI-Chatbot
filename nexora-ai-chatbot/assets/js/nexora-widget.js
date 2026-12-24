(() => {
  const cfg = window.nexoraWidgetConfig || {
    endpoint: '/wp-json/nexora/v1/chat',
    brandName: 'Nexora AI',
    primaryColor: '#7F54B3',
    greeting: 'Welcome! How can I help you today?',
  };

  const host = document.getElementById('nexora-chatbot-host');
  if (!host || host.shadowRoot) return;

  const safePrimary =
    typeof cfg.primaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(cfg.primaryColor)
      ? cfg.primaryColor
      : '#7F54B3';

  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; font-family: Inter, system-ui, -apple-system, sans-serif; }
    .launcher {
      position: fixed; bottom: 20px; right: 20px; z-index: 2147483000;
      width: 56px; height: 56px; border-radius: 50%; border: none;
      background: ${safePrimary}; color: #fff; cursor: pointer;
      box-shadow: 0 10px 28px rgba(23,19,33,0.22); font-size: 20px;
    }
    .panel {
      position: fixed; bottom: 88px; right: 20px; z-index: 2147483000;
      width: min(380px, calc(100vw - 32px)); height: 520px;
      background: #fff; border: 1px solid #E9E4EF; border-radius: 16px;
      box-shadow: 0 20px 50px rgba(23,19,33,0.18); display: none;
      flex-direction: column; overflow: hidden; color: #24212B;
    }
    .panel.open { display: flex; }
    .header {
      background: ${safePrimary}; color: #fff; padding: 14px 16px;
      font-weight: 600; font-size: 14px; display: flex; justify-content: space-between; align-items: center;
    }
    .messages { flex: 1; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
    .msg { max-width: 84%; padding: 9px 12px; border-radius: 12px; font-size: 13px; line-height: 1.45; white-space: pre-wrap; }
    .msg.assistant { background: #F7F2FC; align-self: flex-start; border: 1px solid #E9E4EF; }
    .msg.user { background: ${safePrimary}; color: #fff; align-self: flex-end; }
    form { display: flex; gap: 8px; padding: 12px; border-top: 1px solid #E9E4EF; }
    input { flex: 1; border: 1px solid #E9E4EF; border-radius: 8px; padding: 9px 10px; font-size: 13px; }
    button.send { background: ${safePrimary}; color: #fff; border: none; border-radius: 8px; padding: 0 14px; font-weight: 600; cursor: pointer; }
  `;
  shadow.appendChild(style);

  const panel = document.createElement('section');
  panel.className = 'panel';
  panel.setAttribute('aria-label', cfg.brandName);

  const header = document.createElement('div');
  header.className = 'header';
  const title = document.createElement('span');
  title.textContent = cfg.brandName;
  const closeBtn = document.createElement('button');
  closeBtn.textContent = 'Close';
  closeBtn.style.cssText = 'background:transparent;border:none;color:#fff;cursor:pointer;font-size:12px;';
  header.append(title, closeBtn);

  const list = document.createElement('div');
  list.className = 'messages';
  const addBubble = (role, text) => {
    const div = document.createElement('div');
    div.className = 'msg ' + role;
    div.textContent = text;
    list.appendChild(div);
    list.scrollTop = list.scrollHeight;
  };
  addBubble('assistant', cfg.greeting);

  const form = document.createElement('form');
  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = 'Ask a question...';
  const send = document.createElement('button');
  send.type = 'submit';
  send.className = 'send';
  send.textContent = 'Send';
  form.append(input, send);

  panel.append(header, list, form);

  const launcher = document.createElement('button');
  launcher.className = 'launcher';
  launcher.type = 'button';
  launcher.setAttribute('aria-label', 'Open chat assistant');
  launcher.textContent = 'AI';

  launcher.addEventListener('click', () => panel.classList.toggle('open'));
  closeBtn.addEventListener('click', () => panel.classList.remove('open'));

  const sessionKey = 'nexora_session_id';
  const sessionId = sessionStorage.getItem(sessionKey) || ('nx_' + Math.random().toString(36).slice(2, 12));
  sessionStorage.setItem(sessionKey, sessionId);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const message = input.value.trim();
    if (!message) return;
    input.value = '';
    addBubble('user', message);
    try {
      const res = await fetch(cfg.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, session_id: sessionId, page_url: window.location.pathname }),
      });
      const data = await res.json();
      addBubble('assistant', data.reply || data.message || 'Unable to reach assistant.');
    } catch {
      addBubble('assistant', 'Network error. Please try again.');
    }
  });

  shadow.append(panel, launcher);
})();
