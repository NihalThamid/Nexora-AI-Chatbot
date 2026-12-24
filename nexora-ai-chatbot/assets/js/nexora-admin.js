(() => {
  const root = document.getElementById('nexora-admin-root');
  if (!root) return;

  const cfg = window.nexoraAdminConfig || {};
  const card = document.createElement('div');
  card.style.cssText =
    'margin-top:16px;padding:16px;background:#fff;border:1px solid #E9E4EF;border-radius:10px;max-width:640px;';

  const heading = document.createElement('h2');
  heading.textContent = 'Cloud Backend Connection';
  heading.style.cssText = 'margin:0 0 8px;font-size:16px;color:#24212B;';

  const statusText = document.createElement('p');
  statusText.textContent = cfg.cloudConnected
    ? 'Cloud credentials detected from wp-config.php or plugin options.'
    : 'Not connected to Nexora Cloud yet. Define NEXORA_CLOUD_URL, NEXORA_SITE_KEY, and NEXORA_SITE_SECRET in wp-config.php.';
  statusText.style.cssText = 'margin:0 0 12px;color:#77717F;font-size:13px;';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'Verify Cloud Connection';
  btn.className = 'button button-primary';
  btn.disabled = !cfg.cloudConnected;

  const result = document.createElement('p');
  result.style.cssText = 'margin:10px 0 0;font-size:13px;color:#24212B;';

  btn.addEventListener('click', async () => {
    btn.disabled = true;
    result.textContent = 'Verifying HMAC-signed connection...';
    try {
      const form = new URLSearchParams();
      form.set('action', 'nexora_verify_cloud');
      form.set('nonce', cfg.adminNonce || '');
      const res = await fetch(cfg.ajaxUrl || '/wp-admin/admin-ajax.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        body: form.toString(),
      });
      const json = await res.json();
      if (json && json.success) {
        result.textContent = 'Connection verified successfully.';
      } else {
        result.textContent = (json && json.data && json.data.message) || 'Verification failed.';
      }
    } catch {
      result.textContent = 'Network error while verifying cloud connection.';
    } finally {
      btn.disabled = !cfg.cloudConnected;
    }
  });

  card.append(heading, statusText, btn, result);
  root.appendChild(card);
})();
