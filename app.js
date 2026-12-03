// Read It! 200 Book 1 — Interactive English Lead-Reading Helper
// Dual-engine playback: Official NE Build & Grow Native Audio (sentence-aligned) + Web Speech API US English TTS

const lessonData = window.lessonData || [];
const vocabDict = window.vocabDict || {};

const mainContent = document.getElementById('main-content');
const nativeAudio = document.getElementById('native-audio-player');
const wordAudio = document.getElementById('word-audio-player');

const navLearn = document.getElementById('nav-learn');
const navCustom = document.getElementById('nav-custom');
const navQuiz = document.getElementById('nav-quiz');
const navFullscreen = document.getElementById('nav-fullscreen');

// Modals
const wordModal = document.getElementById('word-modal');
const closeWordModalBtn = document.getElementById('close-word-modal');
const editTextModal = document.getElementById('edit-text-modal');
const closeEditModalBtn = document.getElementById('close-edit-modal');
const btnCancelEdit = document.getElementById('btn-cancel-edit');
const btnSaveText = document.getElementById('btn-save-text');
const btnResetText = document.getElementById('btn-reset-text');
const editTextInput = document.getElementById('edit-text-input');

const syncModal = document.getElementById('sync-modal');
const closeSyncModalBtn = document.getElementById('close-sync-modal');
const btnCloseSync = document.getElementById('btn-close-sync');
const btnCopySyncLink = document.getElementById('btn-copy-sync-link');
const syncQrcodeContainer = document.getElementById('sync-qrcode-container');
const syncSummaryBadge = document.getElementById('sync-summary-badge');

const clozeQuizModal = document.getElementById('cloze-quiz-modal');
const closeClozeQuizBtn = document.getElementById('close-cloze-quiz');
const clozeQuizHint = document.getElementById('cloze-quiz-hint');
const clozeQuizOptions = document.getElementById('cloze-quiz-options');
const btnClozeListen = document.getElementById('btn-cloze-listen');
const btnClozeReveal = document.getElementById('btn-cloze-reveal');

// Global App State
let currentLessonIndex = 0;
let currentEditingLessonIndex = -1;
let currentClozeMode = 'normal'; // 'normal' | 'hide-focus'
let currentTapMode = 'sentence'; // 'sentence' (点句领读) | 'word' (点词查义)
let isMarkingFocusMode = false;
let showAllChinese = false;
let audioSourcePref = localStorage.getItem('readit200_audio_source') || 'official'; // 'official' | 'tts'
let voicesList = [];
let playToken = 0;
let nativeMonitorRaf = null;
let nativeLoadFallbackTimer = null;
let quizStreak = 0;
let quizMode = 'listen'; // 'listen' | 'meaning'

// Lead-Reading Playback State
const playbackState = {
    sentences: [], // [{ en, zh, start, end }]
    sentenceIndex: 0,
    isPlaying: false,
    mode: 'echo', // 'echo' | 'continuous'
    pauseMode: 'manual', // 'manual' | 'auto-3' | 'auto-5' | 'auto-8'
    speed: 0.85,
    isEchoWaiting: false,
    timerId: null,
    useOfficialAudio: true,
    passageMp3: ''
};

// ================= Voices Setup =================
function updateVoices() {
    if ('speechSynthesis' in window) {
        voicesList = window.speechSynthesis.getVoices();
    }
}
updateVoices();
if ('speechSynthesis' in window && window.speechSynthesis.onvoiceschanged !== undefined) {
    window.speechSynthesis.onvoiceschanged = updateVoices;
}

function getBestEnglishVoice() {
    if (voicesList.length === 0) updateVoices();
    const priorities = [
        v => /en-US/i.test(v.lang) && /Natural|Online|Aria|Jenny|Samantha|Google US English/i.test(v.name),
        v => /en-US/i.test(v.lang) && /Microsoft|Google|Apple|Alex|Zira/i.test(v.name),
        v => /^en-US$/i.test(v.lang),
        v => /^en[-_]/i.test(v.lang)
    ];
    for (const pred of priorities) {
        const found = voicesList.find(pred);
        if (found) return found;
    }
    return null;
}

function getBestChineseVoice() {
    if (voicesList.length === 0) updateVoices();
    const priorities = [
        v => /zh[-_]CN/i.test(v.lang) && /Natural|Online|Xiaoxiao|Yunxi|Xiaoyi|Tingting|Google 普通话/i.test(v.name),
        v => /zh[-_]CN/i.test(v.lang) && /Microsoft|Google|Apple|Huihui|Yaoyao/i.test(v.name),
        v => /^zh[-_]CN$/i.test(v.lang),
        v => /^zh|cmn/i.test(v.lang)
    ];
    for (const pred of priorities) {
        const found = voicesList.find(pred);
        if (found) return found;
    }
    return null;
}

// ================= Navigation & Fullscreen =================
navLearn.addEventListener('click', () => {
    stopPlayback();
    setActiveNav('learn');
    renderLessonList();
});

navCustom.addEventListener('click', () => {
    stopPlayback();
    setActiveNav('custom');
    renderCustomPracticeView();
});

navQuiz.addEventListener('click', () => {
    stopPlayback();
    setActiveNav('quiz');
    startQuiz(null, null);
});

function setActiveNav(tab) {
    [navLearn, navCustom, navQuiz].forEach(b => b.classList.remove('active'));
    if (tab === 'learn') navLearn.classList.add('active');
    else if (tab === 'custom') navCustom.classList.add('active');
    else if (tab === 'quiz') navQuiz.classList.add('active');
}

if (navFullscreen) {
    navFullscreen.addEventListener('click', () => {
        if (!document.fullscreenElement && !document.webkitFullscreenElement) {
            const el = document.documentElement;
            if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
            else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
        } else {
            if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
            else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        }
    });

    const updateFs = () => {
        const isFull = !!(document.fullscreenElement || document.webkitFullscreenElement);
        navFullscreen.innerHTML = isFull ? '🗗 Exit' : '⛶ Fullscreen';
        navFullscreen.classList.toggle('in-fullscreen', isFull);
    };
    document.addEventListener('fullscreenchange', updateFs);
    document.addEventListener('webkitfullscreenchange', updateFs);
}

// Keyboard shortcuts: Space advances in Echo wait, R replays current sentence
window.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (e.code === 'Space' && playbackState.isEchoWaiting) {
        e.preventDefault();
        onEchoNextSentence();
    } else if (e.code === 'KeyR' && playbackState.isPlaying) {
        e.preventDefault();
        replayCurrentSentence();
    }
});

// ================= Storage Helpers =================
const STORAGE_PREFIX = 'readit200_b1_';

function getCustomLessonText(lessonIndex) {
    return localStorage.getItem(STORAGE_PREFIX + 'custom_text_' + lessonIndex) || '';
}

function saveCustomLessonText(lessonIndex, text) {
    localStorage.setItem(STORAGE_PREFIX + 'custom_text_' + lessonIndex, text.trim());
}

function resetCustomLessonText(lessonIndex) {
    localStorage.removeItem(STORAGE_PREFIX + 'custom_text_' + lessonIndex);
}

function getLessonParagraphs(lessonIndex) {
    const custom = getCustomLessonText(lessonIndex);
    if (custom) {
        return {
            isCustom: true,
            paragraphs: splitRawEnglishIntoParagraphs(custom)
        };
    }
    return {
        isCustom: false,
        paragraphs: lessonData[lessonIndex].paragraphs
    };
}

function splitRawEnglishIntoParagraphs(rawText) {
    const lines = rawText.split(/\n+/).map(l => l.trim()).filter(Boolean);
    return lines.map(line => {
        // Split English sentences cleanly without breaking Mr., Ms., U.S., vs.
        const protectedText = line
            .replace(/\b(Mr|Ms|Mrs|Dr|St|vs)\./g, '$1__DOT__')
            .replace(/\bU\.S\./g, 'U__DOT__S__DOT__');
        const parts = protectedText.match(/[^.!?]+[.!?]+["”’']?|[^.!?]+$/g) || [protectedText];
        return parts
            .map(p => p.replace(/__DOT__/g, '.').trim())
            .filter(Boolean)
            .map(en => ({ en, zh: '', start: null, end: null }));
    });
}

function getFocusWords(lessonIndex) {
    try {
        const raw = localStorage.getItem(STORAGE_PREFIX + 'focus_' + lessonIndex);
        if (raw) {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) return arr.map(w => (w || '').trim().toLowerCase()).filter(Boolean);
        }
    } catch (e) {}
    return [];
}

function saveFocusWords(lessonIndex, words) {
    const unique = Array.from(new Set((words || []).map(w => (w || '').trim().toLowerCase()).filter(Boolean)));
    localStorage.setItem(STORAGE_PREFIX + 'focus_' + lessonIndex, JSON.stringify(unique));
}

function getTodayFocusWords(lessonIndex) {
    try {
        const raw = localStorage.getItem(STORAGE_PREFIX + 'today_focus_' + lessonIndex);
        if (raw) {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) {
                const all = getFocusWords(lessonIndex);
                return arr.map(w => (w || '').trim().toLowerCase()).filter(w => w && all.includes(w));
            }
        }
    } catch (e) {}
    return [];
}

function saveTodayFocusWords(lessonIndex, words) {
    const unique = Array.from(new Set((words || []).map(w => (w || '').trim().toLowerCase()).filter(Boolean)));
    localStorage.setItem(STORAGE_PREFIX + 'today_focus_' + lessonIndex, JSON.stringify(unique));
}

function addFocusWord(lessonIndex, word, isToday = true) {
    const clean = (word || '').trim().toLowerCase().replace(/^[^a-z]+|[^a-z-]+$/g, '');
    if (!clean) return;
    const all = getFocusWords(lessonIndex);
    if (!all.includes(clean)) {
        all.push(clean);
        saveFocusWords(lessonIndex, all);
    }
    if (isToday) {
        const today = getTodayFocusWords(lessonIndex);
        if (!today.includes(clean)) {
            today.push(clean);
            saveTodayFocusWords(lessonIndex, today);
        }
    }
}

function removeFocusWord(lessonIndex, word) {
    const clean = (word || '').trim().toLowerCase();
    saveFocusWords(lessonIndex, getFocusWords(lessonIndex).filter(w => w !== clean));
    saveTodayFocusWords(lessonIndex, getTodayFocusWords(lessonIndex).filter(w => w !== clean));
}

function toggleFocusWord(lessonIndex, word) {
    const clean = (word || '').trim().toLowerCase().replace(/^[^a-z]+|[^a-z-]+$/g, '');
    if (!clean) return;
    const all = getFocusWords(lessonIndex);
    const today = getTodayFocusWords(lessonIndex);
    if (!all.includes(clean)) addFocusWord(lessonIndex, clean, true);
    else if (!today.includes(clean)) {
        today.push(clean);
        saveTodayFocusWords(lessonIndex, today);
    } else {
        removeFocusWord(lessonIndex, clean);
    }
}

function toggleTodayFocusWord(lessonIndex, word) {
    const clean = (word || '').trim().toLowerCase();
    const today = getTodayFocusWords(lessonIndex);
    if (today.includes(clean)) saveTodayFocusWords(lessonIndex, today.filter(w => w !== clean));
    else {
        today.push(clean);
        saveTodayFocusWords(lessonIndex, today);
    }
}

function getHighlightColor() {
    return localStorage.getItem(STORAGE_PREFIX + 'hl_color') || 'yellow';
}

function setHighlightColor(color) {
    localStorage.setItem(STORAGE_PREFIX + 'hl_color', color);
    applyHighlightColorTheme();
}

function applyHighlightColorTheme() {
    const color = getHighlightColor();
    const appEl = document.getElementById('app') || document.body;
    appEl.classList.remove('theme-yellow', 'theme-pink', 'theme-green', 'theme-blue');
    appEl.classList.add('theme-' + color);
}

// ================= QR Code Sync Encoding / Decoding =================
function encodeSyncData(data) {
    const utf8 = new TextEncoder().encode(JSON.stringify(data));
    let bin = '';
    for (let i = 0; i < utf8.length; i++) bin += String.fromCharCode(utf8[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeSyncData(b64) {
    let base64 = b64.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) base64 += '=';
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
}

function checkUrlSync() {
    try {
        const params = new URLSearchParams(window.location.search);
        const syncParam = params.get('sync');
        if (!syncParam) return false;
        const data = decodeSyncData(syncParam);
        if (data && data.t === 'r200' && typeof data.l === 'number' && lessonData[data.l]) {
            const idx = data.l;
            if (Array.isArray(data.w)) saveFocusWords(idx, data.w);
            if (Array.isArray(data.tw)) saveTodayFocusWords(idx, data.tw);
            const cleanUrl = window.location.origin + window.location.pathname;
            window.history.replaceState({}, document.title, cleanUrl);
            alert(`🎉 Synced!\n\nImported focus words for ${lessonData[idx].title} (⭐ Today: ${data.tw?.length || 0} / Total: ${data.w?.length || 0}). Ready to read!`);
            currentLessonIndex = idx;
            renderLessonView(idx);
            return true;
        }
    } catch (e) {
        console.warn('Sync parse failed:', e);
    }
    return false;
}

// ================= Dual-Engine Speech & Audio Controller =================
function clearNativeMonitors() {
    if (nativeMonitorRaf) {
        cancelAnimationFrame(nativeMonitorRaf);
        nativeMonitorRaf = null;
    }
    if (nativeLoadFallbackTimer) {
        clearTimeout(nativeLoadFallbackTimer);
        nativeLoadFallbackTimer = null;
    }
}

function stopPlayback() {
    playToken++;
    clearNativeMonitors();
    try { nativeAudio.pause(); } catch (e) {}
    try { wordAudio.pause(); } catch (e) {}
    if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
    }
    playbackState.isPlaying = false;
    playbackState.isEchoWaiting = false;
    if (playbackState.timerId) {
        clearTimeout(playbackState.timerId);
        playbackState.timerId = null;
    }
    clearHighlight();
    clearZhHighlight();
    updateEchoBannerUI();
    const zhReadBtn = document.getElementById('btn-read-all-zh');
    if (zhReadBtn) zhReadBtn.classList.remove('active');
    if (playbackState.useOfficialAudio) {
        setAudioStatusNote('🎙️ Official Audio Ready · Tap any sentence', false);
    } else if (document.getElementById('audio-status-note')) {
        const isCustom = !!getCustomLessonText(currentLessonIndex);
        setAudioStatusNote(
            isCustom ? '✏️ Custom text (AI Voice)' : '🤖 AI US English Ready · Tap any sentence',
            isCustom
        );
    }
}

function clearZhHighlight() {
    document.querySelectorAll('.sentence-zh-inline.speaking-zh').forEach(el => {
        el.classList.remove('speaking-zh');
    });
}

function speakChinese(text, rate = 0.88, onEnd = null, tokenOverride = null) {
    if (!('speechSynthesis' in window)) {
        alert('Your browser does not support speech synthesis. Try Edge, Chrome, or Safari.');
        if (onEnd) onEnd();
        return;
    }
    const myToken = tokenOverride !== null ? tokenOverride : ++playToken;
    clearNativeMonitors();
    try { nativeAudio.pause(); } catch (e) {}
    try { wordAudio.pause(); } catch (e) {}
    window.speechSynthesis.cancel();

    if (!text || !text.trim()) {
        if (onEnd) onEnd();
        return;
    }

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'zh-CN';
    utter.rate = rate;
    const voice = getBestChineseVoice();
    if (voice) utter.voice = voice;

    let done = false;
    const finish = () => {
        if (done) return;
        done = true;
        if (myToken !== playToken) return;
        if (onEnd) onEnd();
    };

    utter.onend = finish;
    utter.onerror = finish;
    window.speechSynthesis.speak(utter);
}

function speakSentenceChinese(idx) {
    const sent = playbackState.sentences[idx];
    if (!sent || !sent.zh) return;

    // Ensure this sentence's Chinese translation bar is visible
    const zhBlock = document.querySelector(`.sentence-zh-inline[data-zh-index="${idx}"]`);
    const transBtn = document.querySelector(`.sent-trans-toggle[data-idx="${idx}"]`);
    if (zhBlock) zhBlock.classList.remove('hidden');
    if (transBtn) transBtn.classList.add('open');

    clearZhHighlight();
    if (zhBlock) {
        zhBlock.classList.add('speaking-zh');
        zhBlock.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    // Read Chinese without breaking Echo Waiting state so child can repeat right after hearing meaning
    speakChinese(sent.zh, 0.88, () => {
        if (zhBlock) zhBlock.classList.remove('speaking-zh');
    });
}

function startChineseStoryReading() {
    stopPlayback();
    // Show all translations so child can follow along visually while listening
    showAllChinese = true;
    const toggleBtn = document.getElementById('btn-toggle-zh');
    if (toggleBtn) {
        toggleBtn.classList.add('active');
        toggleBtn.innerHTML = '<span>🇨🇳 Hide All CN</span>';
    }
    document.querySelectorAll('.sentence-zh-inline').forEach(el => el.classList.remove('hidden'));
    document.querySelectorAll('.sent-trans-toggle').forEach(el => el.classList.add('open'));

    const zhReadBtn = document.getElementById('btn-read-all-zh');
    if (zhReadBtn) zhReadBtn.classList.add('active');

    const myToken = ++playToken;
    const sentences = playbackState.sentences;
    let idx = 0;

    setAudioStatusNote('🎧 Reading Chinese meaning...', false);

    const nextZh = () => {
        if (myToken !== playToken) return;
        while (idx < sentences.length && !sentences[idx].zh) idx++;
        if (idx >= sentences.length) {
            clearHighlight();
            clearZhHighlight();
            if (zhReadBtn) zhReadBtn.classList.remove('active');
            setAudioStatusNote('🎙️ Official Audio Ready · Tap any sentence', false);
            return;
        }
        const curIdx = idx++;
        highlightSentence(curIdx);
        clearZhHighlight();
        const zhBlock = document.querySelector(`.sentence-zh-inline[data-zh-index="${curIdx}"]`);
        if (zhBlock) {
            zhBlock.classList.add('speaking-zh');
            zhBlock.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        speakChinese(sentences[curIdx].zh, 0.9, () => {
            if (myToken !== playToken) return;
            playbackState.timerId = setTimeout(nextZh, 400);
        }, myToken);
    };

    nextZh();
}

function speakEnglish(text, rate = 0.85, onEnd = null, tokenOverride = null) {
    if (!('speechSynthesis' in window)) {
        if (onEnd) onEnd();
        return;
    }
    const myToken = tokenOverride !== null ? tokenOverride : ++playToken;
    window.speechSynthesis.cancel();
    if (!text || !text.trim()) {
        if (onEnd) onEnd();
        return;
    }

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'en-US';
    utter.rate = rate;
    const voice = getBestEnglishVoice();
    if (voice) utter.voice = voice;

    let done = false;
    const finish = () => {
        if (done) return;
        done = true;
        if (myToken !== playToken) return;
        if (onEnd) onEnd();
    };

    utter.onend = finish;
    utter.onerror = finish;
    window.speechSynthesis.speak(utter);
}

function setAudioStatusNote(msg, isFallback = false) {
    const el = document.getElementById('audio-status-note');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('fallback', isFallback);
}

function preloadUnitAudio(mp3Url) {
    if (!mp3Url) return;
    if (nativeAudio.dataset.loadedSrc !== mp3Url) {
        nativeAudio.pause();
        nativeAudio.src = mp3Url;
        nativeAudio.dataset.loadedSrc = mp3Url;
        try { nativeAudio.load(); } catch (e) {}
    }
}

function playSentenceNativeAudio(mp3Url, startSec, endSec, rate, onEnd, fallbackText) {
    const myToken = ++playToken;
    clearNativeMonitors();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();

    const fallbackToTTS = (reason) => {
        if (myToken !== playToken) return;
        clearNativeMonitors();
        try { nativeAudio.pause(); } catch (e) {}
        setAudioStatusNote(`🤖 ${reason} · Switched to AI Voice`, true);
        speakEnglish(fallbackText, rate, onEnd, myToken);
    };

    if (!mp3Url || startSec === null || endSec === null || endSec <= startSec) {
        fallbackToTTS('Custom text active');
        return;
    }

    preloadUnitAudio(mp3Url);

    let started = false;
    const startClip = () => {
        if (started || myToken !== playToken) return;
        started = true;
        clearNativeMonitors();

        try {
            nativeAudio.playbackRate = rate;
            nativeAudio.currentTime = startSec;
        } catch (e) {
            fallbackToTTS('Audio seek unavailable');
            return;
        }

        const playPromise = nativeAudio.play();
        if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {
                fallbackToTTS('Audio blocked by browser');
            });
        }

        setAudioStatusNote('🎙️ Playing official textbook audio', false);

        const tick = () => {
            if (myToken !== playToken) return;
            if (nativeAudio.currentTime >= endSec - 0.03 || nativeAudio.ended) {
                nativeAudio.pause();
                clearNativeMonitors();
                if (onEnd) onEnd();
                return;
            }
            nativeMonitorRaf = requestAnimationFrame(tick);
        };
        nativeMonitorRaf = requestAnimationFrame(tick);
    };

    // Timeout safety if offline / CDN unreachable
    nativeLoadFallbackTimer = setTimeout(() => {
        if (!started && myToken === playToken) {
            fallbackToTTS('Offline or slow network');
        }
    }, 4500);

    const onError = () => {
        nativeAudio.removeEventListener('error', onError);
        fallbackToTTS('Audio unavailable offline');
    };
    nativeAudio.addEventListener('error', onError, { once: true });

    if (nativeAudio.readyState >= 2) {
        startClip();
    } else {
        const onReady = () => {
            nativeAudio.removeEventListener('canplay', onReady);
            nativeAudio.removeEventListener('loadedmetadata', onReady);
            startClip();
        };
        nativeAudio.addEventListener('canplay', onReady, { once: true });
        nativeAudio.addEventListener('loadedmetadata', onReady, { once: true });
    }
}

function playWordAudio(word, mp3Url = '', slow = false) {
    try { wordAudio.pause(); } catch (e) {}
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();

    if (mp3Url) {
        wordAudio.src = mp3Url;
        wordAudio.playbackRate = slow ? 0.72 : 1.0;
        const p = wordAudio.play();
        if (p && typeof p.catch === 'function') {
            p.catch(() => speakEnglish(word, slow ? 0.68 : 0.9));
        }
        wordAudio.onerror = () => speakEnglish(word, slow ? 0.68 : 0.9);
    } else {
        speakEnglish(word, slow ? 0.68 : 0.9);
    }
}

function spellWordAloud(word) {
    const clean = word.trim();
    const letters = clean.replace(/[^a-zA-Z]/g, '').split('').join(', ');
    if (!letters) return;
    speakEnglish(`${letters}. ${clean}!`, 0.75);
}

// ================= Dictionary & Smart Lemmatizer =================
const IRREGULAR_LEMMAS = {
    'flew': 'fly', 'drew': 'draw', 'knew': 'know', 'felt': 'feel', 'sat': 'sit',
    'took': 'take', 'made': 'make', 'gave': 'give', 'saw': 'see', 'came': 'come',
    'went': 'go', 'became': 'become', 'began': 'begin', 'found': 'find', 'thought': 'think',
    'told': 'tell', 'said': 'say', 'chose': 'choose', 'understood': 'understand',
    'teeth': 'wisdom teeth', 'leaves': 'leaf', 'lives': 'life', 'children': 'child',
    'grandchildren': 'grandchild', 'mice': 'mouse', 'feet': 'foot', 'men': 'man', 'women': 'woman',
    'stir-fried': 'stir-fry', 'sewed': 'sew', 'caught': 'catch', 'brought': 'bring', 'left': 'leave'
};

function heuristicSyllables(word) {
    const w = word.toLowerCase();
    if (w.length <= 4) return word;
    const chunks = w.match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy](?=[^aeiouy]))?/gi);
    if (!chunks || chunks.length <= 1) return word;
    return chunks.join('·');
}

function lookupWordInfo(rawWord, unitIndex = currentLessonIndex) {
    const clean = (rawWord || '').trim().toLowerCase().replace(/^[^a-z]+|[^a-z'-]+$/g, '');
    const noPoss = clean.replace(/'s$/, '');
    const lesson = lessonData[unitIndex];

    const candidates = [noPoss];
    if (IRREGULAR_LEMMAS[noPoss]) candidates.push(IRREGULAR_LEMMAS[noPoss]);
    if (noPoss.endsWith('ies') && noPoss.length > 4) candidates.push(noPoss.slice(0, -3) + 'y');
    if (noPoss.endsWith('ied') && noPoss.length > 4) candidates.push(noPoss.slice(0, -3) + 'y');
    if (noPoss.endsWith('es') && noPoss.length > 3) {
        candidates.push(noPoss.slice(0, -2));
        candidates.push(noPoss.slice(0, -1));
    }
    if (noPoss.endsWith('s') && noPoss.length > 2) candidates.push(noPoss.slice(0, -1));
    if (noPoss.endsWith('ed') && noPoss.length > 3) {
        const stem = noPoss.slice(0, -2);
        candidates.push(stem);
        candidates.push(stem + 'e');
        if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
            candidates.push(stem.slice(0, -1));
        }
    }
    if (noPoss.endsWith('ing') && noPoss.length > 4) {
        const stem = noPoss.slice(0, -3);
        candidates.push(stem);
        candidates.push(stem + 'e');
        if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
            candidates.push(stem.slice(0, -1));
        }
    }
    if (noPoss.endsWith('er') && noPoss.length > 3) {
        candidates.push(noPoss.slice(0, -2));
        candidates.push(noPoss.slice(0, -1));
    }
    if (noPoss.endsWith('est') && noPoss.length > 4) {
        candidates.push(noPoss.slice(0, -3));
        candidates.push(noPoss.slice(0, -2));
    }

    // 1. Check current unit's Key Words first
    if (lesson && lesson.keywords) {
        for (const cand of candidates) {
            const kw = lesson.keywords.find(k => k.word.toLowerCase() === cand || k.word.toLowerCase().split(' ').includes(cand));
            if (kw) {
                return {
                    word: kw.word,
                    clickedWord: rawWord,
                    ipa: kw.ipa,
                    syllables: kw.syllables,
                    pos: kw.pos,
                    zh: kw.zh,
                    example: kw.example,
                    mp3: kw.mp3,
                    isKeyWord: true
                };
            }
        }
    }

    // 2. Check global vocabDict
    for (const cand of candidates) {
        if (vocabDict[cand]) {
            const v = vocabDict[cand];
            return {
                word: cand,
                clickedWord: rawWord,
                ipa: v.ipa || '',
                syllables: v.syllables || heuristicSyllables(cand),
                pos: v.pos || '',
                zh: v.zh || '',
                example: v.example || '',
                mp3: '',
                isKeyWord: false
            };
        }
    }

    // 3. Fallback (will optionally enhance online)
    return {
        word: noPoss || rawWord,
        clickedWord: rawWord,
        ipa: '',
        syllables: heuristicSyllables(noPoss || rawWord),
        pos: '',
        zh: '(Tap Listen or Spell to practice)',
        example: '',
        mp3: '',
        isKeyWord: false,
        needsOnlineLookup: true
    };
}

// ================= Home View: 16 Units by 8 Themes =================
function renderLessonList() {
    const themeMap = new Map();
    lessonData.forEach((lesson, index) => {
        const key = lesson.theme;
        if (!themeMap.has(key)) themeMap.set(key, []);
        themeMap.get(key).push({ lesson, index });
    });

    const themeNames = Array.from(themeMap.keys());
    const pillsHtml = themeNames.map((name, i) => {
        const shortLabel = name.split('·')[1]?.trim() || name;
        return `<button class="unit-nav-pill" onclick="document.getElementById('theme-sec-${i}')?.scrollIntoView({ behavior: 'smooth' })">${i + 1}. ${shortLabel}</button>`;
    }).join('');

    mainContent.innerHTML = `
        <div class="catalogue-top">
            <div>
                <h2 class="catalogue-title">📚 Read It! 200 · Book 1 (16 Units)</h2>
                <div class="catalogue-sub">✨ Official NE Build & Grow Audio · Synced sentence-by-sentence lead reading</div>
            </div>
            <div class="book-meta-badges">
                <span class="meta-pill">Lexile 660L–780L</span>
                <span class="meta-pill">160–180 Words</span>
                <span class="meta-pill">16 Units · 128 Key Words</span>
            </div>
        </div>
        <div class="unit-nav-bar">
            <span class="unit-nav-label">📑 Themes:</span>
            ${pillsHtml}
        </div>
        <div id="lesson-catalogue-container"></div>
    `;

    const container = document.getElementById('lesson-catalogue-container');
    let secIdx = 0;

    themeMap.forEach((items, themeTitle) => {
        const sec = document.createElement('div');
        sec.className = 'unit-section';
        sec.id = `theme-sec-${secIdx++}`;

        const header = document.createElement('div');
        header.className = 'unit-header';
        header.innerHTML = `<span class="unit-title-badge">${themeTitle}</span>`;
        sec.appendChild(header);

        const grid = document.createElement('div');
        grid.className = 'lesson-grid';

        items.forEach(({ lesson, index }) => {
            const card = document.createElement('div');
            card.className = 'lesson-card';
            const firstTwo = lesson.paragraphs.flat().slice(0, 2).map(s => s.en).join(' ');
            const kwChips = lesson.keywords.map(k => `<span class="word-chip">${k.word}</span>`).join('');

            card.innerHTML = `
                <div>
                    <div class="lesson-card-top">
                        <div>
                            <div class="lesson-card-title-row">
                                <div class="lesson-title-en">${lesson.title}</div>
                                <button type="button" class="card-title-speak-btn" title="Read English title">🔊</button>
                            </div>
                            <div class="lesson-title-zh">${lesson.titleZh}</div>
                        </div>
                        <span class="lesson-enter-tag">Tap to Open ➜</span>
                    </div>
                    <div class="lesson-skill-row" style="margin-top:0.55rem; margin-bottom:0.55rem;">
                        <span class="skill-pill">🎯 ${lesson.skill} · ${lesson.skillZh}</span>
                        <span class="page-pill">P.${lesson.page}</span>
                    </div>
                    <div class="lesson-preview-snippet">${firstTwo}</div>
                </div>
                <div>
                    <div style="font-size:0.78rem; color:var(--gray); margin-bottom:0.35rem; font-weight:700;">🔑 Key Words (${lesson.keywords.length}):</div>
                    <div class="preview-words">${kwChips}</div>
                </div>
            `;
            card.querySelector('.card-title-speak-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                stopPlayback();
                speakEnglish(lesson.title, playbackState.speed);
            });
            card.addEventListener('click', () => renderLessonView(index));
            grid.appendChild(card);
        });

        sec.appendChild(grid);
        container.appendChild(sec);
    });
}

// ================= Focus Words Bank =================
function renderFocusWordsBank(lessonIndex) {
    const container = document.getElementById('focus-words-chips-container');
    const todayEl = document.getElementById('today-words-count');
    const prevEl = document.getElementById('prev-words-count');
    if (!container) return;

    const allWords = getFocusWords(lessonIndex);
    const todayWords = getTodayFocusWords(lessonIndex);
    const prevWords = allWords.filter(w => !todayWords.includes(w));

    if (todayEl) todayEl.textContent = todayWords.length;
    if (prevEl) prevEl.textContent = prevWords.length;
    container.innerHTML = '';

    if (allWords.length === 0) {
        container.innerHTML = `
            <span style="font-size:0.86rem; color:#78909C;">
                No focus words yet. Tap [✏️ Mark Words] and tap words in the story, or
            </span>
            <button id="btn-quick-import-kw" class="action-btn-small" style="padding:0.25rem 0.7rem; font-size:0.83rem; background:#E0F5F2; color:#166A60; border-color:#80CBC4; font-weight:700;">
                ⚡ Import 8 Key Words
            </button>
        `;
        const importBtn = document.getElementById('btn-quick-import-kw');
        if (importBtn) {
            importBtn.onclick = () => {
                lessonData[lessonIndex].keywords.forEach(k => addFocusWord(lessonIndex, k.word, true));
                renderLessonView(lessonIndex);
            };
        }
        return;
    }

    const bar = document.createElement('div');
    bar.className = 'focus-chips-action-bar';
    bar.innerHTML = `
        <div style="font-size:0.8rem; color:#546E7A; display:flex; align-items:center; justify-content:space-between; gap:0.5rem; flex-wrap:wrap;">
            <span>💡 Tap <b>⭐/☆</b> to toggle Today/Earlier; tap a word for sound & meaning:</span>
            <div style="display:flex; gap:0.4rem;">
                <button id="btn-clear-today-focus" class="chip-mini-action-btn">🧹 Clear Today</button>
                <button id="btn-all-today-focus" class="chip-mini-action-btn">⭐ Mark All Today</button>
            </div>
        </div>
    `;
    container.appendChild(bar);

    bar.querySelector('#btn-clear-today-focus').onclick = () => {
        saveTodayFocusWords(lessonIndex, []);
        renderLessonView(lessonIndex);
    };
    bar.querySelector('#btn-all-today-focus').onclick = () => {
        saveTodayFocusWords(lessonIndex, allWords);
        renderLessonView(lessonIndex);
    };

    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex; flex-wrap:wrap; gap:0.45rem; margin-top:0.35rem;';

    [...todayWords, ...prevWords].forEach(word => {
        const isToday = todayWords.includes(word);
        const chip = document.createElement('span');
        chip.className = `focus-word-chip ${isToday ? 'is-today-chip' : 'is-prev-chip'}`;
        chip.innerHTML = `
            <span class="chip-today-toggle-btn" title="${isToday ? 'Move to Earlier' : 'Mark for Today'}">${isToday ? '⭐' : '☆'}</span>
            <span>${word}</span>
            <span class="chip-del-btn" title="Remove word">&times;</span>
        `;
        chip.addEventListener('click', (e) => {
            if (e.target.classList.contains('chip-del-btn')) {
                e.stopPropagation();
                removeFocusWord(lessonIndex, word);
                renderLessonView(lessonIndex);
            } else if (e.target.classList.contains('chip-today-toggle-btn')) {
                e.stopPropagation();
                toggleTodayFocusWord(lessonIndex, word);
                renderLessonView(lessonIndex);
            } else {
                openWordModal(word, lessonIndex);
            }
        });
        wrap.appendChild(chip);
    });
    container.appendChild(wrap);
}

// ================= Lesson Detail View =================
function renderLessonView(lessonIndex) {
    stopPlayback();
    currentLessonIndex = lessonIndex;
    const lesson = lessonData[lessonIndex];
    const { isCustom, paragraphs } = getLessonParagraphs(lessonIndex);
    const flatSentences = paragraphs.flat();

    playbackState.sentences = flatSentences;
    playbackState.sentenceIndex = 0;
    playbackState.passageMp3 = lesson.passageMp3;
    playbackState.useOfficialAudio = !isCustom && audioSourcePref === 'official';

    if (playbackState.useOfficialAudio) {
        preloadUnitAudio(lesson.passageMp3);
    }

    const prevUnitBtn = lessonIndex > 0 ? `<button class="action-btn-small" id="btn-prev-unit">◀ Prev Unit</button>` : '';
    const nextUnitBtn = lessonIndex < lessonData.length - 1 ? `<button class="action-btn-small" id="btn-next-unit">Next Unit ▶</button>` : '';

    mainContent.innerHTML = `
        <div class="lesson-detail-header">
            <div style="display:flex; gap:0.5rem; align-items:center; flex-wrap:wrap;">
                <button class="back-btn" id="back-list">⬅ All Units</button>
                ${prevUnitBtn}
                ${nextUnitBtn}
            </div>
            <div class="header-extra-actions">
                ${lesson.youtube ? `<a class="btn-link-pill" href="${lesson.youtube}" target="_blank" rel="noopener">🎬 Warm-up Video</a>` : ''}
                ${lesson.keywordsTrackMp3 ? `<button class="action-btn-small" id="btn-toggle-kw-audio" style="background:#E3F2FD; color:#1E6091; border-color:#90CAF9; font-weight:700;">🎧 Key Words Track</button>` : ''}
                <button class="action-btn-small" id="btn-open-edit-text">✏️ Edit Text</button>
                <button class="action-btn" id="start-lesson-quiz" style="background:var(--secondary); color:#FFF; padding:0.48rem 1.05rem; font-size:0.92rem;">📝 Unit Quiz</button>
            </div>
        </div>

        <!-- Collapsible Official Key Words Track Player -->
        <div class="kw-track-bar" id="kw-track-bar" style="display:none;">
            <span style="font-size:0.9rem; font-weight:700; color:var(--primary);">🎧 ${lesson.title} · Official Key Words Audio</span>
            <audio id="kw-track-audio" controls preload="none" src="${lesson.keywordsTrackMp3 || ''}"></audio>
            <button class="action-btn-small" id="btn-close-kw-audio">Hide</button>
        </div>

        <!-- Lead-Reading Controls -->
        <div class="player-toolbar">
            <div class="player-controls-row">
                <button class="control-btn control-btn-lead" id="btn-start-lead">
                    <span>🗣️ Lead Read (Echo)</span>
                </button>
                <button class="control-btn control-btn-play" id="btn-start-continuous">
                    <span>▶️ Read All</span>
                </button>
                <button class="control-btn control-btn-stop" id="btn-stop-reading">
                    <span>⏹️ Stop</span>
                </button>
                <button class="control-btn control-btn-pause" id="btn-replay-sentence" title="Replay sentence (Shortcut: R)">
                    <span>🔁 Replay</span>
                </button>
                <button class="control-btn control-btn-zh ${showAllChinese ? 'active' : ''}" id="btn-toggle-zh">
                    <span>🇨🇳 ${showAllChinese ? 'Hide All CN' : 'Show All CN'}</span>
                </button>
                <button class="control-btn control-btn-zh-read" id="btn-read-all-zh" title="Listen to the whole story in Chinese to understand the meaning first">
                    <span>🎧 Listen in Chinese</span>
                </button>
            </div>

            <div class="player-settings-row">
                <div class="setting-item">
                    <span>Audio:</span>
                    <select class="setting-select" id="select-audio-source">
                        <option value="official" ${audioSourcePref === 'official' ? 'selected' : ''}>🎙️ Official Audio (Best)</option>
                        <option value="tts" ${audioSourcePref === 'tts' ? 'selected' : ''}>🤖 AI US English Voice</option>
                    </select>
                </div>
                <div class="setting-item">
                    <span>Pause:</span>
                    <select class="setting-select" id="select-pause-mode">
                        <option value="manual" ${playbackState.pauseMode === 'manual' ? 'selected' : ''}>🔘 Wait for Tap (Recommended)</option>
                        <option value="auto-3" ${playbackState.pauseMode === 'auto-3' ? 'selected' : ''}>⏱️ Auto Pause 3s</option>
                        <option value="auto-5" ${playbackState.pauseMode === 'auto-5' ? 'selected' : ''}>⏱️ Auto Pause 5s</option>
                        <option value="auto-8" ${playbackState.pauseMode === 'auto-8' ? 'selected' : ''}>⏱️ Auto Pause 8s</option>
                    </select>
                </div>
                <div class="setting-item">
                    <span>Speed:</span>
                    <select class="setting-select" id="select-speed">
                        <option value="0.75" ${playbackState.speed === 0.75 ? 'selected' : ''}>🐢 Slow 0.75x (Echo)</option>
                        <option value="0.85" ${playbackState.speed === 0.85 ? 'selected' : ''}>Normal 0.85x</option>
                        <option value="1.0" ${playbackState.speed === 1.0 ? 'selected' : ''}>Original 1.0x</option>
                    </select>
                </div>
                <span class="audio-status-note ${isCustom ? 'fallback' : ''}" id="audio-status-note">
                    ${isCustom ? '✏️ Custom text (AI Voice)' : (audioSourcePref === 'official' ? '🎙️ Official Audio Ready · Tap any sentence' : '🤖 AI US English Ready · Tap any sentence')}
                </span>
            </div>
        </div>

        <!-- Echo Prompt Banner -->
        <div class="echo-banner" id="echo-banner" style="display: none;">
            <div class="echo-info">
                <span class="echo-icon">🎙️</span>
                <div>
                    <div class="echo-title">Your turn to read aloud!</div>
                    <div class="echo-subtitle">Read aloud, then tap the green button (or press Space)</div>
                </div>
            </div>
            <div class="echo-actions">
                <button class="btn-echo-zh" id="btn-banner-zh">🔊 Meaning (中文)</button>
                <button class="btn-echo-replay" id="btn-banner-replay">🔁 Listen Again</button>
                <button class="btn-echo-next" id="btn-banner-next">I finished reading · Next ➡</button>
            </div>
        </div>

        <!-- Tap Mode, Cloze & Focus Controls -->
        <div class="focus-control-bar">
            <div class="focus-control-group">
                <span style="font-size:0.86rem; font-weight:700; color:#37474F;">When tapping story:</span>
                <div class="cloze-switcher tap-mode-switcher" id="tap-mode-switcher">
                    <button class="cloze-btn ${currentTapMode === 'sentence' && !isMarkingFocusMode ? 'active' : ''}" data-tap="sentence" title="Tap anywhere on a sentence to read the whole sentence">🗣️ Tap Sentence</button>
                    <button class="cloze-btn ${currentTapMode === 'word' && !isMarkingFocusMode ? 'active' : ''}" data-tap="word" title="Tap any word to hear it and view meaning">🔍 Tap Word</button>
                </div>
                <div class="cloze-switcher" id="main-cloze-switcher" style="margin-left:4px;">
                    <button class="cloze-btn ${currentClozeMode === 'normal' ? 'active' : ''}" data-mode="normal">📖 Full Story</button>
                    <button class="cloze-btn ${currentClozeMode === 'hide-focus' ? 'active' : ''}" data-mode="hide-focus">🙈 Hide Focus Words</button>
                </div>
            </div>
            <div class="focus-control-group">
                <button class="btn-toggle-mark ${isMarkingFocusMode ? 'active' : ''}" id="btn-toggle-mark-mode">
                    ${isMarkingFocusMode ? '🎯 Marking Mode (Tap words)' : '✏️ Mark Words'}
                </button>
                <button class="action-btn-small" id="btn-open-sync" style="background:#FFF3E0; color:#E65100; border-color:#FFCC80; font-weight:700;">
                    📲 Sync Device
                </button>
            </div>
        </div>

        <!-- Focus Words Bank Card -->
        <div class="focus-words-bank-card">
            <div class="focus-words-header">
                <div class="focus-words-title">
                    <span>⭐ Focus Words</span>
                    <span class="focus-words-stats-pill">⭐ Today <b id="today-words-count">0</b> | 📜 Earlier <b id="prev-words-count">0</b></span>
                </div>
                <div style="display:flex; align-items:center; gap:0.6rem; flex-wrap:wrap;">
                    <div class="color-picker-group">
                        <span style="font-size:0.78rem; color:var(--gray); font-weight:700;">Color:</span>
                        <button class="color-dot-btn color-dot-yellow ${getHighlightColor() === 'yellow' ? 'active' : ''}" data-color="yellow" title="Sunny Yellow"></button>
                        <button class="color-dot-btn color-dot-pink ${getHighlightColor() === 'pink' ? 'active' : ''}" data-color="pink" title="Sakura Pink"></button>
                        <button class="color-dot-btn color-dot-green ${getHighlightColor() === 'green' ? 'active' : ''}" data-color="green" title="Apple Green"></button>
                        <button class="color-dot-btn color-dot-blue ${getHighlightColor() === 'blue' ? 'active' : ''}" data-color="blue" title="Sky Blue"></button>
                    </div>
                    <div class="focus-add-inline">
                        <input type="text" id="input-add-focus-word" class="focus-add-input" placeholder="Type English word..." maxlength="30">
                        <button id="btn-add-focus-input" class="btn-add-focus-word">➕ Add</button>
                    </div>
                </div>
            </div>
            <div id="focus-words-chips-container" style="display:flex; flex-wrap:wrap; align-items:center; gap:0.5rem;"></div>
        </div>

        ${isMarkingFocusMode ? `
        <div class="mark-mode-hint-banner">
            <span>💡 <b>Marking Mode On</b>: Tap any English word in the story to add or remove it from <b>Today's Focus</b>!</span>
            <button class="action-btn-small" id="btn-close-mark-mode" style="padding:0.25rem 0.7rem; font-size:0.82rem; background:#FFE0B2; border-color:#FFB74D; color:#E65100; font-weight:700;">Done</button>
        </div>` : ''}

        <!-- Reading Passage Container -->
        <div class="article-container">
            <div class="article-title-block">
                <div class="article-title-row">
                    <h2 id="article-title-en" class="article-title-clickable" title="Tap to hear English title">${lesson.title}</h2>
                    <button type="button" class="btn-title-speak-en" id="btn-speak-title-en" title="Read English title">🔊 Read Title</button>
                </div>
                <div class="article-title-zh-row">
                    <span class="article-title-zh" id="article-title-zh" title="Tap to hear Chinese title">${lesson.titleZh}</span>
                    <button type="button" class="btn-title-speak-zh" id="btn-speak-title-zh" title="Read Chinese title">🔊 中文</button>
                </div>
                <div class="article-meta-line">
                    <span class="skill-pill">🎯 Reading Skill: ${lesson.skill} (${lesson.skillZh})</span>
                    <span class="page-pill">Page ${lesson.page}</span>
                </div>
            </div>
            <div class="article-en-body ${isMarkingFocusMode ? 'marking-active' : (currentTapMode === 'word' ? 'word-lookup-active' : '')}" id="article-body"></div>
        </div>

        <!-- Official 8 Key Words Cards -->
        <div class="lesson-words-section">
            <div class="section-header-title">
                <span>🔑 Key Words (Tap for official audio, syllables & example)</span>
                <span style="font-size:0.9rem; color:var(--gray); font-family:'Nunito', sans-serif;">${lesson.keywords.length} words</span>
            </div>
            <div class="kw-grid" id="kw-grid"></div>
        </div>
    `;

    applyHighlightColorTheme();
    renderFocusWordsBank(lessonIndex);
    renderArticleBody(document.getElementById('article-body'), paragraphs, {
        lessonIndex,
        clozeMode: currentClozeMode,
        focusWords: getFocusWords(lessonIndex),
        todayWords: getTodayFocusWords(lessonIndex),
        keywords: lesson.keywords.map(k => k.word.toLowerCase())
    });

    // Render 8 Key Words Grid
    const kwGrid = document.getElementById('kw-grid');
    const allFocus = getFocusWords(lessonIndex);
    const todayFocus = getTodayFocusWords(lessonIndex);
    lesson.keywords.forEach(kw => {
        const card = document.createElement('div');
        const lw = kw.word.toLowerCase();
        const isToday = todayFocus.includes(lw);
        const isPrev = !isToday && allFocus.includes(lw);
        card.className = `kw-card ${isToday ? 'is-today-focus-card' : (isPrev ? 'is-prev-focus-card' : '')}`;
        const badge = isToday ? '<span class="today-focus-card-badge">⭐ Today\'s Focus</span>'
            : (isPrev ? '<span class="prev-focus-card-badge">✓ Earlier</span>' : '');
        card.innerHTML = `
            ${badge}
            <div class="kw-card-top">
                <span class="kw-card-word">${kw.word}</span>
                <span class="kw-card-speaker" title="Listen">🔊</span>
            </div>
            <div class="kw-card-ipa">${kw.pos} ${kw.ipa}</div>
            <div class="kw-card-syllables">🔤 ${kw.syllables}</div>
            <div class="kw-card-zh">${kw.zh}</div>
        `;
        card.addEventListener('click', () => openWordModal(kw.word, lessonIndex));
        kwGrid.appendChild(card);
    });

    // Bind Header & Nav Listeners
    document.getElementById('back-list').onclick = () => {
        stopPlayback();
        renderLessonList();
    };
    const prevBtn = document.getElementById('btn-prev-unit');
    if (prevBtn) prevBtn.onclick = () => renderLessonView(lessonIndex - 1);
    const nextBtn = document.getElementById('btn-next-unit');
    if (nextBtn) nextBtn.onclick = () => renderLessonView(lessonIndex + 1);

    const kwAudioToggle = document.getElementById('btn-toggle-kw-audio');
    if (kwAudioToggle) {
        kwAudioToggle.onclick = () => {
            const bar = document.getElementById('kw-track-bar');
            const isHidden = bar.style.display === 'none';
            bar.style.display = isHidden ? 'flex' : 'none';
            if (isHidden) {
                stopPlayback();
                const a = document.getElementById('kw-track-audio');
                if (a) a.play().catch(() => {});
            }
        };
    }
    const closeKwAudio = document.getElementById('btn-close-kw-audio');
    if (closeKwAudio) {
        closeKwAudio.onclick = () => {
            const a = document.getElementById('kw-track-audio');
            if (a) a.pause();
            document.getElementById('kw-track-bar').style.display = 'none';
        };
    }

    document.getElementById('start-lesson-quiz').onclick = () => {
        stopPlayback();
        setActiveNav('quiz');
        startQuiz(lesson.keywords, lessonIndex);
    };

    document.getElementById('btn-open-edit-text').onclick = () => {
        currentEditingLessonIndex = lessonIndex;
        const custom = getCustomLessonText(lessonIndex);
        editTextInput.value = custom || lesson.paragraphs.map(pa => pa.map(s => s.en).join(' ')).join('\n\n');
        editTextModal.classList.remove('hidden');
    };

    // Player Controls
    const speakTitleEn = () => {
        stopPlayback();
        speakEnglish(lesson.title, playbackState.speed);
    };
    const speakTitleZh = () => {
        speakChinese(lesson.titleZh, 0.88);
    };
    document.getElementById('article-title-en').onclick = speakTitleEn;
    document.getElementById('btn-speak-title-en').onclick = speakTitleEn;
    document.getElementById('article-title-zh').onclick = speakTitleZh;
    document.getElementById('btn-speak-title-zh').onclick = speakTitleZh;

    document.getElementById('btn-start-lead').onclick = () => startLeadReading('echo');
    document.getElementById('btn-start-continuous').onclick = () => startLeadReading('continuous');
    document.getElementById('btn-stop-reading').onclick = stopPlayback;
    document.getElementById('btn-replay-sentence').onclick = replayCurrentSentence;
    document.getElementById('btn-banner-next').onclick = onEchoNextSentence;
    document.getElementById('btn-banner-replay').onclick = replayCurrentSentence;
    const bannerZhBtn = document.getElementById('btn-banner-zh');
    if (bannerZhBtn) {
        bannerZhBtn.onclick = () => speakSentenceChinese(playbackState.sentenceIndex);
    }

    const readAllZhBtn = document.getElementById('btn-read-all-zh');
    if (readAllZhBtn) {
        readAllZhBtn.onclick = startChineseStoryReading;
    }

    document.getElementById('btn-toggle-zh').onclick = () => {
        showAllChinese = !showAllChinese;
        const btn = document.getElementById('btn-toggle-zh');
        btn.classList.toggle('active', showAllChinese);
        btn.innerHTML = `<span>🇨🇳 ${showAllChinese ? 'Hide All CN' : 'Show All CN'}</span>`;
        document.querySelectorAll('.sentence-zh-inline').forEach(el => {
            el.classList.toggle('hidden', !showAllChinese);
        });
        document.querySelectorAll('.sent-trans-toggle').forEach(el => {
            el.classList.toggle('open', showAllChinese);
        });
    };

    document.getElementById('select-audio-source').onchange = (e) => {
        audioSourcePref = e.target.value;
        localStorage.setItem('readit200_audio_source', audioSourcePref);
        playbackState.useOfficialAudio = !isCustom && audioSourcePref === 'official';
        if (playbackState.useOfficialAudio) {
            preloadUnitAudio(lesson.passageMp3);
            setAudioStatusNote('🎙️ Official Audio Ready · Tap any sentence', false);
        } else {
            setAudioStatusNote('🤖 Switched to AI US English Voice', false);
        }
    };

    document.getElementById('select-pause-mode').onchange = (e) => {
        playbackState.pauseMode = e.target.value;
    };

    document.getElementById('select-speed').onchange = (e) => {
        playbackState.speed = parseFloat(e.target.value);
    };

    // Tap mode switcher
    document.querySelectorAll('#tap-mode-switcher .cloze-btn').forEach(btn => {
        btn.onclick = () => {
            isMarkingFocusMode = false;
            currentTapMode = btn.dataset.tap;
            renderLessonView(lessonIndex);
        };
    });

    // Cloze mode switcher
    document.querySelectorAll('#main-cloze-switcher .cloze-btn').forEach(btn => {
        btn.onclick = () => {
            currentClozeMode = btn.dataset.mode;
            renderLessonView(lessonIndex);
        };
    });

    // Mark mode
    document.getElementById('btn-toggle-mark-mode').onclick = () => {
        isMarkingFocusMode = !isMarkingFocusMode;
        renderLessonView(lessonIndex);
    };
    const closeMarkBtn = document.getElementById('btn-close-mark-mode');
    if (closeMarkBtn) {
        closeMarkBtn.onclick = () => {
            isMarkingFocusMode = false;
            renderLessonView(lessonIndex);
        };
    }

    // Color dots
    document.querySelectorAll('.color-dot-btn').forEach(btn => {
        btn.onclick = () => {
            setHighlightColor(btn.dataset.color);
            renderLessonView(lessonIndex);
        };
    });

    // Inline add focus word
    const addInput = document.getElementById('input-add-focus-word');
    const addBtn = document.getElementById('btn-add-focus-input');
    const doAdd = () => {
        const v = addInput.value.trim();
        if (v) {
            addFocusWord(lessonIndex, v, true);
            addInput.value = '';
            renderLessonView(lessonIndex);
        }
    };
    if (addBtn) addBtn.onclick = doAdd;
    if (addInput) addInput.onkeydown = (e) => { if (e.key === 'Enter') doAdd(); };

    // QR Sync
    document.getElementById('btn-open-sync').onclick = () => openSyncModal(lessonIndex);
}

// ================= Article Rendering (Sentence Click + Word Click + Cloze) =================
function wordMatchesSet(tokenWord, wordList) {
    const clean = tokenWord.toLowerCase().replace(/^[^a-z]+|[^a-z'-]+$/g, '').replace(/'s$/, '');
    if (!clean) return null;
    for (const target of wordList) {
        if (clean === target) return target;
        // Match inflected forms of target (e.g. compare -> compared, allergy -> allergies, bury -> burying)
        if (target.length >= 4) {
            if (clean === target + 's' || clean === target + 'es' || clean === target + 'ed' || clean === target + 'd' || clean === target + 'ing') return target;
            if (target.endsWith('e') && (clean === target.slice(0, -1) + 'ing' || clean === target + 'd')) return target;
            if (target.endsWith('y') && (clean === target.slice(0, -1) + 'ies' || clean === target.slice(0, -1) + 'ied')) return target;
        }
        // Handle multi-word phrases component check carefully via regex in renderSentenceTokens
    }
    return null;
}

function renderSentenceHtml(sentenceText, opts) {
    const { focusWords = [], todayWords = [], keywords = [], clozeMode = 'normal' } = opts;
    // Targets to blank in cloze mode: focusWords if any, else unit's keywords
    const clozeTargets = focusWords.length > 0 ? focusWords : keywords;

    // Tokenize keeping whitespace & punctuation intact, while preserving hyphenated words like self-portraits / stir-fried / 50-star
    const tokens = sentenceText.match(/[A-Za-z]+(?:[-'’][A-Za-z]+)*|[^A-Za-z]+/g) || [sentenceText];

    return tokens.map(tok => {
        if (!/[A-Za-z]/.test(tok)) {
            return escapeHtml(tok);
        }
        const matchedFocus = wordMatchesSet(tok, focusWords);
        const matchedToday = wordMatchesSet(tok, todayWords);
        const matchedKw = wordMatchesSet(tok, keywords);
        const matchedCloze = clozeMode === 'hide-focus' ? wordMatchesSet(tok, clozeTargets) : null;

        if (matchedCloze) {
            return `<span class="masked-word-box" data-word="${escapeHtml(tok)}" data-base="${escapeHtml(matchedCloze)}" title="Tap to fill in the blank">[ ? ]</span>`;
        }

        const classes = ['en-word-span'];
        if (matchedKw) classes.push('is-keyword');
        if (matchedToday) classes.push('is-today-focus-word');
        else if (matchedFocus) classes.push('is-prev-focus-word');

        const tip = isMarkingFocusMode
            ? 'Tap to add/remove Today\'s Focus'
            : (currentTapMode === 'word' ? 'Tap to hear word & view meaning' : 'Tap to read from this sentence');

        return `<span class="${classes.join(' ')}" data-word="${escapeHtml(tok)}" title="${tip}">${escapeHtml(tok)}</span>`;
    }).join('');
}

function escapeHtml(str) {
    return (str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderArticleBody(container, paragraphs, opts = {}) {
    if (!container) return;
    container.innerHTML = '';
    const lessonIndex = opts.lessonIndex !== undefined ? opts.lessonIndex : currentLessonIndex;
    let sentGlobalIdx = 0;

    paragraphs.forEach(para => {
        const pElem = document.createElement('div');
        pElem.className = 'article-paragraph';

        para.forEach(sentObj => {
            const idx = sentGlobalIdx++;
            const sentSpan = document.createElement('span');
            sentSpan.className = 'article-sentence';
            sentSpan.dataset.sentenceIndex = idx;

            const zhToggleHtml = sentObj.zh
                ? `<span class="sent-trans-toggle ${showAllChinese ? 'open' : ''}" data-idx="${idx}" title="Show/Hide Chinese translation">CN</span>`
                : ' ';

            sentSpan.innerHTML =
                `<span class="sentence-play-tag" title="Tap to read from this sentence">▶</span>` +
                renderSentenceHtml(sentObj.en, opts) +
                zhToggleHtml;

            // Optional inline Chinese translation block right after sentence (with read-aloud button!)
            let zhBlock = null;
            if (sentObj.zh) {
                zhBlock = document.createElement('div');
                zhBlock.className = `sentence-zh-inline ${showAllChinese ? '' : 'hidden'}`;
                zhBlock.dataset.zhIndex = idx;
                zhBlock.title = 'Tap to hear Chinese meaning';
                zhBlock.innerHTML = `
                    <button type="button" class="btn-speak-zh-inline" title="Listen to Chinese meaning">🔊 中文</button>
                    <span class="sentence-zh-text">${escapeHtml(sentObj.zh)}</span>
                `;
                zhBlock.addEventListener('click', (e) => {
                    e.stopPropagation();
                    speakSentenceChinese(idx);
                });
            }

            // 1. Play badge ALWAYS plays this sentence immediately!
            const playBadge = sentSpan.querySelector('.sentence-play-tag');
            playBadge.addEventListener('click', (e) => {
                e.stopPropagation();
                playFromSentence(idx);
            });

            // 2. Per-sentence Chinese translation toggle
            const transBtn = sentSpan.querySelector('.sent-trans-toggle');
            if (transBtn && zhBlock) {
                transBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const willShow = zhBlock.classList.contains('hidden');
                    zhBlock.classList.toggle('hidden', !willShow);
                    transBtn.classList.toggle('open', willShow);
                });
            }

            // 3. Cloze blanks
            sentSpan.querySelectorAll('.masked-word-box').forEach(box => {
                box.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const actualWord = box.dataset.word;
                    const baseWord = box.dataset.base || actualWord;
                    openClozeQuizModal(actualWord, baseWord, lessonIndex, () => {
                        box.textContent = actualWord;
                        box.classList.add('revealed');
                    });
                });
            });

            // 4. Individual word spans
            sentSpan.querySelectorAll('.en-word-span').forEach(wSpan => {
                wSpan.addEventListener('click', (e) => {
                    if (isMarkingFocusMode) {
                        e.stopPropagation();
                        toggleFocusWord(lessonIndex, wSpan.dataset.word);
                        renderLessonView(lessonIndex);
                    } else if (currentTapMode === 'word') {
                        e.stopPropagation();
                        openWordModal(wSpan.dataset.word, lessonIndex);
                    }
                    // In default 'sentence' tap mode, clicking anywhere bubbles up to sentSpan -> reads the sentence!
                });
            });

            // 5. Clicking sentence starts lead-reading from this sentence!
            sentSpan.addEventListener('click', () => {
                if (isMarkingFocusMode) return;
                playFromSentence(idx);
            });

            pElem.appendChild(sentSpan);
            if (zhBlock) pElem.appendChild(zhBlock);
        });

        container.appendChild(pElem);
    });
}

// ================= Lead-Reading Engine =================
function playFromSentence(idx) {
    if (playbackState.timerId) {
        clearTimeout(playbackState.timerId);
        playbackState.timerId = null;
    }
    playbackState.isPlaying = true;
    playbackState.sentenceIndex = idx;
    playCurrentSentence();
}

function startLeadReading(mode = 'echo') {
    stopPlayback();
    playbackState.isPlaying = true;
    playbackState.mode = mode;
    playbackState.sentenceIndex = 0;
    playCurrentSentence();
}

function playCurrentSentence() {
    if (!playbackState.isPlaying) return;
    if (playbackState.sentenceIndex >= playbackState.sentences.length) {
        stopPlayback();
        speakEnglish('Great job! You finished reading the whole passage!', 0.95);
        alert('🎉 Awesome job! You finished reading the whole passage!');
        return;
    }

    const idx = playbackState.sentenceIndex;
    const sent = playbackState.sentences[idx];
    highlightSentence(idx);
    playbackState.isEchoWaiting = false;
    updateEchoBannerUI();

    const onSentenceDone = () => {
        if (!playbackState.isPlaying) return;
        if (playbackState.mode === 'echo') {
            playbackState.isEchoWaiting = true;
            updateEchoBannerUI();
            if (playbackState.pauseMode.startsWith('auto-')) {
                const secs = parseInt(playbackState.pauseMode.replace('auto-', ''), 10) || 5;
                playbackState.timerId = setTimeout(() => {
                    onEchoNextSentence();
                }, secs * 1000);
            }
        } else {
            playbackState.timerId = setTimeout(() => {
                playbackState.sentenceIndex++;
                playCurrentSentence();
            }, 550);
        }
    };

    if (playbackState.useOfficialAudio && playbackState.passageMp3 && sent.start !== null && sent.end !== null) {
        playSentenceNativeAudio(
            playbackState.passageMp3,
            sent.start,
            sent.end,
            playbackState.speed,
            onSentenceDone,
            sent.en
        );
    } else {
        speakEnglish(sent.en, playbackState.speed, onSentenceDone);
    }
}

function onEchoNextSentence() {
    if (playbackState.timerId) {
        clearTimeout(playbackState.timerId);
        playbackState.timerId = null;
    }
    playbackState.isEchoWaiting = false;
    updateEchoBannerUI();
    playbackState.sentenceIndex++;
    playCurrentSentence();
}

function replayCurrentSentence() {
    if (playbackState.timerId) {
        clearTimeout(playbackState.timerId);
        playbackState.timerId = null;
    }
    playbackState.isPlaying = true;
    playbackState.isEchoWaiting = false;
    updateEchoBannerUI();
    playCurrentSentence();
}

function highlightSentence(idx) {
    clearHighlight();
    const target = document.querySelector(`.article-sentence[data-sentence-index="${idx}"]`);
    if (target) {
        target.classList.add('active-sentence');
        target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function clearHighlight() {
    document.querySelectorAll('.article-sentence.active-sentence').forEach(el => {
        el.classList.remove('active-sentence');
    });
}

function updateEchoBannerUI() {
    const banner = document.getElementById('echo-banner');
    if (!banner) return;
    banner.style.display = (playbackState.isPlaying && playbackState.isEchoWaiting) ? 'flex' : 'none';
}

// ================= Word Phonics & Meaning Modal =================
function openWordModal(rawWord, unitIndex = currentLessonIndex) {
    const info = lookupWordInfo(rawWord, unitIndex);
    wordModal.classList.remove('hidden');

    document.getElementById('modal-word-text').textContent = info.word;
    document.getElementById('modal-word-pos').textContent = info.pos || 'word';
    document.getElementById('modal-word-ipa').textContent = info.ipa || '';
    document.getElementById('modal-word-syllables').textContent = info.syllables.replace(/·/g, ' · ');
    document.getElementById('modal-word-zh').textContent = info.zh;
    document.getElementById('modal-word-extra').textContent = '';

    const kwBadge = document.getElementById('modal-word-kw-badge');
    kwBadge.classList.toggle('hidden', !info.isKeyWord);

    const exBox = document.getElementById('modal-word-example-box');
    const exEl = document.getElementById('modal-word-example');
    if (info.example) {
        exBox.classList.remove('hidden');
        exEl.textContent = info.example;
        exBox.onclick = () => speakEnglish(info.example, 0.85);
    } else {
        exBox.classList.add('hidden');
    }

    // Audio buttons
    document.getElementById('btn-word-audio').onclick = () => playWordAudio(info.word, info.mp3, false);
    document.getElementById('btn-word-slow').onclick = () => playWordAudio(info.word, info.mp3, true);
    document.getElementById('btn-word-spell').onclick = () => spellWordAloud(info.word);
    const speakWordZh = () => {
        if (info.zh && !info.zh.startsWith('(Tap Listen') && !info.zh.startsWith('（点击')) {
            speakChinese(info.zh.replace(/；/g, '，'), 0.88);
        }
    };
    const btnWordZh = document.getElementById('btn-word-zh-audio');
    const meaningBox = document.getElementById('modal-word-meaning-box');
    if (btnWordZh) {
        btnWordZh.style.display = (info.zh && !info.zh.startsWith('(Tap Listen') && !info.zh.startsWith('（点击')) ? 'inline-flex' : 'none';
        btnWordZh.onclick = (e) => {
            e.stopPropagation();
            speakWordZh();
        };
    }
    if (meaningBox) meaningBox.onclick = speakWordZh;

    // Focus toggle button
    const btnFocus = document.getElementById('btn-word-focus');
    const refreshFocusBtn = () => {
        const isToday = getTodayFocusWords(unitIndex).includes(info.word.toLowerCase());
        btnFocus.textContent = isToday ? '✅ In Today\'s Focus' : '⭐ Add to Today\'s Focus';
    };
    refreshFocusBtn();
    btnFocus.onclick = () => {
        toggleFocusWord(unitIndex, info.word);
        refreshFocusBtn();
        if (document.getElementById('article-body')) {
            renderFocusWordsBank(unitIndex);
        }
    };

    // Immediately pronounce on open!
    playWordAudio(info.word, info.mp3, false);

    // Optional live English dictionary + Chinese translation lookup for custom Free Practice words
    if (info.needsOnlineLookup && /^[a-z]+$/i.test(info.word)) {
        const expectedWord = info.word;
        fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(info.word)}`)
            .then(r => r.ok ? r.json() : null)
            .then(json => {
                if (document.getElementById('modal-word-text').textContent !== expectedWord) return;
                if (!Array.isArray(json) || !json[0]) return;
                const entry = json[0];
                const phonetic = entry.phonetic || (entry.phonetics || []).find(p => p.text)?.text || '';
                const meaning = entry.meanings?.[0];
                const def = meaning?.definitions?.[0]?.definition || '';
                if (phonetic) document.getElementById('modal-word-ipa').textContent = phonetic;
                if (meaning?.partOfSpeech) document.getElementById('modal-word-pos').textContent = meaning.partOfSpeech;
                if (def) document.getElementById('modal-word-extra').textContent = `EN: ${def}`;
            })
            .catch(() => {});

        fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(info.word)}&langpair=en|zh-CN`)
            .then(r => r.ok ? r.json() : null)
            .then(data => {
                if (document.getElementById('modal-word-text').textContent !== expectedWord) return;
                const translated = (data?.responseData?.translatedText || '').trim();
                if (translated && /[\u4e00-\u9fff]/.test(translated)) {
                    info.zh = translated;
                    document.getElementById('modal-word-zh').textContent = translated;
                    if (btnWordZh) btnWordZh.style.display = 'inline-flex';
                }
            })
            .catch(() => {});
    }
}

closeWordModalBtn.onclick = () => wordModal.classList.add('hidden');

// ================= Edit Text Modal =================
closeEditModalBtn.onclick = () => editTextModal.classList.add('hidden');
btnCancelEdit.onclick = () => editTextModal.classList.add('hidden');
btnResetText.onclick = () => {
    if (confirm('Reset this unit to the original textbook story and official audio timing?')) {
        resetCustomLessonText(currentEditingLessonIndex);
        editTextModal.classList.add('hidden');
        renderLessonView(currentEditingLessonIndex);
    }
};
btnSaveText.onclick = () => {
    const val = editTextInput.value.trim();
    if (val) {
        saveCustomLessonText(currentEditingLessonIndex, val);
        editTextModal.classList.add('hidden');
        renderLessonView(currentEditingLessonIndex);
    }
};

// ================= Cloze Quiz Modal =================
function openClozeQuizModal(actualWord, baseWord, lessonIndex, onRevealed) {
    clozeQuizModal.classList.remove('hidden');
    const info = lookupWordInfo(baseWord, lessonIndex);
    clozeQuizHint.textContent = info.zh || `First letter hint: ${actualWord[0].toUpperCase()}...`;

    btnClozeListen.onclick = () => playWordAudio(actualWord, info.mp3, false);
    playWordAudio(actualWord, info.mp3, false);

    // Build 3 distractors from current unit keywords + book keywords
    const pool = new Set();
    const lesson = lessonData[lessonIndex];
    lesson.keywords.forEach(k => {
        if (k.word.toLowerCase() !== actualWord.toLowerCase() && k.word.toLowerCase() !== baseWord.toLowerCase()) {
            pool.add(k.word);
        }
    });
    const allKw = lessonData.flatMap(u => u.keywords.map(k => k.word));
    while (pool.size < 6) {
        const rand = allKw[Math.floor(Math.random() * allKw.length)];
        if (rand.toLowerCase() !== actualWord.toLowerCase()) pool.add(rand);
    }
    const distractors = Array.from(pool).sort(() => Math.random() - 0.5).slice(0, 3);
    const options = [actualWord, ...distractors].sort(() => Math.random() - 0.5);

    clozeQuizOptions.innerHTML = options.map(o => `<button class="cloze-quiz-opt" data-val="${escapeHtml(o)}">${escapeHtml(o)}</button>`).join('');
    const btns = clozeQuizOptions.querySelectorAll('.cloze-quiz-opt');
    btns.forEach(btn => {
        btn.onclick = () => {
            btns.forEach(b => b.disabled = true);
            if (btn.dataset.val === actualWord) {
                btn.classList.add('correct');
                speakEnglish('Great job! ' + actualWord, 0.9);
                if (onRevealed) onRevealed();
                setTimeout(() => clozeQuizModal.classList.add('hidden'), 1000);
            } else {
                btn.classList.add('wrong');
                btns.forEach(b => { if (b.dataset.val === actualWord) b.classList.add('correct'); });
                speakEnglish('The answer is ' + actualWord, 0.9);
                if (onRevealed) onRevealed();
                setTimeout(() => clozeQuizModal.classList.add('hidden'), 1500);
            }
        };
    });

    btnClozeReveal.onclick = () => {
        btns.forEach(b => {
            b.disabled = true;
            if (b.dataset.val === actualWord) b.classList.add('correct');
        });
        playWordAudio(actualWord, info.mp3, false);
        if (onRevealed) onRevealed();
        setTimeout(() => clozeQuizModal.classList.add('hidden'), 1000);
    };
}
closeClozeQuizBtn.onclick = () => clozeQuizModal.classList.add('hidden');

// ================= QR Code Sync Modal =================
function openSyncModal(lessonIndex) {
    syncModal.classList.remove('hidden');
    const words = getFocusWords(lessonIndex);
    const todayWords = getTodayFocusWords(lessonIndex);
    const lesson = lessonData[lessonIndex];

    syncSummaryBadge.textContent = `${lesson.title} · ⭐ Today: ${todayWords.length} | 📜 Earlier: ${words.length - todayWords.length}`;

    const payload = { t: 'r200', v: 1, l: lessonIndex, w: words, tw: todayWords };
    const encoded = encodeSyncData(payload);
    const baseUrl = window.location.origin === 'null'
        ? window.location.href.split('?')[0]
        : (window.location.origin + window.location.pathname);
    const syncUrl = `${baseUrl}?sync=${encoded}`;

    syncQrcodeContainer.innerHTML = '';
    if (window.QRCode) {
        try {
            new QRCode(syncQrcodeContainer, {
                text: syncUrl,
                width: 196,
                height: 196,
                colorDark: '#1E6091',
                colorLight: '#FFFFFF',
                correctLevel: QRCode.CorrectLevel.M
            });
        } catch (e) {
            syncQrcodeContainer.innerHTML = '<span style="font-size:0.85rem; color:var(--gray);">QR generation failed. Please copy the link below.</span>';
        }
    }

    btnCopySyncLink.onclick = () => {
        if (navigator.clipboard) {
            navigator.clipboard.writeText(syncUrl).then(() => {
                btnCopySyncLink.textContent = '✅ Link Copied!';
                setTimeout(() => btnCopySyncLink.textContent = '📋 Copy Sync Link', 1800);
            });
        } else {
            prompt('Copy sync link below:', syncUrl);
        }
    };
}
closeSyncModalBtn.onclick = () => syncModal.classList.add('hidden');
btnCloseSync.onclick = () => syncModal.classList.add('hidden');

// Close modals on backdrop click
window.addEventListener('click', (e) => {
    if (e.target === wordModal) wordModal.classList.add('hidden');
    if (e.target === editTextModal) editTextModal.classList.add('hidden');
    if (e.target === syncModal) syncModal.classList.add('hidden');
    if (e.target === clozeQuizModal) clozeQuizModal.classList.add('hidden');
});

// ================= Free Practice & Voice Reading Tab =================
function renderCustomPracticeView() {
    mainContent.innerHTML = `
        <div class="custom-practice-container">
            <h2 style="font-family:'ZCOOL KuaiLe', sans-serif; color:var(--primary); font-size:1.55rem; margin-bottom:0.45rem;">✍️ Free Practice & Read Aloud</h2>
            <p style="color:var(--gray); font-size:0.94rem; margin-bottom:1.1rem;">
                Paste or type any English story or homework sentences, or use your microphone to speak English. It will split sentences for tap-to-read and echo practice.
            </p>

            <textarea id="custom-text-input" class="custom-textarea" placeholder="Paste or type any English sentences here (e.g. Zero is a tricky number. Honeybees can count!)..."></textarea>

            <div class="custom-actions-row">
                <button class="voice-mic-btn" id="btn-voice-input">
                    <span id="mic-icon">🎤</span>
                    <span id="mic-label">Voice Input (EN)</span>
                </button>
                <button class="control-btn control-btn-lead" id="btn-analyze-custom">🚀 Build Reading Passage</button>
                <button class="action-btn-small" id="btn-clear-custom">🧹 Clear</button>
            </div>

            <div class="quick-sample-tags">
                <span>Quick Samples:</span>
                <span class="sample-tag" data-val="Zero is a tricky number. For a long time, even humans had trouble with it. Amazingly, honeybees seem to understand the idea of zero.">Unit 1 Sample</span>
                <span class="sample-tag" data-val="Exercise is a great way to stay healthy. Aerobic exercise is long and steady. It makes your heart stronger and boosts your immune system.">Unit 7 Sample</span>
                <span class="sample-tag" data-val="Who designed the current U.S. flag? Surprisingly, it was a high school student! And he finally got his A!">Unit 16 Sample</span>
            </div>

            <div id="custom-result-area" style="display:none; margin-top:1.8rem;">
                <div class="player-toolbar">
                    <div class="player-controls-row">
                        <button class="control-btn control-btn-lead" id="custom-btn-lead">🗣️ Lead Read (Echo)</button>
                        <button class="control-btn control-btn-play" id="custom-btn-play">▶️ Read All</button>
                        <button class="control-btn control-btn-stop" id="custom-btn-stop">⏹️ Stop</button>
                    </div>
                </div>

                <div class="echo-banner" id="echo-banner" style="display:none;">
                    <div class="echo-info">
                        <span class="echo-icon">🎙️</span>
                        <div>
                            <div class="echo-title">Your turn to read aloud!</div>
                            <div class="echo-subtitle">Read aloud, then tap the green button (or press Space)</div>
                        </div>
                    </div>
                    <div class="echo-actions">
                        <button class="btn-echo-replay" id="btn-banner-replay">🔁 Replay</button>
                        <button class="btn-echo-next" id="btn-banner-next">I finished reading · Next ➡</button>
                    </div>
                </div>

                <div class="article-container">
                    <div class="article-title-block">
                        <h2>Custom Reading Practice</h2>
                        <div class="article-title-zh">Tap any sentence to hear and practice</div>
                    </div>
                    <div class="article-en-body" id="custom-article-body"></div>
                </div>
            </div>
        </div>
    `;

    const inputArea = document.getElementById('custom-text-input');
    const voiceBtn = document.getElementById('btn-voice-input');
    const micLabel = document.getElementById('mic-label');
    const micIcon = document.getElementById('mic-icon');

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    let recognition = null;
    let isListening = false;
    if (SpeechRecognition) {
        try {
            recognition = new SpeechRecognition();
            recognition.lang = 'en-US';
            recognition.continuous = false;
            recognition.interimResults = false;
            recognition.onstart = () => {
                isListening = true;
                voiceBtn.classList.add('listening');
                micLabel.textContent = 'Listening...';
                micIcon.textContent = '🔴';
            };
            recognition.onresult = (event) => {
                const text = event.results?.[0]?.[0]?.transcript || '';
                if (text) {
                    inputArea.value = (inputArea.value + ' ' + text).trim();
                    triggerCustom();
                }
            };
            recognition.onend = () => {
                isListening = false;
                voiceBtn.classList.remove('listening');
                micLabel.textContent = 'Voice Input (EN)';
                micIcon.textContent = '🎤';
            };
            recognition.onerror = () => {
                isListening = false;
                voiceBtn.classList.remove('listening');
                micLabel.textContent = 'Voice Input (EN)';
                micIcon.textContent = '🎤';
            };
        } catch (e) {}
    }

    voiceBtn.onclick = () => {
        if (!recognition) {
            alert('Speech recognition is not supported in this browser. Tap the text box and use your keyboard dictation mic instead!');
            return;
        }
        if (isListening) recognition.abort();
        else recognition.start();
    };

    document.querySelectorAll('.sample-tag').forEach(tag => {
        tag.onclick = () => {
            inputArea.value = tag.dataset.val;
            triggerCustom();
        };
    });

    document.getElementById('btn-clear-custom').onclick = () => {
        inputArea.value = '';
        stopPlayback();
        document.getElementById('custom-result-area').style.display = 'none';
    };

    document.getElementById('btn-analyze-custom').onclick = triggerCustom;

    function triggerCustom() {
        const text = inputArea.value.trim();
        if (!text) return;
        stopPlayback();
        const paragraphs = splitRawEnglishIntoParagraphs(text);
        playbackState.sentences = paragraphs.flat();
        playbackState.sentenceIndex = 0;
        playbackState.useOfficialAudio = false;
        playbackState.passageMp3 = '';

        const resultArea = document.getElementById('custom-result-area');
        resultArea.style.display = 'block';
        renderArticleBody(document.getElementById('custom-article-body'), paragraphs, {
            lessonIndex: 0,
            clozeMode: 'normal',
            focusWords: [],
            todayWords: [],
            keywords: []
        });

        document.getElementById('custom-btn-lead').onclick = () => startLeadReading('echo');
        document.getElementById('custom-btn-play').onclick = () => startLeadReading('continuous');
        document.getElementById('custom-btn-stop').onclick = stopPlayback;
        document.getElementById('btn-banner-next').onclick = onEchoNextSentence;
        document.getElementById('btn-banner-replay').onclick = replayCurrentSentence;
        resultArea.scrollIntoView({ behavior: 'smooth' });
    }
}

// ================= Quiz Mode (Listening & Meaning) =================
function startQuiz(scopeKeywords = null, returnLessonIndex = null) {
    stopPlayback();
    const allKw = lessonData.flatMap(u => u.keywords);
    const pool = (scopeKeywords && scopeKeywords.length >= 4) ? scopeKeywords : allKw;
    const target = pool[Math.floor(Math.random() * pool.length)];

    const distractors = [];
    const seen = new Set([target.word.toLowerCase()]);
    const source = pool.length >= 8 ? pool : allKw;
    let attempts = 0;
    while (distractors.length < 3 && attempts < 80) {
        const cand = source[Math.floor(Math.random() * source.length)];
        if (!seen.has(cand.word.toLowerCase())) {
            seen.add(cand.word.toLowerCase());
            distractors.push(cand);
        }
        attempts++;
    }
    const options = [target, ...distractors].sort(() => Math.random() - 0.5);

    const scopeLabel = returnLessonIndex !== null ? lessonData[returnLessonIndex].title : 'All 128 Key Words (Book 1)';

    mainContent.innerHTML = `
        <div class="quiz-container">
            <div class="quiz-top-bar">
                <button class="back-btn" id="exit-quiz">⬅ ${returnLessonIndex !== null ? 'Back to Unit' : 'All Units'}</button>
                <div class="cloze-switcher">
                    <button class="cloze-btn ${quizMode === 'listen' ? 'active' : ''}" id="qmode-listen">🎧 Listen & Choose</button>
                    <button class="cloze-btn ${quizMode === 'meaning' ? 'active' : ''}" id="qmode-meaning">🔤 Word to Meaning</button>
                </div>
                <span class="quiz-streak-pill">🔥 Streak: ${quizStreak}</span>
            </div>

            <div style="font-size:0.88rem; color:var(--gray); font-weight:600;">Quiz Scope: ${scopeLabel}</div>

            <div class="quiz-question-box">
                ${quizMode === 'listen' ? `
                    <button class="quiz-listen-btn" id="btn-quiz-play">🔊 Tap to Listen</button>
                    <div class="quiz-question-sub">Listen carefully and choose the matching word and Chinese meaning!</div>
                ` : `
                    <div class="quiz-question-word">${target.word}</div>
                    <div class="quiz-question-sub">${target.pos} ${target.ipa} · ${target.syllables}</div>
                    <button class="action-btn-small" id="btn-quiz-play" style="margin-top:0.6rem;">🔊 Listen</button>
                `}
            </div>

            <div class="quiz-options" id="quiz-options">
                ${options.map(opt => `
                    <button class="quiz-option" data-word="${escapeHtml(opt.word)}">
                        ${quizMode === 'listen'
                            ? `<div style="font-size:1.25rem; color:var(--primary);">${escapeHtml(opt.word)}</div><div style="font-size:0.86rem; color:var(--gray); margin-top:2px;">${escapeHtml(opt.zh)}</div>`
                            : `${escapeHtml(opt.zh)}`
                        }
                    </button>
                `).join('')}
            </div>

            <div id="quiz-feedback"></div>
            <button class="btn-next" id="btn-next" style="display:none;">Next ➡</button>
        </div>
    `;

    // Play target word automatically!
    playWordAudio(target.word, target.mp3, false);

    document.getElementById('btn-quiz-play').onclick = () => playWordAudio(target.word, target.mp3, false);
    document.getElementById('qmode-listen').onclick = () => { quizMode = 'listen'; startQuiz(scopeKeywords, returnLessonIndex); };
    document.getElementById('qmode-meaning').onclick = () => { quizMode = 'meaning'; startQuiz(scopeKeywords, returnLessonIndex); };

    document.getElementById('exit-quiz').onclick = () => {
        setActiveNav('learn');
        if (returnLessonIndex !== null) renderLessonView(returnLessonIndex);
        else renderLessonList();
    };

    const optBtns = document.querySelectorAll('.quiz-option');
    const feedback = document.getElementById('quiz-feedback');
    const nextBtn = document.getElementById('btn-next');

    optBtns.forEach(btn => {
        btn.onclick = () => {
            optBtns.forEach(b => b.disabled = true);
            if (btn.dataset.word === target.word) {
                btn.classList.add('correct');
                quizStreak++;
                feedback.textContent = `🎉 Correct! ${target.word} — ${target.zh}`;
                feedback.style.color = '#2A9D8F';
                speakEnglish('Awesome! ' + target.word, 0.92);
            } else {
                btn.classList.add('wrong');
                quizStreak = 0;
                optBtns.forEach(b => { if (b.dataset.word === target.word) b.classList.add('correct'); });
                feedback.textContent = `💡 Answer: ${target.word} (${target.zh})`;
                feedback.style.color = '#E53935';
                playWordAudio(target.word, target.mp3, false);
            }
            nextBtn.style.display = 'inline-block';
        };
    });

    nextBtn.onclick = () => startQuiz(scopeKeywords, returnLessonIndex);
}

// ================= Initialize App =================
applyHighlightColorTheme();
if (!checkUrlSync()) {
    renderLessonList();
}
