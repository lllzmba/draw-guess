/* =========================================================
   你画我猜 · 同屏 + 在线联机
   ========================================================= */
(function () {
  'use strict';

  const D = window.DGData;
  const STORAGE_KEY = 'draw-guess:v1';
  const ONLINE_TOKEN_KEY = 'draw-guess:online-token';
  const ONLINE_NAME_KEY = 'draw-guess:online-name';
  const MAX_PLAYERS = 8;
  const MIN_PLAYERS = 2;
  const MAX_BANK = 100;
  const MIN_BANK = 6;
  const COLORS = [
    { hex: '#20312A', name: '墨黑' },
    { hex: '#D95135', name: '珊瑚红' },
    { hex: '#C42B2B', name: '正红' },
    { hex: '#E58A2B', name: '橙色' },
    { hex: '#D69A22', name: '姜黄' },
    { hex: '#E3C84B', name: '柠檬黄' },
    { hex: '#7C8C3B', name: '橄榄绿' },
    { hex: '#2D7158', name: '松针绿' },
    { hex: '#67A97E', name: '薄荷绿' },
    { hex: '#79B6D9', name: '天蓝' },
    { hex: '#3E7CB8', name: '湖水蓝' },
    { hex: '#2F4A8A', name: '靛蓝' },
    { hex: '#8B5BB5', name: '葡萄紫' },
    { hex: '#B99AD6', name: '淡紫' },
    { hex: '#B45C86', name: '莓粉' },
    { hex: '#D94A72', name: '玫红' },
    { hex: '#E8A0A8', name: '粉桃' },
    { hex: '#E7B96B', name: '杏色' },
    { hex: '#7A5B3D', name: '栗棕' },
    { hex: '#5B3A29', name: '深棕' },
    { hex: '#5A6670', name: '雾灰' },
    { hex: '#9AA3A9', name: '银灰' }
  ];

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const els = {};
  const ui = {
    screen: 'home',
    activeSheet: null,
    lastFocus: null,
    aiServer: 'checking',
    serverAiConfigured: false,
    aiGenerating: false,
    aiCandidates: [],
    aiSelected: new Set(),
    aiSource: 'ai',
    aiLevel: 'mixed',
    aiCount: 20,
    aiHealthPromise: null,
    allowClientEndpoint: false
  };

  const draw = {
    actions: [],
    current: null,
    pointerId: null,
    color: COLORS[0].hex,
    size: 7,
    eraser: false,
    redrawRaf: 0
  };

  const online = {
    token: '',
    name: '',
    ws: null,
    status: 'idle',
    room: null,
    game: null,
    you: null,
    currentView: 'home',
    justJoined: false,
    previousHost: false,
    entryBusy: false,
    pendingMode: '',
    pendingCode: '',
    pendingName: '',
    entryTimeout: null,
    reconnectTimer: null,
    reconnectAttempts: 0,
    serverOffset: 0,
    timerId: null,
    applyingConfig: false,
    configSyncTimer: null,
    choiceLocked: false,
    guessSending: false,
    canvas: {
      actions: [],
      current: null,
      pointerId: null,
      color: COLORS[0].hex,
      size: 7,
      eraser: false,
      pending: [],
      flushTimer: null,
      seq: 0,
      turnKey: ''
    }
  };

  let state = null;
  let game = null;
  let timerId = null;
  let toastTimer = null;
  let clearBankTimer = null;

  /* =========================================================
     初始化
     ========================================================= */

  function init() {
    cacheElements();
    loadState();
    bindEvents();
    renderPlayers();
    renderSettings();
    renderRules();
    renderThemeChips();
    renderAiSegments();
    renderColors();
    refreshBankUI();
    updateSetupUI();
    syncAiInputsFromState();
    updateAiConnection();
    checkAiServer();
    showScreen('home');
    initOnline();
  }

  function cacheElements() {
    const ids = [
      'app', 'screen-home', 'btn-enter-setup',
      'screen-setup', 'btn-setup-home', 'btn-rules', 'setup-scroll', 'player-count',
      'player-list', 'btn-add-player', 'bank-count', 'bank-preview', 'btn-edit-bank',
      'btn-ai-bank', 'seconds-label', 'seconds-segment', 'rounds-label', 'rounds-segment',
      'setup-summary', 'setup-estimate', 'btn-start-game',
      'screen-handoff', 'handoff-progress', 'handoff-avatar', 'handoff-name',
      'handoff-time', 'btn-ready',
      'screen-pick', 'pick-progress', 'word-options',
      'screen-draw', 'timer-pill', 'timer-text', 'btn-peek', 'draw-progress-bar',
      'draw-progress-label', 'canvas-wrap', 'draw-canvas', 'peek-overlay', 'peek-word',
      'canvas-empty', 'color-row', 'btn-eraser', 'size-row', 'btn-undo', 'btn-clear',
      'btn-correct',
      'screen-result', 'result-mark', 'result-kicker', 'result-title', 'result-sub',
      'result-word', 'result-points', 'result-scores', 'next-hint', 'btn-next-turn',
      'screen-final', 'final-title', 'final-sub', 'winner-name', 'winner-score',
      'final-list', 'btn-play-again', 'btn-final-home',
      'sheet-rules', 'rules-list',
      'sheet-bank', 'bank-sheet-count', 'word-add-form', 'word-input', 'bank-warning',
      'bank-word-list', 'pack-list', 'btn-clear-bank',
      'sheet-ai', 'ai-setup', 'ai-topic', 'ai-extra', 'ai-theme-chips', 'ai-level-segment',
      'ai-count-segment', 'ai-config', 'ai-status-dot', 'ai-config-state', 'ai-key',
      'ai-base', 'ai-model', 'btn-save-ai-config', 'ai-status', 'btn-ai-generate',
      'btn-local-generate', 'ai-results', 'ai-result-count', 'ai-word-grid',
      'btn-ai-add', 'btn-ai-back',
      'sheet-guesser', 'guesser-lead', 'guesser-list', 'btn-guess-cancel',
      'sheet-quit', 'btn-confirm-quit', 'toast',
      'btn-online-play', 'screen-online-entry', 'btn-online-entry-home', 'online-name',
      'btn-create-room', 'online-room-code', 'btn-join-room', 'online-entry-status',
      'screen-online-lobby', 'lobby-code-top', 'btn-share-room', 'online-lobby-scroll',
      'lobby-title', 'lobby-status', 'lobby-code', 'btn-copy-invite', 'lobby-player-count',
      'lobby-host-hint', 'lobby-player-list', 'lobby-bank-meta', 'lobby-bank-count',
      'lobby-bank-preview', 'lobby-bank-actions', 'btn-lobby-edit-bank',
      'btn-lobby-ai-bank', 'lobby-seconds-label', 'lobby-seconds-segment',
      'lobby-rounds-label', 'lobby-rounds-segment', 'lobby-tip', 'lobby-dock',
      'lobby-dock-title', 'lobby-dock-sub', 'btn-online-start', 'lobby-waiting',
      'screen-online-game', 'og-room-code', 'og-host-skip', 'og-timer-pill', 'og-timer',
      'og-timer-unit', 'og-progress-bar', 'og-progress', 'og-role', 'og-peek',
      'online-canvas-wrap', 'online-canvas', 'og-choose', 'og-word-options', 'og-wait',
      'og-wait-avatar', 'og-wait-name', 'og-result', 'og-result-icon', 'og-result-kicker',
      'og-result-title', 'og-result-sub', 'og-result-word', 'og-result-points',
      'og-next-countdown', 'og-next', 'og-paused', 'og-paused-skip', 'og-connection',
      'og-peek-overlay', 'og-peek-word', 'og-feed-label', 'og-feed-count', 'og-feed',
      'og-guess-form', 'og-guess-input', 'og-guess-send', 'og-tools', 'og-colors',
      'og-eraser', 'og-sizes', 'og-undo', 'og-clear', 'og-scores',
      'screen-online-final', 'online-final-kicker', 'online-final-sub',
      'online-winner-name', 'online-winner-score', 'online-final-list',
      'btn-online-again', 'online-final-wait',
      'sheet-online-leave', 'online-leave-title', 'online-leave-text',
      'btn-confirm-online-leave'
    ];
    ids.forEach((id) => {
      const key = id.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      els[key] = document.getElementById(id);
    });
    els.screens = $$('.screen');
    els.sheets = $$('.sheet');
    els.canvas = els.drawCanvas;
    els.ctx = els.canvas.getContext('2d');
    els.onlineCtx = els.onlineCanvas.getContext('2d');
  }

  /* =========================================================
     数据 & 存储
     ========================================================= */

  function makeId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'p-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function defaultWords() {
    const selected = new Set(D.DEFAULT_PACK_IDS);
    const words = [];
    D.WORD_PACKS.forEach((pack) => {
      if (selected.has(pack.id)) words.push(...pack.words);
    });
    return words;
  }

  function cleanWordList(list) {
    const seen = new Set();
    const result = [];
    (Array.isArray(list) ? list : []).forEach((item) => {
      const word = cleanWord(item);
      if (word && !seen.has(word) && result.length < MAX_BANK) {
        seen.add(word);
        result.push(word);
      }
    });
    return result;
  }

  function cleanWord(value) {
    let word = String(value == null ? '' : value).trim();
    word = word.replace(/^\s*(?:\d+\s*[.、):：]|[-•])\s*/, '');
    word = word.replace(/^["'“”‘’「」]+|["'“”‘’「」]+$/g, '').trim();
    word = word.replace(/\s+/g, '');
    if (!word || [...word].length > 12) return '';
    if (/[，。！？、；：,.!?;:()（）【】\[\]]/.test(word)) return '';
    return word;
  }

  function loadState() {
    let saved = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch (error) {
      saved = null;
    }

    const savedPlayers = saved && Array.isArray(saved.players) ? saved.players : null;
    const players = [];
    const usedIds = new Set();
    if (savedPlayers) {
      savedPlayers.slice(0, MAX_PLAYERS).forEach((player) => {
        if (!player || typeof player.name !== 'string') return;
        let id = typeof player.id === 'string' && player.id ? player.id : makeId();
        if (usedIds.has(id)) id = makeId();
        usedIds.add(id);
        players.push({
          id,
          name: String(player.name).slice(0, 10)
        });
      });
    }
    while (players.length < MIN_PLAYERS) {
      players.push({ id: makeId(), name: '玩家 ' + (players.length + 1) });
    }

    const bank = saved && Array.isArray(saved.bank)
      ? cleanWordList(saved.bank)
      : defaultWords();

    const rawSettings = (saved && saved.settings) || {};
    const seconds = [60, 90, 120].includes(Number(rawSettings.seconds)) ? Number(rawSettings.seconds) : 60;
    const rounds = [1, 2, 3].includes(Number(rawSettings.rounds)) ? Number(rawSettings.rounds) : 2;

    const rawAi = (saved && saved.ai) || {};
    state = {
      players,
      bank,
      settings: { seconds, rounds },
      ai: {
        apiKey: typeof rawAi.apiKey === 'string' ? rawAi.apiKey : '',
        baseUrl: typeof rawAi.baseUrl === 'string' && rawAi.baseUrl.trim()
          ? rawAi.baseUrl.trim()
          : 'https://api.deepseek.com',
        model: typeof rawAi.model === 'string' && rawAi.model.trim()
          ? rawAi.model.trim()
          : 'deepseek-chat'
      }
    };
    saveState();
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        version: 1,
        players: state.players.map((player) => ({ id: player.id, name: player.name })),
        bank: state.bank,
        settings: state.settings,
        ai: state.ai
      }));
    } catch (error) {
      /* localStorage 不可用时仍可继续游戏 */
    }
  }

  /* =========================================================
     通用 UI
     ========================================================= */

  function showScreen(name) {
    ui.screen = name;
    els.screens.forEach((screen) => {
      const active = screen.id === 'screen-' + name;
      screen.classList.toggle('is-active', active);
      screen.setAttribute('aria-hidden', active ? 'false' : 'true');
      if (active && name === 'setup') {
        els.setupScroll.scrollTop = 0;
      }
    });
    if (name === 'draw') {
      requestCanvasResize();
    }
  }

  function showToast(message) {
    if (!message) return;
    els.toast.textContent = message;
    els.toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove('is-visible');
    }, 2100);
  }

  function buzz(pattern) {
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch (error) {
      /* 忽略不支持震动的设备 */
    }
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function playerInitial(name, index) {
    const clean = String(name || '').trim();
    if (!clean || /^玩家\s*\d+$/.test(clean)) return String(index + 1);
    return Array.from(clean)[0];
  }

  function playerColor(index) {
    return D.PLAYER_COLORS[index % D.PLAYER_COLORS.length];
  }

  function shuffle(list) {
    const copy = list.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function uniqueWords(list) {
    const seen = new Set();
    return list.filter((word) => {
      if (!word || seen.has(word)) return false;
      seen.add(word);
      return true;
    });
  }

  /* =========================================================
     开局准备 · 玩家
     ========================================================= */

  function renderPlayers() {
    els.playerList.innerHTML = '';
    const fragment = document.createDocumentFragment();

    state.players.forEach((player, index) => {
      const row = document.createElement('div');
      row.className = 'player-row';
      row.dataset.playerId = player.id;

      const avatar = document.createElement('span');
      avatar.className = 'player-avatar';
      avatar.textContent = playerInitial(player.name, index);
      const color = playerColor(index);
      avatar.style.background = color.bg;
      avatar.style.color = color.fg;

      const input = document.createElement('input');
      input.className = 'player-input';
      input.type = 'text';
      input.maxLength = 10;
      input.placeholder = '玩家 ' + (index + 1);
      input.value = player.name;
      input.setAttribute('aria-label', '第 ' + (index + 1) + ' 位玩家的名字');
      input.addEventListener('input', () => {
        player.name = input.value;
        avatar.textContent = playerInitial(input.value, index);
        updateSetupUI();
        saveState();
      });
      input.addEventListener('blur', () => {
        player.name = input.value.trim().slice(0, 10);
        input.value = player.name;
        avatar.textContent = playerInitial(player.name, index);
        updateSetupUI();
        saveState();
      });

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'player-remove';
      remove.setAttribute('aria-label', '移除 ' + (player.name || '玩家'));
      remove.innerHTML = '<svg viewBox="0 0 24 24" fill="none"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
      remove.disabled = state.players.length <= MIN_PLAYERS;
      remove.addEventListener('click', () => {
        if (state.players.length <= MIN_PLAYERS) {
          showToast('至少需要 ' + MIN_PLAYERS + ' 位玩家');
          return;
        }
        state.players = state.players.filter((item) => item.id !== player.id);
        renderPlayers();
        updateSetupUI();
        saveState();
      });

      row.append(avatar, input, remove);
      fragment.appendChild(row);
    });

    els.playerList.appendChild(fragment);
    els.playerCount.textContent = state.players.length + ' / ' + MAX_PLAYERS;
    els.btnAddPlayer.disabled = state.players.length >= MAX_PLAYERS;
    const addLabel = els.btnAddPlayer.querySelector('span:last-child');
    if (addLabel) {
      addLabel.textContent = state.players.length >= MAX_PLAYERS ? '最多 8 位玩家' : '添加玩家';
    }
  }

  function addPlayer() {
    if (state.players.length >= MAX_PLAYERS) {
      showToast('最多只能添加 8 位玩家');
      return;
    }
    let number = state.players.length + 1;
    const names = new Set(state.players.map((player) => player.name));
    while (names.has('玩家 ' + number)) number += 1;
    state.players.push({ id: makeId(), name: '玩家 ' + number });
    renderPlayers();
    updateSetupUI();
    saveState();
    requestAnimationFrame(() => {
      const inputs = $$('.player-input');
      const last = inputs[inputs.length - 1];
      if (last) {
        last.focus({ preventScroll: true });
        last.select();
        last.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    });
  }

  function normalizePlayerNames() {
    const used = new Set();
    state.players.forEach((player, index) => {
      let base = String(player.name || '').trim().slice(0, 10);
      if (!base) base = '玩家 ' + (index + 1);
      let candidate = base;
      let suffix = 2;
      while (used.has(candidate)) {
        candidate = base + ' ' + suffix;
        suffix += 1;
      }
      used.add(candidate);
      player.name = candidate;
    });
  }

  /* =========================================================
     开局准备 · 题库
     ========================================================= */

  function includedPacks() {
    const bankSet = new Set(state.bank);
    return D.WORD_PACKS.filter((pack) => pack.words.every((word) => bankSet.has(word)));
  }

  function refreshBankUI() {
    renderBankPreview();
    renderBankWords();
    renderPackList();
    updateSetupUI();
    saveState();
    notifyLocalConfigChanged();
  }

  function renderBankPreview() {
    els.bankCount.textContent = state.bank.length + ' 词';
    els.bankSheetCount.textContent = state.bank.length + ' 词';
    els.bankWarning.hidden = state.bank.length >= MIN_BANK;

    if (!state.bank.length) {
      els.bankPreview.innerHTML = '<div class="bank-empty"><svg viewBox="0 0 24 24" width="17" height="17" fill="none"><path d="M12 8v5M12 16.5v.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/></svg><span>题库空空的，先加几个词吧</span></div>';
      return;
    }

    const packs = includedPacks();
    const allPackWords = new Set(D.WORD_PACKS.flatMap((pack) => pack.words));
    const customCount = state.bank.filter((word) => !allPackWords.has(word)).length;
    const packTags = [];
    packs.slice(0, 3).forEach((pack) => {
      packTags.push(
        '<span class="bank-pack-tag" style="background:' + pack.bg + ';color:' + pack.fg + '">' +
        '<i style="background:rgba(255,255,255,.55)">' + pack.mark + '</i>' +
        escapeHtml(pack.name) + '</span>'
      );
    });
    if (packs.length > 3) {
      packTags.push('<span class="bank-pack-tag" style="background:#eee8dc;color:#6e756d">+' + (packs.length - 3) + ' 个词包</span>');
    }
    if (customCount > 0) {
      packTags.push('<span class="bank-pack-tag" style="background:#f3e8d7;color:#855b24">自定义 ' + customCount + '</span>');
    }

    const visibleWords = state.bank.slice(0, 7);
    const wordsHtml = visibleWords.map((word) => '<span class="preview-word">' + escapeHtml(word) + '</span>').join('');
    const more = state.bank.length > visibleWords.length
      ? '<span class="preview-more">+' + (state.bank.length - visibleWords.length) + ' 个</span>'
      : '';

    els.bankPreview.innerHTML =
      '<div class="bank-packs">' + packTags.join('') + '</div>' +
      '<div class="bank-preview-words">' + wordsHtml + more + '</div>';
  }

  function renderBankWords() {
    els.bankWordList.innerHTML = '';
    if (!state.bank.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-bank';
      empty.textContent = '还没有词。可以自己添加，或从下面的主题词包里挑。';
      els.bankWordList.appendChild(empty);
      return;
    }

    const fragment = document.createDocumentFragment();
    state.bank.forEach((word) => {
      const chip = document.createElement('span');
      chip.className = 'word-chip';
      const text = document.createElement('span');
      text.textContent = word;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.setAttribute('aria-label', '移除 ' + word);
      remove.innerHTML = '<svg viewBox="0 0 24 24" fill="none"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
      remove.addEventListener('click', () => {
        state.bank = state.bank.filter((item) => item !== word);
        refreshBankUI();
      });
      chip.append(text, remove);
      fragment.appendChild(chip);
    });
    els.bankWordList.appendChild(fragment);
  }

  function renderPackList() {
    els.packList.innerHTML = '';
    const bankSet = new Set(state.bank);
    const fragment = document.createDocumentFragment();

    D.WORD_PACKS.forEach((pack) => {
      const missing = pack.words.filter((word) => !bankSet.has(word));
      const complete = missing.length === 0;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pack-item' + (complete ? ' is-complete' : '');
      button.setAttribute('aria-label', (complete ? '已加入 ' : '加入 ') + pack.name + '，共 ' + pack.words.length + ' 个词');

      const mark = document.createElement('span');
      mark.className = 'pack-mark';
      mark.textContent = pack.mark;
      mark.style.background = pack.bg;
      mark.style.color = pack.fg;

      const copy = document.createElement('span');
      copy.className = 'pack-copy';
      const title = document.createElement('strong');
      title.textContent = pack.name;
      const desc = document.createElement('small');
      desc.textContent = complete ? '已全部加入' : pack.words.length + ' 个 · ' + pack.desc;
      copy.append(title, desc);

      const add = document.createElement('span');
      add.className = 'pack-add';
      add.innerHTML = complete
        ? '<svg viewBox="0 0 24 24" fill="none"><path d="m5 12.5 4.5 4.5L19 7" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

      button.append(mark, copy, add);
      button.addEventListener('click', () => {
        if (complete) {
          showToast('「' + pack.name + '」已经全在题库里了');
          return;
        }
        const room = MAX_BANK - state.bank.length;
        if (room <= 0) {
          showToast('题库最多放 ' + MAX_BANK + ' 个词');
          return;
        }
        const toAdd = missing.slice(0, room);
        state.bank = state.bank.concat(toAdd);
        refreshBankUI();
        showToast('已加入「' + pack.name + '」' + toAdd.length + ' 个词');
      });
      fragment.appendChild(button);
    });
    els.packList.appendChild(fragment);
  }

  function addWordsFromInput(raw) {
    const parts = String(raw || '')
      .split(/[,，、\n]/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (!parts.length) return;

    const existing = new Set(state.bank.map((word) => word.toLocaleLowerCase()));
    let added = 0;
    let duplicate = 0;
    let full = false;

    for (const part of parts) {
      const word = cleanWord(part);
      if (!word) {
        showToast('请换一个更短的词');
        continue;
      }
      if (existing.has(word.toLocaleLowerCase())) {
        duplicate += 1;
        continue;
      }
      if (state.bank.length >= MAX_BANK) {
        full = true;
        break;
      }
      state.bank.push(word);
      existing.add(word.toLocaleLowerCase());
      added += 1;
    }

    refreshBankUI();
    if (added > 0) {
      showToast(added === 1 ? '已添加「' + cleanWord(parts[0]) + '」' : '已添加 ' + added + ' 个词');
    } else if (full) {
      showToast('题库最多放 ' + MAX_BANK + ' 个词');
    } else if (duplicate > 0) {
      showToast('这些词已经在题库里了');
    }
  }

  function clearBankWithConfirm() {
    if (!state.bank.length) return;
    if (!els.btnClearBank.classList.contains('is-confirming')) {
      els.btnClearBank.classList.add('is-confirming');
      els.btnClearBank.textContent = '再点一次，确认清空';
      clearTimeout(clearBankTimer);
      clearBankTimer = setTimeout(() => {
        els.btnClearBank.classList.remove('is-confirming');
        els.btnClearBank.textContent = '清空全部词语';
      }, 2600);
      return;
    }

    clearTimeout(clearBankTimer);
    els.btnClearBank.classList.remove('is-confirming');
    els.btnClearBank.textContent = '清空全部词语';
    state.bank = [];
    refreshBankUI();
    showToast('题库已清空，可以重新挑词了');
  }

  /* =========================================================
     开局准备 · 设置与摘要
     ========================================================= */

  function renderSettings() {
    $$('#seconds-segment button').forEach((button) => {
      button.classList.toggle('is-active', Number(button.dataset.seconds) === state.settings.seconds);
    });
    $$('#rounds-segment button').forEach((button) => {
      button.classList.toggle('is-active', Number(button.dataset.rounds) === state.settings.rounds);
    });
    els.secondsLabel.textContent = state.settings.seconds + ' 秒';
    els.roundsLabel.textContent = state.settings.rounds + ' 轮';
  }

  function updateSetupUI() {
    const enoughWords = state.bank.length >= MIN_BANK;
    const turns = state.players.length * state.settings.rounds;
    const minutes = Math.max(1, Math.round((turns * (state.settings.seconds + 22)) / 60));

    els.setupSummary.textContent = enoughWords
      ? state.players.length + ' 位玩家 · ' + state.bank.length + ' 个词'
      : '题库还差 ' + (MIN_BANK - state.bank.length) + ' 个词';
    els.setupEstimate.textContent = '每人 ' + state.settings.rounds + ' 轮 · 约 ' + minutes + ' 分钟';
    els.setupSummary.parentElement.classList.toggle('is-warning', !enoughWords);
    els.btnStartGame.disabled = !enoughWords || state.players.length < MIN_PLAYERS;
    els.btnStartGame.textContent = enoughWords ? '开始游戏' : '题库还差 ' + (MIN_BANK - state.bank.length) + ' 词';
    els.bankCount.textContent = state.bank.length + ' 词';
  }

  /* =========================================================
     弹层
     ========================================================= */

  function openSheet(id) {
    const sheet = document.getElementById(id);
    if (!sheet) return;
    if (ui.activeSheet && ui.activeSheet !== id) {
      closeSheet(ui.activeSheet, { silent: true });
    }
    ui.lastFocus = document.activeElement;
    sheet.hidden = false;
    ui.activeSheet = id;
    document.body.classList.add('modal-open');
    const panel = $('.sheet-panel', sheet);
    if (panel) {
      panel.setAttribute('tabindex', '-1');
      requestAnimationFrame(() => {
        panel.focus({ preventScroll: true });
      });
    }
  }

  function closeSheet(id, options = {}) {
    const sheet = document.getElementById(id);
    if (!sheet || sheet.hidden) return;
    sheet.hidden = true;
    if (ui.activeSheet === id) ui.activeSheet = null;
    if (!els.sheets.some((item) => !item.hidden)) {
      document.body.classList.remove('modal-open');
    }
    if (!options.silent && ui.lastFocus && document.contains(ui.lastFocus)) {
      try {
        ui.lastFocus.focus({ preventScroll: true });
      } catch (error) {
        /* 忽略 */
      }
    }
    if (!options.noResume && (id === 'sheet-guesser' || id === 'sheet-quit')) {
      if (game && game.current && game.current.state === 'paused') {
        resumeTimer();
      }
    }
  }

  function closeAllSheets() {
    els.sheets.forEach((sheet) => {
      if (!sheet.hidden) sheet.hidden = true;
    });
    ui.activeSheet = null;
    document.body.classList.remove('modal-open');
  }

  function trapFocus(event) {
    if (event.key !== 'Tab' || !ui.activeSheet) return;
    const sheet = document.getElementById(ui.activeSheet);
    if (!sheet) return;
    const focusable = $$(
      'button:not([disabled]), input:not([disabled]), summary, textarea, select, a[href], [tabindex]:not([tabindex="-1"])',
      sheet
    ).filter((element) => element.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  /* =========================================================
     AI 出题
     ========================================================= */

  function syncAiInputsFromState() {
    els.aiKey.value = state.ai.apiKey;
    els.aiBase.value = state.ai.baseUrl;
    els.aiModel.value = state.ai.model;
    updateAiEndpointFieldsVisibility();
  }

  function updateAiEndpointFieldsVisibility() {
    const baseField = els.aiBase ? els.aiBase.closest('.field') : null;
    const modelField = els.aiModel ? els.aiModel.closest('.field') : null;
    if (baseField) baseField.hidden = !ui.allowClientEndpoint;
    if (modelField) modelField.hidden = !ui.allowClientEndpoint;
  }

  function syncAiConfigFromInputs() {
    state.ai.apiKey = els.aiKey.value.trim();
    state.ai.baseUrl = els.aiBase.value.trim() || 'https://api.deepseek.com';
    state.ai.model = els.aiModel.value.trim() || 'deepseek-chat';
    saveState();
    updateAiConnection();
  }

  function updateAiConnection() {
    const hasKey = Boolean(state.ai.apiKey);
    const ready = hasKey || ui.serverAiConfigured;
    els.aiStatusDot.classList.toggle('is-ready', ready && ui.aiServer === 'ok');
    els.aiStatusDot.classList.toggle('is-error', ui.aiServer === 'offline' || (ui.aiServer === 'ok' && !ready));

    if (ui.aiServer === 'file') {
      els.aiConfigState.textContent = '本地文件模式';
    } else if (ui.aiServer === 'checking') {
      els.aiConfigState.textContent = ready ? '已填写密钥' : '检查中';
    } else if (ui.aiServer === 'offline') {
      els.aiConfigState.textContent = '服务未连接';
    } else if (ready) {
      els.aiConfigState.textContent = hasKey ? '浏览器密钥' : '服务端密钥';
    } else {
      els.aiConfigState.textContent = '未配置';
    }

    if (ui.serverAiConfigured) {
      els.aiKey.placeholder = '服务端已配置，此项可留空';
    } else {
      els.aiKey.placeholder = 'sk-...';
    }
  }

  function checkAiServer() {
    if (ui.aiHealthPromise) return ui.aiHealthPromise;
    if (window.location.protocol === 'file:') {
      ui.aiServer = 'file';
      ui.allowClientEndpoint = false;
      updateAiEndpointFieldsVisibility();
      updateAiConnection();
      ui.aiHealthPromise = Promise.resolve();
      return ui.aiHealthPromise;
    }

    ui.aiHealthPromise = (async () => {
      try {
        const response = await fetch('api/health', { cache: 'no-store' });
        if (!response.ok) throw new Error('health failed');
        const data = await response.json();
        ui.aiServer = 'ok';
        ui.serverAiConfigured = Boolean(data.aiConfigured);
        ui.allowClientEndpoint = Boolean(data.allowClientEndpoint);
        updateAiEndpointFieldsVisibility();
        if (ui.serverAiConfigured && !state.ai.apiKey) {
          if (data.defaultBaseUrl) state.ai.baseUrl = data.defaultBaseUrl;
          if (data.defaultModel) state.ai.model = data.defaultModel;
          syncAiInputsFromState();
          saveState();
        }
      } catch (error) {
        ui.aiServer = 'offline';
        ui.serverAiConfigured = false;
      }
      updateAiConnection();
    })();
    return ui.aiHealthPromise;
  }

  function showAiStatus(message, type) {
    els.aiStatus.textContent = message;
    els.aiStatus.className = 'ai-status is-visible' + (type ? ' is-' + type : '');
  }

  function clearAiStatus() {
    els.aiStatus.textContent = '';
    els.aiStatus.className = 'ai-status';
  }

  function setAiGenerating(loading) {
    ui.aiGenerating = loading;
    els.btnAiGenerate.disabled = loading;
    els.btnLocalGenerate.disabled = loading;
    els.btnAiGenerate.classList.toggle('is-loading', loading);
    const label = $('.btn-label', els.btnAiGenerate);
    if (label) label.textContent = loading ? 'AI 正在出题…' : '生成题库';
  }

  function openAiSheet() {
    showAiSetupView();
    clearAiStatus();
    setAiGenerating(false);
    syncAiInputsFromState();
    updateAiConnection();

    if (ui.aiServer === 'file') {
      showAiStatus('直接双击打开网页时 AI 不可用。请用「启动游戏.bat」打开，或先用本地灵感包。', 'info');
    } else if (ui.aiServer === 'offline') {
      showAiStatus('连不上 AI 服务。请确认用启动脚本打开，并且手机和电脑在同一网络。', 'info');
    } else if (ui.aiServer === 'ok' && !state.ai.apiKey && !ui.serverAiConfigured) {
      showAiStatus('还没有配置密钥。展开「AI 连接设置」填入 DeepSeek API Key，或先用本地灵感包。', 'info');
    }
    openSheet('sheet-ai');
  }

  function showAiSetupView() {
    els.aiSetup.hidden = false;
    els.aiResults.hidden = true;
    els.aiSetup.scrollTop = 0;
  }

  function renderAiSegments() {
    els.aiLevelSegment.innerHTML = '';
    D.AI_LEVELS.forEach((level) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.level = level.id;
      button.innerHTML = '<span>' + level.label + '</span><small>' + level.hint + '</small>';
      button.classList.toggle('is-active', level.id === ui.aiLevel);
      button.addEventListener('click', () => {
        ui.aiLevel = level.id;
        $$('button', els.aiLevelSegment).forEach((item) => {
          item.classList.toggle('is-active', item.dataset.level === ui.aiLevel);
        });
      });
      els.aiLevelSegment.appendChild(button);
    });

    $$('button', els.aiCountSegment).forEach((button) => {
      button.classList.toggle('is-active', Number(button.dataset.count) === ui.aiCount);
      button.addEventListener('click', () => {
        ui.aiCount = Number(button.dataset.count);
        $$('button', els.aiCountSegment).forEach((item) => {
          item.classList.toggle('is-active', Number(item.dataset.count) === ui.aiCount);
        });
      });
    });
  }

  function renderThemeChips() {
    els.aiThemeChips.innerHTML = '';
    D.AI_THEMES.forEach((theme) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'theme-chip';
      button.textContent = theme;
      button.addEventListener('click', () => {
        const current = els.aiTopic.value.trim();
        els.aiTopic.value = current === theme ? '' : theme;
        updateThemeChipState();
      });
      els.aiThemeChips.appendChild(button);
    });
    els.aiTopic.addEventListener('input', updateThemeChipState);
  }

  function updateThemeChipState() {
    const current = els.aiTopic.value.trim();
    $$('.theme-chip', els.aiThemeChips).forEach((button) => {
      button.classList.toggle('is-active', button.textContent === current);
    });
  }

  async function generateAiWords() {
    if (ui.aiGenerating) return;
    syncAiConfigFromInputs();

    if (ui.aiServer === 'file') {
      showAiStatus('AI 出题需要通过启动脚本打开网页。你可以先点下方「本地灵感包」，马上就能玩。', 'error');
      return;
    }

    await checkAiServer();

    if (!state.ai.apiKey && !ui.serverAiConfigured) {
      els.aiConfig.open = true;
      showAiStatus(
        ui.aiServer === 'offline'
          ? 'AI 服务没有连接。请用「启动游戏.bat」重新打开网页。'
          : '请先在「AI 连接设置」里填写 DeepSeek API Key，再生成题库。',
        'error'
      );
      requestAnimationFrame(() => {
        els.aiConfig.scrollIntoView({ block: 'center', behavior: 'smooth' });
        els.aiKey.focus({ preventScroll: true });
      });
      return;
    }

    if (ui.aiServer === 'offline') {
      showAiStatus('连不上 AI 服务。请确认用启动脚本打开网页，并检查网络连接。', 'error');
      return;
    }

    const topic = els.aiTopic.value.trim();
    setAiGenerating(true);
    showAiStatus(
      topic ? '正在围绕「' + topic + '」出题，大约需要几秒…' : 'AI 正在自由发挥，大约需要几秒…',
      'info'
    );

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 75000);

    try {
      const payload = {
        topic,
        extra: els.aiExtra.value.trim(),
        difficulty: ui.aiLevel,
        count: ui.aiCount,
        baseUrl: state.ai.baseUrl,
        model: state.ai.model
      };
      if (state.ai.apiKey) payload.apiKey = state.ai.apiKey;

      const response = await fetch('api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const message = data && data.message ? data.message : 'AI 服务返回了错误';
        const error = new Error(message);
        error.code = data && data.code ? data.code : 'AI_ERROR';
        throw error;
      }

      const words = cleanWordList(data && data.words ? data.words : []).slice(0, ui.aiCount);
      if (!words.length) throw new Error('AI 这次没有返回可用的词，换一个主题再试试');

      const fresh = words.filter((word) => !state.bank.includes(word));
      if (!fresh.length) {
        throw new Error('AI 生成的词都已经在题库里了，换一个主题试试');
      }
      showAiResults(fresh, 'ai');
    } catch (error) {
      let message = error && error.message ? error.message : '生成失败，请稍后再试';
      if (error && error.name === 'AbortError') {
        message = 'AI 想得有点久，等了一会儿还没回来。再试一次吧';
      } else if (error && error.code === 'NO_KEY') {
        message = '还没有可用的 API Key，请先在「AI 连接设置」里填写';
      } else if (error && error.code === 'UPSTREAM_AUTH') {
        message = 'API Key 好像无效或余额不足，检查一下再试';
      } else if (error && error.code === 'UPSTREAM_RATE') {
        message = '请求有些频繁，等几秒再试';
      } else if (error && error.code === 'RATE_LIMIT') {
        message = 'AI 请求太频繁了，过一分钟再试';
      } else if (error && error.code === 'NO_PROXY') {
        message = '当前网页没有连接 AI 服务，请用「启动游戏.bat」打开';
      } else if (error instanceof TypeError) {
        message = '连不上 AI 服务，请确认手机和电脑在同一网络，并用启动脚本打开网页';
      }
      showAiStatus(message, 'error');
    } finally {
      clearTimeout(timeout);
      setAiGenerating(false);
    }
  }

  function generateLocalWords() {
    const topic = els.aiTopic.value.trim();
    const allWords = D.WORD_PACKS.flatMap((pack) => pack.words);
    let themed = [];

    Object.values(D.LOCAL_THEME_POOLS).forEach((pool) => {
      if (pool.keys.some((key) => topic.includes(key))) {
        themed.push(...pool.words);
      }
    });

    if (topic) {
      D.WORD_PACKS.forEach((pack) => {
        if (topic.includes(pack.name) || pack.name.includes(topic)) {
          themed.push(...pack.words);
        }
      });
    }

    const pool = uniqueWords(themed.length ? themed.concat(shuffle(allWords)) : shuffle(allWords));
    const fresh = pool.filter((word) => !state.bank.includes(word)).slice(0, ui.aiCount);

    if (!fresh.length) {
      showToast('这些词都已经在题库里了，换个主题试试');
      return;
    }
    showAiResults(fresh, 'local');
  }

  function showAiResults(words, source) {
    ui.aiCandidates = words;
    ui.aiSelected = new Set(words);
    ui.aiSource = source;
    clearAiStatus();
    els.aiSetup.hidden = true;
    els.aiResults.hidden = false;
    els.aiResults.scrollTop = 0;

    const kicker = $('.kicker', els.aiResults);
    const title = $('h3', els.aiResults);
    const lead = $('.sheet-lead', els.aiResults);
    if (kicker) kicker.textContent = source === 'ai' ? 'AI SUGGESTIONS' : 'LOCAL IDEAS';
    if (title) title.textContent = source === 'ai' ? '挑几个喜欢的' : '这些灵感也不错';
    if (lead) {
      lead.textContent = source === 'ai'
        ? '点一下可以取消，加入后会直接进入本局题库。'
        : '来自内置主题灵感库，不消耗 API。点一下可以取消。';
    }

    renderAiResults();
  }

  function renderAiResults() {
    els.aiWordGrid.innerHTML = '';
    const fragment = document.createDocumentFragment();
    ui.aiCandidates.forEach((word) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ai-word' + (ui.aiSelected.has(word) ? '' : ' is-unselected');
      button.textContent = word;
      button.setAttribute('aria-pressed', ui.aiSelected.has(word) ? 'true' : 'false');
      button.addEventListener('click', () => {
        if (ui.aiSelected.has(word)) ui.aiSelected.delete(word);
        else ui.aiSelected.add(word);
        renderAiResults();
      });
      fragment.appendChild(button);
    });
    els.aiWordGrid.appendChild(fragment);
    els.aiResultCount.textContent = ui.aiSelected.size + ' 已选';
    els.btnAiAdd.disabled = ui.aiSelected.size === 0;
    els.btnAiAdd.textContent = ui.aiSelected.size
      ? '加入题库（' + ui.aiSelected.size + '）'
      : '至少选一个词';
  }

  function addAiWords() {
    const selected = ui.aiCandidates.filter((word) => ui.aiSelected.has(word));
    if (!selected.length) return;
    const room = MAX_BANK - state.bank.length;
    if (room <= 0) {
      showToast('题库最多放 ' + MAX_BANK + ' 个词');
      return;
    }
    let added = 0;
    selected.forEach((word) => {
      if (state.bank.length < MAX_BANK && !state.bank.includes(word)) {
        state.bank.push(word);
        added += 1;
      }
    });
    refreshBankUI();
    closeSheet('sheet-ai');
    showToast(added ? '已把 ' + added + ' 个词加入题库' : '这些词已经在题库里了');
  }

  /* =========================================================
     游戏流程
     ========================================================= */

  function startGame() {
    if (ui.screen !== 'setup') return;
    normalizePlayerNames();
    renderPlayers();
    saveState();

    if (state.players.length < MIN_PLAYERS) {
      showToast('至少需要 ' + MIN_PLAYERS + ' 位玩家');
      return;
    }
    if (state.bank.length < MIN_BANK) {
      showToast('题库至少需要 ' + MIN_BANK + ' 个词');
      return;
    }

    const players = state.players.map((player) => ({ id: player.id, name: player.name }));
    const order = [];
    for (let round = 0; round < state.settings.rounds; round += 1) {
      players.forEach((player) => order.push(player.id));
    }

    clearTimer();
    closeAllSheets();
    resetCanvas();

    game = {
      players,
      order,
      turnIndex: 0,
      scores: Object.fromEntries(players.map((player) => [player.id, 0])),
      usedWords: new Set(),
      turns: [],
      current: null,
      lastResult: null,
      finished: false
    };

    showHandoff();
  }

  function playerById(id) {
    if (!game) return null;
    return game.players.find((player) => player.id === id) || null;
  }

  function playerIndex(id) {
    if (!game) return 0;
    return Math.max(0, game.players.findIndex((player) => player.id === id));
  }

  function currentRound() {
    if (!game) return 1;
    return Math.floor(game.turnIndex / game.players.length) + 1;
  }

  function turnProgressText() {
    if (!game) return '';
    return '第 ' + currentRound() + ' 轮 · ' + (game.turnIndex + 1) + ' / ' + game.order.length;
  }

  function showHandoff() {
    if (!game) return;
    clearTimer();
    game.current = null;
    const drawerId = game.order[game.turnIndex];
    const drawer = playerById(drawerId);
    const index = playerIndex(drawerId);
    const color = playerColor(index);
    const progress = turnProgressText();

    els.handoffProgress.textContent = progress;
    els.handoffAvatar.textContent = playerInitial(drawer.name, index);
    els.handoffAvatar.style.background = color.bg;
    els.handoffAvatar.style.color = color.fg;
    els.handoffName.textContent = drawer.name;
    els.handoffTime.textContent = state.settings.seconds + ' 秒';
    showScreen('handoff');
  }

  function prepareWordChoices() {
    if (!game || ui.screen !== 'handoff') return;
    const drawerId = game.order[game.turnIndex];
    let available = state.bank.filter((word) => !game.usedWords.has(word));
    if (available.length < Math.min(3, state.bank.length)) {
      game.usedWords.clear();
      available = state.bank.slice();
    }
    const choices = shuffle(available).slice(0, Math.min(3, available.length));
    game.pendingChoices = choices;

    els.pickProgress.textContent = turnProgressText();
    els.wordOptions.innerHTML = '';
    choices.forEach((word, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'word-option';
      button.dataset.index = String(index);
      const number = String(index + 1).padStart(2, '0');
      button.innerHTML =
        '<span class="word-index">' + number + '</span>' +
        '<strong>' + escapeHtml(word) + '</strong>' +
        '<span class="option-arrow"><svg viewBox="0 0 24 24" fill="none"><path d="M5 12h14m-5-5 5 5-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
      button.addEventListener('click', () => chooseWord(word, button));
      els.wordOptions.appendChild(button);
    });

    showScreen('pick');
  }

  function chooseWord(word, button) {
    if (!game || game.current) return;
    $$('.word-option', els.wordOptions).forEach((item) => {
      item.disabled = true;
    });
    if (button) button.classList.add('is-chosen');

    const drawerId = game.order[game.turnIndex];
    const totalMs = state.settings.seconds * 1000;
    game.current = {
      drawerId,
      word,
      choices: game.pendingChoices.slice(),
      totalMs,
      remaining: totalMs,
      deadline: 0,
      state: 'starting',
      guesserId: null
    };
    game.usedWords.add(word);

    els.peekWord.textContent = word;
    els.peekOverlay.hidden = true;
    els.btnPeek.classList.remove('is-peeking');
    els.drawProgressLabel.textContent = turnProgressText();
    renderTimer(totalMs, totalMs);
    resetCanvas();
    showScreen('draw');
    resizeCanvas();
    startTimer();
  }

  function startTimer() {
    if (!game || !game.current) return;
    const current = game.current;
    current.state = 'running';
    current.remaining = current.totalMs;
    current.deadline = Date.now() + current.remaining;
    updateTimerVisual(current.remaining, current.totalMs);
    clearTimer();
    timerId = setInterval(updateTimer, 180);
  }

  function updateTimer() {
    if (!game || !game.current || game.current.state !== 'running') return;
    const current = game.current;
    const remaining = Math.max(0, current.deadline - Date.now());
    current.remaining = remaining;
    updateTimerVisual(remaining, current.totalMs);
    if (remaining <= 0) {
      finishTurn('timeout');
    }
  }

  function renderTimer(remaining, total) {
    updateTimerVisual(remaining, total);
  }

  function updateTimerVisual(remaining, total) {
    const seconds = Math.ceil(remaining / 1000);
    const warning = remaining <= 10000;
    els.timerText.textContent = String(seconds);
    els.timerPill.classList.toggle('is-warning', warning);
    els.drawProgressBar.classList.toggle('is-warning', warning);
    const ratio = total > 0 ? Math.max(0, Math.min(1, remaining / total)) : 0;
    els.drawProgressBar.style.width = (ratio * 100).toFixed(2) + '%';
    els.timerPill.setAttribute('aria-label', '剩余 ' + seconds + ' 秒');
  }

  function pauseTimer() {
    if (!game || !game.current || game.current.state !== 'running') return;
    const current = game.current;
    current.remaining = Math.max(0, current.deadline - Date.now());
    current.state = 'paused';
    clearTimer();
  }

  function resumeTimer() {
    if (!game || !game.current || game.current.state !== 'paused') return;
    const current = game.current;
    if (current.remaining <= 0) {
      finishTurn('timeout');
      return;
    }
    current.state = 'running';
    current.deadline = Date.now() + current.remaining;
    clearTimer();
    timerId = setInterval(updateTimer, 180);
    updateTimerVisual(current.remaining, current.totalMs);
  }

  function clearTimer() {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function openGuesserSheet() {
    if (!game || !game.current || game.current.state !== 'running') return;
    pauseTimer();
    const current = game.current;
    if (current.remaining <= 0) {
      finishTurn('timeout');
      return;
    }
    const drawer = playerById(current.drawerId);
    els.guesserLead.textContent = '猜中的人 +2 分，' + drawer.name + ' +1 分。';
    els.guesserList.innerHTML = '';
    const fragment = document.createDocumentFragment();

    game.players.forEach((player, index) => {
      if (player.id === current.drawerId) return;
      const color = playerColor(index);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'guesser-btn';
      button.dataset.playerId = player.id;
      button.innerHTML =
        '<span class="guesser-avatar" style="background:' + color.bg + ';color:' + color.fg + '">' +
        escapeHtml(playerInitial(player.name, index)) + '</span>' +
        '<strong>' + escapeHtml(player.name) + '</strong>' +
        '<span class="guesser-plus">+2</span>';
      button.addEventListener('click', () => {
        finishTurn('correct', player.id);
      });
      fragment.appendChild(button);
    });

    els.guesserList.appendChild(fragment);
    openSheet('sheet-guesser');
  }

  function finishTurn(outcome, guesserId) {
    if (!game || !game.current) return;
    const current = game.current;
    if (current.state === 'ended') return;

    current.state = 'ended';
    current.remaining = Math.max(0, current.deadline ? current.deadline - Date.now() : current.remaining);
    clearTimer();
    hidePeek();

    let drawerPoints = 0;
    let guesserPoints = 0;
    if (outcome === 'correct' && guesserId) {
      drawerPoints = 1;
      guesserPoints = 2;
      game.scores[current.drawerId] += drawerPoints;
      game.scores[guesserId] += guesserPoints;
      current.guesserId = guesserId;
    }

    const result = {
      drawerId: current.drawerId,
      guesserId: outcome === 'correct' ? guesserId : null,
      word: current.word,
      outcome,
      drawerPoints,
      guesserPoints
    };
    game.turns.push(result);
    game.lastResult = result;

    closeSheet('sheet-guesser', { noResume: true, silent: true });
    closeSheet('sheet-quit', { noResume: true, silent: true });
    hidePeek();
    renderResult(result);
    showScreen('result');
    buzz(outcome === 'correct' ? [18, 28, 18] : [55]);
  }

  function renderResult(result) {
    const isCorrect = result.outcome === 'correct';
    const drawer = playerById(result.drawerId);
    const guesser = result.guesserId ? playerById(result.guesserId) : null;

    els.resultMark.classList.toggle('is-miss', !isCorrect);
    els.resultMark.innerHTML = isCorrect
      ? '<svg viewBox="0 0 24 24" fill="none"><path d="m5 12.5 4.5 4.5L19 7" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="2"/><path d="M12 7.5V12l3 2" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    els.resultKicker.textContent = isCorrect ? 'NICE ONE' : 'TIME’S UP';
    els.resultTitle.textContent = isCorrect ? '猜中了！' : '时间到！';
    els.resultSub.textContent = isCorrect
      ? guesser.name + ' 抢答成功，这默契可以'
      : '这个词确实有点难，下一轮再来';
    els.resultWord.textContent = result.word;

    if (isCorrect) {
      els.resultPoints.innerHTML =
        '<span class="point-chip is-plus">' + escapeHtml(drawer.name) + ' +1 画手</span>' +
        '<span class="point-chip is-plus">' + escapeHtml(guesser.name) + ' +2 猜中</span>';
    } else {
      els.resultPoints.innerHTML = '<span class="point-chip is-zero">本轮无人得分</span>';
    }

    renderMiniScores(result);

    const isLast = game.turnIndex >= game.order.length - 1;
    if (isLast) {
      els.nextHint.textContent = '全部回合结束，看看最终排名';
      els.btnNextTurn.textContent = '查看最终结果';
    } else {
      const nextPlayerId = game.order[game.turnIndex + 1];
      const nextPlayer = playerById(nextPlayerId);
      els.nextHint.textContent = '下一位：' + nextPlayer.name;
      els.btnNextTurn.textContent = '下一位';
    }
  }

  function renderMiniScores(result) {
    els.resultScores.innerHTML = '';
    const sorted = game.players
      .map((player, index) => ({ player, index, score: game.scores[player.id] || 0 }))
      .sort((a, b) => b.score - a.score || a.index - b.index);
    const fragment = document.createDocumentFragment();
    sorted.forEach((entry) => {
      const color = playerColor(entry.index);
      const item = document.createElement('span');
      item.className = 'mini-score' + (entry.player.id === result.drawerId ? ' is-current' : '');
      item.innerHTML =
        '<b style="background:' + color.bg + ';color:' + color.fg + '">' +
        escapeHtml(playerInitial(entry.player.name, entry.index)) + '</b>' +
        '<span>' + escapeHtml(entry.player.name) + '</span>' +
        '<em>' + entry.score + ' 分</em>';
      fragment.appendChild(item);
    });
    els.resultScores.appendChild(fragment);
  }

  function nextTurn() {
    if (!game || ui.screen !== 'result') return;
    if (game.turnIndex >= game.order.length - 1) {
      showFinal();
      return;
    }
    game.turnIndex += 1;
    showHandoff();
  }

  function showFinal() {
    if (!game) return;
    clearTimer();
    hidePeek();
    closeAllSheets();
    game.finished = true;

    const sorted = game.players
      .map((player, index) => ({
        id: player.id,
        name: player.name,
        index,
        score: game.scores[player.id] || 0
      }))
      .sort((a, b) => b.score - a.score || a.index - b.index);

    const maxScore = sorted.length ? sorted[0].score : 0;
    const winners = maxScore > 0 ? sorted.filter((player) => player.score === maxScore) : [];
    const winnerNames = winners.map((player) => player.name);
    const winnerLabel = $('.winner-card > span');
    if (winnerLabel) winnerLabel.textContent = maxScore > 0 ? '本局冠军' : '本局总结';

    if (!maxScore) {
      els.winnerName.textContent = '快乐第一';
      els.winnerScore.textContent = '0 分';
      els.finalSub.textContent = '这一局全员陪跑，但气氛已经赢了';
    } else if (winners.length === 1) {
      els.winnerName.textContent = winnerNames[0];
      els.winnerScore.textContent = maxScore + ' 分';
      els.finalSub.textContent = '恭喜 ' + winnerNames[0] + ' 拿下第一';
    } else {
      els.winnerName.textContent = winnerNames.join('、');
      els.winnerScore.textContent = maxScore + ' 分 · 并列';
      els.finalSub.textContent = '恭喜 ' + winnerNames.join('、') + ' 并列第一';
    }

    els.finalList.innerHTML = '';
    const fragment = document.createDocumentFragment();
    let displayRank = 1;
    sorted.forEach((player, index) => {
      if (index > 0 && player.score !== sorted[index - 1].score) {
        displayRank = index + 1;
      }
      const color = playerColor(player.index);
      const row = document.createElement('div');
      row.className = 'final-row';
      const width = maxScore > 0 ? Math.max(4, (player.score / maxScore) * 100) : 0;
      row.innerHTML =
        '<span class="final-rank">' + displayRank + '</span>' +
        '<span class="final-avatar" style="background:' + color.bg + ';color:' + color.fg + '">' +
        escapeHtml(playerInitial(player.name, player.index)) + '</span>' +
        '<span class="final-name-wrap">' +
        '<span class="final-name-line"><span class="final-name">' + escapeHtml(player.name) + '</span>' +
        '<span class="final-score">' + player.score + ' 分</span></span>' +
        '<span class="final-bar"><span style="width:' + width + '%"></span></span>' +
        '</span>';
      fragment.appendChild(row);
    });
    els.finalList.appendChild(fragment);
    showScreen('final');
    buzz([20, 35, 20, 35, 45]);
  }

  function endGameEarly() {
    if (!game) return;
    if (game.current) game.current.state = 'ended';
    clearTimer();
    closeSheet('sheet-quit', { noResume: true, silent: true });
    showFinal();
  }

  function resetGameToSetup() {
    clearTimer();
    closeAllSheets();
    hidePeek();
    game = null;
    showScreen('setup');
    updateSetupUI();
  }

  function goHome() {
    clearTimer();
    closeAllSheets();
    hidePeek();
    game = null;
    showScreen('home');
  }

  /* =========================================================
     画布
     ========================================================= */

  function renderColors() {
    els.colorRow.innerHTML = '';
    COLORS.forEach((color) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'color-dot' + (draw.color === color.hex ? ' is-active' : '');
      button.dataset.color = color.hex;
      button.style.setProperty('--dot', color.hex);
      button.setAttribute('aria-label', color.name + '画笔');
      button.setAttribute('aria-pressed', draw.color === color.hex ? 'true' : 'false');
      button.addEventListener('click', () => {
        draw.color = color.hex;
        draw.eraser = false;
        els.btnEraser.classList.remove('is-active');
        els.btnEraser.setAttribute('aria-pressed', 'false');
        updateToolStates();
      });
      els.colorRow.appendChild(button);
    });
  }

  function updateToolStates() {
    $$('.color-dot', els.colorRow).forEach((button) => {
      const active = !draw.eraser && button.dataset.color === draw.color;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    $$('#size-row button').forEach((button) => {
      button.classList.toggle('is-active', Number(button.dataset.size) === draw.size);
    });
    els.btnEraser.classList.toggle('is-active', draw.eraser);
    els.btnEraser.setAttribute('aria-pressed', draw.eraser ? 'true' : 'false');
  }

  function resizeCanvas() {
    if (!els.canvas || !els.canvasWrap) return;
    const rect = els.canvasWrap.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const width = Math.round(rect.width * dpr);
    const height = Math.round(rect.height * dpr);
    if (els.canvas.width !== width || els.canvas.height !== height) {
      els.canvas.width = width;
      els.canvas.height = height;
    }
    els.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    redrawCanvas();
  }

  function requestCanvasResize() {
    if (draw.redrawRaf) cancelAnimationFrame(draw.redrawRaf);
    draw.redrawRaf = requestAnimationFrame(() => {
      draw.redrawRaf = 0;
      resizeCanvas();
    });
  }

  function canvasSize() {
    return {
      width: els.canvas.clientWidth || 1,
      height: els.canvas.clientHeight || 1
    };
  }

  function resetCanvas() {
    draw.actions = [];
    draw.current = null;
    draw.pointerId = null;
    if (els.ctx) {
      const size = canvasSize();
      els.ctx.setTransform(1, 0, 0, 1, 0, 0);
      els.ctx.clearRect(0, 0, els.canvas.width, els.canvas.height);
    }
    updateCanvasEmpty();
  }

  function updateCanvasEmpty() {
    let hasContent = false;
    for (const action of draw.actions) {
      if (action.type === 'clear') hasContent = false;
      else if (action.type === 'stroke' && action.points.length) hasContent = true;
    }
    els.canvasEmpty.classList.toggle('is-hidden', hasContent);
  }

  function pointerPosition(event) {
    const rect = els.canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
    };
  }

  function activeBrushWidth(erase) {
    return erase ? draw.size * 3.8 : draw.size;
  }

  function configureContext(stroke) {
    const ctx = els.ctx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = activeBrushWidth(stroke.erase);
    ctx.globalCompositeOperation = stroke.erase ? 'destination-out' : 'source-over';
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
  }

  function drawSegment(stroke, from, to) {
    const size = canvasSize();
    const ctx = els.ctx;
    configureContext(stroke);
    ctx.beginPath();
    ctx.moveTo(from.x * size.width, from.y * size.height);
    ctx.lineTo(to.x * size.width, to.y * size.height);
    ctx.stroke();
  }

  function drawDot(stroke, point) {
    const size = canvasSize();
    const ctx = els.ctx;
    configureContext(stroke);
    ctx.beginPath();
    ctx.arc(point.x * size.width, point.y * size.height, activeBrushWidth(stroke.erase) / 2, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawFullStroke(stroke) {
    if (!stroke.points.length) return;
    if (stroke.points.length === 1) {
      drawDot(stroke, stroke.points[0]);
      return;
    }
    const size = canvasSize();
    const ctx = els.ctx;
    configureContext(stroke);
    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x * size.width, stroke.points[0].y * size.height);
    for (let i = 1; i < stroke.points.length; i += 1) {
      ctx.lineTo(stroke.points[i].x * size.width, stroke.points[i].y * size.height);
    }
    ctx.stroke();
  }

  function redrawCanvas() {
    if (!els.ctx) return;
    const size = canvasSize();
    const ctx = els.ctx;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, size.width, size.height);
    draw.actions.forEach((action) => {
      if (action.type === 'clear') {
        ctx.clearRect(0, 0, size.width, size.height);
      } else if (action.type === 'stroke') {
        drawFullStroke(action);
      }
    });
    ctx.globalCompositeOperation = 'source-over';
    updateCanvasEmpty();
  }

  function startStroke(event) {
    if (!game || !game.current || game.current.state === 'ended') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (draw.pointerId !== null) return;
    event.preventDefault();
    draw.pointerId = event.pointerId;
    try {
      els.canvas.setPointerCapture(event.pointerId);
    } catch (error) {
      /* 部分浏览器不支持捕获 */
    }
    const point = pointerPosition(event);
    const stroke = {
      type: 'stroke',
      color: draw.color,
      size: draw.size,
      erase: draw.eraser,
      points: [point]
    };
    draw.actions.push(stroke);
    draw.current = stroke;
    drawDot(stroke, point);
    updateCanvasEmpty();
  }

  function moveStroke(event) {
    if (draw.pointerId === null || event.pointerId !== draw.pointerId || !draw.current) return;
    event.preventDefault();
    const events = typeof event.getCoalescedEvents === 'function'
      ? event.getCoalescedEvents()
      : [event];
    if (!events.length) events.push(event);
    events.forEach((item) => {
      const point = pointerPosition(item);
      const previous = draw.current.points[draw.current.points.length - 1];
      if (!previous) return;
      const dx = point.x - previous.x;
      const dy = point.y - previous.y;
      if (dx * dx + dy * dy < 0.000004) return;
      draw.current.points.push(point);
      drawSegment(draw.current, previous, point);
    });
  }

  function finishStroke(event) {
    if (draw.pointerId === null) return;
    if (event && event.pointerId !== undefined && event.pointerId !== draw.pointerId) return;
    try {
      if (els.canvas.hasPointerCapture && els.canvas.hasPointerCapture(draw.pointerId)) {
        els.canvas.releasePointerCapture(draw.pointerId);
      }
    } catch (error) {
      /* 忽略 */
    }
    draw.pointerId = null;
    draw.current = null;
    els.ctx.globalCompositeOperation = 'source-over';
  }

  function undoStroke() {
    if (!draw.actions.length) {
      showToast('没有可以撤销的笔画了');
      return;
    }
    draw.actions.pop();
    redrawCanvas();
  }

  function clearCanvas() {
    if (draw.pointerId !== null) finishStroke();
    let hasContent = false;
    for (const action of draw.actions) {
      if (action.type === 'clear') hasContent = false;
      else if (action.type === 'stroke' && action.points.length) hasContent = true;
    }
    if (!hasContent) {
      showToast('画布已经是空的啦');
      return;
    }
    draw.actions.push({ type: 'clear' });
    redrawCanvas();
    showToast('已清空，点撤销可以恢复');
  }

  function showPeek() {
    if (!game || !game.current || game.current.state === 'ended') return;
    els.peekOverlay.hidden = false;
    els.btnPeek.classList.add('is-peeking');
  }

  function hidePeek() {
    els.peekOverlay.hidden = true;
    els.btnPeek.classList.remove('is-peeking');
  }

  /* =========================================================
     在线联机
     ========================================================= */

  function readStorage(key) {
    try {
      return localStorage.getItem(key) || '';
    } catch (error) {
      return '';
    }
  }

  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (error) {
      /* 忽略隐私模式下的存储失败 */
    }
  }

  function initOnline() {
    online.token = readStorage(ONLINE_TOKEN_KEY);
    if (!online.token) {
      online.token = makeId();
      writeStorage(ONLINE_TOKEN_KEY, online.token);
    }
    online.name = readStorage(ONLINE_NAME_KEY);
    els.onlineName.value = online.name;
    renderOnlineColors();
    bindOnlineEvents();
    initOnlineCanvas();

    const invited = getRoomFromUrl();
    if (invited) {
      els.onlineRoomCode.value = invited;
      showOnlineEntry(true);
    }
  }

  function isServeoHost() {
    return window.location.hostname.endsWith('.serveousercontent.com');
  }

  function getRoomFromUrl() {
    try {
      const queryCode = new URLSearchParams(window.location.search).get('room') || '';
      const hashCode = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('room') || '';
      const code = queryCode || hashCode;
      return /^\d{4}$/.test(code) ? code : '';
    } catch (error) {
      return '';
    }
  }

  function setRoomInUrl(code) {
    if (!window.history || !window.history.replaceState) return;
    try {
      const url = new URL(window.location.href);
      if (isServeoHost()) {
        // Serveo 只有在查询串里只带它的 bypass 参数时才会放行。
        // 房间码放到 hash 里，客户端读取，服务端看不到。
        url.searchParams.set('serveo-skip-browser-warning', 'true');
        url.searchParams.delete('room');
        url.hash = code ? 'room=' + code : '';
      } else {
        if (code) url.searchParams.set('room', code);
        else url.searchParams.delete('room');
        url.hash = '';
      }
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch (error) {
      /* 忽略 */
    }
  }

  function onlineWsUrl() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return protocol + '//' + window.location.host + '/ws';
  }

  function setEntryStatus(message, type = '') {
    els.onlineEntryStatus.textContent = message || '';
    els.onlineEntryStatus.className = 'online-entry-status' + (type ? ' is-' + type : '');
  }

  function setEntryBusy(busy, message = '') {
    online.entryBusy = busy;
    els.btnCreateRoom.disabled = busy;
    els.btnJoinRoom.disabled = busy;
    els.onlineName.disabled = busy;
    els.onlineRoomCode.disabled = busy;
    const createLabel = $('.btn-label', els.btnCreateRoom);
    if (createLabel) createLabel.textContent = busy ? (message || '正在连接…') : '创建新房间';
    els.btnJoinRoom.textContent = busy ? '请稍候' : '加入';
  }

  function showOnlineEntry(fromInvite = false) {
    if (online.room) {
      routeOnlineRoom();
      return;
    }
    online.currentView = 'entry';
    showScreen('online-entry');
    document.title = '在线联机 · 你画我猜';
    setEntryBusy(false);
    clearConnectTimeout();
    if (fromInvite) {
      const code = getRoomFromUrl();
      if (code) els.onlineRoomCode.value = code;
      setEntryStatus('你收到一个房间邀请，填好昵称就能加入。', 'info');
      requestAnimationFrame(() => els.onlineName.focus({ preventScroll: true }));
    } else if (online.status !== 'connecting') {
      setEntryStatus('');
    }
    if (!els.onlineName.value) els.onlineName.value = online.name || '';
  }

  function getOnlineName() {
    let name = String(els.onlineName.value || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 10);
    if (!name) {
      name = '玩家' + String(Math.floor(Math.random() * 90) + 10);
      els.onlineName.value = name;
    }
    online.name = name;
    writeStorage(ONLINE_NAME_KEY, name);
    return name;
  }

  function connectOnline(mode) {
    if (online.entryBusy) return;
    if (window.location.protocol === 'file:') {
      setEntryStatus('在线联机需要服务器。请用启动脚本打开，或使用部署后的公网地址。', 'error');
      return;
    }
    if (!('WebSocket' in window)) {
      setEntryStatus('当前浏览器不支持在线联机，请换一个浏览器。', 'error');
      return;
    }

    const name = getOnlineName();
    let code = '';
    if (mode === 'join') {
      code = String(els.onlineRoomCode.value || '').replace(/\D/g, '').slice(0, 4);
      if (code.length !== 4) {
        setEntryStatus('请输入 4 位房间码', 'error');
        els.onlineRoomCode.focus();
        return;
      }
    }

    online.pendingMode = mode;
    online.pendingCode = code;
    online.pendingName = name;
    online.manualClose = false;
    online.entryBusy = true;
    setEntryStatus('');
    setEntryBusy(true, mode === 'create' ? '正在创建房间…' : '正在加入房间…');
    openOnlineSocket(mode, code, false);
  }

  function openOnlineSocket(mode, code, reconnect) {
    destroyOnlineSocket();
    let ws;
    try {
      ws = new WebSocket(onlineWsUrl());
    } catch (error) {
      online.manualClose = false;
      online.entryBusy = false;
      setEntryBusy(false);
      setEntryStatus('连接不上服务器，请检查网络或服务器地址。', 'error');
      return;
    }

    online.ws = ws;
    online.status = reconnect ? 'reconnecting' : 'connecting';
    online.justJoined = true;
    const connectTimeout = setTimeout(() => {
      if (online.ws === ws && !online.room) {
        try {
          ws.close();
        } catch (error) {
          /* 忽略 */
        }
        if (!reconnect) {
          online.entryBusy = false;
          setEntryBusy(false);
          setEntryStatus('连接超时。请确认服务器正在运行，并且手机能访问这个网址。', 'error');
          online.status = 'closed';
        }
      }
    }, 12000);
    online.connectTimeout = connectTimeout;

    ws.onopen = () => {
      if (online.ws !== ws) return;
      const payload = {
        type: mode === 'create' ? 'create' : 'join',
        name: online.pendingName || online.name,
        token: online.token,
        room: code
      };
      if (mode === 'create') payload.config = localOnlineConfig();
      try {
        ws.send(JSON.stringify(payload));
      } catch (error) {
        ws.close();
      }
    };
    ws.onmessage = (event) => {
      if (online.ws !== ws) return;
      handleOnlineRaw(event.data);
    };
    ws.onerror = () => {
      /* onclose 会接手错误处理 */
    };
    ws.onclose = () => {
      if (online.ws !== ws) return;
      online.ws = null;
      clearConnectTimeout();
      if (online.manualClose) return;
      if (online.room) {
        scheduleOnlineReconnect();
        return;
      }
      online.entryBusy = false;
      setEntryBusy(false);
      online.status = 'closed';
      setEntryStatus('连接不上服务器，请检查网络和启动方式。', 'error');
    };
  }

  function attemptOnlineReconnect() {
    if (online.manualClose || !online.room) return;
    online.pendingMode = 'join';
    online.pendingCode = online.room.code;
    online.pendingName = online.name;
    online.pendingModeName = online.name;
    const ws = new WebSocket(onlineWsUrl());
    online.ws = ws;
    online.status = 'reconnecting';
    online.justJoined = true;
    const connectTimeout = setTimeout(() => {
      if (online.ws === ws) {
        try {
          ws.close();
        } catch (error) {
          /* 忽略 */
        }
      }
    }, 10000);
    online.connectTimeout = connectTimeout;

    ws.onopen = () => {
      if (online.ws !== ws) return;
      try {
        ws.send(JSON.stringify({
          type: 'join',
          name: online.name,
          token: online.token,
          room: online.room.code
        }));
      } catch (error) {
        ws.close();
      }
    };
    ws.onmessage = (event) => {
      if (online.ws !== ws) return;
      handleOnlineRaw(event.data);
    };
    ws.onerror = () => {};
    ws.onclose = () => {
      if (online.ws !== ws) return;
      online.ws = null;
      clearConnectTimeout();
      if (online.manualClose) return;
      scheduleOnlineReconnect();
    };
  }

  function scheduleOnlineReconnect() {
    if (online.manualClose || !online.room || online.reconnectTimer) return;
    online.status = 'reconnecting';
    stopOnlineTicker();
    online.canvasCancelStroke();
    if (online.currentView === 'game') {
      els.ogConnection.hidden = false;
      renderOnlineGame();
    } else if (online.currentView === 'lobby') {
      renderOnlineLobby();
      els.btnOnlineStart.disabled = true;
    } else if (online.currentView === 'final') {
      renderOnlineFinal();
      showToast('连接断开，正在重连…');
    }
    const delay = Math.min(1200 + online.reconnectAttempts * 700, 5000);
    online.reconnectAttempts += 1;
    online.reconnectTimer = setTimeout(() => {
      online.reconnectTimer = null;
      attemptOnlineReconnect();
    }, delay);
  }

  function clearConnectTimeout() {
    if (online.connectTimeout) {
      clearTimeout(online.connectTimeout);
      online.connectTimeout = null;
    }
  }

  function destroyOnlineSocket() {
    clearConnectTimeout();
    const ws = online.ws;
    online.ws = null;
    if (!ws) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onclose = null;
    ws.onerror = null;
    try {
      ws.close();
    } catch (error) {
      /* 忽略 */
    }
  }

  function sendOnline(data) {
    if (!online.ws || online.ws.readyState !== WebSocket.OPEN) return false;
    try {
      online.ws.send(JSON.stringify(data));
      return true;
    } catch (error) {
      return false;
    }
  }

  function handleOnlineRaw(raw) {
    let message;
    try {
      message = JSON.parse(raw);
    } catch (error) {
      return;
    }
    if (message && typeof message === 'object') handleOnlineMessage(message);
  }

  function handleOnlineMessage(message) {
    if (message.type === 'state') {
      handleOnlineState(message);
    } else if (message.type === 'error') {
      handleOnlineError(message);
    } else if (message.type === 'guess') {
      if (!online.game) return;
      if (message.turnIndex !== online.game.turnIndex) return;
      online.game.guesses = Array.isArray(online.game.guesses) ? online.game.guesses : [];
      const guess = message.guess;
      if (guess && !online.game.guesses.some((item) => item.at === guess.at && item.playerId === guess.playerId)) {
        online.game.guesses.push(guess);
        if (online.game.guesses.length > 30) online.game.guesses = online.game.guesses.slice(-30);
      }
      renderOnlineFeed();
    } else if (message.type === 'draw') {
      handleOnlineDrawMessage(message);
    } else if (message.type === 'canvas') {
      if (!online.game || message.turnIndex !== online.game.turnIndex) return;
      setOnlineCanvasActions(message.actions);
    } else if (message.type === 'left') {
      online.manualClose = true;
      resetOnlineState();
      showScreen('home');
      online.currentView = 'home';
    }
  }

  function handleOnlineState(message) {
    const room = message.room;
    const gameState = message.game;
    const you = message.you;
    if (!room || !you) return;

    clearConnectTimeout();
    if (online.reconnectTimer) {
      clearTimeout(online.reconnectTimer);
      online.reconnectTimer = null;
    }
    online.reconnectAttempts = 0;
    online.status = 'open';
    online.entryBusy = false;
    setEntryBusy(false);
    setEntryStatus('');
    online.room = room;
    online.game = gameState;
    online.you = you;
    online.name = you.name || online.name;
    els.onlineName.value = online.name;
    writeStorage(ONLINE_NAME_KEY, online.name);
    online.serverOffset = Number(message.serverNow || Date.now()) - Date.now();
    setRoomInUrl(room.code);
    document.title = '房间 ' + room.code + ' · 你画我猜';

    const becameHost = !online.previousHost && you.isHost;
    if (becameHost) {
      applyOnlineConfigToLocal(room.config);
    }
    online.previousHost = Boolean(you.isHost);
    if (online.justJoined && gameState && gameState.phase === 'choosing') {
      online.choiceLocked = false;
    }
    online.justJoined = false;
    online.starting = false;

    if (room.phase === 'lobby') {
      stopOnlineTicker();
      resetOnlineCanvas();
      showOnlineView('lobby');
      renderOnlineLobby();
    } else if (room.phase === 'playing') {
      prepareOnlineCanvasForState(gameState);
      showOnlineView('game');
      renderOnlineGame();
      startOnlineTicker();
    } else if (room.phase === 'finished') {
      stopOnlineTicker();
      showOnlineView('final');
      renderOnlineFinal();
    }
  }

  function handleOnlineError(message) {
    const code = message.code || 'ERROR';
    const text = message.message || '联机服务出了点问题';
    const fatalCodes = new Set([
      'ROOM_NOT_FOUND', 'ROOM_PLAYING', 'ROOM_FULL', 'BAD_ROOM', 'TOO_MANY_ROOMS',
      'ALREADY_IN_ROOM', 'BAD_TOKEN'
    ]);

    if (!online.room || fatalCodes.has(code)) {
      const wasInRoom = Boolean(online.room);
      online.manualClose = true;
      destroyOnlineSocket();
      online.room = null;
      online.game = null;
      online.you = null;
      online.status = 'closed';
      online.entryBusy = false;
      online.starting = false;
      stopOnlineTicker();
      setEntryBusy(false);
      clearRoomParam();
      showOnlineEntry(false);
      setEntryStatus(text, 'error');
      if (wasInRoom) showToast(text);
      return;
    }

    if (online.starting) {
      online.starting = false;
      renderOnlineLobby();
    }
    showToast(text);
  }

  function routeOnlineRoom() {
    if (!online.room) return;
    if (online.room.phase === 'lobby') {
      showOnlineView('lobby');
      renderOnlineLobby();
    } else if (online.room.phase === 'playing') {
      showOnlineView('game');
      renderOnlineGame();
    } else {
      showOnlineView('final');
      renderOnlineFinal();
    }
  }

  function showOnlineView(view) {
    const map = {
      entry: 'online-entry',
      lobby: 'online-lobby',
      game: 'online-game',
      final: 'online-final'
    };
    const screenName = map[view];
    if (!screenName) return;
    const target = document.getElementById('screen-' + screenName);
    const changed = online.currentView !== view || !target.classList.contains('is-active');
    if (changed) {
      showScreen(screenName);
      if (view === 'lobby') {
        els.onlineLobbyScroll.scrollTop = 0;
      }
      if (view === 'final') {
        const main = $('.final-main', els.screenOnlineFinal);
        if (main) main.scrollTop = 0;
      }
    }
    online.currentView = view;
    if (view === 'game') {
      requestOnlineResize();
    }
  }

  function resetOnlineState() {
    stopOnlineTicker();
    clearConnectTimeout();
    if (online.reconnectTimer) {
      clearTimeout(online.reconnectTimer);
      online.reconnectTimer = null;
    }
    online.room = null;
    online.game = null;
    online.you = null;
    online.status = 'idle';
    online.manualClose = true;
    online.reconnectAttempts = 0;
    online.starting = false;
    online.previousHost = false;
    online.choiceLocked = false;
    online.choiceSignature = '';
    online.canvasCancelStroke();
    resetOnlineCanvas();
    els.ogChoose.hidden = true;
    els.ogWait.hidden = true;
    els.ogResult.hidden = true;
    els.ogPaused.hidden = true;
    els.ogConnection.hidden = true;
    els.ogPeekOverlay.hidden = true;
    els.screenOnlineGame.classList.remove(
      'is-drawer', 'is-guesser', 'is-paused',
      'phase-choosing', 'phase-drawing', 'phase-result'
    );
    document.title = '你画我猜 · 在线联机 / 同屏版';
  }

  function leaveOnline() {
    closeSheet('sheet-online-leave');
    if (online.ws && online.ws.readyState === WebSocket.OPEN) {
      sendOnline({ type: 'leave' });
    }
    online.manualClose = true;
    destroyOnlineSocket();
    resetOnlineState();
    clearRoomParam();
    online.currentView = 'home';
    setEntryStatus('');
    showScreen('home');
  }

  function openOnlineLeaveSheet() {
    if (!online.room) {
      leaveOnline();
      return;
    }
    const isHost = Boolean(online.you && online.you.isHost);
    const playing = online.room.phase === 'playing';
    els.onlineLeaveTitle.textContent = '要离开房间吗？';
    if (isHost && playing) {
      els.onlineLeaveText.textContent = '你是房主。离开后房主会转给下一位在线玩家，这一局会继续进行。';
    } else if (isHost) {
      els.onlineLeaveText.textContent = '你是房主。离开后房主会转给另一位在线玩家。';
    } else if (playing) {
      els.onlineLeaveText.textContent = '离开后这一局还会继续，你的分数会保留。凭房间码和昵称可以回来。';
    } else {
      els.onlineLeaveText.textContent = '房间还会保留，凭房间码和昵称可以重新加入。';
    }
    openSheet('sheet-online-leave');
  }

  /* ---------- 大厅 ---------- */

  function localOnlineConfig() {
    return {
      seconds: state.settings.seconds,
      rounds: state.settings.rounds,
      bank: state.bank.slice()
    };
  }

  function applyOnlineConfigToLocal(config) {
    if (!config) return;
    online.applyingConfig = true;
    try {
      if ([60, 90, 120].includes(Number(config.seconds))) {
        state.settings.seconds = Number(config.seconds);
      }
      if ([1, 2, 3].includes(Number(config.rounds))) {
        state.settings.rounds = Number(config.rounds);
      }
      state.bank = Array.isArray(config.bank) ? config.bank.slice(0, MAX_BANK) : [];
      renderSettings();
      refreshBankUI();
      updateSetupUI();
      saveState();
    } finally {
      online.applyingConfig = false;
    }
  }

  function isOnlineHostLobby() {
    return Boolean(
      online.room &&
      online.room.phase === 'lobby' &&
      online.you &&
      online.you.isHost
    );
  }

  function isOnlineHostEditable() {
    return isOnlineHostLobby() && online.status === 'open';
  }

  function notifyLocalConfigChanged() {
    if (online.applyingConfig) return;
    if (!isOnlineHostEditable()) return;
    renderOnlineLobby();
    scheduleOnlineConfigSync();
  }

  function scheduleOnlineConfigSync() {
    if (!isOnlineHostEditable()) return;
    if (online.configSyncTimer) clearTimeout(online.configSyncTimer);
    online.configSyncTimer = setTimeout(() => {
      online.configSyncTimer = null;
      flushOnlineConfigSync();
    }, 70);
  }

  function flushOnlineConfigSync() {
    if (!isOnlineHostEditable()) return;
    if (online.configSyncTimer) {
      clearTimeout(online.configSyncTimer);
      online.configSyncTimer = null;
    }
    sendOnline({ type: 'config', config: localOnlineConfig() });
  }

  function onlineBankPreviewMarkup(bank) {
    const words = Array.isArray(bank) ? bank : [];
    if (!words.length) {
      return '<div class="bank-empty"><svg viewBox="0 0 24 24" width="17" height="17" fill="none"><path d="M12 8v5M12 16.5v.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/></svg><span>题库还是空的，房主正在挑词</span></div>';
    }
    const wordSet = new Set(words);
    const allPackWords = new Set(D.WORD_PACKS.flatMap((pack) => pack.words));
    const included = D.WORD_PACKS.filter((pack) => pack.words.every((word) => wordSet.has(word)));
    const customCount = words.filter((word) => !allPackWords.has(word)).length;
    const tags = [];
    included.slice(0, 3).forEach((pack) => {
      tags.push(
        '<span class="bank-pack-tag" style="background:' + pack.bg + ';color:' + pack.fg + '">' +
        '<i style="background:rgba(255,255,255,.55)">' + pack.mark + '</i>' +
        escapeHtml(pack.name) + '</span>'
      );
    });
    if (included.length > 3) {
      tags.push('<span class="bank-pack-tag" style="background:#eee8dc;color:#6e756d">+' + (included.length - 3) + ' 个词包</span>');
    }
    if (customCount > 0) {
      tags.push('<span class="bank-pack-tag" style="background:#f3e8d7;color:#855b24">自定义 ' + customCount + '</span>');
    }
    const visible = words.slice(0, 7);
    const more = words.length > visible.length
      ? '<span class="preview-more">+' + (words.length - visible.length) + ' 个</span>'
      : '';
    return '<div class="bank-packs">' + tags.join('') + '</div>' +
      '<div class="bank-preview-words">' +
      visible.map((word) => '<span class="preview-word">' + escapeHtml(word) + '</span>').join('') +
      more + '</div>';
  }

  function renderOnlineLobby() {
    const room = online.room;
    const you = online.you;
    if (!room || !you) return;

    const isHost = Boolean(you.isHost);
    const editable = isOnlineHostEditable();
    const config = isHost ? localOnlineConfig() : room.config;
    const connected = room.players.filter((player) => player.connected).length;
    const host = room.players.find((player) => player.id === room.hostId);

    els.lobbyCode.textContent = room.code;
    els.lobbyCodeTop.textContent = room.code;
    els.lobbyPlayerCount.textContent = room.players.length + ' / 8';
    els.lobbyBankCount.textContent = config.bank.length + ' 词';
    els.lobbyBankPreview.innerHTML = onlineBankPreviewMarkup(config.bank);
    els.lobbyBankActions.hidden = !isHost;
    els.btnLobbyEditBank.disabled = !editable;
    els.btnLobbyAiBank.disabled = !editable;
    els.lobbySecondsLabel.textContent = config.seconds + ' 秒';
    els.lobbyRoundsLabel.textContent = config.rounds + ' 轮';

    $$('#lobby-seconds-segment button').forEach((button) => {
      button.classList.toggle('is-active', Number(button.dataset.seconds) === config.seconds);
      button.disabled = !editable;
    });
    $$('#lobby-rounds-segment button').forEach((button) => {
      button.classList.toggle('is-active', Number(button.dataset.rounds) === config.rounds);
      button.disabled = !editable;
    });

    if (online.status !== 'open') {
      els.lobbyStatus.textContent = '正在重新连接房间…';
    } else if (isHost) {
      els.lobbyStatus.textContent = connected < 2
        ? '把房间码发给朋友，人齐就开画。'
        : '已经有 ' + connected + ' 位玩家在线，挑好词就可以开始。';
    } else {
      els.lobbyStatus.textContent = '等房主准备好，马上就能开画。';
    }

    els.lobbyHostHint.textContent = isHost
      ? '你是房主 · 可以修改题库和设置'
      : (host ? '房主是 ' + host.name : '等待房主');
    els.lobbyBankMeta.textContent = isHost
      ? '修改后会实时同步给所有人'
      : '房主正在准备这局的词';
    els.lobbyTip.textContent = isHost
      ? '分享链接后，朋友就能在不同网络加入。至少 6 个词、2 位在线玩家才能开局。'
      : '所有进度由服务器同步。房主开始后，你会自动进入画布。';

    renderOnlinePlayers();

    if (isHost) {
      els.btnOnlineStart.hidden = false;
      els.lobbyWaiting.hidden = true;
      let disabledText = '';
      if (online.starting) disabledText = '正在开局…';
      else if (online.status !== 'open') disabledText = '连接中…';
      else if (connected < 2) disabledText = '至少 2 人在线';
      else if (config.bank.length < MIN_BANK) disabledText = '题库至少 6 词';
      els.btnOnlineStart.disabled = Boolean(disabledText);
      els.btnOnlineStart.textContent = disabledText || '开始游戏';
      els.lobbyDockTitle.textContent = connected < 2 ? '等待玩家' : '可以开始了';
      els.lobbyDockSub.textContent = connected + ' 人在线 · ' + config.bank.length + ' 个词';
    } else {
      els.btnOnlineStart.hidden = true;
      els.lobbyWaiting.hidden = false;
      els.lobbyDockTitle.textContent = '等待房主';
      els.lobbyDockSub.textContent = connected + ' 人在线 · ' + config.bank.length + ' 个词';
    }
  }

  function renderOnlinePlayers() {
    const room = online.room;
    const you = online.you;
    if (!room || !you) return;
    els.lobbyPlayerList.innerHTML = '';
    const fragment = document.createDocumentFragment();
    room.players.forEach((player, index) => {
      const color = playerColor(index);
      const row = document.createElement('div');
      row.className = 'online-player-row';
      if (player.id === you.id) row.classList.add('is-self');
      if (!player.connected) row.classList.add('is-offline');

      const avatar = document.createElement('span');
      avatar.className = 'online-player-avatar';
      avatar.style.background = color.bg;
      avatar.style.color = color.fg;
      avatar.textContent = playerInitial(player.name, index);

      const name = document.createElement('span');
      name.className = 'online-player-name';
      name.textContent = player.name + (player.id === you.id ? '（你）' : '');

      row.append(avatar, name);

      if (player.id === room.hostId) {
        const badge = document.createElement('span');
        badge.className = 'online-host-badge';
        badge.textContent = '房主';
        row.appendChild(badge);
      }

      const stateLabel = document.createElement('span');
      stateLabel.className = 'online-player-state' + (player.connected ? '' : ' is-offline');
      stateLabel.textContent = player.connected ? '在线' : '离线';
      row.appendChild(stateLabel);
      fragment.appendChild(row);
    });
    els.lobbyPlayerList.appendChild(fragment);
  }

  function shareOnlineRoom() {
    if (!online.room) return;
    const url = new URL(window.location.href);
    if (isServeoHost()) {
      url.searchParams.set('serveo-skip-browser-warning', 'true');
      url.searchParams.delete('room');
      url.hash = 'room=' + online.room.code;
    } else {
      url.searchParams.set('room', online.room.code);
      url.hash = '';
    }
    const link = url.toString();
    const shareData = {
      title: '你画我猜 · 房间 ' + online.room.code,
      text: '来玩你画我猜！房间码 ' + online.room.code,
      url: link
    };
    if (navigator.share) {
      navigator.share(shareData).catch((error) => {
        if (!error || error.name !== 'AbortError') copyText(link);
      });
    } else {
      copyText(link);
    }
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        showToast('邀请链接已复制');
        return;
      }
    } catch (error) {
      /* 使用后备方案 */
    }
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
      showToast('邀请链接已复制');
    } catch (error) {
      showToast('复制失败，请手动复制浏览器地址');
    }
  }

  /* ---------- 游戏 ---------- */

  function prepareOnlineCanvasForState(gameState) {
    if (!gameState) return;
    const key = String(gameState.turnIndex);
    if (Array.isArray(gameState.canvas)) {
      online.canvas.turnKey = key;
      setOnlineCanvasActions(gameState.canvas);
      return;
    }
    if (key !== online.canvas.turnKey) {
      online.canvas.turnKey = key;
      setOnlineCanvasActions([]);
    }
  }

  function renderOnlineGame() {
    const gameState = online.game;
    const room = online.room;
    const you = online.you;
    if (!gameState || !room || !you) return;

    const isDrawer = gameState.drawerId === you.id;
    const isHost = Boolean(you.isHost);
    const drawer = room.players.find((player) => player.id === gameState.drawerId);
    const phase = gameState.phase;
    hideOnlinePeek();

    els.screenOnlineGame.classList.toggle('is-drawer', isDrawer);
    els.screenOnlineGame.classList.toggle('is-guesser', !isDrawer);
    els.screenOnlineGame.classList.toggle('is-paused', Boolean(gameState.paused));
    ['choosing', 'drawing', 'result'].forEach((item) => {
      els.screenOnlineGame.classList.toggle('phase-' + item, phase === item);
    });

    els.ogRoomCode.textContent = room.code;
    els.ogProgress.textContent = '第 ' + gameState.round + ' 轮 · ' +
      (gameState.turnIndex + 1) + ' / ' + gameState.totalTurns;
    els.ogRole.textContent = isDrawer
      ? '你是画手'
      : '画手：' + (drawer ? drawer.name : '未知');

    els.ogChoose.hidden = true;
    els.ogWait.hidden = true;
    els.ogResult.hidden = true;
    els.ogPaused.hidden = true;
    els.ogPeekOverlay.hidden = true;
    els.ogConnection.hidden = online.status === 'open';

    const canGuess = !isDrawer && phase === 'drawing' && !gameState.paused;
    els.ogGuessForm.hidden = !canGuess;
    els.ogTools.hidden = !(isDrawer && phase === 'drawing');
    els.ogPeek.hidden = !(isDrawer && phase === 'drawing' && gameState.yourWord);
    els.ogPeekWord.textContent = gameState.yourWord || '';
    els.ogHostSkip.hidden = !(isHost && (phase === 'choosing' || phase === 'drawing'));

    if (phase === 'choosing') {
      if (isDrawer) {
        els.ogChoose.hidden = false;
        renderOnlineChoices(gameState.options || [], gameState);
      } else {
        els.ogWait.hidden = false;
        const color = playerColor(Math.max(0, room.players.findIndex((player) => player.id === gameState.drawerId)));
        els.ogWaitAvatar.textContent = drawer ? playerInitial(drawer.name, room.players.indexOf(drawer)) : '?';
        els.ogWaitAvatar.style.background = color.bg;
        els.ogWaitAvatar.style.color = color.fg;
        els.ogWaitName.textContent = drawer ? drawer.name : '画手';
      }
    } else if (phase === 'drawing') {
      renderOnlineFeed();
    } else if (phase === 'result') {
      renderOnlineResult(gameState);
      els.ogNext.hidden = !isHost;
    }

    if (gameState.paused && (phase === 'choosing' || phase === 'drawing')) {
      els.ogPaused.hidden = false;
      els.ogPausedSkip.hidden = !isHost;
    }

    els.ogGuessInput.disabled = online.status !== 'open' || gameState.paused;
    els.ogGuessSend.disabled = online.status !== 'open' || gameState.paused;
    renderOnlineScores();
    renderOnlineFeed();
    updateOnlineClock();
    requestOnlineResize();
  }

  function renderOnlineChoices(options, gameState) {
    const signature = gameState.turnIndex + ':' + options.join('|');
    if (online.choiceSignature !== signature) {
      online.choiceSignature = signature;
      online.choiceLocked = false;
      els.ogWordOptions.innerHTML = '';
      const fragment = document.createDocumentFragment();
      options.forEach((word, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'online-word-option';
        button.dataset.index = String(index);
        button.innerHTML =
          '<span class="word-index">' + String(index + 1).padStart(2, '0') + '</span>' +
          '<strong>' + escapeHtml(word) + '</strong>';
        button.addEventListener('click', () => chooseOnlineWord(index, word, button));
        fragment.appendChild(button);
      });
      els.ogWordOptions.appendChild(fragment);
    }
    $$('.online-word-option', els.ogWordOptions).forEach((button) => {
      button.disabled = online.choiceLocked;
    });
  }

  function chooseOnlineWord(index, word, button) {
    if (online.choiceLocked || !online.game || online.game.phase !== 'choosing') return;
    online.choiceLocked = true;
    $$('.online-word-option', els.ogWordOptions).forEach((item) => {
      item.disabled = true;
    });
    if (!sendOnline({ type: 'choose_word', index })) {
      online.choiceLocked = false;
      $$('.online-word-option', els.ogWordOptions).forEach((item) => {
        item.disabled = false;
      });
      showToast('连接断开，正在重连…');
      return;
    }
    if (button) button.classList.add('is-chosen');
    void word;
  }

  function renderOnlineScores() {
    const gameState = online.game;
    const room = online.room;
    if (!gameState || !room) return;
    els.ogScores.innerHTML = '';
    const fragment = document.createDocumentFragment();
    room.players.forEach((player, index) => {
      const color = playerColor(index);
      const chip = document.createElement('span');
      chip.className = 'online-score-chip' + (player.id === gameState.drawerId ? ' is-drawer' : '');
      const avatar = document.createElement('b');
      avatar.style.background = color.bg;
      avatar.style.color = color.fg;
      avatar.textContent = playerInitial(player.name, index);
      const name = document.createElement('span');
      name.textContent = player.name;
      const score = document.createElement('em');
      score.textContent = (gameState.scores && gameState.scores[player.id]) || 0;
      chip.append(avatar, name, score);
      fragment.appendChild(chip);
    });
    els.ogScores.appendChild(fragment);
  }

  function renderOnlineFeed() {
    const gameState = online.game;
    if (!gameState) return;
    const isDrawer = online.you && gameState.drawerId === online.you.id;
    const guesses = Array.isArray(gameState.guesses) ? gameState.guesses.slice(-12) : [];
    els.ogFeedLabel.textContent = isDrawer ? '他们在猜' : '抢答区';
    els.ogFeedCount.textContent = guesses.length ? guesses.length + ' 条' : '';
    els.ogFeed.innerHTML = '';
    if (!guesses.length) {
      const empty = document.createElement('div');
      empty.className = 'online-feed-empty';
      empty.textContent = isDrawer ? '还没有人猜，继续画。' : '第一个猜中的人 +2 分，试试看。';
      els.ogFeed.appendChild(empty);
      return;
    }
    const fragment = document.createDocumentFragment();
    guesses.forEach((guess) => {
      const item = document.createElement('div');
      item.className = 'online-guess' + (guess.correct ? ' is-correct' : '');
      const name = document.createElement('b');
      name.textContent = guess.name;
      const text = document.createElement('span');
      text.textContent = guess.text;
      item.append(name, text);
      fragment.appendChild(item);
    });
    els.ogFeed.appendChild(fragment);
    els.ogFeed.scrollTop = els.ogFeed.scrollHeight;
  }

  function renderOnlineResult(gameState) {
    const result = gameState.result || {};
    const isCorrect = result.outcome === 'correct';
    const isSkipped = result.outcome === 'skipped';
    const room = online.room;
    const drawer = room ? room.players.find((player) => player.id === gameState.drawerId) : null;

    els.ogResult.classList.toggle('is-miss', !isCorrect);
    els.ogResult.classList.remove('is-skip');
    if (isCorrect) {
      els.ogResultIcon.innerHTML = '✓';
      els.ogResultKicker.textContent = 'NICE ONE';
      els.ogResultTitle.textContent = '猜中了！';
      els.ogResultSub.textContent = (result.guesserName || '有人') + ' 抢先答对';
    } else if (isSkipped) {
      els.ogResult.classList.add('is-skip');
      els.ogResultIcon.innerHTML = '—';
      els.ogResultKicker.textContent = 'SKIPPED';
      els.ogResultTitle.textContent = '本轮跳过';
      els.ogResultSub.textContent = '房主结束了这一轮';
    } else {
      els.ogResultIcon.innerHTML = '<svg viewBox="0 0 24 24" width="27" height="27" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="2"/><path d="M12 7.5V12l3 2" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      els.ogResultKicker.textContent = 'TIME’S UP';
      els.ogResultTitle.textContent = '时间到！';
      els.ogResultSub.textContent = '这一轮没人猜中';
    }
    els.ogResultWord.textContent = result.word || '未选词';
    if (isCorrect) {
      els.ogResultPoints.innerHTML =
        '<span class="point-chip is-plus">' + escapeHtml(drawer ? drawer.name : '画手') + ' +1 画手</span>' +
        '<span class="point-chip is-plus">' + escapeHtml(result.guesserName || '猜中者') + ' +2 猜中</span>';
    } else {
      els.ogResultPoints.innerHTML = '<span class="point-chip is-zero">本轮无人得分</span>';
    }
    els.ogResult.hidden = false;
    els.ogNext.hidden = !(online.you && online.you.isHost);
    updateOnlineClock();
  }

  function startOnlineTicker() {
    if (online.timerId) return;
    online.timerId = setInterval(updateOnlineClock, 180);
    updateOnlineClock();
  }

  function stopOnlineTicker() {
    if (online.timerId) {
      clearInterval(online.timerId);
      online.timerId = null;
    }
  }

  function updateOnlineClock() {
    const gameState = online.game;
    if (!gameState || !online.room) return;
    const phase = gameState.phase;
    const now = Date.now() + online.serverOffset;
    let total = 0;
    let remaining = null;
    let unit = 's';
    let warning = false;

    if (phase === 'choosing') {
      total = 30000;
      unit = '选';
      if (gameState.paused) {
        remaining = Math.max(0, Number(gameState.pausedRemaining) || 0);
      } else if (gameState.pickEndsAt) {
        remaining = Math.max(0, gameState.pickEndsAt - now);
      }
      warning = remaining !== null && remaining <= 10000;
    } else if (phase === 'drawing') {
      total = Number(online.room.config.seconds || 60) * 1000;
      if (gameState.paused) {
        remaining = Math.max(0, Number(gameState.pausedRemaining) || 0);
      } else if (gameState.endsAt) {
        remaining = Math.max(0, gameState.endsAt - now);
      }
      warning = remaining !== null && remaining <= 10000;
    } else if (phase === 'result') {
      total = 5000;
      if (gameState.nextAt) remaining = Math.max(0, gameState.nextAt - now);
    }

    if (remaining === null) {
      els.ogTimer.textContent = '—';
      els.ogTimerUnit.textContent = '';
      els.ogProgressBar.style.width = '0%';
      els.ogProgressBar.classList.remove('is-warning');
      els.ogTimerPill.classList.remove('is-warning', 'is-paused');
      return;
    }

    const seconds = Math.ceil(remaining / 1000);
    els.ogTimer.textContent = String(seconds);
    els.ogTimerUnit.textContent = unit;
    els.ogTimerPill.classList.toggle('is-warning', warning);
    els.ogTimerPill.classList.toggle('is-paused', Boolean(gameState.paused));
    els.ogProgressBar.classList.toggle('is-warning', warning);
    const ratio = total > 0 ? Math.max(0, Math.min(1, remaining / total)) : 0;
    els.ogProgressBar.style.width = (ratio * 100).toFixed(2) + '%';
    els.ogTimerPill.setAttribute('aria-label', '剩余 ' + seconds + ' 秒');

    if (phase === 'result') {
      const countdown = seconds > 0 ? seconds + ' 秒后进入下一轮' : '即将进入下一轮…';
      els.ogNextCountdown.textContent = countdown;
    } else {
      els.ogNextCountdown.textContent = '';
    }
  }

  /* ---------- 结算 ---------- */

  function renderOnlineFinal() {
    const room = online.room;
    const gameState = online.game;
    const you = online.you;
    if (!room || !gameState || !you) return;
    const sorted = room.players
      .map((player, index) => ({
        id: player.id,
        name: player.name,
        index,
        score: (gameState.scores && gameState.scores[player.id]) || 0
      }))
      .sort((a, b) => b.score - a.score || a.index - b.index);
    const maxScore = sorted.length ? sorted[0].score : 0;
    const winners = maxScore > 0 ? sorted.filter((player) => player.score === maxScore) : [];
    const winnerLabel = $('.winner-card > span', els.screenOnlineFinal);

    els.onlineFinalKicker.textContent = 'GAME OVER · 房间 ' + room.code;
    if (winnerLabel) winnerLabel.textContent = maxScore > 0 ? '本局冠军' : '本局总结';
    if (!maxScore) {
      els.onlineWinnerName.textContent = '快乐第一';
      els.onlineWinnerScore.textContent = '0 分';
      els.onlineFinalSub.textContent = '这一局全员陪跑，但气氛已经赢了';
    } else if (winners.length === 1) {
      els.onlineWinnerName.textContent = winners[0].name;
      els.onlineWinnerScore.textContent = maxScore + ' 分';
      els.onlineFinalSub.textContent = '恭喜 ' + winners[0].name + ' 拿下第一';
    } else {
      els.onlineWinnerName.textContent = winners.map((player) => player.name).join('、');
      els.onlineWinnerScore.textContent = maxScore + ' 分 · 并列';
      els.onlineFinalSub.textContent = '恭喜 ' + winners.map((player) => player.name).join('、') + ' 并列第一';
    }

    els.onlineFinalList.innerHTML = '';
    const fragment = document.createDocumentFragment();
    let displayRank = 1;
    sorted.forEach((player, index) => {
      if (index > 0 && player.score !== sorted[index - 1].score) displayRank = index + 1;
      const color = playerColor(player.index);
      const row = document.createElement('div');
      row.className = 'final-row';
      const width = maxScore > 0 ? Math.max(4, (player.score / maxScore) * 100) : 0;
      row.innerHTML =
        '<span class="final-rank">' + displayRank + '</span>' +
        '<span class="final-avatar" style="background:' + color.bg + ';color:' + color.fg + '">' +
        escapeHtml(playerInitial(player.name, player.index)) + '</span>' +
        '<span class="final-name-wrap">' +
        '<span class="final-name-line"><span class="final-name">' + escapeHtml(player.name) + '</span>' +
        '<span class="final-score">' + player.score + ' 分</span></span>' +
        '<span class="final-bar"><span style="width:' + width + '%"></span></span>' +
        '</span>';
      fragment.appendChild(row);
    });
    els.onlineFinalList.appendChild(fragment);

    const isHost = Boolean(you.isHost);
    els.btnOnlineAgain.hidden = !isHost;
    els.onlineFinalWait.hidden = isHost;
    els.btnOnlineAgain.disabled = online.status !== 'open';
    els.onlineFinalKicker.textContent = 'GAME OVER · 房间 ' + room.code;
  }

  /* ---------- 在线画布 ---------- */

  function renderOnlineColors() {
    els.ogColors.innerHTML = '';
    COLORS.forEach((color) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'color-dot' + (online.canvas.color === color.hex ? ' is-active' : '');
      button.dataset.color = color.hex;
      button.style.setProperty('--dot', color.hex);
      button.setAttribute('aria-label', color.name + '画笔');
      button.setAttribute('aria-pressed', online.canvas.color === color.hex ? 'true' : 'false');
      button.addEventListener('click', () => {
        online.canvas.color = color.hex;
        online.canvas.eraser = false;
        updateOnlineToolStates();
      });
      els.ogColors.appendChild(button);
    });
  }

  function updateOnlineToolStates() {
    $$('.color-dot', els.ogColors).forEach((button) => {
      const active = !online.canvas.eraser && button.dataset.color === online.canvas.color;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    $$('#og-sizes button').forEach((button) => {
      button.classList.toggle('is-active', Number(button.dataset.size) === online.canvas.size);
    });
    els.ogEraser.classList.toggle('is-active', online.canvas.eraser);
    els.ogEraser.setAttribute('aria-pressed', online.canvas.eraser ? 'true' : 'false');
  }

  function initOnlineCanvas() {
    online.canvas.resizeRaf = 0;
    const canvas = els.onlineCanvas;
    canvas.addEventListener('pointerdown', onlinePointerDown);
    canvas.addEventListener('pointermove', onlinePointerMove);
    canvas.addEventListener('pointerup', onlinePointerUp);
    canvas.addEventListener('pointercancel', onlinePointerUp);
    canvas.addEventListener('lostpointercapture', onlinePointerUp);
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());

    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(() => requestOnlineResize());
      observer.observe(els.onlineCanvasWrap);
    } else {
      window.addEventListener('resize', requestOnlineResize);
    }
  }

  function requestOnlineResize() {
    if (online.canvas.resizeRaf) cancelAnimationFrame(online.canvas.resizeRaf);
    online.canvas.resizeRaf = requestAnimationFrame(() => {
      online.canvas.resizeRaf = 0;
      resizeOnlineCanvas();
    });
  }

  function resizeOnlineCanvas() {
    if (!els.onlineCanvas || !els.onlineCanvasWrap) return;
    const rect = els.onlineCanvasWrap.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const width = Math.round(rect.width * dpr);
    const height = Math.round(rect.height * dpr);
    if (els.onlineCanvas.width !== width || els.onlineCanvas.height !== height) {
      els.onlineCanvas.width = width;
      els.onlineCanvas.height = height;
    }
    els.onlineCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    redrawOnlineCanvas();
  }

  function onlineCanvasSize() {
    return {
      width: els.onlineCanvas.clientWidth || 1,
      height: els.onlineCanvas.clientHeight || 1
    };
  }

  function setOnlineCanvasActions(actions) {
    online.canvas.actions = Array.isArray(actions) ? actions : [];
    online.canvas.current = null;
    onlineCanvasCancelFlush();
    redrawOnlineCanvas();
  }

  function resetOnlineCanvas() {
    online.canvas.actions = [];
    online.canvas.current = null;
    online.canvas.pointerId = null;
    online.canvas.pending = [];
    online.canvas.strokeId = null;
    online.canvas.turnKey = '';
    onlineCanvasCancelFlush();
    const ctx = els.onlineCtx;
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, els.onlineCanvas.width, els.onlineCanvas.height);
  }

  function onlineConfigureContext(stroke) {
    const ctx = els.onlineCtx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = stroke.erase ? stroke.size * 3.8 : stroke.size;
    ctx.globalCompositeOperation = stroke.erase ? 'destination-out' : 'source-over';
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
  }

  function onlineDrawDot(stroke, point) {
    const size = onlineCanvasSize();
    const ctx = els.onlineCtx;
    onlineConfigureContext(stroke);
    ctx.beginPath();
    ctx.arc(point[0] * size.width, point[1] * size.height, (stroke.erase ? stroke.size * 3.8 : stroke.size) / 2, 0, Math.PI * 2);
    ctx.fill();
  }

  function onlineDrawSegment(stroke, from, to) {
    const size = onlineCanvasSize();
    const ctx = els.onlineCtx;
    onlineConfigureContext(stroke);
    ctx.beginPath();
    ctx.moveTo(from[0] * size.width, from[1] * size.height);
    ctx.lineTo(to[0] * size.width, to[1] * size.height);
    ctx.stroke();
  }

  function onlineDrawFullStroke(stroke) {
    if (!stroke.points || !stroke.points.length) return;
    if (stroke.points.length === 1) {
      onlineDrawDot(stroke, stroke.points[0]);
      return;
    }
    const size = onlineCanvasSize();
    const ctx = els.onlineCtx;
    onlineConfigureContext(stroke);
    ctx.beginPath();
    ctx.moveTo(stroke.points[0][0] * size.width, stroke.points[0][1] * size.height);
    for (let index = 1; index < stroke.points.length; index += 1) {
      ctx.lineTo(stroke.points[index][0] * size.width, stroke.points[index][1] * size.height);
    }
    ctx.stroke();
  }

  function redrawOnlineCanvas() {
    if (!els.onlineCtx) return;
    const size = onlineCanvasSize();
    const ctx = els.onlineCtx;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, size.width, size.height);
    online.canvas.actions.forEach((action) => {
      if (action.type === 'clear') {
        ctx.clearRect(0, 0, size.width, size.height);
      } else if (action.type === 'stroke') {
        onlineDrawFullStroke(action);
      }
    });
    ctx.globalCompositeOperation = 'source-over';
  }

  function canDrawOnline() {
    return Boolean(
      online.status === 'open' &&
      online.you &&
      online.you.isDrawer &&
      online.game &&
      online.game.phase === 'drawing' &&
      !online.game.paused &&
      online.currentView === 'game'
    );
  }

  function onlinePointerPosition(event) {
    const rect = els.onlineCanvas.getBoundingClientRect();
    return [
      Math.round(Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * 10000) / 10000,
      Math.round(Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) * 10000) / 10000
    ];
  }

  function onlinePointerDown(event) {
    if (!canDrawOnline()) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (online.canvas.pointerId !== null) return;
    event.preventDefault();
    online.canvas.pointerId = event.pointerId;
    try {
      els.onlineCanvas.setPointerCapture(event.pointerId);
    } catch (error) {
      /* 忽略 */
    }
    const point = onlinePointerPosition(event);
    online.canvas.seq += 1;
    const strokeId = 's' + Date.now().toString(36) + '-' + online.canvas.seq;
    const stroke = {
      type: 'stroke',
      id: strokeId,
      color: online.canvas.color,
      size: online.canvas.size,
      erase: online.canvas.eraser,
      points: [point]
    };
    online.canvas.actions.push(stroke);
    online.canvas.current = stroke;
    online.canvas.strokeId = strokeId;
    online.canvas.pending = [];
    onlineDrawDot(stroke, point);
    sendOnline({
      type: 'draw',
      strokeId,
      color: stroke.color,
      size: stroke.size,
      erase: stroke.erase,
      start: true,
      end: false,
      points: [point]
    });
  }

  function onlinePointerMove(event) {
    if (online.canvas.pointerId === null || event.pointerId !== online.canvas.pointerId || !online.canvas.current) return;
    event.preventDefault();
    const events = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [event];
    if (!events.length) events.push(event);
    events.forEach((item) => {
      const point = onlinePointerPosition(item);
      const points = online.canvas.current.points;
      const previous = points[points.length - 1];
      if (!previous) return;
      const dx = point[0] - previous[0];
      const dy = point[1] - previous[1];
      if (dx * dx + dy * dy < 0.000004) return;
      points.push(point);
      online.canvas.pending.push(point);
      onlineDrawSegment(online.canvas.current, previous, point);
    });
    scheduleOnlineFlush();
  }

  function onlinePointerUp(event) {
    if (online.canvas.pointerId === null) return;
    if (event && event.pointerId !== undefined && event.pointerId !== online.canvas.pointerId) return;
    try {
      if (els.onlineCanvas.hasPointerCapture && els.onlineCanvas.hasPointerCapture(online.canvas.pointerId)) {
        els.onlineCanvas.releasePointerCapture(online.canvas.pointerId);
      }
    } catch (error) {
      /* 忽略 */
    }
    flushOnlinePending(true);
    online.canvas.pointerId = null;
    online.canvas.current = null;
    online.canvas.strokeId = null;
    els.onlineCtx.globalCompositeOperation = 'source-over';
  }

  function scheduleOnlineFlush() {
    if (online.canvas.flushTimer) return;
    online.canvas.flushTimer = setTimeout(() => {
      online.canvas.flushTimer = null;
      flushOnlinePending(false);
    }, 38);
  }

  function flushOnlinePending(end) {
    const points = online.canvas.pending;
    online.canvas.pending = [];
    if (!points.length && !end) return;
    if (!online.canvas.strokeId) return;
    sendOnline({
      type: 'draw',
      strokeId: online.canvas.strokeId,
      color: online.canvas.color,
      size: online.canvas.size,
      erase: online.canvas.eraser,
      start: false,
      end: Boolean(end),
      points
    });
  }

  function onlineCanvasCancelFlush() {
    if (online.canvas.flushTimer) {
      clearTimeout(online.canvas.flushTimer);
      online.canvas.flushTimer = null;
    }
  }

  online.canvasCancelStroke = function () {
    onlineCanvasCancelFlush();
    online.canvas.pending = [];
    online.canvas.current = null;
    online.canvas.pointerId = null;
    online.canvas.strokeId = null;
    if (els.onlineCtx) els.onlineCtx.globalCompositeOperation = 'source-over';
  };

  function handleOnlineDrawMessage(message) {
    if (!online.game || online.game.phase !== 'drawing' || message.turnIndex !== online.game.turnIndex) return;
    if (online.you && message.playerId === online.you.id) return;
    let stroke = null;
    if (message.start) {
      stroke = {
        type: 'stroke',
        id: message.strokeId,
        color: message.color || '#20312A',
        size: message.size || 7,
        erase: Boolean(message.erase),
        points: []
      };
      online.canvas.actions.push(stroke);
      online.canvas.current = stroke;
    } else {
      stroke = online.canvas.actions.find((item) => item.type === 'stroke' && item.id === message.strokeId) || null;
    }
    if (!stroke) return;
    const points = Array.isArray(message.points) ? message.points : [];
    points.forEach((point) => {
      const previous = stroke.points[stroke.points.length - 1];
      stroke.points.push(point);
      if (!previous) onlineDrawDot(stroke, point);
      else onlineDrawSegment(stroke, previous, point);
    });
    if (message.end) online.canvas.current = null;
    if (els.onlineCtx) els.onlineCtx.globalCompositeOperation = 'source-over';
  }

  function showOnlinePeek() {
    if (!canDrawOnline() || !online.game || !online.game.yourWord) return;
    els.ogPeekWord.textContent = online.game.yourWord;
    els.ogPeekOverlay.hidden = false;
    els.ogPeek.classList.add('is-peeking');
  }

  function hideOnlinePeek() {
    els.ogPeekOverlay.hidden = true;
    els.ogPeek.classList.remove('is-peeking');
  }

  /* ---------- 事件绑定 ---------- */

  function bindOnlineEvents() {
    els.btnOnlinePlay.addEventListener('click', () => showOnlineEntry(false));
    els.btnOnlineEntryHome.addEventListener('click', () => {
      destroyOnlineSocket();
      online.status = 'idle';
      setEntryBusy(false);
      clearRoomParam();
      showScreen('home');
      online.currentView = 'home';
      document.title = '你画我猜 · 在线联机 / 同屏版';
    });

    els.btnCreateRoom.addEventListener('click', () => connectOnline('create'));
    els.btnJoinRoom.addEventListener('click', () => connectOnline('join'));
    els.onlineName.addEventListener('input', () => {
      online.name = els.onlineName.value;
      writeStorage(ONLINE_NAME_KEY, online.name);
    });
    els.onlineName.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        connectOnline('create');
      }
    });
    els.onlineRoomCode.addEventListener('input', () => {
      els.onlineRoomCode.value = els.onlineRoomCode.value.replace(/\D/g, '').slice(0, 4);
      setEntryStatus('');
    });
    els.onlineRoomCode.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        connectOnline('join');
      }
    });

    els.btnShareRoom.addEventListener('click', shareOnlineRoom);
    els.btnCopyInvite.addEventListener('click', shareOnlineRoom);
    els.btnLobbyEditBank.addEventListener('click', () => {
      if (!isOnlineHostEditable()) return;
      renderBankWords();
      renderPackList();
      openSheet('sheet-bank');
    });
    els.btnLobbyAiBank.addEventListener('click', () => {
      if (!isOnlineHostEditable()) return;
      openAiSheet();
    });

    els.lobbySecondsSegment.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-seconds]');
      if (!button || !isOnlineHostEditable()) return;
      state.settings.seconds = Number(button.dataset.seconds);
      renderSettings();
      updateSetupUI();
      saveState();
      renderOnlineLobby();
      scheduleOnlineConfigSync();
    });
    els.lobbyRoundsSegment.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-rounds]');
      if (!button || !isOnlineHostEditable()) return;
      state.settings.rounds = Number(button.dataset.rounds);
      renderSettings();
      updateSetupUI();
      saveState();
      renderOnlineLobby();
      scheduleOnlineConfigSync();
    });

    els.btnOnlineStart.addEventListener('click', () => {
      if (!isOnlineHostEditable() || online.starting) return;
      flushOnlineConfigSync();
      online.starting = true;
      renderOnlineLobby();
      if (!sendOnline({ type: 'start' })) {
        online.starting = false;
        renderOnlineLobby();
        showToast('连接断开，正在重连…');
      }
    });

    els.ogGuessForm.addEventListener('submit', (event) => {
      event.preventDefault();
      submitOnlineGuess();
    });
    els.ogSizes.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-size]');
      if (!button) return;
      online.canvas.size = Number(button.dataset.size);
      updateOnlineToolStates();
    });
    els.ogEraser.addEventListener('click', () => {
      online.canvas.eraser = !online.canvas.eraser;
      updateOnlineToolStates();
    });
    els.ogUndo.addEventListener('click', () => {
      if (!canDrawOnline()) return;
      sendOnline({ type: 'canvas_undo' });
    });
    els.ogClear.addEventListener('click', () => {
      if (!canDrawOnline()) return;
      sendOnline({ type: 'canvas_clear' });
    });

    els.ogPeek.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      try {
        els.ogPeek.setPointerCapture(event.pointerId);
      } catch (error) {
        /* 忽略 */
      }
      showOnlinePeek();
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) => {
      els.ogPeek.addEventListener(type, hideOnlinePeek);
    });
    els.ogPeek.addEventListener('keydown', (event) => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        showOnlinePeek();
      }
    });
    els.ogPeek.addEventListener('keyup', (event) => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        hideOnlinePeek();
      }
    });
    els.ogPeek.addEventListener('contextmenu', (event) => event.preventDefault());

    els.ogHostSkip.addEventListener('click', () => {
      if (!online.you || !online.you.isHost) return;
      if (window.confirm('跳过这一轮？')) {
        sendOnline({ type: 'skip' });
      }
    });
    els.ogPausedSkip.addEventListener('click', () => {
      if (!online.you || !online.you.isHost) return;
      if (window.confirm('跳过这一轮？')) sendOnline({ type: 'skip' });
    });
    els.ogNext.addEventListener('click', () => {
      if (!online.you || !online.you.isHost) return;
      sendOnline({ type: 'next' });
    });
    els.btnOnlineAgain.addEventListener('click', () => {
      if (!online.you || !online.you.isHost || online.status !== 'open') return;
      sendOnline({ type: 'again' });
    });

    $$('[data-online-exit]').forEach((button) => {
      button.addEventListener('click', openOnlineLeaveSheet);
    });
    els.btnConfirmOnlineLeave.addEventListener('click', leaveOnline);

    window.addEventListener('beforeunload', () => {
      if (online.ws) {
        try {
          online.ws.close();
        } catch (error) {
          /* 忽略 */
        }
      }
    });
    window.addEventListener('offline', () => {
      if (online.room) showToast('网络断开了，正在尝试重连…');
    });
  }

  function clearRoomParam() {
    setRoomInUrl('');
  }

  function submitOnlineGuess() {
    if (!online.game || online.game.phase !== 'drawing') return;
    if (online.you && online.game.drawerId === online.you.id) return;
    const text = String(els.ogGuessInput.value || '').trim().slice(0, 30);
    if (!text) return;
    if (!sendOnline({ type: 'guess', text })) {
      showToast('连接断开，正在重连…');
      return;
    }
    els.ogGuessInput.value = '';
    els.ogGuessInput.focus();
  }

  /* =========================================================
     事件绑定
     ========================================================= */

  function bindEvents() {
    els.btnEnterSetup.addEventListener('click', () => {
      updateSetupUI();
      showScreen('setup');
    });
    els.btnSetupHome.addEventListener('click', goHome);
    els.btnRules.addEventListener('click', () => openSheet('sheet-rules'));
    els.btnAddPlayer.addEventListener('click', addPlayer);

    els.btnEditBank.addEventListener('click', () => {
      renderBankWords();
      renderPackList();
      openSheet('sheet-bank');
    });
    els.btnAiBank.addEventListener('click', openAiSheet);

    els.secondsSegment.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-seconds]');
      if (!button) return;
      state.settings.seconds = Number(button.dataset.seconds);
      renderSettings();
      updateSetupUI();
      saveState();
      notifyLocalConfigChanged();
    });
    els.roundsSegment.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-rounds]');
      if (!button) return;
      state.settings.rounds = Number(button.dataset.rounds);
      renderSettings();
      updateSetupUI();
      saveState();
      notifyLocalConfigChanged();
    });

    els.btnStartGame.addEventListener('click', startGame);
    els.btnReady.addEventListener('click', prepareWordChoices);

    els.wordOptions.addEventListener('click', (event) => {
      const button = event.target.closest('.word-option');
      if (!button || button.disabled) return;
      const index = Number(button.dataset.index);
      const word = game && game.pendingChoices ? game.pendingChoices[index] : null;
      if (word) chooseWord(word, button);
    });

    els.btnEraser.addEventListener('click', () => {
      draw.eraser = !draw.eraser;
      updateToolStates();
    });

    els.sizeRow.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-size]');
      if (!button) return;
      draw.size = Number(button.dataset.size);
      updateToolStates();
    });

    els.btnUndo.addEventListener('click', undoStroke);
    els.btnClear.addEventListener('click', clearCanvas);
    els.btnCorrect.addEventListener('click', openGuesserSheet);
    els.btnGuessCancel.addEventListener('click', () => closeSheet('sheet-guesser'));
    els.btnNextTurn.addEventListener('click', nextTurn);

    els.btnPlayAgain.addEventListener('click', resetGameToSetup);
    els.btnFinalHome.addEventListener('click', goHome);

    els.wordAddForm.addEventListener('submit', (event) => {
      event.preventDefault();
      addWordsFromInput(els.wordInput.value);
      els.wordInput.value = '';
      els.wordInput.focus();
    });
    els.btnClearBank.addEventListener('click', clearBankWithConfirm);

    els.btnSaveAiConfig.addEventListener('click', () => {
      syncAiConfigFromInputs();
      if (state.ai.apiKey || ui.serverAiConfigured) clearAiStatus();
      showToast(state.ai.apiKey || ui.serverAiConfigured ? 'AI 连接设置已保存' : '已保存，但还需要填写 API Key');
    });
    els.btnAiGenerate.addEventListener('click', generateAiWords);
    els.btnLocalGenerate.addEventListener('click', generateLocalWords);
    els.btnAiAdd.addEventListener('click', addAiWords);
    els.btnAiBack.addEventListener('click', () => {
      showAiSetupView();
      clearAiStatus();
    });

    els.btnConfirmQuit.addEventListener('click', endGameEarly);
    $$('[data-quit-game]').forEach((button) => {
      button.addEventListener('click', () => {
        if (!game) return;
        hidePeek();
        pauseTimer();
        if (game.current && game.current.state === 'paused' && game.current.remaining <= 0) {
          finishTurn('timeout');
          return;
        }
        openSheet('sheet-quit');
      });
    });

    els.sheets.forEach((sheet) => {
      sheet.addEventListener('click', (event) => {
        const closer = event.target.closest('[data-close]');
        if (closer && sheet.contains(closer)) {
          closeSheet(closer.dataset.close);
        }
      });
    });

    els.btnPeek.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      try {
        els.btnPeek.setPointerCapture(event.pointerId);
      } catch (error) {
        /* 忽略 */
      }
      showPeek();
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) => {
      els.btnPeek.addEventListener(type, hidePeek);
    });
    els.btnPeek.addEventListener('keydown', (event) => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        showPeek();
      }
    });
    els.btnPeek.addEventListener('keyup', (event) => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        hidePeek();
      }
    });
    els.btnPeek.addEventListener('contextmenu', (event) => event.preventDefault());

    els.canvas.addEventListener('pointerdown', startStroke);
    els.canvas.addEventListener('pointermove', moveStroke);
    els.canvas.addEventListener('pointerup', finishStroke);
    els.canvas.addEventListener('pointercancel', finishStroke);
    els.canvas.addEventListener('lostpointercapture', finishStroke);
    els.canvas.addEventListener('contextmenu', (event) => event.preventDefault());

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && ui.activeSheet) {
        closeSheet(ui.activeSheet);
        return;
      }
      trapFocus(event);
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && game && game.current && game.current.state === 'running') {
        updateTimer();
      }
    });

    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(() => requestCanvasResize());
      observer.observe(els.canvasWrap);
    } else {
      window.addEventListener('resize', requestCanvasResize);
    }

    window.addEventListener('orientationchange', () => {
      setTimeout(requestCanvasResize, 250);
    });
  }

  /* =========================================================
     静态内容
     ========================================================= */

  function renderRules() {
    els.rulesList.innerHTML = '';
    D.RULES.forEach((rule) => {
      const item = document.createElement('div');
      item.className = 'rule-item';
      item.innerHTML =
        '<span class="rule-number">' + rule.n + '</span>' +
        '<div class="rule-copy"><h3>' + escapeHtml(rule.title) + '</h3><p>' + escapeHtml(rule.text) + '</p></div>';
      els.rulesList.appendChild(item);
    });
  }

  /* =========================================================
     启动
     ========================================================= */

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
