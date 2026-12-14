(function () {
    const DEFAULT_GIST_ID = 'dc5ff89ce11c9c6f84bb71f283e8754e';
    const LEGACY_GIST_MIGRATION = {
        '29d521d92fa1314ea0f8fe8e1a421d1f': DEFAULT_GIST_ID,
        '1bbbcdd6fdfd4660e6e6ca26a6eab610': DEFAULT_GIST_ID
    };
    const STORAGE_KEY_BRANCHES = 'bb_portal_branches_v1';
    const STORAGE_KEY_DEVICE_ID = 'bb_portal_device_id';

    const isStandalone =
        window.navigator.standalone === true ||
        (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent || '') ||
        (/Macintosh/i.test(navigator.userAgent || '') && navigator.maxTouchPoints > 1);

    function extractGistId(raw) {
        const str = String(raw || '').trim();
        if (!str) return '';
        let candidate = '';
        if (/^[a-f0-9]{16,64}$/i.test(str)) {
            candidate = str.toLowerCase();
        } else {
            try {
                const u = new URL(str);
                const qp = (u.searchParams.get('g') || u.searchParams.get('add') || '').trim();
                if (/^[a-f0-9]{16,64}$/i.test(qp)) candidate = qp.toLowerCase();
            } catch {}
            if (!candidate) {
                const m = str.match(/gist\.github(?:usercontent)?\.com\/(?:raw\/|[^/\s]+\/)?([a-f0-9]{16,64})/i)
                    || str.match(/[?&](?:g|add)=([a-f0-9]{16,64})/i);
                if (m) candidate = m[1].toLowerCase();
            }
        }
        if (!candidate) return '';
        return LEGACY_GIST_MIGRATION[candidate] || candidate;
    }

    function isSafeHttpsOrigin(url) {
        if (typeof url !== 'string' || !/^https:\/\/[a-z0-9.-]+$/i.test(url)) return false;
        try {
            const u = new URL(url);
            return u.protocol === 'https:' && !u.username && !u.password && !!u.hostname && !u.hostname.includes('..');
        } catch {
            return false;
        }
    }

    function isValidDeviceId(v) {
        return typeof v === 'string' && /^dev_[a-z0-9]{8,24}$/i.test(v.trim());
    }

    function getOrCreateStableDeviceId() {
        let saved = '';
        try { saved = (localStorage.getItem(STORAGE_KEY_DEVICE_ID) || '').trim(); } catch {}
        if (isValidDeviceId(saved)) return saved;
        const rand = (window.crypto && crypto.randomUUID)
            ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
            : (Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4));
        const generated = 'dev_' + rand;
        try { localStorage.setItem(STORAGE_KEY_DEVICE_ID, generated); } catch {}
        return generated;
    }

    const stableDeviceId = getOrCreateStableDeviceId();

    function sanitizeLabel(raw, fallback) {
        const clean = String(raw || '').replace(/[,:;]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
        return clean || fallback || 'Cơ sở';
    }

    function loadBranches() {
        const map = new Map();
        const upsert = (gistRaw, labelRaw, preferLabel) => {
            const gist = extractGistId(gistRaw);
            if (!gist) return;
            const prev = map.get(gist);
            const cleanLbl = sanitizeLabel(labelRaw, prev ? prev.name : `Cơ sở ${map.size + 1}`);
            if (!prev) {
                map.set(gist, { gist, name: cleanLbl });
            } else if (preferLabel && labelRaw && String(labelRaw).trim()) {
                prev.name = cleanLbl;
            }
        };

        try {
            const raw = localStorage.getItem(STORAGE_KEY_BRANCHES);
            if (raw) {
                const arr = JSON.parse(raw);
                if (Array.isArray(arr)) {
                    for (const item of arr) {
                        if (item && item.gist) upsert(item.gist, item.name, true);
                    }
                }
            }
        } catch {}

        const params = new URLSearchParams(window.location.search);
        const batchParam = (params.get('b') || '').trim();
        if (batchParam) {
            for (const part of batchParam.split(',')) {
                const idx = part.lastIndexOf(':');
                if (idx > 0) {
                    const lbl = part.slice(0, idx);
                    const gid = part.slice(idx + 1);
                    upsert(gid, lbl, true);
                } else {
                    upsert(part, '', false);
                }
            }
        }

        const addGist = (params.get('add') || params.get('g') || '').trim();
        const addName = (params.get('name') || '').trim();
        if (addGist) {
            upsert(addGist, addName || `Cơ sở ${map.size + 1}`, true);
        }

        if (map.size === 0) {
            map.set(DEFAULT_GIST_ID, { gist: DEFAULT_GIST_ID, name: 'Cơ sở 1 (CS1)' });
        }

        return Array.from(map.values()).slice(0, 12);
    }

    let branches = loadBranches();

    function buildBatchQuery(list) {
        return list.map((b) => `${sanitizeLabel(b.name, 'CS')}:${b.gist}`).join(',');
    }

    function persistBranchesAndSyncUrl() {
        try { localStorage.setItem(STORAGE_KEY_BRANCHES, JSON.stringify(branches)); } catch {}
        try {
            const nextParams = new URLSearchParams();
            nextParams.set('b', buildBatchQuery(branches));
            window.history.replaceState(null, '', `${window.location.pathname}?${nextParams.toString()}`);
        } catch {}
        updateDynamicManifest();
    }

    let manifestLinkEl = null;
    function updateDynamicManifest() {
        if (isIos) return;
        try {
            const pageUrlNoQuery = window.location.href.split('#')[0].split('?')[0];
            const baseDir = pageUrlNoQuery.replace(/[^/]+$/, '');
            const startUrl = `${pageUrlNoQuery}?b=${encodeURIComponent(buildBatchQuery(branches))}`;
            const manifestObj = {
                name: 'Bass & Brew — Quản Trị Chuỗi',
                short_name: 'B&B Chuỗi',
                start_url: startUrl,
                scope: baseDir,
                display: 'standalone',
                background_color: '#0A0B0F',
                theme_color: '#0A0B0F',
                icons: [{ src: baseDir + 'icons/icon-app-256.png', sizes: '256x256', type: 'image/png' }]
            };
            const blob = new Blob([JSON.stringify(manifestObj)], { type: 'application/manifest+json' });
            const blobUrl = URL.createObjectURL(blob);
            if (!manifestLinkEl) {
                manifestLinkEl = document.createElement('link');
                manifestLinkEl.rel = 'manifest';
                document.head.appendChild(manifestLinkEl);
            } else if (manifestLinkEl.href && manifestLinkEl.href.startsWith('blob:')) {
                try { URL.revokeObjectURL(manifestLinkEl.href); } catch {}
            }
            manifestLinkEl.href = blobUrl;
        } catch {}
    }

    const listEl = document.getElementById('hq-branch-list');
    const summaryEl = document.getElementById('hq-summary');
    const refreshBtn = document.getElementById('hq-refresh-btn');
    const copyShareBtn = document.getElementById('hq-copy-share-btn');
    const addBtn = document.getElementById('hq-add-btn');
    const newNameInput = document.getElementById('hq-new-name');
    const newGistInput = document.getElementById('hq-new-gist');
    const formMsgEl = document.getElementById('hq-form-msg');
    const pinGuideEl = document.getElementById('hq-pin-guide');

    if (pinGuideEl && isStandalone) {
        pinGuideEl.style.display = 'none';
    }

    persistBranchesAndSyncUrl();

    const stateByGist = new Map();

    async function fetchBranchPointer(gistId) {
        const ts = Date.now();
        try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 5500);
            const resp = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}?t=${ts}`, {
                cache: 'no-store',
                headers: { 'Accept': 'application/vnd.github+json' },
                signal: ctrl.signal
            });
            clearTimeout(t);
            if (resp.ok) {
                const gist = await resp.json();
                const files = gist && gist.files ? gist.files : {};
                const fileObj = files['bassbrew_live.json'] || Object.values(files)[0];
                if (fileObj && fileObj.content) return JSON.parse(fileObj.content);
            }
        } catch {}

        try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 5500);
            const resp = await fetch(`https://gist.githubusercontent.com/raw/${encodeURIComponent(gistId)}/bassbrew_live.json?t=${ts}`, {
                cache: 'no-store',
                signal: ctrl.signal
            });
            clearTimeout(t);
            if (resp.ok) return await resp.json();
        } catch {}
        return null;
    }

    async function pingBranchOrigin(liveUrl) {
        const t0 = performance.now();
        try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 4500);
            const resp = await fetch(`${liveUrl}/api/ping?p=${Date.now()}`, {
                cache: 'no-store',
                mode: 'cors',
                signal: ctrl.signal
            });
            clearTimeout(t);
            return { ok: resp.ok, ms: Math.max(1, Math.round(performance.now() - t0)) };
        } catch {
            return { ok: false, ms: -1 };
        }
    }

    function buildJumpUrl(state, gistId, rolePath) {
        const hash = isValidDeviceId(stableDeviceId) ? `#bbdid=${encodeURIComponent(stableDeviceId)}` : '';
        if (state && state.online && state.liveUrl && isSafeHttpsOrigin(state.liveUrl)) {
            return `${state.liveUrl}${rolePath}${hash}`;
        }
        const page = rolePath === '/admin' ? 'admin.html' : (rolePath === '/bar' ? 'bar.html' : 'order.html');
        return `./${page}?g=${encodeURIComponent(gistId)}&auto=1${hash}`;
    }

    function renderBranches() {
        if (!listEl) return;
        listEl.textContent = '';

        let onlineCount = 0;
        let checkingCount = 0;

        for (const b of branches) {
            const st = stateByGist.get(b.gist) || { status: 'loading' };
            if (st.status === 'online') onlineCount++;
            if (st.status === 'loading') checkingCount++;

            const card = document.createElement('div');
            card.className = 'hq-branch-item ' + (st.status === 'online' ? 'is-online' : (st.status === 'closed' ? 'is-closed' : ''));

            const head = document.createElement('div');
            head.className = 'hq-branch-head';

            const titleWrap = document.createElement('div');
            titleWrap.className = 'hq-branch-title-wrap';

            const title = document.createElement('div');
            title.className = 'hq-branch-title';
            const liveBranchLabel = st.branchCode
                ? (st.branchName ? `${st.branchCode} — ${st.branchName}` : st.branchCode)
                : (st.branchName || '');
            title.textContent = liveBranchLabel || b.name;
            titleWrap.appendChild(title);

            const sub = document.createElement('div');
            sub.className = 'hq-branch-sub';
            const shopText = st.shop ? `${st.shop} • ` : '';
            sub.textContent = `${shopText}…${b.gist.slice(-6)}${st.updatedAt ? ' • ' + st.updatedAt : ''}`;
            titleWrap.appendChild(sub);
            head.appendChild(titleWrap);

            const badge = document.createElement('span');
            badge.className = 'hq-status-pill ' + (st.status === 'online' ? 'ok' : (st.status === 'loading' ? 'loading' : 'closed'));
            badge.textContent = st.status === 'online'
                ? (st.pingMs > 0 ? `🟢 Mở (${st.pingMs}ms)` : '🟢 Đang mở')
                : (st.status === 'loading' ? '⏳ Đang dò...' : (st.status === 'error' ? '⚠️ Lỗi mạng' : '🔌 Đóng phiên'));
            head.appendChild(badge);
            card.appendChild(head);

            const btnRow = document.createElement('div');
            btnRow.className = 'hq-jump-row';

            const mkLink = (label, rolePath, cls) => {
                const a = document.createElement('a');
                a.className = 'hq-jump-btn ' + cls;
                a.href = buildJumpUrl(st, b.gist, rolePath);
                a.textContent = label;
                return a;
            };
            btnRow.appendChild(mkLink('👑 Quản trị', '/admin', 'is-admin'));
            btnRow.appendChild(mkLink('📱 Order', '/order', 'is-order'));
            btnRow.appendChild(mkLink('🔔 Bar', '/bar', 'is-bar'));

            if (branches.length > 1) {
                const delBtn = document.createElement('button');
                delBtn.type = 'button';
                delBtn.className = 'hq-del-btn';
                delBtn.title = 'Xóa cơ sở khỏi danh sách trên máy này';
                delBtn.textContent = '✕';
                delBtn.addEventListener('click', () => {
                    branches = branches.filter((x) => x.gist !== b.gist);
                    stateByGist.delete(b.gist);
                    persistBranchesAndSyncUrl();
                    renderBranches();
                });
                btnRow.appendChild(delBtn);
            }

            card.appendChild(btnRow);
            listEl.appendChild(card);
        }

        if (summaryEl) {
            if (checkingCount > 0) {
                summaryEl.textContent = `🔄 Đang kiểm tra ${branches.length} cơ sở...`;
            } else {
                summaryEl.textContent = `📊 ${onlineCount}/${branches.length} cơ sở đang mở phiên online`;
            }
        }
    }

    let refreshing = false;
    async function refreshAllBranches() {
        if (refreshing) return;
        refreshing = true;
        if (refreshBtn) refreshBtn.disabled = true;

        for (const b of branches) {
            stateByGist.set(b.gist, { status: 'loading' });
        }
        renderBranches();

        try {
            await Promise.all(branches.map(async (b) => {
                const data = await fetchBranchPointer(b.gist);
                if (!data) {
                    stateByGist.set(b.gist, { status: 'error', online: false });
                    renderBranches();
                    return;
                }
                const shop = (data.shop || 'Bass & Brew').trim();
                const branchCode = (data.branchCode || '').trim();
                const branchName = (data.branchName || '').trim();
                const updatedAt = (data.updatedAt || '').trim();
                const liveUrl = (data.url || '').trim().replace(/\/+$/, '');
                const stLower = String(data.status || '').toLowerCase();

                if (stLower === 'closed' || !liveUrl || !isSafeHttpsOrigin(liveUrl)) {
                    stateByGist.set(b.gist, { status: 'closed', online: false, shop, branchCode, branchName, updatedAt });
                    renderBranches();
                    return;
                }

                const ping = await pingBranchOrigin(liveUrl);
                stateByGist.set(b.gist, {
                    status: ping.ok ? 'online' : 'closed',
                    online: ping.ok,
                    liveUrl,
                    pingMs: ping.ms,
                    shop,
                    branchCode,
                    branchName,
                    updatedAt
                });
                renderBranches();
            }));
        } finally {
            refreshing = false;
            if (refreshBtn) refreshBtn.disabled = false;
        }
    }

    if (refreshBtn) {
        refreshBtn.addEventListener('click', refreshAllBranches);
    }

    if (copyShareBtn) {
        copyShareBtn.addEventListener('click', async () => {
            const shareUrl = `${window.location.origin}${window.location.pathname}?b=${encodeURIComponent(buildBatchQuery(branches))}`;
            try {
                await navigator.clipboard.writeText(shareUrl);
                copyShareBtn.textContent = '✅ Đã copy link!';
                setTimeout(() => { copyShareBtn.textContent = '📋 Copy link gộp'; }, 2200);
            } catch {
                window.prompt('Sao chép đường link quản trị đa cơ sở:', shareUrl);
            }
        });
    }

    if (addBtn) {
        addBtn.addEventListener('click', () => {
            const gid = extractGistId(newGistInput ? newGistInput.value : '');
            if (!gid) {
                if (formMsgEl) {
                    formMsgEl.style.color = '#FDA4AF';
                    formMsgEl.textContent = '⚠️ Hãy dán Mã Gist ID (16–64 ký tự hex) hoặc Link cố định có ?g=... của cơ sở mới.';
                }
                return;
            }
            const name = sanitizeLabel(newNameInput ? newNameInput.value : '', `Cơ sở ${branches.length + 1}`);
            const existing = branches.find((b) => b.gist === gid);
            if (existing) {
                existing.name = name;
            } else {
                branches.push({ gist: gid, name });
            }
            persistBranchesAndSyncUrl();
            if (newNameInput) newNameInput.value = '';
            if (newGistInput) newGistInput.value = '';
            if (formMsgEl) {
                formMsgEl.style.color = '#6EE7B7';
                formMsgEl.textContent = `✅ Đã lưu "${name}" (…${gid.slice(-6)})!`;
            }
            refreshAllBranches();
        });
    }

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') refreshAllBranches();
    });

    refreshAllBranches();
})();
