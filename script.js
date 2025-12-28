/* Shared helpers for auth + detector */

// ---------- AUTH helpers ----------
const USERS_KEY = 'verinews_users';
const LOGGED_KEY = 'verinews_logged_in';

function _getUsers(){
  try{ return JSON.parse(localStorage.getItem(USERS_KEY) || '[]'); } catch(e){ return []; }
}
function _setUsers(u){ localStorage.setItem(USERS_KEY, JSON.stringify(u)); }

function verinews_signup({name,email,pass}){
  const users = _getUsers();
  if(users.find(x=>x.email === email)) return {ok:false, err:'User already exists'};
  users.push({name, email, pass});
  _setUsers(users);
  return {ok:true};
}

function verinews_login({email, pass}){
  const users = _getUsers();
  const user = users.find(x => x.email === email && x.pass === pass);
  if(!user) return {ok:false, err:'Invalid credentials'};
  localStorage.setItem(LOGGED_KEY, JSON.stringify(user));
  return {ok:true, user};
}

function verinews_logout(){
  localStorage.removeItem(LOGGED_KEY);
  window.location.href = 'login.html';
}

// If logout button exists, attach handler
document.addEventListener('DOMContentLoaded', function(){
  const logoutBtn = document.getElementById('logoutBtn');
  if(logoutBtn) logoutBtn.addEventListener('click', () => {
    verinews_logout();
  });

  // Theme toggle
  const themeToggle = document.getElementById('themeToggle');
  if(themeToggle){
    // apply saved theme
    const saved = localStorage.getItem('verinews_theme') || 'dark';
    if(saved === 'light') document.documentElement.style.setProperty('--bg','#f6f8fb');
    themeToggle.addEventListener('click', () => {
      // crude toggle using CSS root variables (for demo)
      const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
      if(bg === '#070B16' || bg === '#071026'){
        document.documentElement.style.setProperty('--bg','#f6f8fb');
        localStorage.setItem('verinews_theme','light');
      } else {
        document.documentElement.style.setProperty('--bg','#070B16');
        localStorage.setItem('verinews_theme','dark');
      }
    });
  }

  // If on index page, init detector UI
  if(document.getElementById('analyzeBtn')){
    initDetector();
  }

  // If on login page and user already logged-in redirect to index
  if(document.querySelector('body.auth-page') && location.pathname.endsWith('login.html')){
    const logged = localStorage.getItem(LOGGED_KEY);
    if(logged) setTimeout(()=> location.href = 'index.html', 600);
  }
});

// ---------- Detector heuristics (client-side) ----------
const EMOTIONAL_WORDS = ['shocking','unbelievable','secret','finally','you won\'t believe','miracle','breakthrough','crisis','exposed','outrageous','ban','destroyed','government','conspiracy','scandal'];
const CLICKBAIT_WORDS = ['won\'t believe','shocking','secret','top','reasons','this is why','you need to know','exposed','you won\'t'];

function simpleAnalyze(text, url=''){
  const features = [];
  const lowered = (text||'').toLowerCase();

  if(!text || text.trim().length < 6) return {label:'error', confidence:0, explanation:'Input is empty or too short to analyze.'};

  const len = text.length;
  if(len < 80) features.push('very_short');
  else if(len < 250) features.push('short');
  else features.push('long');

  const words = text.split(/\s+/);
  const allCaps = words.filter(w => w.length>1 && w === w.toUpperCase() && /[A-Z]/.test(w)).length;
  const capsRatio = allCaps / Math.max(1, words.length);
  if(capsRatio > 0.06) features.push('many_all_caps');

  const exclam = (text.match(/!/g)||[]).length;
  if(exclam > 2) features.push('many_exclaim');

  let emoCount = 0;
  for(const w of EMOTIONAL_WORDS) if(lowered.includes(w)) emoCount++;
  if(emoCount>0) features.push('emotional_lang');

  let clickCount = 0;
  for(const w of CLICKBAIT_WORDS) if(lowered.includes(w)) clickCount++;
  if(clickCount>0) features.push('clickbait');

  const numbers = (text.match(/\d{3,}/g)||[]).length;
  if(numbers>0) features.push('big_numbers');

  let domainSuspicious = false;
  if(url){
    try{
      const parsed = new URL(url);
      const host = parsed.hostname;
      if(host.includes('blogspot') || host.includes('wordpress') || host.split('.').length > 3){
        features.push('suspicious_domain'); domainSuspicious = true;
      }
    }catch(e){}
  }

  let score = 0.5;
  if(features.includes('long')) score += 0.08;
  if(features.includes('short')) score -= 0.06;
  if(features.includes('very_short')) score -= 0.12;
  if(features.includes('many_all_caps')) score -= 0.14;
  if(features.includes('many_exclaim')) score -= 0.12;
  if(features.includes('emotional_lang')) score -= 0.1 * Math.min(3, emoCount);
  if(features.includes('clickbait')) score -= 0.12 * Math.min(2, clickCount);
  if(features.includes('big_numbers')) score -= 0.05;
  if(domainSuspicious) score -= 0.12;

  score = Math.max(0, Math.min(1, score));
  const percent = Math.round(score * 100);
  let label = 'Uncertain';
  if(percent >= 70) label = 'Real';
  else if(percent <= 40) label = 'Fake';

  const explainParts = [];
  if(features.includes('many_all_caps')) explainParts.push('Detected many ALL-CAPS words (sensational tone).');
  if(features.includes('many_exclaim')) explainParts.push('Excessive exclamation marks detected.');
  if(features.includes('emotional_lang')) explainParts.push('Emotionally charged language present.');
  if(features.includes('clickbait')) explainParts.push('Clickbait-like phrases detected.');
  if(features.includes('very_short')) explainParts.push('Content is very short — hard to verify.');
  if(features.includes('suspicious_domain')) explainParts.push('URL belongs to a less credible or unusual domain.');
  if(explainParts.length===0) explainParts.push('No obvious sensational or suspicious language detected.');

  return {label, confidence:percent, explanation: explainParts.join(' '), score, features};
}

// ---------- UI & history ----------
function initDetector(){
  const newsInput = document.getElementById('newsInput');
  const urlInput = document.getElementById('urlInput');
  const analyzeBtn = document.getElementById('analyzeBtn');
  const clearBtn = document.getElementById('clearBtn');
  const message = document.getElementById('message');
  const loading = document.getElementById('loading');
  const idleContent = document.getElementById('idleContent');
  const resultContent = document.getElementById('resultContent');
  const resultCard = document.getElementById('resultCard');
  const statusDot = document.getElementById('statusDot');
  const statusText = document.getElementById('statusText');
  const confidence = document.getElementById('confidence');
  const explanation = document.getElementById('explanation');
  const historyList = document.getElementById('historyList');
  const copyBtn = document.getElementById('copyBtn');
  const saveBtn = document.getElementById('saveBtn');

  const LS_KEY = 'verinews_history_v1';

  function getHistory(){ try{ return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch(e){ return []; } }
  function setHistory(h){ localStorage.setItem(LS_KEY, JSON.stringify(h)); }
  function pushHistory(item){ const h = getHistory(); h.unshift(item); while(h.length>40) h.pop(); setHistory(h); renderHistory(); updateStats(); }

  function showMessage(txt, type='info'){ message.textContent = txt; message.style.color = (type==='error'? 'var(--danger)' : 'var(--muted)'); setTimeout(()=>{ if(message.textContent === txt) message.textContent=''; }, 3800); }

  function renderResult(res){
    idleContent.style.display = 'none';
    resultContent.style.display = 'block';
    loading.style.display = 'none';
    statusText.textContent = res.label;
    confidence.textContent = res.confidence + '%';
    explanation.textContent = res.explanation;
    if(res.label === 'Real') statusDot.style.background = 'var(--success)';
    else if(res.label === 'Fake') statusDot.style.background = 'var(--danger)';
    else statusDot.style.background = 'var(--warn)';
  }

  function renderHistory(){
    const h = getHistory();
    if(!h || h.length === 0){ historyList.innerHTML = 'No checks yet'; return; }
    historyList.innerHTML = '';
    h.forEach((it, idx) => {
      const el = document.createElement('div');
      el.className = 'history-item';
      el.innerHTML = `<div style="max-width:70%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700;color:var(--text)">${escapeHtml(it.text)}</div>
                      <div class="muted small">${it.label} • ${it.confidence}%</div>`;
      el.onclick = () => {
        newsInput.value = it.text;
        urlInput.value = it.url || '';
        analyzeNow();
      };
      historyList.appendChild(el);
    });
  }

  function updateStats(){
    const h = getHistory();
    const statsCard = document.getElementById('stats') || null;
    // option: show counts somewhere if desired
  }

  function escapeHtml(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

  function analyzeNow(){
    const text = newsInput.value.trim();
    const url = urlInput.value.trim();
    if(!text && !url){ return showMessage('Please paste text or a URL to analyze', 'error'); }

    resultContent.style.display = 'none';
    idleContent.style.display = 'none';
    loading.style.display = 'flex';

    // Simulate processing delay (real app would call AI server)
    setTimeout(() => {
      const inputToAnalyze = text || url;
      const res = simpleAnalyze(inputToAnalyze, url);
      loading.style.display = 'none';
      renderResult(res);
      pushHistory({text: inputToAnalyze, url: url || '', timestamp: Date.now(), label: res.label, confidence: res.confidence, explanation: res.explanation});
    }, 800 + Math.random() * 900);
  }

  analyzeBtn.addEventListener('click', analyzeNow);
  clearBtn.addEventListener('click', () => { newsInput.value = ''; urlInput.value=''; showMessage('Cleared input'); });

  copyBtn.addEventListener('click', () => {
    const txt = `${statusText.textContent} — ${confidence.textContent}\n${explanation.textContent};`
    if(navigator.clipboard) navigator.clipboard.writeText(txt).then(()=> showMessage('Result copied'));
  });

  saveBtn.addEventListener('click', () => {
    const text = newsInput.value.trim() || urlInput.value.trim();
    if(!text) return showMessage('Nothing to save', 'error');
    pushHistory({text, url: urlInput.value.trim(), timestamp: Date.now(), label: statusText.textContent, confidence: parseInt(confidence.textContent) || 0, explanation: explanation.textContent});
    showMessage('Saved to history');
  });

  // initial render
  renderHistory();
  updateStats();
}

// small utility for escape used above
function escapeHtml(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }