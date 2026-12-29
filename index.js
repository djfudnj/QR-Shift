/**
 * QR Kit
 * - 퀵리플라이 컨텍스트 메뉴(⋮)를 화면 중앙 모달 팝업으로 표시
 * - /gen, /genraw 실행 시 지정한 연결(프로파일 또는 프리셋+모델)로 자동 전환 및 복귀
 * - /gen, /genraw 실행 시 {{char}} 및 관련 플레이스홀더를 캐릭터/그룹별 지정 이름으로 대체
 * - 모바일 환경 QR 에디터 드래그 핸들(☰) 터치 보정
 */
// =========================================================
// 0. 기본값 (패널 순서)
// =========================================================

const MODULE = 'qr_popup_menu';

const DEFAULTS = {
    // Popup Menu
    enabled: true,
    columns: 2,              // [수치 조절] 기본 열 개수 (1~4)
    width: 460,              // [수치 조절] 기본 팝업 너비 (px)
    maxHeight: 60,           // [수치 조절] 기본 팝업 최대 세로 높이 (dvh, %)
    opacity: 100,            // 팝업 배경 불투명도 (%), 100 = 테마 색 그대로
    shadow: true,            // 팝업 테두리 그림자
    dim: false,               // 팝업 뒤 화면 어둡게 + 흐리게
    textAlign: 'center',     // 메뉴 글자 정렬: 'left' | 'center' | 'right'
    position: 'center',      // 팝업 위치: 'center' | 'qrbar' (QR 버튼 위) | 'topbar' (탑바 아래)

    // Command Connection
    profileEnabled: false,   // 명령어 생성 시 연결 전환 사용
    connAutoExecOnly: false, // Auto-Execute QR 실행 시에만 연결 전환
    connMode: 'profile',     // 'profile' | 'preset'
    profileId: '',
    preset: '',
    source: '',
    model: '',
    savedModels: [],
    connTab: true,           // Char Placeholder 팝업에 Connection 탭 표시

    // Hidden Slash History
    hiddenHistoryEnabled: false,  // 숨겨진 커맨드 메시지 컨텍스트 삽입
    hiddenHistoryPos: 'original', // 삽입 위치: 'original' | 'depth'
    hiddenHistoryDepth: 1,        // Depth 위치일 때 @D 값 (0 이상)
    hiddenHistoryRole: 'system',  // Depth 위치일 때 Role: 'system' | 'user' | 'assistant'
    hiddenHistoryMax: 0,          // 최대 삽입 개수 (0 = 무제한)
    hiddenHistoryExcludedByChar: {}, // 캐릭터/그룹별 추적 제외 /sendas name 목록
    hiddenHistoryExcludedGlobal: [], // 캐릭터/그룹 미선택 시 추적 제외 /sendas name 목록

    // Other Settings
    emptyQrOpensMenu: false, // 빈 QR 클릭 시 메뉴 바로 열기
    sendButton: false,       // 메시지 입력창에 Char Placeholder 버튼 표시
    sendButtonSide: 'right', // 버튼 위치: 'right' | 'left'
    sendButtonAccent: true,  // 대체 이름이 적용 중이면 버튼을 quote 색상으로 표시
    mobileEditorFix: true,   // 모바일 QR 에디터 ☰ 핸들 드래그 보정
    syncContextOnRename: false, // QR 세트 이름 변경 시 컨텍스트 메뉴 연결 동기화 및 구 세트 파일 정리

    // Char Placeholder 팝업 (Name, Group)
    charName: '',
    charbookmarks: [],
    swapUser: false,
    scope: 'qr',             // 적용 범위: 'prompt' (카드·로어북 등) | 'qr' (QR 문구) | 'both' | 'none'
    charStores: {},          // 캐릭터별(avatar 키) Char Placeholder 저장소
    applyGroup: false,
    applyGroupNotMuted: false,
    applyNotChar: false,
};

// =========================================================
// 공통 도우미
// =========================================================

const MODEL_NAME_MAX = 200;  // [수치 조절] 모델 ID 최대 글자 수

const CHAR_FIELD = 'qr_popup_menu_char_name';

const getCtx = () => SillyTavern.getContext();

const sleep = ms => new Promise(r => setTimeout(r, ms));

const warn = (msg) => toastr.warning(msg, 'QR Kit');

const showError = (msg) => toastr.error(msg, 'QR Kit');

// role="button" 요소를 Enter/Space로도 누를 수 있게 함. 자식에서 올라온 키 입력은 무시
function onActivate($el, handler) {
    return $el.on('click keydown', (e) => {
        if (e.type === 'keydown') {
            if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
            e.preventDefault();
        }
        handler(e);
    });
}

// 값을 정리한 뒤 빈 값과 중복을 제거
function cleanList(list, sanitize) {
    if (!Array.isArray(list)) return [];
    return [...new Set(list.map(sanitize).filter(Boolean))];
}

function sanitizeModel(v) {
    return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MODEL_NAME_MAX);
}

function sanitizeName(v) {
    return String(v ?? '').replace(/[\u0000-\u001f\u007f<>|]/g, '').trim().slice(0, 100);
}

const cleanBookmarks = (list) => cleanList(list, sanitizeName);

const cleanSavedModels = (list) => cleanList(list, sanitizeModel);

// 이전 버전의 설정 키 정리
function migrateSettings(s) {
    if (s.columns === undefined && s.columnsPC !== undefined) s.columns = s.columnsPC;
    if (s.charbookmarks === undefined && s.bookmarks !== undefined) {
        s.charbookmarks = s.bookmarks;
    }
    delete s.bookmarks;
    if (s.charStores && typeof s.charStores === 'object' && !Array.isArray(s.charStores)) {
        for (const entry of Object.values(s.charStores)) {
            if (entry && typeof entry === 'object' && entry.charbookmarks === undefined && entry.bookmarks !== undefined) {
                entry.charbookmarks = entry.bookmarks;
                delete entry.bookmarks;
            }
        }
    }
    for (const key of ['columnsPC', 'columnsMobile', 'blur', 'applyGen', 'applyGenraw']) delete s[key];
}

let initializedSettings = null;

function getSettings() {
    const { extensionSettings } = getCtx();
    if (!extensionSettings[MODULE]) extensionSettings[MODULE] = {};
    const s = extensionSettings[MODULE];
    if (s === initializedSettings) return s;

    migrateSettings(s);

    for (const [k, v] of Object.entries(DEFAULTS)) {
        if (s[k] === undefined) {
            s[k] = Array.isArray(v) ? [...v] : (v && typeof v === 'object' ? { ...v } : v);
        }
    }
    // 초기화 버튼이 되돌릴 값 (슬라이더 값과 별개)
    s.columnsSaved ??= s.columns;
    s.widthSaved ??= s.width;
    s.maxHeightSaved ??= s.maxHeight;
    s.opacitySaved ??= s.opacity;
    initializedSettings = s;
    return s;
}

function save() {
    getCtx().saveSettingsDebounced();
}

let emptyMenuOn = false;

let editorFixOn = true;

function applySettings() {
    const s = getSettings();
    emptyMenuOn = !!s.emptyQrOpensMenu;
    editorFixOn = !!s.mobileEditorFix;
    const root = document.documentElement;
    root.style.setProperty('--qrp-cols', String(s.columns));
    root.style.setProperty('--qrp-width', `${s.width}px`);
    root.style.setProperty('--qrp-max-height', `${s.maxHeight}dvh`);
    root.style.setProperty('--qrp-opacity', `${s.opacity}%`);
    document.body.classList.toggle('qrp-on', !!s.enabled);
    document.body.classList.toggle('qrp-no-shadow', !s.shadow);
    document.body.classList.toggle('qrp-no-dim', !s.dim);
    root.style.setProperty('--qrp-justify', { left: 'flex-start', right: 'flex-end' }[s.textAlign] ?? 'center');
    root.style.setProperty('--qrp-align', ['left', 'right'].includes(s.textAlign) ? s.textAlign : 'center');
    document.body.classList.toggle('qrp-editor-fix', editorFixOn);
}

// =========================================================
// 1. QR Popup Menu
// =========================================================

// 팝업 위치: 기준 요소를 열 때마다 재서 그 바로 위/아래에 붙임
const POPUP_GAP = 6; // [수치 조절] QR 버튼/탑바와 팝업 사이 간격 (px)

function computeBlockerEdge(pos) {
    const rect = (sel) => {
        const r = document.querySelector(sel)?.getBoundingClientRect();
        return r && r.height > 0 ? r : null;
    };
    if (pos === 'qrbar') {
        // QR 바가 없거나 숨겨져 있으면 입력창 위
        const bar = rect('#qr--bar') ?? rect('#send_form');
        return bar ? window.innerHeight - bar.top : null;
    }
    if (pos === 'topbar') {
        const bottoms = ['#top-bar', '#top-settings-holder'].map(rect).filter(Boolean).map(r => r.bottom);
        return bottoms.length ? Math.max(...bottoms) : null;
    }
    return null;
}

function applyBlockerEdge(blocker, pos, edge) {
    if (edge === null) {
        delete blocker.dataset.qrpPos;
        return;
    }
    blocker.dataset.qrpPos = pos;
    blocker.style.setProperty('--qrp-edge', `${Math.max(0, edge) + POPUP_GAP}px`);
}

let resizeRaf = 0;
window.addEventListener('resize', () => {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        const blockers = document.querySelectorAll('.qrp-blocker');
        if (!blockers.length) return;
        const pos = getSettings().position;
        const edge = computeBlockerEdge(pos);
        blockers.forEach(b => applyBlockerEdge(b, pos, edge));
    });
});

function tagMenus(node) {
    if (!(node instanceof HTMLElement)) return;
    const blockers = node.matches('.ctx-blocker')
        ? [node]
        : [...node.querySelectorAll('.ctx-blocker')];
    const menus = node.matches('.ctx-menu')
        ? [node]
        : [...node.querySelectorAll('.ctx-menu')];
    if (!blockers.length && !menus.length) return;

    // DOM 쓰기 전에 기준 위치를 먼저 측정해 강제 리플로우 방지
    const pos = blockers.length ? getSettings().position : null;
    const edge = blockers.length ? computeBlockerEdge(pos) : null;

    for (const b of blockers) {
        b.classList.add('qrp-blocker');
        applyBlockerEdge(b, pos, edge);
    }

    const popupOn = document.body.classList.contains('qrp-on');
    for (const m of menus) {
        m.classList.add('qrp-menu');
        if (popupOn) {
            m.querySelectorAll('.ctx-item').forEach(it => it.classList.add('menu_button'));
        }
        if (!m.__qrpScrollGuard) {
            m.__qrpScrollGuard = true;
            m.addEventListener('click', e => {
                if (!document.body.classList.contains('qrp-on')) return;
                if (e.target === m || e.target.closest('.ctx-header')) {
                    e.stopPropagation();
                }
            });
        }
    }
}

// document.body 직속 자식 추가/제거를 단일 옵저버로 감시
const bodyAddedWatchers = [];
const bodyRemovedWatchers = [];
let bodyObserverStarted = false;

function watchBody({ onAdded, onRemoved }) {
    if (onAdded) bodyAddedWatchers.push(onAdded);
    if (onRemoved) bodyRemovedWatchers.push(onRemoved);
    if (bodyObserverStarted) return;
    bodyObserverStarted = true;
    new MutationObserver(muts => {
        for (const m of muts) {
            for (const n of m.addedNodes) {
                if (!(n instanceof Element)) continue;
                for (const fn of bodyAddedWatchers) fn(n);
            }
            for (const n of m.removedNodes) {
                if (!(n instanceof Element)) continue;
                for (const fn of bodyRemovedWatchers) fn(n);
            }
        }
    }).observe(document.body, { childList: true });
}

function startObserver() {
    watchBody({ onAdded: tagMenus });
}

function bindEscape() {
    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || !getSettings().enabled) return;
        const blocker = document.querySelector('.ctx-blocker.qrp-blocker');
        if (blocker) {
            e.preventDefault();
            e.stopPropagation();
            blocker.click();
        }
    }, true);
}

// =========================================================
// 2. Command Connection
// =========================================================

function switchSelect($sel, wantedText) {
    const sel = $sel[0];
    if (!sel || !wantedText) return false;
    if (sel.selectedOptions[0]?.textContent.trim() === wantedText) return false;
    const opt = Array.from(sel.options).find(o => o.textContent.trim() === wantedText);
    if (!opt) return false;
    $sel.val(opt.value).trigger('change');
    return true;
}

const MODEL_FIELD_BY_SOURCE = {
    makersuite: '#model_google_select',
    custom: '#custom_model_id',
    azure_openai: '#azure_openai_model',
};

function findModelField(source) {
    if (!source) return null;
    const mapped = MODEL_FIELD_BY_SOURCE[source];
    return (mapped && document.querySelector(mapped))
        ?? document.querySelector(`#model_${CSS.escape(source)}_select`)
        ?? document.querySelector(`#${CSS.escape(source)}_form select[id^="model_"]`);
}

function setModelValue(source, model) {
    const el = findModelField(source);
    if (!el) {
        console.warn(`[qrp] Could not find a model field for source "${source}".`);
        return false;
    }
    if (el.value === model) return false;
    if (el.tagName === 'SELECT') {
        if (!Array.from(el.options).some(o => o.value === model)) {
            const opt = document.createElement('option');
            opt.value = model;
            opt.textContent = model;
            el.append(opt);
        }
        $(el).val(model).trigger('change');
    } else {
        $(el).val(model).trigger('input').trigger('change');
    }
    return true;
}

function getProfiles() {
    const cm = getCtx().extensionSettings.connectionManager;
    return Array.isArray(cm?.profiles) ? cm.profiles : [];
}

function currentProfileName() {
    const cm = getCtx().extensionSettings.connectionManager;
    return getProfiles().find(p => p.id === cm?.selectedProfile)?.name ?? null;
}

async function runProfileCommand(name) {
    const { executeSlashCommandsWithOptions } = getCtx();
    const arg = name === '<None>' ? name : `"${name.replace(/"/g, '\\"')}"`;
    await executeSlashCommandsWithOptions(`/profile await=true timeout=15000 ${arg}`);
}

async function applyPresetSet({ preset, source, model }) {
    if (preset && switchSelect($('#settings_preset_openai'), preset)) await sleep(500); // [수치 조절] UI 갱신 대기 (ms)

    const $src = $('#chat_completion_source');
    if (source && $src.val() !== source && $src.find('option').toArray().some(o => o.value === source)) {
        $src.val(source).trigger('change');
        await sleep(500); // [수치 조절] 소스 변경 후 모델 필드 로드 대기 (ms)
    }

    const m = sanitizeModel(model);
    if (!m) return null;
    const curSource = String($src.val() ?? '');
    const prevModel = findModelField(curSource)?.value ?? '';
    if (setModelValue(curSource, m)) {
        await sleep(200);
        return { source: curSource, model: prevModel };
    }
    return null;
}

function capturePresetSet() {
    const source = String($('#chat_completion_source').val() ?? '');
    return {
        kind: 'preset',
        preset: $('#settings_preset_openai')[0]?.selectedOptions[0]?.textContent.trim() ?? '',
        source,
        model: findModelField(source)?.value ?? '',
    };
}

async function restorePresetSet(snap) {
    if (snap.targetSource && snap.targetSource !== snap.source && snap.targetModel !== undefined) {
        const el = findModelField(snap.targetSource);
        if (el && (snap.targetModel || el.tagName !== 'SELECT')) {
            if (setModelValue(snap.targetSource, snap.targetModel)) await sleep(100);
        }
    }
    if (snap.preset && switchSelect($('#settings_preset_openai'), snap.preset)) await sleep(500);
    const $src = $('#chat_completion_source');
    if (snap.source && $src.val() !== snap.source) {
        $src.val(snap.source).trigger('change');
        await sleep(500);
    }
    if (snap.model) setModelValue(String($src.val() ?? ''), snap.model);
}

// 재진입 및 비동기 복귀 큐
let active = 0;

let ready = null;

let restoring = Promise.resolve();

let snapshot = null;

let appliedMacros = [];

let warnedEngine = false;

function hasOverride(s) {
    if (s.connMode === 'preset') return !!(s.preset || s.source || sanitizeModel(s.model));
    return !!s.profileId;
}

async function doSwitch(s) {
    snapshot = null;
    try {
        if (s.connMode === 'preset') {
            if (getCtx().mainApi !== 'openai') {
                warn('Preset + Model works with Chat Completion only. Continuing with the current connection.');
                return;
            }
            snapshot = capturePresetSet();
            const targetSnap = await applyPresetSet(s);
            if (targetSnap && targetSnap.source !== snapshot.source) {
                snapshot.targetSource = targetSnap.source;
                snapshot.targetModel = targetSnap.model;
            }
        } else {
            const target = getProfiles().find(p => p.id === s.profileId);
            if (!target) {
                warn('The selected Connection Profile was not found. Continuing with the current connection.');
                return;
            }
            const prevName = currentProfileName();
            if (target.name === prevName) return;
            const prevPresetSet = (!prevName && getCtx().mainApi === 'openai') ? capturePresetSet() : null;
            if (!prevName && !prevPresetSet) {
                warn('No active Connection Profile (<None>) to restore to after switching. Save your main connection as a profile to restore it automatically.');
            }
            snapshot = { kind: 'profile', prevName, prevPresetSet };
            await runProfileCommand(target.name);
        }
    } catch (e) {
        console.error('[qrp] Failed to switch the connection', e);
        toastr.error('Failed to switch the connection. Please check your settings.', 'QR Kit');
    }
}

async function enterRun(s, useConn, charName, swap, extras = []) {
    if (active++ === 0) {
        ready = (async () => {
            await restoring;
            applyNameMacros(charName, swap, extras);
            if (useConn) await doSwitch(s);
        })();
    }
    await ready;
}

async function leaveRun() {
    if (--active > 0) return;
    const done = (async () => {
        await ready?.catch(() => {});
        restoreNameMacros();
        const snap = snapshot;
        snapshot = null;
        if (!snap) return;
        try {
            if (snap.kind === 'profile') {
                await runProfileCommand(snap.prevName ?? '<None>');
                if (!snap.prevName && snap.prevPresetSet) {
                    await restorePresetSet(snap.prevPresetSet);
                }
            } else {
                await restorePresetSet(snap);
            }
        } catch (e) {
            console.error('[qrp] Failed to restore the connection', e);
            toastr.error('Could not restore the original connection. Please check it manually.', 'QR Kit');
        }
    })();
    restoring = done;
    await done;
}

// =========================================================
// 2-b. Hidden Slash History (숨겨진 커맨드 메시지 컨텍스트 삽입)
// =========================================================

const SLASH_MODEL = 'slash command';
const HIDDEN_HISTORY_PROMPT_KEY = 'qr_popup_menu_hidden_history';
const PUSH_CMD_RE = /(?:^|[\s|;])\/(?:sendas|sys|comment)\b((?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^|])*)/gi;
const NAME_ARG_RE = /(?:^|\s)name\s*=\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s|]+))/i;

const isComment = (msg) => !!msg?.extra && (!!msg.extra.isSmallSys || msg.extra.type === 'comment');

const isSlashMade = (msg) => !!msg && !msg.is_user && !!msg.extra
    && (msg.extra.model === SLASH_MODEL || isComment(msg));

const qrTargetNameStack = [];

function currentQrTargetName() {
    return qrTargetNameStack.length ? qrTargetNameStack[qrTargetNameStack.length - 1] : '';
}

function sanitizeExcludeName(v) {
    return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100);
}

const cleanExcludeNames = (list) => cleanList(list, sanitizeExcludeName);

function getHiddenExcludeMap() {
    const s = getSettings();
    if (!s.hiddenHistoryExcludedByChar || typeof s.hiddenHistoryExcludedByChar !== 'object' || Array.isArray(s.hiddenHistoryExcludedByChar)) {
        s.hiddenHistoryExcludedByChar = {};
    }
    return s.hiddenHistoryExcludedByChar;
}

function hiddenExcludeScope() {
    const current = currentCharacter();
    if (current) {
        return {
            kind: 'character',
            key: characterStoreKey(current),
            label: current.character.name || characterStoreKey(current),
        };
    }
    const ctx = getCtx();
    if (ctx.groupId) {
        const group = ctx.groups?.find?.(g => g.id === ctx.groupId);
        return {
            kind: 'group',
            key: `group:${ctx.groupId}`,
            label: group?.name || 'this group',
        };
    }
    return { kind: 'global', key: null, label: '' };
}

function getHiddenExcludedNames() {
    const scope = hiddenExcludeScope();
    if (scope.key) {
        const map = getHiddenExcludeMap();
        return cleanExcludeNames(Object.prototype.hasOwnProperty.call(map, scope.key) ? map[scope.key] : []);
    }
    return cleanExcludeNames(getSettings().hiddenHistoryExcludedGlobal);
}

function setHiddenExcludedNames(list) {
    const cleaned = cleanExcludeNames(list);
    const scope = hiddenExcludeScope();
    if (scope.key) {
        const map = getHiddenExcludeMap();
        if (cleaned.length) map[scope.key] = cleaned;
        else delete map[scope.key];
    } else {
        getSettings().hiddenHistoryExcludedGlobal = cleaned;
    }
    save();
    return cleaned;
}

function isHiddenHistoryExcluded(targetName) {
    if (!targetName) return false;
    const list = getHiddenExcludedNames();
    if (!list.length) return false;
    const ctx = getCtx();
    const sub = typeof ctx.substituteParams === 'function' ? ctx.substituteParams : null;
    for (const raw of list) {
        if (raw === targetName) return true;
        if (sub && String(sub(raw) ?? '').trim() === targetName) return true;
    }
    return false;
}

function extractQrTargetName(message) {
    if (typeof message !== 'string' || !message) return '';
    let raw = '';
    for (const m of message.matchAll(PUSH_CMD_RE)) {
        const argMatch = NAME_ARG_RE.exec(m[1] ?? '');
        if (!argMatch) continue;
        if (argMatch[1] !== undefined) raw = argMatch[1].replace(/\\(["\\])/g, '$1');
        else if (argMatch[2] !== undefined) raw = argMatch[2].replace(/\\(['\\])/g, '$1');
        else if (argMatch[3] !== undefined) raw = argMatch[3];
    }
    if (!raw) return '';
    const ctx = getCtx();
    const resolved = typeof ctx.substituteParams === 'function' ? ctx.substituteParams(raw) : raw;
    return String(resolved ?? '').trim();
}

function collectHiddenSlashMessages(targetName, maxCount) {
    if (!targetName) return [];
    const chat = getCtx().chat;
    if (!Array.isArray(chat) || !chat.length) return [];
    const matched = [];
    for (const msg of chat) {
        if (!msg?.is_system) continue;
        if (!isSlashMade(msg)) continue;
        if (msg.name !== targetName) continue;
        if (!String(msg.mes ?? '').trim()) continue;
        matched.push(msg);
    }
    const limit = Math.max(0, Math.floor(Number(maxCount) || 0));
    return limit > 0 && matched.length > limit ? matched.slice(-limit) : matched;
}

function formatHiddenMessages(messages) {
    const body = messages.map(m => String(m.mes ?? '').trim()).filter(Boolean).join('\n---\n');
    return body ? `\n---\n${body}\n---\n` : '';
}

function resolvePromptRole(role) {
    const roles = getCtx().extension_prompt_roles;
    if (role === 'user') return roles?.USER ?? 1;
    if (role === 'assistant') return roles?.ASSISTANT ?? 2;
    return roles?.SYSTEM ?? 0;
}

function prepareHiddenHistory(cmdName, args) {
    const s = getSettings();
    if (!s.hiddenHistoryEnabled) return { args, cleanup: null };
    const targetName = currentQrTargetName();
    if (!targetName || isHiddenHistoryExcluded(targetName)) return { args, cleanup: null };

    const messages = collectHiddenSlashMessages(targetName, s.hiddenHistoryMax);
    if (!messages.length) return { args, cleanup: null };

    const position = s.hiddenHistoryPos === 'depth' ? 'depth' : 'original';
    const depth = Math.max(0, Math.floor(Number(s.hiddenHistoryDepth) || 0));

    if (cmdName === 'genraw') {
        const formatted = formatHiddenMessages(messages);
        if (!formatted) return { args, cleanup: null };
        const nextArgs = [...args];
        const rawPrompt = String(nextArgs[1] ?? '');
        if (position === 'depth' && depth === 0) {
            nextArgs[1] = rawPrompt ? `${rawPrompt}\n${formatted}` : formatted;
        } else {
            nextArgs[1] = rawPrompt ? `${formatted}\n${rawPrompt}` : formatted;
        }
        return { args: nextArgs, cleanup: null };
    }

    // cmdName === 'gen'
    if (position === 'original') {
        for (const msg of messages) msg.is_system = false;
        return {
            args,
            cleanup: () => {
                for (const msg of messages) msg.is_system = true;
            },
        };
    }

    const formatted = formatHiddenMessages(messages);
    if (!formatted) return { args, cleanup: null };
    const ctx = getCtx();
    const inChat = ctx.extension_prompt_types?.IN_CHAT ?? 1;
    const role = resolvePromptRole(s.hiddenHistoryRole);
    ctx.setExtensionPrompt?.(HIDDEN_HISTORY_PROMPT_KEY, formatted, inChat, depth, false, role);
    return {
        args,
        cleanup: () => {
            ctx.setExtensionPrompt?.(HIDDEN_HISTORY_PROMPT_KEY, '', inChat, 0, false, 0);
        },
    };
}

let autoExecDepth = 0;

function wrapCommand(name) {
    const cmd = getCtx().SlashCommandParser?.commands?.[name];
    if (!cmd) return false;
    if (cmd.__qrpWrapped) return true;

    const orig = cmd.callback;
    cmd.callback = async function (...args) {
        const s = getSettings();
        const useConn = !!s.profileEnabled && hasOverride(s) && (!s.connAutoExecOnly || autoExecDepth > 0);
        const { name: storedName, scope } = readStore();
        const promptScope = hasScope(scope, 'prompt');
        const charName = promptScope ? storedName : '';
        const swap = promptScope && !!s.swapUser;
        const extras = promptScope && charName ? enabledExtras() : [];
        const useRun = useConn || !!charName || swap;
        const targetName = currentQrTargetName();
        const useHidden = !!s.hiddenHistoryEnabled && !!targetName && !isHiddenHistoryExcluded(targetName);
        if (!useRun && !useHidden) return orig.apply(this, args);

        let hiddenCleanup = null;
        try {
            if (useRun) await enterRun(s, useConn, charName, swap, extras);
            let callArgs = args;
            if (useHidden) {
                const prep = prepareHiddenHistory(name, args);
                callArgs = prep.args;
                hiddenCleanup = prep.cleanup;
            }
            return await orig.apply(this, callArgs);
        } finally {
            try { hiddenCleanup?.(); } catch (e) { console.error('[qrp] Failed to restore hidden history', e); }
            if (useRun) await leaveRun();
        }
    };
    cmd.__qrpWrapped = true;
    return true;
}

function wrapCommands() {
    wrapCommand('gen');
    wrapCommand('genraw');
}

// =========================================================
// 3. Other Settings - 빈 QR 메뉴 (1)
// =========================================================

function findQrByDom(el) {
    const api = window.quickReplyApi;
    if (!api) return null;
    for (const name of api.listSets?.() ?? []) {
        const qr = api.getSetByName?.(name)?.qrList?.find(q => q.dom === el);
        if (qr) return qr;
    }
    return null;
}

function isEmptyMenuQr(qr) {
    return !!qr && !String(qr.message ?? '').trim() && (qr.contextList?.length ?? 0) > 0;
}

let emptyQrTimer = 0;

function refreshEmptyQrs() {
    cancelAnimationFrame(emptyQrTimer);
    emptyQrTimer = requestAnimationFrame(() => {
        document.body.classList.toggle('qrp-empty-menu', emptyMenuOn);
        if (!emptyMenuOn) {
            document.querySelectorAll('.qrp-empty-qr').forEach(b => b.classList.remove('qrp-empty-qr'));
            return;
        }
        const buttons = document.querySelectorAll('.qr--button');
        if (!buttons.length) return;
        try {
            const byDom = new Map();
            const api = window.quickReplyApi;
            for (const name of api?.listSets?.() ?? []) {
                for (const qr of api.getSetByName?.(name)?.qrList ?? []) {
                    if (qr.dom) byDom.set(qr.dom, qr);
                }
            }
            buttons.forEach(btn => btn.classList.toggle('qrp-empty-qr', isEmptyMenuQr(byDom.get(btn))));
        } catch (e) {
            console.error('[qrp] Failed to refresh empty QR buttons', e);
        }
    });
}

function bindEmptyQrClick() {
    document.addEventListener('click', (e) => {
        if (!emptyMenuOn) return;
        const t = e.target;
        if (!(t instanceof Element) || t.closest('.qr--button-expander')) return;
        const btn = t.closest('.qr--button');
        if (!btn) return;
        let qr = null;
        try { qr = findQrByDom(btn); } catch { return; }
        if (!isEmptyMenuQr(qr)) return;

        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const init = { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY, view: window };
        const expander = btn.querySelector('.qr--button-expander');
        if (expander) expander.dispatchEvent(new MouseEvent('click', init));
        else btn.dispatchEvent(new MouseEvent('contextmenu', init));
    }, true);

    const hasQrButton = (nodes) => {
        for (const n of nodes) {
            if (n instanceof Element && (n.matches('.qr--button, .qr--buttons') || n.querySelector('.qr--button'))) {
                return true;
            }
        }
        return false;
    };
    const mo = new MutationObserver(muts => {
        if (emptyMenuOn && muts.some(m => hasQrButton(m.addedNodes))) refreshEmptyQrs();
    });
    const watch = () => {
        for (const sel of ['#send_form', '#qr--popout']) {
            const el = document.querySelector(sel);
            if (el && !el.__qrpWatched) {
                el.__qrpWatched = true;
                mo.observe(el, { childList: true, subtree: true });
            }
        }
    };
    watch();
    watchBody({
        onAdded: (n) => {
            if (n.id !== 'qr--popout' && !n.querySelector('#qr--popout')) return;
            watch();
            refreshEmptyQrs();
        },
    });
    refreshEmptyQrs();
}

// =========================================================
// 3. Other Settings - send bar 버튼 (2)
// =========================================================

function installMenuItem() {
    if (document.getElementById('qrp_menu_item')) return;
    const $menu = $('#extensionsMenu');
    if (!$menu.length) return;
    const $item = $(`
        <div id="qrp_menu_item" class="list-group-item flex-container flexGap5 interactable" tabindex="0" role="listitem">
            <div class="fa-solid fa-user-pen extensionsMenuExtensionButton"></div>
            <span>Char Placeholder</span>
        </div>`);
    onActivate($item, openNamePopup);
    $menu.append($item);
}

function syncSendButton() {
    placeSendButton();
    updateSendButtonColor();
}

function placeSendButton() {
    const s = getSettings();
    const existing = document.getElementById('qrp_send_btn');
    if (!s.sendButton) {
        existing?.remove();
        return;
    }
    const left = s.sendButtonSide === 'left';
    const host = left
        ? document.getElementById('leftSendForm')
        : (document.getElementById('rightSendForm') ?? document.getElementById('send_but')?.parentElement);
    if (!host) return;

    let btn = existing;
    if (!btn) {
        const $btn = $('<div id="qrp_send_btn" class="fa-solid fa-user-pen interactable" title="Char Placeholder" aria-label="Char Placeholder" tabindex="0" role="button"></div>');
        onActivate($btn, openNamePopup);
        btn = $btn[0];
    }

    if (left) {
        const wand = document.getElementById('extensionsMenuButton');
        if (wand && wand.parentElement === host) wand.after(btn);
        else host.append(btn);
    } else {
        host.prepend(btn);
    }
}

// 대체 이름이 있고 범위가 하나라도 켜져 있으면 send bar 버튼 색상 표시
function updateSendButtonColor() {
    const btn = document.getElementById('qrp_send_btn');
    if (!btn) return;
    const { name, scope } = readStore();
    btn.classList.toggle('qrp-alter', !!getSettings().sendButtonAccent && !!name && scope !== 'none');
}

// =========================================================
// 3. Other Settings - QR 에디터 (3)
// =========================================================

const TOUCH_MQ = window.matchMedia('(max-width: 1024px), (pointer: coarse)');

const origHandles = new WeakMap();

function fixQrEditorSortable() {
    const modal = document.getElementById('qr--modalEditor');
    if (!modal || typeof $.fn.sortable !== 'function') return;
    const apply = editorFixOn && TOUCH_MQ.matches;
    modal.querySelectorAll('.ui-sortable').forEach(el => {
        try {
            const $el = $(el);
            const now = $el.sortable('option', 'handle');
            if (apply) {
                if (now === '.drag-handle') return;
                if (!origHandles.has(el)) origHandles.set(el, now);
                $el.sortable('option', 'handle', '.drag-handle');
            } else if (origHandles.has(el)) {
                $el.sortable('option', 'handle', origHandles.get(el));
                origHandles.delete(el);
            }
        } catch (e) {
            console.debug('[qrp] Skipped a sortable list that is not ready', e);
        }
    });
}

function bindQrEditorFix() {
    let inner = null;
    let timer = 0;
    const schedule = (ms = 100) => {
        clearTimeout(timer);
        timer = setTimeout(fixQrEditorSortable, ms);
    };
    const hasSortable = (nodes) => {
        for (const n of nodes) {
            if (n instanceof Element && (n.classList.contains('ui-sortable') || n.querySelector('.ui-sortable'))) {
                return true;
            }
        }
        return false;
    };
    const isModal = (n) => n.id === 'qr--modalEditor' || !!n.querySelector('#qr--modalEditor');

    const attach = () => {
        const modal = document.getElementById('qr--modalEditor');
        if (!modal || inner) return;
        inner = new MutationObserver(muts => {
            if (editorFixOn && muts.some(m => hasSortable(m.addedNodes))) schedule();
        });
        inner.observe(modal, { childList: true, subtree: true });
        if (editorFixOn) schedule();
    };
    const detach = () => {
        inner?.disconnect();
        inner = null;
        clearTimeout(timer);
    };

    watchBody({
        onAdded: (n) => { if (isModal(n)) attach(); },
        onRemoved: (n) => { if (isModal(n) && !document.getElementById('qr--modalEditor')) detach(); },
    });

    TOUCH_MQ.addEventListener?.('change', () => { if (editorFixOn) schedule(); });
    attach();
}

// QR 목록 확대(Maximize) 편집 버튼
const QR_EXPAND_CLASS = 'qrp-qr-expand';

function addQrExpandButton(item) {
    const actions = item.querySelector(':scope > .qr--content > .qr--actions');
    const ta = item.querySelector('textarea.qr--set-itemMessage');
    if (!actions || !ta?.id || actions.querySelector(`.${QR_EXPAND_CLASS}`)) return;
    const btn = document.createElement('div');
    btn.className = `qr--action menu_button fa-fw fa-solid fa-maximize editor_maximize ${QR_EXPAND_CLASS}`;
    btn.title = 'Expand the editor';
    btn.setAttribute('aria-label', 'Expand the editor');
    btn.dataset.for = ta.id;
    const del = actions.querySelector('.fa-trash-can');
    if (del) del.before(btn);
    else actions.append(btn);
}

function addQrExpandButtons(root = document.getElementById('qr--settings')) {
    if (!root) return;
    for (const item of root.querySelectorAll('.qr--set-item')) {
        addQrExpandButton(item);
    }
}

let qrExpandObserver = null;
let qrExpandBootstrap = null;

function bindQrExpandButtons() {
    const qrSettings = document.getElementById('qr--settings');
    if (qrSettings) {
        if (qrExpandBootstrap) {
            qrExpandBootstrap.disconnect();
            qrExpandBootstrap = null;
        }
        if (!qrSettings.__qrpExpandWatched) {
            qrSettings.__qrpExpandWatched = true;
            let raf = 0;
            const pending = new Set();
            qrExpandObserver?.disconnect();
            qrExpandObserver = new MutationObserver(muts => {
                for (const m of muts) {
                    for (const n of m.addedNodes) {
                        if (!(n instanceof Element)) continue;
                        if (n.matches('.qr--set-item')) {
                            pending.add(n);
                        } else {
                            for (const it of n.querySelectorAll('.qr--set-item')) pending.add(it);
                        }
                    }
                }
                if (!pending.size || raf) return;
                raf = requestAnimationFrame(() => {
                    raf = 0;
                    for (const item of pending) {
                        if (item.isConnected) addQrExpandButton(item);
                    }
                    pending.clear();
                });
            });
            qrExpandObserver.observe(qrSettings, { childList: true, subtree: true });
        }
        addQrExpandButtons(qrSettings);
        return;
    }

    // #qr--settings가 아직 없으면 등장할 때까지만 임시 감시 후 해제
    if (qrExpandBootstrap) return;
    qrExpandBootstrap = new MutationObserver(() => {
        if (document.getElementById('qr--settings')) bindQrExpandButtons();
    });
    for (const sel of ['#extensions_settings', '#extensions_settings2']) {
        const el = document.querySelector(sel);
        if (el) qrExpandBootstrap.observe(el, { childList: true, subtree: true });
    }
}

// =========================================================
// 4. Char Placeholder - 저장 (4)
// =========================================================

function currentCharacter() {
    const ctx = getCtx();
    if (ctx.groupId) return null;
    const id = ctx.characterId;
    if (id === undefined || id === null) return null;
    const character = ctx.characters?.[id];
    return character ? { id, character } : null;
}

function storeKind() {
    const ctx = getCtx();
    if (ctx.groupId) return 'group';
    return currentCharacter() ? 'character' : 'global';
}

function cleanScope(scope) {
    return ['prompt', 'qr', 'both', 'none'].includes(scope) ? scope : 'qr';
}

function hasScope(scope, part) {
    return scope === part || scope === 'both';
}

function toggleScope(scope, part) {
    const prompt = hasScope(scope, 'prompt') !== (part === 'prompt');
    const qr = hasScope(scope, 'qr') !== (part === 'qr');
    if (prompt && qr) return 'both';
    return prompt ? 'prompt' : qr ? 'qr' : 'none';
}

function getCharStores() {
    const s = getSettings();
    if (!s.charStores || typeof s.charStores !== 'object' || Array.isArray(s.charStores)) {
        s.charStores = {};
    }
    return s.charStores;
}

function characterStoreKey(current) {
    const c = current?.character;
    if (!c) return null;
    return String(c.avatar || c.name || current.id);
}

function readStore() {
    const current = currentCharacter(); // 그룹 채팅이면 null
    let raw;
    if (current) {
        const key = characterStoreKey(current);
        const stores = getCharStores();
        raw = Object.prototype.hasOwnProperty.call(stores, key) ? stores[key] : undefined;
    } else if (getCtx().groupId) {
        raw = getCtx().chatMetadata?.[CHAR_FIELD];
    } else {
        const s = getSettings();
        raw = { name: s.charName, charbookmarks: s.charbookmarks, scope: s.scope };
    }
    const scope = cleanScope(raw?.scope);
    return { name: sanitizeName(raw?.name), charbookmarks: cleanBookmarks(raw?.charbookmarks ?? raw?.bookmarks), scope };
}

async function writeStore(data) {
    const kind = storeKind();
    const value = { name: sanitizeName(data.name), charbookmarks: cleanBookmarks(data.charbookmarks) };
    value.scope = cleanScope(data.scope);
    if (kind === 'character') {
        const key = characterStoreKey(currentCharacter());
        if (!key) throw new Error('No character key available');
        getCharStores()[key] = value;
        save();
    } else if (kind === 'group') {
        const ctx = getCtx();
        if (!ctx.chatMetadata) throw new Error('No chat metadata available');
        ctx.chatMetadata[CHAR_FIELD] = value;
        await ctx.saveMetadata();
    } else {
        const s = getSettings();
        s.charName = value.name;
        s.charbookmarks = value.charbookmarks;
        s.scope = value.scope;
        save();
    }
    updateSendButtonColor();
}

function getCharName() {
    return readStore().name;
}

function getEffectiveScope() {
    return readStore().scope;
}

// 저장에 실패하면 알리고 false 반환
async function trySaveStore(data, logMessage, userMessage = 'Failed to save. Please try again.') {
    try {
        await writeStore(data);
        return true;
    } catch (e) {
        console.error(`[qrp] ${logMessage}`, e);
        showError(userMessage);
        return false;
    }
}

async function addBookmark(v) {
    const name = sanitizeName(v);
    if (!name) return false;
    const store = readStore();
    if (store.charbookmarks.includes(name)) {
        warn(`"${name}" is already in the list.`);
        return false;
    }
    return trySaveStore({ ...store, charbookmarks: [...store.charbookmarks, name] }, 'Failed to add the alter name');
}

async function removeBookmark(name) {
    const store = readStore();
    await trySaveStore({ ...store, charbookmarks: store.charbookmarks.filter(n => n !== name) }, 'Failed to remove the alter name');
}

async function setCharName(v) {
    const name = sanitizeName(v);
    return trySaveStore({ ...readStore(), name },
        'Failed to save the {{char}} name', 'Failed to save the name. Please try again.');
}

// =========================================================
// 4. Char Placeholder - char 이름 치환!!
// =========================================================

const EXTRA_PLACEHOLDERS = [
    ['applyGroup', 'group'],
    ['applyGroupNotMuted', 'groupNotMuted'],
    ['applyNotChar', 'notChar'],
];

function enabledExtras() {
    const s = getSettings();
    return EXTRA_PLACEHOLDERS.filter(([key]) => s[key]).map(([, name]) => name);
}

let activeNameOverride = null;

let macroProviderRegistered = false;

function ensureMacroEnvProvider(ctx) {
    if (macroProviderRegistered) return true;
    const builder = ctx.macros?.envBuilder;
    if (typeof builder?.registerProvider !== 'function') return false;
    builder.registerProvider((env) => {
        if (!activeNameOverride || !env?.names) return;
        const { charName, swap, extras } = activeNameOverride;
        const realUser = env.names.user;
        const realChar = env.names.char;
        const charValue = charName || realChar;
        if (swap) {
            env.names.char = realUser;
            env.names.user = charValue;
        } else if (charName) {
            env.names.char = charValue;
        }
        if (charName) {
            for (const name of extras) {
                if (name in env.names) env.names[name] = charName;
            }
        }
    }, 100); // env_provider_order.LATEST
    macroProviderRegistered = true;
    return true;
}

function applyNameMacros(charName, swap, extras = []) {
    if (!charName && !swap) return;
    const ctx = getCtx();
    if (ctx.powerUserSettings?.experimental_macro_engine) {
        if (ensureMacroEnvProvider(ctx)) {
            activeNameOverride = { charName, swap, extras };
            return;
        }
        if (!warnedEngine) {
            warnedEngine = true;
            warn('The {{char}} / {{user}} override does not support the experimental macro engine.');
        }
        return;
    }
    const realUser = ctx.name1;
    const realChar = ctx.name2;
    const charValue = charName || realChar;
    try {
        if (swap) {
            ctx.registerMacro('char', () => realUser);
            appliedMacros.push('char');
            ctx.registerMacro('user', () => charValue);
            appliedMacros.push('user');
        } else {
            ctx.registerMacro('char', () => charValue);
            appliedMacros.push('char');
        }
        if (charName) {
            for (const name of extras) {
                ctx.registerMacro(name, () => charName);
                appliedMacros.push(name);
            }
        }
    } catch (e) {
        console.error('[qrp] Failed to override {{char}} / {{user}}', e);
    }
}

function restoreNameMacros() {
    activeNameOverride = null;
    if (!appliedMacros.length) return;
    const names = appliedMacros;
    appliedMacros = [];
    const ctx = getCtx();
    for (const m of names) {
        try {
            ctx.unregisterMacro(m);
        } catch (e) {
            console.error(`[qrp] Failed to restore {{${m}}}`, e);
        }
    }
}

// 'QR text' 범위: QR 텍스트 내부의 {{char}}/{{user}} 변환
const SWAP_PLACEHOLDER = '__QRP_SWAP_PLACEHOLDER__';

let qrPatched = false;

function transformQrMessage(message) {
    if (typeof message !== 'string') return null;
    if (!/\/(gen|genraw|sendas|send|sys|comment)\b/.test(message)) return null;
    const { name: charName, scope } = readStore();
    if (!hasScope(scope, 'qr')) return null;
    const swap = !!getSettings().swapUser;
    if (!charName && !swap) return null;

    // name= 이외의 `=` 값(avatar= 등)은 바꾸지 않음
    const macroRe = (macro) => new RegExp(String.raw`(?<!(?<!\bname\s*)=\s*|\bavatar\s*=\s*["'])\{\{${macro}\}\}`, 'gi');
    const charRe = macroRe('char');
    let out = message;
    if (swap) {
        out = out.replace(charRe, SWAP_PLACEHOLDER)
            .replace(macroRe('user'), '{{char}}')
            .split(SWAP_PLACEHOLDER).join('{{user}}');
    }
    if (charName) {
        const macros = ['char', ...enabledExtras()];
        // name=은 공백 있는 이름도 깨지지 않게 따옴표로 감쌈
        const nameRe = new RegExp(String.raw`\bname\s*=\s*(["']?)\{\{(?:${macros.join('|')})\}\}\1(?=\s|\||$)`, 'gi');
        const quoted = `name="${charName.replace(/"/g, '\\"')}"`;
        out = out.replace(nameRe, () => quoted);
        for (const macro of macros) out = out.replace(macroRe(macro), () => charName);
    }
    return out === message ? null : out;
}

function patchQuickReply() {
    if (qrPatched) return true;
    const api = window.quickReplyApi;
    if (!api) return false;
    try {
        let proto = null;
        for (const setName of api.listSets?.() ?? []) {
            const inst = api.getSetByName?.(setName);
            if (inst) { proto = Object.getPrototypeOf(inst); break; }
        }
        if (!proto || typeof proto.executeWithOptions !== 'function') return false;
        if (!proto.__qrpPatched) {
            const orig = proto.executeWithOptions;
            proto.executeWithOptions = async function (qr, options = {}) {
                const isAuto = !!options?.isAutoExecute;
                if (isAuto) autoExecDepth++;
                let pushedTarget = false;
                try {
                    const message = options?.message ?? qr?.message;
                    let finalMessage = message;
                    try {
                        const out = transformQrMessage(message);
                        if (out !== null) {
                            options = { ...options, message: out };
                            finalMessage = out;
                        }
                    } catch (e) {
                        console.error('[qrp] Failed to transform the QR message', e);
                    }
                    try {
                        const targetName = extractQrTargetName(finalMessage);
                        if (targetName) {
                            qrTargetNameStack.push(targetName);
                            pushedTarget = true;
                        }
                    } catch (e) {
                        console.error('[qrp] Failed to extract QR target name', e);
                    }
                    return await orig.call(this, qr, options);
                } finally {
                    if (pushedTarget) qrTargetNameStack.pop();
                    if (isAuto) autoExecDepth--;
                }
            };
            proto.__qrpPatched = true;
        }
        qrPatched = true;
        return true;
    } catch (e) {
        console.error('[qrp] Failed to hook Quick Reply', e);
        return false;
    }
}

let qrRenamePatched = false;

function sanitizeQrFilename(name) {
    return String(name ?? '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim();
}

async function syncRenamedQrSet(targetSet, oldName, newName) {
    const api = window.quickReplyApi;
    if (!api || !targetSet || !oldName || !newName || oldName === newName) return;

    // 컨텍스트 메뉴(contextList)에 이 세트를 연결한 다른 QR 세트를 모두 찾아 저장
    const toSave = [];
    for (const setName of api.listSets?.() ?? []) {
        const set = api.getSetByName?.(setName);
        if (!set || !Array.isArray(set.qrList)) continue;
        let touched = false;
        for (const qr of set.qrList) {
            for (const link of qr.contextList ?? []) {
                if (link?.set === targetSet || link?.set?.name === oldName) {
                    link.set = targetSet;
                    touched = true;
                }
            }
        }
        if (touched && set !== targetSet) toSave.push(set);
    }

    for (const set of toSave) {
        try {
            if (typeof set.performSave === 'function') await set.performSave();
            else await set.save?.();
        } catch (e) {
            console.error(`[qrp] Failed to save QR set "${set.name}" after rename`, e);
        }
    }

    // 기존 이름의 잔여 JSON 파일 제거 (대소문자만 바뀐 경우 등 파일명이 같으면 삭제하지 않음)
    const oldFile = sanitizeQrFilename(oldName).toLowerCase();
    const newFile = sanitizeQrFilename(newName).toLowerCase();
    if (oldFile && oldFile !== newFile) {
        try {
            const headers = getCtx().getRequestHeaders?.();
            if (headers) {
                // 새 파일이 서버에 정상 저장됐는지 먼저 확인한 뒤에만 옛 파일 삭제
                const saveRes = await fetch('/api/quick-replies/save', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify(targetSet),
                });
                if (!saveRes.ok) {
                    console.warn(`[qrp] Skipped removing old QR set file "${oldName}" because saving "${newName}" failed`, saveRes.status);
                } else {
                    const res = await fetch('/api/quick-replies/delete', {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({ name: oldName }),
                    });
                    if (!res.ok) console.warn(`[qrp] Failed to remove old QR set file "${oldName}"`, res.status);
                }
            }
        } catch (e) {
            console.error(`[qrp] Failed to remove old QR set file "${oldName}"`, e);
        }
    }

    if (toSave.length > 0) {
        toastr.info(
            `Updated Context Menu links in ${toSave.length} QR set(s) for "${newName}".`,
            'QR Kit',
        );
    }
}

function patchQrSetRename() {
    if (qrRenamePatched) return true;
    const ui = window.quickReplyApi?.settingsUi;
    if (!ui || typeof ui.renameQrSet !== 'function') return false;
    try {
        const proto = Object.getPrototypeOf(ui);
        const host = typeof proto?.renameQrSet === 'function' ? proto : ui;
        if (!host.__qrpRenamePatched) {
            const orig = host.renameQrSet;
            host.renameQrSet = async function (...args) {
                const targetSet = this.currentQrSet;
                const oldName = targetSet?.name;
                const result = await orig.apply(this, args);
                if (getSettings().syncContextOnRename && targetSet && oldName && targetSet.name && targetSet.name !== oldName) {
                    await syncRenamedQrSet(targetSet, oldName, targetSet.name);
                }
                return result;
            };
            host.__qrpRenamePatched = true;
        }
        qrRenamePatched = true;
        return true;
    } catch (e) {
        console.error('[qrp] Failed to hook QR set rename', e);
        return false;
    }
}

let qrPatchTimer = 0;

function ensureQrPatch() {
    const patchAll = () => {
        const a = patchQuickReply();
        const b = patchQrSetRename();
        return a && b;
    };
    if (patchAll() || qrPatchTimer) return;
    let tries = 0;
    qrPatchTimer = setInterval(() => {
        if (patchAll() || ++tries >= 30) {
            clearInterval(qrPatchTimer);
            qrPatchTimer = 0;
        }
    }, 1000);
}

function warnIfQrUnhooked(scope) {
    if (hasScope(scope, 'qr') && !patchQuickReply()) {
        warn('Could not hook Quick Reply yet (no Quick Reply set found). "QR text" will not apply until it is ready.');
    }
}

// =========================================================
// 4. Char Placeholder - 팝업 (탭 순서: Name, Group, Connection)
// =========================================================

// 팝업 안 스위치 행은 키보드로도 켜고 끌 수 있음
function bindToggleKeys($row) {
    $row.on('keydown', (e) => {
        if (e.target !== $row[0] || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        $row.find('input').trigger('click');
    });
}

function addSettingToggle($into, icon, label, key) {
    const $row = $('<label class="qrp-popup-swap" tabindex="0"></label>')
        .append($('<i></i>').addClass(icon))
        .append($('<span class="qrp-popup-label"></span>').text(label))
        .append($('<span class="qrp-popup-switch"></span>')
            .append($('<input type="checkbox">').prop('checked', !!getSettings()[key]))
            .append('<span class="qrp-popup-slider"></span>'));
    $row.find('input').on('change', function () {
        getSettings()[key] = this.checked;
        save();
    });
    bindToggleKeys($row);
    $into.append($row);
}

function addNameItem($into, icon, label, { active = false, muted = false, onClick, onDelete } = {}) {
    const $item = $('<div class="qrp-popup-item" tabindex="0" role="button"></div>')
        .toggleClass('qrp-active', active)
        .toggleClass('qrp-popup-add', muted)
        .append($('<i class="qrp-popup-icon"></i>').addClass(icon))
        .append($('<span class="qrp-popup-label"></span>').text(label));
    if (onDelete) {
        const $del = $('<i class="fa-solid fa-trash-can qrp-popup-del" role="button" tabindex="0" title="Delete"></i>')
            .appendTo($item);
        onActivate($del, (e) => { e.stopPropagation(); onDelete(); });
    }
    onActivate($item, onClick);
    $into.append($item);
}

let swapInfoOpen = false; // Name 탭 Swap 설명 펼침 상태

function renderNameTab($page, rerender) {
    const { callGenericPopup, POPUP_TYPE } = getCtx();
    const { name: current, charbookmarks } = readStore();
    const $names = $('<div class="qrp-popup-section"></div>').appendTo($page);
    $names.append($('<div class="qrp-popup-note"></div>').text(
        `Replaces the {{char}} placeholder with the name you choose. ${POPUP_HINTS[storeKind()]}`));
    const $list = $('<div class="qrp-popup-list qrp-popup-scroll"></div>').appendTo($names);
    const $addList = $('<div class="qrp-popup-list"></div>').appendTo($names);
    // 저장을 기다리지 않고 선택 표시부터 옮김. 저장에 실패하면 다시 그림
    const pick = async (name, e) => {
        $list.children().removeClass('qrp-active');
        $(e.currentTarget).addClass('qrp-active');
        if (!await setCharName(name)) rerender();
    };

    addNameItem($list, 'fa-solid fa-user', 'Original name', { active: !current, onClick: (e) => pick('', e) });
    for (const name of charbookmarks) {
        addNameItem($list, '', name, {
            active: name === current,
            onClick: (e) => pick(name, e),
            onDelete: async () => { await removeBookmark(name); rerender(); },
        });
    }
    addNameItem($addList, 'fa-solid fa-plus', 'Add alter {{char}}', {
        muted: true,
        onClick: async () => {
            const r = await callGenericPopup('Name for the new alter {{char}}.', POPUP_TYPE.INPUT, '', { okButton: 'Add', cancelButton: 'Cancel' });
            if (typeof r !== 'string' || !await addBookmark(r)) return;
            const $root = $page.closest('.qrp-name-popup'); // rerender하면 $page가 떨어져 나가므로 먼저 잡아둠
            rerender();
            const list = $root.find('.qrp-popup-scroll')[0]; // 새로 추가한 이름 보이기
            if (list) list.scrollTop = list.scrollHeight;
        },
    });

    const $swapSection = $('<div class="qrp-popup-section"></div>').appendTo($page);
    // 스위치 위 제목 + info 아이콘: 누를 때만 스위치 아래에 설명 표시
    const $info = $('<i class="fa-solid fa-circle-info qrp-popup-info" role="button" tabindex="0" title="What is this?" aria-label="What is this?"></i>')
        .toggleClass('qrp-active', swapInfoOpen)
        .attr('aria-expanded', String(swapInfoOpen));
    $('<div class="qrp-popup-seg-title"></div>')
        .append($('<span></span>').text('Swap char and user'), $info)
        .appendTo($swapSection);
    addSettingToggle($swapSection, 'fa-solid fa-right-left', 'Swap {{char}} ↔ {{user}}', 'swapUser');
    const $desc = $('<div class="qrp-popup-seg-desc"></div>')
        .text('Swapped only while this is on. Turn it off and {{char}} / {{user}} go back to normal; nothing is changed permanently.')
        .toggleClass('qrp-open', swapInfoOpen)
        .appendTo($swapSection);
    onActivate($info, () => {
        swapInfoOpen = !swapInfoOpen;
        $info.toggleClass('qrp-active', swapInfoOpen).attr('aria-expanded', String(swapInfoOpen));
        $desc.toggleClass('qrp-open', swapInfoOpen);
    });

    renderScopeSection($page, rerender); // Name 탭 하단 (섹션 사이는 점선)
}

let scopeInfoOpen = false; // Name 탭 Scope 설명 펼침 상태

function renderScopeSection($page, rerender) {
    const kind = storeKind();
    const $scope = $('<div class="qrp-popup-section"></div>').appendTo($page);
    const store = readStore();
    const $seg = $('<div class="qrp-popup-seg"></div>');
    for (const [value, text] of [['prompt', 'Entire prompt'], ['qr', 'QR text']]) {
        const $btn = $('<div class="qrp-popup-seg-btn" tabindex="0" role="button"></div>')
            .text(text)
            .toggleClass('qrp-active', hasScope(store.scope, value))
            .attr('aria-pressed', String(hasScope(store.scope, value)))
            .appendTo($seg);
        onActivate($btn, async () => {
            const current = readStore();
            const saved = await trySaveStore({ ...current, scope: toggleScope(current.scope, value) }, 'Failed to save the scope');
            if (!saved) return;
            warnIfQrUnhooked(getEffectiveScope());
            rerender();
        });
    }
    const $info = $('<i class="fa-solid fa-circle-info qrp-popup-info" role="button" tabindex="0" title="What is this?"></i>')
        .toggleClass('qrp-active', scopeInfoOpen);
    const $desc = $('<div class="qrp-popup-seg-desc"></div>')
        .toggleClass('qrp-open', scopeInfoOpen)
        .append($('<div></div>').text('Turn on either, both or neither. With both off, nothing is replaced.'))
        .append($('<div></div>').text('Entire prompt: applies to the card, lorebook, persona and chat history while /gen or /genraw runs. Not applied to Quick Reply text.'))
        .append($('<div></div>').text('QR text: affects the {{char}} / {{user}} placeholders in a Quick Reply that contains /gen, /genraw, /send, /sendas, /sys or /comment, when you run it with its button. Not applied to commands typed in chat.'));
    const toggleInfo = () => {
        scopeInfoOpen = !scopeInfoOpen;
        $info.toggleClass('qrp-active', scopeInfoOpen);
        $desc.toggleClass('qrp-open', scopeInfoOpen);
    };
    onActivate($info, toggleInfo);
    $scope.append($('<div class="qrp-popup-seg-title"></div>')
        .append($('<span></span>').text(
            kind === 'character' ? 'Scope for this character'
            : kind === 'group' ? 'Scope for this chat'
            : 'Scope'))
        .append($info));
    $scope.append($seg);
    $scope.append($desc);
}

function renderGroupTab($page) {
    const $extra = $('<div class="qrp-popup-section"></div>').appendTo($page);
    $extra.append($('<div class="qrp-popup-seg-title"></div>').append($('<span></span>').text('Also apply the name to')));
    addSettingToggle($extra, 'fa-solid fa-users', '{{group}}', 'applyGroup');
    addSettingToggle($extra, 'fa-solid fa-user-check', '{{groupNotMuted}}', 'applyGroupNotMuted');
    addSettingToggle($extra, 'fa-solid fa-user-slash', '{{notChar}}', 'applyNotChar');
    $extra.append($('<div class="qrp-popup-note"></div>').text(
        'When a name other than "Original name" is selected, these placeholders also become that name, just like {{char}}.'));
}

let connInfoOpen = false; // Connection 탭 설명 펼침 상태

// 팝업의 Connection 탭: 패널의 Command Connection과 같은 전역 설정을 편집 (변경된 키만 갱신)
function syncPanelConnUi(patch) {
    if (!patch || 'profileEnabled' in patch) {
        $('#qrp_profile_enabled').prop('checked', !!getSettings().profileEnabled);
    }
    if (!patch || 'connAutoExecOnly' in patch) {
        $('#qrp_conn_auto_only').prop('checked', !!getSettings().connAutoExecOnly);
    }
    if (!patch || 'profileId' in patch) refreshProfileSelect();
    if (!patch || 'preset' in patch) refreshPresetSelect();
    if (!patch || 'source' in patch) refreshSourceSelect();
    if (!patch || 'model' in patch || 'savedModels' in patch) refreshModelSelect();
    if (!patch || 'profileEnabled' in patch || 'connMode' in patch) updateConnUi();
}

function renderConnectionTab($page, rerender) {
    const s = getSettings();
    const mode = s.connMode === 'preset' ? 'preset' : 'profile';
    const commit = (patch) => {
        Object.assign(getSettings(), patch);
        save();
        syncPanelConnUi(patch);
        rerender();
    };
    const title = (text) => $('<div class="qrp-popup-seg-title"></div>').append($('<span></span>').text(text));
    const note = (text) => $('<div class="qrp-popup-note"></div>').text(text);

    const $main = $('<div class="qrp-popup-section"></div>').appendTo($page);
    const $toggle = $('<label class="qrp-popup-swap" tabindex="0"></label>')
        .append('<i class="fa-solid fa-plug"></i>')
        .append($('<span class="qrp-popup-label"></span>').text('Switch connection for commands'))
        .append($('<span class="qrp-popup-switch"></span>')
            .append($('<input type="checkbox">').prop('checked', !!s.profileEnabled))
            .append('<span class="qrp-popup-slider"></span>'))
        .appendTo($main);
    $toggle.find('input').on('change', function () { commit({ profileEnabled: this.checked }); });
    bindToggleKeys($toggle);
    // 스위치 이름 바로 옆의 info 아이콘: 누를 때만 설명 표시
    const $info = $('<i class="fa-solid fa-circle-info qrp-popup-info" role="button" tabindex="0" title="What is this?" aria-label="What is this?"></i>')
        .toggleClass('qrp-active', connInfoOpen)
        .attr('aria-expanded', String(connInfoOpen))
        .insertAfter($toggle.find('.qrp-popup-label'));
    const $desc = $('<div class="qrp-popup-seg-desc"></div>')
        .text('Used only while /gen or /genraw runs. Shared by all characters and chats.')
        .toggleClass('qrp-open', connInfoOpen)
        .appendTo($main);
    onActivate($info, (e) => {
        e.preventDefault();  // label 안이라 막지 않으면 스위치가 같이 눌림
        e.stopPropagation();
        connInfoOpen = !connInfoOpen;
        $info.toggleClass('qrp-active', connInfoOpen).attr('aria-expanded', String(connInfoOpen));
        $desc.toggleClass('qrp-open', connInfoOpen);
    });

    // 스위치가 꺼져 있으면 아래 설정은 보이되 조작만 막음
    const $conn = $('<div class="qrp-popup-section"></div>')
        .toggleClass('qrp-disabled', !s.profileEnabled)
        .prop('inert', !s.profileEnabled)
        .appendTo($page);
    const $autoToggle = $('<label class="qrp-popup-swap" tabindex="0"></label>')
        .append('<i class="fa-solid fa-bolt"></i>')
        .append($('<span class="qrp-popup-label"></span>').text('Auto-Execute QRs only'))
        .append($('<span class="qrp-popup-switch"></span>')
            .append($('<input type="checkbox">').prop('checked', !!s.connAutoExecOnly))
            .append('<span class="qrp-popup-slider"></span>'))
        .appendTo($conn);
    $autoToggle.find('input').on('change', function () { commit({ connAutoExecOnly: this.checked }); });
    bindToggleKeys($autoToggle);
    const $seg = $('<div class="qrp-popup-seg"></div>').appendTo($conn);
    const hasProfiles = getProfiles().length > 0;
    for (const [value, text] of [['profile', 'Connection Profile'], ['preset', 'Preset + Model']]) {
        const $btn = $('<div class="qrp-popup-seg-btn" tabindex="0" role="button"></div>')
            .text(text)
            .toggleClass('qrp-active', mode === value)
            .appendTo($seg);
        onActivate($btn, () => {
            if (value === 'profile' && !hasProfiles) {
                warn('No Connection Profiles found.');
                return;
            }
            commit({ connMode: value });
        });
    }

    const addSelect = (items, selected, onChange) => {
        const $sel = $('<select class="text_pole"></select>');
        fillSelect($sel, items, selected, '(No change)');
        return $sel.on('change', function () { onChange(this.value); });
    };

    if (mode === 'profile') {
        $conn.append(title('Connection Profile'));
        $conn.append(addSelect(getProfiles().map(p => ({ value: p.id, text: p.name })), s.profileId,
            v => commit({ profileId: v })));
        return;
    }

    $conn.append(title('Preset'), addSelect(presetItems(), s.preset, v => commit({ preset: v })));
    $conn.append(title('Source'), addSelect(sourceItems(), s.source, v => commit({ source: v })));

    const saved = cleanSavedModels(s.savedModels);
    const cur = sanitizeModel(s.model);
    const list = cur && !saved.includes(cur) ? [...saved, cur] : saved;
    const $pick = $('<div class="qrp-popup-row"></div>')
        .append(addSelect(list.map(m => ({ value: m, text: m })), cur, v => commit({ model: sanitizeModel(v) })));
    const $del = $('<div class="menu_button fa-solid fa-trash-can" tabindex="0" role="button" title="Delete model"></div>')
        .toggleClass('disabled', !cur)
        .appendTo($pick);
    onActivate($del, () => {
        if (cur) commit({ savedModels: saved.filter(m => m !== cur), model: '' });
    });

    const $input = $('<input class="text_pole" type="text" autocomplete="off" placeholder="Model ID">');
    const add = () => {
        const v = sanitizeModel($input.val());
        if (v) commit({ savedModels: saved.includes(v) ? saved : [...saved, v], model: v });
    };
    $input.on('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        e.stopPropagation();
        add();
    });
    const $add = onActivate($('<div class="menu_button" tabindex="0" role="button">Add model</div>'), add);
    $conn.append(title('Model'), $pick, $('<div class="qrp-popup-row"></div>').append($input, $add));
    $conn.append(note('Chat Completion only. Applied in this order: preset, source, model.'));
}

const POPUP_HINTS = {
    character: 'Saved for this character.',
    group: 'Saved for this group chat.',
    global: 'No character or group is open, so this is saved globally.',
};

const TAB_RENDERERS = {
    name: renderNameTab,
    placeholders: renderGroupTab,
    connection: renderConnectionTab,
};

// 탭 이름이 하나라도 칸을 넘치면 모든 탭을 앞 세 글자로 줄임 (폭이 바뀔 때만 재측정)
function fitTabs(bar) {
    const width = bar.clientWidth;
    if (!width || width === bar.__qrpLastWidth) return;
    bar.__qrpLastWidth = width;
    const tabs = [...bar.children];
    for (const tab of tabs) {
        if (tab.textContent !== tab.dataset.label) tab.textContent = tab.dataset.label;
    }
    if (!tabs.some(tab => tab.scrollWidth > tab.clientWidth)) return;
    for (const tab of tabs) {
        const short = tab.dataset.label.slice(0, 3);
        if (tab.textContent !== short) tab.textContent = short;
    }
}

let namePopupOpen = false;

async function openNamePopup() {
    if (namePopupOpen) return;
    namePopupOpen = true;
    const { callGenericPopup, POPUP_TYPE } = getCtx();
    const $root = $('<div class="qrp-name-popup"></div>');

    scopeInfoOpen = false;
    connInfoOpen = false;
    swapInfoOpen = false;
    let activeTab = 'name';
    let listScroll = 0;           // 다시 그려도 이름 목록의 스크롤 위치 유지

    $root.append($('<h3 class="qrp-popup-title"></h3>').text('Char Placeholder'));

    const $tabs = $('<div class="qrp-popup-tabs"></div>').appendTo($root);
    const tabs = [['name', 'Name'], ['placeholders', 'Group']];
    if (getSettings().connTab) tabs.push(['connection', 'Connection']);
    const tabEls = new Map();
    const $page = $('<div class="qrp-popup-page"></div>').appendTo($root);

    const renderPage = () => {
        const oldList = $page.find('.qrp-popup-scroll')[0];
        if (oldList) listScroll = oldList.scrollTop;
        for (const [id, $tab] of tabEls) {
            $tab.toggleClass('qrp-active', activeTab === id);
        }
        $page.empty();
        TAB_RENDERERS[activeTab]($page, renderPage);
        $page.find('.qrp-popup-scroll').scrollTop(listScroll);
    };

    for (const [id, text] of tabs) {
        const $tab = $('<div class="qrp-popup-tab" tabindex="0" role="button"></div>')
            .text(text)
            .attr({ 'data-label': text, title: text, 'aria-label': text })
            .appendTo($tabs);
        tabEls.set(id, $tab);
        onActivate($tab, () => {
            if (activeTab === id) return;
            activeTab = id;
            renderPage();
        });
    }

    const tabsObserver = new ResizeObserver(() => fitTabs($tabs[0]));
    tabsObserver.observe($tabs[0]);

    renderPage();
    try {
        await callGenericPopup($root[0], POPUP_TYPE.TEXT, '', { okButton: 'Close', allowVerticalScrolling: true });
    } finally {
        tabsObserver.disconnect();
        namePopupOpen = false;
    }
}

// =========================================================
// 5. 설정 패널 UI
// =========================================================

const switchHtml = (id, title, checked, hasInfo = false) => `
    <label class="qrp-opt" for="${id}">
        <span class="qrp-opt-title">${title}</span>
        ${hasInfo ? '<i class="fa-solid fa-circle-info qrp-info-btn" role="button" tabindex="0" title="What is this?" aria-label="What is this?" aria-expanded="false"></i>' : ''}
        <span class="qrp-switch"><input type="checkbox" id="${id}" ${checked ? 'checked' : ''}><span class="qrp-slider"></span></span>
    </label>`;

const dirtyHtml = (id) => `<span class="qrp-dirty" id="${id}_dirty" hidden></span>`;

const draftButtons = (id) => `
    <span class="qrp-head-btns">
        <button type="button" class="qrp-icon-btn" id="${id}_save" title="Save as the reset value" aria-label="Save as the reset value" disabled><i class="fa-solid fa-floppy-disk"></i></button>
        <button type="button" class="qrp-icon-btn" id="${id}_reset" title="Reset to the saved value" aria-label="Reset to the saved value" disabled><i class="fa-solid fa-rotate-left"></i></button>
    </span>`;

const tablerIcon = (paths) =>
    `<svg class="qrp-ti" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths.map(d => `<path d="${d}"/>`).join('')}</svg>`;

const TAB_ICONS = {
    popup: tablerIcon([
        'M4 4m0 1a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z',
        'M14 4m0 1a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z',
        'M4 14m0 1a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z',
        'M14 14m0 1a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z',
    ]),
    conn: tablerIcon([
        'M9.785 6l8.215 8.215l-2.054 2.054a5.81 5.81 0 1 1 -8.215 -8.215l2.054 -2.054z',
        'M4 20l3.5 -3.5',
        'M15 4l-3.5 3.5',
        'M20 9l-3.5 3.5',
    ]),
    hidden: tablerIcon([
        'M10.585 10.587a2 2 0 0 0 2.829 2.828',
        'M16.681 16.673a8.717 8.717 0 0 1 -4.681 1.327c-3.6 0 -6.6 -2 -9 -6c1.272 -2.12 2.712 -3.678 4.32 -4.674m2.86 -1.146a9.055 9.055 0 0 1 1.82 -.18c3.6 0 6.6 2 9 6c-.666 1.11 -1.379 2.067 -2.138 2.87',
        'M3 3l18 18',
    ]),
    other: tablerIcon([
        'M14 6m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
        'M4 6l8 0',
        'M16 6l4 0',
        'M8 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
        'M4 12l2 0',
        'M10 12l10 0',
        'M17 18m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
        'M4 18l11 0',
        'M19 18l1 0',
    ]),
};

const PANEL_TABS = [
    { key: 'popup', icon: TAB_ICONS.popup, tab: 'CTX Menu', title: 'Popup Context Menu', desc: 'Shows the Quick Reply Context Menu (⋮) as a centered popup', toggleId: 'qrp_enabled', enabledKey: 'enabled' },
    { key: 'conn', icon: TAB_ICONS.conn, tab: 'Connection', title: 'Command Connection', desc: 'Temporarily switches connection while /gen or /genraw runs', toggleId: 'qrp_profile_enabled', enabledKey: 'profileEnabled' },
    { key: 'hidden', icon: TAB_ICONS.hidden, tab: 'History', title: 'Hidden Slash History', desc: "Includes hidden (eye-closed) past command messages in the context during /gen and /genraw when their name exactly matches the QR's /sendas name", toggleId: 'qrp_hidden_enabled', enabledKey: 'hiddenHistoryEnabled' },
    { key: 'other', icon: TAB_ICONS.other, tab: 'Other', title: 'Other Settings', desc: 'Empty QR buttons, send bar shortcut and editor fixes' },
];

function settingsHtml(s) {
    const defaultActive = PANEL_TABS[0].key;
    const tabButtons = PANEL_TABS.map(m => {
        const on = m.enabledKey ? !!s[m.enabledKey] : true;
        const isActive = m.key === defaultActive;
        return `
        <button type="button" role="tab" class="qrp-tab${isActive ? ' qrp-tab-active' : ''}${on ? '' : ' qrp-tab-off'}"
                data-qrp-tab="${m.key}" aria-selected="${isActive}">
            <span class="qrp-tab-icon">${m.icon}</span><span class="qrp-tab-label">${m.tab}</span>
        </button>`;
    }).join('');

    const cardHead = (m) => {
        const on = m.enabledKey ? !!s[m.enabledKey] : true;
        const toggle = m.toggleId
            ? `<label class="qrp-switch" title="On / Off">
                    <input type="checkbox" id="${m.toggleId}" ${on ? 'checked' : ''}>
                    <span class="qrp-slider"></span>
               </label>`
            : '';
        return `
        <div class="qrp-mod-head">
            <div class="qrp-mod-text">
                <div class="qrp-head">${m.title}</div>
                <small class="qrp-desc">${m.desc}</small>
            </div>
            ${toggle}
        </div>`;
    };

    const cardOpen = (key) => {
        const m = PANEL_TABS.find(t => t.key === key);
        const on = m.enabledKey ? !!s[m.enabledKey] : true;
        const isActive = key === defaultActive;
        return `<div class="qrp-mod${isActive ? ' qrp-mod-active' : ''}${on ? '' : ' qrp-off'}" data-qrp-card="${key}" role="tabpanel">${cardHead(m)}`;
    };

    return `
    <div class="qrp-settings inline-drawer">
        <div class="inline-drawer-toggle inline-drawer-header">
            <b>QR Kit</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content">
            <div class="qrp-mods" id="qrp_mods">
                <div class="qrp-tabs" role="tablist">${tabButtons}</div>

                ${cardOpen('popup')}
                    <div class="qrp-mod-body"${s.enabled ? '' : ' inert'}>
                        <fieldset class="qrp-box">
                            <div class="qrp-item" id="qrp_cols_item">
                                <div class="qrp-head-row">
                                    <span class="qrp-opt-title">Columns <b id="qrp_cols_val">${s.columns}</b> ${dirtyHtml('qrp_cols')}</span>
                                    ${draftButtons('qrp_cols')}
                                </div>
                                <input type="range" id="qrp_cols" class="qrp-range" min="1" max="4" step="1" value="${s.columns}">
                            </div>
                            <div class="qrp-item" id="qrp_width_item">
                                <div class="qrp-head-row">
                                    <span class="qrp-opt-title">Popup width <b id="qrp_width_val">${s.width}</b>px ${dirtyHtml('qrp_width')}</span>
                                    ${draftButtons('qrp_width')}
                                </div>
                                <input type="range" id="qrp_width" class="qrp-range" min="240" max="720" step="10" value="${s.width}">
                                <small class="qrp-hint">On narrow screens the popup never exceeds 92% of the screen width, so a larger value has no effect on phones.</small>
                            </div>
                            <div class="qrp-item" id="qrp_max_height_item">
                                <div class="qrp-head-row">
                                    <span class="qrp-opt-title">Popup max height <b id="qrp_max_height_val">${s.maxHeight}</b>% ${dirtyHtml('qrp_max_height')}</span>
                                    ${draftButtons('qrp_max_height')}
                                </div>
                                <input type="range" id="qrp_max_height" class="qrp-range" min="20" max="90" step="2" value="${s.maxHeight}">
                                <small class="qrp-hint">Limits the popup height as a percentage of the screen height; extra items scroll inside.</small>
                            </div>
                            <div class="qrp-item" id="qrp_opacity_item">
                                <div class="qrp-head-row">
                                    <span class="qrp-opt-title">Popup opacity <b id="qrp_opacity_val">${s.opacity}</b>% ${dirtyHtml('qrp_opacity')}</span>
                                    ${draftButtons('qrp_opacity')}
                                </div>
                                <input type="range" id="qrp_opacity" class="qrp-range" min="0" max="100" step="5" value="${s.opacity}">
                                <small class="qrp-hint">Changes only the popup background. Text and buttons stay as they are.</small>
                            </div>
                            <div class="qrp-item" id="qrp_shadow_item">
                                ${switchHtml('qrp_shadow', 'Popup shadow', s.shadow)}
                                <small class="qrp-desc">Shadow around the edge of the popup.</small>
                            </div>
                            <div class="qrp-item" id="qrp_dim_item">
                                ${switchHtml('qrp_dim', 'Dim the screen behind the popup', s.dim)}
                                <small class="qrp-desc">Darkens and blurs the chat behind the popup.</small>
                            </div>
                            <div class="qrp-item" id="qrp_align_item">
                                <div class="qrp-sub-title">Text alignment</div>
                                <div class="qrp-mode qrp-choice">
                                    <label class="qrp-mode-opt"><input type="radio" name="qrp_align" value="left"><span>Left</span></label>
                                    <label class="qrp-mode-opt"><input type="radio" name="qrp_align" value="center"><span>Center</span></label>
                                    <label class="qrp-mode-opt"><input type="radio" name="qrp_align" value="right"><span>Right</span></label>
                                </div>
                            </div>
                            <div class="qrp-item" id="qrp_pos_item">
                                <div class="qrp-sub-title">Popup position</div>
                                <div class="qrp-mode qrp-choice">
                                    <label class="qrp-mode-opt"><input type="radio" name="qrp_pos" value="center"><span>Center</span></label>
                                    <label class="qrp-mode-opt"><input type="radio" name="qrp_pos" value="qrbar"><span>Above QR bar</span></label>
                                    <label class="qrp-mode-opt"><input type="radio" name="qrp_pos" value="topbar"><span>Below top bar</span></label>
                                </div>
                            </div>
                        </fieldset>
                    </div>
                </div>

                ${cardOpen('conn')}
                    <div class="qrp-mod-body qrp-mod-body-keep">
                        <fieldset class="qrp-box">
                            <div class="qrp-item" id="qrp_conn_auto_item">
                                ${switchHtml('qrp_conn_auto_only', 'Auto-Execute QRs only', s.connAutoExecOnly, true)}
                                <small class="qrp-desc qrp-desc-fold">Only switches the connection when /gen or /genraw is triggered by an Auto-Execute Quick Reply (startup, user/AI message, chat change, new chat, group member draft, before generation, etc.). Manual QR clicks and typed commands keep the current connection.</small>
                            </div>
                            <div class="qrp-item" id="qrp_conn_mode_item">
                                <div class="qrp-mode">
                                    <label class="qrp-mode-opt"><input type="radio" name="qrp_conn_mode" value="profile"><span>Connection Profile</span></label>
                                    <label class="qrp-mode-opt"><input type="radio" name="qrp_conn_mode" value="preset"><span>Preset + Model</span></label>
                                </div>
                                <small class="qrp-desc">Only the selected mode is applied. Settings in the other mode are kept but ignored.</small>
                            </div>
                            <div class="qrp-item" id="qrp_conn_profile_item">
                                <div class="qrp-sub-title">
                                    <span>Connection Profile</span>
                                    <i id="qrp_profile_info" class="fa-solid fa-circle-info qrp-info-btn" role="button" tabindex="0" title="What is this?" aria-label="What is this?" aria-expanded="false"></i>
                                </div>
                                <select id="qrp_profile_id" class="text_pole"></select>
                                <small id="qrp_profile_hint" class="qrp-hint qrp-desc-fold"></small>
                            </div>
                            <div class="qrp-item" id="qrp_conn_preset_item">
                                <div class="qrp-sub-title">
                                    <span>Preset + Model</span>
                                    <i class="fa-solid fa-circle-info qrp-info-btn" role="button" tabindex="0" title="What is this?" aria-label="What is this?" aria-expanded="false"></i>
                                </div>
                                <select id="qrp_preset" class="text_pole"></select>
                                <select id="qrp_source" class="text_pole"></select>
                                <div class="qrp-model-row">
                                    <select id="qrp_model_select" class="text_pole"></select>
                                    <button type="button" class="qrp-icon-btn qrp-model-del" id="qrp_model_del"
                                            title="Remove selected model from the list" aria-label="Remove selected model from the list" disabled>
                                        <i class="fa-solid fa-trash-can"></i>
                                    </button>
                                </div>
                                <div class="qrp-model-row">
                                    <input id="qrp_model_input" class="text_pole" type="text" autocomplete="off"
                                           placeholder="Enter a model ID (e.g. gemini-2.5-flash)" value="">
                                    <button type="button" class="qrp-model-add" id="qrp_model_add" disabled>Add model</button>
                                </div>
                                <small class="qrp-hint qrp-desc-fold">Chat Completion only. Applied in this order: preset, source, model. Leave Preset on "(No change)" to switch only the source/model without losing unsaved edits in your current preset.</small>
                            </div>
                            <div class="qrp-item">
                                ${switchHtml('qrp_conn_tab', 'Show Connection tab in Char Placeholder', s.connTab)}
                                <small class="qrp-desc">Adds a tab after Group in the Char Placeholder popup to manage these connection settings.</small>
                            </div>
                        </fieldset>
                    </div>
                </div>

                ${cardOpen('hidden')}
                    <div class="qrp-mod-body"${s.hiddenHistoryEnabled ? '' : ' inert'}>
                        <fieldset class="qrp-box">
                            <div class="qrp-item" id="qrp_hidden_pos_item">
                                <div class="qrp-sub-title">Insertion position</div>
                                <div class="qrp-mode qrp-choice">
                                    <label class="qrp-mode-opt"><input type="radio" name="qrp_hidden_pos" value="original"><span>Original position</span></label>
                                    <label class="qrp-mode-opt"><input type="radio" name="qrp_hidden_pos" value="depth"><span>In-chat @Depth</span></label>
                                </div>
                                <small class="qrp-hint">Original position temporarily unhides matching messages in chat during /gen. For /genraw, messages are prepended to the prompt (or appended when Depth is 0).</small>
                            </div>
                            <div class="qrp-item" id="qrp_hidden_depth_item">
                                <div class="qrp-sub-title">Depth &amp; Role</div>
                                <div class="qrp-field-row">
                                    <label class="qrp-field">
                                        <span class="qrp-field-label">Depth (@D)</span>
                                        <input id="qrp_hidden_depth" class="text_pole" type="number" min="0" step="1" value="${Math.max(0, Math.floor(Number(s.hiddenHistoryDepth) || 0))}">
                                    </label>
                                    <label class="qrp-field">
                                        <span class="qrp-field-label">Role</span>
                                        <select id="qrp_hidden_role" class="text_pole">
                                            <option value="system">System</option>
                                            <option value="user">User</option>
                                            <option value="assistant">Assistant</option>
                                        </select>
                                    </label>
                                </div>
                                <small class="qrp-hint">Formatted with --- separators (newline + --- + newline + content + newline + --- + newline).</small>
                            </div>
                            <div class="qrp-item" id="qrp_hidden_max_item">
                                <div class="qrp-sub-title">Max messages (0 = unlimited)</div>
                                <input id="qrp_hidden_max" class="text_pole" type="number" min="0" step="1" value="${Math.max(0, Math.floor(Number(s.hiddenHistoryMax) || 0))}">
                                <small class="qrp-hint">Maximum number of most recent matching hidden messages to include.</small>
                            </div>
                            <div class="qrp-item" id="qrp_hidden_exclude_item">
                                <div class="qrp-sub-title">Excluded /sendas names</div>
                                <div class="qrp-model-row">
                                    <input id="qrp_hidden_exclude_input" class="text_pole" type="text" autocomplete="off"
                                           placeholder="Enter a /sendas name to exclude" value="">
                                    <button type="button" class="qrp-model-add" id="qrp_hidden_exclude_add" disabled>Add</button>
                                </div>
                                <div id="qrp_hidden_exclude_list" class="qrp-chip-list"></div>
                                <small id="qrp_hidden_exclude_hint" class="qrp-hint"></small>
                            </div>
                        </fieldset>
                    </div>
                </div>

                ${cardOpen('other')}
                    <div class="qrp-mod-body">
                        <fieldset class="qrp-box">
                            <div class="qrp-item">
                                ${switchHtml('qrp_empty_menu', 'Hide ⋮ button on empty QRs', s.emptyQrOpensMenu, true)}
                                <small class="qrp-desc qrp-desc-fold">For an empty Quick Reply (no message) with a Context Menu, hides its ⋮ button and opens the menu when you click the QR button itself. Works with or without popup mode.</small>
                            </div>
                            <div class="qrp-item">
                                ${switchHtml('qrp_send_btn_opt', 'Show Char Placeholder button in the send bar', s.sendButton, true)}
                                <small class="qrp-desc qrp-desc-fold">Adds a button to the message input bar that opens the Char Placeholder popup, so you don't have to go through the wand (Extensions) menu.</small>
                                <div class="qrp-mode qrp-send-side">
                                    <label class="qrp-mode-opt"><input type="radio" name="qrp_send_side" value="left"><span>Left</span></label>
                                    <label class="qrp-mode-opt"><input type="radio" name="qrp_send_side" value="right"><span>Right</span></label>
                                </div>
                            </div>
                            <div class="qrp-item" id="qrp_send_accent_item">
                                ${switchHtml('qrp_send_accent', 'Highlight the button while an alter name is applied', s.sendButtonAccent, true)}
                                <small class="qrp-desc qrp-desc-fold">Colors the send bar button with the theme's quote color when a name other than the original is selected and Entire prompt or QR text is on.</small>
                            </div>
                            <div class="qrp-item">
                                ${switchHtml('qrp_editor_fix', 'Mobile touch fix for the QR editor', s.mobileEditorFix)}
                                <small class="qrp-desc">On touch screens, the Context Menu list in the Quick Reply editor can only be dragged by its ☰ handle, so the dropdowns and checkboxes can be tapped. Turn this off if SillyTavern fixes the problem itself.</small>
                            </div>
                            <div class="qrp-item">
                                ${switchHtml('qrp_sync_rename', '(experimental) Sync Context Menu links on QR set rename', s.syncContextOnRename)}
                                <small class="qrp-desc">When you rename a Quick Reply Set, updates and saves Context Menu links referencing it across other sets and removes the leftover old set file so it is not duplicated on reload. Turn this off if SillyTavern fixes the problem itself.</small>
                            </div>
                        </fieldset>
                    </div>
                </div>

            </div>
        </div>
    </div>`;
}

const DRAFT_RANGES = [
    ['qrp_cols', 'columns', '--qrp-cols', ''],
    ['qrp_width', 'width', '--qrp-width', 'px'],
    ['qrp_max_height', 'maxHeight', '--qrp-max-height', 'dvh'],
    ['qrp_opacity', 'opacity', '--qrp-opacity', '%'],
];

function fillSelect($sel, items, selected, emptyLabel) {
    const wanted = selected ?? '';
    const next = [{ value: '', text: emptyLabel }, ...items];
    if (wanted && !next.some(it => it.value === wanted)) {
        next.push({ value: wanted, text: wanted });
    }
    const sel = $sel[0];
    const cur = sel?.options;
    const same = cur && cur.length === next.length
        && next.every((it, i) => cur[i].value === it.value && cur[i].textContent === it.text);
    if (!same && sel) {
        const frag = document.createDocumentFragment();
        for (const it of next) {
            const opt = document.createElement('option');
            opt.value = it.value;
            opt.textContent = it.text;
            frag.append(opt);
        }
        sel.replaceChildren(frag);
    }
    if ($sel.val() !== wanted) $sel.val(wanted);
}

function updateDraftRangeUi(id, key, on) {
    const s = getSettings();
    const saved = s[`${key}Saved`];
    const dirty = s[key] !== saved;
    const dirtyEl = document.getElementById(`${id}_dirty`);
    if (dirtyEl) {
        const nextText = `(saved: ${saved})`;
        if (dirtyEl.textContent !== nextText) dirtyEl.textContent = nextText;
        dirtyEl.hidden = !dirty;
    }
    const dis = !on || !dirty;
    const saveBtn = document.getElementById(`${id}_save`);
    const resetBtn = document.getElementById(`${id}_reset`);
    if (saveBtn) saveBtn.disabled = dis;
    if (resetBtn) resetBtn.disabled = dis;
}

function syncModState(key, on, inertBody = true) {
    const root = document.getElementById('qrp_mods');
    if (!root) return;
    const card = root.querySelector(`.qrp-mod[data-qrp-card="${key}"]`);
    if (card) {
        card.classList.toggle('qrp-off', !on);
        const body = card.querySelector('.qrp-mod-body');
        if (body && inertBody) body.inert = !on;
    }
    root.querySelector(`.qrp-tab[data-qrp-tab="${key}"]`)?.classList.toggle('qrp-tab-off', !on);
}

function updateLayoutUi() {
    const s = getSettings();
    const on = !!s.enabled;
    syncModState('popup', on, true);
    for (const [id, key] of DRAFT_RANGES) {
        $(`#${id}_item`).toggleClass('qrp-disabled', !on);
        $(`#${id}`).prop('disabled', !on);
        updateDraftRangeUi(id, key, on);
    }
    $('#qrp_align_item, #qrp_pos_item, #qrp_shadow_item, #qrp_dim_item').toggleClass('qrp-disabled', !on)
        .find('input').prop('disabled', !on);
}

function bindCheck(id, key, after) {
    $(`#${id}`).on('change', function () {
        getSettings()[key] = this.checked;
        applySettings();
        save();
        after?.();
    });
}

function bindPopupMenuControls() {
    const bindDraftRange = (id, key, cssVar, unit) => {
        const $in = $(`#${id}`);
        const valEl = document.getElementById(`${id}_val`);
        $in.on('input', function () {
            const num = Number(this.value);
            if (valEl) valEl.textContent = this.value;
            const s = getSettings();
            s[key] = num;
            document.documentElement.style.setProperty(cssVar, `${num}${unit}`);
            save();
            updateDraftRangeUi(id, key, !!s.enabled);
        });
        $(`#${id}_save`).on('click', () => {
            const s = getSettings();
            s[`${key}Saved`] = s[key];
            save();
            updateDraftRangeUi(id, key, !!s.enabled);
        });
        $(`#${id}_reset`).on('click', () => {
            $in.val(getSettings()[`${key}Saved`]).trigger('input');
        });
    };

    bindCheck('qrp_enabled', 'enabled', updateLayoutUi);
    bindCheck('qrp_shadow', 'shadow');
    bindCheck('qrp_dim', 'dim');
    for (const [id, key, cssVar, unit] of DRAFT_RANGES) bindDraftRange(id, key, cssVar, unit);
    for (const [name, key] of [['qrp_align', 'textAlign'], ['qrp_pos', 'position']]) {
        $(`input[name="${name}"][value="${getSettings()[key]}"]`).prop('checked', true);
        $(`input[name="${name}"]`).on('change', function () {
            getSettings()[key] = this.value;
            applySettings();
            save();
        });
    }
    updateLayoutUi();
}

function refreshProfileSelect() {
    const profiles = getProfiles();
    const hasProfiles = profiles.length > 0;
    fillSelect($('#qrp_profile_id'),
        profiles.map(p => ({ value: p.id, text: p.name })),
        getSettings().profileId, '(No change)');
    $('#qrp_profile_hint')
        .text(hasProfiles
            ? 'Switches to this saved Connection Profile (API, model, templates, etc.). Save your main connection as a profile too so it restores cleanly (switching reloads saved presets, discarding unsaved preset edits).'
            : 'The Connection Manager extension was not found (it may be disabled, or no profiles exist).')
        .toggleClass('qrp-desc-fold', hasProfiles);
    $('#qrp_profile_info').prop('hidden', !hasProfiles);
    $('input[name="qrp_conn_mode"][value="profile"]').prop('disabled', !hasProfiles);
}

function presetItems() {
    return $('#settings_preset_openai option').toArray()
        .map(o => o.textContent.trim())
        .filter(Boolean)
        .map(t => ({ value: t, text: t }));
}

function refreshPresetSelect() {
    fillSelect($('#qrp_preset'), presetItems(), getSettings().preset, '(No change)');
}

function sourceItems() {
    return $('#chat_completion_source option').toArray()
        .filter(o => o.value && o.textContent.trim())
        .map(o => ({ value: o.value, text: o.textContent.trim() }));
}

function refreshSourceSelect() {
    fillSelect($('#qrp_source'), sourceItems(), getSettings().source, '(No change)');
}

function refreshModelSelect() {
    const s = getSettings();
    const list = cleanSavedModels(s.savedModels);
    const cur = sanitizeModel(s.model);
    if (cur && !list.includes(cur)) list.push(cur);
    fillSelect($('#qrp_model_select'),
        list.map(m => ({ value: m, text: m })),
        cur, '(No change)');
    $('#qrp_model_del').prop('disabled', !cur);
}

function updateModelAddBtn() {
    const v = sanitizeModel($('#qrp_model_input').val());
    $('#qrp_model_add').prop('disabled', !v);
}

function updateConnUi() {
    const s = getSettings();
    const on = !!s.profileEnabled;
    const mode = s.connMode === 'preset' ? 'preset' : 'profile';
    syncModState('conn', on, false);
    $(`input[name="qrp_conn_mode"][value="${mode}"]`).prop('checked', true);

    const flags = [
        ['qrp_conn_auto_item', !on],
        ['qrp_conn_mode_item', !on],
        ['qrp_conn_profile_item', !on || mode !== 'profile'],
        ['qrp_conn_preset_item', !on || mode !== 'preset'],
    ];
    for (const [id, off] of flags) {
        const el = document.getElementById(id);
        if (!el) continue;
        el.inert = off;
        el.classList.toggle('qrp-disabled', off);
    }
}

function bindConnectionControls() {
    bindCheck('qrp_profile_enabled', 'profileEnabled', updateConnUi);
    bindCheck('qrp_conn_auto_only', 'connAutoExecOnly');
    bindCheck('qrp_conn_tab', 'connTab');

    $('input[name="qrp_conn_mode"]').on('change', function () {
        getSettings().connMode = this.value;
        save();
        updateConnUi();
    });

    const bindSelect = (id, key, refresh) => {
        const $el = $(`#${id}`);
        let lastRefresh = 0;
        $el.on('focus mousedown', () => {
            const now = performance.now();
            if (now - lastRefresh < 100) return;
            lastRefresh = now;
            refresh();
        });
        $el.on('change', function () {
            getSettings()[key] = this.value;
            save();
        });
    };
    bindSelect('qrp_profile_id', 'profileId', refreshProfileSelect);
    bindSelect('qrp_preset', 'preset', refreshPresetSelect);
    bindSelect('qrp_source', 'source', refreshSourceSelect);

    $('#qrp_model_select').on('change', function () {
        getSettings().model = sanitizeModel(this.value);
        save();
        refreshModelSelect();
    });
    $('#qrp_model_del').on('click', () => {
        const s = getSettings();
        const cur = sanitizeModel(s.model);
        if (!cur) return;
        s.savedModels = cleanSavedModels(s.savedModels).filter(m => m !== cur);
        s.model = '';
        save();
        refreshModelSelect();
    });
    const addModelFromInput = () => {
        const v = sanitizeModel($('#qrp_model_input').val());
        if (!v) return;
        const s = getSettings();
        const list = cleanSavedModels(s.savedModels);
        if (!list.includes(v)) list.push(v);
        s.savedModels = list;
        s.model = v;
        $('#qrp_model_input').val('');
        save();
        refreshModelSelect();
        updateModelAddBtn();
    };
    $('#qrp_model_input').on('input', updateModelAddBtn);
    $('#qrp_model_input').on('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        addModelFromInput();
    });
    $('#qrp_model_add').on('click', addModelFromInput);
}

function updateHiddenExcludeAddBtn() {
    const v = sanitizeExcludeName($('#qrp_hidden_exclude_input').val());
    $('#qrp_hidden_exclude_add').prop('disabled', !v);
}

function refreshHiddenExcludeUi() {
    const $list = $('#qrp_hidden_exclude_list');
    if (!$list.length) return;
    const scope = hiddenExcludeScope();
    const names = getHiddenExcludedNames();

    $list.empty();
    if (!names.length) {
        $list.append($('<span class="qrp-chip-empty"></span>').text('No excluded names.'));
    } else {
        for (const name of names) {
            const $chip = $('<span class="qrp-chip"></span>')
                .append($('<span class="qrp-chip-text"></span>').text(name).attr('title', name));
            const $del = $('<button type="button" class="qrp-chip-del" title="Remove" aria-label="Remove"><i class="fa-solid fa-xmark"></i></button>')
                .on('click', () => {
                    setHiddenExcludedNames(getHiddenExcludedNames().filter(n => n !== name));
                    refreshHiddenExcludeUi();
                });
            $chip.append($del);
            $list.append($chip);
        }
    }

    const scopeHint = scope.kind === 'character'
        ? `Saved for this character (${scope.label}).`
        : scope.kind === 'group'
            ? `Saved for this group (${scope.label}).`
            : 'No character or group is open, so this is saved globally.';
    $('#qrp_hidden_exclude_hint').text(`Matching /sendas names are skipped by Hidden Slash History. ${scopeHint}`);
    updateHiddenExcludeAddBtn();
}

function updateHiddenHistoryUi() {
    const s = getSettings();
    const on = !!s.hiddenHistoryEnabled;
    const pos = s.hiddenHistoryPos === 'depth' ? 'depth' : 'original';
    const role = ['system', 'user', 'assistant'].includes(s.hiddenHistoryRole) ? s.hiddenHistoryRole : 'system';
    syncModState('hidden', on, true);
    $(`input[name="qrp_hidden_pos"][value="${pos}"]`).prop('checked', true);
    $('#qrp_hidden_role').val(role);

    const flags = [
        ['qrp_hidden_pos_item', !on],
        ['qrp_hidden_depth_item', !on || pos !== 'depth'],
        ['qrp_hidden_max_item', !on],
        ['qrp_hidden_exclude_item', !on],
    ];
    for (const [id, off] of flags) {
        const el = document.getElementById(id);
        if (!el) continue;
        el.inert = off;
        el.classList.toggle('qrp-disabled', off);
    }
}

function bindHiddenHistoryControls() {
    bindCheck('qrp_hidden_enabled', 'hiddenHistoryEnabled', updateHiddenHistoryUi);
    $('input[name="qrp_hidden_pos"]').on('change', function () {
        getSettings().hiddenHistoryPos = this.value === 'depth' ? 'depth' : 'original';
        save();
        updateHiddenHistoryUi();
    });
    $('#qrp_hidden_role').on('change', function () {
        getSettings().hiddenHistoryRole = ['system', 'user', 'assistant'].includes(this.value) ? this.value : 'system';
        save();
    });
    const bindNonNegInt = (id, key) => {
        $(`#${id}`).on('change input', function () {
            const val = Math.max(0, Math.floor(Number(this.value) || 0));
            getSettings()[key] = val;
            save();
        }).on('blur', function () {
            this.value = String(Math.max(0, Math.floor(Number(this.value) || 0)));
        });
    };
    bindNonNegInt('qrp_hidden_depth', 'hiddenHistoryDepth');
    bindNonNegInt('qrp_hidden_max', 'hiddenHistoryMax');

    const addExcludeFromInput = () => {
        const v = sanitizeExcludeName($('#qrp_hidden_exclude_input').val());
        if (!v) return;
        const list = getHiddenExcludedNames();
        if (!list.includes(v)) setHiddenExcludedNames([...list, v]);
        $('#qrp_hidden_exclude_input').val('');
        refreshHiddenExcludeUi();
    };
    $('#qrp_hidden_exclude_input').on('input', updateHiddenExcludeAddBtn);
    $('#qrp_hidden_exclude_input').on('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        addExcludeFromInput();
    });
    $('#qrp_hidden_exclude_add').on('click', addExcludeFromInput);

    refreshHiddenExcludeUi();
    updateHiddenHistoryUi();
}

function updateSendSideUi() {
    const s = getSettings();
    $(`input[name="qrp_send_side"][value="${s.sendButtonSide === 'left' ? 'left' : 'right'}"]`).prop('checked', true);
    $('input[name="qrp_send_side"]').prop('disabled', !s.sendButton);
    $('#qrp_send_accent_item').toggleClass('qrp-disabled', !s.sendButton);
    $('#qrp_send_accent').prop('disabled', !s.sendButton);
}

function bindOtherControls() {
    bindCheck('qrp_empty_menu', 'emptyQrOpensMenu', refreshEmptyQrs);
    bindCheck('qrp_editor_fix', 'mobileEditorFix', fixQrEditorSortable);
    bindCheck('qrp_sync_rename', 'syncContextOnRename');
    bindCheck('qrp_send_btn_opt', 'sendButton', () => {
        syncSendButton();
        updateSendSideUi();
    });
    $('input[name="qrp_send_side"]').on('change', function () {
        getSettings().sendButtonSide = this.value === 'left' ? 'left' : 'right';
        save();
        syncSendButton();
    });
    updateSendSideUi();
    bindCheck('qrp_send_accent', 'sendButtonAccent', updateSendButtonColor);
}

function buildSettings() {
    $('#extensions_settings2').append(settingsHtml(getSettings()));

    refreshProfileSelect();
    refreshPresetSelect();
    refreshSourceSelect();
    refreshModelSelect();
    updateModelAddBtn();
    updateConnUi();

    bindPopupMenuControls();
    bindConnectionControls();
    bindHiddenHistoryControls();
    bindOtherControls();

    // 탭 전환: 눌린 탭만 열고, 이미 열린 탭을 다시 누르면 접힘
    const root = document.getElementById('qrp_mods');
    if (root) {
        let activeTab = PANEL_TABS[0].key;
        root.querySelectorAll('.qrp-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                const key = tab.dataset.qrpTab;
                activeTab = (activeTab === key) ? null : key;
                root.querySelectorAll('.qrp-tab').forEach(t => {
                    const isOn = t.dataset.qrpTab === activeTab;
                    t.classList.toggle('qrp-tab-active', isOn);
                    t.setAttribute('aria-selected', String(isOn));
                });
                root.querySelectorAll('.qrp-mod').forEach(c => {
                    c.classList.toggle('qrp-mod-active', c.dataset.qrpCard === activeTab);
                });
            });
        });
    }

    onActivate($('.qrp-settings .qrp-info-btn'), (e) => {
        e.preventDefault(); // label 안이라 막지 않으면 스위치가 같이 눌림
        e.stopPropagation();
        const btn = e.currentTarget;
        const open = btn.classList.toggle('qrp-active');
        btn.setAttribute('aria-expanded', String(open));
        $(btn).closest('.qrp-item').find('.qrp-desc-fold').toggleClass('qrp-open', open);
    });
}

// =========================================================
// 6. 시작
// =========================================================

jQuery(() => {
    applySettings();
    buildSettings();
    startObserver();
    bindEscape();
    bindEmptyQrClick();
    bindQrEditorFix();
    installMenuItem();
    syncSendButton();
    bindQrExpandButtons();

    wrapCommands();
    ensureQrPatch();

    const { eventSource, event_types } = getCtx();
    eventSource?.on?.(event_types?.APP_READY, () => {
        wrapCommands();
        ensureQrPatch();
        installMenuItem();
        syncSendButton();
        bindQrExpandButtons();
        refreshEmptyQrs();
        refreshProfileSelect();
        refreshPresetSelect();
        refreshSourceSelect();
        refreshHiddenExcludeUi();
        updateConnUi();
    });
    // 캐릭터/채팅을 바꾸면 버튼 색상 및 캐릭터별 제외 목록 갱신
    eventSource?.on?.(event_types?.CHAT_CHANGED, () => {
        updateSendButtonColor();
        refreshHiddenExcludeUi();
    });
});
