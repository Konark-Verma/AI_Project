let currentPlan = null;
let currentTripId = null;
let currentTripMeta = null;
let currentShareToken = null;
let isSharedView = false;

function getTravelType() {
    let tt = localStorage.getItem('travelType');
    if (!tt) {
        const params = new URLSearchParams(window.location.search);
        tt = params.get('type') || 'city';
        if (tt === 'state') tt = 'city';
        localStorage.setItem('travelType', tt);
    }
    if (tt === 'state') {
        tt = 'city';
        localStorage.setItem('travelType', tt);
    }
    return tt;
}

async function planTrip() {
    if (!requireAuth()) return;

    const source = document.getElementById('source').value.trim();
    const destination = document.getElementById('destination').value.trim();
    const travelers = parseInt(document.getElementById('travelers').value, 10);
    const budget = parseFloat(document.getElementById('budget').value);
    const days = parseInt(document.getElementById('days').value, 10);
    const transportEl = document.getElementById('forced-transport');
    const forcedTransport = transportEl && transportEl.value ? transportEl.value : null;
    const dateEl = document.getElementById('departure-date');
    const departureDate = dateEl && dateEl.value ? dateEl.value : null;
    const travelType = getTravelType();

    const errorBox = document.getElementById('plan-error');
    const submitBtn = document.getElementById('plan-submit-btn');
    if (errorBox) errorBox.style.display = 'none';

    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Generating AI Plan...';
    }

    try {
        const body = {
            source,
            destination,
            travelers,
            budget,
            days,
            travelType
        };
        if (forcedTransport) {
            body.forcedTransport = forcedTransport;
        }
        if (departureDate) {
            body.departureDate = departureDate;
        }
        const created = await apiFetch('/api/trips', {
            method: 'POST',
            body: JSON.stringify(body)
        });

        localStorage.setItem('lastTripId', String(created.id));
        window.location.href = `/result.html?tripId=${created.id}`;
    } catch (err) {
        const details = err && err.payload && err.payload.details;
        const feasibility = details && details.feasibility;
        if (errorBox && err && err.status === 422 && feasibility) {
            errorBox.classList.add('is-rich');
            errorBox.innerHTML = buildNotPossibleHTML(feasibility, {
                source,
                destination,
                budget,
                days,
                travelers,
                mode: 'search'
            });
            errorBox.style.display = 'block';
        } else if (errorBox) {
            errorBox.classList.remove('is-rich');
            errorBox.textContent = err.message || 'Could not generate travel plan.';
            errorBox.style.display = 'block';
        } else {
            alert(err.message || 'Could not generate travel plan.');
        }
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Generate Travel Plan';
        }
    }
}

async function loadResults() {
    const params = new URLSearchParams(window.location.search);
    const tripIdParam = params.get('tripId') || localStorage.getItem('lastTripId');
    const resultsEl = document.getElementById('results');

    if (!tripIdParam) {
        resultsEl.innerHTML = `<div class="card"><h2>No trip selected</h2><p><a href="/search.html">Plan a new trip</a> or choose one from <a href="/index.html">Home</a>.</p></div>`;
        return;
    }

    isSharedView = false;
    currentTripId = Number(tripIdParam);
    localStorage.setItem('lastTripId', String(currentTripId));

    const chatWidget = document.getElementById('trip-chat-widget');
    if (chatWidget) chatWidget.hidden = false;

    try {
        const tripRecord = await apiFetch(`/api/trips/${currentTripId}`);
        const titleEl = document.getElementById('trip-page-title');
        if (titleEl) {
            titleEl.textContent = `${tripRecord.source} → ${tripRecord.destination}`;
        }

        currentPlan = tripRecord.plan || {};
        currentTripMeta = tripRecord;
        currentShareToken = tripRecord.shareToken || null;
        const renderedBlocked = renderResults(currentPlan, null, currentTripMeta);
        await initChat(currentTripId);

        if (!renderedBlocked && currentPlan.coords && currentPlan.coords.length > 0) {
            showMap(currentPlan.coords);
        }
    } catch (err) {
        resultsEl.innerHTML = `<div class="card"><h2>Failed to load trip</h2><p>${escapeHtml(err.message)}</p></div>`;
    }
}

async function loadSharedResults(shareToken) {
    const resultsEl = document.getElementById('results');
    const chatWidget = document.getElementById('trip-chat-widget');
    if (chatWidget) chatWidget.hidden = true;

    isSharedView = true;
    currentTripId = null;
    currentShareToken = shareToken;

    try {
        const sharedRecord = await apiFetch(`/api/trips/share/${encodeURIComponent(shareToken)}`, {
            skipAuthRedirect: true
        });
        const titleEl = document.getElementById('trip-page-title');
        if (titleEl) {
            titleEl.textContent = `${sharedRecord.source} → ${sharedRecord.destination}`;
        }

        currentPlan = sharedRecord.plan || {};
        currentTripMeta = sharedRecord;
        renderResults(currentPlan, null, currentTripMeta);

        if (currentPlan.coords && currentPlan.coords.length > 0) {
            showMap(currentPlan.coords);
        }
    } catch (err) {
        resultsEl.innerHTML = `
          <div class="card">
            <h2>Shared trip unavailable</h2>
            <p>${escapeHtml(err.message || 'This shared trip link is invalid or has been revoked.')}</p>
            <div class="trip-actions-row">
              <a class="trip-action-btn trip-action-btn-primary" href="/search.html">Plan Your Own Trip</a>
              <a class="trip-action-btn" href="/index.html">Back to Home</a>
            </div>
          </div>`;
    }
}

function appendChatMessage(text, sender) {
    const body = document.getElementById('chat-body');
    if (!body) return;

    const messageCard = document.createElement('div');
    messageCard.className = `chat-message ${sender}`;
    messageCard.innerHTML = `<p>${escapeHtml(text).replace(/\n/g, '<br>')}</p>`;
    body.appendChild(messageCard);
    body.scrollTop = body.scrollHeight;
}

async function sendChatMessage(message) {
    return apiFetch('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
            tripId: currentTripId,
            message,
            previewOnly: true
        })
    });
}

function buildFallbackDiffItems(oldPlan, newPlan, oldMeta, newTrip) {
    const items = [];
    if (oldMeta && newTrip && newTrip.source && oldMeta.source && newTrip.source !== oldMeta.source) {
        items.push({ field: 'Origin', before: oldMeta.source, after: newTrip.source });
    }
    if (oldMeta && newTrip && newTrip.destination && oldMeta.destination && newTrip.destination !== oldMeta.destination) {
        items.push({ field: 'Destination', before: oldMeta.destination, after: newTrip.destination });
    }
    if (oldMeta && newTrip && newTrip.departure_date && newTrip.departure_date !== oldMeta.departureDate) {
        items.push({ field: 'Departure', before: oldMeta.departureDate || 'Not set', after: newTrip.departure_date });
    }
    if (oldPlan && newPlan && oldPlan.transport !== newPlan.transport) {
        items.push({ field: 'Transport', before: oldPlan.transport || '—', after: newPlan.transport || '—' });
    }
    if (oldMeta && newTrip && newTrip.budget !== undefined && Number(oldMeta.budget) !== Number(newTrip.budget)) {
        items.push({
            field: 'Budget',
            before: `₹${Math.round(Number(oldMeta.budget)).toLocaleString('en-IN')}`,
            after: `₹${Math.round(Number(newTrip.budget)).toLocaleString('en-IN')}`
        });
    }
    if (oldMeta && newTrip && newTrip.days !== undefined && Number(oldMeta.days) !== Number(newTrip.days)) {
        items.push({ field: 'Duration', before: `${oldMeta.days} days`, after: `${newTrip.days} days` });
    }
    const oldDays = Array.isArray(oldPlan && oldPlan.itinerary) ? oldPlan.itinerary : [];
    const newDays = Array.isArray(newPlan && newPlan.itinerary) ? newPlan.itinerary : [];
    const maxDays = Math.max(oldDays.length, newDays.length);
    for (let i = 0; i < maxDays; i++) {
        const b = oldDays[i] || '(Not scheduled)';
        const a = newDays[i] || '(Removed)';
        if (b !== a) {
            items.push({ field: `Day ${i + 1}`, before: b, after: a });
        }
    }
    return items;
}

function appendDiffActionCard(chatData) {
    const body = document.getElementById('chat-body');
    if (!body || !chatData || !chatData.plan) return;

    const diffs = Array.isArray(chatData.diffItems) && chatData.diffItems.length > 0
        ? chatData.diffItems
        : buildFallbackDiffItems(currentPlan, chatData.plan, currentTripMeta, chatData.trip);

    if (diffs.length === 0) return;

    const card = document.createElement('div');
    card.className = 'chat-diff-card';

    const rowsHTML = diffs.map(item => `
      <div class="chat-diff-row">
        <div class="chat-diff-field">${escapeHtml(item.field || 'Update')}</div>
        <div class="chat-diff-cols">
          <div class="chat-diff-before"><span>Before</span><p>${escapeHtml(item.before || '—')}</p></div>
          <div class="chat-diff-after"><span>After</span><p>${escapeHtml(item.after || '—')}</p></div>
        </div>
      </div>`).join('');

    card.innerHTML = `
      <div class="chat-diff-head">
        <strong>Proposed Trip Update</strong>
        <span class="chat-diff-badge">${diffs.length} change${diffs.length === 1 ? '' : 's'}</span>
      </div>
      <div class="chat-diff-list">${rowsHTML}</div>
      <div class="chat-diff-actions">
        <button type="button" class="chat-diff-apply-btn">Apply to Saved Trip</button>
        <button type="button" class="chat-diff-dismiss-btn">Dismiss</button>
      </div>
    `;

    const applyBtn = card.querySelector('.chat-diff-apply-btn');
    const dismissBtn = card.querySelector('.chat-diff-dismiss-btn');
    const badge = card.querySelector('.chat-diff-badge');
    const summaryText = diffs.map(d => d.field).join(', ');

    if (applyBtn) {
        applyBtn.addEventListener('click', async () => {
            applyBtn.disabled = true;
            if (dismissBtn) dismissBtn.disabled = true;
            applyBtn.textContent = 'Saving...';
            try {
                const updated = await apiFetch('/api/chat/apply', {
                    method: 'POST',
                    body: JSON.stringify({
                        tripId: currentTripId,
                        plan: chatData.plan,
                        trip: chatData.trip || null,
                        summary: summaryText
                    })
                });

                const previousPlan = currentPlan;
                currentPlan = (updated && updated.plan) ? updated.plan : chatData.plan;
                if (updated) {
                    currentTripMeta = updated;
                    currentShareToken = updated.shareToken || currentShareToken;
                    const titleEl = document.getElementById('trip-page-title');
                    if (titleEl && updated.source && updated.destination) {
                        titleEl.textContent = `${updated.source} → ${updated.destination}`;
                    }
                }

                renderResults(currentPlan, previousPlan, currentTripMeta);
                if (currentPlan.coords && currentPlan.coords.length > 0) {
                    showMap(currentPlan.coords);
                }

                applyBtn.textContent = 'Applied ✓';
                if (dismissBtn) dismissBtn.remove();
                if (badge) {
                    badge.textContent = 'Saved';
                    badge.classList.add('is-applied');
                }
                card.classList.add('is-applied');
            } catch (err) {
                applyBtn.disabled = false;
                if (dismissBtn) dismissBtn.disabled = false;
                applyBtn.textContent = 'Apply to Saved Trip';
                appendChatMessage(`Could not apply update: ${err.message}`, 'bot');
            }
        });
    }

    if (dismissBtn) {
        dismissBtn.addEventListener('click', () => {
            if (applyBtn) applyBtn.remove();
            dismissBtn.remove();
            if (badge) badge.textContent = 'Dismissed';
            card.classList.add('is-dismissed');
        });
    }

    body.appendChild(card);
    body.scrollTop = body.scrollHeight;
}

async function initChat(tripId) {
    const chatBody = document.getElementById('chat-body');
    const chatForm = document.getElementById('chat-form');
    const chatMessage = document.getElementById('chat-message');
    const sendBtn = document.getElementById('chat-send-btn');
    if (!chatBody || !chatForm || !chatMessage) return;

    chatBody.innerHTML = '';

    try {
        const history = await apiFetch(`/api/trips/${tripId}/messages`);
        if (history && history.length > 0) {
            history.forEach(msg => {
                const senderClass = msg.sender === 'USER' ? 'user' : 'bot';
                appendChatMessage(msg.message, senderClass);
            });
        } else {
            appendChatMessage('Ask me about your itinerary, transport, budget, weather, or ask me to replan this trip.', 'bot');
        }
    } catch (err) {
        appendChatMessage('Ask me about your itinerary, transport, budget, weather, or attractions for this trip.', 'bot');
    }

    if (chatForm.dataset.bound === 'true') return;
    chatForm.dataset.bound = 'true';

    chatForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const message = chatMessage.value.trim();
        if (!message) return;

        appendChatMessage(message, 'user');
        chatMessage.value = '';
        if (sendBtn) sendBtn.disabled = true;

        try {
            const data = await sendChatMessage(message);
            appendChatMessage(data.reply, 'bot');

            if (data.replanned && data.plan) {
                if (data.applied) {
                    const previousPlan = currentPlan;
                    currentPlan = data.plan;
                    if (data.trip && currentTripMeta) {
                        currentTripMeta = {
                            ...currentTripMeta,
                            days: data.trip.days ?? currentTripMeta.days,
                            travelers: data.trip.travelers ?? currentTripMeta.travelers,
                            budget: data.trip.budget ?? currentTripMeta.budget,
                        };
                    }
                    renderResults(data.plan, previousPlan, currentTripMeta);
                    if (data.plan.coords && data.plan.coords.length > 0) {
                        showMap(data.plan.coords);
                    }
                } else {
                    appendDiffActionCard(data);
                }
            }
        } catch (err) {
            appendChatMessage(`Error: ${err.message}`, 'bot');
        } finally {
            if (sendBtn) sendBtn.disabled = false;
        }
    });
}

function transportEstimatePreview(plan) {
    if (!plan) return '—';
    if (plan.transport === 'Flight' && plan.flights && plan.flights.price) return plan.flights.price;
    if (plan.transport === 'Train' && plan.train && plan.train.price) return plan.train.price;
    return plan.distance ? `${plan.distance} km route` : '—';
}

function buildPlanComparison(previousPlan, newPlan) {
    if (!previousPlan || !newPlan) return '';
    return `
<div class="card plan-comparison">
<h2>Previous vs updated</h2>
<div class="comparison-grid">
<div class="comparison-col">
<h3>Before</h3>
<p><strong>Transport:</strong> ${escapeHtml(previousPlan.transport || '—')}</p>
<p><strong>Transit estimate:</strong> ${escapeHtml(transportEstimatePreview(previousPlan))}</p>
</div>
<div class="comparison-col">
<h3>After</h3>
<p><strong>Transport:</strong> ${escapeHtml(newPlan.transport || '—')}</p>
<p><strong>Transit estimate:</strong> ${escapeHtml(transportEstimatePreview(newPlan))}</p>
</div>
</div>
</div>`;
}

const WMO_WEATHER_LABELS = {
    0: 'Clear sky',
    1: 'Mainly clear',
    2: 'Partly cloudy',
    3: 'Overcast',
    45: 'Foggy',
    48: 'Rime fog',
    51: 'Light drizzle',
    53: 'Moderate drizzle',
    55: 'Dense drizzle',
    61: 'Light rain',
    63: 'Moderate rain',
    65: 'Heavy rain',
    71: 'Light snow',
    73: 'Moderate snow',
    75: 'Heavy snow',
    80: 'Rain showers',
    81: 'Moderate showers',
    82: 'Heavy showers',
    95: 'Thunderstorm',
    96: 'Thunderstorm with hail',
    99: 'Severe thunderstorm'
};

function derivePackingTips(tempVal, conditionText, rainProb, days, travelType) {
    const tips = [];
    const tempNum = typeof tempVal === 'number' ? tempVal : parseFloat(String(tempVal));
    if (!Number.isNaN(tempNum)) {
        if (tempNum >= 29) {
            tips.push('Breathable cotton clothing, sunglasses, and SPF sunscreen');
            tips.push('Refillable water bottle for daytime sightseeing');
        } else if (tempNum >= 18) {
            tips.push('Light breathable layers plus a light evening overshirt');
            tips.push('Comfortable walking shoes for city exploration');
        } else if (tempNum >= 10) {
            tips.push('Medium jacket or sweater for cooler mornings and evenings');
            tips.push('Closed walking shoes and layered tops');
        } else {
            tips.push('Warm insulated jacket, thermal innerwear, and gloves');
            tips.push('Woolen socks and cold-weather footwear');
        }
    } else {
        tips.push('Comfortable layered clothing and walking shoes');
    }
    if ((rainProb !== null && rainProb >= 35) || /rain|shower|storm|drizzle/i.test(conditionText || '')) {
        tips.push('Compact travel umbrella or waterproof rain shell');
    }
    if (Number(days || 1) >= 4) {
        tips.push('Power bank, universal charger, and small daypack');
    } else {
        tips.push('Power bank and digital copies of tickets');
    }
    if (travelType === 'international') {
        tips.push('Passport folder, plug adapter, and offline booking copies');
    }
    return tips.slice(0, 4);
}

function buildWeatherPackingHTML(data, tripMeta) {
    const w = data && data.weather ? data.weather : null;
    if (!w) return '';

    const destLabel = w.city || (tripMeta && tripMeta.destination) || (Array.isArray(data.route) && data.route[data.route.length - 1]) || 'Destination';
    const rawCondition = (w.weather && w.weather !== 'Not available') ? w.weather : 'Live forecast';
    const tempDisplay = w.temperature || 'N/A';
    const feelsDisplay = w.feels_like ? `Feels like ${w.feels_like}` : (w.high_low || 'Current');
    const condSub = w.rain_chance ? `${w.rain_chance} rain chance` : (w.high_low || 'Open-Meteo');
    const humidityDisplay = w.humidity || 'N/A';
    const windSub = w.wind ? `${w.wind} wind` : 'Relative humidity';

    const tips = (Array.isArray(w.packing_tips) && w.packing_tips.length > 0)
        ? w.packing_tips
        : derivePackingTips(tempDisplay, rawCondition, null, tripMeta && tripMeta.days, data && data.travel_type);

    return `<div id="weather-packing-card" class="card weather-card">
      <div class="flight-card-head">
        <h2>Destination Weather &amp; Packing Snapshot</h2>
        <span class="flight-route-badge">${escapeHtml(destLabel)}</span>
      </div>
      <div class="weather-stats">
        <div class="weather-stat">
          <small>Temperature</small>
          <strong>${escapeHtml(tempDisplay)}</strong>
          <span>${escapeHtml(feelsDisplay)}</span>
        </div>
        <div class="weather-stat">
          <small>Condition</small>
          <strong>${escapeHtml(rawCondition)}</strong>
          <span>${escapeHtml(condSub)}</span>
        </div>
        <div class="weather-stat">
          <small>Humidity</small>
          <strong>${escapeHtml(humidityDisplay)}</strong>
          <span>${escapeHtml(windSub)}</span>
        </div>
      </div>
      <div class="packing-wrap">
        <span class="packing-label">Suggested Packing</span>
        <ul class="packing-list">
          ${tips.map(tip => `<li>${escapeHtml(tip)}</li>`).join('')}
        </ul>
      </div>
    </div>`;
}

async function hydrateWeatherIfNeeded(data, tripMeta) {
    if (!data || data.__weatherHydrated) return;
    const w = data.weather || {};
    const needsRefresh = !w.temperature
        || w.temperature === 'N/A'
        || w.weather === 'Data unavailable'
        || w.weather === 'Not available'
        || !Array.isArray(w.packing_tips);

    if (!needsRefresh) return;
    data.__weatherHydrated = true;

    try {
        let lat = null;
        let lon = null;
        if (Array.isArray(data.coords) && data.coords.length > 0) {
            const last = data.coords[data.coords.length - 1];
            if (Array.isArray(last) && last.length >= 2) {
                lat = last[0];
                lon = last[1];
            }
        }
        const destName = w.city || (tripMeta && tripMeta.destination) || (Array.isArray(data.route) && data.route[data.route.length - 1]) || '';
        if ((lat === null || lon === null) && destName) {
            const geoRes = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(destName)}&count=1`);
            if (geoRes.ok) {
                const geoJson = await geoRes.json();
                const hit = geoJson && Array.isArray(geoJson.results) ? geoJson.results[0] : null;
                if (hit) {
                    lat = hit.latitude;
                    lon = hit.longitude;
                }
            }
        }
        if (lat === null || lon === null) return;

        const wxRes = await fetch(
            `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=2&timezone=auto`
        );
        if (!wxRes.ok) return;
        const wx = await wxRes.json();
        const cur = wx.current || {};
        const daily = wx.daily || {};
        const tempVal = cur.temperature_2m;
        const feelsVal = cur.apparent_temperature;
        const humVal = cur.relative_humidity_2m;
        const windVal = cur.wind_speed_10m;
        const codeVal = cur.weather_code;
        const maxT = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max[0] : null;
        const minT = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min[0] : null;
        const rainProb = Array.isArray(daily.precipitation_probability_max) ? daily.precipitation_probability_max[0] : null;
        const condition = WMO_WEATHER_LABELS[codeVal] || 'Clear to partly cloudy';

        data.weather = {
            city: destName || 'Destination',
            temperature: tempVal !== undefined ? `${tempVal}°C` : 'N/A',
            feels_like: feelsVal !== undefined ? `${feelsVal}°C` : null,
            weather: condition,
            humidity: humVal !== undefined ? `${humVal}%` : 'N/A',
            wind: windVal !== undefined ? `${windVal} km/h` : null,
            high_low: (minT !== null && maxT !== null) ? `${Math.round(minT)}°C – ${Math.round(maxT)}°C` : null,
            rain_chance: rainProb !== null ? `${Math.round(rainProb)}%` : null,
            packing_tips: derivePackingTips(tempVal, condition, rainProb, tripMeta && tripMeta.days, data.travel_type)
        };

        const existingCard = document.getElementById('weather-packing-card');
        if (existingCard) {
            existingCard.outerHTML = buildWeatherPackingHTML(data, tripMeta);
        }
    } catch (_) {
        // Keep graceful fallback card if offline
    }
}

function parsePlacesCatalog(data) {
    if (Array.isArray(data && data.place_details) && data.place_details.length > 0) {
        return data.place_details.map((item, idx) => ({
            idx,
            name: String(item.name || `Attraction ${idx + 1}`).trim(),
            type: String(item.type || 'Landmark').trim(),
            tier: String(item.tier || 'Popular').trim(),
            description: String(item.description || '').trim(),
            best_time: item.best_time || '',
            visit_duration: item.visit_duration || '',
            entry_fee: item.entry_fee || '',
            why_trending: item.why_trending || '',
            lat: item.lat ?? null,
            lon: item.lon ?? null
        }));
    }
    if (!Array.isArray(data && data.places)) return [];
    return data.places.map((raw, idx) => {
        const text = typeof raw === 'string' ? raw : String(raw || '');
        const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
        const header = (lines[0] || '').replace(/^\d+\.\s*/, '');
        const typeMatch = header.match(/\(([^)]+)\)\s*$/);
        const type = typeMatch ? typeMatch[1].trim() : 'Landmark';
        const name = typeMatch ? header.slice(0, typeMatch.index).trim() : header;
        const description = lines.slice(1).join(' ').trim();
        return {
            idx,
            name: name || `Attraction ${idx + 1}`,
            type,
            tier: 'Popular',
            description,
            best_time: '',
            visit_duration: '',
            entry_fee: '',
            why_trending: '',
            lat: null,
            lon: null
        };
    });
}

function getVisitPicksKey() {
    if (isSharedView && currentShareToken) {
        return `tp_visit_picks_share_${currentShareToken}`;
    }
    return `tp_visit_picks_${currentTripId || 'guest'}`;
}

function loadVisitPicks() {
    try {
        const raw = localStorage.getItem(getVisitPicksKey());
        const arr = raw ? JSON.parse(raw) : [];
        return new Set(Array.isArray(arr) ? arr : []);
    } catch (_) {
        return new Set();
    }
}

function saveVisitPicks(picksSet) {
    try {
        localStorage.setItem(getVisitPicksKey(), JSON.stringify(Array.from(picksSet)));
    } catch (_) {}
}

function buildAttractionsExplorerHTML(placesCatalog, destName, isLoadingMore = false) {
    if (!placesCatalog || placesCatalog.length === 0) {
        return `<div id="attractions-explorer-card" class="card"><h2>Famous Places to Visit</h2><p>No attractions loaded for this route.</p></div>`;
    }

    const picks = loadVisitPicks();
    const categories = Array.from(new Set(placesCatalog.map(p => p.type))).filter(Boolean);
    const nicheCount = placesCatalog.filter(p => p.tier === 'Rising Niche').length;
    const pickedCount = placesCatalog.filter(p => picks.has(p.name)).length;

    const filterChips = [
        `<button type="button" class="attractions-filter-chip active" data-filter="all">All (${placesCatalog.length})</button>`,
        nicheCount > 0 ? `<button type="button" class="attractions-filter-chip" data-filter="niche">Rising Niche (${nicheCount})</button>` : '',
        `<button type="button" class="attractions-filter-chip" data-filter="picked">My List (<span id="picks-chip-count">${pickedCount}</span>)</button>`,
        ...categories.map(cat => `<button type="button" class="attractions-filter-chip" data-filter="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`)
    ].filter(Boolean).join('');

    const cardsHTML = placesCatalog.map((place, i) => {
        const isPicked = picks.has(place.name);
        const isNiche = place.tier === 'Rising Niche';
        const num = String(i + 1).padStart(2, '0');
        const metaChips = [
            place.best_time ? `<span class="attraction-meta-chip">Best time: ${escapeHtml(place.best_time)}</span>` : '',
            place.visit_duration ? `<span class="attraction-meta-chip">Duration: ${escapeHtml(place.visit_duration)}</span>` : '',
            place.entry_fee ? `<span class="attraction-meta-chip">Entry: ${escapeHtml(place.entry_fee)}</span>` : ''
        ].filter(Boolean).join('');

        return `<article class="attraction-card${isPicked ? ' selected' : ''}" data-idx="${i}" data-cat="${escapeHtml(place.type)}" data-tier="${escapeHtml(place.tier || 'Popular')}" data-name="${escapeHtml(place.name)}">
          <div class="attraction-head">
            <div class="attraction-title-group">
              <span class="attraction-num">${num}</span>
              <span class="attraction-name">${escapeHtml(place.name)}</span>
              <span class="attraction-cat">${escapeHtml(place.type)}</span>
              ${isNiche ? `<span class="attraction-niche-badge">Rising Niche</span>` : ''}
            </div>
            <button type="button" class="attraction-pick-btn${isPicked ? ' picked' : ''}" data-idx="${i}" aria-pressed="${isPicked ? 'true' : 'false'}">
              ${isPicked ? '✓ Planning to Visit' : '+ Add to My List'}
            </button>
          </div>
          ${place.description ? `<p class="attraction-desc">${escapeHtml(place.description)}</p>` : ''}
          ${place.why_trending ? `<p class="attraction-trending"><strong>Why rising:</strong> ${escapeHtml(place.why_trending)}</p>` : ''}
          ${metaChips ? `<div class="attraction-meta">${metaChips}</div>` : ''}
          <div class="attraction-actions">
            <button type="button" class="attraction-action-btn attraction-info-btn" data-idx="${i}">Photos &amp; Details</button>
            <button type="button" class="attraction-action-btn attraction-map-btn" data-idx="${i}">Show on Map</button>
          </div>
          <div id="attraction-extra-${i}" class="attraction-extra" hidden></div>
        </article>`;
    }).join('');

    return `<div id="attractions-explorer-card" class="card">
      <div class="flight-card-head">
        <h2>Famous Places to Visit</h2>
        <span id="attractions-count-badge" class="flight-route-badge">${isLoadingMore ? 'Expanding list...' : `${pickedCount} of ${placesCatalog.length} selected`}</span>
      </div>
      <p class="attractions-sub">Explore popular landmarks and rising niche spots in ${escapeHtml(destName)} and decide which ones to include.</p>
      <div class="attractions-filters" role="group" aria-label="Filter attractions by category">
        ${filterChips}
      </div>
      <div id="attractions-list" class="attractions-list">
        ${cardsHTML}
      </div>
    </div>`;
}

async function resolvePlaceCoordinates(place, destName, routeCoords) {
    if (place.lat !== null && place.lon !== null) {
        return [Number(place.lat), Number(place.lon)];
    }

    const wikiSearch = async (query) => {
        const res = await fetch(
            `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=1&format=json&origin=*`
        );
        if (!res.ok) return null;
        const json = await res.json();
        const hit = json && json.query && json.query.search ? json.query.search[0] : null;
        if (!hit) return null;
        const coordRes = await fetch(
            `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(hit.title)}&prop=coordinates&format=json&origin=*`
        );
        if (!coordRes.ok) return null;
        const coordJson = await coordRes.json();
        const pages = Object.values((coordJson.query && coordJson.query.pages) || {});
        const c = pages[0] && pages[0].coordinates && pages[0].coordinates[0];
        if (c && c.lat !== undefined && c.lon !== undefined) {
            return [c.lat, c.lon];
        }
        return null;
    };

    try {
        const wikiCoords = await wikiSearch(`${place.name} ${destName}`);
        if (wikiCoords) {
            place.lat = wikiCoords[0];
            place.lon = wikiCoords[1];
            return wikiCoords;
        }
    } catch (_) {}

    try {
        const nomRes = await fetch(
            `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(`${place.name}, ${destName}`)}&format=json&limit=1`
        );
        if (nomRes.ok) {
            const nom = await nomRes.json();
            if (nom && nom[0]) {
                place.lat = parseFloat(nom[0].lat);
                place.lon = parseFloat(nom[0].lon);
                return [place.lat, place.lon];
            }
        }
    } catch (_) {}

    if (Array.isArray(routeCoords) && routeCoords.length > 0) {
        return routeCoords[routeCoords.length - 1];
    }
    return null;
}

function bindAttractionsExplorer(placesCatalog, data, tripMeta) {
    const card = document.getElementById('attractions-explorer-card');
    if (!card || !placesCatalog || placesCatalog.length === 0) return;

    const destName = (tripMeta && tripMeta.destination)
        || (Array.isArray(data.route) && data.route[data.route.length - 1])
        || 'Destination';

    let activeFilter = 'all';
    const picks = loadVisitPicks();

    const refreshCountersAndFilter = () => {
        const pickedCount = placesCatalog.filter(p => picks.has(p.name)).length;
        const badge = document.getElementById('attractions-count-badge');
        const chipCount = document.getElementById('picks-chip-count');
        if (badge) badge.textContent = `${pickedCount} of ${placesCatalog.length} selected`;
        if (chipCount) chipCount.textContent = String(pickedCount);

        card.querySelectorAll('.attraction-card').forEach(el => {
            const cat = el.getAttribute('data-cat');
            const tier = el.getAttribute('data-tier');
            const name = el.getAttribute('data-name');
            const show = activeFilter === 'all'
                || (activeFilter === 'picked' && picks.has(name))
                || (activeFilter === 'niche' && tier === 'Rising Niche')
                || activeFilter === cat;
            el.hidden = !show;
        });
    };

    card.querySelectorAll('.attractions-filter-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            activeFilter = chip.getAttribute('data-filter') || 'all';
            card.querySelectorAll('.attractions-filter-chip').forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            refreshCountersAndFilter();
        });
    });

    card.querySelectorAll('.attraction-pick-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const idx = Number(btn.getAttribute('data-idx'));
            const place = placesCatalog[idx];
            if (!place) return;
            const itemCard = card.querySelector(`.attraction-card[data-idx="${idx}"]`);
            if (picks.has(place.name)) {
                picks.delete(place.name);
                btn.classList.remove('picked');
                btn.setAttribute('aria-pressed', 'false');
                btn.textContent = '+ Add to My List';
                if (itemCard) itemCard.classList.remove('selected');
            } else {
                picks.add(place.name);
                btn.classList.add('picked');
                btn.setAttribute('aria-pressed', 'true');
                btn.textContent = '✓ Planning to Visit';
                if (itemCard) itemCard.classList.add('selected');
            }
            saveVisitPicks(picks);
            refreshCountersAndFilter();
        });
    });

    card.querySelectorAll('.attraction-info-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const idx = Number(btn.getAttribute('data-idx'));
            const place = placesCatalog[idx];
            const extraBox = document.getElementById(`attraction-extra-${idx}`);
            if (!place || !extraBox) return;

            if (!extraBox.hidden && extraBox.dataset.loaded === 'true') {
                extraBox.hidden = true;
                btn.textContent = 'Photos & Details';
                return;
            }
            if (extraBox.dataset.loaded === 'true') {
                extraBox.hidden = false;
                btn.textContent = 'Hide Details';
                return;
            }

            btn.disabled = true;
            btn.textContent = 'Loading info...';
            try {
                let summaryData = null;
                const directRes = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(place.name)}`);
                if (directRes.ok) {
                    const candidate = await directRes.json();
                    if (candidate && candidate.type !== 'disambiguation' && candidate.extract) {
                        summaryData = candidate;
                    }
                }
                if (!summaryData) {
                    const searchRes = await fetch(
                        `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(`${place.name} ${destName}`)}&srlimit=1&format=json&origin=*`
                    );
                    if (searchRes.ok) {
                        const searchJson = await searchRes.json();
                        const hit = searchJson && searchJson.query && searchJson.query.search ? searchJson.query.search[0] : null;
                        if (hit) {
                            const fallbackRes = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title)}`);
                            if (fallbackRes.ok) summaryData = await fallbackRes.json();
                        }
                    }
                }

                if (summaryData && summaryData.coordinates && place.lat === null) {
                    place.lat = summaryData.coordinates.lat;
                    place.lon = summaryData.coordinates.lon;
                }

                const thumbUrl = summaryData && summaryData.thumbnail ? summaryData.thumbnail.source : '';
                const extractText = (summaryData && summaryData.extract)
                    ? summaryData.extract
                    : (place.description || `Explore ${place.name} in ${destName}.`);
                const wikiUrl = (summaryData && summaryData.content_urls && summaryData.content_urls.desktop)
                    ? summaryData.content_urls.desktop.page
                    : `https://www.google.com/search?q=${encodeURIComponent(`${place.name} ${destName}`)}`;

                extraBox.innerHTML = `
                  ${thumbUrl ? `<img class="attraction-thumb" src="${escapeHtml(thumbUrl)}" alt="${escapeHtml(place.name)}">` : ''}
                  <div>
                    <p class="attraction-wiki-text">${escapeHtml(extractText)}</p>
                    <a class="attraction-wiki-link" href="${escapeHtml(wikiUrl)}" target="_blank" rel="noopener noreferrer">Read full guide &rarr;</a>
                  </div>`;
                extraBox.dataset.loaded = 'true';
                extraBox.hidden = false;
                btn.textContent = 'Hide Details';
            } catch (_) {
                extraBox.innerHTML = `<p class="attraction-wiki-text">${escapeHtml(place.description || `Popular ${place.type.toLowerCase()} attraction in ${destName}.`)}</p>`;
                extraBox.dataset.loaded = 'true';
                extraBox.hidden = false;
                btn.textContent = 'Hide Details';
            } finally {
                btn.disabled = false;
            }
        });
    });

    card.querySelectorAll('.attraction-map-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const idx = Number(btn.getAttribute('data-idx'));
            const place = placesCatalog[idx];
            const map = window.__tripMapInstance;
            if (!place || !map) return;

            btn.disabled = true;
            const oldLabel = btn.textContent;
            btn.textContent = 'Locating...';
            try {
                const coords = await resolvePlaceCoordinates(place, destName, data.coords);
                if (!coords) return;

                window.__attractionMarkers = window.__attractionMarkers || {};
                let marker = window.__attractionMarkers[idx];
                const gmapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${place.name}, ${destName}`)}`;
                const popupHtml = `<b>${escapeHtml(place.name)}</b><br><span>${escapeHtml(place.type)}</span><br><a href="${escapeHtml(gmapsUrl)}" target="_blank" rel="noopener noreferrer">Open in Google Maps</a>`;

                if (!marker) {
                    const icon = L.divIcon({
                        className: '',
                        html: `<span class="attraction-pin-icon">${idx + 1}</span>`,
                        iconSize: [26, 26],
                        iconAnchor: [13, 13]
                    });
                    marker = L.marker(coords, { icon }).bindPopup(popupHtml).addTo(map);
                    window.__attractionMarkers[idx] = marker;
                }
                map.flyTo(coords, 14, { duration: 0.85 });
                marker.openPopup();
            } finally {
                btn.disabled = false;
                btn.textContent = oldLabel;
            }
        });
    });
}

async function hydrateExpandedPlacesIfNeeded(data, tripMeta, currentCatalog) {
    if (isSharedView || !data || data.__placesExpanded) return;
    const hasNicheOrMany = Array.isArray(currentCatalog)
        && currentCatalog.length >= 12
        && currentCatalog.some(p => p.tier === 'Rising Niche');
    if (hasNicheOrMany) return;
    if (typeof apiFetch !== 'function') return;

    const destName = (tripMeta && tripMeta.destination)
        || (Array.isArray(data.route) && data.route[data.route.length - 1])
        || '';
    if (!destName) return;

    data.__placesExpanded = true;
    const badge = document.getElementById('attractions-count-badge');
    if (badge) badge.textContent = 'Finding more spots...';

    try {
        const res = await apiFetch(`/api/trips/places?city=${encodeURIComponent(destName)}`);
        if (res && Array.isArray(res.places) && res.places.length > 0) {
            data.place_details = res.places;
            const expandedCatalog = parsePlacesCatalog(data);
            const existing = document.getElementById('attractions-explorer-card');
            if (existing) {
                existing.outerHTML = buildAttractionsExplorerHTML(expandedCatalog, destName, false);
                bindAttractionsExplorer(expandedCatalog, data, tripMeta);
            }
            return;
        }
    } catch (_) {
        // Keep existing places gracefully on error
    }
    if (badge && currentCatalog) {
        const picks = loadVisitPicks();
        const pickedCount = currentCatalog.filter(p => picks.has(p.name)).length;
        badge.textContent = `${pickedCount} of ${currentCatalog.length} selected`;
    }
}

function renderResults(data, previousPlan, tripMeta) {
    const placesCatalog = parsePlacesCatalog(data);
    const destLabel = (tripMeta && tripMeta.destination)
        || (Array.isArray(data.route) && data.route[data.route.length - 1])
        || 'Destination';
    const attractionsExplorerHTML = buildAttractionsExplorerHTML(placesCatalog, destLabel);

    const resolvedDepartureDate = (tripMeta && tripMeta.departureDate)
        || data.departure_date
        || (data.flights && data.flights.departure_date)
        || '';

    let metaSummaryHTML = '';
    if (tripMeta) {
        metaSummaryHTML = `<p><strong>Trip:</strong> ${tripMeta.days} days · ${tripMeta.travelers} travelers · Budget ₹${Number(tripMeta.budget).toLocaleString('en-IN')}${resolvedDepartureDate ? ` · Departure ${escapeHtml(resolvedDepartureDate)}` : ''}</p>`;
    }

    const sharedBannerHTML = isSharedView
        ? `<div class="shared-trip-banner">
            <span class="shared-trip-banner-badge">Read-Only Shared Trip · Saved snapshot</span>
            <a class="shared-trip-banner-cta" href="/search.html">Plan Your Own Trip</a>
           </div>`
        : '';

    const isIntlRoute = Boolean(
        (data.feasibility && data.feasibility.is_international)
        || data.travel_type === 'international'
        || (tripMeta && tripMeta.travelType === 'international')
        || Number(data.distance || 0) > 2500
    );
    const feasibility = data.feasibility || estimateFallbackFeasibility(data, tripMeta, isIntlRoute);

    const disabledTransports = {};
    if (feasibility && feasibility.disabled_transports && typeof feasibility.disabled_transports === 'object') {
        Object.assign(disabledTransports, feasibility.disabled_transports);
    } else if (isIntlRoute) {
        const msg = 'Not available for cross-border or ultra-long-haul international routes.';
        disabledTransports.Train = msg;
        disabledTransports.Bus = msg;
        disabledTransports.Cab = msg;
    }

    let fixBudget = null;
    let fixDays = null;
    let fixLabel = '';
    let fixTooltip = '';
    if (!isSharedView && currentTripId && tripMeta && feasibility && (feasibility.status === 'unrealistic' || feasibility.status === 'tight')) {
        if (feasibility.recommended_budget && Number(feasibility.recommended_budget) > Number(tripMeta.budget)) {
            fixBudget = Number(feasibility.recommended_budget);
        }
        if (feasibility.recommended_min_days && Number(feasibility.recommended_min_days) > Number(tripMeta.days)) {
            fixDays = Number(feasibility.recommended_min_days);
        }
        if (fixBudget && fixDays) {
            fixLabel = `Fix Plan (₹${Math.round(fixBudget).toLocaleString('en-IN')} · ${fixDays} days)`;
        } else if (fixBudget) {
            fixLabel = `Fix Budget (₹${Math.round(fixBudget).toLocaleString('en-IN')})`;
        } else if (fixDays) {
            fixLabel = `Extend to ${fixDays} days`;
        }
        if (Array.isArray(feasibility.reasons) && feasibility.reasons.length > 0) {
            fixTooltip = feasibility.reasons.join(' ');
        }
    }

    const fixButtonHTML = (fixLabel && currentTripId && !isSharedView)
        ? `<button id="apply-feasibility-fix-btn" type="button" class="trip-action-btn trip-action-btn-fix" title="${escapeHtml(fixTooltip || 'Apply recommended budget and duration')}" onclick="applyFeasibilityFix(${fixBudget === null ? 'null' : fixBudget}, ${fixDays === null ? 'null' : fixDays})">${escapeHtml(fixLabel)}</button>`
        : '';

    const shareUrl = currentShareToken ? getAbsoluteShareUrl(currentShareToken) : '';
    const overviewActionsHTML = isSharedView
        ? `<div class="trip-actions-row">
            <button id="export-ics-btn" type="button" class="trip-action-btn trip-action-btn-primary" onclick="downloadTripCalendar()">Export Calendar (.ics)</button>
            <button id="copy-share-btn" type="button" class="trip-action-btn" onclick="copyShareUrl()">Copy Share Link</button>
            <span id="trip-action-status" class="trip-action-status" role="status" aria-live="polite"></span>
           </div>`
        : (currentTripId
            ? `<div class="trip-actions-row">
                ${fixButtonHTML}
                <button id="share-trip-btn" type="button" class="trip-action-btn" onclick="shareCurrentTrip()">${currentShareToken ? 'Share Link Active' : 'Share Trip'}</button>
                <button id="export-ics-btn" type="button" class="trip-action-btn trip-action-btn-primary" onclick="downloadTripCalendar()">Export Calendar (.ics)</button>
                <span id="trip-action-status" class="trip-action-status" role="status" aria-live="polite"></span>
               </div>
               ${currentShareToken ? buildSharePanelHTML(shareUrl) : ''}`
            : '');

    const overviewCardHTML = metaSummaryHTML
        ? `<div id="trip-overview-card" class="card">\n<h2>Trip Overview</h2>\n${metaSummaryHTML}\n${overviewActionsHTML}\n</div>`
        : '';

    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    const buildDateBarHTML = (inputId, btnId, value, fnCall) => (
        currentTripId
            ? `<div class="flight-date-bar">
                <label for="${inputId}" class="flight-date-label">Departure date</label>
                <div class="flight-date-controls">
                  <input id="${inputId}" type="date" value="${escapeHtml(value)}" min="${escapeHtml(todayIso)}">
                  <button id="${btnId}" type="button" class="flight-refresh-btn" onclick="${fnCall}">Search Date</button>
                </div>
               </div>`
            : ''
    );

    let transportInfoHTML = '';
    if (data.transport === 'Flight' && data.flights) {
        const flightsData = data.flights;
        const flightDate = flightsData.departure_date || resolvedDepartureDate || '';
        const originCode = flightsData.origin_code || '';
        const destCode = flightsData.destination_code || '';
        const routeBadge = (originCode && destCode)
            ? `<span class="flight-route-badge">${escapeHtml(originCode)} → ${escapeHtml(destCode)}</span>`
            : '';

        const dateBarHTML = buildDateBarHTML('result-departure-date', 'refresh-flights-btn', flightDate, 'refreshFlightsForDate()');

        const availableFlights = Array.isArray(flightsData.available_flights) ? flightsData.available_flights : [];
        let offersHTML = '';
        if (availableFlights.length > 0) {
            const rowsHTML = availableFlights.map(flight => {
                const priceText = flight.price_formatted
                    || (flight.price_inr ? `₹${Number(flight.price_inr).toLocaleString('en-IN')}` : 'N/A');
                return `<li class="flight-offer-row">
                    <div class="flight-offer-main">
                      <div class="flight-offer-airline">
                        <strong>${escapeHtml(flight.airline_name || 'Airline')}</strong>
                        <span class="flight-offer-code">${escapeHtml(flight.flight_number || '')}</span>
                        <span class="flight-offer-cabin">${escapeHtml(flight.cabin || 'Economy')}</span>
                      </div>
                      <div class="flight-offer-schedule">
                        <span>${escapeHtml(flight.departure_time || '--:--')} (${escapeHtml(flight.departure_airport || originCode)}) → ${escapeHtml(flight.arrival_time || '--:--')} (${escapeHtml(flight.arrival_airport || destCode)})</span>
                      </div>
                      <div class="flight-offer-meta">
                        <span>${escapeHtml(flight.duration || 'Varies')}</span> · <span>${escapeHtml(flight.stops_label || 'Non-stop')}</span>
                      </div>
                    </div>
                    <div class="flight-offer-price">
                      <strong>${escapeHtml(priceText)}</strong>
                      <small>${escapeHtml(tripMeta && tripMeta.travelers > 1 ? `for ${tripMeta.travelers} travelers` : 'total fare')}</small>
                    </div>
                  </li>`;
            }).join('');

            offersHTML = `<div class="flight-offers-header">
                <span>${availableFlights.length} available flight${availableFlights.length === 1 ? '' : 's'}${flightDate ? ` on ${escapeHtml(flightDate)}` : ''}</span>
                <span>${escapeHtml(flightsData.provider || 'Amadeus Live')}</span>
              </div>
              <ul class="flight-offers-list">${rowsHTML}</ul>`;
        } else {
            offersHTML = `<div class="flight-empty-note">${escapeHtml(flightsData.note || 'No live flights returned for this date. Try another date.')}</div>`;
        }

        transportInfoHTML =
            `<div class="card flight-info-card">
              <div class="flight-card-head">
                <h2>Flight Information</h2>
                ${routeBadge}
              </div>
              <p><strong>Estimated Price:</strong> ${escapeHtml(flightsData.price)}</p>
              <p><strong>Duration:</strong> ${escapeHtml(flightsData.duration_range || flightsData.duration || 'Varies')}</p>
              <p><strong>Airline Summary:</strong> ${escapeHtml(flightsData.airline)}</p>
              ${dateBarHTML}
              ${offersHTML}
              ${availableFlights.length > 0 ? `<p class="flight-footnote"><small>${escapeHtml(flightsData.note || 'Live flight fares sorted from lowest to highest.')}</small></p>` : ''}
            </div>`;
    } else if (data.transport === 'Train' && data.train) {
        const trainData = data.train;
        const trainDate = trainData.departure_date || resolvedDepartureDate || '';
        const routeBadge = (trainData.source && trainData.destination)
            ? `<span class="flight-route-badge">${escapeHtml(trainData.source)} → ${escapeHtml(trainData.destination)}</span>`
            : '';

        const dateBarHTML = buildDateBarHTML('result-train-departure-date', 'refresh-trains-btn', trainDate, 'refreshTrainsForDate()');

        const availableTrains = Array.isArray(trainData.available_trains) ? trainData.available_trains : [];
        let trainsHTML = '';
        if (availableTrains.length > 0) {
            const trainRows = availableTrains.map(tr => {
                const stopsMeta = tr.stops_count ? ` · ${tr.stops_count} stops` : '';
                const fareSub = (tripMeta && tripMeta.travelers > 1 && tr.price_total)
                    ? `${tr.price_total} (${tripMeta.travelers} travelers)`
                    : 'per traveler (IRCTC)';
                return `<li class="flight-offer-row">
                    <div class="flight-offer-main">
                      <div class="flight-offer-airline">
                        <strong>${escapeHtml(tr.train_name || 'Express Train')}</strong>
                        ${tr.train_number ? `<span class="flight-offer-code">${escapeHtml(tr.train_number)}</span>` : ''}
                        <span class="flight-offer-cabin">${escapeHtml(tr.provider || 'IRCTC')}</span>
                      </div>
                      <div class="flight-offer-schedule">
                        <span>${escapeHtml(tr.departure_time || '--:--')} (${escapeHtml(tr.departure_station || trainData.source)}) → ${escapeHtml(tr.arrival_time || '--:--')} (${escapeHtml(tr.arrival_station || trainData.destination)})</span>
                      </div>
                      <div class="flight-offer-meta">
                        <span>${escapeHtml(tr.duration || 'Varies')}</span> · <span>${escapeHtml(tr.stops_label || 'Direct')}${escapeHtml(stopsMeta)}</span>
                      </div>
                    </div>
                    <div class="flight-offer-price">
                      <strong>${escapeHtml(tr.price_per_person || 'Check IRCTC')}</strong>
                      <small>${escapeHtml(fareSub)}</small>
                    </div>
                  </li>`;
            }).join('');

            trainsHTML = `<div class="flight-offers-header">
                <span>${availableTrains.length} available train${availableTrains.length === 1 ? '' : 's'}${trainDate ? ` on ${escapeHtml(trainDate)}` : ''}</span>
                <span>${escapeHtml(trainData.provider || 'IRCTC')}</span>
              </div>
              <ul class="flight-offers-list">${trainRows}</ul>`;
        } else {
            trainsHTML = `<div class="flight-empty-note">${escapeHtml(trainData.note || 'No live trains returned for this date. Try another date.')}</div>`;
        }

        transportInfoHTML =
            `<div class="card flight-info-card">
              <div class="flight-card-head">
                <h2>Train Information</h2>
                ${routeBadge}
              </div>
              <p><strong>Estimated Price:</strong> ${escapeHtml(trainData.price)}</p>
              <p><strong>Duration:</strong> ${escapeHtml(trainData.duration_range || 'Varies')}</p>
              <p><strong>Recommended Class:</strong> ${escapeHtml(trainData.recommended_class || 'Varies')}</p>
              ${dateBarHTML}
              ${trainsHTML}
              ${availableTrains.length > 0 ? `<p class="flight-footnote"><small>${escapeHtml(trainData.note || '')}</small></p>` : ''}
            </div>`;
    }

    const comparisonBlock = previousPlan ? buildPlanComparison(previousPlan, data) : '';
    const weatherPackingHTML = buildWeatherPackingHTML(data, tripMeta);
    const transportModes = ['Flight', 'Train', 'Bus', 'Cab'];
    const disabledModeNames = transportModes.filter(mode => Boolean(disabledTransports[mode]));
    const transportOptionsHTML = currentTripId
        ? `<div class="transport-options" aria-label="Switch transport mode">
            <span class="transport-options-label">Compare / Switch:</span>
            ${transportModes.map(mode => {
                const isActive = data.transport === mode;
                const disabledReason = disabledTransports[mode] || '';
                const isDisabled = isActive || Boolean(disabledReason);
                const cls = `transport-option-btn${isActive ? ' active' : ''}${disabledReason ? ' is-unavailable' : ''}`;
                const titleAttr = disabledReason ? ` title="${escapeHtml(disabledReason)}"` : '';
                const clickAttr = disabledReason ? '' : ` onclick="switchTransport('${mode}')"`;
                return `<button type="button" class="${cls}"${clickAttr}${titleAttr} ${isDisabled ? 'disabled' : ''}>${mode}</button>`;
            }).join('')}
           </div>
           ${disabledModeNames.length > 0 ? `<p class="transport-disabled-note">${escapeHtml(disabledModeNames.join(' / '))} unavailable: ${escapeHtml(disabledTransports[disabledModeNames[0]])}</p>` : ''}`
        : '';

    const resultsEl = document.getElementById('results');
    const isBlockedUnrealistic = Boolean(feasibility && feasibility.status === 'unrealistic');
    if (isBlockedUnrealistic && !isSharedView) {
        resultsEl.innerHTML = buildNotPossibleHTML(feasibility, {
            source: (tripMeta && tripMeta.source) || '',
            destination: destLabel,
            budget: tripMeta ? tripMeta.budget : 0,
            days: tripMeta ? tripMeta.days : 1,
            travelers: tripMeta ? tripMeta.travelers : 1,
            mode: 'result'
        });
        const mapEl = document.getElementById('map');
        if (mapEl && window.__tripMapInstance) {
            window.__tripMapInstance.remove();
            window.__tripMapInstance = null;
        }
        return true;
    }

    resultsEl.innerHTML = `
${sharedBannerHTML}
${comparisonBlock}
${overviewCardHTML}
<div class="card">
<h2>Recommended Transport (ML)</h2>
<p><strong style="font-size: 1.2em;">${escapeHtml(data.transport || 'N/A')}</strong></p>
${transportOptionsHTML}
</div>
${weatherPackingHTML}
${transportInfoHTML}
<div class="card">
<h2>Distance</h2>
<p><strong>${escapeHtml(data.distance)} km</strong></p>
</div>
${attractionsExplorerHTML}
`;
    bindAttractionsExplorer(placesCatalog, data, tripMeta);
    hydrateWeatherIfNeeded(data, tripMeta);
    hydrateExpandedPlacesIfNeeded(data, tripMeta, placesCatalog);
    return false;
}

function applySearchFormFix(nextBudget, nextDays, forceFlight) {
    const budgetEl = document.getElementById('budget');
    const daysEl = document.getElementById('days');
    const transportEl = document.getElementById('forced-transport');
    const errorBox = document.getElementById('plan-error');
    if (budgetEl && nextBudget) budgetEl.value = String(Math.round(Number(nextBudget)));
    if (daysEl && nextDays) daysEl.value = String(Math.round(Number(nextDays)));
    if (transportEl && forceFlight) transportEl.value = 'Flight';
    if (errorBox) {
        errorBox.style.display = 'none';
        errorBox.classList.remove('is-rich');
    }
}

function buildNotPossibleHTML(feasibility, opts) {
    const f = feasibility || {};
    const reasons = Array.isArray(f.reasons) && f.reasons.length > 0
        ? f.reasons
        : ['The selected budget, duration, or transport mode is not realistic for this route.'];
    const bd = f.breakdown || {};
    const minTotal = Number(f.minimum_estimated_cost || 0);
    const recBudget = f.recommended_budget && Number(f.recommended_budget) > Number(opts.budget || 0)
        ? Number(f.recommended_budget)
        : null;
    const recDays = f.recommended_min_days && Number(f.recommended_min_days) > Number(opts.days || 0)
        ? Number(f.recommended_min_days)
        : null;
    const disabledMap = f.disabled_transports && typeof f.disabled_transports === 'object' ? f.disabled_transports : {};
    const disabledModes = Object.keys(disabledMap);
    const routeText = opts.source && opts.destination ? `${opts.source} → ${opts.destination}` : 'this trip';

    const bdRows = [];
    if (bd.transport_min) bdRows.push(['Transport (min)', `₹${Math.round(Number(bd.transport_min)).toLocaleString('en-IN')}`]);
    if (bd.visa_min) bdRows.push(['Visa & insurance', `₹${Math.round(Number(bd.visa_min)).toLocaleString('en-IN')}`]);
    if (bd.stay_min) bdRows.push(['Stay estimate', `₹${Math.round(Number(bd.stay_min)).toLocaleString('en-IN')}`]);
    if (bd.food_local_min) bdRows.push(['Food & local transit', `₹${Math.round(Number(bd.food_local_min)).toLocaleString('en-IN')}`]);
    if (minTotal > 0) bdRows.push(['Minimum total', `₹${Math.round(minTotal).toLocaleString('en-IN')}`]);

    const breakdownHTML = bdRows.length > 0
        ? `<div class="np-breakdown">${bdRows.map(([k, v], idx) => `<div class="np-row${idx === bdRows.length - 1 ? ' is-total' : ''}"><span>${escapeHtml(k)}</span><strong>${escapeHtml(v)}</strong></div>`).join('')}</div>`
        : '';

    const disabledNoteHTML = disabledModes.length > 0
        ? `<p class="np-note"><strong>Unavailable modes:</strong> ${escapeHtml(disabledModes.join(' / '))} — ${escapeHtml(disabledMap[disabledModes[0]])}</p>`
        : '';

    let fixLabel = '';
    if (recBudget && recDays) fixLabel = `Use ₹${Math.round(recBudget).toLocaleString('en-IN')} · ${recDays} days`;
    else if (recBudget) fixLabel = `Use ₹${Math.round(recBudget).toLocaleString('en-IN')}`;
    else if (recDays) fixLabel = `Extend to ${recDays} days`;

    const actionHTML = opts.mode === 'search'
        ? (fixLabel
            ? `<button type="button" class="np-fix-btn" onclick="applySearchFormFix(${recBudget === null ? 'null' : recBudget}, ${recDays === null ? 'null' : recDays}, ${Boolean(f.is_international)})">${escapeHtml(fixLabel)}</button>`
            : '')
        : `<div class="np-actions">
            ${fixLabel ? `<button id="apply-feasibility-fix-btn" type="button" class="np-fix-btn" onclick="applyFeasibilityFix(${recBudget === null ? 'null' : recBudget}, ${recDays === null ? 'null' : recDays})">${escapeHtml(fixLabel.replace(/^Use /, 'Fix Plan ('))}${fixLabel.startsWith('Use ') ? ')' : ''}</button>` : ''}
            <a class="trip-action-btn" href="/search.html">Back to Planner</a>
           </div>
           <span id="trip-action-status" class="trip-action-status" role="status" aria-live="polite"></span>`;

    return `
      <div class="not-possible-card">
        <h3>Plan not generated — ${escapeHtml(routeText)} is not possible</h3>
        <ul class="np-reasons">${reasons.map(r => `<li>${escapeHtml(r)}</li>`).join('')}</ul>
        ${breakdownHTML}
        ${disabledNoteHTML}
        ${actionHTML}
      </div>
    `;
}

function estimateFallbackFeasibility(data, tripMeta, isIntlRoute) {
    if (!tripMeta) return null;
    const dist = Number(data && data.distance) || 0;
    const pax = Math.max(1, Number(tripMeta.travelers) || 1);
    const numDays = Math.max(1, Number(tripMeta.days) || 1);
    const totalBudget = Math.max(0, Number(tripMeta.budget) || 0);

    let transportMin = 0;
    const flights = data && data.flights;
    if (isIntlRoute || (data && data.transport === 'Flight')) {
        if (flights && Array.isArray(flights.available_flights) && flights.available_flights.length > 0) {
            const fares = flights.available_flights
                .map(o => Number(o.price_inr) || 0)
                .filter(v => v > 0);
            if (fares.length > 0) transportMin = Math.min(...fares);
        }
        if (!transportMin) {
            if (isIntlRoute) {
                transportMin = (dist < 3000 ? 18000 : (dist < 5500 ? 32000 : 48000)) * pax;
            } else {
                transportMin = (dist < 800 ? 3200 : (dist < 1600 ? 4800 : 6500)) * pax;
            }
        }
    } else if (data && data.transport === 'Train') {
        transportMin = Math.max(350, Math.round(dist * 0.9)) * pax;
    } else if (data && data.transport === 'Bus') {
        transportMin = Math.max(300, Math.round(dist * 1.1)) * pax;
    } else {
        transportMin = Math.max(800, Math.round(dist * 12)) * Math.max(1, Math.ceil(pax / 4));
    }

    const rooms = Math.max(1, Math.ceil(pax / 2));
    const recommendedMinDays = isIntlRoute
        ? (dist >= 4500 ? 5 : 4)
        : (dist >= 1800 ? 3 : 1);
    const targetDays = Math.max(numDays, recommendedMinDays);
    const nightly = isIntlRoute ? 4500 : 1800;
    const dailyFood = isIntlRoute ? 2200 : 700;
    const visaMin = isIntlRoute ? 8500 * pax : 0;

    const curNights = numDays > 1 ? numDays - 1 : 1;
    const curMinCost = transportMin + nightly * rooms * curNights + dailyFood * pax * numDays + visaMin;
    const targetNights = targetDays > 1 ? targetDays - 1 : 1;
    const targetMinCost = transportMin + nightly * rooms * targetNights + dailyFood * pax * targetDays + visaMin;

    const step = isIntlRoute ? 5000 : 1000;
    const recommendedBudget = totalBudget >= targetMinCost * 1.10
        ? Math.round(totalBudget)
        : Math.ceil((targetMinCost * 1.15) / step) * step;

    const reasons = [];
    if (totalBudget < curMinCost * 0.85) {
        const pct = curMinCost > 0 ? Math.round((totalBudget / curMinCost) * 100) : 0;
        reasons.push(`Budget ₹${Math.round(totalBudget).toLocaleString('en-IN')} covers ~${pct}% of the estimated ₹${Math.round(curMinCost).toLocaleString('en-IN')} minimum.`);
    } else if (totalBudget < curMinCost * 1.10) {
        reasons.push(`Budget ₹${Math.round(totalBudget).toLocaleString('en-IN')} is tight compared to the estimated ₹${Math.round(curMinCost).toLocaleString('en-IN')} minimum.`);
    }
    if (numDays < recommendedMinDays) {
        reasons.push(`${numDays} day(s) is short for a ~${Math.round(dist).toLocaleString('en-IN')} km trip (recommended: ${recommendedMinDays}+ days).`);
    }

    let status = 'feasible';
    if (totalBudget < curMinCost * 0.85 || (isIntlRoute && numDays < 3) || (dist >= 4500 && numDays < 4)) {
        status = 'unrealistic';
    } else if (totalBudget < curMinCost * 1.10 || numDays < recommendedMinDays) {
        status = 'tight';
    }

    const disabled = isIntlRoute
        ? {
            Train: 'Not available for cross-border or ultra-long-haul international routes.',
            Bus: 'Not available for cross-border or ultra-long-haul international routes.',
            Cab: 'Not available for cross-border or ultra-long-haul international routes.'
        }
        : {};

    return {
        status,
        is_international: isIntlRoute,
        minimum_estimated_cost: Math.round(curMinCost),
        recommended_budget: recommendedBudget,
        recommended_min_days: recommendedMinDays,
        disabled_transports: disabled,
        breakdown: {
            transport_min: Math.round(transportMin),
            visa_min: Math.round(visaMin),
            stay_min: Math.round(nightly * rooms * curNights),
            food_local_min: Math.round(dailyFood * pax * numDays)
        },
        reasons
    };
}

async function applyFeasibilityFix(nextBudget, nextDays) {
    if (!currentTripId) return;
    const btn = document.getElementById('apply-feasibility-fix-btn');
    const oldLabel = btn ? btn.textContent : '';
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Updating plan...';
    }
    setTripActionStatus('Replanning with realistic settings...');

    try {
        const body = {};
        if (nextBudget !== null && nextBudget !== undefined) body.budget = Number(nextBudget);
        if (nextDays !== null && nextDays !== undefined) body.days = Number(nextDays);

        const previousPlan = currentPlan;
        const updated = await apiFetch(`/api/trips/${currentTripId}`, {
            method: 'PATCH',
            body: JSON.stringify(body)
        });

        currentPlan = updated.plan || {};
        currentTripMeta = updated;
        currentShareToken = updated.shareToken || currentShareToken;
        renderResults(currentPlan, previousPlan, currentTripMeta);
        if (currentPlan.coords && currentPlan.coords.length > 0) {
            showMap(currentPlan.coords);
        }
        setTripActionStatus('Plan updated to feasible budget/duration.');
    } catch (err) {
        if (btn) {
            btn.disabled = false;
            btn.textContent = oldLabel;
        }
        setTripActionStatus(err.message || 'Could not apply fix.');
    }
}

function refreshFlightsForDate() {
    const input = document.getElementById('result-departure-date');
    const selectedDate = input ? input.value : '';
    if (!selectedDate) return;
    switchTransport('Flight', selectedDate);
}

function refreshTrainsForDate() {
    const input = document.getElementById('result-train-departure-date');
    const selectedDate = input ? input.value : '';
    if (!selectedDate) return;
    switchTransport('Train', selectedDate);
}

async function switchTransport(mode, departureDate) {
    if (!currentTripId || !mode) return;
    const buttons = document.querySelectorAll('.transport-option-btn');
    buttons.forEach(btn => {
        btn.disabled = true;
        if (btn.textContent.trim() === mode) {
            btn.textContent = `Switching to ${mode}...`;
        }
    });

    ['refresh-flights-btn', 'refresh-trains-btn'].forEach(btnId => {
        const btn = document.getElementById(btnId);
        if (btn) {
            btn.disabled = true;
            btn.textContent = 'Searching...';
        }
    });

    try {
        const payload = { transport: mode };
        if (departureDate) {
            payload.departureDate = departureDate;
        }
        const updated = await apiFetch(`/api/trips/${currentTripId}/transport`, {
            method: 'PATCH',
            body: JSON.stringify(payload)
        });
        const previousPlan = currentPlan;
        currentPlan = updated.plan || {};
        currentTripMeta = updated;
        renderResults(currentPlan, previousPlan, currentTripMeta);
        if (currentPlan.coords && currentPlan.coords.length > 0) {
            showMap(currentPlan.coords);
        }
    } catch (err) {
        alert(err.message || 'Failed to switch transport mode.');
        renderResults(currentPlan, null, currentTripMeta);
    }
}

function showMap(coords) {
    if (!coords || coords.length === 0) return;

    if (window.__tripMapInstance) {
        try { window.__tripMapInstance.remove(); } catch (e) {}
        window.__tripMapInstance = null;
    }

    function getDistance(lat1, lon1, lat2, lon2) {
        const cosVal = Math.sin(lat1) * Math.sin(lat2) + Math.cos(lat1) * Math.cos(lat2) * Math.cos(lon2 - lon1);
        return Math.acos(Math.min(1, Math.max(-1, cosVal)));
    }

    function getGreatCircleRoute(start, end, steps = 50) {
        const lat1 = start[0] * Math.PI / 180;
        const lon1 = start[1] * Math.PI / 180;
        const lat2 = end[0] * Math.PI / 180;
        const lon2 = end[1] * Math.PI / 180;
        const d = getDistance(lat1, lon1, lat2, lon2);
        if (d === 0) return [start, end];

        const waypoints = [];
        for (let i = 0; i <= steps; i++) {
            const f = i / steps;
            const A = Math.sin((1 - f) * d) / Math.sin(d);
            const B = Math.sin(f * d) / Math.sin(d);
            const x = A * Math.cos(lat1) * Math.cos(lon1) + B * Math.cos(lat2) * Math.cos(lon2);
            const y = A * Math.cos(lat1) * Math.sin(lon1) + B * Math.cos(lat2) * Math.sin(lon2);
            const z = A * Math.sin(lat1) + B * Math.sin(lat2);
            const latWaypoint = Math.atan2(z, Math.sqrt(x * x + y * y)) * 180 / Math.PI;
            const lonWaypoint = Math.atan2(y, x) * 180 / Math.PI;
            waypoints.push([latWaypoint, lonWaypoint]);
        }
        return waypoints;
    }

    const map = L.map('map').setView(coords[0], 4);
    window.__tripMapInstance = map;
    window.__attractionMarkers = {};

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(map);

    coords.forEach((c, index) => {
        const isFirst = index === 0;
        const isLast = index === coords.length - 1;
        let markerColor = '#2E86C1';
        let markerLabel = 'STOP';
        if (isFirst) {
            markerColor = '#1aa59a';
            markerLabel = 'ORIGIN';
        } else if (isLast) {
            markerColor = '#e11d48';
            markerLabel = 'DESTINATION';
        }

        L.circleMarker(c, {
            radius: 9,
            fillColor: markerColor,
            color: '#fff',
            weight: 2.5,
            opacity: 1,
            fillOpacity: 0.92
        }).bindPopup(`<b>${markerLabel}</b><br>Lat: ${c[0].toFixed(2)}, Lon: ${c[1].toFixed(2)}`).addTo(map);
    });

    const allSegmentPoints = [];
    for (let i = 0; i < coords.length - 1; i++) {
        const routeWaypoints = getGreatCircleRoute(coords[i], coords[i + 1], 80);
        allSegmentPoints.push(...routeWaypoints);
        L.polyline(routeWaypoints, {
            color: '#1aa59a',
            weight: 3,
            dashArray: '6, 6',
            opacity: 0.85
        }).addTo(map);
    }

    if (allSegmentPoints.length > 0) {
        const latlngs = allSegmentPoints.map(p => L.latLng(p[0], p[1]));
        const routeBounds = L.latLngBounds(latlngs);
        window.__tripRouteBounds = routeBounds;
        map.fitBounds(routeBounds, { padding: [64, 64], maxZoom: 12 });

        const ResetControl = L.Control.extend({
            options: { position: 'topright' },
            onAdd: function () {
                const btn = L.DomUtil.create('button', 'leaflet-reset-btn');
                btn.type = 'button';
                btn.textContent = 'Reset Route';
                btn.title = 'Fit full route in view';
                L.DomEvent.disableClickPropagation(btn);
                btn.addEventListener('click', () => {
                    map.fitBounds(routeBounds, { padding: [64, 64], maxZoom: 12 });
                });
                return btn;
            }
        });
        new ResetControl().addTo(map);
    }
}

function getAbsoluteShareUrl(token) {
    if (!token) return '';
    return `${window.location.origin}/result.html?share=${encodeURIComponent(token)}`;
}

function buildSharePanelHTML(shareUrl) {
    return `<div id="share-link-panel" class="share-link-panel">
        <div class="share-link-row">
          <input id="share-link-input" type="text" readonly class="share-link-input" value="${escapeHtml(shareUrl)}" aria-label="Shareable read-only trip link" onclick="this.select()">
          <button type="button" class="trip-action-btn" onclick="copyShareUrl()">Copy Link</button>
          <a class="trip-action-btn" href="${escapeHtml(shareUrl)}" target="_blank" rel="noopener noreferrer">Open</a>
          <button id="revoke-share-btn" type="button" class="trip-action-btn share-revoke-btn" onclick="revokeCurrentTripShare()">Revoke</button>
        </div>
      </div>`;
}

function setTripActionStatus(text) {
    const statusEl = document.getElementById('trip-action-status');
    if (statusEl) statusEl.textContent = text || '';
}

async function shareCurrentTrip() {
    if (!currentTripId) return;
    const btn = document.getElementById('share-trip-btn');
    if (btn) btn.disabled = true;
    setTripActionStatus('Generating share link...');
    try {
        const res = await apiFetch(`/api/trips/${currentTripId}/share`, { method: 'POST' });
        currentShareToken = res && res.shareToken ? res.shareToken : null;
        if (currentTripMeta) currentTripMeta.shareToken = currentShareToken;
        if (btn) btn.textContent = 'Share Link Active';
        const overviewCard = document.getElementById('trip-overview-card');
        if (overviewCard && currentShareToken) {
            const shareUrl = getAbsoluteShareUrl(currentShareToken);
            const existingPanel = document.getElementById('share-link-panel');
            if (existingPanel) {
                existingPanel.outerHTML = buildSharePanelHTML(shareUrl);
            } else {
                overviewCard.insertAdjacentHTML('beforeend', buildSharePanelHTML(shareUrl));
            }
        }
        await copyShareUrl();
    } catch (err) {
        setTripActionStatus(err.message || 'Could not create share link.');
    } finally {
        if (btn) btn.disabled = false;
    }
}

async function revokeCurrentTripShare() {
    if (!currentTripId) return;
    const revokeBtn = document.getElementById('revoke-share-btn');
    if (revokeBtn) revokeBtn.disabled = true;
    setTripActionStatus('Revoking share link...');
    try {
        await apiFetch(`/api/trips/${currentTripId}/share`, { method: 'DELETE' });
        currentShareToken = null;
        if (currentTripMeta) currentTripMeta.shareToken = null;
        const panel = document.getElementById('share-link-panel');
        if (panel) panel.remove();
        const shareBtn = document.getElementById('share-trip-btn');
        if (shareBtn) shareBtn.textContent = 'Share Trip';
        setTripActionStatus('Share link revoked.');
    } catch (err) {
        setTripActionStatus(err.message || 'Could not revoke share link.');
        if (revokeBtn) revokeBtn.disabled = false;
    }
}

async function copyShareUrl() {
    const shareUrl = currentShareToken ? getAbsoluteShareUrl(currentShareToken) : window.location.href;
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(shareUrl);
        } else {
            const input = document.getElementById('share-link-input');
            if (input) {
                input.select();
                document.execCommand('copy');
            }
        }
        setTripActionStatus('Share link copied!');
    } catch (_) {
        setTripActionStatus('Link ready to copy.');
    }
}

async function downloadTripCalendar() {
    const btn = document.getElementById('export-ics-btn');
    const url = isSharedView && currentShareToken
        ? `${API_BASE}/api/trips/share/${encodeURIComponent(currentShareToken)}/calendar.ics`
        : (currentTripId ? `${API_BASE}/api/trips/${currentTripId}/calendar.ics` : null);
    if (!url) return;

    if (btn) btn.disabled = true;
    setTripActionStatus('Preparing .ics calendar...');
    try {
        const headers = new Headers();
        if (!isSharedView) {
            const token = typeof getAuthToken === 'function' ? getAuthToken() : null;
            if (token) headers.set('Authorization', `Bearer ${token}`);
        }
        const response = await fetch(url, { headers });
        if (response.status === 401 && !isSharedView) {
            clearAuthSession();
            redirectToLogin();
            return;
        }
        if (!response.ok) {
            throw new Error(`Calendar export failed (${response.status})`);
        }
        const blob = await response.blob();
        const disposition = response.headers.get('Content-Disposition') || '';
        const match = disposition.match(/filename="?([^";]+)"?/i);
        const filename = match ? match[1] : 'meridian-trip.ics';

        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(objectUrl);
        setTripActionStatus('Calendar (.ics) downloaded!');
    } catch (err) {
        setTripActionStatus(err.message || 'Could not export calendar.');
    } finally {
        if (btn) btn.disabled = false;
    }
}

