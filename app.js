/**
 * firsTrade Website – Main Application
 * Uses Firebase Modular SDK v10 (ESM from CDN)
 * Firestore structure matches the React app:
 *   /bots/{id}   – ownerUid field
 *   /trades/{id} – ownerUid field
 *   /chats/{id}  – ownerUid field
 */

import { initializeApp }                         from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, GoogleAuthProvider,
         signInWithPopup, signOut,
         onAuthStateChanged }                    from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, collection, query,
         where, orderBy, onSnapshot,
         addDoc, updateDoc, deleteDoc,
         getDocs, doc, serverTimestamp,
         writeBatch }                            from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

// ─────────────────────────────────────────────────
// CONFIG
// ─────────────────────────────────────────────────
const FIREBASE_CONFIG = {
  apiKey:            'AIzaSyAhDrlz62Xw2fozu3OzE2WmHB8xqgE4FQw',
  authDomain:        'gen-lang-client-0746667882.firebaseapp.com',
  projectId:         'gen-lang-client-0746667882',
  storageBucket:     'gen-lang-client-0746667882.firebasestorage.app',
  messagingSenderId: '5508293220',
  appId:             '1:5508293220:web:488f0d7a46d56756e57571',
};

const DB_ID         = 'ai-studio-2674fc4a-23f0-4897-9afa-6eb2296fb592';
const GEMINI_KEY    = 'AIzaSyBBJSV7y5Tzh4iUtLARUZXkLJWkZtIYDwg';
const GEMINI_URL    = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${GEMINI_KEY}`;
const SYSTEM_PROMPT = `You are an expert AI trading assistant for firsTrade, an AI-powered algorithmic trading platform.
You help traders understand strategies, analyze markets, interpret bot performance, and make informed trading decisions.
Be concise, practical, and data-driven. Format responses with markdown when helpful.`;

// ─────────────────────────────────────────────────
// INIT FIREBASE
// ─────────────────────────────────────────────────
const app      = initializeApp(FIREBASE_CONFIG);
const auth     = getAuth(app);
const db       = getFirestore(app, DB_ID);
const provider = new GoogleAuthProvider();

// ─────────────────────────────────────────────────
// STATE
// ─────────────────────────────────────────────────
let currentUser  = null;
let allBots      = [];
let allTrades    = [];
let chatMessages = [];
let botsFilter   = 'all';
let tradesFilter = 'all';
let botsSearch   = '';
let tradesSearch = '';
let chatSending  = false;
let pnlChart     = null;
let unsubBots    = null;
let unsubTrades  = null;
let unsubChat    = null;

// ─────────────────────────────────────────────────
// TOAST
// ─────────────────────────────────────────────────
function showToast(msg, type = '') {
  const t     = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast' + (type ? ` ${type}` : '');
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3200);
}

// ─────────────────────────────────────────────────
// NAVIGATION
// ─────────────────────────────────────────────────
function navigateTo(page) {
  document.querySelectorAll('.section, .chat-section').forEach(s => s.classList.remove('active'));
  document.getElementById(`sec-${page}`)?.classList.add('active');
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById(`nav-${page}`)?.classList.add('active');
}

document.querySelectorAll('.nav-item').forEach(el =>
  el.addEventListener('click', e => { e.preventDefault(); navigateTo(el.dataset.page); })
);

// ─────────────────────────────────────────────────
// AUTH
// ─────────────────────────────────────────────────
document.getElementById('btn-google-signin').addEventListener('click', async () => {
  const errEl = document.getElementById('login-error');
  errEl.style.display = 'none';
  try {
    await signInWithPopup(auth, provider);
  } catch (err) {
    errEl.textContent  = err.message;
    errEl.style.display = 'block';
  }
});

document.getElementById('btn-signout').addEventListener('click', async () => {
  if (!confirm('Sign out?')) return;
  stopListeners();
  await signOut(auth);
});

onAuthStateChanged(auth, user => {
  currentUser = user;
  if (user) { showApp(user); startListeners(user.uid); }
  else      { showLogin(); }
});

function showLogin() {
  document.getElementById('page-login').style.display = 'flex';
  document.getElementById('page-app').style.display   = 'none';
}

function showApp(user) {
  document.getElementById('page-login').style.display = 'none';
  document.getElementById('page-app').style.display   = 'flex';

  const name = user.displayName || 'Trader';
  document.getElementById('user-display-name').textContent = name;
  document.getElementById('user-email').textContent        = user.email || '';
  document.getElementById('dash-greeting').textContent     = `Welcome back, ${name.split(' ')[0]} 👋`;

  const av = document.getElementById('user-avatar-el');
  if (user.photoURL) {
    av.innerHTML = `<img src="${user.photoURL}" alt="${name}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`;
  } else {
    av.textContent = (name[0] || '?').toUpperCase();
  }
}

// ─────────────────────────────────────────────────
// REAL-TIME LISTENERS
// ─────────────────────────────────────────────────
function stopListeners() {
  unsubBots?.();
  unsubTrades?.();
  unsubChat?.();
}

function startListeners(uid) {
  showSpinners();

  // Bots
  const botsQ = query(collection(db,'bots'), where('ownerUid','==',uid), orderBy('createdAt','desc'));
  unsubBots = onSnapshot(botsQ, snap => {
    allBots = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderBots();
    renderDashboard();
  }, err => {
    console.error('Bots:', err);
    document.getElementById('bots-loading').style.display = 'none';
    document.getElementById('bots-empty').style.display   = 'block';
  });

  // Trades
  const tradesQ = query(collection(db,'trades'), where('ownerUid','==',uid), orderBy('timestamp','desc'));
  unsubTrades = onSnapshot(tradesQ, snap => {
    allTrades = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderTrades();
  }, err => {
    console.error('Trades:', err);
    document.getElementById('trades-loading').style.display = 'none';
  });

  // Chat
  const chatQ = query(collection(db,'chats'), where('ownerUid','==',uid), orderBy('timestamp','asc'));
  unsubChat = onSnapshot(chatQ, snap => {
    chatMessages = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    document.getElementById('chat-loading').style.display = 'none';
    renderChat();
  }, err => {
    console.error('Chat:', err);
    document.getElementById('chat-loading').style.display = 'none';
  });
}

function showSpinners() {
  ['dash-loading','bots-loading','trades-loading','chat-loading'].forEach(id => {
    document.getElementById(id).style.display = 'flex';
  });
  document.getElementById('dash-content').style.display   = 'none';
  document.getElementById('bots-grid').style.display      = 'none';
  document.getElementById('trades-table-wrap').style.display = 'none';
  document.getElementById('chat-empty').style.display     = 'none';
}

// ─────────────────────────────────────────────────
// DASHBOARD
// ─────────────────────────────────────────────────
function renderDashboard() {
  document.getElementById('dash-loading').style.display = 'none';
  document.getElementById('dash-content').style.display = 'block';

  const totalPnl    = allBots.reduce((s,b) => s+(b.pnl||0), 0);
  const activeBots  = allBots.filter(b => b.status==='active').length;
  const avgWin      = allBots.length ? allBots.reduce((s,b) => s+(b.winRate||0),0)/allBots.length : 0;

  const pnlEl = document.getElementById('stat-pnl');
  pnlEl.textContent = `${totalPnl>=0?'+':''}$${Math.abs(totalPnl).toFixed(2)}`;
  pnlEl.style.color = totalPnl>=0?'#22c55e':'#ef4444';
  document.getElementById('stat-active-bots').textContent = activeBots;
  document.getElementById('stat-bots-total').textContent  = `${allBots.length} bots total`;
  document.getElementById('stat-winrate').textContent     = `${avgWin.toFixed(1)}%`;
  document.getElementById('stat-trades').textContent      = allTrades.length;

  // Chart
  if (allBots.length === 0) {
    document.getElementById('pnl-chart').style.display       = 'none';
    document.getElementById('pnl-chart-empty').style.display = 'block';
  } else {
    document.getElementById('pnl-chart').style.display       = 'block';
    document.getElementById('pnl-chart-empty').style.display = 'none';
    drawPnlChart(totalPnl);
  }

  // Top bots table
  const topWrap  = document.getElementById('top-bots-wrap');
  const emptyMsg = document.getElementById('dash-empty-msg');

  if (allBots.length > 0) {
    topWrap.style.display  = 'block';
    emptyMsg.style.display = 'none';
    const sorted = [...allBots].sort((a,b)=>(b.pnl||0)-(a.pnl||0)).slice(0,5);
    document.getElementById('top-bots-body').innerHTML = sorted.map(b => {
      const p = b.pnl||0;
      const c = p>=0?'#22c55e':'#ef4444';
      return `<tr>
        <td style="color:#f1f5f9;font-weight:600;">${x(b.name)}</td>
        <td style="color:#94a3b8;">${x(b.strategy||'')}</td>
        <td><span class="badge badge-${b.status||'paused'}">${b.status||'paused'}</span></td>
        <td style="color:${c};font-weight:700;">${p>=0?'+':''}$${Math.abs(p).toFixed(2)}</td>
        <td>${(b.winRate||0).toFixed(1)}%</td>
        <td style="color:#94a3b8;">${b.tradesCount||0}</td>
      </tr>`;
    }).join('');
  } else {
    topWrap.style.display  = 'none';
    emptyMsg.style.display = 'block';
  }
}

function drawPnlChart(totalPnl) {
  const color  = totalPnl >= 0 ? '#22c55e' : '#ef4444';
  const labels = Array.from({length:30}, (_,i) => `Day ${i+1}`);
  const data   = Array.from({length:30}, (_,i) => {
    const p = (i+1)/30;
    const n = (Math.random()-0.4)*Math.abs(totalPnl)*0.12;
    return parseFloat((totalPnl*p+n).toFixed(2));
  });

  if (pnlChart) { pnlChart.destroy(); pnlChart = null; }
  const ctx = document.getElementById('pnl-chart').getContext('2d');
  pnlChart = new Chart(ctx, {
    type: 'line',
    data: { labels, datasets: [{
      data, borderColor: color, borderWidth: 2.5, fill: true, tension: 0.4,
      pointRadius: 0, pointHoverRadius: 5, pointHoverBackgroundColor: color,
      backgroundColor: (ctx2) => {
        const g = ctx2.chart.ctx.createLinearGradient(0,0,0,220);
        g.addColorStop(0, color+'44'); g.addColorStop(1, color+'05');
        return g;
      }
    }]},
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor:'#0d1421', borderColor:'#1e2d45', borderWidth:1,
          titleColor:'#94a3b8', bodyColor: color, bodyFont:{weight:700},
          callbacks: { label: c => `$${c.raw.toFixed(2)}` }
        }
      },
      scales: {
        x: { grid:{color:'#1e2d45'}, ticks:{color:'#475569',font:{size:11},maxTicksLimit:8}, border:{display:false} },
        y: { grid:{color:'#1e2d45'}, ticks:{color:'#475569',font:{size:11},callback:v=>`$${v}`}, border:{display:false} }
      }
    }
  });
}

// ─────────────────────────────────────────────────
// BOTS
// ─────────────────────────────────────────────────
function filteredBots() {
  return allBots.filter(b => {
    const ms = botsFilter==='all' || b.status===botsFilter;
    const mq = !botsSearch || b.name.toLowerCase().includes(botsSearch.toLowerCase())
                           || (b.assetPair||'').toLowerCase().includes(botsSearch.toLowerCase());
    return ms && mq;
  });
}

function renderBots() {
  document.getElementById('bots-loading').style.display = 'none';
  document.getElementById('bots-sub').textContent = `${allBots.length} bot${allBots.length!==1?'s':''} configured`;

  // Tab counts
  document.querySelectorAll('#bots-filter-tabs .filter-tab').forEach(tab => {
    const f = tab.dataset.filter;
    tab.textContent = f==='all'
      ? `All (${allBots.length})`
      : `${cap(f)} (${allBots.filter(b=>b.status===f).length})`;
  });

  const bots  = filteredBots();
  const grid  = document.getElementById('bots-grid');
  const empty = document.getElementById('bots-empty');

  if (bots.length === 0) {
    grid.style.display  = 'none';
    empty.style.display = 'block';
    if (allBots.length === 0) {
      document.getElementById('bots-empty-title').textContent = 'No bots yet';
      document.getElementById('bots-empty-sub').textContent   = 'Create your first trading bot to get started.';
      document.getElementById('btn-create-bot-empty').style.display = 'inline-flex';
    } else {
      document.getElementById('bots-empty-title').textContent = 'No bots match your filter';
      document.getElementById('bots-empty-sub').textContent   = 'Try adjusting your search or filter.';
      document.getElementById('btn-create-bot-empty').style.display = 'none';
    }
    return;
  }

  grid.style.display  = 'grid';
  empty.style.display = 'none';
  grid.innerHTML = bots.map(botCard).join('');

  // Bind buttons
  bots.forEach(bot => {
    const card = grid.querySelector(`[data-id="${bot.id}"]`);
    if (!card) return;
    card.querySelector('.action-activate')?.addEventListener('click', () => setBotStatus(bot.id,'active'));
    card.querySelector('.action-pause')?.addEventListener('click',    () => setBotStatus(bot.id,'paused'));
    card.querySelector('.action-standby')?.addEventListener('click',  () => setBotStatus(bot.id,'standby'));
    card.querySelector('.action-delete')?.addEventListener('click',   () => removeBot(bot));
  });
}

function botCard(bot) {
  const pnl   = bot.pnl||0;
  const pCol  = pnl>=0?'#22c55e':'#ef4444';
  const pSign = pnl>=0?'+':'';
  const arrow = pnl>=0
    ? `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><polyline points="23 18 13.5 8.5 8.5 13.5 1 6"/><polyline points="17 18 23 18 23 12"/></svg>`;

  const acts = [
    bot.status!=='active'  ? `<button class="btn-ghost action-activate" style="font-size:12px;padding:5px 11px;gap:5px;">▶ Activate</button>` : '',
    bot.status==='active'  ? `<button class="btn-ghost action-pause"    style="font-size:12px;padding:5px 11px;gap:5px;">⏸ Pause</button>`    : '',
    bot.status==='paused'  ? `<button class="btn-ghost action-standby"  style="font-size:12px;padding:5px 11px;gap:5px;">⏹ Standby</button>`  : '',
  ].join('');

  return `<div class="bot-card" data-id="${bot.id}">
    <div class="bot-card-header">
      <div style="display:flex;align-items:center;gap:10px;">
        <div class="bot-icon">
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="none" stroke="#3b82f6" stroke-width="2" viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/><circle cx="12" cy="16" r="1" fill="#3b82f6"/></svg>
        </div>
        <div>
          <div class="bot-name">${x(bot.name)}</div>
          <div class="bot-meta">${x(bot.assetPair||'—')} · ${x(bot.timeframe||'')}</div>
        </div>
      </div>
      <span class="badge badge-${bot.status||'standby'}">${bot.status||'standby'}</span>
    </div>
    <div class="bot-tags">
      <span class="tag-strategy">${x(bot.strategy||'')}</span>
      <span class="badge badge-${bot.riskLevel||'medium'}" style="padding:3px 10px;">${cap(bot.riskLevel||'medium')} Risk</span>
    </div>
    <div class="bot-metrics">
      <div class="metric-box">
        <div class="metric-label">PnL</div>
        <div class="metric-val" style="color:${pCol};">${arrow} ${pSign}$${Math.abs(pnl).toFixed(2)}</div>
      </div>
      <div class="metric-box">
        <div class="metric-label">Win Rate</div>
        <div class="metric-val">${(bot.winRate||0).toFixed(1)}%</div>
      </div>
      <div class="metric-box">
        <div class="metric-label">Trades</div>
        <div class="metric-val">${bot.tradesCount||0}</div>
      </div>
    </div>
    <div class="bot-capital">Capital: <span>$${(bot.capital||0).toLocaleString()}</span></div>
    <div class="bot-actions">
      ${acts}
      <div style="flex:1;"></div>
      <button class="btn-danger action-delete" style="padding:5px 10px;">
        <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/></svg>
      </button>
    </div>
  </div>`;
}

document.getElementById('bots-filter-tabs').addEventListener('click', e => {
  const tab = e.target.closest('.filter-tab');
  if (!tab) return;
  document.querySelectorAll('#bots-filter-tabs .filter-tab').forEach(t => t.classList.remove('active'));
  tab.classList.add('active');
  botsFilter = tab.dataset.filter;
  renderBots();
});
document.getElementById('bots-search').addEventListener('input', e => {
  botsSearch = e.target.value;
  renderBots();
});

// Modal
['btn-create-bot','btn-create-bot-empty'].forEach(id =>
  document.getElementById(id)?.addEventListener('click', openModal)
);
['btn-modal-close','btn-modal-cancel'].forEach(id =>
  document.getElementById(id)?.addEventListener('click', closeModal)
);
document.getElementById('modal-create-bot').addEventListener('click', e => {
  if (e.target === e.currentTarget) closeModal();
});

function openModal() {
  document.getElementById('modal-create-bot').style.display = 'flex';
  ['bot-name','bot-pair','bot-desc'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('bot-capital').value = '1000';
}
function closeModal() {
  document.getElementById('modal-create-bot').style.display = 'none';
}

document.getElementById('btn-modal-create').addEventListener('click', async () => {
  const name    = document.getElementById('bot-name').value.trim();
  const pair    = document.getElementById('bot-pair').value.trim();
  const tf      = document.getElementById('bot-timeframe').value;
  const strat   = document.getElementById('bot-strategy').value;
  const risk    = document.getElementById('bot-risk').value;
  const capital = parseFloat(document.getElementById('bot-capital').value)||1000;
  const desc    = document.getElementById('bot-desc').value.trim();

  if (!name || !pair) { showToast('Bot name and asset pair are required.','error'); return; }
  if (!currentUser)   { showToast('Not signed in.','error'); return; }

  const btn = document.getElementById('btn-modal-create');
  btn.disabled = true; btn.textContent = 'Creating…';

  try {
    await addDoc(collection(db,'bots'), {
      name, assetPair:pair, timeframe:tf, strategy:strat,
      riskLevel:risk, capital, description:desc,
      status:'standby', pnl:0, winRate:0, tradesCount:0,
      ownerUid: currentUser.uid,
      createdAt: serverTimestamp(),
    });
    closeModal();
    showToast(`Bot "${name}" created! 🤖`,'success');
  } catch(err) {
    showToast('Error: '+err.message,'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg> Create Bot`;
  }
});

async function setBotStatus(botId, status) {
  try {
    await updateDoc(doc(db,'bots',botId), { status });
    showToast(`Bot set to ${status}.`,'success');
  } catch(err) { showToast('Error: '+err.message,'error'); }
}

async function removeBot(bot) {
  if (!confirm(`Delete bot "${bot.name}"?`)) return;
  try {
    await deleteDoc(doc(db,'bots',bot.id));
    showToast(`Bot "${bot.name}" deleted.`);
  } catch(err) { showToast('Error: '+err.message,'error'); }
}

// ─────────────────────────────────────────────────
// TRADES
// ─────────────────────────────────────────────────
function filteredTrades() {
  return allTrades.filter(t => {
    const mt = tradesFilter==='all' || t.type===tradesFilter;
    const mq = !tradesSearch || (t.symbol||'').toLowerCase().includes(tradesSearch.toLowerCase());
    return mt && mq;
  });
}

function renderTrades() {
  document.getElementById('trades-loading').style.display = 'none';
  document.getElementById('trades-sub').textContent = `${allTrades.length} trade${allTrades.length!==1?'s':''} recorded`;

  const totalPnl = allTrades.reduce((s,t) => s+(t.pnl||0), 0);
  const wins     = allTrades.filter(t => (t.pnl||0) > 0).length;
  const winRate  = allTrades.length ? (wins/allTrades.length)*100 : 0;

  const summaryEl = document.getElementById('trades-summary');
  if (allTrades.length > 0) {
    summaryEl.style.display = 'grid';
    const pEl = document.getElementById('trade-pnl');
    pEl.textContent = `${totalPnl>=0?'+':''}$${Math.abs(totalPnl).toFixed(2)}`;
    pEl.style.color = totalPnl>=0?'#22c55e':'#ef4444';
    document.getElementById('trade-wins').textContent    = wins;
    document.getElementById('trade-winrate').textContent = `${winRate.toFixed(1)}%`;
  } else {
    summaryEl.style.display = 'none';
  }

  const trades = filteredTrades();
  const tbl    = document.getElementById('trades-table-wrap');
  const empty  = document.getElementById('trades-empty');

  if (trades.length === 0) {
    tbl.style.display   = 'none';
    empty.style.display = 'block';
    document.getElementById('trades-empty-title').textContent = allTrades.length===0 ? 'No trades found' : 'No matching trades';
    document.getElementById('trades-empty-sub').textContent   = allTrades.length===0
      ? 'Trades will appear here once your bots start executing.'
      : 'Try adjusting your filters.';
    return;
  }

  tbl.style.display   = 'block';
  empty.style.display = 'none';

  document.getElementById('trades-body').innerHTML = trades.map(t => {
    const pnl  = t.pnl||0;
    const pCol = pnl>=0?'#22c55e':'#ef4444';
    const date = t.timestamp?.toDate ? t.timestamp.toDate().toLocaleDateString() : '—';
    return `<tr>
      <td style="color:#f1f5f9;font-weight:600;">${x(t.symbol||'')}</td>
      <td><span class="badge badge-${t.type||'long'}">${cap(t.type||'long')}</span></td>
      <td>$${(t.entryPrice||0).toFixed(4)}</td>
      <td>${t.exitPrice?'$'+t.exitPrice.toFixed(4):'—'}</td>
      <td style="color:${pCol};font-weight:700;">${pnl>=0?'+':''}$${Math.abs(pnl).toFixed(2)}</td>
      <td style="color:#475569;">${date}</td>
    </tr>`;
  }).join('');
}

document.getElementById('trades-filter-tabs').addEventListener('click', e => {
  const tab = e.target.closest('.filter-tab');
  if (!tab) return;
  document.querySelectorAll('#trades-filter-tabs .filter-tab').forEach(t => t.classList.remove('active'));
  tab.classList.add('active');
  tradesFilter = tab.dataset.filter;
  renderTrades();
});
document.getElementById('trades-search').addEventListener('input', e => {
  tradesSearch = e.target.value;
  renderTrades();
});

// ─────────────────────────────────────────────────
// AI CHAT
// ─────────────────────────────────────────────────
function renderChat() {
  const container = document.getElementById('chat-messages');
  container.querySelectorAll('.msg-wrap,.typing-wrap').forEach(el => el.remove());

  const clearBtn = document.getElementById('btn-clear-chat');
  clearBtn.style.display = chatMessages.length>0 ? 'inline-flex' : 'none';

  const empty = document.getElementById('chat-empty');
  if (chatMessages.length === 0) {
    empty.style.display = 'flex';
    return;
  }
  empty.style.display = 'none';
  chatMessages.forEach(m => container.appendChild(makeBubble(m)));
  scrollBottom();
}

function makeBubble(msg) {
  const isUser = msg.sender === 'user';
  const wrap   = document.createElement('div');
  wrap.className = `msg-wrap ${isUser?'user':'ai'} slide-in`;
  const botSvg  = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" stroke="white" stroke-width="2" viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/><circle cx="12" cy="16" r="1" fill="white"/></svg>`;
  const userSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" stroke="white" stroke-width="2" viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`;
  const body    = isUser ? x(msg.text) : marked.parse(msg.text||'');
  wrap.innerHTML = `
    <div class="msg-avatar ${isUser?'user':'ai'}">${isUser?userSvg:botSvg}</div>
    <div class="msg-bubble ${isUser?'user':'ai'}">${body}</div>`;
  return wrap;
}

function addTyping() {
  const c   = document.getElementById('chat-messages');
  const div = document.createElement('div');
  div.className = 'msg-wrap ai typing-wrap';
  div.innerHTML = `<div class="msg-avatar ai"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" stroke="white" stroke-width="2" viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg></div><div class="typing-dots"><div class="typing-dot"></div><div class="typing-dot"></div><div class="typing-dot"></div></div>`;
  c.appendChild(div);
  scrollBottom();
  return div;
}

function scrollBottom() {
  const c = document.getElementById('chat-messages');
  requestAnimationFrame(() => c.scrollTop = c.scrollHeight);
}

document.getElementById('suggestion-chips').addEventListener('click', e => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  document.getElementById('chat-input').value = chip.dataset.q;
  document.getElementById('chat-input').focus();
});

document.getElementById('btn-send-chat').addEventListener('click', sendChat);
document.getElementById('chat-input').addEventListener('keydown', e => {
  if (e.key==='Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); }
});

async function sendChat() {
  const input = document.getElementById('chat-input');
  const text  = input.value.trim();
  if (!text || chatSending || !currentUser) return;

  input.value = '';
  chatSending = true;
  document.getElementById('btn-send-chat').disabled = true;

  document.getElementById('chat-empty').style.display = 'none';
  const tempBubble = makeBubble({ sender:'user', text });
  document.getElementById('chat-messages').appendChild(tempBubble);
  scrollBottom();

  const typingEl = addTyping();

  try {
    await addDoc(collection(db,'chats'), {
      sender:'user', text, ownerUid: currentUser.uid,
      timestamp: serverTimestamp(),
    });

    const history = chatMessages.slice(-20).map(m => ({
      role:  m.sender==='user' ? 'user' : 'model',
      parts: [{ text: m.text }],
    }));
    history.push({ role:'user', parts:[{text}] });

    const reply = await callGemini(history);

    await addDoc(collection(db,'chats'), {
      sender:'ai', text: reply, ownerUid: currentUser.uid,
      timestamp: serverTimestamp(),
    });

    document.getElementById('btn-clear-chat').style.display = 'inline-flex';
  } catch(err) {
    console.error('Chat error:', err);
    showToast('AI error: ' + err.message, 'error');
    tempBubble.remove();
  } finally {
    typingEl.remove();
    chatSending = false;
    document.getElementById('btn-send-chat').disabled = false;
  }
}

async function callGemini(history) {
  const res = await fetch(GEMINI_URL, {
    method:  'POST',
    headers: { 'Content-Type':'application/json' },
    body: JSON.stringify({
      system_instruction: { parts:[{ text: SYSTEM_PROMPT }] },
      contents: history,
    }),
  });
  if (!res.ok) {
    const e = await res.json().catch(()=>({}));
    throw new Error(e.error?.message || `HTTP ${res.status}`);
  }
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || 'I could not generate a response.';
}

document.getElementById('btn-clear-chat').addEventListener('click', async () => {
  if (!currentUser || !confirm('Clear entire chat history?')) return;
  try {
    const snap  = await getDocs(query(collection(db,'chats'), where('ownerUid','==',currentUser.uid)));
    const batch = writeBatch(db);
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    showToast('Chat cleared.');
  } catch(err) { showToast('Error: '+err.message,'error'); }
});

// ─────────────────────────────────────────────────
// UTILS
// ─────────────────────────────────────────────────
function x(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function cap(s) { return s ? s.charAt(0).toUpperCase()+s.slice(1) : ''; }
