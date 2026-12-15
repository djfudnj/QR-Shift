/**
 * Quick Reply Plus
 * - 퀵리플라이 컨텍스트 메뉴(⋮)를 화면 중앙 모달 팝업으로 표시
 * - /gen, /genraw 실행 시 지정한 연결(프로파일 또는 프리셋+모델)로 자동 전환 및 복귀
 * - /gen, /genraw 실행 시 {{char}} 및 관련 플레이스홀더를 캐릭터/그룹별 지정 이름으로 대체
 * - 모바일 환경 QR 에디터 드래그 핸들(☰) 터치 보정
 */
const MODULE = 'qr_popup_menu';
const DEFAULTS = {
    enabled: true,
    columns: 2,              // [수치 조절] 기본 열 개수 (1~4)
    width: 460,              // [수치 조절] 기본 팝업 너비 (px)
    emptyQrOpensMenu: false, // 빈 QR 클릭 시 메뉴 바로 열기
    sendButton: false,       // 메시지 입력창에 Char Placeholder 버튼 표시
    sendButtonSide: 'right', // 버튼 위치: 'right' | 'left'
    mobileEditorFix: true,   // 모바일 QR 에디터 ☰ 핸들 드래그 보정

    profileEnabled: false,   // 명령어 생성 시 연결 전환 사용
    connMode: 'profile',     // 'profile' | 'preset'
    profileId: '',
    preset: '',
    source: '',
    model: '',
    savedModels: [],
    charName: '',
    bookmarks: [],
    swapUser: false,
    applyGroup: false,
    applyGroupNotMuted: false,
    applyNotChar: false,
    scope: 'prompt',         // 적용 범위: 'prompt' (프롬프트 전체) | 'qr' (QR 문구만)
};

const MODEL_NAME_MAX = 200;  // [수치 조절] 모델 ID 최대 글자 수
const CHAR_FIELD = 'qr_popup_menu_char_name';
const getCtx = () => SillyTavern.getContext();
const sleep = ms => new Promise(r => setTimeout(r, ms));

function sanitizeModel(v) {
    return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MODEL_NAME_MAX);
}

function sanitizeName(v) {
    return String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 100);
}

function getSettings() {
    const { extensionSettings } = getCtx();
    if (!extensionSettings[MODULE]) extensionSettings[MODULE] = {};
    const s = extensionSettings[MODULE];

    if (s.columns === undefined && s.columnsPC !== undefined) s.columns = s.columnsPC;
    delete s.columnsPC;
    delete s.columnsMobile;
    delete s.dim;
    delete s.blur;
    delete s.applyGen;
    delete s.applyGenraw;

    for (const [k, v] of Object.entries(DEFAULTS)) {
        if (s[k] === undefined) s[k] = Array.isArray(v) ? [...v] : v;
    }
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
    document.body.classList.toggle('qrp-on', !!s.enabled);
    document.body.classList.toggle('qrp-editor-fix', editorFixOn);
}

// =========================================================
// 1. QR 팝업 메뉴
// =========================================================
function tagMenus(node) {
    if (!(node instanceof HTMLElement)) return;
    const blockers = node.matches('.ctx-blocker')
        ? [node]
        : [...node.querySelectorAll('.ctx-blocker')];
    blockers.forEach(b => b.classList.add('qrp-blocker'));

    const menus = node.matches('.ctx-menu')
        ? [node]
        : [...node.querySelectorAll('.ctx-menu')];
    const popupOn = document.body.classList.contains('qrp-on');
    menus.forEach(m => {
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
    });
}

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

    const hasQrButton = (nodes) => Array.from(nodes).some(n =>
        n instanceof Element && (n.matches('.qr--button, .qr--buttons') || n.querySelector('.qr--button')));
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
    new MutationObserver(muts => {
        const popout = muts.some(m => Array.from(m.addedNodes).some(n =>
            n instanceof Element && (n.id === 'qr--popout' || n.querySelector('#qr--popout'))));
        if (!popout) return;
        watch();
        refreshEmptyQrs();
    }).observe(document.body, { childList: true });
    refreshEmptyQrs();
}

// =========================================================
// 2. 모바일 QR 에디터 터치 드래그 보정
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
        } catch {}
    });
}

function bindQrEditorFix() {
    let inner = null;
    let timer = 0;
    const schedule = (ms = 100) => {
        clearTimeout(timer);
        timer = setTimeout(fixQrEditorSortable, ms);
    };
    const hasSortable = (nodes) => Array.from(nodes).some(n =>
        n instanceof Element && (n.classList.contains('ui-sortable') || n.querySelector('.ui-sortable')));
    const isModal = (n) => n instanceof Element && (n.id === 'qr--modalEditor' || n.querySelector('#qr--modalEditor'));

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

    new MutationObserver(muts => {
        for (const m of muts) {
            if (Array.from(m.addedNodes).some(isModal)) attach();
            if (Array.from(m.removedNodes).some(isModal) && !document.getElementById('qr--modalEditor')) detach();
        }
    }).observe(document.body, { childList: true });

    TOUCH_MQ.addEventListener?.('change', () => { if (editorFixOn) schedule(); });
    attach();
}

// QR 목록 확대(Maximize) 편집 버튼
const QR_EXPAND_CLASS = 'qrp-qr-expand';

function addQrExpandButtons() {
    for (const item of document.querySelectorAll('#qr--settings .qr--set-item')) {
        const actions = item.querySelector(':scope > .qr--content > .qr--actions');
        const ta = item.querySelector('textarea.qr--set-itemMessage');
        if (!actions || !ta?.id || actions.querySelector(`.${QR_EXPAND_CLASS}`)) continue;
        const btn = document.createElement('div');
        btn.className = `qr--action menu_button fa-fw fa-solid fa-maximize editor_maximize ${QR_EXPAND_CLASS}`;
        btn.title = 'Expand the editor';
        btn.setAttribute('aria-label', 'Expand the editor');
        btn.dataset.for = ta.id;
        const del = actions.querySelector('.fa-trash-can');
        if (del) del.before(btn);
        else actions.append(btn);
    }
}

function bindQrExpandButtons() {
    let raf = 0;
    const hasItem = n => n instanceof Element && (n.matches('.qr--set-item') || !!n.querySelector('.qr--set-item'));
    const mo = new MutationObserver(muts => {
        if (!muts.some(m => Array.from(m.addedNodes).some(hasItem))) return;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(addQrExpandButtons);
    });
    for (const sel of ['#extensions_settings', '#extensions_settings2']) {
        const el = document.querySelector(sel);
        if (el && !el.__qrpExpandWatched) {
            el.__qrpExpandWatched = true;
            mo.observe(el, { childList: true, subtree: true });
        }
    }
    addQrExpandButtons();
}

function startObserver() {
    const mo = new MutationObserver(muts => {
        for (const m of muts) m.addedNodes.forEach(tagMenus);
    });
    mo.observe(document.body, { childList: true });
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
// 3. 연결 전환 (/gen, /genraw)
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
    if (m && setModelValue(String($src.val() ?? ''), m)) await sleep(200);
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
                toastr.warning('Preset + Model works with Chat Completion only. Continuing with the current connection.', 'Quick Reply Plus');
                return;
            }
            snapshot = capturePresetSet();
            await applyPresetSet(s);
        } else {
            const target = getProfiles().find(p => p.id === s.profileId);
            if (!target) {
                toastr.warning('The selected Connection Profile was not found. Continuing with the current connection.', 'Quick Reply Plus');
                return;
            }
            const prevName = currentProfileName();
            if (target.name === prevName) return;
            const prevPresetSet = (!prevName && getCtx().mainApi === 'openai') ? capturePresetSet() : null;
            if (!prevName && !prevPresetSet) {
                toastr.warning('No active Connection Profile (<None>) to restore to after switching. Save your main connection as a profile to restore it automatically.', 'Quick Reply Plus');
            }
            snapshot = { kind: 'profile', prevName, prevPresetSet };
            await runProfileCommand(target.name);
        }
    } catch (e) {
        console.error('[qrp] Failed to switch the connection', e);
        toastr.error('Failed to switch the connection. Please check your settings.', 'Quick Reply Plus');
    }
}

// =========================================================
// 4. Char Placeholder (이름 대체)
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

function applyNameMacros(charName, swap, extras = []) {
    if (!charName && !swap) return;
    const ctx = getCtx();
    if (ctx.powerUserSettings?.experimental_macro_engine) {
        if (!warnedEngine) {
            warnedEngine = true;
            toastr.warning('The {{char}} / {{user}} override does not support the experimental macro engine.', 'Quick Reply Plus');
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
            toastr.error('Could not restore the original connection. Please check it manually.', 'Quick Reply Plus');
        }
    })();
    restoring = done;
    await done;
}

// 'QR text only' 모드: QR 텍스트 내부의 {{char}}/{{user}} 변환
const SWAP_PLACEHOLDER = '__QRP_SWAP_PLACEHOLDER__';
let qrPatched = false;

function transformQrMessage(message) {
    if (typeof message !== 'string') return null;
    if (!/\/(gen|genraw)\b/.test(message)) return null;
    if (getEffectiveScope() !== 'qr') return null;
    const charName = getCharName();
    const swap = !!getSettings().swapUser;
    if (!charName && !swap) return null;

    const charRe = /(?<!=\s*)\{\{char\}\}/gi;
    const userRe = /(?<!=\s*)\{\{user\}\}/gi;
    let out = message;
    if (swap) {
        out = out.replace(charRe, SWAP_PLACEHOLDER)
            .replace(userRe, '{{char}}')
            .split(SWAP_PLACEHOLDER).join('{{user}}');
    }
    if (charName) {
        out = out.replace(charRe, () => charName);
        for (const name of enabledExtras()) {
            out = out.replace(new RegExp(String.raw`(?<!=\s*)\{\{${name}\}\}`, 'gi'), () => charName);
        }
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
                try {
                    const message = options?.message ?? qr?.message;
                    const out = transformQrMessage(message);
                    if (out !== null) options = { ...options, message: out };
                } catch (e) {
                    console.error('[qrp] Failed to transform the QR message', e);
                }
                return orig.call(this, qr, options);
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

let qrPatchTimer = 0;
function ensureQrPatch() {
    if (patchQuickReply() || qrPatchTimer) return;
    let tries = 0;
    qrPatchTimer = setInterval(() => {
        if (patchQuickReply() || ++tries >= 30) {
            clearInterval(qrPatchTimer);
            qrPatchTimer = 0;
        }
    }, 1000);
}

function warnIfQrUnhooked(scope) {
    if (scope === 'qr' && !patchQuickReply()) {
        toastr.warning('Could not hook Quick Reply yet (no Quick Reply set found). "QR text only" will not apply until it is ready.', 'Quick Reply Plus');
    }
}

function wrapCommand(name) {
    const cmd = getCtx().SlashCommandParser?.commands?.[name];
    if (!cmd) return false;
    if (cmd.__qrpWrapped) return true;

    const orig = cmd.callback;
    cmd.callback = async function (...args) {
        const s = getSettings();
        const useConn = !!s.profileEnabled && hasOverride(s);
        const promptScope = getEffectiveScope() === 'prompt';
        const charName = promptScope ? getCharName() : '';
        const swap = promptScope && !!s.swapUser;
        const extras = promptScope && charName ? enabledExtras() : [];
        if (!useConn && !charName && !swap) return orig.apply(this, args);

        await enterRun(s, useConn, charName, swap, extras);
        try {
            return await orig.apply(this, args);
        } finally {
            await leaveRun();
        }
    };
    cmd.__qrpWrapped = true;
    return true;
}

function wrapCommands() {
    wrapCommand('gen');
    wrapCommand('genraw');
}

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

function cleanBookmarks(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const v of list) {
        const n = sanitizeName(v);
        if (n && !out.includes(n)) out.push(n);
    }
    return out;
}

function readStore() {
    const kind = storeKind();
    let raw;
    if (kind === 'character') {
        raw = currentCharacter().character?.data?.extensions?.[CHAR_FIELD];
    } else if (kind === 'group') {
        raw = getCtx().chatMetadata?.[CHAR_FIELD];
    } else {
        const s = getSettings();
        raw = { name: s.charName, bookmarks: s.bookmarks, scope: s.scope };
    }
    const scope = (raw?.scope === 'prompt' || raw?.scope === 'qr') ? raw.scope : 'prompt';
    return { name: sanitizeName(raw?.name), bookmarks: cleanBookmarks(raw?.bookmarks), scope };
}

async function writeStore(data) {
    const kind = storeKind();
    const value = { name: sanitizeName(data.name), bookmarks: cleanBookmarks(data.bookmarks) };
    value.scope = data.scope === 'qr' ? 'qr' : 'prompt';
    if (kind === 'character') {
        await getCtx().writeExtensionField(currentCharacter().id, CHAR_FIELD, value);
    } else if (kind === 'group') {
        const ctx = getCtx();
        if (!ctx.chatMetadata) throw new Error('No chat metadata available');
        ctx.chatMetadata[CHAR_FIELD] = value;
        await ctx.saveMetadata();
    } else {
        const s = getSettings();
        s.charName = value.name;
        s.bookmarks = value.bookmarks;
        s.scope = value.scope;
        save();
    }
}

function getCharName() {
    return readStore().name;
}

function getEffectiveScope() {
    return readStore().scope;
}

function getBookmarks() {
    return readStore().bookmarks;
}

async function addBookmark(v) {
    const name = sanitizeName(v);
    if (!name) return false;
    const store = readStore();
    if (store.bookmarks.includes(name)) {
        toastr.warning(`"${name}" is already in the list.`, 'Quick Reply Plus');
        return false;
    }
    try {
        await writeStore({ ...store, bookmarks: [...store.bookmarks, name] });
    } catch (e) {
        console.error('[qrp] Failed to add the alter name', e);
        toastr.error('Failed to save. Please try again.', 'Quick Reply Plus');
        return false;
    }
    return true;
}

async function removeBookmark(name) {
    const store = readStore();
    try {
        await writeStore({ ...store, bookmarks: store.bookmarks.filter(n => n !== name) });
    } catch (e) {
        console.error('[qrp] Failed to remove the alter name', e);
        toastr.error('Failed to save. Please try again.', 'Quick Reply Plus');
    }
}

async function setCharName(v) {
    const name = sanitizeName(v);
    try {
        await writeStore({ ...readStore(), name });
    } catch (e) {
        console.error('[qrp] Failed to save the {{char}} name', e);
        toastr.error('Failed to save the name. Please try again.', 'Quick Reply Plus');
        return;
    }
    toastr.info(name
        ? `{{char}} will be "${name}" for /gen and /genraw.`
        : 'Command {{char}} name turned off.', 'Quick Reply Plus');
}

let namePopupOpen = false;

async function openNamePopup() {
    if (namePopupOpen) return;
    namePopupOpen = true;
    const { callGenericPopup, POPUP_TYPE } = getCtx();
    const $root = $('<div class="qrp-name-popup"></div>');

    let scopeInfoOpen = false;
    let activeTab = 'name';

    const render = () => {
        const current = getCharName();
        const kind = storeKind();
        $root.empty();
        $root.append($('<h3 class="qrp-popup-title"></h3>').text('Char Placeholder'));
        $root.append($('<div class="qrp-popup-hint"></div>').text(
            kind === 'character' ? 'Replaces the {{char}} placeholder with the name you choose. Saved for this character.'
            : kind === 'group' ? 'Replaces the {{char}} placeholder with the name you choose. Saved for this group chat.'
            : 'Replaces the {{char}} placeholder with the name you choose. No character or group is open, so this is saved globally.'));

        const $tabs = $('<div class="qrp-popup-tabs"></div>').appendTo($root);
        for (const [id, text] of [['name', 'Name'], ['scope', 'Scope'], ['placeholders', 'Placeholders']]) {
            $('<div class="qrp-popup-tab" tabindex="0" role="button"></div>')
                .text(text)
                .toggleClass('qrp-active', activeTab === id)
                .on('click keydown', function (e) {
                    if (e.type === 'keydown') {
                        if (e.key !== 'Enter' && e.key !== ' ') return;
                        e.preventDefault();
                    }
                    activeTab = id;
                    render();
                })
                .appendTo($tabs);
        }
        const $page = $('<div class="qrp-popup-page"></div>').appendTo($root);

        const addToggle = ($into, icon, label, key) => {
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
            $row.on('keydown', (e) => {
                if (e.target !== $row[0] || (e.key !== 'Enter' && e.key !== ' ')) return;
                e.preventDefault();
                $row.find('input').trigger('click');
            });
            $into.append($row);
        };

        if (activeTab === 'name') {
            const $names = $('<div class="qrp-popup-section"></div>').appendTo($page);
            const $list = $('<div class="qrp-popup-list"></div>').appendTo($names);

            const addItem = (icon, label, { active = false, muted = false, onClick, onDelete } = {}) => {
                const $item = $('<div class="qrp-popup-item" tabindex="0" role="button"></div>')
                    .toggleClass('qrp-active', active)
                    .toggleClass('qrp-popup-add', muted)
                    .append($('<i class="qrp-popup-icon"></i>').addClass(icon))
                    .append($('<span class="qrp-popup-label"></span>').text(label));
                if (onDelete) {
                    $('<i class="fa-solid fa-trash-can qrp-popup-del" role="button" tabindex="0" title="Delete"></i>')
                        .on('click', (e) => { e.stopPropagation(); onDelete(); })
                        .appendTo($item);
                }
                $item.on('click', onClick);
                $item.on('keydown', (e) => {
                    if (e.target !== $item[0] || (e.key !== 'Enter' && e.key !== ' ')) return;
                    e.preventDefault();
                    onClick();
                });
                $list.append($item);
            };

            const pick = async (name) => { await setCharName(name); render(); };

            addItem('fa-solid fa-user', 'Original name', { active: !current, onClick: () => pick('') });
            for (const name of getBookmarks()) {
                addItem('', name, {
                    active: name === current,
                    onClick: () => pick(name),
                    onDelete: async () => { await removeBookmark(name); render(); },
                });
            }
            addItem('fa-solid fa-plus', 'Add alter {{char}}', {
                muted: true,
                onClick: async () => {
                    const r = await callGenericPopup('Name for the new alter {{char}}.', POPUP_TYPE.INPUT, '', { okButton: 'Add', cancelButton: 'Cancel' });
                    if (typeof r === 'string' && await addBookmark(r)) render();
                },
            });

            const $swapSection = $('<div class="qrp-popup-section"></div>').appendTo($page);
            addToggle($swapSection, 'fa-solid fa-right-left', 'Swap {{char}} ↔ {{user}}', 'swapUser');
            $swapSection.append($('<div class="qrp-popup-note"></div>').text(
                'Swapped only while this is on. Turn it off and {{char}} / {{user}} go back to normal; nothing is changed permanently.'));
        } else if (activeTab === 'scope') {
            const $scope = $('<div class="qrp-popup-section"></div>').appendTo($page);
            const store = readStore();
            const $seg = $('<div class="qrp-popup-seg"></div>');
            for (const [value, text] of [['prompt', 'Entire prompt'], ['qr', 'QR text only']]) {
                $('<div class="qrp-popup-seg-btn" tabindex="0" role="button"></div>')
                    .text(text)
                    .toggleClass('qrp-active', store.scope === value)
                    .on('click keydown', async function (e) {
                        if (e.type === 'keydown') {
                            if (e.key !== 'Enter' && e.key !== ' ') return;
                            e.preventDefault();
                        }
                        try {
                            await writeStore({ ...readStore(), scope: value });
                        } catch (err) {
                            console.error('[qrp] Failed to save the scope', err);
                            toastr.error('Failed to save. Please try again.', 'Quick Reply Plus');
                            return;
                        }
                        warnIfQrUnhooked(value);
                        render();
                    })
                    .appendTo($seg);
            }
            const $info = $('<i class="fa-solid fa-circle-info qrp-popup-info" role="button" tabindex="0" title="What is this?"></i>')
                .toggleClass('qrp-active', scopeInfoOpen);
            const $desc = $('<div class="qrp-popup-seg-desc"></div>')
                .toggleClass('qrp-open', scopeInfoOpen)
                .append($('<div></div>').text('Entire prompt: also applies to the card, lorebook, persona and chat history.'))
                .append($('<div></div>').text('QR text only: affects the {{char}} / {{user}} placeholders in a Quick Reply that contains /gen or /genraw, when you run it with its button. Not applied to commands typed in chat.'));
            const toggleInfo = () => {
                scopeInfoOpen = !scopeInfoOpen;
                $info.toggleClass('qrp-active', scopeInfoOpen);
                $desc.toggleClass('qrp-open', scopeInfoOpen);
            };
            $info.on('click', toggleInfo).on('keydown', (e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                toggleInfo();
            });
            $scope.append($('<div class="qrp-popup-seg-title"></div>')
                .append($('<span></span>').text(
                    kind === 'character' ? 'Scope for this character'
                    : kind === 'group' ? 'Scope for this chat'
                    : 'Scope'))
                .append($info));
            $scope.append($seg);
            $scope.append($desc);
        } else {
            const $extra = $('<div class="qrp-popup-section"></div>').appendTo($page);
            $extra.append($('<div class="qrp-popup-seg-title"></div>').append($('<span></span>').text('Also apply the name to')));
            addToggle($extra, 'fa-solid fa-users', '{{group}}', 'applyGroup');
            addToggle($extra, 'fa-solid fa-user-check', '{{groupNotMuted}}', 'applyGroupNotMuted');
            addToggle($extra, 'fa-solid fa-user-slash', '{{notChar}}', 'applyNotChar');
            $extra.append($('<div class="qrp-popup-note"></div>').text(
                'When a name other than "Original name" is selected, these placeholders also become that name, just like {{char}}.'));
        }
    };

    render();
    try {
        await callGenericPopup($root[0], POPUP_TYPE.TEXT, '', { okButton: 'Close', allowVerticalScrolling: true });
    } finally {
        namePopupOpen = false;
    }
}

function installMenuItem() {
    if (document.getElementById('qrp_menu_item')) return;
    const $menu = $('#extensionsMenu');
    if (!$menu.length) return;
    const $item = $(`
        <div id="qrp_menu_item" class="list-group-item flex-container flexGap5 interactable" tabindex="0" role="listitem">
            <div class="fa-solid fa-user-pen extensionsMenuExtensionButton"></div>
            <span>Char Placeholder</span>
        </div>`);
    $item.on('click', openNamePopup);
    $item.on('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        openNamePopup();
    });
    $menu.append($item);
}

function syncSendButton() {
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
        $btn.on('click', openNamePopup);
        $btn.on('keydown', function (e) {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            openNamePopup();
        });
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

function updateSendSideUi() {
    const s = getSettings();
    $(`input[name="qrp_send_side"][value="${s.sendButtonSide === 'left' ? 'left' : 'right'}"]`).prop('checked', true);
    $('input[name="qrp_send_side"]').prop('disabled', !s.sendButton);
}

const switchHtml = (id, title, checked) => `
    <label class="qrp-opt" for="${id}">
        <span class="qrp-opt-title">${title}</span>
        <span class="qrp-switch"><input type="checkbox" id="${id}" ${checked ? 'checked' : ''}><span class="qrp-slider"></span></span>
    </label>`;

const dirtyHtml = (id) => `<span class="qrp-dirty" id="${id}_dirty" hidden>(unsaved)</span>`;
const draftButtons = (id) => `
    <span class="qrp-head-btns">
        <button type="button" class="qrp-icon-btn" id="${id}_save" title="Save this value" aria-label="Save this value" disabled><i class="fa-solid fa-floppy-disk"></i></button>
        <button type="button" class="qrp-icon-btn" id="${id}_reset" title="Reset to the saved value" aria-label="Reset to the saved value" disabled><i class="fa-solid fa-rotate-left"></i></button>
    </span>`;
const DRAFT_RANGES = [['qrp_cols', 'columns'], ['qrp_width', 'width']];

function updateLayoutUi() {
    const on = !!getSettings().enabled;
    for (const [id, key] of DRAFT_RANGES) {
        const dirty = Number($(`#${id}`).val()) !== getSettings()[key];
        $(`#${id}_item`).toggleClass('qrp-disabled', !on);
        $(`#${id}`).prop('disabled', !on);
        $(`#${id}_dirty`).prop('hidden', !dirty);
        $(`#${id}_save, #${id}_reset`).prop('disabled', !on || !dirty);
    }
}

// =========================================================
// 5. 설정 패널 UI
// =========================================================
function fillSelect($sel, items, selected, emptyLabel) {
    const wanted = selected ?? '';
    const next = [{ value: '', text: emptyLabel }, ...items];
    if (wanted && !next.some(it => it.value === wanted)) {
        next.push({ value: wanted, text: wanted });
    }
    const cur = $sel[0]?.options;
    const same = cur && cur.length === next.length
        && next.every((it, i) => cur[i].value === it.value && cur[i].textContent === it.text);
    if (!same) {
        $sel.empty();
        for (const it of next) {
            $sel.append($('<option></option>').val(it.value).text(it.text));
        }
    }
    if ($sel.val() !== wanted) $sel.val(wanted);
}

function refreshProfileSelect() {
    const profiles = getProfiles();
    const hasProfiles = profiles.length > 0;
    fillSelect($('#qrp_profile_id'),
        profiles.map(p => ({ value: p.id, text: p.name })),
        getSettings().profileId, '(No change)');
    $('#qrp_profile_hint').text(hasProfiles
        ? 'Switches to this saved Connection Profile (API, model, templates, etc.). Save your main connection as a profile too so it restores cleanly (switching reloads saved presets, discarding unsaved preset edits).'
        : 'The Connection Manager extension was not found (it may be disabled, or no profiles exist).');
    $('input[name="qrp_conn_mode"][value="profile"]').prop('disabled', !hasProfiles);
}

function refreshPresetSelect() {
    const items = $('#settings_preset_openai option').toArray()
        .map(o => o.textContent.trim())
        .filter(Boolean)
        .map(t => ({ value: t, text: t }));
    fillSelect($('#qrp_preset'), items, getSettings().preset, '(No change)');
}

function refreshSourceSelect() {
    const items = $('#chat_completion_source option').toArray()
        .filter(o => o.value && o.textContent.trim())
        .map(o => ({ value: o.value, text: o.textContent.trim() }));
    fillSelect($('#qrp_source'), items, getSettings().source, '(No change)');
}

function cleanSavedModels(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const v of list) {
        const m = sanitizeModel(v);
        if (m && !out.includes(m)) out.push(m);
    }
    return out;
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
    $(`input[name="qrp_conn_mode"][value="${mode}"]`).prop('checked', true);

    const flags = [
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

function buildSettings() {
    const s = getSettings();
    const html = `
    <div class="qrp-settings inline-drawer">
        <div class="inline-drawer-toggle inline-drawer-header">
            <b>Quick Reply Plus</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content">

            <fieldset class="qrp-box">
                <legend><i class="fa-solid fa-table-cells-large"></i>Popup Menu</legend>
                <div class="qrp-item">
                    ${switchHtml('qrp_enabled', 'Use popup mode', s.enabled)}
                    <small class="qrp-desc">Shows the Quick Reply context menu (the one opened with the ⋮ button) as a centered popup instead of a small dropdown.</small>
                </div>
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
            </fieldset>

            <fieldset class="qrp-box">
                <legend><i class="fa-solid fa-plug"></i>Command Connection</legend>
                <div class="qrp-item">
                    ${switchHtml('qrp_profile_enabled', 'Switch connection for commands', s.profileEnabled)}
                    <small class="qrp-desc">Temporarily switches to the connection below only while /gen or /genraw runs, then switches back.</small>
                </div>
                <div class="qrp-item" id="qrp_conn_mode_item">
                    <div class="qrp-mode">
                        <label class="qrp-mode-opt"><input type="radio" name="qrp_conn_mode" value="profile"><span>Connection Profile</span></label>
                        <label class="qrp-mode-opt"><input type="radio" name="qrp_conn_mode" value="preset"><span>Preset + Model</span></label>
                    </div>
                    <small class="qrp-desc">Only the selected mode is applied. Settings in the other mode are kept but ignored.</small>
                </div>
                <div class="qrp-item" id="qrp_conn_profile_item">
                    <div class="qrp-sub-title">Connection Profile</div>
                    <select id="qrp_profile_id" class="text_pole"></select>
                    <small id="qrp_profile_hint" class="qrp-hint"></small>
                </div>
                <div class="qrp-item" id="qrp_conn_preset_item">
                    <div class="qrp-sub-title">Preset + Model</div>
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
                    <small class="qrp-hint">Chat Completion only. Applied in this order: preset, source, model. Leave Preset on "(No change)" to switch only the source/model without losing unsaved edits in your current preset.</small>
                </div>
            </fieldset>

            <fieldset class="qrp-box">
                <legend><i class="fa-solid fa-sliders"></i>Other Settings</legend>
                <div class="qrp-item">
                    ${switchHtml('qrp_empty_menu', 'Empty QR opens its menu directly', s.emptyQrOpensMenu)}
                    <small class="qrp-desc">If an empty Quick Reply (no message) has context menu items, its ⋮ button is hidden and the QR button itself acts as the ⋮ button. Works with or without popup mode.</small>
                </div>
                <div class="qrp-item">
                    ${switchHtml('qrp_send_btn_opt', 'Show Char Placeholder button in the send bar', s.sendButton)}
                    <small class="qrp-desc">Adds a button to the message input bar that opens the Char Placeholder popup, so you don't have to go through the wand (Extensions) menu.</small>
                    <div class="qrp-mode qrp-send-side">
                        <label class="qrp-mode-opt"><input type="radio" name="qrp_send_side" value="left"><span>Left</span></label>
                        <label class="qrp-mode-opt"><input type="radio" name="qrp_send_side" value="right"><span>Right</span></label>
                    </div>
                </div>
                <div class="qrp-item">
                    ${switchHtml('qrp_editor_fix', 'Mobile touch fix for the QR editor', s.mobileEditorFix)}
                    <small class="qrp-desc">On touch screens, the Context Menu list in the Quick Reply editor can only be dragged by its ☰ handle, so the dropdowns and checkboxes can be tapped. Turn this off if SillyTavern fixes the problem itself.</small>
                </div>
            </fieldset>

        </div>
    </div>`;
    $('#extensions_settings2').append(html);

    refreshProfileSelect();
    refreshPresetSelect();
    refreshSourceSelect();
    refreshModelSelect();
    updateModelAddBtn();
    updateConnUi();

    const bindCheck = (id, key, after) => $(`#${id}`).on('change', function () {
        getSettings()[key] = this.checked;
        applySettings();
        save();
        after?.();
    });
    const bindDraftRange = (id, key) => {
        const $in = $(`#${id}`);
        $in.on('input', function () {
            $(`#${id}_val`).text(this.value);
            updateLayoutUi();
        });
        $(`#${id}_save`).on('click', () => {
            getSettings()[key] = Number($in.val());
            applySettings();
            save();
            updateLayoutUi();
        });
        $(`#${id}_reset`).on('click', () => {
            const v = getSettings()[key];
            $in.val(v);
            $(`#${id}_val`).text(v);
            updateLayoutUi();
        });
    };

    bindCheck('qrp_enabled', 'enabled', updateLayoutUi);
    bindCheck('qrp_empty_menu', 'emptyQrOpensMenu', refreshEmptyQrs);
    bindCheck('qrp_editor_fix', 'mobileEditorFix', fixQrEditorSortable);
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
    for (const [id, key] of DRAFT_RANGES) bindDraftRange(id, key);
    updateLayoutUi();

    bindCheck('qrp_profile_enabled', 'profileEnabled', updateConnUi);

    $('input[name="qrp_conn_mode"]').on('change', function () {
        getSettings().connMode = this.value;
        save();
        updateConnUi();
    });

    const bindSelect = (id, key, refresh) => {
        const $el = $(`#${id}`);
        $el.on('focus mousedown', refresh);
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
        updateConnUi();
    });
});
