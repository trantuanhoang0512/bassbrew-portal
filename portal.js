(function () {
    const DEFAULT_GIST_ID = 'dc5ff89ce11c9c6f84bb71f283e8754e';
    // Tự động chuyển đổi 2 mã Gist thử nghiệm cũ (25/11 & 27/11 đã ngừng cập nhật) sang đúng Gist đang chạy của quán
    // -> Điện thoại cũ từng ghim từ trước tự lành ngay lần bấm kế tiếp mà không ảnh hưởng các quán khác dùng Gist riêng!
    const LEGACY_GIST_MIGRATION = {
        '29d521d92fa1314ea0f8fe8e1a421d1f': DEFAULT_GIST_ID,
        '1bbbcdd6fdfd4660e6e6ca26a6eab610': DEFAULT_GIST_ID
    };
    const STORAGE_KEY_GIST = 'bb_portal_gist_id';
    const STORAGE_KEY_DEVICE_ID = 'bb_portal_device_id';
    const LAST_LIVE_MAX_AGE_MS = 36 * 60 * 60 * 1000;

    function normalizeGistId(raw) {
        const clean = String(raw || '').trim().toLowerCase();
        if (!/^[a-f0-9]{16,64}$/.test(clean)) return '';
        return LEGACY_GIST_MIGRATION[clean] || clean;
    }

    const params = new URLSearchParams(window.location.search);
    const paramGist = (params.get('g') || '').trim();
    const forceAuto = params.get('auto') === '1';
    const targetPath = (document.body.getAttribute('data-target') || '/order').trim();
    const targetLower = targetPath.toLowerCase();
    const isBar = targetLower.includes('bar');
    const isAdmin = targetLower.includes('admin');

    // Phát hiện đang mở từ icon đã ghim ngoài màn hình chính (PWA standalone)
    const isStandalone =
        window.navigator.standalone === true ||
        (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);

    const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent || '') ||
        (/Macintosh/i.test(navigator.userAgent || '') && navigator.maxTouchPoints > 1);

    function isSafeHttpsOrigin(url) {
        if (typeof url !== 'string' || !/^https:\/\/[a-z0-9.-]+$/i.test(url)) return false;
        try {
            const u = new URL(url);
            return u.protocol === 'https:' && !u.username && !u.password && !!u.hostname && !u.hostname.includes('..');
        } catch {
            return false;
        }
    }

    // Giữ CÙNG 1 mã thiết bị cố định trên miền Cổng (github.io không bao giờ đổi!)
    // -> Dù hôm sau trycloudflare.com đổi sang tên miền mới, điện thoại Chủ quán vẫn giữ nguyên DeviceId (không bị chiếm slot 1/1 cũ!)
    function isValidDeviceId(v) {
        return typeof v === 'string' && /^dev_[a-z0-9]{8,24}$/i.test(v.trim());
    }

    function readDeviceIdFromHash() {
        try {
            const rawHash = (window.location.hash || '').replace(/^#/, '');
            if (!rawHash) return '';
            const hp = new URLSearchParams(rawHash);
            const did = (hp.get('bbdid') || '').trim();
            return isValidDeviceId(did) ? did : '';
        } catch {
            return '';
        }
    }

    function getOrCreateStableDeviceId() {
        const fromHash = readDeviceIdFromHash();
        let saved = '';
        try { saved = (localStorage.getItem(STORAGE_KEY_DEVICE_ID) || '').trim(); } catch {}
        if (isValidDeviceId(fromHash)) {
            if (!isValidDeviceId(saved)) {
                try { localStorage.setItem(STORAGE_KEY_DEVICE_ID, fromHash); } catch {}
                return fromHash;
            }
            return saved;
        }
        if (isValidDeviceId(saved)) return saved;

        const rand = (window.crypto && crypto.randomUUID)
            ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
            : (Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4));
        const generated = 'dev_' + rand;
        try { localStorage.setItem(STORAGE_KEY_DEVICE_ID, generated); } catch {}
        return generated;
    }

    const stableDeviceId = getOrCreateStableDeviceId();
    // Dọn hash tạm #bbdid=... trên thanh địa chỉ Cổng sau khi đã lưu xong để ghim MH chính luôn sạch đẹp
    if (window.location.hash && window.location.hash.includes('bbdid=')) {
        try {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
        } catch {}
    }

    let gistId = DEFAULT_GIST_ID;
    const normParamGist = normalizeGistId(paramGist);
    if (normParamGist) {
        gistId = normParamGist;
        try { localStorage.setItem(STORAGE_KEY_GIST, gistId); } catch {}
    } else {
        try {
            const normSaved = normalizeGistId(localStorage.getItem(STORAGE_KEY_GIST));
            if (normSaved) {
                gistId = normSaved;
                try { localStorage.setItem(STORAGE_KEY_GIST, gistId); } catch {}
            }
        } catch {}
    }

    // Luôn gắn tường minh ?g=<gistId> lên thanh địa chỉ (giữ nguyên &auto=1 nếu có)
    // -> Khi người dùng bấm "Thêm vào MH chính" trên iOS Safari / Chrome, icon ghim LUÔN lưu đúng mã cổng quán!
    if (gistId && paramGist.toLowerCase() !== gistId) {
        try {
            const nextParams = new URLSearchParams(window.location.search);
            nextParams.set('g', gistId);
            window.history.replaceState(null, '', `${window.location.pathname}?${nextParams.toString()}`);
        } catch {}
    }

    // Bộ nhớ đệm link sống gần nhất của đúng Gist này -> mở lại app trong ngày chỉ mất ~0.2s, 0 lượt gọi GitHub API!
    function lastLiveKey() {
        return 'bb_portal_last_live_' + gistId;
    }

    function readLastLiveCache() {
        try {
            const raw = localStorage.getItem(lastLiveKey());
            if (!raw) return null;
            const obj = JSON.parse(raw);
            if (!obj || !isSafeHttpsOrigin(obj.url)) return null;
            if (typeof obj.savedAt !== 'number' || !Number.isFinite(obj.savedAt) || (Date.now() - obj.savedAt) > LAST_LIVE_MAX_AGE_MS) return null;
            return { url: obj.url.trim().replace(/\/+$/, ''), shop: (obj.shop || 'Bass & Brew').trim() };
        } catch {
            return null;
        }
    }

    function saveLastLiveCache(url, shop) {
        const clean = (url || '').trim().replace(/\/+$/, '');
        if (!isSafeHttpsOrigin(clean)) return;
        try {
            localStorage.setItem(lastLiveKey(), JSON.stringify({
                url: clean,
                shop: (shop || 'Bass & Brew').trim(),
                savedAt: Date.now()
            }));
        } catch {}
    }

    function clearLastLiveCache() {
        try { localStorage.removeItem(lastLiveKey()); } catch {}
    }

    // Trên Android/Chrome (KHÔNG phải iOS): tiêm manifest động giữ nguyên 100% ?g=<gistId> trong start_url!
    // Trên iOS: giữ nguyên meta apple-mobile-web-app-capable (KHÔNG gắn <link rel="manifest">) để Safari ghim chính xác nguyên URL kèm ?g=...
    if (!isIos) {
        try {
            const pageUrlNoQuery = window.location.href.split('#')[0].split('?')[0];
            const baseDir = pageUrlNoQuery.replace(/[^/]+$/, '');
            const pinnedStartUrl = gistId ? `${pageUrlNoQuery}?g=${encodeURIComponent(gistId)}` : pageUrlNoQuery;
            const manifestObj = {
                name: isAdmin ? 'Bass & Brew — Quản Trị' : (isBar ? 'Bass & Brew — Pha Chế' : 'Bass & Brew — Order'),
                short_name: isAdmin ? 'B&B Quản Trị' : (isBar ? 'Bass & Brew Bar' : 'Bass & Brew'),
                start_url: pinnedStartUrl,
                scope: baseDir,
                display: 'standalone',
                background_color: '#0A0B0F',
                theme_color: '#0A0B0F',
                icons: isAdmin
                    ? [{ src: baseDir + 'icons/icon-app-256.png', sizes: '256x256', type: 'image/png' }]
                    : [
                        { src: baseDir + (isBar ? 'icons/icon-bar-192.png' : 'icons/icon-order-192.png'), sizes: '192x192', type: 'image/png' },
                        { src: baseDir + (isBar ? 'icons/icon-bar-512.png' : 'icons/icon-order-512.png'), sizes: '512x512', type: 'image/png' }
                    ]
            };
            const blob = new Blob([JSON.stringify(manifestObj)], { type: 'application/manifest+json' });
            const link = document.createElement('link');
            link.rel = 'manifest';
            link.href = URL.createObjectURL(blob);
            document.head.appendChild(link);
        } catch {}
    }

    const statusEl = document.getElementById('portal-status');
    const detailEl = document.getElementById('portal-detail');
    const openBtn = document.getElementById('portal-open-btn');
    const retryBtn = document.getElementById('portal-retry-btn');
    const pinGuideEl = document.getElementById('portal-pin-guide');
    const spinnerEl = document.getElementById('portal-spinner');
    const gistTagEl = document.getElementById('portal-gist-tag');

    if (gistTagEl && gistId) {
        gistTagEl.textContent = `Mã cổng quán: …${gistId.slice(-6)} • v12`;
    }

    function rememberBranchForHq(gist, label) {
        if (!gist) return;
        try {
            const key = 'bb_portal_branches_v1';
            const raw = localStorage.getItem(key);
            const arr = raw ? JSON.parse(raw) : [];
            const list = Array.isArray(arr) ? arr : [];
            const idx = list.findIndex((x) => x && x.gist === gist);
            const cleanLabel = String(label || '').trim().slice(0, 40);
            if (idx >= 0) {
                if (cleanLabel) list[idx].name = cleanLabel;
            } else {
                list.push({ gist, name: cleanLabel || `Cơ sở ${list.length + 1}` });
            }
            localStorage.setItem(key, JSON.stringify(list.slice(0, 12)));
        } catch {}
    }

    if (gistId) {
        document.querySelectorAll('.portal-switch-link, #portal-switch-link').forEach((el) => {
            const baseHref = el.getAttribute('href') || '';
            if (baseHref && !baseHref.includes('?')) {
                el.setAttribute('href', `${baseHref}?g=${encodeURIComponent(gistId)}`);
            }
        });
    }

    // Ẩn khung hướng dẫn ghim khi đã mở từ icon ngoài màn hình chính
    if (pinGuideEl && isStandalone) {
        pinGuideEl.style.display = 'none';
    }

    let checking = false;
    let currentDestUrl = '';
    let hiddenAtMs = 0;
    let lastCheckedAtMs = 0;
    let navigatedToDestAtMs = 0;
    let autoRetryTimer = null;
    let autoRetryCount = 0;
    const AUTO_RETRY_FAST_MS = [4000, 6000, 9000, 12000, 15000];
    const AUTO_RETRY_STEADY_MS = 25000;
    const AUTO_RETRY_MAX_ATTEMPTS = 36;

    function cancelAutoRetry() {
        if (autoRetryTimer) {
            clearTimeout(autoRetryTimer);
            autoRetryTimer = null;
        }
    }

    function schedulePoliteAutoRetry(reasonText) {
        if (!(isStandalone || forceAuto)) return false;
        if (autoRetryCount >= AUTO_RETRY_MAX_ATTEMPTS) {
            if (detailEl && reasonText) {
                detailEl.textContent = `${reasonText} (Đã tạm nghỉ tự dò — bấm "Thử kết nối lại ngay" khi máy tính đã mở.)`;
            }
            return false;
        }
        const delayMs = autoRetryCount < AUTO_RETRY_FAST_MS.length
            ? AUTO_RETRY_FAST_MS[autoRetryCount]
            : AUTO_RETRY_STEADY_MS;
        autoRetryCount++;
        const attemptNum = autoRetryCount;
        cancelAutoRetry();
        if (detailEl && reasonText) {
            detailEl.textContent = `${reasonText} (Tự thử lại lần ${attemptNum}/${AUTO_RETRY_MAX_ATTEMPTS} sau ${Math.round(delayMs / 1000)}s...)`;
        }
        autoRetryTimer = setTimeout(() => {
            autoRetryTimer = null;
            if (document.visibilityState === 'visible') {
                runCheck(false);
            }
        }, delayMs);
        return true;
    }

    function defaultOpenLabel() {
        if (isAdmin) return '👑 Vào Trang Quản Trị & Đồ Thị ngay';
        return isBar ? '🚀 Vào màn hình Pha Chế (Bar) ngay' : '🚀 Vào màn hình Order ngay';
    }

    function buildDestWithDeviceId(liveUrl) {
        const hash = isValidDeviceId(stableDeviceId) ? `#bbdid=${encodeURIComponent(stableDeviceId)}` : '';
        return `${liveUrl}${targetPath}${hash}`;
    }

    function setState(kind, headline, detail, showOpenBtn, showRetryBtn, customOpenLabel) {
        if (statusEl) {
            statusEl.textContent = headline;
            statusEl.className = 'portal-status ' + kind;
        }
        if (detailEl) detailEl.textContent = detail || '';
        if (spinnerEl) spinnerEl.style.display = kind === 'loading' ? 'inline-block' : 'none';
        if (openBtn) {
            openBtn.style.display = showOpenBtn && currentDestUrl ? 'inline-flex' : 'none';
            openBtn.textContent = customOpenLabel || defaultOpenLabel();
            if (currentDestUrl) openBtn.href = currentDestUrl;
        }
        if (retryBtn) {
            const wantRetry = typeof showRetryBtn === 'boolean' ? showRetryBtn : !showOpenBtn;
            retryBtn.style.display = wantRetry ? 'inline-flex' : 'none';
        }
    }

    async function fetchLivePointer() {
        const ts = Date.now();
        // 1. Ưu tiên GitHub Gist API (cập nhật tức thì < 500ms)
        try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 6000);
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
                if (fileObj && fileObj.content) {
                    return JSON.parse(fileObj.content);
                }
            }
        } catch {}

        // 2. Dự phòng raw Gist CDN nếu chạm giới hạn API 60 lượt/giờ trên IP 4G dùng chung
        try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 6000);
            const resp = await fetch(`https://gist.githubusercontent.com/raw/${encodeURIComponent(gistId)}/bassbrew_live.json?t=${ts}`, {
                cache: 'no-store',
                signal: ctrl.signal
            });
            clearTimeout(t);
            if (resp.ok) {
                return await resp.json();
            }
        } catch {}

        return null;
    }

    async function probeServerOnce(baseUrl, timeoutMs) {
        try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), timeoutMs || 5500);
            const resp = await fetch(`${baseUrl}/api/ping?p=${Date.now()}`, {
                cache: 'no-store',
                mode: 'cors',
                signal: ctrl.signal
            });
            clearTimeout(t);
            return resp.ok;
        } catch {
            return false;
        }
    }

    async function probeServerOnline(baseUrl) {
        if (await probeServerOnce(baseUrl, 5500)) return true;
        // DNS / TLS tên miền trycloudflare mới trên mạng 4G đôi khi cần thêm 1.5s để ấm
        await new Promise((r) => setTimeout(r, 1500));
        return await probeServerOnce(baseUrl, 5500);
    }

    async function runCheck(manual) {
        if (checking) return;
        checking = true;
        cancelAutoRetry();
        if (manual) autoRetryCount = 0;
        lastCheckedAtMs = Date.now();
        if (retryBtn) retryBtn.disabled = true;

        try {
            // BƯỚC 0 (FAST-PATH SIÊU TỐC ~0.2s — 0 LƯỢT GỌI GITHUB API!):
            // Khi mở từ icon đã ghim trong cùng ngày, thử nối thẳng tới link máy chủ sống gần nhất trước.
            // -> Miễn nhiễm hoàn toàn với giới hạn 60 lượt/giờ của GitHub API, mở mượt như app gốc!
            const cached = !manual ? readLastLiveCache() : null;
            if (cached && (isStandalone || forceAuto)) {
                setState('loading', `⚡ Đang nối nhanh tới ${cached.shop}...`, 'Đang kiểm tra đường truyền đang hoạt động...', false, false);
                const fastOk = await probeServerOnce(cached.url, 2600);
                if (fastOk) {
                    autoRetryCount = 0;
                    currentDestUrl = buildDestWithDeviceId(cached.url);
                    saveLastLiveCache(cached.url, cached.shop);
                    navigatedToDestAtMs = Date.now();
                    setState('ok', `✅ Đã kết nối ${cached.shop}! Đang vào ngay...`, 'Nếu màn hình chưa tự chuyển sau 2 giây, bấm nút bên dưới.', true, true);
                    window.location.href = currentDestUrl;
                    return;
                }
                // Xóa ngay cache link cũ đã chết để tránh thử lại vô ích ở lần kế tiếp
                clearLastLiveCache();
            }

            setState('loading',
                manual ? '🔄 Đang kiểm tra lại máy chủ...' : '🔄 Đang tìm đường truyền Bass & Brew mới nhất...',
                'Đang đồng bộ tự động tới laptop tại quầy (0đ, không cần quét lại mã QR).',
                false,
                false);

            const data = await fetchLivePointer();
            if (!data) {
                const msg = 'Hãy kiểm tra mạng 4G/Wi-Fi trên điện thoại rồi bấm nút bên dưới để thử lại.';
                setState('warn', '⚠️ Chưa tải được địa chỉ máy chủ', msg, false, true);
                schedulePoliteAutoRetry(msg);
                return;
            }

            const shopBase = (data.shop || 'Bass & Brew').trim();
            const branchCode = (data.branchCode || '').trim();
            const branchName = (data.branchName || '').trim();
            const shop = branchCode ? `${shopBase} (${branchCode})` : shopBase;
            const hqBranchLabel = branchCode
                ? (branchName ? `${branchCode} — ${branchName}` : branchCode)
                : (branchName || shopBase);
            rememberBranchForHq(gistId, hqBranchLabel);
            const liveUrl = (data.url || '').trim().replace(/\/+$/, '');
            const st = (data.status || '').toLowerCase();
            const updatedAt = (data.updatedAt || '').trim();

            if (st === 'closed' || !liveUrl) {
                currentDestUrl = '';
                clearLastLiveCache();
                const baseMsg = (updatedAt ? `Cập nhật lúc ${updatedAt}. ` : '') +
                    'Nếu laptop vừa mở lại phiên hôm nay, hệ thống sẽ tự nối ngay khi đèn 3G/4G xanh.';
                setState('closed', `🔌 Máy chủ ${shop} hiện đang đóng phiên`, baseMsg, false, true);
                schedulePoliteAutoRetry(baseMsg);
                return;
            }

            if (!isSafeHttpsOrigin(liveUrl)) {
                currentDestUrl = '';
                const msg = 'Chờ laptop đồng bộ xong rồi bấm "Thử kết nối lại ngay".';
                setState('warn', '⚠️ Địa chỉ máy chủ chưa sẵn sàng', msg, false, true);
                schedulePoliteAutoRetry(msg);
                return;
            }

            currentDestUrl = buildDestWithDeviceId(liveUrl);
            setState('loading', `⚡ Đang nối tới máy chủ ${shop}...`, 'Đang xác nhận máy chủ đang hoạt động để tránh lỗi 502...', false, false);
            const alive = await probeServerOnline(liveUrl);

            if (alive) {
                autoRetryCount = 0;
                saveLastLiveCache(liveUrl, shop);
                if (isStandalone || forceAuto) {
                    navigatedToDestAtMs = Date.now();
                    setState('ok',
                        `✅ Đã kết nối ${shop}! Đang vào ngay...`,
                        'Nếu màn hình chưa tự chuyển sau 2 giây, bấm nút bên dưới.',
                        true,
                        true);
                    // Dùng location.href (thay vì replace) để giữ lịch sử Cổng Cố Định khi quay lại trên iOS
                    window.location.href = currentDestUrl;
                    return;
                }
                // Đang mở trên trình duyệt Safari lần đầu (quét QR): giữ trang ở link cố định để ghim chuẩn "Thêm vào MH chính"!
                setState('ok',
                    `🟢 Máy chủ ${shop} đang sẵn sàng!`,
                    'Hãy ghim trang này ra Màn hình chính NGAY BÂY GIỜ (làm 1 lần duy nhất), hoặc bấm nút bên dưới để vào bán hàng ngay.',
                    true,
                    false);
                return;
            }

            // Gist đang báo online nhưng ping kiểm tra chậm/bị chặn CORS -> vẫn hiện sẵn nút mở trực tiếp dự phòng!
            const waitMsg = (updatedAt ? `Link mới nhất lúc ${updatedAt}. ` : '') +
                'Nếu laptop đã báo xanh 3G/4G, bạn bấm "Thử kết nối lại" hoặc "Mở trực tiếp máy chủ" bên dưới.';
            setState('closed',
                `⏳ Máy chủ ${shop} chưa phản hồi kịp`,
                waitMsg,
                true,
                true,
                '⚡ Mở trực tiếp máy chủ');
            schedulePoliteAutoRetry(waitMsg);
        } finally {
            checking = false;
            if (retryBtn) retryBtn.disabled = false;
        }
    }

    if (retryBtn) {
        retryBtn.addEventListener('click', () => runCheck(true));
    }

    if (openBtn) {
        openBtn.textContent = defaultOpenLabel();
    }

    function checkOnReturnFromBackground() {
        if (!(isStandalone || forceAuto) || checking) return;
        const now = Date.now();
        const returnedFromDest = navigatedToDestAtMs > 0 && (now - navigatedToDestAtMs) >= 1500;
        if (returnedFromDest || (hiddenAtMs > 0 && (now - hiddenAtMs) >= 800) || (now - lastCheckedAtMs) >= 5000) {
            hiddenAtMs = 0;
            navigatedToDestAtMs = 0;
            autoRetryCount = 0;
            runCheck(false);
        }
    }

    // Khi thoát app ra nền hoặc đóng cửa sổ SFSafariViewController trên iPhone rồi mở lại -> kiểm tra lại ngay
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
            hiddenAtMs = Date.now();
            cancelAutoRetry();
        } else if (document.visibilityState === 'visible') {
            checkOnReturnFromBackground();
        }
    });
    window.addEventListener('focus', checkOnReturnFromBackground);
    window.addEventListener('online', () => {
        if (!checking) {
            autoRetryCount = 0;
            runCheck(false);
        }
    });
    window.addEventListener('pageshow', (e) => {
        if (e.persisted && (isStandalone || forceAuto)) {
            autoRetryCount = 0;
            runCheck(false);
        }
    });

    // Kiểm tra ngay khi mở trang — ưu tiên nối thẳng link sống gần nhất (~0.2s), chỉ hỏi Gist khi đổi phiên!
    runCheck(false);
})();
