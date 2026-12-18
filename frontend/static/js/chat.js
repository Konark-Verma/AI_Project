/**
 * TravelBot — API & Conversation Controller
 * Connects the Mosaic Prompt Studio UI to Spring Boot /api/chat and /api/trips.
 */
(function () {
  'use strict';

  const chatBody = document.getElementById('chat-body');
  const chatForm = document.getElementById('chat-form');
  const chatStudio = document.getElementById('chat-studio');
  const messageInput = document.getElementById('message');
  const sendBtn = document.getElementById('chat-send-btn');
  const clearBtn = document.getElementById('chat-clear-btn');
  const buildStrip = document.getElementById('chat-build-strip');
  const buildBar = document.getElementById('chat-build-bar');
  const buildPct = document.getElementById('chat-build-pct');
  const buildSteps = Array.from(document.querySelectorAll('#chat-build-steps .mpt-step'));

  let stepTimer = 0;

  function appendMessage(text, sender) {
    if (!chatBody) return;
    const messageCard = document.createElement('div');
    messageCard.className = `mpt-msg ${sender}`;
    const roleLabel = sender === 'user' ? 'You' : 'TravelBot';
    messageCard.innerHTML = `<span class="mpt-msg-role">${roleLabel}</span><p>${escapeHtml(text).replace(/\n/g, '<br>')}</p>`;
    chatBody.appendChild(messageCard);
    chatBody.scrollTop = chatBody.scrollHeight;
  }

  function appendActionButton(text, trip) {
    if (!chatBody || !trip) return;
    const card = document.createElement('div');
    card.className = 'mpt-trip-ready';

    const src = escapeHtml(trip.source || '');
    const dest = escapeHtml(trip.destination || '');
    const days = Number(trip.days || 1);
    const travelers = Number(trip.travelers || 1);
    const budget = Math.round(Number(trip.budget || 0)).toLocaleString('en-IN');

    card.innerHTML = `
      <div class="mpt-trip-info">
        <strong>${src} &rarr; ${dest}</strong>
        <span>${days} days · ${travelers} travelers · ₹${budget}</span>
      </div>
      <button type="button" class="mpt-save-plan-btn">${escapeHtml(text)}</button>
    `;

    const button = card.querySelector('button');
    if (button) {
      button.addEventListener('click', async () => {
        button.disabled = true;
        button.textContent = 'Saving trip...';
        try {
          const created = await apiFetch('/api/trips', {
            method: 'POST',
            body: JSON.stringify({
              source: trip.source,
              destination: trip.destination,
              travelers: Number(trip.travelers),
              budget: Number(trip.budget),
              days: Number(trip.days),
              travelType: trip.travel_type || 'city'
            })
          });
          localStorage.setItem('lastTripId', String(created.id));
          window.location.href = `/result.html?tripId=${created.id}`;
        } catch (err) {
          button.disabled = false;
          button.textContent = text;
          appendMessage(`Could not save plan: ${err.message}`, 'bot');
        }
      });
    }

    chatBody.appendChild(card);
    chatBody.scrollTop = chatBody.scrollHeight;
  }

  function startThinkingProgress() {
    if (!buildStrip || !buildSteps.length) return;
    window.clearInterval(stepTimer);
    buildStrip.hidden = false;
    let current = 0;

    function renderStep(idx) {
      buildSteps.forEach((li, i) => {
        if (i < idx) li.setAttribute('data-state', 'done');
        else if (i === idx) li.setAttribute('data-state', 'active');
        else li.setAttribute('data-state', 'todo');
      });
      const pct = Math.min(92, Math.round(((idx + 1) / buildSteps.length) * 90));
      if (buildBar) buildBar.style.transform = `scaleX(${(pct / 100).toFixed(2)})`;
      if (buildPct) buildPct.textContent = `${pct}%`;
    }

    renderStep(0);
    stepTimer = window.setInterval(() => {
      if (current < buildSteps.length - 1) {
        current++;
        renderStep(current);
      }
    }, 650);
  }

  function stopThinkingProgress() {
    window.clearInterval(stepTimer);
    if (!buildStrip) return;
    if (buildBar) buildBar.style.transform = 'scaleX(1)';
    if (buildPct) buildPct.textContent = '100%';
    buildSteps.forEach((li) => li.setAttribute('data-state', 'done'));
    window.setTimeout(() => {
      buildStrip.hidden = true;
      if (buildBar) buildBar.style.transform = 'scaleX(0)';
    }, 220);
  }

  async function sendStandaloneChat(message) {
    return apiFetch('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ message })
    });
  }

  function triggerSubmit(event) {
    if (event) event.preventDefault();
    if (!messageInput) return;

    const raw = messageInput.value.trim();
    if (!raw) {
      if (chatStudio) {
        chatStudio.setAttribute('data-nudge', 'true');
        window.setTimeout(() => chatStudio.removeAttribute('data-nudge'), 480);
      }
      messageInput.focus();
      return;
    }

    // Append user-selected transport hint cleanly if non-Auto chosen
    const ctx = window.tpChatContext || {};
    let outgoing = raw;
    if (ctx.transport && ctx.transport !== 'Auto (ML)' && !raw.toLowerCase().includes(ctx.transport.toLowerCase())) {
      outgoing = `${raw} (preferred transport: ${ctx.transport})`;
    }

    appendMessage(raw, 'user');
    messageInput.value = '';
    if (typeof window.tpSyncChatInput === 'function') window.tpSyncChatInput();
    messageInput.focus();
    if (sendBtn) sendBtn.disabled = true;

    startThinkingProgress();

    sendStandaloneChat(outgoing)
      .then((data) => {
        stopThinkingProgress();
        appendMessage(data.reply, 'bot');
        if (data.plan && data.trip) {
          appendActionButton('Save & View Full Plan', data.trip);
        }
      })
      .catch((err) => {
        stopThinkingProgress();
        appendMessage(`Error: ${err.message}`, 'bot');
      })
      .finally(() => {
        if (sendBtn) sendBtn.disabled = false;
      });
  }

  if (chatForm) {
    chatForm.addEventListener('submit', triggerSubmit);
  }

  if (messageInput) {
    messageInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        triggerSubmit(e);
      }
    });
  }

  if (clearBtn && chatBody) {
    clearBtn.addEventListener('click', () => {
      chatBody.innerHTML = '';
      appendMessage(
        'Hello! Tell me where you want to go, how many people are traveling, your budget, and how many days you have. Example: Plan a 5-day trip from Delhi to Goa for 2 people with ₹50000.',
        'bot'
      );
      if (messageInput) messageInput.focus();
    });
  }

  function renderUserTag() {
    const tagEl = document.getElementById('nav-user-tag');
    if (!tagEl || typeof getAuthUser !== 'function') return;
    const user = getAuthUser();
    const displayName = user && (user.name || user.fullName || user.email);
    if (displayName && typeof escapeHtml === 'function') {
      tagEl.innerHTML = escapeHtml(displayName);
      tagEl.hidden = false;
    }
  }

  // Expose globally for existing inline load handler compatibility
  window.appendMessage = appendMessage;
  window.appendActionButton = appendActionButton;

  window.addEventListener('load', () => {
    if (typeof requireAuth === 'function' && !requireAuth()) return;
    renderUserTag();
    if (chatBody && chatBody.children.length === 0) {
      appendMessage(
        'Hello! Tell me where you want to go, how many people are traveling, your budget, and how many days you have. Example: Plan a 5-day trip from Delhi to Goa for 2 people with ₹50000.',
        'bot'
      );
    }
  });
})();
